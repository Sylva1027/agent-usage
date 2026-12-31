import assert from "node:assert/strict";
import { spawn } from "node:child_process";

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { discoverUsageSources } from "../src/usage-sources.js";
import { createLiteBoundaryProbe } from "../test-support/lite-boundary-probe.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const CLI = path.join(ROOT, "src/cli.js");
const FORBIDDEN = [
  "src/pricing.js",
  "src/pricing-auto.js",
  "src/pricing-store.js",
  "src/service-tier-evidence.js",
  "src/usage-core.js",
  "src/usage-store.js",
  "src/usage-executor-waifu.js",
  "src/achievement-store.js",
  "src/achievement-foundation.js",
  "src/achievement-runtime.js",
  "src/achievement-restore.js",
  "src/achievement-backup.js",
  "src/achievement-catalog.js",
  "src/achievement-evaluator.js",
  "src/achievement-operations.js",
  "src/waifu/cli-features.js",
  "public/pricing-models.js",
  "public/waifu-timeline.js",
];

function environment(homeDir, extra = {}) {
  const env = {
    ...process.env,
    ...extra,
    HOME: homeDir,
    USERPROFILE: homeDir,
    APPDATA: path.join(homeDir, "AppData/Roaming"),
    LOCALAPPDATA: path.join(homeDir, "AppData/Local"),
    CODEX_USAGE_STATE_FILE: path.join(homeDir, "services.json"),
    CODEX_USAGE_OPEN: "0",
    HOST: "127.0.0.1",
    PORT: "0",
  };
  for (const key of Object.keys(env))
    if (
      /^(?:CODEX_HOME|CODEX_USAGE_(?:HOMES|IMPORT_DIRS|.*_HOMES)|HERMES_HOME|HERMES_DATA_DIR_SUFFIX|CLAUDE_CONFIG_DIR|XDG_DATA_HOME)$/.test(
        key,
      )
    )
      delete env[key];
  return env;
}

async function fixture(t, timestamp = new Date(Date.now() - 60_000).toISOString()) {
  const root = await mkdtemp(path.join(tmpdir(), "cli-editions-"));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const home = path.join(root, "home");
  await mkdir(path.join(home, ".codex/sessions"), { recursive: true });
  await writeFile(
    path.join(home, ".codex/sessions/rollout.jsonl"),
    `${[
      { type: "session_meta", payload: { id: "cli-editions", source: "cli", cwd: root } },
      { type: "turn_context", payload: { model: "gpt-6-sol" } },
      {
        type: "event_msg",
        timestamp,
        payload: {
          type: "token_count",
          info: {
            last_token_usage: {
              total_tokens: 77,
              input_tokens: 60,
              cached_input_tokens: 10,
              output_tokens: 17,
              reasoning_output_tokens: 3,
            },
          },
        },
      },
    ]
      .map((row) => JSON.stringify(row))
      .join("\n")}\n`,
  );
  await mkdir(path.join(home, ".agent-usage"), { recursive: true });
  await writeFile(
    path.join(home, ".agent-usage/imports.json"),
    JSON.stringify({ version: 2, imports: await discoverUsageSources({ homeDir: home, env: {} }) }),
  );
  return { root, home, state: path.join(root, "services.json") };
}

function run(entry, args, homeDir, extra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entry, ...args], {
      cwd: ROOT,
      env: environment(homeDir, extra),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (bytes) => {
      stdout += bytes;
    });
    child.stderr.on("data", (bytes) => {
      stderr += bytes;
    });
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function successful(entry, args, homeDir, extra = {}) {
  const result = await run(entry, args, homeDir, extra);
  assert.equal(result.code, 0, result.stderr || result.stdout);
  return result.stdout;
}

test("edition help and early validation run without a server, a database or history commands", async (t) => {
  const f = await fixture(t);
  const probe = createLiteBoundaryProbe(f.root, {
    forbiddenModules: [
      ...FORBIDDEN,
      "node:sqlite",
      "src/cli-history.js",
      "src/history-archive.js",
      "src/history-backup.js",
      "src/server-core.js",
      "src/server.js",
      "src/usage-store-lite.js",
      "src/usage-sources.js",
    ],
  });
  const help = await successful(CLI, ["--help"], f.home, probe.env);
  assert.match(help, /^Agent Usage\r?\n/);
  assert.match(help, /^ {2}agent-usage summary /m);
  assert.ok(!help.includes("--with-achievements"));
  assert.equal(await successful(CLI, ["history", "restore", "-h"], f.home, probe.env), help);
  const rejected = await run(CLI, ["history", "restore", "--with-achievements", "--help"], f.home, probe.env);
  assert.equal(rejected.code, 1);
  assert.equal(
    rejected.stderr.trim(),
    "History backup restore failed: Achievement restoration is unavailable in Agent Usage",
  );
  assert.equal(existsSync(path.join(f.home, ".agent-usage/active.sqlite")), false);
});

