const { spawn } = require("node:child_process");
const path = require("node:path");
const stockfishFactory = require("stockfish");
const { performance } = require("node:perf_hooks");

async function main() {
const { ANALYSIS_TARGET_DEPTH: TARGET_DEPTH, ANALYSIS_RECOMMENDATION_COUNT: MULTIPV,
  ANALYSIS_SKILL_LEVEL, ANALYSIS_LIMIT_STRENGTH, ANALYSIS_SHOW_WDL } = await import("../src/analysisConfig.js");
const enginePath = stockfishFactory.findEngine("single");
if (!enginePath) throw new Error("Stockfish 19 Full single-threaded engine was not found.");

const child = spawn(process.execPath, [enginePath], {
  cwd: path.dirname(enginePath),
  stdio: ["pipe", "pipe", "pipe"]
});

let buffer = "";
let stage = "uci";
let sawRestrictedPv = false;
let timer;
let stderr = "";
let done = false;
const startedAt = performance.now();
let searchStartedAt = 0;
let uciReadyAt = 0;
let earlyDepth = null;
let firstDepth3 = null;
const earlyGenerationsByDepth = new Map();
let blackSearchStartedAt = 0;
let blackDepth = null;
const blackGenerationsByDepth = new Map();
let whiteBestMove = null;
let childSearchStartedAt = 0;
let childDepth = null;
let childSawWdl = false;
const advertisedOptions = new Set();

function send(...commands) {
  for (const command of commands) child.stdin.write(command + "\n");
}

function recordMultiPvLine(groupsByDepth, expectedPvs, depth, multipv, uci, hasWdl, elapsedMs) {
  let groups = groupsByDepth.get(depth);
  if (!groups) groupsByDepth.set(depth, groups = []);
  if (multipv === 1) groups.push(new Map());
  const generation = groups.at(-1);
  if (!generation) return;
  generation.set(multipv, { uci, hasWdl, elapsedMs: generation.size === 0 ? elapsedMs : null });
  if (generation.size === expectedPvs) generation.elapsedMs = elapsedMs;
}

function matchingFullGeneration(groupsByDepth, depth, expected, bestmove) {
  const generations = groupsByDepth.get(depth) || [];
  return [...generations].reverse().find((generation) => generation.size === expected &&
    generation.get(1)?.uci === bestmove && [...generation.values()].every((line) => line.hasWdl)) || null;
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

timer = setTimeout(() => finish(new Error("Stockfish 19 Full process smoke test timed out.")), 240000);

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
  if (/^option name skill level\b/i.test(line)) advertisedOptions.add("skill-level");
  if (/^option name uci_limitstrength\b/i.test(line)) advertisedOptions.add("limit-strength");
  if (line === "uciok" && stage === "uci") {
    if (!advertisedOptions.has("skill-level") || !advertisedOptions.has("limit-strength")) {
      return finish(new Error("Stockfish Full did not advertise Skill Level and UCI_LimitStrength options."));
    }
    stage = "ready-multipv";
    send("setoption name Threads value 1", "setoption name Hash value 128", "setoption name Skill Level value " + ANALYSIS_SKILL_LEVEL,
      "setoption name UCI_LimitStrength value " + ANALYSIS_LIMIT_STRENGTH, "setoption name UCI_ShowWDL value " + ANALYSIS_SHOW_WDL,
      "setoption name MultiPV value " + MULTIPV, "isready");
    return;
  }
  if (line === "readyok" && stage === "ready-multipv") {
    stage = "multipv";
    uciReadyAt = performance.now();
    searchStartedAt = uciReadyAt;
    send("position startpos", "go depth " + TARGET_DEPTH);
    return;
  }
  if (line === "readyok" && stage === "ready-black") {
    stage = "black";
    blackSearchStartedAt = performance.now();
    send("position fen rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", "go depth " + TARGET_DEPTH);
    return;
  }
  if (line === "readyok" && stage === "ready-child") {
    stage = "child";
    childSearchStartedAt = performance.now();
    send("position startpos moves " + whiteBestMove, "go depth " + TARGET_DEPTH);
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
  if (line === "readyok" && stage === "ready-terminal-mate") {
    stage = "terminal-mate";
    send("position fen 7k/6Q1/6K1/8/8/8/8/8 b - - 0 1", "go depth 1");
    return;
  }
  if (line === "readyok" && stage === "ready-terminal-stalemate") {
    stage = "terminal-stalemate";
    send("position fen k7/8/1QK5/8/8/8/8/8 b - - 0 1", "go depth 1");
    return;
  }
  if (line.startsWith("info depth") && (stage === "multipv" || stage === "black")) {
    const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1] || 0);
    const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
    const black = stage === "black";
    const groups = black ? blackGenerationsByDepth : earlyGenerationsByDepth;
    const searchStart = black ? blackSearchStartedAt : searchStartedAt;
    const uci = line.match(/\bpv\s+([a-h][1-8][a-h][1-8][qrbn]?)/)?.[1] || "";
    const hasWdl = /\bwdl\s+\d+\s+\d+\s+\d+/.test(line);
    recordMultiPvLine(groups, MULTIPV, depth, multipv, uci, hasWdl, Math.round(performance.now() - searchStart));
    if (!black && depth === 3) {
      const generation = [...(groups.get(depth) || [])].reverse().find((candidate) => candidate.size === MULTIPV &&
        [...candidate.values()].every((entry) => entry.hasWdl));
      if (generation && !firstDepth3) firstDepth3 = { depth, elapsedMs: generation.elapsedMs };
    }
    return;
  }
  if (line.startsWith("info depth") && stage === "root" && /\bpv\s+a1b1(?:\s|$)/.test(line)) {
    sawRestrictedPv = true;
    return;
  }
  if (line.startsWith("info depth") && stage === "child") {
    const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1] || 0);
    if (depth === TARGET_DEPTH && /\bwdl\s+\d+\s+\d+\s+\d+/.test(line) && /\bpv\s+[a-h][1-8][a-h][1-8][qrbn]?/.test(line)) {
      childDepth = { depth, elapsedMs: Math.round(performance.now() - childSearchStartedAt) };
      childSawWdl = true;
    }
    return;
  }
  if (!line.startsWith("bestmove ")) return;
  const bestmove = line.match(/^bestmove\s+(\S+)/)?.[1] || "";
  if (stage === "multipv") {
    const generation = matchingFullGeneration(earlyGenerationsByDepth, TARGET_DEPTH, MULTIPV, bestmove);
    if (!generation) {
      return finish(new Error("Stockfish Full did not complete all five same-depth MultiPV lines at target depth " + TARGET_DEPTH + " with WDL."));
    }
    earlyDepth = { depth: TARGET_DEPTH, elapsedMs: generation.elapsedMs };
    whiteBestMove = bestmove;
    stage = "ready-child";
    send("setoption name MultiPV value 1", "isready");
  } else if (stage === "child") {
    if (!childDepth || !childSawWdl || bestmove === "(none)") return finish(new Error("Stockfish Full did not return a real target-depth child-position evaluation with WDL."));
    stage = "ready-black";
    send("setoption name MultiPV value " + MULTIPV, "isready");
  } else if (stage === "black") {
    const generation = matchingFullGeneration(blackGenerationsByDepth, TARGET_DEPTH, MULTIPV, bestmove);
    if (!generation) {
      return finish(new Error("Stockfish Full did not complete five coherent black-to-move lines at target depth " + TARGET_DEPTH + " with WDL."));
    }
    blackDepth = { depth: TARGET_DEPTH, elapsedMs: generation.elapsedMs };
    stage = "ready-restricted";
    send("setoption name MultiPV value 1", "isready");
  } else if (stage === "restricted") {
    if (bestmove !== "d2d4") return finish(new Error("Full engine ignored searchmoves d2d4."));
    stage = "ready-root";
    send("isready");
  } else if (stage === "root") {
    if (bestmove !== "a1b1" || !sawRestrictedPv) return finish(new Error("Full engine failed legal root-move verification for a1b1."));
    stage = "ready-terminal-mate";
    send("isready");
  } else if (stage === "terminal-mate") {
    if (bestmove !== "(none)") return finish(new Error("Full engine did not report no move for the checkmate test position."));
    stage = "ready-terminal-stalemate";
    send("isready");
  } else if (stage === "terminal-stalemate") {
    if (bestmove !== "(none)") return finish(new Error("Full engine did not report no move for the stalemate test position."));
    if (!firstDepth3) return finish(new Error("Stockfish Full did not emit a complete depth-3 MultiPV snapshot."));
    console.log("Stockfish 19 Full process smoke passed (Threads=1, Hash=128 MB, Skill Level=" + ANALYSIS_SKILL_LEVEL +
      ", UCI_LimitStrength=" + ANALYSIS_LIMIT_STRENGTH + ", UCI_ShowWDL=" + ANALYSIS_SHOW_WDL + ", MultiPV=" + MULTIPV +
      ", target=" + TARGET_DEPTH + " ply, white/black snapshots, restricted root moves).");
    console.log("Actual Full-process white PV 1–5 first complete snapshot at depth " + firstDepth3.depth + " in " + firstDepth3.elapsedMs + " ms after search start; final target depth " + earlyDepth.depth + " in " + earlyDepth.elapsedMs + " ms.");
    console.log("UCI ready in " + Math.round(uciReadyAt - startedAt) + " ms; actual Full-process white PV 1–5 at depth " + earlyDepth.depth +
      " in " + earlyDepth.elapsedMs + " ms after search start, " +
      Math.round(uciReadyAt - startedAt + earlyDepth.elapsedMs) + " ms from process launch (real engine process/WebAssembly timing; not app UI timing).");
    console.log("Actual Full-process black-to-move PV 1–5 at depth " + blackDepth.depth + " in " + blackDepth.elapsedMs + " ms.");
    console.log("Actual Full-process post-e4 child evaluation at depth " + childDepth.depth + " in " + childDepth.elapsedMs + " ms (single PV with WDL). Checkmate and stalemate both returned bestmove (none).");
    finish();
    child.stdin.end("quit\n");
  }
}

send("uci");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
