import { Chess } from "chess.js";
import {
  START_FEN,
  canonicalPositionId,
  evaluationBarAnchor,
  formatEvaluationDelta,
  formatEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  selectStockfishAlternative,
  positionFromEditor,
  readPrincipalVariation,
  validatePositionFen
} from "./core.js";
import { UciEngine } from "./uciEngine.js";
import { AnalysisController } from "./analysisController.js";
import { eraseEditorPiece, moveEditorPiece, placeEditorPiece, rememberEditorChange, restoreEditorHistory, setEditorTurn } from "./editor.js";
import "./style.css";

const PIECES = {
  wk: "wk", wq: "wq", wr: "wr", wb: "wb", wn: "wn", wp: "wp",
  bk: "bk", bq: "bq", br: "br", bb: "bb", bn: "bn", bp: "bp"
};
const PIECE_SPRITE = import.meta.env.BASE_URL + "pieces/pieces.svg";
const rootElement = document.querySelector("#app");
const APP_BASE_PATH = import.meta.env.BASE_URL;
if (window.top !== window.self) {
  document.body.textContent = "repsachess не открывается внутри другого сайта.";
  throw new Error("repsachess embedding is blocked.");
}
const fullEngineUrl = APP_BASE_PATH + "engine/full/stockfish-19-single.js";
const engine = new UciEngine(fullEngineUrl);
engine.onProgress = (progress) => {
  if (!progress || state.finalResult) return;
  const percent = Math.max(0, Math.min(100, Math.round(Number(progress.percent) * 100)));
  state.engineStatus = "Загрузка Stockfish 19 Full · " + percent + "%";
  renderEngineViews();
};
let toastTimer;
let progressTimer;
let editorPreviewTimer;
let deferredInstallPrompt = null;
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
  latestCompleteSnapshot: null,
  currentSearchDepth: 0,
  objectiveBest: null,
  objectiveSecond: null,
  liveObjectiveDepth: 0,
  renderDeferred: false,
  engineStatus: "Загрузка Stockfish",
  engineDepth: 40,
  engineProfile: "maximum",
  maxLoss: 50,
  candidates: [],
  resultPositionId: null,
  analysisProgressDepth: 0,
  best: null,
  second: null,
  creative: null,
  analysisPaused: false,
  backgroundPaused: false,
  arrowVisibility: { best: true, second: true, creative: true },
  modal: null,
  editor: null,
  pendingPromotion: null,
  menuOpen: false
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[char]);
}

function pieceAt(piece) {
  if (!piece) return "";
  const symbol = PIECES[piece.color + piece.type];
  return '<svg class="piece-svg" viewBox="0 0 45 45" aria-hidden="true"><use href="' + PIECE_SPRITE + "#" + symbol + '"></use></svg>';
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
    state.latestCompleteSnapshot = null;
    state.candidates = [];
    state.analysisProgressDepth = 0;
    state.currentSearchDepth = 0;
    state.liveObjectiveDepth = 0;
    state.objectiveBest = null;
    state.objectiveSecond = null;
    state.best = null;
    state.second = null;
    state.creative = null;
  }
  return positionId;
}

function hasCompleteMultiPvSnapshot(lines, expectedPvs) {
  return lines.length === expectedPvs && lines.every((line, index) =>
    line.multipv === index + 1 && line.depth === lines[0]?.depth && line.bound == null);
}

function displayResult() {
  let positionId;
  try { positionId = canonicalPositionId(analysisFen()); } catch { return null; }
  if (state.finalResult?.positionId === positionId) return state.finalResult;
  if (state.latestCompleteSnapshot?.positionId === positionId) return state.latestCompleteSnapshot;
  return null;
}

function applyDisplayedSnapshot(snapshot) {
  state.best = snapshot?.best || null;
  state.second = snapshot?.second || null;
  state.creative = snapshot?.creative || null;
  state.candidates = snapshot ? [...snapshot.candidates] : [];
}

function acceptCandidateSnapshot(lines, fen, expectedPvs) {
  const positionId = prepareResultPosition(fen);
  const normalized = lines.map((line) => ({ ...line, fen, positionId }));
  const isComplete = hasCompleteMultiPvSnapshot(lines, expectedPvs);
  if (!isComplete) return false;
  const controller = state.analysisController;
  if (!controller || controller.positionId !== positionId) return false;
  if (!controller.acceptObjectiveSnapshot(normalized, expectedPvs)) return false;
  const candidates = controller.objectiveSnapshot;
  const best = candidates[0] || null;
  const second = candidates[1] || null;
  const creative = selectStockfishAlternative(candidates, {
    expectedPvs,
    positionId,
    fen,
    maxLoss: Number.isFinite(Number(controller.config.maxLoss)) ? Number(controller.config.maxLoss) : 50
  });
  state.latestCompleteSnapshot = Object.freeze({
    analysisId: controller.analysisId,
    positionId,
    configKey: controller.configKey,
    expectedPvs,
    objectiveDepth: controller.objectiveDepth,
    best,
    second,
    creative,
    candidates
  });
  applyDisplayedSnapshot(state.latestCompleteSnapshot);
  state.objectiveBest = best;
  state.objectiveSecond = second;
  state.analysisProgressDepth = controller.objectiveDepth;
  state.liveObjectiveDepth = Math.max(state.liveObjectiveDepth, controller.objectiveDepth);
  state.currentSearchDepth = Math.max(state.currentSearchDepth, controller.objectiveDepth);
  return true;
}

