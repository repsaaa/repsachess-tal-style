import { Chess } from "chess.js";

export function parseInfoLine(line) {
  if (!line.startsWith("info ")) return null;
  const depth = Number(line.match(/\bdepth\s+(\d+)/)?.[1] || 0);
  const seldepth = Number(line.match(/\bseldepth\s+(\d+)/)?.[1] || 0);
  const multipv = Number(line.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pv = line.match(/\bpv\s+(.+)$/)?.[1]?.trim();
  if (!scoreMatch || !pv) return null;
  const wdlMatch = line.match(/\bwdl\s+(\d+)\s+(\d+)\s+(\d+)/);
  const bound = /\blowerbound\b/.test(line) ? "lowerbound" : /\bupperbound\b/.test(line) ? "upperbound" : null;
  return {
    depth,
    seldepth,
    multipv,
    cp: scoreMatch[1] === "cp" ? Number(scoreMatch[2]) : null,
    mate: scoreMatch[1] === "mate" ? Number(scoreMatch[2]) : null,
    pv,
    bound,
    wdl: wdlMatch ? wdlMatch.slice(1).map(Number) : null,
    uci: pv.split(/\s+/)[0]
  };
}

function resourceSettings() {
  const memoryGb = Number(globalThis.navigator?.deviceMemory);
  const hashMb = Math.max(64, Math.min(256, Math.round((Number.isFinite(memoryGb) && memoryGb > 0 ? memoryGb : 4) * 32)));
  const cores = Math.max(1, Number(globalThis.navigator?.hardwareConcurrency) || 2);
  const threads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor(cores / 2))) : 1;
  return { hashMb, threads };
}

export class UciEngine {
  constructor(scriptUrl, fallbackScriptUrl = null, startupTimeoutMs = 15000) {
    this.scriptUrl = scriptUrl;
    this.fallbackScriptUrl = fallbackScriptUrl;
    this.profile = /lite/i.test(scriptUrl) ? "lite" : "full";
    this.worker = null;
    this.ready = false;
    this.active = null;
    this.pending = null;
    this.failure = null;
    this.watchdogTimer = null;
    this.startupTimer = null;
    this.startupTimeoutMs = Math.max(1, Number(startupTimeoutMs) || 15000);
    this.options = new Map();
  }

  start() {
    if (this.worker) return;
    try {
      const worker = new Worker(this.scriptUrl);
      this.worker = worker;
      worker.onmessage = (event) => {
        if (this.worker !== worker) return;
        this.handleLine(String(event.data || "").trim());
      };
      worker.onerror = (event) => {
        if (this.worker !== worker) return;
        this.handleWorkerError(event.message || "Не удалось запустить Stockfish.");
      };
      this.resetStartupWatchdog("Stockfish не ответил на запрос UCI.");
      worker.postMessage("uci");
    } catch (error) {
      this.handleWorkerError(error?.message || "Не удалось запустить Stockfish.");
    }
  }

  requestAnalysis({ fen, multipv = 1, depth, rootMove, rootMoves, onUpdate, onComplete, onError }) {
    const legalMoves = new Chess(fen).moves().length;
    const count = Math.max(1, Math.min(Math.floor(Number(multipv) || 1), legalMoves || 1));
    const moves = [...new Set([...(rootMoves || []), ...(rootMove ? [rootMove] : [])])]
      .filter((move) => /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(move));
    const job = {
      fen,
      multipv: Math.min(count, moves.length || count),
      expectedPvs: Math.min(count, moves.length || count),
      depth: Math.max(1, Math.floor(Number(depth) || 1)),
      rootMoves: moves,
      onUpdate,
      onComplete,
      onError,
      depthSnapshots: new Map()
    };
    if (this.active) this.active.cancelled = true;
    this.pending = job;
    this.start();
    if (this.active) {
      this.worker?.postMessage("stop");
    } else if (this.ready) {
      this.startPending();
    }
  }

  readOption(line) {
    const match = line.match(/^option name (.+?) type (\w+)(.*)$/);
    if (!match) return;
    const [, name, type, rest] = match;
    const max = Number(rest.match(/\bmax\s+(\d+)/)?.[1]);
    this.options.set(name, { type, max: Number.isFinite(max) ? max : null });
  }

  setOption(name, value) {
    if (this.options.has(name)) this.worker?.postMessage("setoption name " + name + " value " + value);
  }

