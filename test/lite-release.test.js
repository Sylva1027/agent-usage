import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";

import test from "node:test";
import { checkLiteReceipts } from "../scripts/lite/check-candidate.mjs";
import { liteRequest, refreshLite, withLiteCli } from "../test-support/lite-cli.mjs";
import { createLiteEditionFixture } from "../test-support/lite-edition-fixture.mjs";
import {
  runtimePackage,
  defaultReleaseOutput,
  releaseOptions,
  sha256,
  validateManifest,
  validateProduct,
} from "../scripts/package-release.mjs";

const read = async (file) => JSON.parse(await readFile(file, "utf8"));
const descriptor = runtimePackage(await read(new URL("../package.json", import.meta.url)));

test("Lite has its own command map and cannot acquire development or runtime packages", () => {
  const product = validateProduct(descriptor);
  assert.equal(product.name, "agent-usage");
  assert.equal(product.bin["agent-usage"], "./src/cli.js");
  for (const key of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"])
    assert.throws(() => validateProduct({ ...descriptor, [key]: { three: "1" } }), /Unexpected runtime/);
  const broken = structuredClone(descriptor);
  broken.bin.cud = "./src/cli.js";
  assert.throws(() => validateProduct(broken));
  assert.throws(() => validateProduct({ ...descriptor, releaseVersion: "../1.0" }));
});

test("one archive per build and no product selector", () => {
  assert.equal(defaultReleaseOutput(), "output/releases");
  assert.deepEqual(releaseOptions(["output/candidate", "--browser"], true), {
    output: "output/candidate",
    browserRequested: true,
  });
  for (const args of [["--edition=lite"], ["--browser"], ["out", "extra"]]) assert.throws(() => releaseOptions(args));
  const files = { "package.json": sha256("fixture") };
  const { version, releaseVersion } = descriptor;
  const variant = {
    version,
    releaseVersion,
    filename: releaseVersion + "-lite.zip",
    files,
    filesSha256: sha256(JSON.stringify(files)),
  };
  const manifest = { version, releaseVersion, variants: { lite: variant } };
  assert.equal(validateManifest(manifest), variant);
  assert.throws(() => validateManifest({ ...manifest, variants: { lite: variant, other: variant } }));
  files["unexpected.txt"] = sha256("");
  assert.throws(() => validateManifest(manifest), /digest/);
});
test("Lite release acceptance loads without a product runtime, visual tools or a skin fixture", async () => {
  const hook = registerHooks({
    resolve(specifier, context, next) {
      assert.doesNotMatch(specifier, /(?:^|\/)(?:public\/|src\/|waifu-release-|skin-palette)/);
      return next(specifier, context);
    },
  });
  try {
    const { checkRelease } = await import("../scripts/check-release.mjs");
    assert.equal(typeof checkRelease, "function");
  } finally {
    hook.deregister();
  }
});

test("release checks require 92 local days on the default Lite published dashboard", async (t) => {
  const { assertLiteRetention } = await import("../scripts/check-release.mjs");
  const fixture = createLiteEditionFixture({ firstMs: Date.now() - 86_400_000 });
  t.after(fixture.close);
  await withLiteCli(fixture, async ({ base }) => {
    await refreshLite(base);
    const payload = await liteRequest(base);
    assertLiteRetention(payload);
    assert.deepEqual(payload.summary.totals, fixture.expected.totals);
    const { retention } = payload.metadata;
    for (const change of [
      undefined,
      { ...retention, days: 91 },
      { ...retention, startMs: retention.startMs - 1 },
      { ...retention, nextChangeAt: retention.asOf },
    ]) {
      assert.throws(() => assertLiteRetention({ ...payload, metadata: { retention: change } }));
    }
  });
});

test("a Lite candidate requires three separate platforms to accept the same bytes", () => {
  const variant = {
    sha256: sha256("candidate"),
    version: descriptor.version,
    releaseVersion: descriptor.releaseVersion,
    native: { sha256: sha256("native") },
    files: { "package.json": sha256("fixture") },
  };
  function report(platform) {
    return {
      platform,
      status: "passed",
      browser: "passed",
      editions: {
        lite: {
          zipSha256: variant.sha256,
          version: variant.version,
          releaseVersion: variant.releaseVersion,
          files: 1,
          cli: { historyBackupVerifyRestore: "passed", backupProgramVersion: variant.version },
          moduleBoundary: { forbidden: 0 },
          native: {
            ...variant.native,
            receipt: "passed",
            pairedLocks: platform === "win32" ? "passed" : "not-applicable",
          },
          browser: ["zh-CN", "en-US"].map((locale) => ({ locale, errors: [], forbiddenRequests: [] })),
          totals: { total: 310, cached: 50 },
        },
      },
    };
  }
  const all = { lite: report("win32"), "ubuntu-24.04": report("linux"), "macos-15": report("darwin") };
  checkLiteReceipts(variant, all);
  for (const change of [
    (r) => delete r["macos-15"],
    (r) => {
      r["macos-15"] = r.lite;
    },
    (r) => {
      r["ubuntu-24.04"].editions.lite.zipSha256 = sha256("repacked");
    },
    (r) => {
      r.lite.editions.lite.native.pairedLocks = "not-applicable";
    },
    (r) => {
      r.lite.editions.lite.moduleBoundary.forbidden++;
    },
    (r) => {
      r["macos-15"].editions.lite.totals.cached++;
    },
    (r) => {
      r["ubuntu-24.04"].editions.lite.browser.pop();
    },
    (r) => {
      r.lite.browser = "not-run";
    },
    (r) => {
      r.lite.status = "failed";
    },
  ]) {
    const copy = structuredClone(all);
    change(copy);
    assert.throws(() => checkLiteReceipts(variant, copy));
  }
});

test("the lockfile describes only this project's development toolchain", async () => {
  const tools = await read(new URL("../package.json", import.meta.url));
  const lock = await read(new URL("../package-lock.json", import.meta.url));
  assert.equal(tools.version, descriptor.version);
  assert.equal(tools.name, lock.name);
  assert.deepEqual(tools.devDependencies, lock.packages[""].devDependencies);
  assert.deepEqual(Object.keys(lock.packages), ["", "node_modules/typescript"]);
});