function legalMoveCount(fen) {
  try { return new Chess(fen).moves().length; } catch { return 0; }
}

function publishFinalResult(reason = "target-reached") {
  const controller = state.analysisController;
  if (!controller?.objectiveSnapshot?.length) return false;
  const result = controller.publishFinal({ reason });
  if (!result) return false;
  state.finalResult = result;
  state.latestCompleteSnapshot = result;
  applyDisplayedSnapshot(result);
  state.analysisProgressDepth = result.objectiveDepth;
  return true;
}

function currentAnalysisConfig() {
  return { profile: state.engineProfile, depth: state.engineDepth, maxLoss: state.maxLoss, engine: engine.profile };
}

function resumeSnapshotIntoController(controller, positionId) {
  const snapshot = state.latestCompleteSnapshot;
  if (!snapshot || snapshot.positionId !== positionId || snapshot.configKey !== controller.configKey) return false;
  const expectedPvs = snapshot.expectedPvs || snapshot.candidates.length;
  if (controller.acceptObjectiveSnapshot(snapshot.candidates, expectedPvs)) {
    state.analysisProgressDepth = controller.objectiveDepth;
    return true;
  }
  return false;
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
  state.engineStatus = state.finalResult
    ? (state.finalResult.partial ? "Частичный результат · остановлено на глубине " : "Готово · достигнута целевая глубина ") +
      state.finalResult.objectiveDepth + "/" + state.engineDepth + " ply · " + engineName()
    : "Остановлено · нет полного MultiPV-снимка для показа · " + engineName();
  renderEngineViews();
}

function engineName() {
  return "Stockfish 19 Full";
}

function candidateCountForProfile() {
  return 10;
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

function scoreForWhite(candidate, sideToMove) {
  if (!candidate) return 0;
  if (candidate.mate !== undefined && candidate.mate !== null) {
    const value = candidate.mate > 0 ? 1200 : -1200;
    return sideToMove === "w" ? value : -value;
  }
  return sideToMove === "w" ? Number(candidate.cp || 0) : -Number(candidate.cp || 0);
}

function scoreToHeight(candidate) {
  if (!candidate) return 50;
  let turn;
  try { turn = new Chess(analysisFen()).turn(); } catch { return 50; }
  if (Array.isArray(candidate?.wdl) && candidate.wdl.length === 3) {
    const [wins, draws, losses] = candidate.wdl.map(Number);
    const total = wins + draws + losses;
    if (Number.isFinite(total) && total > 0) {
      const expectedForSideToMove = (wins + draws / 2) / total;
      const expectedForWhite = turn === "w" ? expectedForSideToMove : 1 - expectedForSideToMove;
      return Math.max(4, Math.min(96, 4 + expectedForWhite * 92));
    }
  }
  const cp = scoreForWhite(candidate, turn);
  return Math.max(4, Math.min(96, 50 + cp / 18));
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
  if (!result) return '<defs></defs>';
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
      '" y2="' + (point.y2 - dy / length * trimEnd + oy) + '" marker-end="url(#' + marker + ')" />'
    );
  };
  const best = result.best;
  const second = result.second;
  const creative = result.creative;
  if (state.arrowVisibility.best) add(best, "arrow-best", "arrow-blue");
  if (state.arrowVisibility.second && second?.uci !== best?.uci) add(second, "arrow-second", "arrow-gray");
  if (state.arrowVisibility.creative && creative?.uci) {
    const overlaps = creative.uci === best?.uci || creative.uci === second?.uci;
    add(creative, "arrow-creative" + (overlaps ? " arrow-creative-overlap" : ""), "arrow-violet", overlaps ? 0.18 : 0);
  }
  return '<defs><marker id="arrow-blue" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#4ba5ff"/></marker>' +
    '<marker id="arrow-gray" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#c4cbd0"/></marker>' +
    '<marker id="arrow-violet" markerWidth="0.16" markerHeight="0.16" refX="0.12" refY="0.08" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L0.16,0.08 L0,0.16 z" fill="#b487ff"/></marker></defs>' +
    arrows.join("");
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