  handleLine(line) {
    if (this.active) this.resetWatchdog(this.active);
    if (line.startsWith("option name ")) {
      this.readOption(line);
      return;
    }
    if (line === "uciok") {
      this.resetStartupWatchdog("Stockfish не завершил начальную проверку готовности.");
      const { hashMb, threads } = resourceSettings();
      const maxHash = this.options.get("Hash")?.max;
      this.setOption("Hash", maxHash ? Math.min(hashMb, maxHash) : hashMb);
      const maxThreads = this.options.get("Threads")?.max;
      this.setOption("Threads", maxThreads ? Math.min(threads, maxThreads) : 1);
      this.setOption("UCI_ShowWDL", "true");
      this.setOption("UCI_LimitStrength", "false");
      this.setOption("Skill Level", 20);
      this.worker.postMessage("isready");
      return;
    }
    if (line === "readyok") {
      this.clearStartupWatchdog();
      this.ready = true;
      this.startPending();
      return;
    }
    if (line.startsWith("info ")) {
      const parsed = parseInfoLine(line);
      if (!parsed || !this.active || this.active.cancelled) return;
      let snapshot = this.active.depthSnapshots.get(parsed.depth);
      if (!snapshot) {
        snapshot = new Map();
        this.active.depthSnapshots.set(parsed.depth, snapshot);
      }
      const previous = snapshot.get(parsed.multipv);
      if (previous?.bound === null && parsed.bound !== null) return;
      snapshot.set(parsed.multipv, parsed);
      const lines = [...snapshot.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item);
      this.active.onUpdate?.(lines);
      return;
    }
    if (line.startsWith("bestmove ")) {
      this.clearWatchdog();
      const completed = this.active;
      this.active = null;
      if (completed && !completed.cancelled) {
        const snapshots = [...completed.depthSnapshots.entries()].sort((a, b) => a[0] - b[0]);
        const fullSnapshot = snapshots.filter(([, values]) => values.size >= completed.expectedPvs).at(-1);
        const chosen = fullSnapshot || snapshots.at(-1);
        const lines = chosen ? [...chosen[1].values()].sort((a, b) => a.multipv - b.multipv) : [];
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
    this.active.depthSnapshots.clear();
    this.worker.postMessage("setoption name MultiPV value " + this.active.multipv);
    this.worker.postMessage("position fen " + this.active.fen);
    const moves = this.active.rootMoves.length ? " searchmoves " + this.active.rootMoves.join(" ") : "";
    this.worker.postMessage("go depth " + this.active.depth + moves);
    this.resetWatchdog(this.active);
  }

  resetWatchdog(job) {
    this.clearWatchdog();
    this.watchdogTimer = setTimeout(() => {
      if (this.active !== job) return;
      this.handleWorkerError("Stockfish слишком долго не отвечает.");
    }, 90000);
  }

  resetStartupWatchdog(message) {
    this.clearStartupWatchdog();
    this.startupTimer = setTimeout(() => {
      if (!this.ready && this.worker) this.handleWorkerError(message);
    }, this.startupTimeoutMs);
  }

  clearStartupWatchdog() {
    clearTimeout(this.startupTimer);
    this.startupTimer = null;
  }

  clearWatchdog() {
    clearTimeout(this.watchdogTimer);
    this.watchdogTimer = null;
  }

  handleWorkerError(message) {
    this.clearStartupWatchdog();
    this.clearWatchdog();
    const retry = this.pending || (this.active && !this.active.cancelled ? this.active : null);
    this.worker?.terminate();
    this.worker = null;
    this.active = null;
    this.ready = false;
    this.options.clear();
    if (this.fallbackScriptUrl && this.scriptUrl !== this.fallbackScriptUrl) {
      this.scriptUrl = this.fallbackScriptUrl;
      this.profile = "lite";
      this.pending = retry;
      this.start();
      return;
    }
    this.pending = null;
    this.failure = message;
    retry?.onError?.(message);
  }

  stop() {
    this.pending = null;
    if (this.active) {
      this.active.cancelled = true;
      this.worker?.postMessage("stop");
    }
  }

  terminate() {
    this.clearStartupWatchdog();
    this.clearWatchdog();
    this.worker?.terminate();
    this.worker = null;
    this.active = null;
    this.pending = null;
    this.ready = false;
    this.options.clear();
  }
}
