const stockfishFactory = require("stockfish");

function runProfile(name, profile) {
  return new Promise((resolve, reject) => {
    let finished = false;
    let stage = 0;
    let sawCandidates = false;
    let sawWdl = false;
    let sawRb1Pv = false;
    let multipvCount = 0;
    let restrictedBestMove = "";
    let stockfish;
    const timeout = setTimeout(() => finish(new Error(name + " smoke test timed out.")), 120000);

    function finish(error) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      stockfish?.terminate();
      if (error) reject(error);
      else if (!sawCandidates || !sawWdl || multipvCount < 3 || restrictedBestMove !== "d2d4" || !sawRb1Pv) {
        reject(new Error(name + " failed MultiPV, WDL, or root-move verification."));
      } else {
        console.log(name + " UCI smoke passed (MultiPV 3, WDL, root-move verification). ");
        resolve();
      }
    }

    stockfish = stockfishFactory(profile, (line) => {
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
      if (text.includes("readyok") && stage === 5) {
        stage = 6;
        stockfish.processCommand("position fen r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7");
        stockfish.processCommand("go depth 8 searchmoves a1b1");
        return;
      }
      if (text.includes("info depth") && text.includes("multipv")) {
        sawCandidates = true;
        const index = Number(text.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
        multipvCount = Math.max(multipvCount, index);
        if (/\bwdl\s+\d+\s+\d+\s+\d+/.test(text)) sawWdl = true;
      }
      if (stage === 6 && text.includes("info depth") && /\bpv\s+a1b1(?:\s|$)/.test(text)) sawRb1Pv = true;
      if (text.includes("bestmove ") && stage === 2) {
        stage = 3;
        stockfish.processCommand("setoption name MultiPV value 1");
        stockfish.processCommand("isready");
        return;
      }
      if (text.includes("bestmove ") && stage === 4) {
        restrictedBestMove = text.match(/bestmove\s+(\S+)/)?.[1] || "";
        stage = 5;
        stockfish.processCommand("setoption name MultiPV value 1");
        stockfish.processCommand("isready");
        return;
      }
      if (text.includes("bestmove ") && stage === 6) {
        const rb1BestMove = text.match(/bestmove\s+(\S+)/)?.[1] || "";
        if (rb1BestMove !== "a1b1") return finish(new Error(name + " failed the supplied Rb1 position smoke check."));
        finish();
      }
    });
    stockfish.processCommand("uci");
  });
}

(async () => {
  await runProfile("Stockfish 19 Lite", "lite-single");
  await runProfile("Stockfish 19 full", "single");
})().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