function renderCandidates() {
  if (!state.candidates.length) {
    return '<div class="empty-analysis"><span class="pulse-dot"></span><span>' +
      (state.analysisPaused
        ? "Анализ приостановлен. Полного набора рекомендаций пока нет."
        : "Идёт анализ · текущая глубина " + state.currentSearchDepth + "/" + state.engineDepth +
          ". Полного набора рекомендаций пока нет.") + "</span></div>";
  }
  const fen = analysisFen();
  const result = displayResult();
  return (!state.finalResult ? '<p class="candidate-note">' +
      (state.analysisPaused && result?.partial
        ? "Частичный результат · снимок глубины " + result.objectiveDepth + "/" + state.engineDepth
        : "Предварительно · последний полный снимок " + result?.objectiveDepth + "/" + state.engineDepth +
          " · поиск " + state.currentSearchDepth + "/" + state.engineDepth) + "</p>" : "") +
    '<div class="candidate-list">' + state.candidates.slice(0, 10).map((candidate, index) => {
    const san = moveSan(fen, candidate.uci);
    const selected = result?.creative?.uci === candidate.uci ? " candidate-creative" :
      result?.best?.uci === candidate.uci ? " candidate-best" : "";
    return '<div class="candidate-row' + selected + '">' +
      '<span class="candidate-number">' + String(index + 1).padStart(2, "0") + "</span>" +
      '<span class="candidate-san">' + escapeHtml(san) + "</span>" +
      '<span class="candidate-line">' + escapeHtml(readPrincipalVariation(fen, candidate.pv).slice(1, 5).join(" ")) + "</span>" +
      '<span class="candidate-eval">' + escapeHtml(formatEvaluation(candidate, new Chess(fen).turn())) + "</span>" +
      "</div>";
  }).join("") + "</div>";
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
  if (!result?.second?.uci) return "";
  return '<div class="recommendation-item second-item"><span class="recommendation-label"><span class="legend-dot gray-dot"></span>Второй ход · Stockfish №2</span>' +
    '<strong class="recommendation-move">' + escapeHtml(moveSan(analysisFen(), result.second.uci)) + "</strong>" +
    '<span class="recommendation-eval">' + escapeHtml(formatEvaluation(result.second, new Chess(analysisFen()).turn())) + " · Stockfish</span></div>";
}

function creativeRecommendationMarkup() {
  const result = displayResult();
  const candidate = result?.creative;
  if (!candidate?.uci) {
    const message = state.finalResult
      ? "Безопасный вариант Stockfish после №2 не найден."
      : result
        ? "В этом полном снимке безопасный вариант после №2 не найден."
        : "Идёт анализ. Без полного снимка безопасный вариант не показывается.";
    return '<div class="creative-empty"><span class="legend-dot violet-dot"></span><span>' + message + "</span></div>";
  }
  const move = moveSan(analysisFen(), candidate.uci);
  const sideToMove = new Chess(analysisFen()).turn();
  const lossDisplay = formatEvaluationDelta(result.best, candidate, sideToMove);
  return '<div class="recommendation-item creative-item"><span class="recommendation-label"><span class="legend-dot violet-dot"></span>' +
    "Безопасный ход · Stockfish №" + candidate.multipv + "</span>" +
    '<strong class="recommendation-move">' + escapeHtml(move) + "</strong>" +
    '<span class="recommendation-eval">' + escapeHtml(formatEvaluation(candidate, sideToMove)) +
    " · Stockfish №" + candidate.multipv + " · " + escapeHtml(lossDisplay) +
    " · глубина " + candidate.depth + "</span></div>";
}

