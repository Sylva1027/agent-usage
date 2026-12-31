import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import ts from "typescript";
import { nativeRoot, nativeSourceFiles, readReleaseInput } from "./native-source-files.mjs";

export { readReleaseInput };

const FORMAT_MODULES = new Set([
  "src/achievement-backup-format.js",
  "src/achievement-format-descriptor.js",
  "src/pricing-catalog-format.js",
  "src/service-tier-evidence-format.js",
]);

export function isLiteForbidden(file) {
  if (FORMAT_MODULES.has(file) || file === "src/usage-record-migration.js") return false;
  return (
    /^src\/(?:waifu\/|achievement-|pricing(?:[.-])|service-tier-evidence\.js|history-quote-inputs\.js|usage-(?:core|store|record-store|executor-waifu)\.js)/.test(
      file,
    ) ||
    /^public\/(?:assets\/|achievement-|skin|share|pricing-|i18n\.js|range-metrics\.js|waifu-|app(?:-state)?\.js|index\.html|styles\.css)/.test(
      file,
    )
  );
}

// Mirror build.ps1 Get-NativeSourceHashes. The receipt is evidence for a known set of
// inputs and never authorizes copying arbitrary paths from the checkout.
const artifact = "windows-source-proof.exe";
const receiptPath = `${nativeRoot}/bin/windows-source-proof.build.json`;

async function nativeInputs(root) {
  const receipt = JSON.parse(await readReleaseInput(root, receiptPath));
  assert.ok(receipt.format === 1 && receipt.artifact === artifact && receipt.sourceSha256, "Invalid native receipt");
  const files = await nativeSourceFiles(root);
  const hashes = new Map(Object.entries(receipt.sourceSha256).map(([name, hash]) => [`${nativeRoot}/${name}`, hash]));
  assert.deepEqual([...hashes.keys()].sort(), files, "Native receipt source inventory differs");
  hashes.set(`${nativeRoot}/bin/${artifact}`, receipt.sha256);
  return hashes;
}

function parse(file, source) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(ast.parseDiagnostics.length, 0, `Invalid JS in ${file}`);
  return ast;
}

export function scriptEdge(node) {
  if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
    return ["static", node.moduleSpecifier];
  }
  if (ts.isCallExpression(node)) {
    const kind = node.expression.getText();
    if (["import", "require", "require.resolve", "import.meta.resolve"].includes(kind))
      return [kind, node.arguments[0]];
  }
  if (
    ts.isNewExpression(node) &&
    node.expression.getText() === "URL" &&
    node.arguments?.[1]?.getText() === "import.meta.url"
  )
    return ["URL", node.arguments[0]];
}

