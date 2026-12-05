export function parseInfoLine(line) {
  if (!line.startsWith("info ")) return null;
  const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1] || 0);
  const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pv = line.match(/\bpv\s+(.+)$/)?.[1]?.trim();
  if (!scoreMatch || !pv) return null;
  const wdlMatch = line.match(/\bwdl\s+(\d+)\s+(\d+)\s+(\d+)/);
  return {
    depth,
    multipv,
    cp: scoreMatch[1] === "cp" ? Number(scoreMatch[2]) : null,
    mate: scoreMatch[1] === "mate" ? Number(scoreMatch[2]) : null,
    pv,
    wdl: wdlMatch ? wdlMatch.slice(1).map(Number) : null,
    uci: pv.split(/\s+/)[0]
  };
}

export class UciEngine {
  constructor(scriptUrl) {
    this.scriptUrl = scriptUrl;
    this.worker = null;
    this.ready = false;
    this.active = null;
    this.pending = null;
    this.failure = null;
  }

  start() {
    if (this.worker) return;
    this.worker = new Worker(this.scriptUrl);
    this.worker.onmessage = (event) => this.handleLine(String(event.data || "").trim());
    this.worker.onerror = (event) => {
      this.failure = event.message || "Не удалось запустить Stockfish.";
      this.active?.onError?.(this.failure);
      this.pending?.onError?.(this.failure);
      this.active = null;
      this.pending = null;
    };
    this.worker.postMessage("uci");
  }

  requestAnalysis({ fen, multipv, depth, rootMove, onUpdate, onComplete, onError }) {
    this.start();
    const job = { fen, multipv, depth, rootMove, onUpdate, onComplete, onError, lines: new Map() };
    if (this.active) this.active.cancelled = true;
    this.pending = job;
    if (this.active) {
      this.worker.postMessage("stop");
    } else if (this.ready) {
      this.startPending();
    }
  }

  handleLine(line) {
    if (line === "uciok") {
      this.worker.postMessage("setoption name Threads value 1");
      this.worker.postMessage("setoption name Hash value 64");
      this.worker.postMessage("setoption name UCI_ShowWDL value true");
      this.worker.postMessage("isready");
      return;
    }
    if (line === "readyok") {
      this.ready = true;
      this.startPending();
      return;
    }
    if (line.startsWith("info ")) {
      const parsed = parseInfoLine(line);
      if (!parsed || !this.active || this.active.cancelled) return;
      const previous = this.active.lines.get(parsed.multipv);
      if (!previous || parsed.depth >= previous.depth) {
        this.active.lines.set(parsed.multipv, parsed);
        this.active.onUpdate?.([...this.active.lines.values()].sort((a, b) => a.multipv - b.multipv));
      }
      return;
    }
    if (line.startsWith("bestmove ")) {
      const completed = this.active;
      this.active = null;
      if (completed && !completed.cancelled) {
        const lines = [...completed.lines.values()].sort((a, b) => a.multipv - b.multipv);
        if (lines.length) completed.onComplete?.(lines);
        else completed.onError?.("Stockfish не вернул варианты для этой позиции.");
      }
      this.startPending();
    }
  }

  startPending() {
    if (!this.ready || this.active || !this.pending) return;
    this.active = this.pending;
    this.pending = null;
    this.active.lines.clear();
    this.worker.postMessage("setoption name MultiPV value " + this.active.multipv);
    this.worker.postMessage("position fen " + this.active.fen);
    this.worker.postMessage("go depth " + this.active.depth +
      (this.active.rootMove ? " searchmoves " + this.active.rootMove : ""));
  }

  stop() {
    this.pending = null;
    if (this.active) {
      this.active.cancelled = true;
      this.worker?.postMessage("stop");
    }
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
    this.active = null;
    this.pending = null;
    this.ready = false;
  }
}
