import { Chess } from "chess.js";
import {
  START_FEN,
  canonicalPositionId,
  evaluationBarFill,
  evaluationBarAnchor,
  formatWhitePerspectiveEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  isCandidateSafe,
  isCompleteMultiPvSnapshot,
  isOrderedMultiPvPrefix,
  isSecondMoveWithinThreshold,
  isValidMultiPvPrefix,
  positionFromEditor,
  selectStockfishAlternative,
  validatePositionFen
} from "./core.js";
import { UciEngine } from "./uciEngine.js";
import { AnalysisController, retainStrongerSnapshot } from "./analysisController.js";
import { ProgressiveAnalysisRunner, ANALYSIS_DEPTH_BOUNDARIES } from "./depthAnalysisRunner.js";
import { cloudResultAsMultiPvSnapshot, LichessCloudEvalClient } from "./lichessCloudEval.js";
import { activatePwaUpdate, androidVersionFromUserAgent, inspectAndroidApkUpdate, inspectPwaUpdate } from "./pwaUpdates.js";
import { eraseEditorPiece, moveEditorPiece, placeEditorPiece, rememberEditorChange, restoreEditorHistory, setEditorTurn } from "./editor.js";
import { capturePlayedMoveEvaluation, evaluationForCurrentPosition } from "./postMoveEvaluation.js";
import { principalVariationText as formatPrincipalVariationText } from "./pvDisplay.js";
import "./style.css";

const PIECE_ASSET_BASE = import.meta.env.BASE_URL + "pieces/cburnett/";
const rootElement = document.querySelector("#app");
const APP_BASE_PATH = import.meta.env.BASE_URL;
if (window.top !== window.self) {
  document.body.textContent = "repsachess не открывается внутри другого сайта.";
  throw new Error("repsachess embedding is blocked.");
}
const fullEngineUrl = APP_BASE_PATH + "engine/full/stockfish-19-single.js";
const ANALYSIS_TARGET_DEPTH = 10;
const APP_VERSION = __APP_VERSION__;
const engine = new UciEngine(fullEngineUrl);
const lichessCloudEval = new LichessCloudEvalClient();
const childEvaluationCache = new Map();
const startupMarks = new Set();
function markStartupOnce(name) {
  if (startupMarks.has(name)) return;
  startupMarks.add(name);
  performance.mark("repsachess:" + name);
}
markStartupOnce("app-boot");
engine.onProgress = (progress) => {
  if (progress?.ready !== true || state.finalResult) return;
  markStartupOnce("engine-ready");
  state.engineStatus = "Stockfish 19 Full загружен · запуск первого поиска";
  renderEngineViews();
};
let toastTimer;
let deferredInstallPrompt = null;
let serviceWorkerRegistration = null;
let serviceWorkerRegistrationPromise = null;
let reloadAfterServiceWorkerUpdate = false;
let autoUpdateCheckStarted = false;
let updateCheckPromise = null;
const boundSquares = new WeakSet();
const boundActions = new WeakSet();
let state = {
  root: null,
  current: null,
  flipped: false,
  selectedSquare: null,
  dragSource: null,
  suppressNextClick: false,
  analysisId: 0,
  analysisController: null,
  analysisRunner: null,
  finalResult: null,
  latestPublishedSnapshot: null,
  displayedDepthFloor: 0,
  objectiveBest: null,
  objectiveSecond: null,
  renderDeferred: false,
  engineStatus: "Загрузка Stockfish",
  maxLoss: 50,
  // Cloud Eval is retained in the codebase but deliberately disabled in this
  // release. Ignore any legacy localStorage preference so no network request
  // can be enabled by an older installation's saved value.
  cloudEvalEnabled: false,
  cloudEvalPreview: null,
  candidates: [],
  resultPositionId: null,
  best: null,
  second: null,
  creative: null,
  analysisPaused: false,
  backgroundPaused: false,
  arrowVisibility: { best: true, second: true, creative: true },
  modal: null,
  fenDraft: "",
  fenImportError: "",
  editor: null,
  pendingPromotion: null,
  menuOpen: false,
  updateStatus: "idle",
  updateVersion: null,
  updateDownloadUrl: null,
  updateMessage: ""
};

function isAndroidApp() {
  return /(?:^|\s)repsachess\//i.test(navigator.userAgent);
}

function updateAction() {
  if (state.updateStatus !== "available") return "check-app-update";
  return isAndroidApp() ? "download-app-update" : "apply-pwa-update";
}

function updateNoticeMarkup() {
  if (state.updateStatus === "available") {
    const android = isAndroidApp();
    const title = android
      ? "Доступна новая версия repsachess " + escapeHtml(state.updateVersion) + "."
      : "Доступно обновление repsachess.";
    return '<aside class="app-update-notice" role="status" aria-live="polite"><span><strong>' + title + "</strong> " +
      (android ? "Скачивание начнётся только после нажатия." : "Страница обновится только после вашего нажатия.") + '</span><button class="primary-button" data-action="' + updateAction() + '">' +
      (android ? "Скачать" : "Обновить сейчас") + "</button></aside>";
  }
  if (state.updateStatus === "unavailable" && state.updateMessage) {
    return '<aside class="app-update-notice update-notice-muted" role="status"><span>' + escapeHtml(state.updateMessage) +
      '</span><button class="subtle-button" data-action="check-app-update">Проверить ещё раз</button></aside>';
  }
  return "";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[char]);
}

function pieceAt(piece) {
  if (!piece) return "";
  const symbol = (piece.color === "w" ? "w" : "b") + piece.type.toUpperCase();
  return '<img class="piece-svg" src="' + PIECE_ASSET_BASE + symbol + '.svg" alt="" aria-hidden="true" draggable="false">';
}

function cloneBoard(board) {
  return board.map((row) => row.map((piece) => piece ? { type: piece.type, color: piece.color } : null));
}

function currentFen() {
  return state.current?.fen || START_FEN;
}

function analysisFen() {
  return state.modal === "editor" && state.editor ? editorFen() : currentFen();
}

function formatPositionEvaluation(candidate, fen = analysisFen()) {
  let turn = "w";
  try { turn = new Chess(fen).turn(); } catch { /* Invalid drafts have no visible engine score. */ }
  return formatWhitePerspectiveEvaluation(candidate, turn);
}

function currentGame() {
  return new Chess(currentFen());
}

function prepareResultPosition(fen) {
  const positionId = canonicalPositionId(fen);
  if (state.resultPositionId !== positionId) {
    state.resultPositionId = positionId;
    state.analysisController = null;
    state.finalResult = null;
    state.latestPublishedSnapshot = null;
    state.candidates = [];
    state.objectiveBest = null;
    state.objectiveSecond = null;
    state.best = null;
    state.second = null;
    state.creative = null;
  }
  return positionId;
}

function displayResult() {
  let positionId;
  try { positionId = canonicalPositionId(analysisFen()); } catch { return null; }
  if (state.finalResult?.positionId === positionId && state.finalResult.objectiveDepth >= state.displayedDepthFloor) return state.finalResult;
  if (state.latestPublishedSnapshot?.positionId === positionId) return state.latestPublishedSnapshot;
  if (state.finalResult?.positionId === positionId) return state.finalResult;
  return null;
}

function applyDisplayedSnapshot(snapshot) {
  state.best = snapshot?.best || null;
  state.second = snapshot?.second || null;
  state.creative = snapshot?.creative || null;
  state.candidates = snapshot ? [...snapshot.candidates] : [];
}

function acceptCandidateSnapshot(lines, fen, expectedPvs, analysisId, { allowPartial = false } = {}) {
  const positionId = prepareResultPosition(fen);
  const normalized = lines.map((line) => ({ ...line, fen, positionId, analysisId }));
  if (Number(lines[0]?.depth) !== ANALYSIS_TARGET_DEPTH ||
      !(allowPartial
        ? isValidMultiPvPrefix(lines, expectedPvs, positionId, fen)
        : isCompleteMultiPvSnapshot(lines, expectedPvs, positionId, fen))) return false;
  const controller = state.analysisController;
  if (!controller || controller.positionId !== positionId || !controller.matches({ analysisId, fen, config: currentAnalysisConfig() }) ||
      !controller.acceptObjectiveSnapshot(normalized, expectedPvs, analysisId, { allowPartial })) return false;
  return true;
}

function legalMoveCount(fen) {
  try { return new Chess(fen).moves().length; } catch { return 0; }
}

function publishFinalResult(reason = "target-reached") {
  const controller = state.analysisController;
  if (!controller?.objectiveSnapshot?.length && !controller?.progressSnapshot?.length) return false;
  const result = controller.publishFinal({ reason });
  if (!result) return false;
  state.finalResult = result;
  if (result.objectiveDepth >= state.displayedDepthFloor) {
    state.displayedDepthFloor = 0;
    state.latestPublishedSnapshot = result;
    applyDisplayedSnapshot(result);
  } else {
    applyDisplayedSnapshot(displayResult());
  }
  return true;
}

function acceptCloudResult(result, fen, positionId, analysisId, config) {
  const lines = cloudResultAsMultiPvSnapshot(result, fen);
  const expectedPvs = 3;
  if (!lines || new Set(lines.map((line) => line.uci)).size !== expectedPvs ||
      !isCompleteMultiPvSnapshot(lines, expectedPvs, positionId, fen)) return false;
  const creative = selectStockfishAlternative(lines, {
    expectedPvs, positionId, fen, maxLoss: config.maxLoss
  });
  if (!creative) return false;
  const normalized = lines.map((line) => ({ ...line, fen, positionId, analysisId }));
  if (!state.analysisController?.matches({ analysisId, fen, config }) ||
      !state.analysisController.acceptObjectiveSnapshot(normalized, expectedPvs, analysisId)) return false;
  return publishFinalResult("cloud-cache");
}

function currentAnalysisConfig() {
  return { profile: "progressive", depth: ANALYSIS_TARGET_DEPTH, maxLoss: state.maxLoss, engine: engine.profile };
}

function evaluationSourceLabel(result) {
  return result?.source === "lichess-cloud-eval" ? "Lichess Cloud Eval" : "Stockfish 19 Full";
}

function toggleAnalysisPause() {
  if (state.analysisPaused) {
    state.analysisPaused = false;
    state.analysisController?.resume();
    analyzeCurrent();
    return;
  }
  if (!state.analysisController || state.finalResult) {
    analyzeCurrent();
    return;
  }
  state.analysisPaused = true;
  state.analysisRunner?.cancel();
  state.analysisRunner = null;
  engine.stop();
  state.analysisController.stopManually();
  const retained = state.latestPublishedSnapshot;
  const hasRetained = retained?.positionId === state.analysisController.positionId && retained?.configKey === state.analysisController.configKey;
  if (hasRetained) {
    state.finalResult = Object.freeze({ ...retained, complete: false, partial: true, reason: "manual-stop" });
    state.latestPublishedSnapshot = state.finalResult;
    applyDisplayedSnapshot(state.finalResult);
  } else {
    state.finalResult = null;
    state.best = null;
    state.second = null;
    state.creative = null;
    state.candidates = [];
    state.engineStatus = "Остановлено до первого полного согласованного результата";
  }
  state.engineStatus = hasRetained ? "Остановлено" : "Остановлено до первого полного согласованного результата";
  renderEngineViews();
}