export function scriptReferences(file, source, lite) {
  const browser = file.startsWith("public/");
  const references = new Set();
  function moduleEdge(literal) {
    assert.ok(literal && ts.isStringLiteralLike(literal), `Nonliteral release dependency in ${file}`);
    const name = literal.text;
    if (!browser && name.startsWith("node:")) return;
    assert.ok(
      /^\.\.?\//.test(name) || (browser && /^\/(?!\/)/.test(name)),
      `External release dependency in ${file}: ${name}`,
    );
    references.add(name);
  }
  let exposed;
  function visit(node) {
    const edge = scriptEdge(node);
    if (edge) {
      moduleEdge(edge[1]);
    } else if (
      browser &&
      ts.isStringLiteralLike(node) &&
      (lite ? /^\/(?!api\/).+/.test(node.text) : node.text.startsWith("/assets/"))
    ) {
      references.add(node.text);
    } else if (
      lite &&
      file === "src/server.js" &&
      ts.isCallExpression(node) &&
      node.expression.getText() === "publicFiles.set"
    ) {
      assert.deepEqual(
        node.arguments.map((arg) => arg.text),
        ["/index.html", "/lite/index.html"],
        "Unexpected Lite public alias",
      );
    } else if (
      lite &&
      file === "src/server.js" &&
      ts.isVariableDeclaration(node) &&
      node.name.getText() === "LITE_PUBLIC_FILES"
    ) {
      assert.ok(!exposed && ts.isArrayLiteralExpression(node.initializer));
      exposed = node.initializer.elements.map((item) => {
        assert.ok(ts.isStringLiteral(item));
        return `public/${item.text}`;
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(parse(file, source));
  if (lite && file === "src/server.js") {
    assert.deepEqual(exposed?.sort(), lite.litePublicFiles, "Server allowlist differs from the Lite public inventory");
  }
  return [...references];
}

export function releaseReferences(file, source, lite) {
  const browser = file.startsWith("public/");
  const targets = new Set();
  function add(name) {
    assert.ok(!name.startsWith("//"), `External dependency: ${file} -> ${name}`);
    const target =
      browser && name.startsWith("/")
        ? path.posix.normalize(`public${name}`)
        : path.posix.join(path.posix.dirname(file), name);
    if (lite) {
      assert.ok(
        browser ? lite.litePublicFiles.includes(target) : lite.liteRuntimeFiles.includes(target),
        `Outside Lite: ${file} -> ${name}`,
      );
      assert.ok(
        lite.liteOwnedFiles.has(file) || !lite.liteOwnedFiles.has(target),
        `Shared imports Lite: ${file} -> ${name}`,
      );
    }
    targets.add(target);
  }
  const script = (text) => {
    for (const reference of scriptReferences(file, text, lite)) add(reference);
  };
  if (file.endsWith(".js")) script(source);
  if (lite && file === "src/server.js") {
    for (const asset of lite.litePublicFiles) targets.add(asset);
  }
  if (lite && file.endsWith(".html")) {
    for (const [, body] of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) script(body);
  }
  if (/\.(?:html|css)$/.test(file) || (lite && file.endsWith(".svg"))) {
    const text = source.replace(/<!--.*?-->|\/\*.*?\*\//gs, "");
    for (const [, name] of text.matchAll(/(?:\b(?:src|href)\s*=\s*|url\(\s*|@import\s+(?!url\())["']?([^\s"')>]+)/gi)) {
      if (name === "/" || /^(?:data:|#)/i.test(name) || (!lite && /^[a-z]+:/i.test(name))) continue;
      add(name.split("#")[0]);
    }
  }
  return targets;
}

// A reachable development import is a packaging error, never a reason to ship a tool.
export function assertRuntimePath(file) {
  if (["package.json", "LICENSE", "CREDITS.md"].includes(file)) return;
  assert.ok(
    /^(?:src|public|native\/windows-source-proof)\//.test(file) &&
      !/(?:^|\/)(?:dev|docs|research|authoring|test|scripts|motion-lab|studio)\//i.test(file) &&
      !/^public\/skin-palette-studio\./i.test(file) &&
      !/\.(?:mdx?|rst|pdf|ipynb|blend|psd|zip)$/i.test(file) &&
      (!/\.txt$/i.test(file) || /^public\/assets\/fonts\/[^/]+-OFL\.txt$/.test(file)),
    "Non-runtime release input: " + file,
  );
}

export async function releaseInputs(root, { browserOnly = false } = {}) {
  const inputs = new Map();
  const queue = browserOnly
    ? []
    : ["package.json", "LICENSE", "CREDITS.md", "src/cli.js", "src/server.js", "src/usage-executor.js"];
  const native = browserOnly ? null : await nativeInputs(root);
  if (native) queue.push(receiptPath, ...native.keys());

  let expected;
  const lite = await import("./lite/runtime-files.mjs");
  if (browserOnly) {
    const file = "src/server.js";
    scriptReferences(file, (await readReleaseInput(root, file)).toString("utf8"), lite);
    queue.push(...lite.litePublicFiles);
    expected = new Set(lite.litePublicFiles);
  } else {
    expected = new Set([...queue, ...lite.liteRuntimeFiles]);
  }

  for (const file of queue) {
    if (inputs.has(file)) continue;
    assertRuntimePath(file);
    assert.ok(!browserOnly || file.startsWith("public/"), `Browser dependency escaped public/: ${file}`);
    assert.ok(expected.has(file) && !isLiteForbidden(file), `Lite dependency is forbidden: ${file}`);
    const sourceFile = file;
    const bytes = await readReleaseInput(root, sourceFile);
    if (native?.has(file)) {
      assert.equal(createHash("sha256").update(bytes).digest("hex"), native.get(file), `Native hash differs: ${file}`);
    }
    inputs.set(file, sourceFile);
    if (/\.(?:js|css|html|svg)$/.test(file)) {
      queue.push(...releaseReferences(file, bytes.toString("utf8"), lite));
    }
  }
  assert.deepEqual(new Set(inputs.keys()), expected, "Lite runtime dependency closure differs");
  return Object.fromEntries([...inputs.entries()].sort(([a], [b]) => a.localeCompare(b, "en")));
}
