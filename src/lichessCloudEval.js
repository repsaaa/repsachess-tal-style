import { Chess } from "chess.js";
import { canonicalPositionId, validatePositionFen } from "./core.js";

const ENDPOINT = "https://lichess.org/api/cloud-eval";
const MINIMUM_COOLDOWN_MS = 60_000;
const MULTI_PV = 3;
export const CLOUD_ANALYSIS_TIMEOUT_MS = 2_500;

function retryDelayMs(headers, now) {
  let delay = 0;
  const retryAfter = headers?.get?.("Retry-After");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) delay = Math.max(delay, seconds * 1000);
    else {
      const date = Date.parse(retryAfter);
      if (Number.isFinite(date)) delay = Math.max(delay, date - now);
    }
  }
  const reset = Number(headers?.get?.("X-RateLimit-Reset"));
  if (Number.isFinite(reset) && reset > 0) {
    const resetMs = reset > 1e12 ? reset : reset * 1000;
    delay = Math.max(delay, resetMs - now);
  }
  return Math.max(MINIMUM_COOLDOWN_MS, delay);
}

function parseEvaluationLine(raw, fen) {
  if (!raw || typeof raw.moves !== "string") return null;
  const tokens = raw.moves.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || (raw.cp == null) === (raw.mate == null)) return null;
  const value = Number(raw.cp ?? raw.mate);
  if (!Number.isInteger(value)) return null;
  if (raw.cp != null && !Number.isFinite(Number(raw.cp))) return null;

  const game = new Chess(fen);
  const san = [];
  for (const token of tokens) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(token)) return null;
    try {
      const move = game.move({
        from: token.slice(0, 2),
        to: token.slice(2, 4),
        ...(token[4] ? { promotion: token[4].toLowerCase() } : {})
      });
      if (!move) return null;
      san.push(move.san);
    } catch {
      return null;
    }
  }
  return Object.freeze({
    moves: Object.freeze(san),
    uci: tokens[0].toLowerCase(),
    pv: tokens.map((token) => token.toLowerCase()).join(" "),
    cp: raw.cp == null ? null : Number(raw.cp),
    mate: raw.mate == null ? null : Number(raw.mate),
    wdl: Array.isArray(raw.wdl) && raw.wdl.length === 3 && raw.wdl.every((value) => Number.isFinite(Number(value)))
      ? raw.wdl.map(Number) : null
  });
}

/** Convert Lichess white-perspective scores to UCI's side-to-move perspective. */
export function cloudResultAsMultiPvSnapshot(result, fen) {
  if (result?.status !== "hit" || !Number.isInteger(result.depth) || result.depth < 1 ||
      !Array.isArray(result.lines) || result.lines.length < MULTI_PV ||
      result.lines.slice(0, MULTI_PV).some((line, index) => line.multipv !== index + 1)) return null;
  let turn;
  try { turn = new Chess(fen).turn(); } catch { return null; }
  return Object.freeze(result.lines.slice(0, MULTI_PV).map((line) => Object.freeze({
    depth: result.depth,
    multipv: line.multipv,
    cp: line.cp == null ? null : (turn === "w" ? line.cp : -line.cp),
    mate: line.mate == null ? null : (turn === "w" ? line.mate : -line.mate),
    wdl: line.wdl ? (turn === "w" ? line.wdl : [line.wdl[2], line.wdl[1], line.wdl[0]]) : null,
    pv: line.pv,
    uci: line.uci,
    bound: null
  })));
}

/** A session-only, deduplicating, serialized client. Cloud data is never engine output. */
export class LichessCloudEvalClient {
  constructor({ fetchImpl = globalThis.fetch?.bind(globalThis), now = Date.now, endpoint = ENDPOINT,
    timeoutMs = CLOUD_ANALYSIS_TIMEOUT_MS } = {}) {
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.endpoint = endpoint;
    this.timeoutMs = Math.max(1, Number(timeoutMs) || CLOUD_ANALYSIS_TIMEOUT_MS);
    this.cache = new Map();
    this.pending = new Set();
    this.queue = [];
    this.active = false;
    this.cooldownUntil = 0;
  }