test("Lite summary/json and rejection paths ban Waifu modules before any exclusive-state write", async (t) => {
  const f = await fixture(t);
  const probe = createLiteBoundaryProbe(f.root, { forbiddenModules: FORBIDDEN });
  const summary = JSON.parse(await successful(CLI, ["summary", "--json", "--home-dir", f.home], f.home, probe.env));
  assert.equal(summary.summary.totals.total, 77);
  for (const field of ["costEstimate", "rangeMetrics", "records"]) assert.ok(!Object.hasOwn(summary.summary, field));
  const full = JSON.parse(await successful(CLI, ["json", "--home-dir", f.home], f.home, probe.env));
  assert.equal(full.summary.totals.total, 77);
  assert.equal(full.report.events.length, 1);
  assert.match(await successful(CLI, ["summary", "--home-dir", f.home], f.home, probe.env), /Total tokens: 77/);
  assert.ok(!probe.read().some((entry) => entry.kind === "load" && entry.url.endsWith("/src/cli-history.js")));
  const untouched = path.join(f.root, "untouched");
  for (const args of [
    ["history", "restore", "missing", path.join(untouched, "restore.sqlite"), "--with-achievements"],
    ["gateway", "--with-achievements=false"],
    ["run", "--with-achievements"],
  ]) {
    const result = await run(
      CLI,
      [...args, "--home-dir", untouched, "--state-file", path.join(untouched, "services.json"), "--port", "0"],
      f.home,
      probe.env,
    );
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Achievement restoration is unavailable in Agent Usage/);
    assert.equal(existsSync(untouched), false);
  }
  for (const args of [
    ["unknown"],
    ["history", "verify"],
    ["history", "restore"],
    ["history", "archive"],
    ["history", "compact"],
  ]) {
    const result = await run(CLI, args, f.home, probe.env);
    assert.equal(result.code, 1);
    if (args[0] === "unknown" || args[1] === "archive") assert.match(result.stderr, /^ {2}agent-usage summary /m);
    if (args[1] === "restore")
      assert.equal(
        result.stderr.trim(),
        "Usage: agent-usage history restore <packageDB|bundleDir> <newDB|newDir> [--home-dir <dir>]",
      );
  }
  assert.equal(existsSync(path.join(f.home, ".agent-usage/achievements.sqlite")), false);
  const entries = probe.read();
  assert.ok(entries.some((entry) => entry.kind === "load" && entry.url.endsWith("/src/cli-core.js")));
  assert.ok(entries.some((entry) => entry.kind === "load" && entry.url.endsWith("/src/cli-history.js")));
});

test("Lite CLI archive compaction requires native leases under the module ban", {
  timeout: 60_000,
}, async (t) => {
  const { clean, makeCompactionFixture } = await import("../test-support/history-compaction-fixture.mjs");
  const f = await makeCompactionFixture(t);
  const expected = process.platform === "win32" ? null : clean(await f.read());
  f.store.close();
  const probe = createLiteBoundaryProbe(f.root, { forbiddenModules: FORBIDDEN });
  const args = ["history", "compact", f.file, f.directory];
  if (process.platform !== "win32") {
    const result = await run(CLI, args, f.root, probe.env);
    assert.equal(result.code, 1, result.stderr || result.stdout);
    assert.match(result.stderr, /HISTORY_BACKUP_LEASE_REQUIRED/);
    const store = await f.reopen();
    const registered = store.database.prepare("SELECT database_path FROM archive_segments ORDER BY start_ms").all();
    assert.deepEqual(
      registered.map((row) => row.database_path),
      f.packages,
    );
    assert.deepEqual(clean(await f.read()), expected);
    return;
  }
  const compacted = JSON.parse(await successful(CLI, args, f.root, probe.env));
  assert.equal(compacted.switched, 2);
  const replay = JSON.parse(await successful(CLI, args, f.root, probe.env));
  assert.equal(replay.replay, true);
  const rollback = JSON.parse(await successful(CLI, [...args, "--rollback"], f.root, probe.env));
  assert.equal(rollback.rollback, true);
  assert.equal(rollback.switched, 2);
});

test("Lite CLI reports the Windows sharing conflict that prevented an archive switch", {
  skip: process.platform !== "win32",
}, async (t) => {
  const { clean, makeCompactionFixture } = await import("../test-support/history-compaction-fixture.mjs");
  const f = await makeCompactionFixture(t);
  const mapping = await f.prepareMapping();
  const expected = clean(await f.read());
  f.store.close();
  const manifest = path.join(f.root, `${path.parse(f.packages[0]).name}.manifest.json`);
  const probe = createLiteBoundaryProbe(f.root, { forbiddenModules: FORBIDDEN });
  const writer = await open(manifest, "r+");
  try {
    const result = await run(CLI, ["history", "compact", f.file, f.directory], f.root, probe.env);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /HISTORY_BACKUP_LEASE_REQUIRED/);
    assert.match(result.stderr, /\(switch: archiveLock .*old-0\.manifest\.json.*Win32 error 32/);
  } finally {
    await writer.close();
  }
  const store = await f.reopen();
  assert.deepEqual(
    clean(store.database.prepare("SELECT * FROM archive_segments ORDER BY start_ms").all()),
    clean(mapping.packages.map(({ previous }) => previous)),
  );
  assert.deepEqual(clean(await f.read()), expected);
});