function engineName() {
  return "Stockfish 19 Full";
}

function createNode(fen, parent = null, move = null) {
  return { fen, parent, move, children: [], ply: parent ? parent.ply + 1 : 0, postMoveEvaluation: null };
}

function currentPath() {
  const path = [];
  let node = state.current;
  while (node?.parent) {
    path.push(node);
    node = node.parent;
  }
  return path.reverse();
}

function evaluationForCurrentNode(result = displayResult()) {
  const fen = analysisFen();
  return evaluationForCurrentPosition(state.modal === "editor" ? null : state.current, fen, currentAnalysisConfig(), result);
}

function principalVariationText(candidate, fen = analysisFen()) {
  return formatPrincipalVariationText(candidate, fen);
}

function scoreToHeight(candidate, turn = currentGame().turn()) {
  return evaluationBarFill(candidate, turn) ?? 50;
}

function evaluationBarHasWdl(candidate, turn) {
  return evaluationBarFill(candidate, turn) !== null;
}

function arrowPoints(uci) {
  if (!uci || uci.length < 4) return null;
  const file = (square) => square.charCodeAt(0) - 97;
  const rank = (square) => Number(square[1]) - 1;
  const x1 = file(uci.slice(0, 2));
  const y1 = rank(uci.slice(0, 2));
  const x2 = file(uci.slice(2, 4));
  const y2 = rank(uci.slice(2, 4));
  return state.flipped
    ? { x1: 7 - x1 + 0.5, y1: y1 + 0.5, x2: 7 - x2 + 0.5, y2: y2 + 0.5 }
    : { x1: x1 + 0.5, y1: 7 - y1 + 0.5, x2: x2 + 0.5, y2: 7 - y2 + 0.5 };
}

function arrowSvgContent() {
  const result = displayResult();
  const arrows = [];
  const add = (candidate, className, marker, offset = 0) => {
    const point = arrowPoints(candidate?.uci);
    if (!point) return;
    const dx = point.x2 - point.x1;
    const dy = point.y2 - point.y1;
    const length = Math.hypot(dx, dy) || 1;
    const ox = (-dy / length) * offset;
    const oy = (dx / length) * offset;
    const trimStart = 0.16;
    const trimEnd = 0.20;
    arrows.push(
      '<line class="move-arrow ' + className + '" x1="' + (point.x1 + dx / length * trimStart + ox) +
      '" y1="' + (point.y1 + dy / length * trimStart + oy) +
      '" x2="' + (point.x2 - dx / length * trimEnd + ox) +
      '" y2="' + (point.y2 - dy / length * trimEnd + oy) + '" data-uci="' + escapeHtml(candidate.uci) + '" marker-end="url(#' + marker + ')" />'
    );
  };
  const best = result?.best;
  const second = visibleSecondCandidate(result);
  const creative = result?.creative;
  if (state.arrowVisibility.creative && creative?.uci) {
    const overlaps = creative.uci === best?.uci || creative.uci === second?.uci;
    add(creative, "arrow-creative" + (overlaps ? " arrow-creative-overlap" : ""), "arrow-violet", overlaps ? 0.18 : 0);
  }
  if (state.arrowVisibility.second && second?.uci !== best?.uci && second?.uci) {
    add(second, result?.second ? "arrow-second" : "arrow-second arrow-cloud-preview", "arrow-gray");
  }
  if (state.arrowVisibility.best && best?.uci) {
    add(best, result?.best ? "arrow-best" : "arrow-best arrow-cloud-preview", "arrow-blue");
  }
  return '<defs><marker id="arrow-blue" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#4ba5ff"/></marker>' +
    '<marker id="arrow-gray" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#c4cbd0"/></marker>' +
    '<marker id="arrow-violet" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#b487ff"/></marker></defs>' +
    arrows.join("");
}

function visibleSecondCandidate(result = displayResult()) {
  if (result?.rankingBasis === "post-move-stockfish") {
    const ranked = result.rankedCandidates;
    if (!Array.isArray(ranked) || ranked[0]?.uci !== result.best?.uci || ranked[1]?.uci !== result.second?.uci ||
        !result.best?.comparisonScore || !result.second?.comparisonScore) return null;
    return isSecondMoveWithinThreshold(result.best.comparisonScore, result.second.comparisonScore, state.maxLoss)
      ? result.second : null;
  }
  const candidates = result?.candidates;
  if (!result?.best?.uci || !result?.second?.uci || !Array.isArray(candidates) || candidates.length < 2 ||
      candidates[0]?.uci !== result.best.uci || candidates[1]?.uci !== result.second.uci) return null;
  const pair = candidates.slice(0, 2);
  const expectedPvs = Math.max(2, Number(result.expectedPvs) || candidates.length);
  if (!isValidMultiPvPrefix(pair, expectedPvs, result.positionId, analysisFen()) ||
      !isOrderedMultiPvPrefix(pair) || !isSecondMoveWithinThreshold(result.best, result.second, state.maxLoss)) return null;
  return result.second;
}

function arrowSvg() {
  return '<svg class="arrow-overlay" viewBox="0 0 8 8" aria-hidden="true">' + arrowSvgContent() + "</svg>";
}

function boardMarkup(game, options = {}) {
  const editing = Boolean(options.editing);
  const board = editing ? state.editor.board : game.board();
  let checkedKingSquare = null;
  if (!editing && game.isCheck()) {
    for (let row = 0; row < board.length && !checkedKingSquare; row += 1) {
      for (let file = 0; file < board[row].length; file += 1) {
        const piece = board[row][file];
        if (piece?.type === "k" && piece.color === game.turn()) {
          checkedKingSquare = String.fromCharCode(97 + file) + String(8 - row);
          break;
        }
      }
    }
  }
  const lastMove = editing ? null : state.current?.move;
  const cells = [];

  for (let visualRow = 0; visualRow < 8; visualRow += 1) {
    for (let visualCol = 0; visualCol < 8; visualCol += 1) {
      const boardRow = state.flipped ? 7 - visualRow : visualRow;
      const boardCol = state.flipped ? 7 - visualCol : visualCol;
      const piece = board[boardRow][boardCol];
      const square = String.fromCharCode(97 + boardCol) + String(8 - boardRow);
      const rank = 8 - boardRow;
      const light = (boardCol + rank) % 2 === 0;
      const selected = editing
        ? state.editor.source === square
        : state.selectedSquare === square;
      const last = lastMove && (lastMove.from === square || lastMove.to === square);
      const checkedKing = checkedKingSquare === square;
      const className = "square " + (light ? "light-square" : "dark-square") +
        (selected ? " selected-square" : "") + (last ? " last-square" : "") + (checkedKing ? " check-square" : "");
      const rankLabel = visualCol === 0 ? '<span class="coordinate rank-coordinate">' + rank + "</span>" : "";
      const fileLabel = visualRow === 7 ? '<span class="coordinate file-coordinate">' + String.fromCharCode(97 + boardCol) + "</span>" : "";
      const trayPiece = "";
      cells.push(
        '<button class="' + className + trayPiece + '" type="button" data-square="' + square +
        '" aria-label="' + square + (piece ? " " + piece.color + piece.type : " пусто") + '" draggable="false">' +
        rankLabel + (piece ? '<span class="piece ' + (piece.color === "w" ? "white-piece" : "black-piece") +
          (editing ? " editor-piece" : "") + '" draggable="false">' + pieceAt(piece) + "</span>" : "") +
        fileLabel + "</button>"
      );
    }
  }
  return '<div class="board-grid' + (editing ? " editor-board" : "") + '" data-board="true">' +
    cells.join("") + (!editing ? arrowSvg() : "") + "</div>";
}

function syncBoardGrid(target, source) {
  if (!target || !source) return;
  const oldCells = new Map([...target.querySelectorAll(":scope > .square")].map((cell) => [cell.dataset.square, cell]));
  const oldOverlay = target.querySelector(":scope > .arrow-overlay");
  target.className = source.className;
  let index = 0;
  for (const freshCell of source.querySelectorAll(":scope > .square")) {
    let cell = oldCells.get(freshCell.dataset.square);
    if (cell) {
      oldCells.delete(freshCell.dataset.square);
      if (cell.className !== freshCell.className) cell.className = freshCell.className;
      if (cell.getAttribute("aria-label") !== freshCell.getAttribute("aria-label")) {
        cell.setAttribute("aria-label", freshCell.getAttribute("aria-label") || "");
      }
      if (cell.innerHTML !== freshCell.innerHTML) cell.innerHTML = freshCell.innerHTML;
    } else {
      cell = freshCell.cloneNode(true);
    }
    const currentAtIndex = target.children[index] || null;
    if (cell !== currentAtIndex) target.insertBefore(cell, currentAtIndex);
    index += 1;
  }
  for (const cell of oldCells.values()) cell.remove();
  const freshOverlay = source.querySelector(":scope > .arrow-overlay");
  if (freshOverlay) {
    const overlay = oldOverlay || freshOverlay.cloneNode(true);
    if (oldOverlay && oldOverlay.innerHTML !== freshOverlay.innerHTML) oldOverlay.innerHTML = freshOverlay.innerHTML;
    if (target.lastElementChild !== overlay) target.appendChild(overlay);
  } else {
    oldOverlay?.remove();
  }
}

function moveSan(fen, uci) {
  if (!uci) return "—";
  const game = new Chess(fen);
  try {
    return game.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4]?.toLowerCase()
    })?.san || uci;
  } catch {
    return uci;
  }
}

function renderMoveHistory() {
  const path = currentPath();
  if (!path.length) return '<div class="history-empty">Сделайте ход, чтобы начать анализ.</div>';
  const movePairs = [];
  for (const group of groupMoveHistory(path)) {
    const white = group.white;
    const black = group.black;
    movePairs.push(
      '<div class="move-pair">' +
      '<span class="move-number">' + group.prefix + "</span>" +
      (white ? '<button class="move-chip' + (state.current === white ? " active" : "") + '" data-node-ply="' + white.ply + '">' +
        escapeHtml(white.move?.san || "") + "</button>" : "") +
      (black ? '<button class="move-chip' + (state.current === black ? " active" : "") +
        '" data-node-ply="' + black.ply + '">' + escapeHtml(black.move?.san || "") + "</button>" : "") +
      "</div>"
    );
  }
  return movePairs.join("");
}

function postMoveEvaluationText(candidate) {
  const afterMove = candidate?.afterMoveEvaluation;
  if (afterMove?.terminalOutcome) {
    const outcome = afterMove.terminalOutcome;
    if (outcome.type === "checkmate") return "Мат · победа " + (outcome.winner === "w" ? "белых" : "чёрных") + " после хода";
    if (outcome.type === "stalemate") return "Пат · ничья после хода";
    return "Ничья после хода";
  }
  if (!afterMove?.line || !afterMove.resultingFen) {
    return candidate?.afterMoveStatus === "unavailable" ? "Оценка после хода недоступна" : "Оценка после хода: анализируется";
  }
  return formatPositionEvaluation(afterMove.line, afterMove.resultingFen) +
    " · после хода · белая перспектива · Stockfish · глубина " + afterMove.depth;
}

