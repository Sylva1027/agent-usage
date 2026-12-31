import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { migrateProfile, PROFILE } from "../src/profile.js";
import { UsageStore } from "../src/usage-store-lite.js";

function setup(t) {
  const homeDir = mkdtempSync(path.join(tmpdir(), "upgrade-"));
  const legacy = path.join(homeDir, ".codex-usage", "agent");
  const target = path.join(homeDir, PROFILE);
  const file = "active.sqlite";
  const original = path.join(legacy, file);
  const active = path.join(target, file);
  const registry = path.join(homeDir, ".codex-usage", "services.json");
  mkdirSync(legacy, { recursive: true });
  const options = {
    homeDir,
    env: {},
    importDirs: [],
    extraHomes: path.join(homeDir, "logs"),
    automaticDiscoveryEnabled: false,
    pricingRefreshSchedulerEnabled: false,
  };
  const old = new UsageStore({
    ...options,
    databaseFile: original,
    liteActive: true,
    importStoreFile: path.join(legacy, "imports.json"),
    codexQuotaFile: path.join(legacy, "codex-quota.json"),
  });
  t.after(() => {
    old.close();
    rmSync(homeDir, { recursive: true, force: true, maxRetries: 5 });
  });
  return { homeDir, legacy, target, original, active, registry, options, old };
}

