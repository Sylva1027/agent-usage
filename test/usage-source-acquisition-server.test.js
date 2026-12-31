import assert from "node:assert/strict";
import { listenOnFetchPort } from "../test-support/fetch-port.mjs";
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createUsageServer } from "../src/server.js";

import { discoverUsageSources } from "../src/usage-sources.js";

const enabled = Boolean(process.env.Q6_TEST_HELPER);
const jsonl = (total, time) =>
  `${JSON.stringify({
    type: "event_msg",
    timestamp: new Date(time).toISOString(),
    payload: { type: "token_count", info: { total_token_usage: { input_tokens: total, total_tokens: total } } },
  })}\n`;

test("native publication survives concurrent manual refresh, scope changes and a complete restart", {
  skip: !enabled,
}, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "usage-acquisition-server-"));
  const file = path.join(root, ".codex", "sessions", "source.jsonl");
  await mkdir(path.dirname(file), { recursive: true });
  const start = Date.now() - 1000;
  await writeFile(
    file,
    `${JSON.stringify({
      type: "session_meta",
      timestamp: new Date(start).toISOString(),
      payload: { id: "server", source: "cli", originator: "codex-tui", cwd: root },
    })}\n` +
      `${JSON.stringify({ type: "turn_context", payload: { model: "gpt-5" } })}\n` +
      jsonl(10, start),
  );
  const options = {
    homeDir: root,
    env: {},
    importDirs: [],
    databaseFile: path.join(root, "index.sqlite"),
    importStoreFile: path.join(root, "imports.json"),
    automaticDiscoveryEnabled: false,
    pricingRefreshSchedulerEnabled: false,
  };
  await writeFile(
    options.importStoreFile,
    JSON.stringify({ version: 2, imports: await discoverUsageSources(options) }),
  );
  let server;
  const query = "/api/usage?preset=all&view=dashboard&bucket=day&calendarZone=utc";
  async function listen() {
    server = createUsageServer({ ...options, shutdownToken: randomUUID() });
    await listenOnFetchPort(server);
    return `http://127.0.0.1:${server.address().port}`;
  }
  async function get(base, url) {
    const response = await fetch(base + url);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    return body;
  }
  function ready() {
    const db = new DatabaseSync(options.databaseFile, { readOnly: true });
    try {
      return db.prepare("SELECT ready FROM usage_source_catalog WHERE path=''").get()?.ready;
    } finally {
      db.close();
    }
  }
  try {
    let base = await listen();
    const initial = await get(base, query);
    assert.equal(initial.summary.totals.total, 10);
    assert.equal(ready(), 1, "the complete initialization must publish a reusable catalog");

    await appendFile(file, jsonl(20, start + 10));
    const refresh = async () => {
      const response = await fetch(base + "/api/usage/refresh", { method: "POST" });
      assert.equal(response.status, 200);
      assert.ok((await response.json()).checkedAt);
    };
    const published = query + "&published=1";
    assert.equal((await get(base, published)).summary.totals.total, 10);
    await Promise.all([refresh(), refresh()]);
    const concurrent = await Promise.all([get(base, published), get(base, published)]);
    for (const result of concurrent) assert.equal(result.summary.totals.total, 20);
    assert.equal(concurrent[0].fingerprint, concurrent[1].fingerprint);
    for (const preset of ["today", "week", "all"])
      assert.equal(
        (await get(base, `/api/usage?preset=${preset}&view=dashboard&bucket=day&published=1`)).summary.totals.total,
        20,
      );
    await appendFile(file, jsonl(30, start + 20));
    assert.equal((await get(base, published)).summary.totals.total, 20);
    await refresh();
    assert.equal((await get(base, published)).summary.totals.total, 30);
    await server.close();
    server = null;
    base = await listen();
    assert.equal((await get(base, published)).summary.totals.total, 30);
    assert.equal(ready(), 1);
  } finally {
    await server?.close();

    assert.ok(path.resolve(root).startsWith(`${path.resolve(os.tmpdir())}${path.sep}`));
    assert.ok(path.basename(root).startsWith("usage-acquisition-server-"));
    await rm(root, { recursive: true, force: true });
  }
});