function secondRecommendationMarkup() {
  const result = displayResult();
  const second = visibleSecondCandidate(result);
  if (!second?.uci) return "";
  const continuation = principalVariationText(second);
  return '<div class="recommendation-item second-item" data-uci="' + escapeHtml(second.uci) + '"><span class="recommendation-label"><span class="legend-dot gray-dot"></span>Второй ход</span>' +
    '<strong class="recommendation-move">' + escapeHtml(moveSan(analysisFen(), second.uci)) + "</strong>" +
    '<span class="recommendation-eval">' + escapeHtml(postMoveEvaluationText(second)) + "</span>" +
    (continuation ? '<span class="recommendation-line" aria-label="Линия второго хода">' + escapeHtml(continuation) + "</span>" : "") +
    "</div>";
}

function creativeRecommendationMarkup() {
  const result = displayResult();
  const candidate = result?.creative;
  if (!candidate?.uci) {
    const message = state.finalResult ? "Подходящего хода нет." : "Ищем подходящий ход.";
    return '<div class="creative-empty"><span class="legend-dot violet-dot"></span><span>' + message + "</span></div>";
  }
  const move = moveSan(analysisFen(), candidate.uci);
  const continuation = principalVariationText(candidate);
  return '<div class="recommendation-item creative-item" data-uci="' + escapeHtml(candidate.uci) + '"><span class="recommendation-label"><span class="legend-dot violet-dot"></span>' +
    "Творческий ход</span>" +
    '<strong class="recommendation-move">' + escapeHtml(move) + "</strong>" +
    '<span class="recommendation-eval">' + escapeHtml(postMoveEvaluationText(candidate)) + "</span>" +
    (continuation ? '<span class="recommendation-line" aria-label="Линия творческого хода">' + escapeHtml(continuation) + "</span>" : "") +
    "</div>";
}

function rankingBasisMarkup(result = displayResult()) {
  if (result?.rankingBasis !== "post-move-stockfish") return "";
  if (result.rankingComparable === false) return '<small class="recommendation-basis">Оценки кандидатов несопоставимы; подсказки скрыты.</small>';
  return '<small class="recommendation-basis">Ранг по оценкам после хода среди ' + result.rankingCount +
    (result.rankingComplete ? "" : " проверенных") + ' из ' + result.rankingPoolSize + ' вариантов MultiPV.</small>';
}

function bestContinuationMarkup(result) {
  const continuation = principalVariationText(result?.best);
  return continuation
    ? '<span class="recommendation-line" id="best-line" aria-label="Линия лучшего хода">' + escapeHtml(continuation) + "</span>"
    : '<span class="recommendation-line" id="best-line"></span>';
}

function cloudEvalMarkup() {
  if (!state.cloudEvalEnabled) return "";
  let positionId;
  try { positionId = canonicalPositionId(currentFen()); } catch { return ""; }
  const preview = state.cloudEvalPreview?.positionId === positionId ? state.cloudEvalPreview : null;
  let content = '<p class="cloud-preview-message">Проверяем кэш Lichess…</p>';
  const finalizedFromCloud = state.finalResult?.source === "lichess-cloud-eval" && state.finalResult.positionId === positionId;
  const finalizedLocally = state.finalResult?.source === "stockfish" && state.finalResult.positionId === positionId;
  if (finalizedFromCloud) content = '<p class="cloud-preview-message">Полный безопасный кэш использован; локальный поиск не запускался.</p>';
  else if (finalizedLocally && preview?.status === "hit") content = '<p class="cloud-preview-message">Кэш не подошёл для полного набора; показан результат Stockfish.</p>';
  else if (preview?.status === "miss") content = '<p class="cloud-preview-message">Для этой позиции сохранённой оценки в кэше нет.</p>';
  else if (preview?.status === "rate-limited") content = '<p class="cloud-preview-message">Кэш временно ограничил запросы. Локальный анализ продолжается.</p>' +
    '<button class="subtle-button cloud-retry-button" data-action="retry-cloud-eval">Повторить после паузы</button>';
  else if (preview?.status === "unavailable") content = '<p class="cloud-preview-message">Кэш сейчас недоступен. Локальный анализ продолжается.</p>' +
    '<button class="subtle-button cloud-retry-button" data-action="retry-cloud-eval">Повторить запрос</button>';
  else if (preview?.status === "hit") content = '<p class="cloud-preview-message">В кэше есть линии, проверяем полный набор и правило безопасности.</p>';
  return '<section class="cloud-preview" aria-label="Кэш Lichess"><div class="cloud-preview-heading">' +
    '<strong>Кэш Lichess</strong><span>Используется только полный безопасный набор</span></div>' + content +
    '<small class="cloud-preview-note">Кэш может заменить результат только до первой локальной линии Stockfish и при наличии трёх валидных легальных линий, прошедших то же правило оценки/WDL. Локальный поиск стартует параллельно.</small></section>';
}

function requestCloudPreview(fen, positionId, { retry = false } = {}) {
  if (!state.cloudEvalEnabled) {
    state.cloudEvalPreview = null;
    renderEngineViews();
    return Promise.resolve(Object.freeze({ status: "disabled" }));
  }
  state.cloudEvalPreview = { positionId, status: "loading" };
  updateCloudEvalSlot();
  const isCurrent = () => {
    if (!state.cloudEvalEnabled) return false;
    try { return canonicalPositionId(currentFen()) === positionId; } catch { return false; }
  };
  const request = retry ? lichessCloudEval.retry.bind(lichessCloudEval) : lichessCloudEval.request.bind(lichessCloudEval);
  return request(fen, { isCurrent }).then((result) => {
    if (!state.cloudEvalEnabled) return Object.freeze({ status: "disabled" });
    let activePositionId;
    try { activePositionId = canonicalPositionId(currentFen()); } catch { return Object.freeze({ status: "stale" }); }
    if (activePositionId !== positionId) return Object.freeze({ status: "stale" });
    state.cloudEvalPreview = { ...result, positionId };
    renderEngineViews();
    return result;
  });
}

function updateCloudEvalSlot() {
  const slot = rootElement.querySelector("#cloud-eval-slot");
  if (!slot) return;
  const markup = cloudEvalMarkup();
  if (slot.innerHTML !== markup) slot.innerHTML = markup;
}

function engineWaitingMarkup() {
  const result = displayResult();
  if (result?.partial && result.reason === "incomplete-ranking") return '<div class="engine-waiting partial-result" role="status">' +
    'Целевой поиск выполнен, но полный набор дочерних оценок не собран · сохранён предыдущий согласованный результат</div>';
  if (result?.partial && result.reason === "incomplete-multipv") return '<div class="engine-waiting partial-result" role="status">Поиск достиг ' +
    ANALYSIS_TARGET_DEPTH + ' ply, но итоговый MultiPV неполон · сохранён последний согласованный результат</div>';
  if (result?.partial) return '<div class="engine-waiting partial-result" role="status">Цель глубины ' +
    ANALYSIS_TARGET_DEPTH + ' ply не достигнута · показан частичный результат</div>';
  if (state.finalResult?.partial && /Целевая глубина не достигнута/.test(state.engineStatus)) {
    return '<div class="engine-waiting partial-result" role="status">' + escapeHtml(state.engineStatus) + '</div>';
  }
  if (!result && /неполный|согласованн|времени|ранжирован/i.test(state.engineStatus)) {
    return '<div class="engine-waiting partial-result" role="status">' + escapeHtml(state.engineStatus) + '</div>';
  }
  if (result?.complete === false) return '<div class="engine-waiting preliminary-result" role="status">Предварительно · анализ продолжается</div>';
  if (result || state.analysisPaused || state.backgroundPaused ||
      /ошиб|не поддерж|^(Мат|Пат|Ничья|Можно заявить)/i.test(state.engineStatus)) return "";
  const loading = /загрузка/i.test(state.engineStatus);
  return '<div class="engine-waiting" role="status" aria-live="polite"><span class="engine-wait-spinner" aria-hidden="true"></span>' +
    '<strong>' + (loading ? "Загружается Stockfish 19 Full" : "Считаем позицию…") + "</strong></div>";
}