  request(fen, { isCurrent = () => true } = {}) {
    let normalizedFen;
    let positionId;
    try {
      normalizedFen = validatePositionFen(fen).fen();
      positionId = canonicalPositionId(normalizedFen);
    } catch {
      return Promise.resolve(Object.freeze({ status: "invalid" }));
    }
    if (this.cache.has(positionId)) return this.cache.get(positionId);

    let resolveRequest;
    const promise = new Promise((resolve) => { resolveRequest = resolve; });
    this.cache.set(positionId, promise);
    this.pending.add(positionId);
    this.queue.push({ fen: normalizedFen, positionId, promise, resolve: resolveRequest, isCurrent });
    void this.drain();
    return promise;
  }

  retry(fen, options = {}) {
    let normalizedFen;
    let positionId;
    try {
      normalizedFen = validatePositionFen(fen).fen();
      positionId = canonicalPositionId(normalizedFen);
    } catch {
      return Promise.resolve(Object.freeze({ status: "invalid" }));
    }
    if (this.pending.has(positionId)) return this.cache.get(positionId);
    if (this.now() < this.cooldownUntil) {
      return Promise.resolve(Object.freeze({ status: "rate-limited", retryAt: this.cooldownUntil }));
    }
    this.cache.delete(positionId);
    return this.request(normalizedFen, options);
  }

  async drain() {
    if (this.active) return;
    this.active = true;
    try {
      while (this.queue.length) {
        const job = this.queue.shift();
        let current = false;
        try { current = Boolean(job.isCurrent()); } catch { current = false; }
        if (!current) {
          if (this.cache.get(job.positionId) === job.promise) this.cache.delete(job.positionId);
          this.pending.delete(job.positionId);
          job.resolve(Object.freeze({ status: "stale" }));
          continue;
        }
        if (this.now() < this.cooldownUntil) {
          this.pending.delete(job.positionId);
          job.resolve(Object.freeze({ status: "rate-limited", retryAt: this.cooldownUntil }));
          continue;
        }
        const result = await this.fetchPosition(job);
        this.pending.delete(job.positionId);
        job.resolve(result);
      }
    } finally {
      this.active = false;
      if (this.queue.length) void this.drain();
    }
  }

  async fetchPosition({ fen, positionId }) {
    if (typeof this.fetchImpl !== "function") return Object.freeze({ status: "unavailable" });
    const url = new URL(this.endpoint);
    url.searchParams.set("fen", fen);
    url.searchParams.set("multiPv", String(MULTI_PV));
    url.searchParams.set("variant", "standard");
    try {
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs)
      });
      if (response.redirected || (response.url && response.url !== url.href)) {
        return Object.freeze({ status: "unavailable" });
      }
      if (response.status === 404) return Object.freeze({ status: "miss" });
      if (response.status === 429) {
        this.cooldownUntil = this.now() + retryDelayMs(response.headers, this.now());
        return Object.freeze({ status: "rate-limited", retryAt: this.cooldownUntil });
      }
      if (!response.ok) return Object.freeze({ status: "unavailable" });
      const data = await response.json();
      if (data?.fen && canonicalPositionId(data.fen) !== positionId) return Object.freeze({ status: "unavailable" });
      if (!Number.isInteger(data?.depth) || data.depth < 1 || !Array.isArray(data.pvs)) {
        return Object.freeze({ status: "miss" });
      }
      const game = new Chess(fen);
      const sideToMove = game.turn();
      const lines = data.pvs.slice(0, MULTI_PV).map((line, index) => {
        const parsed = parseEvaluationLine(line, fen);
        return parsed ? Object.freeze({ ...parsed, multipv: index + 1 }) : null;
      }).filter(Boolean);
      if (!lines.length) return Object.freeze({ status: "miss" });
      return Object.freeze({
        status: "hit",
        positionId,
        depth: data.depth,
        knodes: Number.isFinite(Number(data.knodes)) ? Number(data.knodes) : null,
        sideToMove,
        lines: Object.freeze(lines)
      });
    } catch {
      return Object.freeze({ status: "unavailable" });
    }
  }
}

export function formatCloudEvaluation(line) {
  if (!line) return "—";
  if (Number.isInteger(line.mate)) {
    const mate = line.mate;
    return mate > 0 ? "M" + mate : "−M" + Math.abs(mate);
  }
  if (!Number.isInteger(line.cp)) return "—";
  const cp = line.cp;
  const pawns = (Math.abs(cp) / 100).toFixed(2);
  return cp > 0 ? "+" + pawns : cp < 0 ? "−" + pawns : "0.00";
}
