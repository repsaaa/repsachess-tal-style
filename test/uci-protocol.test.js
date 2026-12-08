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

test("UCI finalizes the deepest contiguous rank prefix and never mixes depths", () => {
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
    assert.deepEqual(finalLines.map((line) => [line.depth, line.multipv]), [[10, 1]]);
    assert.equal(error, "", "a valid best line remains usable when later ranks do not form the same-depth prefix");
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

test("UCI starts a fresh MultiPV generation at every PV1 and finalizes only its coherent ranks", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  const updates = [];
  let finalLines = null;
  try {
    engine.requestAnalysis({ fen: START, multipv: 3, depth: 10,
      onUpdate: (lines) => updates.push(lines), onComplete: (lines) => { finalLines = lines; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 8 multipv 1 score cp 40 pv e2e4 e7e5");
    worker.emit("info depth 8 multipv 2 score cp 30 pv d2d4 d7d5");
    worker.emit("info depth 8 multipv 3 score cp 20 pv g1f3 d7d5");
    const generationOne = updates.at(-1).map((line) => line.snapshotGeneration);
    worker.emit("info depth 8 multipv 1 score cp 50 pv e2e4 c7c5");
    assert.deepEqual(updates.at(-1).map((line) => line.multipv), [1], "a new PV1 does not inherit stale ranks");
    assert.ok(updates.at(-1)[0].snapshotGeneration > generationOne[0]);
    worker.emit("info depth 8 multipv 2 score cp 45 pv d2d4 g8f6");
    worker.emit("info depth 8 multipv 3 score cp 42 pv g1f3 g8f6");
    worker.emit("bestmove e2e4");
    assert.deepEqual(finalLines.map((line) => [line.multipv, line.cp]), [[1, 50], [2, 45], [3, 42]]);
    assert.equal(new Set(finalLines.map((line) => line.snapshotGeneration)).size, 1);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI final snapshot truncates contradictory ranks without inventing a better order", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let result = null;
  try {
    engine.requestAnalysis({ fen: START, multipv: 3, depth: 10, onComplete: (lines) => { result = lines; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 20 pv e2e4 e7e5");
    worker.emit("info depth 10 multipv 2 score cp 80 pv d2d4 d7d5");
    worker.emit("info depth 10 multipv 3 score cp 10 pv g1f3 d7d5");
    worker.emit("bestmove e2e4");
    assert.deepEqual(result.map((line) => line.multipv), [1], "only the valid ordered prefix is finalized");
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("one go depth-ten search streams progressive lines, finalizes at bestmove, and then stops", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let finalLines = null;
  let partialCalls = 0;
  try {
    engine.requestAnalysis({ fen: START, multipv: 3, depth: 10,
      onUpdate: () => { partialCalls += 1; }, onComplete: (lines) => { finalLines = lines; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    assert.deepEqual(worker.commands.filter((command) => command.startsWith("go depth ")), ["go depth 10"]);
    worker.emit("info depth 1 multipv 1 score cp 40 pv e2e4 e7e5");
    worker.emit("info depth 1 multipv 2 score cp 35 pv d2d4 d7d5");
    worker.emit("info depth 1 multipv 3 score cp 30 pv g1f3 d7d5");
    worker.emit("info depth 2 multipv 1 score cp 39 pv e2e4 c7c5");
    worker.emit("info depth 2 multipv 2 score cp 34 pv d2d4 g8f6");
    assert.deepEqual(finalLines, null, "progressive lines remain provisional until bestmove at the target depth");
    worker.emit("info depth 10 multipv 1 score cp 38 pv e2e4 e7e5");
    worker.emit("info depth 10 multipv 2 score cp 33 pv d2d4 d7d5");
    assert.deepEqual(finalLines, null, "target-depth PV prefix is still provisional before bestmove");
    worker.emit("info depth 10 multipv 3 score cp 28 pv g1f3 d7d5");
    worker.emit("bestmove e2e4");
    assert.equal(partialCalls, 8, "UCI may stream validated same-depth PV prefixes to the caller");
    assert.deepEqual(finalLines.map((line) => [line.depth, line.multipv]), [[10, 1], [10, 2], [10, 3]]);
    assert.equal(engine.active, null, "bestmove ends the only search");
    worker.emit("info depth 11 multipv 1 score cp -200 pv d2d4 d7d5");
    assert.equal(finalLines[0].depth, 10, "late engine output cannot change the completed snapshot");
    assert.equal(worker.commands.filter((command) => command.startsWith("go depth ")).length, 1);
  } finally {
    engine.terminate();
    runtime.restore();
  }
});

test("UCI returns a valid depth-ten prefix if Stockfish stops before every requested MultiPV row", () => {
  const runtime = installWorker();
  const engine = new UciEngine("stockfish.js");
  let finalLines = null;
  let error = "";
  try {
    engine.requestAnalysis({ fen: START, multipv: 10, depth: 10,
      onComplete: (lines) => { finalLines = lines; }, onError: (message) => { error = message; } });
    const worker = runtime.workers[0];
    ready(engine, worker);
    worker.emit("info depth 10 multipv 1 score cp 40 pv e2e4 e7e5");
    worker.emit("info depth 10 multipv 2 score cp 35 pv d2d4 d7d5");
    worker.emit("bestmove e2e4");
    assert.deepEqual(finalLines.map((line) => [line.depth, line.multipv, line.uci]), [[10, 1, "e2e4"], [10, 2, "d2d4"]]);
    assert.equal(error, "");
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
    assert.match(error, /ни одной валидной линии/i);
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