function renderEngineViews() {
  const result = displayResult();
  applyDisplayedSnapshot(result);

  let game;
  try { game = new Chess(analysisFen()); } catch { game = currentGame(); }
  const evaluationView = evaluationForCurrentNode(result);
  const displayedCandidate = evaluationView.candidate;
  const evaluationTurn = evaluationView.turn;
  const evaluation = rootElement.querySelector("#eval-value");
  if (evaluation) evaluation.textContent = displayedCandidate ? formatWhitePerspectiveEvaluation(displayedCandidate, evaluationTurn) : "—";
  const fill = rootElement.querySelector(".eval-white-fill");
  if (fill) {
    fill.style.height = (displayedCandidate ? scoreToHeight(displayedCandidate, evaluationTurn) : 50) + "%";
    fill.classList.toggle("eval-from-top", state.flipped);
    fill.classList.toggle("eval-from-bottom", !state.flipped);
  }
  const evalBar = rootElement.querySelector(".evaluation-bar");
  if (evalBar) {
    evalBar.classList.toggle("eval-pending", !displayedCandidate);
    const hasWdl = Boolean(displayedCandidate && evaluationBarHasWdl(displayedCandidate, evaluationTurn));
    const hasTerminalOutcome = Boolean(evaluationView.terminalOutcome || displayedCandidate?.terminalOutcome);
    evalBar.classList.toggle("eval-wdl-missing", Boolean(displayedCandidate && !hasWdl && !hasTerminalOutcome));
    const source = result?.source === "lichess-cloud-eval" ? "Lichess Cloud Eval" : "Stockfish";
    const provisionalPrefix = result?.complete === false ? "Предварительно · " : "";
    evalBar.setAttribute("aria-label", !displayedCandidate ? "Ожидаем оценку" : hasTerminalOutcome
      ? "Результат завершённой позиции · " + formatWhitePerspectiveEvaluation(displayedCandidate, evaluationTurn)
      : provisionalPrefix + (hasWdl
      ? "шкала ожидаемого результата · WDL " + source
      : "WDL недоступен · шкала нейтральная; числовая оценка " + formatWhitePerspectiveEvaluation(displayedCandidate, evaluationTurn)));
    evalBar.title = !displayedCandidate ? "Ожидаем оценку" : hasTerminalOutcome
      ? "Шкала показывает действительный терминальный исход позиции"
      : hasWdl
      ? "Ожидаемый результат по WDL · " + source
      : "WDL не передан; шкала нейтральная. Числовая оценка остаётся оценкой " + source;
  }
  const evalState = rootElement.querySelector("#eval-state");
  if (evalState) evalState.textContent = evaluationView.terminalOutcome
    ? "Stockfish · сохранённый терминальный исход после сыгранной подсказки"
    : evaluationView.cached
    ? "Stockfish · сохранённый анализ этой позиции · глубина " + evaluationView.cached.depth : result
    ? (result.complete === false ? "Предварительно · " : "") + (evaluationBarHasWdl(displayedCandidate, evaluationView.turn) ? "WDL · " + (result.source === "lichess-cloud-eval" ? "Lichess" : "Stockfish") : "WDL нет · шкала нейтральная")
    : "Ожидаем расчёт";

  const board = rootElement.querySelector(".editor-screen .board-grid") || rootElement.querySelector(".board-grid");
  if (board) {
    let overlay = board.querySelector(".arrow-overlay");
    const hasVisibleArrow = result && ((state.arrowVisibility.best && result.best?.uci) ||
      (state.arrowVisibility.second && visibleSecondCandidate(result)?.uci) ||
      (state.arrowVisibility.creative && result.creative?.uci));
    const editing = state.modal === "editor" && state.editor;
    const showArrows = hasVisibleArrow && !editing;
    if (!overlay && showArrows) {
      board.insertAdjacentHTML("beforeend", arrowSvg());
      overlay = board.querySelector(".arrow-overlay");
    }
    if (overlay) overlay.innerHTML = showArrows ? arrowSvgContent() : "";
  }

  const bestMove = rootElement.querySelector("#best-move");
  if (bestMove) bestMove.textContent = result?.best?.uci ? moveSan(analysisFen(), result.best.uci) : "—";
  rootElement.querySelector(".analysis-column .best-item")?.setAttribute("data-uci", result?.best?.uci || "");
  const bestEval = rootElement.querySelector("#best-eval");
  if (bestEval) bestEval.textContent = state.best ? postMoveEvaluationText(state.best)
    : state.analysisPaused ? "Полного согласованного результата нет" : "Оценка после хода: анализируется";
  const bestLine = rootElement.querySelector("#best-line");
  if (bestLine) bestLine.textContent = principalVariationText(result?.best);
  const secondSlot = rootElement.querySelector("#second-slot");
  if (secondSlot) secondSlot.innerHTML = secondRecommendationMarkup();
  const engineWaitSlot = rootElement.querySelector("#engine-wait-slot");
  if (engineWaitSlot) engineWaitSlot.innerHTML = engineWaitingMarkup();
  updateCloudEvalSlot();
  const creativeSlot = rootElement.querySelector("#creative-slot");
  if (creativeSlot) creativeSlot.innerHTML = creativeRecommendationMarkup();
  const rankingSlot = rootElement.querySelector("#ranking-basis-slot");
  if (rankingSlot) rankingSlot.innerHTML = rankingBasisMarkup(result);
  const analysisButton = rootElement.querySelector("[data-action='toggle-analysis']");
  if (analysisButton) {
    if (state.finalResult && !state.finalResult.partial) analysisButton.remove();
    else analysisButton.textContent = state.analysisPaused ? "Продолжить" : "Остановить анализ";
    analysisButton.setAttribute("aria-pressed", String(state.analysisPaused));
  }
  const editorError = rootElement.querySelector("#editor-error");
  if (editorError && state.editor) {
    editorError.textContent = state.editor.error || "";
    editorError.classList.toggle("hidden", !state.editor.error);
  }
  attachHandlers();
  if (result?.creative && result.best && result.second &&
      board?.querySelector(".move-arrow.arrow-best") && board?.querySelector(".move-arrow.arrow-second") &&
      board?.querySelector(".move-arrow.arrow-creative")) {
    markStartupOnce("first-visible-safe-three-arrows");
  }
  if (board?.querySelector(".move-arrow.arrow-best")) markStartupOnce("first-visible-blue-arrow");
  if (board?.querySelector(".move-arrow.arrow-second")) markStartupOnce("first-visible-gray-arrow");
  if (board?.querySelector(".move-arrow.arrow-creative")) markStartupOnce("first-visible-purple-arrow");
}

function editorRights() {
  const rights = state.editor.rights;
  return '<div class="castling-options">' +
    [["K", "Белые 0-0"], ["Q", "Белые 0-0-0"], ["k", "Чёрные 0-0"], ["q", "Чёрные 0-0-0"]].map(([key, label]) =>
      '<label class="check-option"><input type="checkbox" data-right="' + key + '"' +
      (rights[key] ? " checked" : "") + "><span>" + label + "</span></label>"
    ).join("") + "</div>";
}

function editorPieceTray(color) {
  const editor = state.editor;
  const ids = color === "b"
    ? ["bk", "bq", "br", "bb", "bn", "bp"]
    : ["wk", "wq", "wr", "wb", "wn", "wp"];
  return '<div class="editor-piece-tray ' + (color === "b" ? "black-tray" : "white-tray") + '" aria-label="' +
    (color === "b" ? "Чёрные фигуры" : "Белые фигуры") + '">' + ids.map((id) =>
      '<button class="palette-piece' + (editor.tray && editor.tray.color + editor.tray.type === id ? " active" : "") +
      '" data-piece="' + id + '" title="' + id + '">' + pieceAt({ color: id[0], type: id[1] }) + "</button>"
    ).join("") + "</div>";
}

function editorMarkup() {
  const editor = state.editor;
  return '<div class="editor-screen"><header class="editor-topbar"><button class="icon-button" data-action="close-modal" aria-label="Назад">←</button>' +
    '<div><span class="brand-word">repsachess</span><span class="editor-title" id="editor-title">Редактор позиции</span></div>' +
    '<button class="primary-button editor-apply-top" data-action="analyze-position">Анализировать</button></header>' +
    '<main class="editor-main" role="dialog" aria-modal="true" aria-labelledby="editor-title"><section class="editor-board-column">' +
    editorPieceTray("b") + '<div class="editor-board-wrap">' + boardMarkup(null, { editing: true }) + "</div>" +
    editorPieceTray("w") + '<div class="editor-quick-tools">' +
    '<button class="palette-piece' + (editor.tray === "move" ? " active" : "") + '" data-piece="move" title="Переместить" aria-label="Переместить">↔</button>' +
    '<button class="palette-piece erase-tool' + (editor.tray === "erase" ? " active" : "") + '" data-piece="erase" title="Удалить" aria-label="Удалить">⌫</button>' +
    '<button class="palette-piece" data-action="editor-undo" title="Отменить" aria-label="Отменить">↶</button>' +
    '<button class="palette-piece" data-action="editor-redo" title="Повторить" aria-label="Повторить">↷</button>' +
    '<button class="subtle-button" data-action="editor-flip">Перевернуть</button>' +
    '<button class="subtle-button" data-action="editor-clear">Очистить</button>' +
    '<button class="subtle-button" data-action="editor-reset">Начальная позиция</button></div>' +
    "</section>" +
    '<aside class="editor-tools">' +
    '<div class="tool-section"><h3>Очередь хода</h3><div class="segmented">' +
    '<button data-turn="w" class="' + (editor.turn === "w" ? "active" : "") + '">Ход белых</button>' +
    '<button data-turn="b" class="' + (editor.turn === "b" ? "active" : "") + '">Ход чёрных</button></div>' +
    "</div>" +
    '<div class="tool-section"><h3>Рокировка</h3>' + editorRights() + "</div>" +
    '<div class="tool-section"><h3>Взятие на проходе</h3><input class="text-field" id="editor-ep" maxlength="2" placeholder="—" value="' +
    escapeHtml(editor.ep === "-" ? "" : editor.ep) + '"><p class="field-hint">Например, e3</p></div>' +
    '<p id="editor-error" class="inline-error' + (editor.error ? "" : " hidden") + '" role="alert">' + escapeHtml(editor.error) + "</p>" +
    '<button class="primary-button full-width editor-apply-bottom" data-action="analyze-position">Применить позицию и открыть анализ</button></aside></main></div>';
}

function settingsMarkup() {
  return '<div class="modal-backdrop" data-dismiss="true"><section class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">' +
    '<div class="modal-heading"><div><p class="eyebrow">ДВИЖОК</p><h2 id="settings-title">Настройки анализа</h2></div>' +
    '<button class="icon-button" data-action="close-modal" aria-label="Закрыть">×</button></div>' +
    '<div class="setting-row"><div><strong>Stockfish 19 Full</strong><span>Постепенные варианты · цель ' + ANALYSIS_TARGET_DEPTH + ' ply · MultiPV до 10</span></div></div>' +
    '<p class="field-hint">Синий, серый и безопасный фиолетовый ходы появляются из согласованных линий поиска. Итог фиксируется после bestmove на целевой глубине. Cloud Eval временно выключен; запросы в сеть не отправляются.</p>' +
    '<div class="setting-row"><div><strong>Допустимая потеря</strong><span>Максимальная разница от лучшего хода</span></div>' +
    '<output id="loss-value">' + (state.maxLoss / 100).toFixed(2) + "</output></div>" +
    '<input id="loss-control" type="range" min="0" max="50" step="5" value="' + Math.min(50, state.maxLoss) + '">' +
    '<p class="field-hint">PV2 сравнивается по cp с PV1 и допускается при потере до 0.50 пешки. Фиолетовая безопасная альтернатива также проходит проверку WDL.</p>' +
    '<div class="tool-section"><h3>Стрелки</h3>' +
    [["best", "Синий · лучший ход"], ["second", "Серый · второй ход"], ["creative", "Фиолетовый · творческий ход"]].map(([key, label]) =>
      '<label class="check-option"><input type="checkbox" data-arrow="' + key + '"' + (state.arrowVisibility[key] ? " checked" : "") +
      '><span>' + label + "</span></label>").join("") + "</div>" +
    '<button class="primary-button full-width" data-action="apply-settings">Сохранить настройки</button></section></div>';
}

function promotionMarkup() {
  return '<div class="modal-backdrop promotion-backdrop"><section class="modal promotion-modal" role="dialog" aria-modal="true">' +
    '<h2>Превращение пешки</h2><p>Выберите фигуру</p><div class="promotion-options">' +
    ["q", "r", "b", "n"].map((type) => '<button data-promotion="' + type + '">' +
      pieceAt({ color: state.pendingPromotion?.color || "w", type }) + "</button>").join("") +
    "</div></section></div>";
}

function modalMarkup() {
  if (state.pendingPromotion) return promotionMarkup();
  if (state.modal === "editor" && state.editor) return editorMarkup();
  if (state.modal === "settings") return settingsMarkup();
  if (state.modal === "fen-import") return fenImportMarkup();
  return "";
}

function fenImportMarkup() {
  return '<div class="modal-backdrop fen-import-backdrop"><section class="modal fen-import-modal" role="dialog" aria-modal="true" aria-labelledby="fen-import-title">' +
    '<div class="modal-heading"><div><p class="eyebrow">АНАЛИЗ ПОЗИЦИИ</p><h2 id="fen-import-title">Ввести FEN</h2></div>' +
    '<button class="icon-button" data-action="close-modal" aria-label="Закрыть">×</button></div>' +
    '<label class="fen-import-label" for="analysis-fen-input">Полная запись позиции</label>' +
    '<textarea id="analysis-fen-input" rows="3" spellcheck="false" autocomplete="off" autocapitalize="off">' + escapeHtml(state.fenDraft) + '</textarea>' +
    (state.fenImportError ? '<p class="inline-error" role="alert">' + escapeHtml(state.fenImportError) + '</p>' : "") +
    '<div class="modal-actions"><button class="subtle-button" data-action="close-modal">Отмена</button>' +
    '<button class="primary-button" data-action="apply-fen">Применить позицию</button></div></section></div>';
}

