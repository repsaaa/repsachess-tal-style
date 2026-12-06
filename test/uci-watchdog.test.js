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
    const staleSearchTimer = runtime.timers.at(-1);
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
