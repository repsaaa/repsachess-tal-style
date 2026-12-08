import { Chess } from "chess.js";
import {
  START_FEN,
  canonicalPositionId,
  evaluationBarFill,
  evaluationBarAnchor,
  formatWhitePerspectiveEvaluation,
  formatSideToMoveEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  isCandidateSafe,
  isCompleteMultiPvSnapshot,
  isOrderedMultiPvPrefix,
  isSecondMoveWithinThreshold,
  isValidMultiPvPrefix,
  positionFromEditor,
  readPrincipalVariation,
  selectStockfishAlternative,
  validatePositionFen
} from "./core.js";
import { UciEngine } from "./uciEngine.js";
import { AnalysisController, retainStrongerSnapshot, resolveSearchTimeoutResult } from "./analysisController.js";
import { cloudResultAsMultiPvSnapshot, LichessCloudEvalClient } from "./lichessCloudEval.js";
import { inspectAndroidApkUpdate, inspectPwaUpdate } from "./pwaUpdates.js";
import { eraseEditorPiece, moveEditorPiece, placeEditorPiece, rememberEditorChange, restoreEditorHistory, setEditorTurn } from "./editor.js";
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
let editorPreviewTimer;
let deferredInstallPrompt = null;
let serviceWorkerRegistration = null;
let reloadAfterServiceWorkerUpdate = false;
const boundSquares = new WeakSet();
let state = {
  root: null,
  current: null,
  flipped: false,
  selectedSquare: null,
  dragSource: null,
  suppressNextClick: false,
  analysisId: 0,
  analysisController: null,
  finalResult: null,
  latestPublishedSnapshot: null,
  displayedDepthFloor: 0,
  objectiveBest: null,
  objectiveSecond: null,
  renderDeferred: false,
  engineStatus: "Загрузка Stockfish",
  maxLoss: 100,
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
  updateVersion: null
};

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
  engine.stop();
  state.analysisController.stopManually();
  publishFinalResult("manual-stop");
  state.engineStatus = "Остановлено";
  renderEngineViews();
}

function engineName() {
  return "Stockfish 19 Full";
}

