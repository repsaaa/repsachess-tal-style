import { canonicalPositionId, isCompleteMultiPvSnapshot, isOrderedMultiPvPrefix, isValidMultiPvPrefix, isValidStockfishLine, selectStockfishAlternative } from "./core.js";

const COMPLETE_STATES = new Set(["completed", "manual-stop", "error"]);
let nextAnalysisId = 0;

function normalizedConfigKey(config) {
  return JSON.stringify(config || {});
}

export function retainStrongerSnapshot(previous, incoming, depthFloor = 0) {
  if (!incoming) return previous || null;
  const previousDepth = Number(previous?.objectiveDepth);
  const incomingDepth = Number(incoming.objectiveDepth);
  if (previous && previous.positionId === incoming.positionId && previous.configKey === incoming.configKey &&
      Number.isFinite(previousDepth) && Number.isFinite(incomingDepth) &&
      previousDepth > incomingDepth && previousDepth >= Number(depthFloor || 0)) return previous;
  return incoming;
}

export function resolveSearchTimeoutResult(partial, retained, positionId, configKey) {
  const retainedMatches = retained?.source === "stockfish" && retained.positionId === positionId && retained.configKey === configKey;
  if (partial && retainedMatches && Number(retained.objectiveDepth) > Number(partial.objectiveDepth)) {
    return { result: retained, retained: true };
  }
  if (partial) return { result: partial, retained: false };
  if (retainedMatches) {
    return { result: retained, retained: true };
  }
  return null;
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
    this.objectiveSnapshotComplete = false;
    this.objectiveExpectedPvs = 0;
    this.progressDepth = 0;
    this.progressLines = new Map();
    this.progressGeneration = null;
    this.progressSnapshot = null;
    this.publishedSnapshot = null;
    this.creativeStageDepth = 0;
    this.creativeStageCount = 0;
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

  acceptObjectiveSnapshot(lines, expectedPvs, analysisId = this.analysisId, { allowPartial = false } = {}) {
    if (COMPLETE_STATES.has(this.status) || this.finalResult ||
        analysisId !== this.analysisId || lines?.some((line) => line.analysisId != null && line.analysisId !== this.analysisId) ||
        !isOrderedMultiPvPrefix(lines) || !(allowPartial
          ? isValidMultiPvPrefix(lines, expectedPvs, this.positionId, this.fen)
          : isCompleteMultiPvSnapshot(lines, expectedPvs, this.positionId, this.fen))) return false;
    const depth = lines[0].depth;
    if (depth < this.progressDepth || depth < this.objectiveDepth ||
        (this.objectiveSnapshot && depth <= this.objectiveDepth)) return false;
    this.objectiveSnapshot = Object.freeze(lines.map((line) => Object.freeze({
      ...line,
      fen: this.fen,
      positionId: this.positionId
    })));
    this.objectiveSnapshotComplete = lines.length === expectedPvs;
    this.objectiveDepth = depth;
    this.objectiveExpectedPvs = expectedPvs;
    this.objectiveCurrentDepth = Math.max(this.objectiveCurrentDepth, depth);
    this.progressDepth = Math.max(this.progressDepth, depth);
    this.progressLines = new Map(lines.map((line) => [line.multipv, Object.freeze({ ...line, fen: this.fen, positionId: this.positionId })]));
    this.progressSnapshot = this.objectiveSnapshot;
    this.publishedSnapshot = this.progressSnapshot;
    this.status = "objective-analysis";
    return true;
  }

  acceptProgressLines(lines, expectedPvs, analysisId = this.analysisId) {
    if (COMPLETE_STATES.has(this.status) || this.finalResult || !Array.isArray(lines) || !lines.length ||
        !Number.isInteger(expectedPvs) || expectedPvs < 1 || analysisId !== this.analysisId ||
        lines.some((line) => line.analysisId != null && line.analysisId !== this.analysisId)) return null;
    const depth = Number(lines[0]?.depth);
    if (!Number.isInteger(depth) || depth < 1 || depth < this.progressDepth ||
        lines.some((line) => Number(line?.depth) !== depth)) return null;
    const generationValues = new Set(lines.map((line) => line.snapshotGeneration).filter((value) => value != null));
    const taggedRows = lines.filter((line) => line.snapshotGeneration != null).length;
    if (generationValues.size > 1 || (taggedRows > 0 && taggedRows !== lines.length) ||
        !isValidMultiPvPrefix(lines, expectedPvs, this.positionId, this.fen) ||
        !isOrderedMultiPvPrefix(lines)) return null;
    const generation = generationValues.size ? [...generationValues][0] : `legacy-depth-${depth}`;
    const newGeneration = generation !== this.progressGeneration || depth > this.progressDepth;
    if (!newGeneration && lines.length < this.progressLines.size) return null;
    if (depth > this.progressDepth && lines[0]?.multipv !== 1) return null;
    if (depth > this.progressDepth) {
      this.progressDepth = depth;
      this.creativeStageDepth = depth;
      this.creativeStageCount = 0;
    }
    if (newGeneration) {
      this.progressGeneration = generation;
      this.progressLines = new Map();
    }
    for (const line of lines) {
      this.progressLines.set(line.multipv, Object.freeze({
        ...line,
        fen: this.fen,
        positionId: this.positionId
      }));
    }
    const prefix = [];
    for (let multipv = 1; multipv <= expectedPvs; multipv += 1) {
      const line = this.progressLines.get(multipv);
      if (!line) break;
      prefix.push(line);
    }
    if (!prefix.length) return null;
    if (!isOrderedMultiPvPrefix(prefix)) return null;
    this.progressSnapshot = Object.freeze(prefix);
    this.objectiveCurrentDepth = Math.max(this.objectiveCurrentDepth, depth);
    if (this.status === "waiting" || this.status === "loading") this.status = "objective-analysis";

    const next = this.makeProgressProjection(prefix, depth, expectedPvs);
    const previous = this.publishedSnapshot;
    const newDepth = !previous || depth > previous.objectiveDepth;
    const addedSecond = !previous?.second && Boolean(next.second);
    const earlyCreative = !previous?.creative && Boolean(next.creative) && this.creativeStageCount < 1;
    const fullPoolCreativeRefinement = Boolean(previous?.creative && next.creative &&
      previous.creative.uci !== next.creative.uci && prefix.length === expectedPvs &&
      depth < this.targetDepth && this.creativeStageCount < 2);
    const previousByRank = new Map((previous?.objectiveDepth === depth ? previous.candidates : [])
      .map((line) => [line.multipv, line]));
    const changedLine = prefix.some((line) => {
      const old = previousByRank.get(line.multipv);
      return !old || old.uci !== line.uci || old.pv !== line.pv || old.cp !== line.cp || old.mate !== line.mate ||
        JSON.stringify(old.wdl) !== JSON.stringify(line.wdl);
    });
    if (earlyCreative || fullPoolCreativeRefinement) this.creativeStageCount += 1;
    // Keep the entire previously rendered set when a deeper iteration is only
    // partially available. Never mix a new-depth best move with old-depth
    // second/creative arrows.
    const minimumRanksToReplace = previous?.creative ? 3 : previous?.second ? 2 : 1;
    if (previous && prefix.length < minimumRanksToReplace) return null;
    if (newDepth && previous &&
        ((previous.second && !next.second) || (previous.creative && prefix.length < 3))) return null;
    if (!newDepth && !changedLine && !addedSecond && !earlyCreative && !fullPoolCreativeRefinement) return null;
    this.publishedSnapshot = next;
    return next;
  }

  makeProgressProjection(lines, depth, expectedPvs) {
    const candidates = Object.freeze(lines.map((line) => Object.freeze({ ...line })));
    const best = candidates[0] || null;
    const second = candidates[1] || null;
    const creative = selectStockfishAlternative(candidates, {
      expectedPvs: candidates.length,
      positionId: this.positionId,
      fen: this.fen,
      maxLoss: Number.isFinite(Number(this.config.maxLoss)) ? Math.min(50, Math.max(0, Number(this.config.maxLoss))) : 50
    });
    return Object.freeze({
      analysisId: this.analysisId,
      positionId: this.positionId,
      configKey: this.configKey,
      expectedPvs,
      objectiveDepth: depth,
      best,
      second,
      creative: creative ? Object.freeze({ ...creative }) : null,
      candidates,
      complete: false
    });
  }

  publishFinal({ reason = "target-reached" } = {}) {
    if (this.finalResult || this.status === "completed" || this.status === "error") return false;
    const incompleteMultiPv = reason === "incomplete-multipv";
    const partial = incompleteMultiPv || ((reason === "hard-timeout" || (reason === "manual-stop" && this.manuallyStopped)) &&
      this.objectiveDepth < this.targetDepth);
    const finalSnapshot = this.objectiveSnapshot;
    if (partial) {
      if (!this.progressSnapshot?.candidates?.length && !this.progressSnapshot?.length) return false;
    } else if (reason !== "cloud-cache" && (this.objectiveDepth < this.targetDepth ||
        !(this.objectiveSnapshotComplete
          ? isCompleteMultiPvSnapshot(finalSnapshot, this.objectiveExpectedPvs, this.positionId, this.fen)
          : isValidMultiPvPrefix(finalSnapshot, this.objectiveExpectedPvs, this.positionId, this.fen)))) return false;
    if (reason === "cloud-cache" &&
        !isCompleteMultiPvSnapshot(finalSnapshot, this.objectiveExpectedPvs, this.positionId, this.fen)) return false;
    const candidates = partial
      ? (this.publishedSnapshot?.candidates || this.progressSnapshot?.candidates || this.progressSnapshot || finalSnapshot)
      : finalSnapshot;
    const best = candidates[0];
    const second = candidates[1] || null;
    const safeAlternative = selectStockfishAlternative(candidates, {
      expectedPvs: candidates.length,
      positionId: this.positionId,
      fen: this.fen,
      maxLoss: Number.isFinite(Number(this.config.maxLoss)) ? Math.min(50, Math.max(0, Number(this.config.maxLoss))) : 50
    });
    const creative = safeAlternative ? Object.freeze({ ...safeAlternative }) : null;
    const finalDepth = partial ? Number(candidates[0]?.depth || this.progressDepth) : this.objectiveDepth;
    this.finalResult = Object.freeze({
      analysisId: this.analysisId,
      positionId: this.positionId,
      configKey: this.configKey,
      targetDepth: this.targetDepth,
      objectiveDepth: finalDepth,
      source: reason === "cloud-cache" ? "lichess-cloud-eval" : "stockfish",
      best,
      second,
      creative,
      candidates,
      complete: !partial,
      completeMultiPv: this.objectiveSnapshotComplete,
      reason,
      partial,
      targetReached: incompleteMultiPv ? this.objectiveCurrentDepth >= this.targetDepth : finalDepth >= this.targetDepth,
      publishedAt: Date.now()
    });
    this.publishedSnapshot = this.finalResult;
    this.status = partial && reason === "manual-stop" ? "manual-stop" : "completed";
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