function renderBoardOnly() {
  const existing = rootElement.querySelector(".board-column > .board-and-eval .board-grid");
  if (!existing) return render();
  const template = document.createElement("template");
  template.innerHTML = boardMarkup(currentGame());
  syncBoardGrid(existing, template.content.firstElementChild);
}

function syncEditorDom() {
  const editor = state.editor;
  const screen = rootElement.querySelector(".editor-screen");
  if (!editor || !screen) return false;
  const oldBoard = screen.querySelector(".editor-board");
  if (oldBoard) {
    const template = document.createElement("template");
    template.innerHTML = boardMarkup(null, { editing: true });
    syncBoardGrid(oldBoard, template.content.firstElementChild);
  }
  screen.querySelectorAll("[data-piece]").forEach((button) => {
    const value = button.dataset.piece;
    const active = editor.tray === value || (typeof editor.tray === "object" && editor.tray && editor.tray.color + editor.tray.type === value);
    button.classList.toggle("active", Boolean(active));
  });
  screen.querySelectorAll("[data-turn]").forEach((button) => button.classList.toggle("active", button.dataset.turn === editor.turn));
  screen.querySelectorAll("[data-right]").forEach((input) => { input.checked = Boolean(editor.rights[input.dataset.right]); });
  const epInput = screen.querySelector("#editor-ep");
  if (epInput && document.activeElement !== epInput) epInput.value = editor.ep || "";
  const error = screen.querySelector("#editor-error");
  if (error) {
    error.textContent = editor.error || "";
    error.classList.toggle("hidden", !editor.error);
  }
  return true;
}

function render() {
  if (state.dragSource) {
    state.renderDeferred = true;
    return;
  }
  state.renderDeferred = false;
  if (state.modal === "editor" && syncEditorDom()) return;
  const result = displayResult();
  applyDisplayedSnapshot(result);
  const game = currentGame();
  const sourceTurn = currentGame().turn();
  const displayedTurn = game.turn();
  const sourceTurnLabel = sourceTurn === "w" ? "Ход белых" : "Ход чёрных";
  const displayedTurnLabel = displayedTurn === "w" ? "Ход белых" : "Ход чёрных";
  const evaluationView = evaluationForCurrentNode(result);
  const displayedCandidate = evaluationView.candidate;
  const height = displayedCandidate ? scoreToHeight(displayedCandidate, evaluationView.turn) : 50;
  const hasWdl = Boolean(displayedCandidate && evaluationBarHasWdl(displayedCandidate, evaluationView.turn));
  const evalText = displayedCandidate ? formatWhitePerspectiveEvaluation(displayedCandidate, evaluationView.turn) : "—";
  const path = currentPath();
  const branches = state.current.children;
  const updateLabel = state.updateStatus === "checking" ? "Проверяем…" :
    state.updateStatus === "current" ? "Актуально" :
      state.updateStatus === "unavailable" ? "Повторить" : "Проверить обновления";

  const previousBoard = rootElement.querySelector(".board-grid");
  rootElement.innerHTML = [
    '<main class="app-shell">',
    '<header class="topbar"><a class="brand" href="' + APP_BASE_PATH + '" aria-label="repsachess — главная"><span class="brand-mark">r</span><span class="brand-word">repsachess</span><span class="brand-sub">АНАЛИЗ</span></a>',
    '<div class="top-actions"><span class="online-badge" title="Локальный анализ Stockfish"><span class="status-led"></span>Локально</span>',
    '<button class="subtle-button header-button header-update-button" data-action="check-app-update" aria-label="Проверить обновления приложения, установлена версия ' + escapeHtml(APP_VERSION) + '" title="Установлена repsachess ' + escapeHtml(APP_VERSION) + '"><span class="header-update-symbol" aria-hidden="true">↻</span><span class="header-update-label">' + escapeHtml(updateLabel) + '</span></button>',
    '<button class="subtle-button header-button header-create-button" data-action="open-editor" aria-label="Создать позицию"><span class="header-create-symbol" aria-hidden="true">＋</span><span class="header-create-label">Создать позицию</span></button>',
    '<button class="icon-button flip-header" data-action="flip" aria-label="Перевернуть доску" title="Перевернуть доску">⇅</button>',
    '<button class="icon-button" data-action="toggle-menu" aria-label="Меню">⋮</button>',
    (state.menuOpen ? '<div class="menu-popover"><button data-action="open-editor">Редактор позиции</button><button data-action="open-settings">Настройки анализа</button><button data-action="import-fen">Ввести FEN</button><button data-action="reset-board">Начальная позиция</button><button data-action="check-app-update">Проверить обновления</button><button data-action="install-app" class="' + (deferredInstallPrompt ? "" : "hidden") + '">Установить repsachess</button></div>' : ""),
    "</div></header>", updateNoticeMarkup(),
    '<section class="page-heading"><div><p class="eyebrow">repsachess · АНАЛИЗ</p><h1>Шахматный анализ</h1></div>',
    '<div class="session-chip"><span class="session-icon">◈</span><span>Позиция этого сеанса</span></div></section>',
    '<section class="workspace"><div class="board-column"><div class="board-toolbar"><div class="turn-indicator"><span class="turn-dot ' + (displayedTurn === "w" ? "white-turn" : "black-turn") + '"></span><span>' + displayedTurnLabel + '</span></div></div>',
    '<div class="board-and-eval"><div class="board-frame">' + boardMarkup(game) + '</div><div class="evaluation-column' + (state.flipped ? " board-flipped" : "") + '"><span class="eval-value" id="eval-value">' + escapeHtml(evalText) + '</span><span class="eval-state" id="eval-state">' + (evaluationView.cached ? "Stockfish · сохранённый анализ этой позиции · глубина " + evaluationView.cached.depth : result ? hasWdl ? "WDL · Stockfish · глубина " + result.objectiveDepth : "WDL нет · шкала нейтральная" : "Ожидаем оценку") + '</span>',
    '<div class="evaluation-bar' + (displayedCandidate ? hasWdl ? "" : " eval-wdl-missing" : " eval-pending") + '" aria-label="' + (displayedCandidate ? hasWdl ? "Шкала WDL · Stockfish · текущая позиция" : "WDL недоступен · шкала нейтральная" : "Идёт анализ Stockfish") + '" title="' + (displayedCandidate ? hasWdl ? "Шкала ожидаемого результата Stockfish для текущей позиции" : "WDL не передан; числовая оценка не изменена" : "Ожидаем оценку") + '"><div class="eval-white-fill eval-from-' + evaluationBarAnchor(state.flipped) + '" style="height:' + height + '%"></div><div class="eval-center"></div></div>',
    '<span class="eval-side-label eval-white-label">БЕЛЫЕ</span><span class="eval-side-label eval-black-label">ЧЁРНЫЕ</span></div></div>',
    '<div class="board-controls"><button data-action="first" title="Начало" aria-label="Начало">|◀</button><button data-action="back" title="Назад" aria-label="Назад">←</button>',
    '<span class="ply-counter">' + path.length + " / " + Math.max(path.length, countNodes(state.root) - 1) + '</span>',
    '<button data-action="forward" title="Вперёд" aria-label="Вперёд">→</button><button data-action="last" title="Последняя позиция" aria-label="Последняя позиция">▶|</button>',
    '<span class="control-divider"></span><button data-action="flip" title="Перевернуть" aria-label="Перевернуть">⇅</button>',
    '<button class="editor-control" data-action="open-editor"><span>＋</span> Редактор доски</button>',
    '<button class="fen-control" data-action="import-fen" title="Ввести FEN">FEN</button>',
    (state.finalResult && !state.finalResult.partial ? "" : '<button class="continuous-control" data-action="toggle-analysis">' +
      (state.analysisPaused ? "Продолжить" : "Остановить анализ") + '</button>'), '</div>',
    "</div>",
    '<aside class="analysis-column"><section class="recommendation-card"><div class="panel-heading"><div><p class="eyebrow">РЕКОМЕНДАЦИИ</p><h2>Подсказки</h2></div><button class="icon-button compact" data-action="open-settings" title="Настройки">⚙</button></div>',
    '<div class="recommendation-item best-item" data-uci="' + escapeHtml(state.best?.uci || "") + '"><span class="recommendation-label"><span class="legend-dot blue-dot"></span>Лучший ход</span>',
    '<strong class="recommendation-move" id="best-move">' + escapeHtml(state.best ? moveSan(currentFen(), state.best.uci) : "—") + '</strong>',
    '<span class="recommendation-eval" id="best-eval">' + escapeHtml(state.best ? postMoveEvaluationText(state.best)
      : state.analysisPaused ? "Полного согласованного результата нет" : "Оценка после хода: анализируется") + "</span>" + bestContinuationMarkup(result) + "</div>",
    '<div id="engine-wait-slot">' + engineWaitingMarkup() + "</div>",
    '<div id="second-slot">' + secondRecommendationMarkup() + "</div>",
    '<div id="creative-slot">' + creativeRecommendationMarkup() + "</div>",
    '<div id="ranking-basis-slot">' + rankingBasisMarkup(result) + "</div>",
    '<div id="cloud-eval-slot">' + cloudEvalMarkup() + "</div>",
    '<div class="recommendation-footer"><span>Сторона хода</span><strong>' + sourceTurnLabel + "</strong></div></section>",
    '</aside>',
    '<div class="history-panel"><div class="panel-heading"><div><p class="eyebrow">ПАРТИЯ</p><h2>Ходы и варианты</h2></div>',
    '<span class="history-count">' + (path.length ? path.length + " ходов" : "Новая позиция") + "</span></div>",
    '<div class="move-list">' + renderMoveHistory() + "</div>",
    (branches.length ? '<div class="variation-row"><span>Варианты</span>' + branches.map((node, index) =>
      '<button class="variation-chip' + (state.current === node ? " active" : "") + '" data-branch="' + index + '">' +
      escapeHtml(node.move?.san || "Ход") + "</button>"
    ).join("") + "</div>" : ""),
    "</div></section>",
    '<footer class="footer"><span>repsachess <span class="footer-separator">·</span> ' + engineName() + '</span><span>Помощник для разрешённого анализа</span></footer>',
    modalMarkup(),
    '<div id="toast" class="toast" role="status" aria-live="polite"></div>',
    "</main>"
  ].join("");
  const freshBoard = rootElement.querySelector(".board-grid");
  if (previousBoard && freshBoard) {
    syncBoardGrid(previousBoard, freshBoard);
    freshBoard.replaceWith(previousBoard);
  }
  attachHandlers();
}

function countNodes(node) {
  if (!node) return 1;
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0);
}

