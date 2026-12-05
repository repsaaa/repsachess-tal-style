let finished = false;
let stage = 0;
let sawCandidate = false;
let sawWdl = false;
let restrictedBestMove = "";
let stockfish;

const timeout = setTimeout(() => {
  if (finished) return;
  finished = true;
  stockfish?.terminate();
  console.error("Stockfish smoke test timed out.");
  process.exitCode = 1;
}, 45000);

stockfish = require("stockfish")("lite-single", (line) => {
  const text = String(line);
  if (text.includes("uciok") && stage === 0) {
    stage = 1;
    stockfish.processCommand("setoption name Threads value 1");
    stockfish.processCommand("setoption name Hash value 64");
    stockfish.processCommand("setoption name UCI_ShowWDL value true");
    stockfish.processCommand("setoption name MultiPV value 3");
    stockfish.processCommand("isready");
    return;
  }
  if (text.includes("readyok") && stage === 1) {
    stage = 2;
    stockfish.processCommand("position startpos");
    stockfish.processCommand("go depth 8");
    return;
  }
  if (text.includes("readyok") && stage === 3) {
    stage = 4;
    stockfish.processCommand("position startpos");
    stockfish.processCommand("go depth 8 searchmoves d2d4");
    return;
  }
  if (text.includes("info depth") && text.includes("multipv")) {
    sawCandidate = true;
    if (/\bwdl\s+\d+\s+\d+\s+\d+/.test(text)) sawWdl = true;
  }
  if (text.includes("bestmove ") && stage === 2) {
    stage = 3;
    stockfish.processCommand("setoption name MultiPV value 1");
    stockfish.processCommand("isready");
    return;
  }
  if (text.includes("bestmove ") && stage === 4) {
    restrictedBestMove = text.match(/bestmove\s+(\S+)/)?.[1] || "";
    finished = true;
    clearTimeout(timeout);
    stockfish.terminate();
    if (!sawCandidate || !sawWdl || restrictedBestMove !== "d2d4") {
      console.error("Stockfish MultiPV, WDL, or root-move verification failed.");
      process.exitCode = 1;
      return;
    }
    console.log("Stockfish UCI smoke test passed (MultiPV 3, WDL, one thread/64 MB Hash; verified root move d2d4).");
  }
});

stockfish.processCommand("uci");
