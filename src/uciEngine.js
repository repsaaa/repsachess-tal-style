import { Chess } from "chess.js";
import { getTerminalPositionOutcome, isOrderedMultiPvPrefix } from "./core.js";
import { ANALYSIS_LIMIT_STRENGTH, ANALYSIS_SHOW_WDL, ANALYSIS_SKILL_LEVEL } from "./analysisConfig.js";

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

function isLegalPrincipalVariation(fen, pv) {
  try {
    const game = new Chess(fen);
    const moves = String(pv || "").trim().split(/\s+/).filter(Boolean);
    if (!moves.length) return false;
    for (const token of moves) {
      const match = token.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
      if (!match) return false;
      const move = game.move({ from: match[1].toLowerCase(), to: match[2].toLowerCase(), promotion: match[3]?.toLowerCase() });
      if (!move || move.lan !== token.toLowerCase()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resourceSettings() {
  const memoryGb = Number(globalThis.navigator?.deviceMemory);
  const hashMb = Math.max(64, Math.min(256, Math.round((Number.isFinite(memoryGb) && memoryGb > 0 ? memoryGb : 4) * 32)));
  const cores = Math.max(1, Number(globalThis.navigator?.hardwareConcurrency) || 2);
  const threads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor(cores / 2))) : 1;
  return { hashMb, threads };
}

export class UciEngine {
  constructor(scriptUrl, startupTimeoutMs = 120000, searchTimeoutMs = 120000, now = () => globalThis.performance?.now?.() ?? Date.now()) {
    this.scriptUrl = scriptUrl;
    this.profile = "full";
    this.worker = null;
    this.ready = false;
    this.active = null;
    this.pending = null;
    this.failure = null;
    this.watchdogTimer = null;
    this.watchdogToken = null;
    this.searchDeadlineTimer = null;
    this.searchDeadlineToken = null;
    this.startupTimer = null;
    this.startupToken = null;
    this.startupTimeoutMs = Math.max(1, Number(startupTimeoutMs) || 120000);
    this.searchTimeoutMs = Math.max(1, Number(searchTimeoutMs) || 120000);
    this.now = now;
    this.options = new Map();
    this.nextAnalysisId = 0;
    this.progressPort = null;
    this.onProgress = null;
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
      if (typeof window !== "undefined" && typeof MessageChannel === "function") {
        const channel = new MessageChannel();
        this.progressPort?.close?.();
        this.progressPort = channel.port1;
        channel.port1.onmessage = (event) => {
          if (this.worker !== worker) return;
          const progress = event.data;
          if (progress && Number.isFinite(Number(progress.percent))) {
            this.resetStartupWatchdog("Stockfish Full долго загружает WASM.");
            this.onProgress?.(progress);
          }
        };
        worker.postMessage({ progressPort: channel.port2 }, [channel.port2]);
      }
      this.resetStartupWatchdog("Stockfish не ответил на запрос UCI.");
      worker.postMessage("uci");
    } catch (error) {
      this.handleWorkerError(error?.message || "Не удалось запустить Stockfish.");
    }
  }

  requestAnalysis({ fen, multipv = 1, depth, rootMove, rootMoves, onUpdate, onComplete, onError, onTimeout }) {
    let legalUciMoves;
    try {
      legalUciMoves = new Set(new Chess(fen).moves({ verbose: true }).map((move) => move.lan));
    } catch (error) {
      onError?.("Некорректная FEN-позиция: " + (error.message || "проверьте запись."));
      return;
    }
    const legalMoveCount = legalUciMoves.size;
    const count = Math.max(1, Math.min(Math.floor(Number(multipv) || 1), legalMoveCount || 1));
    const requestedMoves = [...(rootMoves || []), ...(rootMove ? [rootMove] : [])];
    const hasIllegalRootMove = requestedMoves.some((move) =>
      typeof move !== "string" || !/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(move) || !legalUciMoves.has(move.toLowerCase()));
    if (hasIllegalRootMove) {
      onError?.("Отказ: searchmoves содержит нелегальный ход для этой FEN-позиции.");
      return;
    }
    const moves = [...new Set(requestedMoves.map((move) => move.toLowerCase()))];
    const job = {
      id: ++this.nextAnalysisId,
      positionId: fen,
      fen,
      multipv: Math.min(count, moves.length || count),
      expectedPvs: Math.min(count, moves.length || count),
      depth: Math.max(1, Math.floor(Number(depth) || 1)),
      rootMoves: moves,
      onUpdate,
      onComplete,
      onError,
      onTimeout,
      stopSent: false,
      depthSnapshots: new Map(),
      snapshotGeneration: 0
    };
    if (this.active) this.active.cancelled = true;
    this.pending = job;
    this.start();
    if (this.active && !this.active.stopSent) {
      this.active.stopSent = true;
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
    if (this.active && this.isSearchDeadlineExpired(this.searchDeadlineToken)) {
      this.expireSearchDeadline(this.searchDeadlineToken);
      return;
    }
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
      this.setOption("UCI_ShowWDL", String(ANALYSIS_SHOW_WDL));
      this.setOption("UCI_LimitStrength", String(ANALYSIS_LIMIT_STRENGTH));
      this.setOption("Skill Level", ANALYSIS_SKILL_LEVEL);
      this.worker.postMessage("isready");
      return;
    }
    if (line === "readyok") {
      this.clearStartupWatchdog();
      this.ready = true;
      this.onProgress?.({ ready: true, percent: 1 });
      this.startPending();
      return;
    }
    if (line.startsWith("info ")) {
      const parsed = parseInfoLine(line);
      if (!parsed || !this.active || this.active.cancelled || !isLegalPrincipalVariation(this.active.fen, parsed.pv)) return;
      let generations = this.active.depthSnapshots.get(parsed.depth);
      if (!generations) {
        generations = [];
        this.active.depthSnapshots.set(parsed.depth, generations);
      }
      let snapshot = generations.at(-1);
      if (parsed.multipv === 1) {
        snapshot = { generation: ++this.active.snapshotGeneration, rows: new Map() };
        generations.push(snapshot);
      } else if (!snapshot) return;
      const previous = snapshot.rows.get(parsed.multipv);
      if (previous?.bound === null && parsed.bound !== null) return;
      snapshot.rows.set(parsed.multipv, { ...parsed, snapshotGeneration: snapshot.generation });
      const lines = [];
      for (let rank = 1; rank <= this.active.expectedPvs; rank += 1) {
        const candidate = snapshot.rows.get(rank);
        if (!candidate || candidate.bound !== null) break;
        lines.push(candidate);
      }
      this.active.onUpdate?.(lines);
      return;
    }
    if (line.startsWith("bestmove ")) {
      this.clearWatchdog();
      this.clearSearchDeadline();
      const completed = this.active;
      this.active = null;
      if (completed && !completed.cancelled) {
        const contiguousPrefix = (snapshot) => {
          const lines = [];
          for (let rank = 1; rank <= completed.expectedPvs; rank += 1) {
            const entry = snapshot.rows.get(rank);
            if (!entry || entry.bound !== null) break;
            if (!isOrderedMultiPvPrefix([...lines, entry])) break;
            lines.push(entry);
          }
          return lines;
        };
        const bestmove = line.slice("bestmove ".length).trim().split(/\s+/)[0];
        const legalUciMoves = new Set(new Chess(completed.fen).moves({ verbose: true }).map((move) => move.lan));
        if (bestmove === "(none)" && legalUciMoves.size === 0) completed.onComplete?.([], {
          partial: false, terminal: true, terminalOutcome: getTerminalPositionOutcome(completed.fen),
          fen: completed.fen, depth: completed.depth, analysisId: completed.analysisId
        });
        else if (bestmove === "(none)" || !legalUciMoves.has(bestmove.toLowerCase()) ||
            (completed.rootMoves.length && !completed.rootMoves.includes(bestmove.toLowerCase())) ||
            [...completed.depthSnapshots.values()].flatMap((generations) => generations)
              .flatMap((snapshot) => [...snapshot.rows.values()])
              .some((candidate) => !isLegalPrincipalVariation(completed.fen, candidate.pv) ||
                !legalUciMoves.has(candidate.uci.toLowerCase()) ||
                (completed.rootMoves.length && !completed.rootMoves.includes(candidate.uci.toLowerCase())))) {
          completed.onError?.("Stockfish вернул нелегальный ход в principal variation для этой позиции.");
        } else {
          const targetGenerations = completed.depthSnapshots.get(completed.depth) || [];
          const newest = targetGenerations.at(-1);
          const newestLines = newest ? contiguousPrefix(newest) : [];
          let finalSnapshot = newest && newestLines.length === completed.expectedPvs &&
            newestLines[0]?.uci?.toLowerCase() === bestmove.toLowerCase()
            ? { snapshot: newest, lines: newestLines }
            : null;
          if (!finalSnapshot && newest && newestLines.length < completed.expectedPvs) {
            const previousComplete = targetGenerations.slice(0, -1).reverse().map((snapshot) => ({
              snapshot,
              lines: contiguousPrefix(snapshot)
            })).find(({ lines }) => lines.length === completed.expectedPvs);
            if (previousComplete?.lines[0]?.uci?.toLowerCase() === bestmove.toLowerCase()) {
              finalSnapshot = previousComplete;
            }
          }
          if (finalSnapshot) {
            completed.onComplete?.(finalSnapshot.lines, {
              partial: false,
              completeMultiPv: true,
              generation: finalSnapshot.snapshot.generation,
              bestmove: bestmove.toLowerCase()
            });
          } else {
            completed.onComplete?.([], {
              partial: true,
              reason: "incomplete-multipv",
              depth: completed.depth,
              bestmove: bestmove.toLowerCase()
            });
          }
        }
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
    this.onSearchStart?.(Object.freeze({ fen: this.active.fen, multipv: this.active.multipv, depth: this.active.depth }));
    this.worker.postMessage("go depth " + this.active.depth + moves);
    this.resetWatchdog(this.active);
    this.startSearchDeadline(this.active);
  }

  startSearchDeadline(job) {
    this.clearSearchDeadline();
    const token = { job, worker: this.worker, deadline: this.now() + this.searchTimeoutMs };
    this.searchDeadlineToken = token;
    this.searchDeadlineTimer = setTimeout(() => this.expireSearchDeadline(token), this.searchTimeoutMs);
  }

  isSearchDeadlineExpired(token) {
    return Boolean(token && token === this.searchDeadlineToken && this.now() >= token.deadline);
  }

  expireSearchDeadline(token) {
    if (token !== this.searchDeadlineToken || this.worker !== token.worker || this.active !== token.job) return;
    const remaining = token.deadline - this.now();
    if (remaining > 0) {
      this.searchDeadlineTimer = setTimeout(() => this.expireSearchDeadline(token), remaining);
      return;
    }
    this.searchDeadlineToken = null;
    this.searchDeadlineTimer = null;
    // A superseded search that never acknowledges `stop` must not poison the
    // queued position. Restart the Worker and let the existing pending job run.
    if (token.job.cancelled && this.pending) {
      this.restartForPendingSearch();
      return;
    }
    this.handleWorkerError("Stockfish превысил жёсткий предел времени поиска (" + Math.ceil(this.searchTimeoutMs / 1000) + " с) без bestmove.",
      { kind: "search-timeout" });
  }

  clearSearchDeadline() {
    clearTimeout(this.searchDeadlineTimer);
    this.searchDeadlineTimer = null;
    this.searchDeadlineToken = null;
  }

  resetWatchdog(job) {
    this.clearWatchdog();
    const token = {};
    this.watchdogToken = token;
    this.watchdogTimer = setTimeout(() => {
      if (this.watchdogToken !== token || this.active !== job) return;
      this.watchdogToken = null;
      this.watchdogTimer = null;
      // The old position was cancelled and has a newer queued request. Do not
      // report the old Worker timeout against the new FEN; replace the hung
      // Worker and continue with the pending request.
      if (job.cancelled && this.pending) {
        this.restartForPendingSearch();
        return;
      }
      // An idle search has the same recovery semantics as the absolute search
      // deadline: preserve the last coherent PV as a partial result instead of
      // surfacing a generic engine error and discarding useful analysis.
      this.handleWorkerError("Stockfish слишком долго не отвечает во время поиска.", { kind: "search-timeout" });
    }, 90000);
  }

  restartForPendingSearch() {
    this.clearWatchdog();
    this.clearSearchDeadline();
    this.worker?.terminate();
    this.progressPort?.close?.();
    this.progressPort = null;
    this.worker = null;
    this.active = null;
    this.ready = false;
    this.options.clear();
    this.failure = null;
    this.start();
  }

  resetStartupWatchdog(message) {
    this.clearStartupWatchdog();
    const token = {};
    this.startupToken = token;
    this.startupTimer = setTimeout(() => {
      if (this.startupToken !== token) return;
      this.startupToken = null;
      this.startupTimer = null;
      if (!this.ready && this.worker) this.handleWorkerError(message);
    }, this.startupTimeoutMs);
  }

  clearStartupWatchdog() {
    clearTimeout(this.startupTimer);
    this.startupTimer = null;
    this.startupToken = null;
  }

  clearWatchdog() {
    clearTimeout(this.watchdogTimer);
    this.watchdogTimer = null;
    this.watchdogToken = null;
  }

  handleWorkerError(message, { kind = "worker-error" } = {}) {
    this.clearStartupWatchdog();
    this.clearWatchdog();
    this.clearSearchDeadline();
    const retry = this.pending || (this.active && !this.active.cancelled ? this.active : null);
    this.worker?.terminate();
    this.progressPort?.close?.();
    this.progressPort = null;
    this.worker = null;
    this.active = null;
    this.ready = false;
    this.options.clear();
    this.pending = null;
    this.failure = message;
    if (retry && kind === "search-timeout") retry.onTimeout?.(message);
    else retry?.onError?.(message);
  }

  stop() {
    this.pending = null;
    if (this.active) {
      this.active.cancelled = true;
      if (!this.active.stopSent) {
        this.active.stopSent = true;
        this.worker?.postMessage("stop");
      }
    }
  }

  terminate() {
    this.clearStartupWatchdog();
    this.clearWatchdog();
    this.clearSearchDeadline();
    this.worker?.terminate();
    this.progressPort?.close?.();
    this.progressPort = null;
    this.worker = null;
    this.active = null;
    this.pending = null;
    this.ready = false;
    this.options.clear();
  }
}