function renderThenAnalyze({ force = false } = {}) {
  try {
    const positionId = prepareResultPosition(currentFen());
    const configKey = JSON.stringify(currentAnalysisConfig());
    if (!force && state.finalResult?.positionId === positionId && state.finalResult.configKey === configKey) {
      render();
      return;
    }
  } catch (error) {
    state.resultPositionId = null;
    state.engineStatus = "Позиция не поддерживается движком";
    state.best = null;
    state.second = null;
    state.creative = null;
    state.candidates = [];
    state.analysisController = null;
    state.finalResult = null;
    render();
    showToast(error.message || "Позиция не поддерживается движком.");
    return;
  }
  state.engineStatus = "Анализ позиции…";
  render();
  analyzeCurrent();
}

function outcomeStatus(outcome) {
  if (outcome.type === "checkmate") return "Мат · победа " + (outcome.winner === "w" ? "белых" : "чёрных");
  if (outcome.type === "stalemate") return "Пат · ничья";
  if (outcome.reason === "insufficient-material") return "Ничья · недостаточно материала";
  if (outcome.reason === "seventy-five-move-rule") return "Ничья · правило 75 ходов";
  if (outcome.reason === "fivefold-repetition") return "Ничья · пятикратное повторение";
  if (outcome.reason === "fifty-move-rule") return "Можно заявить ничью · правило 50 ходов";
  if (outcome.reason === "threefold-repetition") return "Можно заявить ничью · троекратное повторение";
  return "Партия завершена";
}

function analyzeCurrent() {
  const analysisId = ++state.analysisId;
  state.analysisRunner?.cancel();
  state.analysisRunner = null;
  engine.stop();
  state.analysisPaused = false;
  state.backgroundPaused = false;
  let fen;
  let positionId;
  let game;
  try {
    game = validatePositionFen(currentFen());
    fen = game.fen();
    positionId = prepareResultPosition(fen);
  } catch (error) {
    engine.stop();
    state.resultPositionId = null;
    state.analysisController = null;
    state.finalResult = null;
    state.latestPublishedSnapshot = null;
    state.candidates = [];
    state.best = null;
    state.second = null;
    state.creative = null;
    state.engineStatus = "Позиция не поддерживается движком";
    renderEngineViews();
    showToast(error.message || "Позиция не поддерживается движком.");
    return;
  }
  const config = currentAnalysisConfig();
  const configKey = JSON.stringify(config);
  if (state.latestPublishedSnapshot && state.latestPublishedSnapshot.configKey !== configKey) {
    state.latestPublishedSnapshot = null;
    state.finalResult = null;
    applyDisplayedSnapshot(null);
  }
  state.finalResult = null;
  const retainedSnapshot = state.latestPublishedSnapshot?.positionId === positionId && state.latestPublishedSnapshot.configKey === configKey
    ? state.latestPublishedSnapshot : null;
  state.displayedDepthFloor = retainedSnapshot?.objectiveDepth || 0;
  applyDisplayedSnapshot(retainedSnapshot);
  state.objectiveBest = state.best;
  state.objectiveSecond = state.second;
  state.analysisController = new AnalysisController({
    analysisId,
    fen,
    config,
    targetDepth: ANALYSIS_TARGET_DEPTH
  });
  state.analysisController.setStatus("loading");
  const isCurrentAnalysis = () => {
    if (state.analysisId !== analysisId || state.analysisPaused || state.backgroundPaused) return false;
    try { return canonicalPositionId(currentFen()) === positionId; } catch { return false; }
  };
  const path = currentPath();
  const historyNodes = path.length ? [state.root, ...path.slice(0, -1)] : [];
  const outcome = getPositionOutcome(game, historyNodes.map((node) => node.fen));
  if (outcome && outcome.type !== "claimable-draw") {
    engine.stop();
    state.latestPublishedSnapshot = null;
    state.finalResult = null;
    state.resultPositionId = positionId;
    state.candidates = [];
    state.best = null;
    state.second = null;
    state.creative = null;
    state.finalResult = null;
    state.engineStatus = outcomeStatus(outcome);
    renderEngineViews();
    return;
  }

  state.engineStatus = "Ожидаем расчёт Stockfish";
  renderEngineViews();
  let localLinePublished = false;
  let cloudWon = false;
  const fail = (message) => {
    if (!isCurrentAnalysis() || cloudWon) return;
    state.analysisController?.fail(message || "Stockfish не смог проанализировать позицию.");
    state.engineStatus = "Ошибка движка";
    renderEngineViews();
    showToast(message || "Stockfish не смог проанализировать позицию.");
  };
  const runLocalCalculation = () => {
    if (!isCurrentAnalysis()) return;
    const expectedPvs = Math.min(10, game.moves().length || 1);
    markStartupOnce("search-start");
    state.engineStatus = "Stockfish 19 Full · цель 10 ply";
    renderEngineViews();
    const makeSnapshot = (rootLines, depth) => {
      if (!isCurrentAnalysis() || cloudWon) return null;
      const normalized = rootLines.map((line) => ({ ...line, fen, positionId, analysisId }));
      const snapshot = state.analysisController?.acceptProgressLines(normalized, expectedPvs, analysisId);
      if (!snapshot || snapshot.objectiveDepth !== depth) return null;
      localLinePublished = true;
      if (depth === ANALYSIS_TARGET_DEPTH &&
          !acceptCandidateSnapshot(normalized, fen, expectedPvs, analysisId)) return null;
      return snapshot;
    };
    state.analysisRunner = new ProgressiveAnalysisRunner({
      engine,
      evaluationCache: childEvaluationCache,
      selectCandidates: (snapshot) => ({ candidates: snapshot.candidates, maxLoss: state.maxLoss }),
      makeSnapshot,
      onStage: ({ snapshot, depth, final }) => {
        if (!isCurrentAnalysis() || cloudWon) return;
        if (final) {
          if (!snapshot.rankingComplete || snapshot.rankingComparable === false) return;
          if (!publishFinalResult()) {
            state.analysisController?.fail("Не удалось зафиксировать полный MultiPV на глубине 10 ply.");
            state.engineStatus = "Ошибка Stockfish";
            renderEngineViews();
            return;
          }
          const result = state.finalResult;
          state.finalResult = Object.freeze({ ...result, best: snapshot.best, second: snapshot.second,
            objectiveBest: snapshot.objectiveBest, creative: snapshot.creative, candidates: snapshot.candidates, rankedCandidates: snapshot.rankedCandidates,
            rankingBasis: snapshot.rankingBasis, rankingComplete: snapshot.rankingComplete,
            rankingComparable: snapshot.rankingComparable, rankingCount: snapshot.rankingCount,
            rankingPoolSize: snapshot.rankingPoolSize });
          state.latestPublishedSnapshot = state.finalResult;
          applyDisplayedSnapshot(state.finalResult);
          state.engineStatus = "Анализ завершён · Stockfish 19 Full · 10 ply";
          markStartupOnce("analysis-complete");
        } else {
          const displayed = retainStrongerSnapshot(state.latestPublishedSnapshot, snapshot, state.displayedDepthFloor);
          if (displayed === snapshot) {
            state.latestPublishedSnapshot = snapshot;
            state.displayedDepthFloor = depth;
            applyDisplayedSnapshot(snapshot);
          }
          state.engineStatus = "Stockfish 19 Full · согласованный снимок " + depth + "/10 ply";
        }
        renderEngineViews();
        if (snapshot.best) markStartupOnce("first-valid-line");
        if (snapshot.second) markStartupOnce("first-valid-pv-1-to-2");
        if (snapshot.creative) markStartupOnce("first-valid-pv-1-to-3");
        if (snapshot.creative && snapshot.best && snapshot.second) markStartupOnce("first-safe-three-recommendations");
        if (final && state.finalResult?.creative) {
          markStartupOnce("first-visible-safe-three-arrows");
        }
      },
      onFinal: ({ snapshot, complete = true }) => {
        if (!isCurrentAnalysis() || cloudWon) return;
        if (!complete) return;
        if (!state.finalResult) {
          state.analysisController?.fail("Финальный снимок глубины 10 ply не опубликован.");
          state.engineStatus = "Ошибка Stockfish";
          renderEngineViews();
        }
      },
      onIncomplete: ({ depth, final, phase, previous, rankingComplete, rankingComparable }) => {
        if (!isCurrentAnalysis()) return;
        if (phase === "child") return;
        if (final) {
          const retained = previous || (state.latestPublishedSnapshot?.positionId === positionId ? state.latestPublishedSnapshot : null);
          if (retained?.positionId === positionId && retained.configKey === configKey) {
            state.finalResult = Object.freeze({ ...retained, complete: false, partial: true,
              targetReached: false, reason: "incomplete-ranking", attemptedDepth: depth });
            state.latestPublishedSnapshot = state.finalResult;
            applyDisplayedSnapshot(state.finalResult);
          } else {
            state.finalResult = null;
            state.best = null;
            state.second = null;
            state.creative = null;
            state.candidates = [];
          }
          const retainedStatus = rankingComparable === false
            ? "Финальный рейтинг Stockfish несопоставим · сохранён последний полный результат"
            : rankingComplete === false
              ? "Не все дочерние оценки готовы · сохранён последний полный результат"
              : "Не удалось завершить согласованный набор на глубине " + depth + " ply";
          state.engineStatus = retained
            ? retainedStatus
            : rankingComparable === false
              ? "Финальный рейтинг Stockfish несопоставим; полного предыдущего результата нет"
              : rankingComplete === false
                ? "Не все дочерние оценки готовы; полного предыдущего результата нет"
                : retainedStatus;
        } else {
          state.engineStatus = "Нет полного согласованного набора на глубине " + depth + " ply · продолжаем поиск";
        }
        renderEngineViews();
      },
      onError: fail,
      onTimeout: (message, detail = {}) => {
        if (!isCurrentAnalysis()) return;
        const retained = state.latestPublishedSnapshot?.positionId === positionId && state.latestPublishedSnapshot?.configKey === configKey
          ? state.latestPublishedSnapshot : null;
        if (!retained) {
          state.finalResult = null;
          state.best = null;
          state.second = null;
          state.creative = null;
          state.candidates = [];
        } else {
          state.finalResult = Object.freeze({ ...retained, complete: false, partial: true, targetReached: false,
            reason: "hard-timeout", candidates: Object.freeze([...retained.candidates]) });
          state.latestPublishedSnapshot = state.finalResult;
          applyDisplayedSnapshot(state.finalResult);
        }
        state.engineStatus = detail.phase === "sequence"
          ? retained ? "Общий предел времени анализа достигнут · показан последний полный согласованный набор"
            : "Общий предел времени анализа достигнут до первого полного согласованного набора"
          : detail.phase === "child"
            ? "Не удалось завершить оценку позиции после хода · показан последний согласованный набор"
            : retained ? "Цель 10 ply не достигнута · показан последний согласованный результат"
              : "Поиск остановлен до первого полного согласованного результата · " + (message || "тайм-аут");
        renderEngineViews();
      }
    });
    state.analysisRunner.start({ fen, multipv: expectedPvs, analysisId, configKey,
      historyFens: historyNodes.map((node) => node.fen), depths: ANALYSIS_DEPTH_BOUNDARIES, isCurrent: isCurrentAnalysis });
  };
  runLocalCalculation();
  if (!state.cloudEvalEnabled) return;
  void requestCloudPreview(fen, positionId).then((cloudResult) => {
    if (!isCurrentAnalysis() || localLinePublished || state.analysisController?.finalResult) return;
    if (acceptCloudResult(cloudResult, fen, positionId, analysisId, config)) {
      cloudWon = true;
      engine.stop();
      state.engineStatus = "Результат получен из кэша Lichess";
      renderEngineViews();
      markStartupOnce("analysis-complete");
      if (state.finalResult?.creative) {
        markStartupOnce("first-safe-three-recommendations");
        markStartupOnce("first-visible-safe-three-arrows");
      }
      return;
    }
  }).catch(() => {});
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
}