function renderEngineViews() {
  const result = displayResult();
  applyDisplayedSnapshot(result);
  const engineText = rootElement.querySelector(".engine-state-text");
  if (engineText) engineText.textContent = state.engineStatus;
  rootElement.querySelector(".engine-state")?.classList.toggle("error-state", /ошиб|недост/i.test(state.engineStatus));

  let game;
  try { game = new Chess(analysisFen()); } catch { game = currentGame(); }
  const evaluation = rootElement.querySelector("#eval-value");
  if (evaluation) evaluation.textContent = result ? formatEvaluation(result.best, game.turn()) : "—";
  const fill = rootElement.querySelector(".eval-white-fill");
  if (fill) {
    fill.style.height = (result ? scoreToHeight(result.best) : 50) + "%";
    fill.classList.toggle("eval-from-top", state.flipped);
    fill.classList.toggle("eval-from-bottom", !state.flipped);
  }
  const evalBar = rootElement.querySelector(".evaluation-bar");
  if (evalBar) {
    evalBar.classList.toggle("eval-pending", !result);
    evalBar.setAttribute("aria-label", result ? "Оценка Stockfish" : "Идёт анализ Stockfish");
  }
  const evalState = rootElement.querySelector("#eval-state");
  if (evalState) evalState.textContent = result ? (state.finalResult ? "Итоговая оценка" : "Предварительно") : "Идёт анализ";

  const board = rootElement.querySelector(".editor-screen .board-grid") || rootElement.querySelector(".board-grid");
  if (board) {
    let overlay = board.querySelector(".arrow-overlay");
    const hasVisibleArrow = result && ((state.arrowVisibility.best && result.best?.uci) ||
      (state.arrowVisibility.second && result.second?.uci) ||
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
  const bestEval = rootElement.querySelector("#best-eval");
  if (bestEval) bestEval.textContent = (result ? formatEvaluation(result.best, game.turn()) : "—") + " · Stockfish";
  const secondSlot = rootElement.querySelector("#second-slot");
  if (secondSlot) secondSlot.innerHTML = secondRecommendationMarkup();
  const creativeSlot = rootElement.querySelector("#creative-slot");
  if (creativeSlot) creativeSlot.innerHTML = creativeRecommendationMarkup();
  const depth = rootElement.querySelector("#analysis-depth");
  if (depth) depth.textContent = result
    ? "Снимок " + result.objectiveDepth + "/" + state.engineDepth
    : "Поиск " + state.currentSearchDepth + "/" + state.engineDepth;
  const searchStatus = rootElement.querySelector("#analysis-status");
  if (searchStatus) {
    searchStatus.textContent = state.backgroundPaused
      ? "Анализ приостановлен в фоне · сохранённый снимок " + (result?.objectiveDepth || 0) + "/" + state.engineDepth
      : state.finalResult
      ? state.finalResult.partial ? "Частичный результат · " + state.finalResult.objectiveDepth + "/" + state.engineDepth : "Анализ завершён · " + state.finalResult.objectiveDepth + "/" + state.engineDepth
      : result ? "Предварительно · " + result.objectiveDepth + "/" + state.engineDepth + " · поиск " + state.currentSearchDepth + "/" + state.engineDepth
        : state.analysisPaused ? "Анализ приостановлен" : "Идёт поиск · " + state.currentSearchDepth + "/" + state.engineDepth;
  }
  const candidateLines = rootElement.querySelector("#candidate-lines");
  if (candidateLines) candidateLines.innerHTML = renderCandidates();
  const analysisButton = rootElement.querySelector("[data-action='toggle-analysis']");
  if (analysisButton) {
    analysisButton.textContent = state.analysisPaused ? "Продолжить" :
      state.finalResult ? "Повторить анализ" : "Остановить анализ";
    analysisButton.setAttribute("aria-pressed", String(state.analysisPaused));
  }
  const editorStatus = rootElement.querySelector("#editor-preview-state");
  if (editorStatus && state.editor) editorStatus.textContent = state.editor.status || state.engineStatus;
  const editorError = rootElement.querySelector("#editor-error");
  if (editorError && state.editor) {
    editorError.textContent = state.editor.error || "";
    editorError.classList.toggle("hidden", !state.editor.error);
  }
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
    '<div class="editor-preview-state" id="editor-preview-state" role="status">' + escapeHtml(editor.status || (editor.preview ? "Предпросмотр анализа включён." : "Предпросмотр анализа выключен.")) + "</div></section>" +
    '<aside class="editor-tools">' +
    '<div class="tool-section"><h3>Очередь хода</h3><div class="segmented">' +
    '<button data-turn="w" class="' + (editor.turn === "w" ? "active" : "") + '">Ход белых</button>' +
    '<button data-turn="b" class="' + (editor.turn === "b" ? "active" : "") + '">Ход чёрных</button></div>' +
    '<label class="check-option editor-preview-toggle"><input id="editor-preview-toggle" type="checkbox"' + (editor.preview ? " checked" : "") +
    '><span>Предпросмотр анализа</span></label></div>' +
    '<div class="tool-section"><h3>Рокировка</h3>' + editorRights() + "</div>" +
    '<div class="tool-section"><h3>Взятие на проходе</h3><input class="text-field" id="editor-ep" maxlength="2" placeholder="—" value="' +
    escapeHtml(editor.ep === "-" ? "" : editor.ep) + '"><p class="field-hint">Например, e3</p></div>' +
    '<div class="tool-section"><h3>FEN</h3><input class="text-field" id="editor-fen" value="' +
    escapeHtml(editor.fenDraft ?? positionFromEditor(editor.board, editor.turn, editor.rights, editor.ep, editor.halfmove, editor.fullmove)) + '">' +
    '<button class="subtle-button full-width" data-action="load-fen">Загрузить FEN</button>' +
    '<button class="subtle-button full-width" data-action="copy-fen">Копировать FEN</button></div>' +
    '<p id="editor-error" class="inline-error' + (editor.error ? "" : " hidden") + '" role="alert">' + escapeHtml(editor.error) + "</p>" +
    '<button class="primary-button full-width editor-apply-bottom" data-action="analyze-position">Применить позицию и открыть анализ</button></aside></main></div>';
}

function settingsMarkup() {
  return '<div class="modal-backdrop" data-dismiss="true"><section class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">' +
    '<div class="modal-heading"><div><p class="eyebrow">ДВИЖОК</p><h2 id="settings-title">Настройки анализа</h2></div>' +
    '<button class="icon-button" data-action="close-modal" aria-label="Закрыть">×</button></div>' +
    '<div class="setting-row"><div><strong>Stockfish Full</strong><span>Целевая глубина 40 ply</span></div></div>' +
    '<p class="field-hint">Прогресс отображается во время единого полного анализа позиции.</p>' +
    '<div class="setting-row"><div><strong>Допустимая потеря</strong><span>Максимальная разница от лучшего хода</span></div>' +
    '<output id="loss-value">' + (state.maxLoss / 100).toFixed(2) + "</output></div>" +
    '<input id="loss-control" type="range" min="0" max="50" step="5" value="' + state.maxLoss + '">' +
    '<p class="field-hint">Лимит меньше 0.50 пешки в равных и критических позициях.</p>' +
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
  return "";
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
  const fenInput = screen.querySelector("#editor-fen");
  if (fenInput && document.activeElement !== fenInput) fenInput.value = editor.fenDraft ?? editorFen();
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
  const evalText = result ? formatEvaluation(result.best, currentGame().turn()) : "—";
  const path = currentPath();
  const branches = state.current.children;
  const errorState = state.engineStatus.toLowerCase().includes("ошиб") || state.engineStatus.toLowerCase().includes("недост");

  const previousBoard = rootElement.querySelector(".board-grid");
  rootElement.innerHTML = [
    '<main class="app-shell">',
    '<header class="topbar"><a class="brand" href="' + APP_BASE_PATH + '" aria-label="repsachess — главная"><span class="brand-mark">r</span><span class="brand-word">repsachess</span><span class="brand-sub">АНАЛИЗ</span></a>',
    '<div class="top-actions"><span class="online-badge"><span class="status-led"></span>Локально</span>',
    '<button class="subtle-button header-button" data-action="open-editor">Создать позицию</button>',
    '<button class="icon-button flip-header" data-action="flip" aria-label="Перевернуть доску" title="Перевернуть доску">⇅</button>',
    '<button class="icon-button" data-action="toggle-menu" aria-label="Меню">⋮</button>',
    (state.menuOpen ? '<div class="menu-popover"><button data-action="open-editor">Редактор позиции</button><button data-action="open-settings">Настройки анализа</button><button data-action="import-fen">Ввести FEN</button><button data-action="reset-board">Начальная позиция</button><button data-action="install-app" class="' + (deferredInstallPrompt ? "" : "hidden") + '">Установить repsachess</button></div>' : ""),
    "</div></header>",
    '<section class="page-heading"><div><p class="eyebrow">repsachess · АНАЛИЗ</p><h1>Шахматный анализ</h1></div>',
    '<div class="session-chip"><span class="session-icon">◈</span><span>Позиция этого сеанса</span></div></section>',
    '<section class="workspace"><div class="board-column"><div class="board-toolbar"><div class="turn-indicator"><span class="turn-dot ' + (sideToMove === "w" ? "white-turn" : "black-turn") + '"></span><span>' + turn + '</span></div>',
    '<div class="engine-state ' + (errorState ? "error-state" : "") + '"><span class="pulse-dot"></span><span class="engine-state-text">' + escapeHtml(state.engineStatus) + "</span></div></div>",
    '<div class="analysis-status" id="analysis-status">' + (state.finalResult ? state.finalResult.partial ? "Частичный результат · " + state.finalResult.objectiveDepth + "/" + state.engineDepth : "Анализ завершён · " + state.finalResult.objectiveDepth + "/" + state.engineDepth : result ? "Предварительно · " + result.objectiveDepth + "/" + state.engineDepth + " · поиск " + state.currentSearchDepth + "/" + state.engineDepth : "Идёт поиск · " + state.currentSearchDepth + "/" + state.engineDepth) + "</div>",
    '<div class="board-and-eval"><div class="board-frame">' + boardMarkup(game) + '</div><div class="evaluation-column' + (state.flipped ? " board-flipped" : "") + '"><span class="eval-value" id="eval-value">' + escapeHtml(evalText) + '</span><span class="eval-state" id="eval-state">' + (result ? state.finalResult ? "Итог" : "Предварительно" : "Идёт анализ") + '</span>',
    '<div class="evaluation-bar' + (result ? "" : " eval-pending") + '" aria-label="' + (result ? "Оценка Stockfish" : "Идёт анализ Stockfish") + '"><div class="eval-white-fill eval-from-' + evaluationBarAnchor(state.flipped) + '" style="height:' + height + '%"></div><div class="eval-center"></div></div>',
    '<span class="eval-side-label eval-white-label">БЕЛЫЕ</span><span class="eval-side-label eval-black-label">ЧЁРНЫЕ</span></div></div>',
    '<div class="board-controls"><button data-action="first" title="Начало" aria-label="Начало">|◀</button><button data-action="back" title="Назад" aria-label="Назад">←</button>',
    '<span class="ply-counter">' + path.length + " / " + Math.max(path.length, countNodes(state.root) - 1) + '</span>',
    '<button data-action="forward" title="Вперёд" aria-label="Вперёд">→</button><button data-action="last" title="Последняя позиция" aria-label="Последняя позиция">▶|</button>',
    '<span class="control-divider"></span><button data-action="flip" title="Перевернуть" aria-label="Перевернуть">⇅</button>',
    '<button class="editor-control" data-action="open-editor"><span>＋</span> Редактор доски</button>',
    '<button class="fen-control" data-action="import-fen" title="Ввести FEN">FEN</button>',
    ('<button class="continuous-control" data-action="toggle-analysis">' +
      (state.analysisPaused ? "Продолжить" : state.finalResult ? "Повторить анализ" : "Остановить анализ") + '</button>'), '</div>',
    "</div>",
    '<aside class="analysis-column"><section class="recommendation-card"><div class="panel-heading"><div><p class="eyebrow">РЕКОМЕНДАЦИИ</p><h2>Подсказки</h2></div><button class="icon-button compact" data-action="open-settings" title="Настройки">⚙</button></div>',
    '<div class="recommendation-item best-item"><span class="recommendation-label"><span class="legend-dot blue-dot"></span>Лучший ход · Stockfish №1</span>',
    '<strong class="recommendation-move" id="best-move">' + escapeHtml(state.best ? moveSan(currentFen(), state.best.uci) : "—") + '</strong>',
    '<span class="recommendation-eval" id="best-eval">' + escapeHtml(formatEvaluation(state.best, currentGame().turn())) + " · Stockfish</span></div>",
    '<div id="second-slot">' + secondRecommendationMarkup() + "</div>",
    '<div id="creative-slot">' + creativeRecommendationMarkup() + "</div>",
    '<div class="recommendation-footer"><span>Сторона хода</span><strong>' + turn + "</strong></div></section>",
    '<section class="candidates-card"><div class="panel-heading"><div><p class="eyebrow">ВАРИАНТЫ</p><h2>Линии анализа</h2></div><span class="depth-tag" id="analysis-depth">' + (result ? "Снимок " + result.objectiveDepth + "/" + state.engineDepth : "Поиск " + state.currentSearchDepth + "/" + state.engineDepth) + "</span></div>",
    '<div id="candidate-lines">' + renderCandidates() + "</div>",
    '<div class="candidate-note">Творческие варианты проходят проверку оценки. Движок работает на устройстве.</div></section>',
    '<div class="privacy-note"><span class="privacy-icon">◉</span><span>Позиция и расчёт остаются на этом устройстве.</span></div></aside>',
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

function renderThenAnalyze() {
  try {
    const positionId = prepareResultPosition(currentFen());
    const configKey = JSON.stringify(currentAnalysisConfig());
    if (state.finalResult?.positionId === positionId && state.finalResult.configKey === configKey) {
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
    state.latestCompleteSnapshot = null;
    state.candidates = [];
    state.analysisProgressDepth = 0;
    state.currentSearchDepth = 0;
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
  if (state.latestCompleteSnapshot && state.latestCompleteSnapshot.configKey !== configKey) {
    state.latestCompleteSnapshot = null;
    state.finalResult = null;
    applyDisplayedSnapshot(null);
  }
  state.finalResult = null;
  applyDisplayedSnapshot(state.latestCompleteSnapshot?.positionId === positionId ? state.latestCompleteSnapshot : null);
  state.objectiveBest = state.best;
  state.objectiveSecond = state.second;
  state.analysisProgressDepth = state.latestCompleteSnapshot?.objectiveDepth || 0;
  state.liveObjectiveDepth = 0;
  state.currentSearchDepth = 0;
  state.analysisController = new AnalysisController({
    analysisId,
    fen,
    config,
    targetDepth: state.engineDepth
  });
  state.analysisController.setStatus("loading");
  resumeSnapshotIntoController(state.analysisController, positionId);
  const isCurrentAnalysis = () => {
    if (state.analysisId !== analysisId) return false;
    try { return canonicalPositionId(currentFen()) === positionId; } catch { return false; }
  };
  const path = currentPath();
  const historyNodes = path.length ? [state.root, ...path.slice(0, -1)] : [];
  const outcome = getPositionOutcome(game, historyNodes.map((node) => node.fen));
  if (outcome && outcome.type !== "claimable-draw") {
    engine.stop();
    state.latestCompleteSnapshot = null;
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

  const isCheck = game.isCheck();
  const claimNotice = outcome ? outcomeStatus(outcome) + " · " : "";
  state.engineStatus = claimNotice + (isCheck ? "Шах · " : "") +
    (state.latestCompleteSnapshot ? "Предварительно · последний снимок " + state.latestCompleteSnapshot.objectiveDepth + "/" + state.engineDepth + " · поиск 0/" + state.engineDepth
      : "Идёт поиск · глубина 0/" + state.engineDepth) + " · " + engineName();
  const fail = (message) => {
    if (!isCurrentAnalysis()) return;
    state.analysisController?.fail(message || "Stockfish не смог проанализировать позицию.");
    state.engineStatus = "Ошибка движка";
    renderEngineViews();
    showToast(message || "Stockfish не смог проанализировать позицию.");
  };
  const runDeepCandidatePass = () => {
    if (!isCurrentAnalysis()) return;
    const expectedPvs = Math.min(candidateCountForProfile(), game.moves().length || 1);
    state.engineStatus = claimNotice + "Идёт поиск · глубина " + state.currentSearchDepth + "/" + state.engineDepth + " · " + engineName();
    renderEngineViews();
    engine.requestAnalysis({
      fen,
      multipv: expectedPvs,
      depth: state.engineDepth,
      onUpdate: (lines) => {
        if (!isCurrentAnalysis()) return;
        const accepted = acceptCandidateSnapshot(lines, fen, expectedPvs);
        const previousDepth = state.currentSearchDepth;
        const reportedDepth = Math.max(0, ...lines.map((line) => Number(line.depth) || 0));
        state.analysisController?.reportObjectiveProgress(reportedDepth);
        state.currentSearchDepth = Math.max(state.currentSearchDepth, reportedDepth);
        if (accepted || state.currentSearchDepth > previousDepth) {
          const snapshotDepth = state.latestCompleteSnapshot?.objectiveDepth;
          state.engineStatus = snapshotDepth
            ? claimNotice + "Предварительно · полный снимок " + snapshotDepth + "/" + state.engineDepth + " · поиск " + state.currentSearchDepth + "/" + state.engineDepth + " · " + engineName()
            : claimNotice + "Идёт поиск · глубина " + state.currentSearchDepth + "/" + state.engineDepth + " · " + engineName();
          renderEngineViews();
        }
      },
      onComplete: (lines) => {
        if (!isCurrentAnalysis()) return;
        if (!acceptCandidateSnapshot(lines, fen, expectedPvs) || !publishFinalResult()) {
          const reached = state.analysisController?.objectiveDepth || 0;
          state.analysisController?.fail("Полный MultiPV на целевой глубине 40 ply не подтверждён (получено " + reached + ").");
          state.engineStatus = claimNotice + "Итоговый снимок не подтверждён · показан последний полный снимок";
          renderEngineViews();
          return;
        }
        state.engineStatus = claimNotice + (isCheck ? "Шах · глубина " : "Готово · глубина ") +
          state.finalResult.objectiveDepth + " · " + engineName();
        renderEngineViews();
      },
      onError: fail
    });
  };
  runDeepCandidatePass();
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
    fenDraft: null,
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

function syncEditorFenField() {
  if (!state.editor) return;
  const field = rootElement.querySelector("#editor-fen");
  if (field && document.activeElement !== field) field.value = editorFen();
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
  const config = { profile: state.engineProfile, depth: state.engineDepth, maxLoss: state.maxLoss, engine: engine.profile };
  const configKey = JSON.stringify(config);
  if (state.finalResult?.positionId === positionId && state.finalResult.configKey === configKey) {
    editor.error = "";
    editor.status = "Предпросмотр · используется завершённый анализ этой позиции.";
    renderEngineViews();
    return;
  }
  const analysisId = ++state.analysisId;
  if (state.latestCompleteSnapshot && state.latestCompleteSnapshot.configKey !== configKey) {
    state.latestCompleteSnapshot = null;
    applyDisplayedSnapshot(null);
  }
  state.analysisController = new AnalysisController({
    analysisId,
    fen,
    config,
    targetDepth: state.engineDepth
  });
  state.analysisController.setStatus("loading");
  resumeSnapshotIntoController(state.analysisController, positionId);
  state.finalResult = null;
  applyDisplayedSnapshot(state.latestCompleteSnapshot?.positionId === positionId ? state.latestCompleteSnapshot : null);
  state.liveObjectiveDepth = 0;
  state.currentSearchDepth = 0;
  const outcome = getPositionOutcome(new Chess(fen));
  if (outcome && outcome.type !== "claimable-draw") {
    state.latestCompleteSnapshot = null;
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
    activeEditor.status = "Основной анализ · целевая глубина " + state.engineDepth;
    const candidatePvs = Math.min(candidateCountForProfile(), legalMoveCount(fen) || 1);
    engine.requestAnalysis({
      fen,
      multipv: candidatePvs,
      depth: state.engineDepth,
      onUpdate: (lines) => {
        if (!isCurrent()) return;
        const accepted = acceptCandidateSnapshot(lines, fen, candidatePvs);
        const previousDepth = state.currentSearchDepth;
        const reportedDepth = Math.max(0, ...lines.map((line) => Number(line.depth) || 0));
        state.analysisController?.reportObjectiveProgress(reportedDepth);
        state.currentSearchDepth = Math.max(state.currentSearchDepth, reportedDepth);
        if (accepted || state.currentSearchDepth > previousDepth) {
          activeEditor.status = state.latestCompleteSnapshot
            ? "Предварительно · полный снимок " + state.latestCompleteSnapshot.objectiveDepth + "/" + state.engineDepth + " · поиск " + state.currentSearchDepth + "/" + state.engineDepth
            : "Идёт поиск · глубина " + state.currentSearchDepth + "/" + state.engineDepth;
          state.engineStatus = activeEditor.status;
          renderEngineViews();
        }
      },
      onComplete: (lines) => {
        if (!isCurrent()) return;
        if (!acceptCandidateSnapshot(lines, fen, candidatePvs) || !publishFinalResult()) {
          state.analysisController?.fail("Полный MultiPV на целевой глубине 40 ply не подтверждён.");
          activeEditor.status = "Итоговый снимок не подтверждён · показан последний полный снимок";
          renderEngineViews();
          return;
        }
        activeEditor.status = state.finalResult.partial
          ? "Частичный снимок Stockfish · " + state.finalResult.objectiveDepth + "/" + state.engineDepth + " ply"
          : "Готово · объективная глубина " + state.finalResult.objectiveDepth + " ply";
        renderEngineViews();
      },
      onError
    });
  }, delay);
}

function loadEditorFen(value) {
  state.editor.fenDraft = value;
  try {
    const game = validatePositionFen(value.trim());
    validateCastling(game.fen());
    rememberEditorChange(state.editor);
    const fields = game.fen().split(" ");
    const rights = fields[2] || "-";
    state.editor.board = cloneBoard(game.board());
    state.editor.turn = game.turn();
    state.editor.rights = {
      K: rights.includes("K"), Q: rights.includes("Q"),
      k: rights.includes("k"), q: rights.includes("q")
    };
    state.editor.ep = fields[3] === "-" ? "" : fields[3];
    state.editor.halfmove = Number(fields[4] || 0);
    state.editor.fullmove = Number(fields[5] || 1);
    state.editor.fenDraft = game.fen();
    state.editor.error = "";
    state.editor.status = "FEN загружен.";
    render();
    scheduleEditorPreview();
  } catch (error) {
    state.editor.error = error.message || "Некорректная FEN-позиция.";
    render();
  }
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
    renderThenAnalyze();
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
    const resumeAnalysis = state.modal === "editor" || state.modal === "settings";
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
    engine.stop();
    state.analysisId += 1;
    state.menuOpen = false;
    state.modal = "settings";
    return render();
  }
  if (action === "apply-settings") {
    state.engineProfile = document.querySelector("#engine-profile")?.value || state.engineProfile;
    state.engineDepth = Number(document.querySelector("#depth-control")?.value || state.engineDepth);
    state.maxLoss = Number(document.querySelector("#loss-control")?.value || state.maxLoss);
    state.modal = null;
    renderThenAnalyze();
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
    state.editor.fenDraft = null;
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
    state.editor.fenDraft = null;
    state.editor.error = "";
    const result = render();
    scheduleEditorPreview();
    return result;
  }
  if (action === "analyze-position") return applyEditorPosition();
  if (action === "load-fen") {
    return loadEditorFen(document.querySelector("#editor-fen")?.value || "");
  }
  if (action === "copy-fen") {
    const fen = editorFen();
    if (!navigator.clipboard?.writeText) return showToast("Буфер обмена недоступен в этом браузере.");
    navigator.clipboard.writeText(fen).then(() => showToast("FEN скопирован."))
      .catch(() => showToast("Не удалось скопировать FEN."));
    return;
  }
  if (action === "reset-board") {
    state.menuOpen = false;
    state.root = createNode(START_FEN);
    state.current = state.root;
    state.selectedSquare = null;
    return renderThenAnalyze();
  }
  if (action === "import-fen") {
    state.menuOpen = false;
    openEditor();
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
      syncEditorFenField();
      render();
      scheduleEditorPreview();
    });
  });

  rootElement.querySelectorAll("[data-right]").forEach((input) => {
    input.addEventListener("change", () => {
      rememberEditorChange(state.editor);
      state.editor.rights[input.dataset.right] = input.checked;
      state.editor.fenDraft = null;
      state.editor.status = "Права рокировки изменены.";
      syncEditorFenField();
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
    state.editor.fenDraft = null;
    syncEditorFenField();
    scheduleEditorPreview();
  });
  epInput?.addEventListener("change", () => { state.editor.epInputSnapshotTaken = false; });
  epInput?.addEventListener("blur", () => { state.editor.epInputSnapshotTaken = false; });
  const fenInput = rootElement.querySelector("#editor-fen");
  fenInput?.addEventListener("input", () => {
    state.editor.fenDraft = fenInput.value;
  });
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
      const resumeAnalysis = state.modal === "editor" || state.modal === "settings";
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
      navigator.serviceWorker.register(APP_BASE_PATH + "sw.js").catch(() => {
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
      state.engineStatus = state.latestCompleteSnapshot
        ? "Пауза в фоне · сохранён полный снимок " + state.latestCompleteSnapshot.objectiveDepth + "/" + state.engineDepth
        : "Пауза в фоне · полного снимка пока нет";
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
render();
registerPwa();
installKeyboardNavigation();
engine.start();
analyzeCurrent();
