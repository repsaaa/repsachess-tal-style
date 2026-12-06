const { spawn } = require("node:child_process");
const path = require("node:path");
const stockfishFactory = require("stockfish");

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
    send("setoption name Threads value 1", "setoption name Hash value 64", "setoption name UCI_ShowWDL value true", "setoption name MultiPV value 3", "isready");
    return;
  }
  if (line === "readyok" && stage === "ready-multipv") {
    stage = "multipv";
    send("position startpos", "go depth 8");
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
    const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
    multipvCount = Math.max(multipvCount, multipv);
    if (/\bwdl\s+\d+\s+\d+\s+\d+/.test(line)) sawWdl = true;
    return;
  }
  if (line.startsWith("info depth") && stage === "root" && /\bpv\s+a1b1(?:\s|$)/.test(line)) {
    sawRestrictedPv = true;
    return;
  }
  if (!line.startsWith("bestmove ")) return;
  const bestmove = line.match(/^bestmove\s+(\S+)/)?.[1] || "";
  if (stage === "multipv") {
    if (multipvCount < 3 || !sawWdl) return finish(new Error("Full engine did not provide MultiPV 3 with WDL."));
    stage = "ready-restricted";
    send("setoption name MultiPV value 1", "isready");
  } else if (stage === "restricted") {
    if (bestmove !== "d2d4") return finish(new Error("Full engine ignored searchmoves d2d4."));
    stage = "ready-root";
    send("isready");
  } else if (stage === "root") {
    if (bestmove !== "a1b1" || !sawRestrictedPv) return finish(new Error("Full engine failed legal root-move verification for a1b1."));
    console.log("Stockfish 19 Full process smoke passed (MultiPV 3, WDL, restricted root moves). ");
    finish();
    child.stdin.end("quit\n");
  }
}

send("uci");
