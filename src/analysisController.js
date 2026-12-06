import { canonicalPositionId, isCompleteMultiPvSnapshot, selectStockfishAlternative } from "./core.js";

const COMPLETE_STATES = new Set(["completed", "manual-stop", "error"]);
let nextAnalysisId = 0;

function normalizedConfigKey(config) {
  return JSON.stringify(config || {});
}

/** Owns one position's objective Stockfish search and publication boundary. */
export class AnalysisController {
  constructor({ fen, config = {}, targetDepth = 0, analysisId } = {}) {
    if (!fen) throw new TypeError("AnalysisController requires a FEN position.");
    this.analysisId = analysisId ?? ++nextAnalysisId;
    this.positionId = canonicalPositionId(fen);
    this.fen = fen;
    this.config = Object.freeze({ ...config });
    this.configKey = normalizedConfigKey(this.config);
    this.targetDepth = Math.max(0, Math.floor(Number(targetDepth) || 0));
    this.status = "waiting";
    this.objectiveCurrentDepth = 0;
    this.objectiveDepth = 0;
    this.objectiveSnapshot = null;
    this.objectiveExpectedPvs = 0;
    this.finalResult = null;
    this.error = null;
    this.manuallyStopped = false;
  }

  matches({ analysisId = this.analysisId, fen = this.fen, config = this.config } = {}) {
    try {
      return this.analysisId === analysisId && this.positionId === canonicalPositionId(fen) &&
        this.configKey === normalizedConfigKey(config);
    } catch {
      return false;
    }
  }

  setStatus(status) {
    if (COMPLETE_STATES.has(this.status)) return false;
    this.status = status;
    return true;
  }

  reportObjectiveProgress(depth) {
    if (COMPLETE_STATES.has(this.status) || this.finalResult) return false;
    const value = Number(depth);
    if (!Number.isFinite(value) || value < this.objectiveCurrentDepth) return false;
    this.objectiveCurrentDepth = Math.floor(value);
    if (this.status === "waiting" || this.status === "loading") this.status = "objective-analysis";
    return true;
  }

  acceptObjectiveSnapshot(lines, expectedPvs) {
    if (COMPLETE_STATES.has(this.status) || this.finalResult ||
        !isCompleteMultiPvSnapshot(lines, expectedPvs, this.positionId, this.fen)) return false;
    const depth = lines[0].depth;
    if (depth < this.objectiveDepth) return false;
    if (depth === this.objectiveDepth && expectedPvs < this.objectiveExpectedPvs) return false;
    this.objectiveSnapshot = Object.freeze(lines.map((line) => Object.freeze({
      ...line,
      fen: this.fen,
      positionId: this.positionId
    })));
    this.objectiveDepth = depth;
    this.objectiveExpectedPvs = expectedPvs;
    this.objectiveCurrentDepth = Math.max(this.objectiveCurrentDepth, depth);
    this.status = "objective-analysis";
    return true;
  }

  publishFinal({ reason = "target-reached" } = {}) {
    if (this.finalResult || !this.objectiveSnapshot?.length || this.status === "completed" || this.status === "error") return false;
    const partial = reason === "manual-stop" && this.manuallyStopped && this.objectiveDepth < this.targetDepth;
    if (this.objectiveDepth < this.targetDepth && !partial) return false;
    if (!isCompleteMultiPvSnapshot(this.objectiveSnapshot, this.objectiveExpectedPvs, this.positionId, this.fen)) return false;
    const best = this.objectiveSnapshot[0];
    const second = this.objectiveSnapshot[1] || null;
    const creative = selectStockfishAlternative(this.objectiveSnapshot, {
      expectedPvs: this.objectiveExpectedPvs,
      positionId: this.positionId,
      fen: this.fen,
      maxLoss: Number.isFinite(Number(this.config.maxLoss)) ? Number(this.config.maxLoss) : 50
    });
    this.finalResult = Object.freeze({
      analysisId: this.analysisId,
      positionId: this.positionId,
      configKey: this.configKey,
      targetDepth: this.targetDepth,
      objectiveDepth: this.objectiveDepth,
      best,
      second,
      creative,
      candidates: this.objectiveSnapshot,
      reason,
      partial,
      targetReached: this.objectiveDepth >= this.targetDepth,
      publishedAt: Date.now()
    });
    this.status = partial ? "manual-stop" : "completed";
    return this.finalResult;
  }

  stopManually() {
    if (this.status === "error" || this.finalResult) return false;
    this.manuallyStopped = true;
    this.status = "manual-stop";
    return true;
  }

  resume() {
    if (!this.manuallyStopped || this.finalResult) return false;
    this.manuallyStopped = false;
    this.status = this.objectiveSnapshot ? "objective-analysis" : "waiting";
    return true;
  }

  fail(message) {
    if (this.finalResult) return false;
    this.error = String(message || "Analysis failed.");
    this.status = "error";
    return true;
  }
}
