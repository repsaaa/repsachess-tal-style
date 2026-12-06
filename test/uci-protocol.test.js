import test from "node:test";
import assert from "node:assert/strict";
import { UciEngine } from "../src/uciEngine.js";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const MATE = "7k/6Q1/6K1/8/8/8/8/8 b - - 0 1";

function installWorker() {
  const previous = { Worker: globalThis.Worker, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const workers = [];
  globalThis.Worker = class FakeWorker {
    commands = [];
    terminated = false;
    constructor(url) { this.url = url; workers.push(this); }
    postMessage(command) { this.commands.push(command); }
    terminate() { this.terminated = true; }
    emit(data) { this.onmessage?.({ data }); }
  };
  globalThis.setTimeout = (callback, delay) => ({ callback, delay, cleared: false });
  globalThis.clearTimeout = (timer) => { if (timer) timer.cleared = true; };
  return {
    workers,
    restore() {
      globalThis.Worker = previous.Worker;
      globalThis.setTimeout = previous.setTimeout;
      globalThis.clearTimeout = previous.clearTimeout;
    }
  };
}

function ready(engine, worker) {
  worker.emit("uciok");
  worker.emit("readyok");
  assert.equal(engine.ready, true);
}

test("UCI rejects mixed-depth or bound-only MultiPV as a final result", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let finalLines = null;
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 2, depth: 10, onComplete: (lines) => { finalLines = lines; }, onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 25 pv e2e4 e7e5");
    worker.emit("info depth 9 multipv 2 score cp 18 pv d2d4 d7d5");
    worker.emit("bestmove e2e4");
    assert.equal(finalLines, null);
    assert.match(error, /полный и сопоставимый MultiPV/i);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI chooses the latest complete same-depth MultiPV snapshot", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let result = null;
  try {
    engine.requestAnalysis({ fen: START, multipv: 2, depth: 10, onComplete: (lines) => { result = lines; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 8 multipv 1 score cp 25 pv e2e4 e7e5");
    worker.emit("info depth 8 multipv 2 score cp 18 pv d2d4 d7d5");
    worker.emit("info depth 9 multipv 1 score cp 22 pv e2e4 c7c5");
    worker.emit("bestmove e2e4");
    assert.deepEqual(result.map((line) => [line.multipv, line.depth, line.uci]), [
      [1, 8, "e2e4"], [2, 8, "d2d4"]
    ]);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI handles a terminal position without an infinite analysis mode", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let result = null;
  try {
    engine.requestAnalysis({ fen: MATE, depth: 40, onComplete: (lines) => { result = lines; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    assert.ok(worker.commands.includes("go depth 40"));
    worker.emit("bestmove (none)");
    assert.deepEqual(result, []);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects malformed FEN before starting a Worker", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: "not a fen", onError: (message) => { error = message; } });
    assert.match(error, /Некорректная FEN/i);
    assert.equal(runtime.workers.length, 0);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects an undefined searchmoves entry before starting a Worker", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, rootMoves: [undefined], onError: (message) => { error = message; } });
    assert.match(error, /searchmoves содержит нелегальный ход/i);
    assert.equal(runtime.workers.length, 0);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects a returned MultiPV root outside requested searchmoves", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 1, depth: 10, rootMoves: ["e2e4"], onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 20 pv d2d4 d7d5");
    worker.emit("bestmove d2d4");
    assert.match(error, /нелегальный ход в principal variation/i);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects an illegal continuation inside a returned PV", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 1, depth: 10, onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 20 pv e2e4 a1a8");
    worker.emit("bestmove e2e4");
    assert.match(error, /полный и сопоставимый MultiPV/i);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI rejects bestmove that disagrees with the completed MultiPV snapshot", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 1, depth: 10, onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 20 pv e2e4 e7e5");
    worker.emit("bestmove d2d4");
    assert.match(error, /не совпал с завершённым MultiPV/i);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});
