import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { cloudResultAsMultiPvSnapshot, LichessCloudEvalClient, formatCloudEvaluation } from "../src/lichessCloudEval.js";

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
const jsonResponse = (status, data, headers = {}, url = "") => ({
  status,
  ok: status >= 200 && status < 300,
  url,
  redirected: false,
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

test("drops queued positions that became stale before their request starts", async () => {
  let releaseFirst;
  const requestedFens = [];
  let current = START;
  const client = new LichessCloudEvalClient({ fetchImpl: (url) => {
    const fen = new URL(url).searchParams.get("fen");
    requestedFens.push(fen);
    if (requestedFens.length === 1) return new Promise((resolve) => { releaseFirst = () => resolve(jsonResponse(404, {})); });
    return Promise.resolve(jsonResponse(404, {}));
  } });
  const first = client.request(START);
  const staleFen = afterE4();
  const stale = client.request(staleFen, { isCurrent: () => current === staleFen });
  current = afterE4E5();
  await new Promise((resolve) => setImmediate(resolve));
  releaseFirst();
  assert.equal((await first).status, "miss");
  assert.equal((await stale).status, "stale");
  assert.deepEqual(requestedFens, [START], "stale queued FEN is not sent");
  assert.equal((await client.request(staleFen)).status, "miss", "a dropped queue entry does not poison the session cache");
  assert.equal(requestedFens.length, 2);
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

  let failures = 0;
  const failed = new LichessCloudEvalClient({ fetchImpl: async () => {
    failures += 1;
    if (failures === 1) throw new Error("offline");
    return jsonResponse(404, {});
  } });
  assert.equal((await failed.request(START)).status, "unavailable");
  assert.equal((await failed.request(START)).status, "unavailable");
  assert.equal((await failed.retry(START)).status, "miss", "a user-initiated retry may recover a transient failure");
  assert.equal(failures, 2);
});

test("Cloud Eval timeout resolves as unavailable so the caller can fall back locally", async () => {
  const client = new LichessCloudEvalClient({ timeoutMs: 5, fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }) });
  const result = await client.request(START);
  assert.equal(result.status, "unavailable");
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
  assert.equal((await client.retry(START)).status, "miss", "the original FEN can be retried manually after cooldown");
  assert.equal(calls, 3);
});

test("a 429 without an exposed retry header still blocks manual retry for one minute", async () => {
  let now = 5_000;
  let calls = 0;
  const client = new LichessCloudEvalClient({ now: () => now, fetchImpl: async () => {
    calls += 1;
    return calls === 1 ? jsonResponse(429, {}) : jsonResponse(404, {});
  } });
  const limited = await client.request(START);
  assert.equal(limited.retryAt, 65_000);
  now = 64_999;
  assert.equal((await client.retry(START)).status, "rate-limited");
  assert.equal(calls, 1);
  now = 65_000;
  assert.equal((await client.retry(START)).status, "miss");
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

test("refuses redirected Cloud Eval responses", async () => {
  let options;
  const client = new LichessCloudEvalClient({ fetchImpl: async (url, fetchOptions) => {
    options = fetchOptions;
    return { ...jsonResponse(200, { depth: 30, pvs: [{ moves: "e2e4", cp: 10 }] }),
      redirected: true, url: "https://example.invalid/api/cloud-eval" };
  } });
  assert.equal((await client.request(START)).status, "unavailable");
  assert.equal(options.redirect, "error");
});

test("formats Lichess scores from White's perspective to match the evaluation bar", () => {
  assert.equal(formatCloudEvaluation({ cp: 25, mate: null }), "+0.25");
  assert.equal(formatCloudEvaluation({ cp: 25, mate: null }, "b"), "+0.25", "side-to-move does not invert white POV data");
  assert.equal(formatCloudEvaluation({ cp: null, mate: 3 }), "M3");
  assert.equal(formatCloudEvaluation({ cp: null, mate: -3 }, "b"), "−M3");
});

test("cloud evaluations preserve PV rank and convert white score to UCI side-to-move perspective", async () => {
  const client = new LichessCloudEvalClient({ fetchImpl: async (url) => jsonResponse(200, {
    fen: afterE4(), depth: 24, pvs: [
      { moves: "d7d5 d2d4", cp: -32, wdl: [700, 200, 100] },
      { moves: "g8f6 d2d4", cp: -35 },
      { moves: "e7e5 d2d4", cp: -40 }
    ]
  }, {}, url.href) });
  const result = await client.request(afterE4());
  const snapshot = cloudResultAsMultiPvSnapshot(result, afterE4());
  assert.deepEqual(snapshot.map((line) => [line.depth, line.multipv, line.uci, line.cp]), [
    [24, 1, "d7d5", 32], [24, 2, "g8f6", 35], [24, 3, "e7e5", 40]
  ]);
  assert.deepEqual(snapshot[0].wdl, [100, 200, 700], "Cloud WDL is converted to the side-to-move perspective for the shared scale");
  assert.equal(cloudResultAsMultiPvSnapshot({ ...result, lines: result.lines.slice(0, 2) }, afterE4()), null,
    "two cached lines cannot be promoted into a three-line recommendation set");
});

test("an invalid Cloud Eval rank is not compacted into a false complete MultiPV set", async () => {
  const client = new LichessCloudEvalClient({ fetchImpl: async (url) => jsonResponse(200, {
    fen: START, depth: 20, pvs: [
      { moves: "e2e5", cp: 10 },
      { moves: "d2d4 d7d5", cp: 8 },
      { moves: "g1f3 d7d5", cp: 5 }
    ]
  }, {}, url.href) });
  const result = await client.request(START);
  assert.equal(result.lines.length, 2);
  assert.equal(cloudResultAsMultiPvSnapshot(result, START), null);
});