test("upgrade preserves committed WAL facts and settings after the original logs disappear, exactly once", async (t) => {
  const { legacy, target, original, active, options, old } = setup(t);
  const logs = path.join(options.extraHomes, "sessions");
  mkdirSync(logs, { recursive: true });
  const rows = [
    { type: "session_meta", payload: { id: "upgrade-session", source: "cli", cwd: options.homeDir } },
    { type: "turn_context", payload: { model: "gpt-6-sol" } },
    {
      type: "event_msg",
      timestamp: new Date(Date.now() - 86400000).toISOString(),
      payload: { type: "token_count", info: { last_token_usage: { total_tokens: 137 } } },
    },
  ];
  writeFileSync(path.join(logs, "upgrade.jsonl"), rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  await old.sync();
  renameSync(options.extraHomes, options.extraHomes + "-gone");
  const settings = {
    "imports.json": { version: 2, imports: old.publishedUsageHomes() },
    "codex-quota.json": { formatVersion: 1, snapshots: [], lastAttemptAtMs: 0, recoveryEnabled: true },
  };
  for (const [key, value] of Object.entries(settings)) writeFileSync(path.join(legacy, key), JSON.stringify(value));
  for (const key of ["usage.jsonl", "services.json.lock", "scratch.tmp"])
    writeFileSync(path.join(legacy, key), "ignore");
  old.writeMeta("pending_wal", "committed");
  const bytes = readFileSync(original);
  const wal = readFileSync(original + "-wal");
  assert.ok(wal.length > 32);
  migrateProfile(options);
  assert.deepEqual(readFileSync(original), bytes);
  assert.deepEqual(readFileSync(original + "-wal"), wal);
  for (const [key, value] of Object.entries(settings))
    assert.deepEqual(JSON.parse(readFileSync(path.join(target, key), "utf8")), value);
  assert.equal(
    readdirSync(target).some((f) => /scratch|services|usage\.jsonl|\.lock$/.test(f)),
    false,
  );
  old.close();
  const current = new UsageStore(options);
  try {
    await current.open();
    assert.equal(current.databaseFile, active);
    assert.equal(current.readMetaRaw("pending_wal"), "committed");
    assert.equal(current.database.prepare("SELECT SUM(total) n FROM events").get().n, 137);
    current.writeMeta("pending_wal", "newer");
  } finally {
    current.close();
  }
  writeFileSync(path.join(legacy, "imports.json"), "{");
  migrateProfile(options);
  const db = new DatabaseSync(active, { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT value FROM store_meta WHERE key='pending_wal'").get().value, "newer");
  } finally {
    db.close();
  }
});

test("stop the old service first, preserve custom paths, retry damaged settings without a partial profile", async (t) => {
  const { homeDir, legacy, target, original, active, registry, options, old } = setup(t);
  await old.open();
  old.close();
  writeFileSync(registry, JSON.stringify({ services: [{ pid: process.pid, homeDir, edition: "lite" }] }));
  migrateProfile({ ...options, databaseFile: path.join(homeDir, "custom.sqlite") });
  migrateProfile({ ...options, importContext: {} });
  assert.throws(() => migrateProfile(options), /stop the previous/);
  writeFileSync(registry, JSON.stringify({ services: [{ pid: process.pid, homeDir, edition: "different" }] }));
  const invalid = path.join(legacy, "imports.json");
  writeFileSync(invalid, "{");
  assert.throws(() => migrateProfile(options), SyntaxError);
  assert.ok(!existsSync(target));
  assert.ok(!readdirSync(homeDir).some((f) => f.includes(".import-")));
  writeFileSync(invalid, '{"version":2,"imports":[]}');
  mkdirSync(target);
  const conflict = path.join(target, "imports.json");
  writeFileSync(conflict, "new");
  assert.throws(() => migrateProfile(options), /incomplete/);
  assert.equal(readFileSync(conflict, "utf8"), "new");
  renameSync(conflict, path.join(homeDir, "saved"));
  migrateProfile(options);
  assert.ok(existsSync(active) && existsSync(original));
  renameSync(active, path.join(homeDir, "missing"));
  assert.throws(() => migrateProfile(options), /missing migrated index/);
});

test("unrecognized, truncated and orphan databases cannot be silently replaced with a fresh profile", async (t) => {
  const { target, original, options, old } = setup(t);
  await old.open();
  old.close();
  const db = new DatabaseSync(original);
  db.exec("PRAGMA application_id=123456");
  db.close();
  assert.throws(() => migrateProfile(options), /unrecognized/);
  writeFileSync(original, "partial data");
  assert.throws(() => migrateProfile(options));
  renameSync(original, original + "-wal");
  assert.throws(() => migrateProfile(options), /orphan WAL/);
  assert.ok(!existsSync(target));
});

test("a fresh install never inherits parent history, permissions or quota settings", async (t) => {
  const { legacy, target, options } = setup(t);
  const parent = path.dirname(legacy);
  for (const name of ["usage-index.sqlite", "imports.json", "codex-quota.json"])
    writeFileSync(path.join(parent, name), "inaccessible");
  const store = new UsageStore(options);
  try {
    await store.open();
    assert.equal(store.database.prepare("SELECT count(*) n FROM events").get().n, 0);
    assert.ok(!existsSync(path.join(target, "imports.json")));
    assert.ok(!existsSync(path.join(target, "codex-quota.json")));
    assert.equal(store.storageProfile.liteLegacyFile, undefined);
  } finally {
    store.close();
  }
});

test("a failed copy leaves both the source and interrupted attempts intact and can be retried", async (t) => {
  const { homeDir, legacy, target, original, active, options, old } = setup(t);
  await old.open();
  old.close();
  const before = readFileSync(original);
  writeFileSync(path.join(legacy, "imports.json"), '{"version":2,"imports":[]}');
  const interrupted = path.join(homeDir, PROFILE + ".import-stale");
  mkdirSync(interrupted);
  writeFileSync(path.join(interrupted, "incomplete"), "partial");
  const copy = fs.copyFileSync;
  const mock = t.mock.method(fs, "copyFileSync", (source, ...rest) => {
    if (source === original) throw Object.assign(new Error("storage full"), { code: "ENOSPC" });
    return copy(source, ...rest);
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => migrateProfile(options), { code: "ENOSPC" });
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(!existsSync(target));
  assert.deepEqual(readFileSync(original), before);
  assert.equal(readFileSync(path.join(interrupted, "incomplete"), "utf8"), "partial");
  migrateProfile(options);
  assert.ok(existsSync(active));
});
