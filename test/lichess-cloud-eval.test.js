import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { LichessCloudEvalClient, formatCloudEvaluation } from "../src/lichessCloudEval.js";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const afterE4 = () => {
  const game = new Chess(START);
  game.move("e4");
  return game.fen();
};
const afterE4E5 = () => {
  const game = new Chess(START);
  game.move("e4");
  game.move("e5");
  return game.fen();
};
const jsonResponse = (status, data, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (name) => headers[name] ?? headers[name.toLowerCase()] ?? null },
  json: async () => data
});

test("requests each canonical FEN at most once and caches cloud hits", async () => {
  let calls = 0;
  const client = new LichessCloudEvalClient({ fetchImpl: async (url) => {
    calls += 1;
    assert.equal(new URL(url).searchParams.get("multiPv"), "3");
    return jsonResponse(200, {
      fen: START,
      depth: 44,
      knodes: 12500,
      pvs: [{ moves: "e2e4 e7e5", cp: 18 }, { moves: "d2d4 d7d5", cp: 12 }]
    });
  } });
  const first = client.request(START);
  const samePositionDifferentFullmove = client.request(START.replace(" 0 1", " 0 9"));
  assert.equal(first, samePositionDifferentFullmove, "fullmove number is not part of canonical position identity");
  const result = await first;
  assert.equal(result.status, "hit");
  assert.equal(result.depth, 44);
  assert.deepEqual(result.lines.map((line) => line.moves), [["e4", "e5"], ["d4", "d5"]]);
  assert.equal(calls, 1);
  assert.equal(await client.request(START), result);
  assert.equal(calls, 1);
});

test("serializes requests so only one Cloud Eval call is active", async () => {
  const pending = [];
  let active = 0;
  let maxActive = 0;
  const client = new LichessCloudEvalClient({ fetchImpl: () => new Promise((resolve) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    pending.push(() => {
      active -= 1;
      resolve(jsonResponse(404, {}));
    });
  }) });
  const first = client.request(START);
  const second = client.request(afterE4());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pending.length, 1);
  pending.shift()();
  assert.equal((await first).status, "miss");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pending.length, 1);
  pending.shift()();
  assert.equal((await second).status, "miss");
  assert.equal(maxActive, 1);
});

test("caches misses and failures without breaking local analysis", async () => {
  let calls = 0;
  const client = new LichessCloudEvalClient({ fetchImpl: async () => {
    calls += 1;
    return jsonResponse(404, {});
  } });
  assert.equal((await client.request(START)).status, "miss");
  assert.equal((await client.request(START)).status, "miss");
  assert.equal(calls, 1);

  const failed = new LichessCloudEvalClient({ fetchImpl: async () => { throw new Error("offline"); } });
  assert.equal((await failed.request(START)).status, "unavailable");
  assert.equal((await failed.request(START)).status, "unavailable");
});

test("a 429 honors a longer server Retry-After and makes no automatic retries", async () => {
  let now = 1_000;
  let calls = 0;
  const client = new LichessCloudEvalClient({
    now: () => now,
    fetchImpl: async () => {
      calls += 1;
      return calls === 1
        ? jsonResponse(429, {}, { "Retry-After": "120" })
        : jsonResponse(404, {});
    }
  });
  const limited = await client.request(START);
  assert.equal(limited.status, "rate-limited");
  assert.equal(limited.retryAt, 121_000);
  assert.equal((await client.request(afterE4())).status, "rate-limited");
  assert.equal(calls, 1, "queued FEN is not sent during server cooldown");
  assert.equal((await client.request(START)).status, "rate-limited", "the original FEN is not retried automatically");
  assert.equal(calls, 1);
  now = 121_001;
  assert.equal((await client.request(afterE4E5())).status, "miss");
  assert.equal(calls, 2);
});

test("rejects invalid FEN and malformed or illegal cached lines", async () => {
  let calls = 0;
  const client = new LichessCloudEvalClient({ fetchImpl: async () => {
    calls += 1;
    return jsonResponse(200, {
      depth: 20,
      pvs: [
        { moves: "e2e5", cp: 12 },
        { moves: "e2e4 e7e5", cp: 12, mate: 3 },
        { moves: "e2e4 e7e5", cp: null, mate: null }
      ]
    });
  } });
  assert.equal((await client.request("not a fen")).status, "invalid");
  assert.equal(calls, 0);
  assert.equal((await client.request(START)).status, "miss");
  assert.equal(calls, 1);
});

test("formats Lichess white-perspective scores from the side to move", () => {
  assert.equal(formatCloudEvaluation({ cp: 25, mate: null }, "w"), "+0.25");
  assert.equal(formatCloudEvaluation({ cp: 25, mate: null }, "b"), "−0.25");
  assert.equal(formatCloudEvaluation({ cp: null, mate: 3 }, "w"), "M3");
  assert.equal(formatCloudEvaluation({ cp: null, mate: 3 }, "b"), "−M3");
});