function createNode(fen, parent = null, move = null) {
  return { fen, parent, move, children: [], ply: parent ? parent.ply + 1 : 0 };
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

function scoreToHeight(candidate) {
  let turn;
  try { turn = new Chess(analysisFen()).turn(); } catch { return 50; }
  return evaluationBarFill(candidate, turn) ?? 50;
}

function evaluationBarHasWdl(candidate, turn) {
  return evaluationBarFill(candidate, turn) !== null;
}

function principalVariationText(candidate, fen = analysisFen()) {
  return candidate?.pv ? readPrincipalVariation(fen, candidate.pv).slice(0, 4).join(" ") : "";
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
  if (state.arrowVisibility.best && best?.uci) {
    add(best, result?.best ? "arrow-best" : "arrow-best arrow-cloud-preview", "arrow-blue");
  }
  if (state.arrowVisibility.second && second?.uci !== best?.uci && second?.uci) {
    add(second, result?.second ? "arrow-second" : "arrow-second arrow-cloud-preview", "arrow-gray");
  }
  if (state.arrowVisibility.creative && creative?.uci) {
    const overlaps = creative.uci === best?.uci || creative.uci === second?.uci;
    add(creative, "arrow-creative" + (overlaps ? " arrow-creative-overlap" : ""), "arrow-violet", overlaps ? 0.18 : 0);
  }
  return '<defs><marker id="arrow-blue" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#4ba5ff"/></marker>' +
    '<marker id="arrow-gray" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#c4cbd0"/></marker>' +
    '<marker id="arrow-violet" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#b487ff"/></marker></defs>' +
    arrows.join("");
}

function visibleSecondCandidate(result = displayResult()) {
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
    cells.join("") + ((!editing || state.editor.preview) ? arrowSvg() : "") + "</div>";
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

function secondRecommendationMarkup() {
  const result = displayResult();
  const second = visibleSecondCandidate(result);
  if (!second?.uci) return "";
  const continuation = principalVariationText(second);
  return '<div class="recommendation-item second-item" data-uci="' + escapeHtml(second.uci) + '"><span class="recommendation-label"><span class="legend-dot gray-dot"></span>Второй ход</span>' +
    '<strong class="recommendation-move">' + escapeHtml(moveSan(analysisFen(), second.uci)) + "</strong>" +
    '<span class="recommendation-eval">' + escapeHtml(formatSideToMoveEvaluation(second)) + ' · сторона хода · ' + evaluationSourceLabel(result) + "</span>" +
    (continuation ? '<span class="recommendation-line" aria-label="Линия второго хода">' + escapeHtml(continuation) + "</span>" : "") + "</div>";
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
    '<span class="recommendation-eval">' + escapeHtml(formatSideToMoveEvaluation(candidate)) +
    ' · сторона хода · ' + evaluationSourceLabel(result) + "</span>" +
    (continuation ? '<span class="recommendation-line" aria-label="Линия творческого хода">' + escapeHtml(continuation) + "</span>" : "") + "</div>";
}

function bestContinuationMarkup(result) {
  const continuation = principalVariationText(result?.best);
  return continuation
    ? '<span class="recommendation-line" id="best-line" aria-label="Линия лучшего хода">' + escapeHtml(continuation) + "</span>"
    : '<span class="recommendation-line" id="best-line"></span>';
}

function editorAnalysisMarkup() {
  const result = displayResult();
  let turn = "w";
  try { turn = new Chess(analysisFen()).turn(); } catch { /* Invalid drafts keep the editor usable. */ }
  return '<section class="editor-analysis-card recommendation-card" aria-label="Рекомендации текущей позиции">' +
    '<div class="panel-heading"><h2>Подсказки позиции</h2><span class="eval-state">' +
    (result ? evaluationBarHasWdl(result.best, turn) ? "Шкала WDL" : "Шкала нейтральная · WDL нет" : "Ожидаем расчёт") + "</span></div>" +
    '<div class="recommendation-item best-item" data-uci="' + escapeHtml(result?.best?.uci || "") + '"><span class="recommendation-label"><span class="legend-dot blue-dot"></span>Лучший ход</span>' +
    '<strong class="recommendation-move" id="editor-best-move">' + escapeHtml(result?.best?.uci ? moveSan(analysisFen(), result.best.uci) : "—") + "</strong>" +
    '<span class="recommendation-eval" id="editor-best-eval">' + escapeHtml(formatSideToMoveEvaluation(result?.best)) + ' · сторона хода · ' + evaluationSourceLabel(result) + "</span>" +
    '<span class="recommendation-line" id="editor-best-line">' + escapeHtml(principalVariationText(result?.best)) + "</span></div>" +
    '<div id="editor-second-slot">' + secondRecommendationMarkup() + "</div>" +
    '<div id="editor-creative-slot">' + creativeRecommendationMarkup() + "</div></section>";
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
  if (result?.partial && result.reason === "incomplete-multipv") return '<div class="engine-waiting partial-result" role="status">Поиск достиг ' +
    ANALYSIS_TARGET_DEPTH + ' ply, но итоговый MultiPV неполон · сохранён последний согласованный результат</div>';
  if (result?.partial) return '<div class="engine-waiting partial-result" role="status">Цель глубины ' +
    ANALYSIS_TARGET_DEPTH + ' ply не достигнута · показан частичный результат</div>';
  if (state.finalResult?.partial && /Целевая глубина не достигнута/.test(state.engineStatus)) {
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
  const evaluation = rootElement.querySelector("#eval-value");
  if (evaluation) evaluation.textContent = result ? formatWhitePerspectiveEvaluation(result.best, game.turn()) : "—";
  const fill = rootElement.querySelector(".eval-white-fill");
  if (fill) {
    fill.style.height = (result ? scoreToHeight(result.best) : 50) + "%";
    fill.classList.toggle("eval-from-top", state.flipped);
    fill.classList.toggle("eval-from-bottom", !state.flipped);
  }
  const evalBar = rootElement.querySelector(".evaluation-bar");
  if (evalBar) {
    evalBar.classList.toggle("eval-pending", !result);
    const hasWdl = Boolean(result && evaluationBarHasWdl(result.best, game.turn()));
    evalBar.classList.toggle("eval-wdl-missing", Boolean(result && !hasWdl));
    const source = result?.source === "lichess-cloud-eval" ? "Lichess Cloud Eval" : "Stockfish";
    const provisionalPrefix = result?.complete === false ? "Предварительно · " : "";
    evalBar.setAttribute("aria-label", !result ? "Ожидаем оценку" : provisionalPrefix + (hasWdl
      ? "шкала ожидаемого результата · WDL " + source
      : "WDL недоступен · шкала нейтральная; числовая оценка " + formatWhitePerspectiveEvaluation(result.best, game.turn())));
    evalBar.title = !result ? "Ожидаем оценку" : hasWdl
      ? "Ожидаемый результат по WDL · " + source
      : "WDL не передан; шкала нейтральная. Числовая оценка остаётся оценкой " + source;
  }
  const evalState = rootElement.querySelector("#eval-state");
  if (evalState) evalState.textContent = result
    ? (result.complete === false ? "Предварительно · " : "") + (evaluationBarHasWdl(result.best, game.turn()) ? "WDL · " + (result.source === "lichess-cloud-eval" ? "Lichess" : "Stockfish") : "WDL нет · шкала нейтральная")
    : "Ожидаем расчёт";

  const board = rootElement.querySelector(".editor-screen .board-grid") || rootElement.querySelector(".board-grid");
  if (board) {
    let overlay = board.querySelector(".arrow-overlay");
    const hasVisibleArrow = result && ((state.arrowVisibility.best && result.best?.uci) ||
      (state.arrowVisibility.second && visibleSecondCandidate(result)?.uci) ||
      (state.arrowVisibility.creative && result.creative?.uci));
    const editing = state.modal === "editor" && state.editor;
    const showArrows = hasVisibleArrow && (!editing || state.editor.preview);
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
  if (bestEval) bestEval.textContent = (result ? formatSideToMoveEvaluation(result.best) : "—") + " · сторона хода · " + evaluationSourceLabel(result);
  const bestLine = rootElement.querySelector("#best-line");
  if (bestLine) bestLine.textContent = principalVariationText(result?.best);
  const editorBestMove = rootElement.querySelector("#editor-best-move");
  if (editorBestMove) editorBestMove.textContent = result?.best?.uci ? moveSan(analysisFen(), result.best.uci) : "—";
  rootElement.querySelector(".editor-analysis-card .best-item")?.setAttribute("data-uci", result?.best?.uci || "");
  const editorBestEval = rootElement.querySelector("#editor-best-eval");
  if (editorBestEval) editorBestEval.textContent = (result ? formatSideToMoveEvaluation(result.best) : "—") + " · сторона хода · " + evaluationSourceLabel(result);
  const editorBestLine = rootElement.querySelector("#editor-best-line");
  if (editorBestLine) editorBestLine.textContent = principalVariationText(result?.best);
  const secondSlot = rootElement.querySelector("#second-slot");
  if (secondSlot) secondSlot.innerHTML = secondRecommendationMarkup();
  const editorSecondSlot = rootElement.querySelector("#editor-second-slot");
  if (editorSecondSlot) editorSecondSlot.innerHTML = secondRecommendationMarkup();
  const engineWaitSlot = rootElement.querySelector("#engine-wait-slot");
  if (engineWaitSlot) engineWaitSlot.innerHTML = engineWaitingMarkup();
  updateCloudEvalSlot();
  const creativeSlot = rootElement.querySelector("#creative-slot");
  if (creativeSlot) creativeSlot.innerHTML = creativeRecommendationMarkup();
  const editorCreativeSlot = rootElement.querySelector("#editor-creative-slot");
  if (editorCreativeSlot) editorCreativeSlot.innerHTML = creativeRecommendationMarkup();
  const analysisButton = rootElement.querySelector("[data-action='toggle-analysis']");
  if (analysisButton) {
    if (state.finalResult && !state.finalResult.partial) analysisButton.remove();
    else analysisButton.textContent = state.analysisPaused ? "Продолжить" : "Остановить анализ";
    analysisButton.setAttribute("aria-pressed", String(state.analysisPaused));
  }
  const editorStatus = rootElement.querySelector("#editor-preview-state");
  if (editorStatus && state.editor) editorStatus.textContent = state.editor.status || state.engineStatus;
  const editorError = rootElement.querySelector("#editor-error");
  if (editorError && state.editor) {
    editorError.textContent = state.editor.error || "";
    editorError.classList.toggle("hidden", !state.editor.error);
  }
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
    '<div class="editor-preview-state" id="editor-preview-state" role="status">' + escapeHtml(editor.status || (editor.preview ? "Предпросмотр анализа включён." : "Предпросмотр анализа выключен.")) + "</div>" +
    editorAnalysisMarkup() + "</section>" +
    '<aside class="editor-tools">' +
    '<div class="tool-section"><h3>Очередь хода</h3><div class="segmented">' +
    '<button data-turn="w" class="' + (editor.turn === "w" ? "active" : "") + '">Ход белых</button>' +
    '<button data-turn="b" class="' + (editor.turn === "b" ? "active" : "") + '">Ход чёрных</button></div>' +
    '<label class="check-option editor-preview-toggle"><input id="editor-preview-toggle" type="checkbox"' + (editor.preview ? " checked" : "") +
    '><span>Предпросмотр анализа</span></label></div>' +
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
    '<input id="loss-control" type="range" min="0" max="100" step="5" value="' + state.maxLoss + '">' +
    '<p class="field-hint">Ходы №2 и творческая альтернатива показываются в пределах 1.00 пешки; проверка WDL также сохраняется.</p>' +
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
  const preview = screen.querySelector("#editor-preview-toggle");
  if (preview) preview.checked = Boolean(editor.preview);
  const status = screen.querySelector("#editor-preview-state");
  if (status) status.textContent = editor.status || state.engineStatus;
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
  const turn = game.turn() === "w" ? "Ход белых" : "Ход чёрных";
  const height = result ? scoreToHeight(result.best) : 50;
  const sideToMove = game.turn();
  const hasWdl = Boolean(result && evaluationBarHasWdl(result.best, sideToMove));
  const evalText = result ? formatWhitePerspectiveEvaluation(result.best, currentGame().turn()) : "—";
  const path = currentPath();
  const branches = state.current.children;
  const updateLabel = state.updateStatus === "checking" ? "Проверяем…" :
    state.updateStatus === "current" ? "Актуально" :
    state.updateStatus === "available" && state.updateVersion ? "Обновить " + state.updateVersion :
      state.updateStatus === "unavailable" ? "Повторить" : "Обновить";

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
    "</div></header>",
    '<section class="page-heading"><div><p class="eyebrow">repsachess · АНАЛИЗ</p><h1>Шахматный анализ</h1></div>',
    '<div class="session-chip"><span class="session-icon">◈</span><span>Позиция этого сеанса</span></div></section>',
    '<section class="workspace"><div class="board-column"><div class="board-toolbar"><div class="turn-indicator"><span class="turn-dot ' + (sideToMove === "w" ? "white-turn" : "black-turn") + '"></span><span>' + turn + '</span></div></div>',
    '<div class="board-and-eval"><div class="board-frame">' + boardMarkup(game) + '</div><div class="evaluation-column' + (state.flipped ? " board-flipped" : "") + '"><span class="eval-value" id="eval-value">' + escapeHtml(evalText) + '</span><span class="eval-state" id="eval-state">' + (result ? hasWdl ? "WDL · " + (result.source === "lichess-cloud-eval" ? "Lichess" : "Stockfish") : "WDL нет · шкала нейтральная" : "Ожидаем оценку") + '</span>',
    '<div class="evaluation-bar' + (result ? hasWdl ? "" : " eval-wdl-missing" : " eval-pending") + '" aria-label="' + (result ? hasWdl ? "Шкала WDL · " + evaluationSourceLabel(result) : "WDL недоступен · шкала нейтральная" : "Идёт анализ Stockfish") + '" title="' + (result ? hasWdl ? "Шкала ожидаемого результата по WDL" : "WDL не передан; числовая оценка не изменена" : "Ожидаем оценку") + '"><div class="eval-white-fill eval-from-' + evaluationBarAnchor(state.flipped) + '" style="height:' + height + '%"></div><div class="eval-center"></div></div>',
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
    '<span class="recommendation-eval" id="best-eval">' + escapeHtml(formatSideToMoveEvaluation(state.best)) + ' · сторона хода · ' + evaluationSourceLabel(result) + "</span>" + bestContinuationMarkup(result) + "</div>",
    '<div id="engine-wait-slot">' + engineWaitingMarkup() + "</div>",
    '<div id="second-slot">' + secondRecommendationMarkup() + "</div>",
    '<div id="creative-slot">' + creativeRecommendationMarkup() + "</div>",
    '<div id="cloud-eval-slot">' + cloudEvalMarkup() + "</div>",
    '<div class="recommendation-footer"><span>Сторона хода</span><strong>' + turn + "</strong></div></section>",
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
    state.engineStatus = "Stockfish выполняет поиск";
    renderEngineViews();
    engine.requestAnalysis({
      fen,
      multipv: expectedPvs,
      depth: ANALYSIS_TARGET_DEPTH,
      onUpdate: (lines) => {
        if (!isCurrentAnalysis() || cloudWon) return;
        const normalized = lines.map((line) => ({ ...line, fen, positionId, analysisId }));
        const snapshot = state.analysisController?.acceptProgressLines(normalized, expectedPvs, analysisId);
        if (!snapshot) return;
        localLinePublished = true;
        const displayed = retainStrongerSnapshot(state.latestPublishedSnapshot, snapshot, state.displayedDepthFloor);
        if (displayed === snapshot) {
          state.latestPublishedSnapshot = snapshot;
          applyDisplayedSnapshot(snapshot);
        }
        renderEngineViews();
        if (snapshot.best) markStartupOnce("first-valid-line");
        if (snapshot.second) markStartupOnce("first-valid-pv-1-to-2");
        if (snapshot.creative) markStartupOnce("first-valid-pv-1-to-3");
        if (snapshot.creative && snapshot.best && snapshot.second) markStartupOnce("first-safe-three-recommendations");
      },
      onComplete: (lines, completion = {}) => {
        if (!isCurrentAnalysis() || cloudWon) return;
        if (completion.partial) {
          const partial = publishFinalResult("incomplete-multipv");
          state.engineStatus = partial
            ? "Поиск завершён · итоговый MultiPV неполон · сохранён последний согласованный результат"
            : "Поиск достиг цели, но согласованный MultiPV не получен";
          renderEngineViews();
          if (partial) markStartupOnce("analysis-complete");
          return;
        }
        localLinePublished = true;
        if (!acceptCandidateSnapshot(lines, fen, expectedPvs, analysisId) || !publishFinalResult()) {
          state.analysisController?.fail("Stockfish не вернул валидный префикс линий на целевой глубине " + ANALYSIS_TARGET_DEPTH + " ply.");
          state.engineStatus = "Ошибка Stockfish";
          renderEngineViews();
          showToast("Stockfish не подтвердил валидные линии на целевой глубине " + ANALYSIS_TARGET_DEPTH + " ply.");
          return;
        }
        state.engineStatus = "Анализ завершён · Stockfish";
        renderEngineViews();
        markStartupOnce("analysis-complete");
        if (state.finalResult?.creative) {
          markStartupOnce("first-safe-three-recommendations");
          markStartupOnce("first-visible-safe-three-arrows");
        }
      },
      onError: fail,
      onTimeout: (message) => {
        if (!isCurrentAnalysis()) return;
        const partial = state.analysisController?.publishFinal({ reason: "hard-timeout" });
        const timeoutResult = resolveSearchTimeoutResult(partial, state.latestPublishedSnapshot, positionId, configKey);
        if (!timeoutResult) {
          fail(message);
          return;
        }
        if (timeoutResult.retained) {
          state.finalResult = timeoutResult.result;
          state.engineStatus = "Целевая глубина не достигнута · сохранён предыдущий результат " + timeoutResult.result.objectiveDepth + " ply";
          renderEngineViews();
          return;
        }
        const displayed = retainStrongerSnapshot(state.latestPublishedSnapshot, timeoutResult.result, state.displayedDepthFloor);
        state.finalResult = displayed;
        if (displayed === partial) {
          state.latestPublishedSnapshot = partial;
          applyDisplayedSnapshot(partial);
          state.engineStatus = "Целевая глубина не достигнута";
        } else {
          state.engineStatus = "Целевая глубина не достигнута · сохранён предыдущий результат " + displayed.objectiveDepth + " ply";
        }
        renderEngineViews();
      }
    });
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
    preview: true,
    previewId: 0,
    status: "Предпросмотр анализа включён."
  };
  state.modal = "editor";
  state.menuOpen = false;
  render();
  scheduleEditorPreview();
}

function editorFen() {
  const ep = state.editor.ep?.trim() || "-";
  return positionFromEditor(state.editor.board, state.editor.turn, state.editor.rights, ep, state.editor.halfmove, state.editor.fullmove);
}

function scheduleEditorPreview(delay = 280) {
  const editor = state.editor;
  if (!editor || state.modal !== "editor") return;
  clearTimeout(editorPreviewTimer);
  const previewId = ++editor.previewId;
  engine.stop();
  if (!editor.preview) {
    editor.status = "Предпросмотр анализа выключен.";
    renderEngineViews();
    return;
  }

  let fen;
  let positionId;
  try {
    fen = validatePositionFen(editorFen()).fen();
    validateCastling(fen);
    positionId = prepareResultPosition(fen);
  } catch (error) {
    state.resultPositionId = null;
    state.analysisController = null;
    state.finalResult = null;
    state.candidates = [];
    state.best = null;
    state.second = null;
    state.creative = null;
    state.objectiveBest = null;
    state.objectiveSecond = null;
    editor.error = error.message || "Сначала исправьте позицию.";
    editor.status = "Анализ приостановлен: позиция некорректна.";
    renderEngineViews();
    return;
  }
  const config = { profile: "progressive", depth: ANALYSIS_TARGET_DEPTH, maxLoss: state.maxLoss, engine: engine.profile };
  const configKey = JSON.stringify(config);
  if (state.finalResult?.source === "stockfish" && state.finalResult.positionId === positionId && state.finalResult.configKey === configKey) {
    editor.error = "";
    editor.status = "Предпросмотр · используется завершённый анализ этой позиции.";
    renderEngineViews();
    return;
  }
  if (state.finalResult?.source === "lichess-cloud-eval") state.finalResult = null;
  if (state.latestPublishedSnapshot?.source === "lichess-cloud-eval") {
    state.latestPublishedSnapshot = null;
    applyDisplayedSnapshot(null);
  }
  const analysisId = ++state.analysisId;
  if (state.latestPublishedSnapshot && state.latestPublishedSnapshot.configKey !== configKey) {
    state.latestPublishedSnapshot = null;
    applyDisplayedSnapshot(null);
  }
  const retainedSnapshot = state.latestPublishedSnapshot?.source === "stockfish" &&
    state.latestPublishedSnapshot.positionId === positionId && state.latestPublishedSnapshot.configKey === configKey
    ? state.latestPublishedSnapshot : null;
  state.displayedDepthFloor = retainedSnapshot?.objectiveDepth || 0;
  state.analysisController = new AnalysisController({
    analysisId,
    fen,
    config,
    targetDepth: ANALYSIS_TARGET_DEPTH
  });
  state.analysisController.setStatus("loading");
  state.finalResult = null;
  applyDisplayedSnapshot(retainedSnapshot);
  const outcome = getPositionOutcome(new Chess(fen));
  if (outcome && outcome.type !== "claimable-draw") {
    state.latestPublishedSnapshot = null;
    state.finalResult = null;
    state.candidates = [];
    state.best = null;
    state.second = null;
    state.creative = null;
    editor.error = "";
    editor.status = outcomeStatus(outcome) + " · анализ не требуется.";
    renderEngineViews();
    return;
  }
  editor.error = "";
  editor.status = "Ожидаем стабильную позицию…";
  renderEngineViews();
  editorPreviewTimer = setTimeout(() => {
    const activeEditor = state.editor;
    const isCurrent = () => state.analysisId === analysisId && state.modal === "editor" && state.editor === activeEditor &&
      activeEditor?.previewId === previewId && activeEditor.preview &&
      (() => { try { return canonicalPositionId(editorFen()) === positionId; } catch { return false; } })();
    if (!isCurrent()) return;
    const onError = (message) => {
      if (!isCurrent()) return;
      state.analysisController?.fail(message || "Stockfish не смог проанализировать позицию.");
      activeEditor.status = "Ошибка Stockfish";
      state.engineStatus = "Ошибка движка";
      renderEngineViews();
      showToast(message || "Stockfish не смог проанализировать позицию.");
    };
    activeEditor.status = "Считаем Stockfish…";
    const candidatePvs = Math.min(10, legalMoveCount(fen) || 1);
    engine.requestAnalysis({
      fen,
      multipv: candidatePvs,
      depth: ANALYSIS_TARGET_DEPTH,
      onUpdate: (lines) => {
        if (!isCurrent()) return;
        const normalized = lines.map((line) => ({ ...line, fen, positionId, analysisId }));
        const snapshot = state.analysisController?.acceptProgressLines(normalized, candidatePvs, analysisId);
        if (!snapshot) return;
        const displayed = retainStrongerSnapshot(state.latestPublishedSnapshot, snapshot, state.displayedDepthFloor);
        if (displayed === snapshot) {
          state.latestPublishedSnapshot = snapshot;
          applyDisplayedSnapshot(snapshot);
        }
        activeEditor.status = "Предварительные линии Stockfish";
        renderEngineViews();
      },
      onComplete: (lines, completion = {}) => {
        if (!isCurrent()) return;
        if (completion.partial) {
          const partial = publishFinalResult("incomplete-multipv");
          activeEditor.status = partial
            ? "Поиск достиг 10 ply, MultiPV неполон · сохранены согласованные линии"
            : "Поиск завершён · согласованный MultiPV не получен";
          renderEngineViews();
          return;
        }
        if (!acceptCandidateSnapshot(lines, fen, candidatePvs, analysisId) || !publishFinalResult()) {
          state.analysisController?.fail("Stockfish не вернул валидный префикс линий на целевой глубине " + ANALYSIS_TARGET_DEPTH + " ply.");
          activeEditor.status = "Ошибка расчёта Stockfish";
          renderEngineViews();
          return;
        }
        activeEditor.status = "Готово · Stockfish";
        renderEngineViews();
      },
      onError,
      onTimeout: (message) => {
        if (!isCurrent()) return;
        const partial = state.analysisController?.publishFinal({ reason: "hard-timeout" });
        const timeoutResult = resolveSearchTimeoutResult(partial, state.latestPublishedSnapshot, positionId, configKey);
        if (!timeoutResult) {
          onError(message);
          return;
        }
        if (timeoutResult.retained) {
          state.finalResult = timeoutResult.result;
          activeEditor.status = "Цель глубины не достигнута · сохранён предыдущий результат " + timeoutResult.result.objectiveDepth + " ply";
          renderEngineViews();
          return;
        }
        const displayed = retainStrongerSnapshot(state.latestPublishedSnapshot, timeoutResult.result, state.displayedDepthFloor);
        state.finalResult = displayed;
        if (displayed === partial) {
          state.latestPublishedSnapshot = partial;
          applyDisplayedSnapshot(partial);
          activeEditor.status = "Цель глубины не достигнута · частичный результат";
        } else {
          activeEditor.status = "Цель глубины не достигнута · сохранён предыдущий результат " + displayed.objectiveDepth + " ply";
        }
        renderEngineViews();
      }
    });
  }, delay);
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
    clearTimeout(editorPreviewTimer);
    editorPreviewTimer = null;
    state.editor = null;
    state.selectedSquare = null;
    renderThenAnalyze({ force: true });
  } catch (error) {
    state.editor.error = error.message || "Не удалось проверить эту позицию.";
    render();
  }
}

function addMove(from, to, promotion = "q") {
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

  let child = state.current.children.find((node) => node.move?.san === move.san);
  if (!child) {
    child = createNode(game.fen(), state.current, move);
    state.current.children.push(child);
  }
  state.current = child;
  state.selectedSquare = null;
  state.pendingPromotion = null;
  renderThenAnalyze();
}

function handleNormalSquare(square) {
  const game = currentGame();
  if (!state.selectedSquare) {
    const piece = game.get(square);
    if (!piece || piece.color !== game.turn()) return;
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
      scheduleEditorPreview();
    }
    return;
  }

  if (editor.tray && editor.tray !== "move") {
    if (placeEditorPiece(editor, square, editor.tray)) {
      editor.status = "Позиция изменена.";
      render();
      scheduleEditorPreview();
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
        scheduleEditorPreview();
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

function handleAction(action) {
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
      scheduleEditorPreview();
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
    scheduleEditorPreview();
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
    scheduleEditorPreview();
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
    void checkForAppUpdate();
    return;
  }
}

function attachHandlers() {
  rootElement.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => handleAction(button.dataset.action));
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
      scheduleEditorPreview();
    });
  });

  rootElement.querySelectorAll("[data-right]").forEach((input) => {
    input.addEventListener("change", () => {
      rememberEditorChange(state.editor);
      state.editor.rights[input.dataset.right] = input.checked;
      state.editor.status = "Права рокировки изменены.";
      scheduleEditorPreview();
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
    scheduleEditorPreview();
  });
  epInput?.addEventListener("change", () => { state.editor.epInputSnapshotTaken = false; });
  epInput?.addEventListener("blur", () => { state.editor.epInputSnapshotTaken = false; });
  const previewInput = rootElement.querySelector("#editor-preview-toggle");
  previewInput?.addEventListener("change", () => {
    state.editor.preview = previewInput.checked;
    state.editor.status = previewInput.checked ? "Предпросмотр анализа включён." : "Предпросмотр анализа выключен.";
    scheduleEditorPreview(0);
  });

  const loss = rootElement.querySelector("#loss-control");
  loss?.addEventListener("input", () => {
    const formatted = (Number(loss.value) / 100).toFixed(2);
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
      reloadAfterServiceWorkerUpdate = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!reloadAfterServiceWorkerUpdate) return;
        reloadAfterServiceWorkerUpdate = false;
        location.reload();
      });
      navigator.serviceWorker.register(APP_BASE_PATH + "sw.js").then((registration) => {
        serviceWorkerRegistration = registration;
      }).catch(() => {
        state.engineStatus = "Офлайн-кэш недоступен";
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

async function checkForAppUpdate() {
  state.updateStatus = "checking";
  render();
  showToast("Проверяем доступную версию repsachess…");
  if (/repsachess\/\d/.test(navigator.userAgent)) {
    const update = await inspectAndroidApkUpdate(APP_VERSION);
    if (update.status === "up-to-date") {
      state.updateStatus = "current";
      state.updateVersion = update.version;
      render();
      showToast("Установлена последняя версия repsachess " + update.version + ".");
      return;
    }
    if (update.status === "update-found") {
      state.updateStatus = "available";
      state.updateVersion = update.version;
      render();
      const accepted = window.confirm("Доступна repsachess " + update.version + ". Скачать подписанный APK? После загрузки Android откроет системное подтверждение установки.");
      if (accepted) window.location.assign(update.downloadUrl);
      return;
    }
    state.updateStatus = "unavailable";
    render();
    showToast("Не удалось проверить APK. Установленная версия продолжает работать; проверьте подключение и повторите.");
    return;
  }
  if (!("serviceWorker" in navigator) || location.protocol === "file:") {
    state.updateStatus = "unavailable";
    render();
    showToast("Автопроверка доступна для браузерной PWA.");
    return;
  }
  const result = await inspectPwaUpdate(navigator.serviceWorker, APP_BASE_PATH, serviceWorkerRegistration);
  if (result.registration) serviceWorkerRegistration = result.registration;
  if (result.status === "unregistered") {
    state.updateStatus = "unavailable";
    render();
    showToast("PWA ещё не установила офлайн-кэш. Перезагрузите страницу и повторите проверку.");
  } else if (result.status === "update-found") {
    state.updateStatus = "available";
    render();
    reloadAfterServiceWorkerUpdate = Boolean(navigator.serviceWorker.controller);
    showToast("Обновление найдено. После загрузки файлов версия откроется автоматически.");
  } else if (result.status === "up-to-date") {
    state.updateStatus = "current";
    render();
    showToast("Установлена последняя браузерная версия.");
  } else {
    state.updateStatus = "unavailable";
    render();
    showToast("Не удалось проверить обновление. Проверьте подключение и повторите попытку.");
  }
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
    clearTimeout(editorPreviewTimer);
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
  if (state.analysisPaused) return;
  if (state.backgroundPaused) {
    state.backgroundPaused = false;
    if (state.modal === "editor") scheduleEditorPreview(0);
    else analyzeCurrent();
    return;
  }
  if (state.finalResult?.positionId === (() => { try { return canonicalPositionId(currentFen()); } catch { return null; } })()) {
    renderEngineViews();
    return;
  }
  if (state.modal === "editor") scheduleEditorPreview(0);
  else analyzeCurrent();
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
