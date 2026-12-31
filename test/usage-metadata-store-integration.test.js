import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import test from "node:test";

import { createHistoryArchiveCandidate, prepareHistoryArchiveCommit } from "../src/history-archive.js";
import { UsageStore } from "../src/usage-store-lite.js";

const AUTHORITY_KEY = "history_archive_event_authority";
const AS_OF = new Date("2026-07-13T12:00:00.000Z");

function jsonl(rows) {
  return `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
}

function tokenRow(timestamp, total) {
  return {
    timestamp,
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          total_tokens: total,
          input_tokens: Math.max(0, total - 10),
          cached_input_tokens: 0,
          output_tokens: 10,
          reasoning_output_tokens: 0,
        },
      },
    },
  };
}

async function writeRollout(file, { session, model, timestamp, total }) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(
    file,
    jsonl([
      {
        timestamp,
        type: "session_meta",
        payload: { id: session, source: "cli", originator: "codex-tui", cwd: "/work/metadata" },
      },
      { type: "turn_context", payload: { model } },
      tokenRow(timestamp, total),
    ]),
  );
}

async function createFixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "usage-metadata-integration-"));
  const homeA = path.join(root, "codex-a");
  const homeB = path.join(root, "codex-b");
  const fileA = path.join(homeA, "sessions", "2026", "07", "12", "rollout-a.jsonl");
  const fileB = path.join(homeB, "sessions", "2026", "07", "12", "rollout-b.jsonl");
  await writeRollout(fileA, {
    session: "session-a",
    model: "gpt-6-sol",
    timestamp: "2026-07-12T01:00:00.000Z",
    total: 123,
  });
  await writeRollout(fileB, {
    session: "session-b",
    model: "gpt-6-mini",
    timestamp: "2026-07-12T02:00:00.000Z",
    total: 100,
  });
  const options = {
    homeDir: root,
    env: {},
    extraHomes: [homeA, homeB].join(path.delimiter),
    importDirs: [],
    automaticDiscoveryEnabled: false,
    pricingRefreshSchedulerEnabled: false,
  };
  return {
    root,
    homeA,
    homeB,
    fileA,
    fileB,
    options,
    databaseFile: path.join(root, "usage.sqlite"),
  };
}

async function legacyMetadata(store, fixture, asOf, databaseFile = fixture.databaseFile) {
  const oracle = new UsageStore({ ...fixture.options, databaseFile });
  await oracle.open();
  try {
    oracle.prepareMetadataProjection = () => {};
    oracle.storedMetadata = () => null;
    oracle.homes = structuredClone(store.homes);
    oracle.warnings = [...store.warnings];
    oracle.generatedAt = store.generatedAt;
    oracle.serviceTierEvidence = store.serviceTierEvidence;
    oracle.quotaSourceEvidence = store.quotaSourceEvidence;
    oracle.metadataCache = null;
    oracle.metadataObservationCache = null;
    return oracle.metadata(asOf);
  } finally {
    oracle.close();
  }
}

test("metadataHistory reads cold authority through the complete disk route", async () => {
  const fixture = await createFixture();
  const oracleFile = path.join(fixture.root, "oracle.sqlite");
  const store = new UsageStore({ ...fixture.options, databaseFile: fixture.databaseFile });
  const oracle = new UsageStore({ ...fixture.options, databaseFile: oracleFile });
  try {
    await store.sync({ options: fixture.options });
    await oracle.sync({ options: fixture.options });
    store.metadata(AS_OF);
    const coldRows = store.database
      .prepare("SELECT * FROM events ORDER BY id")
      .all()
      .map((row) => ({ ...row }));
    assert.equal(coldRows.length, 2);
    const startMs = Math.min(...coldRows.map((row) => Number(row.timestamp_ms)));
    const endMs = Math.max(...coldRows.map((row) => Number(row.timestamp_ms))) + 1;
    const candidateFile = path.join(fixture.root, "cold.sqlite");
    await createHistoryArchiveCandidate(store.database, candidateFile, { startMs, endMs });
    const plan = await prepareHistoryArchiveCommit(store.database, candidateFile);
    const committed = await store.commitHistoryArchiveEvents(plan);
    assert.equal(committed.deletedEventCount, 2);
    assert.equal(
      store.database
        .prepare("SELECT COUNT(*) AS count FROM events WHERE timestamp_ms >= ? AND timestamp_ms < ?")
        .get(startMs, endMs).count,
      0,
      "archive commit must remove the sealed hot interval",
    );
    assert.deepEqual(
      JSON.parse(store.database.prepare("SELECT value FROM store_meta WHERE key = ?").get(AUTHORITY_KEY).value),
      { formatVersion: 1, segmentIds: [committed.segmentId] },
    );

    const originalUnion = store.historyArchiveEventUnionForRange;
    let unionCalls = 0;
    store.historyArchiveEventUnionForRange = async () => {
      unionCalls += 1;
      throw new Error("metadataHistory must not fall back to the complete carrier");
    };
    let actual;
    try {
      actual = await store.metadataHistory(AS_OF);
    } finally {
      store.historyArchiveEventUnionForRange = originalUnion;
    }
    assert.equal(unionCalls, 0);
    const expected = await legacyMetadata(oracle, fixture, AS_OF, oracleFile);
    assert.deepEqual({ ...actual, generatedAt: "" }, { ...expected, generatedAt: "" });
    assert.equal(actual.eventCount, 2);
    assert.equal(actual.sessionCount, 2);
  } finally {
    oracle.close();
    store.close();
    await rm(fixture.root, { recursive: true, force: true });
  }
});
