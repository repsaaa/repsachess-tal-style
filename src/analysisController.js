import { canonicalPositionId, isCompleteMultiPvSnapshot, isOrderedMultiPvPrefix, isValidMultiPvPrefix, isValidStockfishLine } from "./core.js";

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
    const previousByRank = new Map((previous?.objectiveDepth === depth ? previous.rootCandidates : [])
      .map((line) => [line.multipv, line]));
    const changedLine = prefix.some((line) => {
      const old = previousByRank.get(line.multipv);
      return !old || old.uci !== line.uci || old.pv !== line.pv || old.cp !== line.cp || old.mate !== line.mate ||
        JSON.stringify(old.wdl) !== JSON.stringify(line.wdl);
    });
    if (previous && prefix.length < previous.rootCandidates.length) return null;
    if (newDepth && previous && prefix.length < previous.rootCandidates.length) return null;
    if (!newDepth && !changedLine) return null;
    this.publishedSnapshot = next;
    return next;
  }

  makeProgressProjection(lines, depth, expectedPvs) {
    const rootCandidates = Object.freeze(lines.map((line) => Object.freeze({ ...line })));
    return Object.freeze({
      analysisId: this.analysisId,
      positionId: this.positionId,
      configKey: this.configKey,
      expectedPvs,
      objectiveDepth: depth,
      objectiveBest: rootCandidates[0] || null,
      rootCandidates,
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
      if (!this.progressSnapshot?.rootCandidates?.length && !this.progressSnapshot?.length) return false;
    } else if (this.objectiveDepth < this.targetDepth ||
        !(this.objectiveSnapshotComplete
          ? isCompleteMultiPvSnapshot(finalSnapshot, this.objectiveExpectedPvs, this.positionId, this.fen)
          : isValidMultiPvPrefix(finalSnapshot, this.objectiveExpectedPvs, this.positionId, this.fen))) return false;
    const rootCandidates = partial
      ? (this.publishedSnapshot?.rootCandidates || this.progressSnapshot?.rootCandidates || this.progressSnapshot || finalSnapshot)
      : Object.freeze((finalSnapshot || []).map((line) => Object.freeze({ ...line })));
    const finalDepth = partial ? Number(rootCandidates[0]?.depth || this.progressDepth) : this.objectiveDepth;
    this.finalResult = Object.freeze({
      analysisId: this.analysisId,
      positionId: this.positionId,
      configKey: this.configKey,
      targetDepth: this.targetDepth,
      objectiveDepth: finalDepth,
      source: "stockfish",
      objectiveBest: Array.isArray(rootCandidates) ? rootCandidates[0] : null,
      rootCandidates,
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