function openEditor() {
  state.analysisRunner?.cancel();
  state.analysisRunner = null;
  engine.stop();
  state.analysisId += 1;
  if (state.finalResult?.source === "lichess-cloud-eval" || state.latestPublishedSnapshot?.source === "lichess-cloud-eval") {
    state.finalResult = null;
    state.latestPublishedSnapshot = null;
    applyDisplayedSnapshot(null);
  }
  const game = currentGame();
  const fields = currentFen().split(" ");
  const rightsString = fields[2] || "-";
  state.editor = {
    board: cloneBoard(game.board()),
    turn: game.turn(),
    rights: {
      K: rightsString.includes("K"),
      Q: rightsString.includes("Q"),
      k: rightsString.includes("k"),
      q: rightsString.includes("q")
    },
    ep: fields[3] && fields[3] !== "-" ? fields[3] : "",
    halfmove: Number(fields[4] || 0),
    fullmove: Number(fields[5] || 1),
    tray: null,
    source: null,
    error: "",
    undo: [],
    redo: [],
    status: ""
  };
  state.modal = "editor";
  state.menuOpen = false;
  render();
}

function editorFen() {
  const ep = state.editor.ep?.trim() || "-";
  return positionFromEditor(state.editor.board, state.editor.turn, state.editor.rights, ep, state.editor.halfmove, state.editor.fullmove);
}

function validateCastling(fen) {
  const fields = fen.split(" ");
  const rights = fields[2] || "-";
  if (rights === "-") return;
  const game = new Chess(fields.slice(0, 4).concat(["0", "1"]).join(" "));
  const squares = {
    K: game.get("e1")?.type === "k" && game.get("e1")?.color === "w" && game.get("h1")?.type === "r" && game.get("h1")?.color === "w",
    Q: game.get("e1")?.type === "k" && game.get("e1")?.color === "w" && game.get("a1")?.type === "r" && game.get("a1")?.color === "w",
    k: game.get("e8")?.type === "k" && game.get("e8")?.color === "b" && game.get("h8")?.type === "r" && game.get("h8")?.color === "b",
    q: game.get("e8")?.type === "k" && game.get("e8")?.color === "b" && game.get("a8")?.type === "r" && game.get("a8")?.color === "b"
  };
  if ([...rights].some((right) => !squares[right])) {
    throw new Error("Право рокировки требует короля и ладью на исходных клетках.");
  }
}

function applyEditorPosition() {
  const fen = editorFen();
  try {
    validateCastling(fen);
    const game = validatePositionFen(fen);
    state.root = createNode(game.fen());
    state.current = state.root;
    state.modal = null;
    state.editor = null;
    state.selectedSquare = null;
    renderThenAnalyze({ force: true });
  } catch (error) {
    state.editor.error = error.message || "Не удалось проверить эту позицию.";
    render();
  }
}

function addMove(from, to, promotion = "q") {
  const sourceFen = currentFen();
  const sourceResult = displayResult();
  const shownResult = sourceResult ? { ...sourceResult, second: visibleSecondCandidate(sourceResult) } : null;
  const game = currentGame();
  const legal = game.moves({ square: from, verbose: true }).filter((move) => move.to === to);
  if (!legal.length) {
    const target = game.get(to);
    if (target?.color === game.turn()) {
      state.selectedSquare = to;
      render();
    } else {
      state.selectedSquare = null;
      render();
      showToast("Нелегальный ход.");
    }
    return;
  }
  const needsPromotion = legal.some((move) => move.promotion);
  if (needsPromotion && promotion === null) {
    state.pendingPromotion = { from, to, color: game.turn() };
    render();
    return;
  }

  const move = game.move({
    from,
    to,
    ...(needsPromotion ? { promotion } : {})
  });
  if (!move) return;
  const playedUci = move.from + move.to + (move.promotion || "");
  const postMoveEvaluation = capturePlayedMoveEvaluation(shownResult, sourceFen, playedUci, game.fen(), currentAnalysisConfig());

  let child = state.current.children.find((node) => node.move?.san === move.san);
  if (!child) {
    child = createNode(game.fen(), state.current, move);
    state.current.children.push(child);
  }
  child.postMoveEvaluation = postMoveEvaluation;
  state.current = child;
  state.selectedSquare = null;
  state.pendingPromotion = null;
  renderThenAnalyze();
}

function handleNormalSquare(square) {
  const game = currentGame();
  if (!state.selectedSquare) {
    const piece = game.get(square);
    if (!piece || piece.color !== game.turn()) {
      return;
    }
    state.selectedSquare = square;
    renderBoardOnly();
    return;
  }
  if (state.selectedSquare === square) {
    state.selectedSquare = null;
    renderBoardOnly();
    return;
  }
  addMove(state.selectedSquare, square, null);
}

function handleEditorSquare(square) {
  const file = square.charCodeAt(0) - 97;
  const row = 8 - Number(square[1]);
  const editor = state.editor;

  if (editor.tray === "erase") {
    if (eraseEditorPiece(editor, square)) {
      editor.status = "Позиция изменена.";
      render();
    }
    return;
  }

  if (editor.tray && editor.tray !== "move") {
    if (placeEditorPiece(editor, square, editor.tray)) {
      editor.status = "Позиция изменена.";
      render();
    }
    return;
  }

  if (editor.source) {
    if (editor.source === square) {
      editor.source = null;
      render();
    } else {
      if (moveEditorPiece(editor, editor.source, square)) {
        editor.status = "Позиция изменена.";
        render();
      }
    }
    return;
  }

  if (editor.board[row][file]) {
    editor.source = square;
    render();
  }
}

function finishSquareDrag(from, to) {
  state.dragSource = null;
  if (!from || !to || from === to) return false;
  if (state.modal === "editor") {
    state.editor.tray = "move";
    state.editor.source = from;
    handleEditorSquare(to);
  } else {
    addMove(from, to, null);
  }
  state.suppressNextClick = true;
  setTimeout(() => { state.suppressNextClick = false; }, 250);
  return true;
}

function flushDeferredRender() {
  if (!state.dragSource && state.renderDeferred) render();
}

function navigateTo(node) {
  if (!node) return;
  state.current = node;
  state.selectedSquare = null;
  renderThenAnalyze();
}

function moveToEnd(node) {
  let cursor = node;
  while (cursor.children.length) cursor = cursor.children[0];
  return cursor;
}

function handleAction(action, candidateKey = null) {
  if (action === "toggle-analysis") return toggleAnalysisPause();
  if (action === "open-editor") return openEditor();
  if (action === "close-modal") {
    const resumeAnalysis = state.modal === "editor";
    state.modal = null;
    state.editor = null;
    return resumeAnalysis ? renderThenAnalyze() : render();
  }
  if (action === "toggle-menu") {
    state.menuOpen = !state.menuOpen;
    return render();
  }
  if (action === "flip") {
    state.flipped = !state.flipped;
    return render();
  }
  if (action === "open-settings") {
    state.menuOpen = false;
    state.modal = "settings";
    return render();
  }
  if (action === "apply-settings") {
    const previousConfig = JSON.stringify(currentAnalysisConfig());
    state.maxLoss = Number(document.querySelector("#loss-control")?.value || state.maxLoss);
    state.modal = null;
    const configurationChanged = previousConfig !== JSON.stringify(currentAnalysisConfig());
    if (configurationChanged) return renderThenAnalyze();
    render();
    return;
  }
  if (action === "retry-cloud-eval") {
    if (!state.cloudEvalEnabled) return;
    try {
      const fen = validatePositionFen(currentFen()).fen();
      requestCloudPreview(fen, canonicalPositionId(fen), { retry: true });
    } catch { /* Current position is invalid; local analysis handles the validation message. */ }
    return;
  }
  if (action === "editor-flip") {
    state.flipped = !state.flipped;
    return render();
  }
  if (action === "editor-undo" || action === "editor-redo") {
    if (restoreEditorHistory(state.editor, action === "editor-undo" ? "undo" : "redo")) {
      render();
    }
    return;
  }
  if (action === "editor-clear") {
    rememberEditorChange(state.editor);
    state.editor.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    state.editor.rights = { K: false, Q: false, k: false, q: false };
    state.editor.ep = "";
    state.editor.halfmove = 0;
    state.editor.fullmove = 1;
    state.editor.source = null;
    state.editor.error = "";
    const result = render();
    return result;
  }
  if (action === "editor-reset") {
    rememberEditorChange(state.editor);
    state.editor.board = cloneBoard(new Chess(START_FEN).board());
    state.editor.turn = "w";
    state.editor.rights = { K: true, Q: true, k: true, q: true };
    state.editor.ep = "";
    state.editor.halfmove = 0;
    state.editor.fullmove = 1;
    state.editor.source = null;
    state.editor.error = "";
    const result = render();
    return result;
  }
  if (action === "analyze-position") return applyEditorPosition();
  if (action === "reset-board") {
    state.menuOpen = false;
    state.root = createNode(START_FEN);
    state.current = state.root;
    state.selectedSquare = null;
    return renderThenAnalyze();
  }
  if (action === "import-fen") {
    state.menuOpen = false;
    state.fenDraft = currentFen();
    state.fenImportError = "";
    state.modal = "fen-import";
    return render();
  }
  if (action === "apply-fen") {
    const text = rootElement.querySelector("#analysis-fen-input")?.value ?? state.fenDraft;
    state.fenDraft = text;
    try {
      const imported = validatePositionFen(text);
      state.root = createNode(imported.fen());
      state.current = state.root;
      state.selectedSquare = null;
      state.pendingPromotion = null;
      state.modal = null;
      state.fenImportError = "";
      renderThenAnalyze({ force: true });
    } catch (error) {
      state.fenImportError = error.message || "Некорректная запись FEN.";
      render();
    }
    return;
  }
  if (action === "first") return navigateTo(state.root);
  if (action === "back") return navigateTo(state.current.parent || state.current);
  if (action === "forward") return navigateTo(state.current.children[0] || state.current);
  if (action === "last") return navigateTo(moveToEnd(state.current));
  if (action === "install-app") {
    deferredInstallPrompt?.prompt();
    deferredInstallPrompt = null;
    return render();
  }
  if (action === "check-app-update") {
    state.menuOpen = false;
    render();
    void checkForAppUpdate({ automatic: false });
    return;
  }
  if (action === "download-app-update") {
    const url = state.updateDownloadUrl;
    if (url && /^https:\/\/github\.com\/repsaaa\/repsachess-tal-style\/releases\/download\/v\d+\.\d+\.\d+\/repsachess-android\.apk$/.test(url)) {
      window.location.assign(url);
    }
    return;
  }
  if (action === "apply-pwa-update") {
    const registration = serviceWorkerRegistration;
    reloadAfterServiceWorkerUpdate = true;
    if (!activatePwaUpdate(registration)) {
      reloadAfterServiceWorkerUpdate = false;
      state.updateStatus = "unavailable";
      state.updateMessage = "Обновление браузера пока не готово. Проверьте ещё раз через минуту.";
      render();
      return;
    }
    state.updateStatus = "applying";
    render();
    return;
  }
}

