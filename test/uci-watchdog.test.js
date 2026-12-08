import test from "node:test";
import assert from "node:assert/strict";
import { UciEngine } from "../src/uciEngine.js";

const START_POSITION = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function installFakeRuntime() {
  const originalWorker = globalThis.Worker;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const workers = [];
  const timers = [];

  globalThis.Worker = class FakeWorker {
    commands = [];
    terminated = false;

    constructor(url) {
      this.url = url;
      workers.push(this);
    }

    postMessage(command) { this.commands.push(command); }
    terminate() { this.terminated = true; }
  };
  globalThis.setTimeout = (callback, delay) => {
    const timer = { callback, delay, cleared: false };
    timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    if (timer) timer.cleared = true;
  };

  return {
    workers,
    timers,
    restore() {
      globalThis.Worker = originalWorker;
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    }
  };
}

test("Full startup failure does not switch engines or accept stale watchdog callbacks", () => {
  const runtime = installFakeRuntime();
  const engine = new UciEngine("stockfish-full.js", 25);
  let errors = 0;
  try {
    engine.requestAnalysis({ fen: START_POSITION, onError: () => { errors += 1; } });
    const staleStartupTimer = runtime.timers[0];
    const fullWorker = runtime.workers[0];

    fullWorker.onerror({ message: "full worker failed" });
    assert.equal(runtime.workers.length, 1);
    assert.equal(engine.worker, null);
    assert.equal(errors, 1);
    assert.equal(staleStartupTimer.cleared, true);

    // Simulate a callback already queued when clearTimeout ran.
    staleStartupTimer.callback();

    assert.equal(engine.worker, null);
    assert.equal(errors, 1);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("Full analysis failure does not retry on Lite or accept a stale watchdog", () => {
  const runtime = installFakeRuntime();
  const engine = new UciEngine("stockfish-full.js", 25);
  let errors = 0;
  try {
    engine.requestAnalysis({ fen: START_POSITION, onError: () => { errors += 1; } });
    const fullWorker = runtime.workers[0];
    fullWorker.onmessage({ data: "uciok" });
    fullWorker.onmessage({ data: "readyok" });
    const staleSearchTimer = runtime.timers.filter((timer) => timer.delay === 90000).at(-1);
    const retriedJob = engine.active;
    assert.equal(staleSearchTimer.delay, 90000);

    fullWorker.onerror({ message: "full worker failed during search" });
    assert.equal(runtime.workers.length, 1);
    assert.equal(engine.worker, null);
    assert.equal(engine.active, null);
    assert.equal(errors, 1);

    // Simulate the old analysis timeout callback running after the retry began.
    staleSearchTimer.callback();

    assert.equal(engine.worker, null);
    assert.equal(engine.active, null);
    assert.notEqual(engine.active, retriedJob);
    assert.equal(errors, 1);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("an absolute search deadline expires even when info messages keep resetting the idle watchdog", () => {
  const runtime = installFakeRuntime();
  let now = 0;
  const engine = new UciEngine("stockfish-full.js", 25, 120000, () => now);
  let timeouts = 0;
  let message = "";
  try {
    engine.requestAnalysis({ fen: START_POSITION, depth: 10, onTimeout: (value) => { timeouts += 1; message = value; } });
    const worker = runtime.workers[0];
    worker.onmessage({ data: "uciok" });
    worker.onmessage({ data: "readyok" });
    const hardDeadline = runtime.timers.find((timer) => timer.delay === 120000 && !timer.cleared);
    assert.ok(hardDeadline, "a separate hard wall-clock deadline starts with the search");
    assert.equal(engine.searchTimeoutMs, 120000);

    for (let index = 0; index < 8; index += 1) {
      worker.onmessage({ data: "info depth 3 multipv 1 score cp 20 pv e2e4 e7e5" });
    }
    assert.equal(hardDeadline.cleared, false, "info traffic does not extend or clear the hard deadline");
    assert.ok(runtime.timers.filter((timer) => timer.delay === 90000).length >= 9,
      "the independent idle watchdog may continue to reset on engine traffic");

    now = 120000;
    hardDeadline.callback();
    assert.equal(worker.terminated, true);
    assert.equal(engine.active, null);
    assert.equal(timeouts, 1);
    assert.match(message, /жёсткий предел времени поиска/i);
    hardDeadline.callback();
    assert.equal(timeouts, 1, "a stale deadline callback is idempotent");
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("a silent Worker during search publishes a timeout callback so the last valid lines can be retained", () => {
  const runtime = installFakeRuntime();
  const engine = new UciEngine("stockfish-full.js", 25, 120000);
  let timeouts = 0;
  let errors = 0;
  let publishedLines = 0;
  let message = "";
  try {
    engine.requestAnalysis({ fen: START_POSITION, depth: 10,
      onUpdate: (lines) => { publishedLines = Math.max(publishedLines, lines.length); },
      onTimeout: (value) => { timeouts += 1; message = value; },
      onError: () => { errors += 1; } });
    const worker = runtime.workers[0];
    worker.onmessage({ data: "uciok" });
    worker.onmessage({ data: "readyok" });
    worker.onmessage({ data: "info depth 5 multipv 1 score cp 20 wdl 400 400 200 pv e2e4 e7e5" });
    const idleWatchdog = runtime.timers.filter((timer) => timer.delay === 90000 && !timer.cleared).at(-1);
    assert.ok(idleWatchdog, "the search idle watchdog is armed independently");

    // The worker has gone completely silent. The controller must get its
    // timeout path so it can freeze the last coherent snapshot as partial.
    idleWatchdog.callback();
    assert.equal(timeouts, 1);
    assert.match(message, /долго не отвечает во время поиска/i);
    assert.equal(publishedLines, 1, "the last valid PV reached the timeout handler for partial finalization");
    assert.equal(errors, 0, "silent search is not reported as an ordinary startup/worker error");
    assert.equal(worker.terminated, true);
    assert.equal(engine.active, null);
    idleWatchdog.callback();
    assert.equal(timeouts, 1, "stale idle callbacks are idempotent");
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("an idle timeout from a cancelled Worker restarts it for the newest queued FEN", () => {
  const runtime = installFakeRuntime();
  const engine = new UciEngine("stockfish-full.js", 25, 120000);
  let errors = 0;
  let timeouts = 0;
  try {
    engine.requestAnalysis({ fen: START_POSITION, depth: 10,
      onTimeout: () => { timeouts += 1; }, onError: () => { errors += 1; } });
    const oldWorker = runtime.workers[0];
    oldWorker.onmessage({ data: "uciok" });
    oldWorker.onmessage({ data: "readyok" });
    const nextFen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    engine.requestAnalysis({ fen: nextFen, depth: 10,
      onTimeout: () => { timeouts += 1; }, onError: () => { errors += 1; } });
    const idleWatchdog = runtime.timers.filter((timer) => timer.delay === 90000 && !timer.cleared).at(-1);
    assert.equal(engine.active.cancelled, true);
    assert.equal(engine.pending.fen, nextFen);

    idleWatchdog.callback();
    assert.equal(oldWorker.terminated, true);
    assert.equal(runtime.workers.length, 2);
    assert.equal(engine.pending.fen, nextFen, "the newest FEN remains queued through Worker recovery");
    assert.equal(timeouts, 0, "an abandoned search timeout does not fail the new position");
    assert.equal(errors, 0);

    const replacement = runtime.workers[1];
    replacement.onmessage({ data: "uciok" });
    replacement.onmessage({ data: "readyok" });
    assert.equal(engine.active.fen, nextFen);
    assert.ok(replacement.commands.includes("position fen " + nextFen));
    assert.ok(replacement.commands.includes("go depth 10"));
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("bestmove clears the absolute deadline so it cannot fail a finished analysis", () => {
  const runtime = installFakeRuntime();
  const engine = new UciEngine("stockfish-full.js", 25, 120000);
  let errors = 0;
  let completed = 0;
  try {
    engine.requestAnalysis({ fen: START_POSITION, depth: 10, multipv: 1,
      onComplete: () => { completed += 1; }, onError: () => { errors += 1; } });
    const worker = runtime.workers[0];
    worker.onmessage({ data: "uciok" });
    worker.onmessage({ data: "readyok" });
    const hardDeadline = runtime.timers.find((timer) => timer.delay === 120000 && !timer.cleared);
    worker.onmessage({ data: "info depth 10 multipv 1 score cp 20 wdl 400 400 200 pv e2e4 e7e5" });
    worker.onmessage({ data: "bestmove e2e4" });
    assert.equal(completed, 1);
    assert.equal(hardDeadline.cleared, true);
    hardDeadline.callback();
    assert.equal(errors, 0);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("a delayed deadline timer cannot accept bestmove after the monotonic wall-clock limit", () => {
  const runtime = installFakeRuntime();
  let now = 100;
  const engine = new UciEngine("stockfish-full.js", 25, 1000, () => now);
  let timeouts = 0;
  let completed = 0;
  try {
    engine.requestAnalysis({ fen: START_POSITION, depth: 10, multipv: 1,
      onComplete: () => { completed += 1; }, onTimeout: (message) => {
        timeouts += 1;
        assert.match(message, /жёсткий предел времени поиска/i);
      } });
    const worker = runtime.workers[0];
    worker.onmessage({ data: "uciok" });
    worker.onmessage({ data: "readyok" });
    const deadline = runtime.timers.find((timer) => timer.delay === 1000 && !timer.cleared);
    assert.ok(deadline);

    // Model browser suspension: the timeout callback has not run, but a queued
    // bestmove is delivered after the monotonic search deadline.
    now += 1001;
    worker.onmessage({ data: "info depth 10 multipv 1 score cp 20 wdl 400 400 200 pv e2e4 e7e5" });
    worker.onmessage({ data: "bestmove e2e4" });
    assert.equal(completed, 0, "late UCI messages must not beat a delayed timer callback");
    assert.equal(timeouts, 1);
    assert.equal(worker.terminated, true);
    assert.equal(engine.active, null);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("a hung cancelled Worker is replaced so the newest queued position can continue", () => {
  const runtime = installFakeRuntime();
  let now = 0;
  const engine = new UciEngine("stockfish-full.js", 25, 1000, () => now);
  let errors = 0;
  try {
    engine.requestAnalysis({ fen: START_POSITION, depth: 10, onError: () => { errors += 1; } });
    const oldWorker = runtime.workers[0];
    oldWorker.onmessage({ data: "uciok" });
    oldWorker.onmessage({ data: "readyok" });
    const newFen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    engine.requestAnalysis({ fen: newFen, depth: 10, onError: () => { errors += 1; } });
    const deadline = runtime.timers.find((timer) => timer.delay === 1000 && !timer.cleared);
    assert.equal(engine.active.cancelled, true);
    assert.equal(engine.pending.fen, newFen);

    now = 1001;
    deadline.callback();
    assert.equal(oldWorker.terminated, true);
    assert.equal(runtime.workers.length, 2, "the latest queued position gets a replacement Worker");
    assert.equal(errors, 0, "an abandoned search timeout does not fail the new position");
    const replacement = runtime.workers[1];
    replacement.onmessage({ data: "uciok" });
    replacement.onmessage({ data: "readyok" });
    assert.equal(engine.active.fen, newFen);
    assert.ok(replacement.commands.includes("position fen " + newFen));
    assert.ok(replacement.commands.includes("go depth 10"));
  } finally {
    engine.terminate();
    runtime.restore();
  }
});
