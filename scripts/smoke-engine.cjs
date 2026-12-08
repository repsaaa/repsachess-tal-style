const { spawn } = require("node:child_process");
const path = require("node:path");
const stockfishFactory = require("stockfish");
const { performance } = require("node:perf_hooks");

const enginePath = stockfishFactory.findEngine("single");
if (!enginePath) throw new Error("Stockfish 19 Full single-threaded engine was not found.");

const child = spawn(process.execPath, [enginePath], {
  cwd: path.dirname(enginePath),
  stdio: ["pipe", "pipe", "pipe"]
});

let buffer = "";
let stage = "uci";
let multipvCount = 0;
let sawWdl = false;
let sawRestrictedPv = false;
let timer;
let stderr = "";
let done = false;
const startedAt = performance.now();
let searchStartedAt = 0;
let uciReadyAt = 0;
let earlyDepth = null;
const earlyRanksByDepth = new Map();

function send(...commands) {
  for (const command of commands) child.stdin.write(command + "\n");
}

function finish(error) {
  if (done) return;
  done = true;
  clearTimeout(timer);
  if (error) {
    child.kill();
    console.error(error.message || error);
    if (stderr.trim()) console.error(stderr.trim());
    process.exitCode = 1;
  }
}

timer = setTimeout(() => finish(new Error("Stockfish 19 Full process smoke test timed out.")), 120000);

child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  const lines = buffer.split(/\r?\n/);
  buffer = lines.pop() || "";
  for (const line of lines) processLine(line.trim());
});
child.stderr.setEncoding("utf8");
child.stderr.on("data", (chunk) => { stderr += chunk; });
child.on("error", (error) => finish(error));
child.on("exit", (code, signal) => {
  if (!done && code !== 0) finish(new Error("Stockfish Full exited with code " + code + " signal " + signal + "."));
});

function processLine(line) {
  if (!line) return;
  if (line === "uciok" && stage === "uci") {
    stage = "ready-multipv";
    send("setoption name Threads value 1", "setoption name Hash value 128", "setoption name UCI_ShowWDL value true", "setoption name MultiPV value 10", "isready");
    return;
  }
  if (line === "readyok" && stage === "ready-multipv") {
    stage = "multipv";
    uciReadyAt = performance.now();
    searchStartedAt = uciReadyAt;
    send("position startpos", "go depth 10");
    return;
  }
  if (line === "readyok" && stage === "ready-restricted") {
    stage = "restricted";
    send("position startpos", "go depth 8 searchmoves d2d4");
    return;
  }
  if (line === "readyok" && stage === "ready-root") {
    stage = "root";
    send("position fen r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7", "go depth 8 searchmoves a1b1");
    return;
  }
  if (line.startsWith("info depth") && stage === "multipv") {
    const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1] || 0);
    const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
    multipvCount = Math.max(multipvCount, multipv);
    if (/\bwdl\s+\d+\s+\d+\s+\d+/.test(line)) sawWdl = true;
    let ranks = earlyRanksByDepth.get(depth);
    if (!ranks) earlyRanksByDepth.set(depth, ranks = new Set());
    ranks.add(multipv);
    if (depth === 10 && ranks.size === 10) {
      earlyDepth = { depth, elapsedMs: Math.round(performance.now() - searchStartedAt) };
    }
    return;
  }
  if (line.startsWith("info depth") && stage === "root" && /\bpv\s+a1b1(?:\s|$)/.test(line)) {
    sawRestrictedPv = true;
    return;
  }
  if (!line.startsWith("bestmove ")) return;
  const bestmove = line.match(/^bestmove\s+(\S+)/)?.[1] || "";
  if (stage === "multipv") {
    if (multipvCount < 10 || !sawWdl || earlyRanksByDepth.get(10)?.size !== 10 || !earlyDepth) {
      return finish(new Error("Full engine did not complete all ten same-depth MultiPV lines at depth ten with WDL."));
    }
    stage = "ready-restricted";
    send("setoption name MultiPV value 1", "isready");
  } else if (stage === "restricted") {
    if (bestmove !== "d2d4") return finish(new Error("Full engine ignored searchmoves d2d4."));
    stage = "ready-root";
    send("isready");
  } else if (stage === "root") {
    if (bestmove !== "a1b1" || !sawRestrictedPv) return finish(new Error("Full engine failed legal root-move verification for a1b1."));
    console.log("Stockfish 19 Full process smoke passed (Threads=1, Hash=128 MB, MultiPV=10, complete depth-ten snapshot, WDL, restricted root moves).");
    console.log("UCI ready in " + Math.round(uciReadyAt - startedAt) + " ms; complete same-depth PV 1–10 at depth " + earlyDepth.depth +
      " in " + earlyDepth.elapsedMs + " ms after search start, " +
      Math.round(uciReadyAt - startedAt + earlyDepth.elapsedMs) + " ms from process launch (process/WebAssembly smoke, not browser or app UI timing).");
    finish();
    child.stdin.end("quit\n");
  }
}

send("uci");