function attachHandlers() {
  rootElement.querySelectorAll("[data-action]").forEach((button) => {
    if (boundActions.has(button)) return;
    boundActions.add(button);
    button.addEventListener("click", () => handleAction(button.dataset.action, button.dataset.candidate));
  });

  rootElement.querySelectorAll(".square").forEach((cell) => {
    if (boundSquares.has(cell)) return;
    boundSquares.add(cell);
    cell.addEventListener("click", () => {
      if (state.suppressNextClick) {
        state.suppressNextClick = false;
        return;
      }
      if (state.modal === "editor") handleEditorSquare(cell.dataset.square);
      else handleNormalSquare(cell.dataset.square);
    });
    cell.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !cell.querySelector(".piece") || !event.target.closest(".piece")) return;
      state.dragSource = cell.dataset.square;
      try { cell.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
    });
    cell.addEventListener("pointerup", (event) => {
      const from = state.dragSource;
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".square");
      state.dragSource = null;
      if (from && target?.dataset.square && from !== target.dataset.square) {
        finishSquareDrag(from, target.dataset.square);
        event.preventDefault();
        flushDeferredRender();
      } else {
        setTimeout(flushDeferredRender, 0);
      }
    });
    cell.addEventListener("pointercancel", () => { state.dragSource = null; flushDeferredRender(); });
    cell.addEventListener("lostpointercapture", () => {
      if (state.dragSource === cell.dataset.square) {
        state.dragSource = null;
        flushDeferredRender();
      }
    });
  });

  rootElement.querySelectorAll("[data-node-ply]").forEach((button) => {
    button.addEventListener("click", () => {
      const targetPly = Number(button.dataset.nodePly);
      const target = currentPath().find((node) => node.ply === targetPly);
      navigateTo(target);
    });
  });

  rootElement.querySelectorAll("[data-branch]").forEach((button) => {
    button.addEventListener("click", () => {
      navigateTo(state.current.children[Number(button.dataset.branch)]);
    });
  });

  rootElement.querySelectorAll("[data-piece]").forEach((button) => {
    button.addEventListener("click", () => {
      const value = button.dataset.piece;
      state.editor.tray = value === "erase"
        ? "erase"
        : value === "move" ? "move" : { color: value[0], type: value[1] };
      state.editor.source = null;
      render();
    });
  });

  rootElement.querySelectorAll("[data-turn]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!setEditorTurn(state.editor, button.dataset.turn)) return;
      state.editor.status = "Очередь хода изменена.";
      render();
    });
  });

  rootElement.querySelectorAll("[data-right]").forEach((input) => {
    input.addEventListener("change", () => {
      rememberEditorChange(state.editor);
      state.editor.rights[input.dataset.right] = input.checked;
      state.editor.status = "Права рокировки изменены.";
    });
  });

  rootElement.querySelectorAll("[data-arrow]").forEach((input) => {
    input.addEventListener("change", () => {
      state.arrowVisibility[input.dataset.arrow] = input.checked;
      renderEngineViews();
    });
  });

  rootElement.querySelectorAll("[data-promotion]").forEach((button) => {
    button.addEventListener("click", () => {
      const move = state.pendingPromotion;
      if (!move) return;
      state.pendingPromotion = null;
      addMove(move.from, move.to, button.dataset.promotion);
    });
  });

  const epInput = rootElement.querySelector("#editor-ep");
  epInput?.addEventListener("focus", () => {
    if (!state.editor.epInputSnapshotTaken) {
      rememberEditorChange(state.editor);
      state.editor.epInputSnapshotTaken = true;
    }
  });
  epInput?.addEventListener("input", () => {
    state.editor.ep = epInput.value.trim();
  });
  epInput?.addEventListener("change", () => { state.editor.epInputSnapshotTaken = false; });
  epInput?.addEventListener("blur", () => { state.editor.epInputSnapshotTaken = false; });
  const loss = rootElement.querySelector("#loss-control");
  loss?.addEventListener("input", () => {
    const formatted = (Math.min(50, Number(loss.value)) / 100).toFixed(2);
    rootElement.querySelector("#loss-value").value = formatted;
    rootElement.querySelector("#loss-value").textContent = formatted;
  });

  rootElement.querySelector(".modal-backdrop[data-dismiss='true']")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) {
      const resumeAnalysis = state.modal === "editor";
      state.modal = null;
      state.editor = null;
      if (resumeAnalysis) renderThenAnalyze();
      else render();
    }
  });
}

function registerPwa() {
  if ("serviceWorker" in navigator) {
    if (import.meta.env.PROD && location.protocol !== "file:") {
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!reloadAfterServiceWorkerUpdate) return;
        reloadAfterServiceWorkerUpdate = false;
        location.reload();
      });
      serviceWorkerRegistrationPromise = navigator.serviceWorker.register(APP_BASE_PATH + "sw.js").then((registration) => {
        serviceWorkerRegistration = registration;
        return registration;
      }).catch(() => {
        state.engineStatus = "Офлайн-кэш недоступен";
        return null;
      });
    } else if (import.meta.env.DEV) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((registration) => registration.unregister());
      });
    }
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (state.menuOpen) render();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    showToast("repsachess установлен.");
  });
}

function updateFailureMessage(reason, android) {
  if (reason === "rate-limited") return "GitHub временно ограничил проверку. Анализ работает; повторите позже или нажмите проверку вручную.";
  if (reason === "timeout") return "Проверка обновлений заняла слишком долго. Анализ работает; можно повторить вручную.";
  if (reason === "no-apk-release") return android
    ? "Подходящий подписанный APK пока не найден. Приложение работает; проверку можно повторить вручную."
    : "Обновление браузера пока не найдено. Приложение продолжает работать.";
  if (reason === "invalid-version") return "Не удалось определить версию Android-приложения. Проверьте обновления вручную.";
  return android
    ? "Не удалось проверить Android-обновление (сеть или GitHub API). Приложение работает; проверьте ещё раз вручную."
    : "Не удалось проверить браузерное обновление. Приложение работает; проверьте ещё раз вручную.";
}

async function checkForAppUpdate({ automatic = false } = {}) {
  if (updateCheckPromise) return updateCheckPromise;
  if (!automatic) {
    state.updateStatus = "checking";
    state.updateMessage = "";
    render();
    showToast("Проверяем доступную версию repsachess…");
  }
  updateCheckPromise = (async () => {
    const android = isAndroidApp();
    if (automatic) state.updateStatus = "checking";
    if (android) {
      const installedVersion = androidVersionFromUserAgent(navigator.userAgent);
      const update = installedVersion
        ? await inspectAndroidApkUpdate(installedVersion)
        : { status: "unavailable", reason: "invalid-version" };
      if (update.status === "update-found") {
        state.updateStatus = "available";
        state.updateVersion = update.version;
        state.updateDownloadUrl = update.downloadUrl;
        state.updateMessage = "";
      } else if (update.status === "up-to-date") {
        state.updateStatus = "current";
        state.updateVersion = update.version;
        state.updateMessage = "";
      } else {
        state.updateStatus = "unavailable";
        state.updateMessage = updateFailureMessage(update.reason, true);
      }
    } else if (!("serviceWorker" in navigator) || location.protocol === "file:") {
      state.updateStatus = "unavailable";
      state.updateMessage = updateFailureMessage("check-failed", false);
    } else {
      const currentRegistration = serviceWorkerRegistration || await serviceWorkerRegistrationPromise;
      const result = await inspectPwaUpdate(navigator.serviceWorker, APP_BASE_PATH, currentRegistration);
      if (result.registration) serviceWorkerRegistration = result.registration;
      if (result.status === "update-found") {
        state.updateStatus = "available";
        state.updateVersion = null;
        state.updateMessage = "";
      } else if (result.status === "up-to-date") {
        state.updateStatus = "current";
        state.updateMessage = "";
      } else {
        state.updateStatus = "unavailable";
        state.updateMessage = result.status === "unregistered"
          ? "PWA ещё устанавливает офлайн-кэш. Проверку можно повторить вручную."
          : "Не удалось проверить Service Worker. Приложение продолжает работать; повторите позже.";
      }
    }
    render();
    if (!automatic && state.updateStatus === "current") showToast("Установлена последняя доступная версия.");
    else if (!automatic && state.updateStatus === "available") showToast("Найдено обновление. Скачивание или перезагрузка начнётся только после нажатия.");
    else if (!automatic && state.updateStatus === "unavailable") showToast(state.updateMessage);
    return state.updateStatus;
  })().catch((error) => {
    state.updateStatus = "unavailable";
    state.updateMessage = updateFailureMessage(error?.name === "AbortError" ? "timeout" : "check-failed", isAndroidApp());
    render();
    if (!automatic) showToast(state.updateMessage);
    return state.updateStatus;
  }).finally(() => { updateCheckPromise = null; });
  return updateCheckPromise;
}

function installKeyboardNavigation() {
  window.addEventListener("keydown", (event) => {
    if (state.modal || event.target instanceof HTMLInputElement) return;
    if (event.key === "ArrowLeft") navigateTo(state.current.parent || state.current);
    if (event.key === "ArrowRight") navigateTo(state.current.children[0] || state.current);
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (!state.finalResult && state.analysisController) {
      engine.stop();
      state.analysisId += 1;
      state.backgroundPaused = true;
      state.engineStatus = state.latestPublishedSnapshot
        ? "Пауза в фоне · сохранены линии " + state.latestPublishedSnapshot.objectiveDepth + " ply"
        : "Пауза в фоне · валидная линия ещё не опубликована";
      renderEngineViews();
    }
    return;
  }
  if (state.modal === "editor") return;
  if (state.analysisPaused) return;
  if (state.backgroundPaused) {
    state.backgroundPaused = false;
    analyzeCurrent();
    return;
  }
  if (state.finalResult?.positionId === (() => { try { return canonicalPositionId(currentFen()); } catch { return null; } })()) {
    renderEngineViews();
    return;
  }
  analyzeCurrent();
});

state.root = createNode(START_FEN);
state.current = state.root;
// Start fetching/compiling Full WASM before drawing the initial board; the
// stockfish worker is single-threaded, so overlap startup work with first paint.
engine.start();
render();
registerPwa();
installKeyboardNavigation();
analyzeCurrent();
requestAnimationFrame(() => {
  if (autoUpdateCheckStarted) return;
  autoUpdateCheckStarted = true;
  void checkForAppUpdate({ automatic: true });
});
