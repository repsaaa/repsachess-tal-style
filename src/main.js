import { Chess } from "chess.js";
import {
  START_FEN,
  chooseCreativeCandidate,
  evaluationBarAnchor,
  formatEvaluation,
  groupMoveHistory,
  getPositionOutcome,
  positionFromEditor,
  readPrincipalVariation,
  validatePositionFen
} from "./core.js";
import { UciEngine } from "./uciEngine.js";
import "./style.css";

const PIECES = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟"
};
const rootElement = document.querySelector("#app");
const APP_BASE_PATH = import.meta.env.BASE_URL;
const deviceMemoryGb = Number(navigator.deviceMemory);
const hardwareCores = Number(navigator.hardwareConcurrency) || 2;
const preferFullEngine = (deviceMemoryGb >= 4 && hardwareCores >= 4) || (!Number.isFinite(deviceMemoryGb) && hardwareCores >= 8);
const liteEngineUrl = APP_BASE_PATH + "engine/stockfish-19-lite-single.js";
const fullEngineUrl = APP_BASE_PATH + "engine/full/stockfish-19-single.js";
const engine = new UciEngine(preferFullEngine ? fullEngineUrl : liteEngineUrl, preferFullEngine ? liteEngineUrl : null);
let toastTimer;
let progressTimer;
let deferredInstallPrompt = null;
let state = {
  root: null,
  current: null,
  flipped: false,
  selectedSquare: null,
  dragSource: null,
  suppressNextClick: false,
  analysisId: 0,
  renderDeferred: false,
  engineStatus: "Загрузка Stockfish",
  engineDepth: 24,
  maxLoss: 50,
  candidates: [],
  best: null,
  creative: null,
  verifying: false,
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
  return piece ? PIECES[piece.color + piece.type] : "";
}

function cloneBoard(board) {
  return board.map((row) => row.map((piece) => piece ? { type: piece.type, color: piece.color } : null));
}

function currentFen() {
  return state.current?.fen || START_FEN;
}

function currentGame() {
  return new Chess(currentFen());
}

function engineName() {
  return engine.profile === "full" ? "Stockfish 19" : "Stockfish 19 Lite";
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
  if (Array.isArray(candidate?.wdl) && candidate.wdl.length === 3) {
    const [wins, draws, losses] = candidate.wdl.map(Number);
    const total = wins + draws + losses;
    if (Number.isFinite(total) && total > 0) {
      const expectedForSideToMove = (wins + draws / 2) / total;
      const expectedForWhite = currentGame().turn() === "w" ? expectedForSideToMove : 1 - expectedForSideToMove;
      return Math.max(4, Math.min(96, 4 + expectedForWhite * 92));
    }
  }
  const cp = scoreForWhite(candidate, currentGame().turn());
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

function arrowSvg() {
  const arrows = [];
  const add = (candidate, className, marker) => {
    const point = arrowPoints(candidate?.uci);
    if (!point) return;
    arrows.push(
      '<line class="move-arrow ' + className + '" x1="' + point.x1 + '" y1="' + point.y1 +
      '" x2="' + point.x2 + '" y2="' + point.y2 + '" marker-end="url(#' + marker + ')" />'
    );
  };
  add(state.best, "arrow-best", "arrow-blue");
  if (state.creative?.uci !== state.best?.uci) add(state.creative, "arrow-creative", "arrow-violet");
  return '<svg class="arrow-overlay" viewBox="0 0 8 8" aria-hidden="true">' +
    '<defs><marker id="arrow-blue" markerWidth="5" markerHeight="5" refX="3.9" refY="2.5" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L5,2.5 L0,5 z" fill="#4ba5ff"/></marker>' +
    '<marker id="arrow-violet" markerWidth="5" markerHeight="5" refX="3.9" refY="2.5" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L5,2.5 L0,5 z" fill="#b487ff"/></marker></defs>' +
    arrows.join("") + "</svg>";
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
      const trayPiece = editing && state.editor.tray && state.editor.tray.color === "w" ? " tray-target" : "";
      cells.push(
        '<button class="' + className + trayPiece + '" type="button" data-square="' + square +
        '" aria-label="' + square + (piece ? " " + piece.color + piece.type : " пусто") + '"' +
        (piece ? ' draggable="true"' : "") + ">" +
        rankLabel + (piece ? '<span class="piece ' + (piece.color === "w" ? "white-piece" : "black-piece") +
          (editing ? " editor-piece" : "") + '" draggable="' + String(!editing) + '">' + pieceAt(piece) + "</span>" : "") +
        fileLabel + "</button>"
      );
    }
  }
  return '<div class="board-grid' + (editing ? " editor-board" : "") + '" data-board="true">' +
    cells.join("") + (editing ? "" : arrowSvg()) + "</div>";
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
      escapeHtml(state.engineStatus) + "</span></div>";
  }
  const fen = currentFen();
  return '<div class="candidate-list">' + state.candidates.slice(0, 8).map((candidate, index) => {
    const san = moveSan(fen, candidate.uci);
    const selected = state.creative?.uci === candidate.uci ? " candidate-creative" :
      state.best?.uci === candidate.uci ? " candidate-best" : "";
    return '<div class="candidate-row' + selected + '">' +
      '<span class="candidate-number">' + String(index + 1).padStart(2, "0") + "</span>" +
      '<span class="candidate-san">' + escapeHtml(san) + "</span>" +
      '<span class="candidate-line">' + escapeHtml(readPrincipalVariation(fen, candidate.pv).slice(1, 5).join(" ")) + "</span>" +
      '<span class="candidate-eval">' + escapeHtml(formatEvaluation(candidate, currentGame().turn())) + "</span>" +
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

function editorRights() {
  const rights = state.editor.rights;
  return '<div class="castling-options">' +
    [["K", "Белые 0-0"], ["Q", "Белые 0-0-0"], ["k", "Чёрные 0-0"], ["q", "Чёрные 0-0-0"]].map(([key, label]) =>
      '<label class="check-option"><input type="checkbox" data-right="' + key + '"' +
      (rights[key] ? " checked" : "") + "><span>" + label + "</span></label>"
    ).join("") + "</div>";
}

function editorMarkup() {
  const editor = state.editor;
  const palette = ["wk", "wq", "wr", "wb", "wn", "wp", "bk", "bq", "br", "bb", "bn", "bp"];
  return '<div class="modal-backdrop" data-dismiss="true"><section class="modal editor-modal" role="dialog" aria-modal="true" aria-labelledby="editor-title">' +
    '<div class="modal-heading"><div><p class="eyebrow">POSITION LAB</p><h2 id="editor-title">Редактор позиции</h2></div>' +
    '<button class="icon-button" data-action="close-modal" aria-label="Закрыть">×</button></div>' +
    '<p class="modal-copy">Выберите фигуру для установки или коснитесь фигуры на доске, чтобы переместить её.</p>' +
    '<div class="editor-layout"><div class="editor-board-wrap">' + boardMarkup(null, { editing: true }) + "</div>" +
    '<div class="editor-tools"><div class="tool-section"><h3>Фигуры</h3><div class="piece-palette">' +
    palette.map((id) => '<button class="palette-piece' + (editor.tray && typeof editor.tray === "object" && editor.tray.color + editor.tray.type === id ? " active" : "") +
      '" data-piece="' + id + '" title="' + id + '">' + PIECES[id] + "</button>").join("") +
    '<button class="palette-piece' + (editor.tray === "move" ? " active" : "") + '" data-piece="move" title="Переместить">↔</button>' +
    '<button class="palette-piece erase-tool' + (editor.tray === "erase" ? " active" : "") + '" data-piece="erase" title="Удалить">⌫</button>' +
    "</div></div>" +
    '<div class="tool-section"><h3>Позиция</h3><div class="segmented">' +
    '<button data-turn="w" class="' + (editor.turn === "w" ? "active" : "") + '">Ход белых</button>' +
    '<button data-turn="b" class="' + (editor.turn === "b" ? "active" : "") + '">Ход чёрных</button></div>' +
    '<button class="subtle-button full-width" data-action="editor-flip">Перевернуть доску</button>' +
    '<button class="subtle-button full-width" data-action="editor-clear">Очистить доску</button>' +
    '<button class="subtle-button full-width" data-action="editor-reset">Начальная расстановка</button></div>' +
    '<div class="tool-section"><h3>Рокировка</h3>' + editorRights() + "</div>" +
    '<div class="tool-section"><h3>Взятие на проходе</h3><input class="text-field" id="editor-ep" maxlength="2" placeholder="—" value="' +
    escapeHtml(editor.ep === "-" ? "" : editor.ep) + '"><p class="field-hint">Например, e3</p></div>' +
    '<div class="tool-section"><h3>FEN</h3><input class="text-field" id="editor-fen" value="' +
    escapeHtml(editor.fenDraft ?? positionFromEditor(editor.board, editor.turn, editor.rights, editor.ep, editor.halfmove, editor.fullmove)) + '">' +
    '<button class="subtle-button full-width" data-action="load-fen">Загрузить FEN</button></div>' +
    (editor.error ? '<p class="inline-error">' + escapeHtml(editor.error) + "</p>" : "") +
    '<button class="primary-button full-width" data-action="analyze-position">Применить и анализировать</button></div></div></section></div>';
}

function settingsMarkup() {
  return '<div class="modal-backdrop" data-dismiss="true"><section class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">' +
    '<div class="modal-heading"><div><p class="eyebrow">ENGINE</p><h2 id="settings-title">Настройки анализа</h2></div>' +
    '<button class="icon-button" data-action="close-modal" aria-label="Закрыть">×</button></div>' +
    '<div class="setting-row"><div><strong>Глубина</strong><span>Чем выше глубина, тем дольше расчёт</span></div>' +
    '<output id="depth-value">' + state.engineDepth + "</output></div>" +
    '<input id="depth-control" type="range" min="8" max="40" step="1" value="' + state.engineDepth + '">' +
    '<p class="field-hint">Сначала показывается быстрый лучший ход, затем углубляются кандидаты. Полная нейросеть включается автоматически на устройствах от 4 ГБ памяти; при ошибке используется Lite.</p>' +
    '<div class="setting-row"><div><strong>Допустимая потеря</strong><span>Максимальная разница от лучшего хода</span></div>' +
    '<output id="loss-value">' + (state.maxLoss / 100).toFixed(2) + "</output></div>" +
    '<input id="loss-control" type="range" min="0" max="50" step="5" value="' + state.maxLoss + '">' +
    '<p class="field-hint">Лимит меньше 0.50 пешки в равных и критических позициях.</p>' +
    '<button class="primary-button full-width" data-action="apply-settings">Сохранить настройки</button></section></div>';
}

function promotionMarkup() {
  return '<div class="modal-backdrop promotion-backdrop"><section class="modal promotion-modal" role="dialog" aria-modal="true">' +
    '<h2>Превращение пешки</h2><p>Выберите фигуру</p><div class="promotion-options">' +
    ["q", "r", "b", "n"].map((type) => '<button data-promotion="' + type + '">' +
      PIECES[(state.pendingPromotion?.color || "w") + type] + "</button>").join("") +
    "</div></section></div>";
}

function modalMarkup() {
  if (state.pendingPromotion) return promotionMarkup();
  if (state.modal === "editor" && state.editor) return editorMarkup();
  if (state.modal === "settings") return settingsMarkup();
  return "";
}

function render() {
  if (state.dragSource) {
    state.renderDeferred = true;
    return;
  }
  state.renderDeferred = false;
  const game = currentGame();
  const turn = game.turn() === "w" ? "Ход белых" : "Ход чёрных";
  const height = scoreToHeight(state.best);
  const sideToMove = game.turn();
  const evalText = formatEvaluation(state.best, currentGame().turn());
  const path = currentPath();
  const branches = state.current.children;
  const errorState = state.engineStatus.toLowerCase().includes("ошиб") || state.engineStatus.toLowerCase().includes("недост");

  rootElement.innerHTML = [
    '<main class="app-shell">',
    '<header class="topbar"><a class="brand" href="' + APP_BASE_PATH + '" aria-label="repsachess — главная"><span class="brand-mark">r</span><span class="brand-word">repsachess</span><span class="brand-sub">ANALYSIS</span></a>',
    '<div class="top-actions"><span class="online-badge"><span class="status-led"></span>Локально</span>',
    '<button class="subtle-button header-button" data-action="open-editor">Создать позицию</button>',
    '<button class="icon-button flip-header" data-action="flip" aria-label="Перевернуть доску" title="Перевернуть доску">⇅</button>',
    '<button class="icon-button" data-action="toggle-menu" aria-label="Меню">⋮</button>',
    (state.menuOpen ? '<div class="menu-popover"><button data-action="open-editor">Редактор позиции</button><button data-action="open-settings">Настройки анализа</button><button data-action="import-fen">Ввести FEN</button><button data-action="reset-board">Начальная позиция</button><button data-action="install-app" class="' + (deferredInstallPrompt ? "" : "hidden") + '">Установить repsachess</button></div>' : ""),
    "</div></header>",
    '<section class="page-heading"><div><p class="eyebrow">OFFLINE CHESS ANALYSIS</p><h1>Позиция под контролем.</h1><p class="page-subtitle">Точный расчёт Stockfish и творческий выбор без риска зевка.</p></div>',
    '<div class="session-chip"><span class="session-icon">◈</span><span>Позиция этого сеанса</span></div></section>',
    '<section class="workspace"><div class="board-column"><div class="board-toolbar"><div class="turn-indicator"><span class="turn-dot ' + (sideToMove === "w" ? "white-turn" : "black-turn") + '"></span><span>' + turn + '</span></div>',
    '<div class="engine-state ' + (errorState ? "error-state" : "") + '"><span class="pulse-dot"></span>' + escapeHtml(state.engineStatus) + "</div></div>",
    '<div class="board-and-eval"><div class="board-frame">' + boardMarkup(game) + '</div><div class="evaluation-column"><span class="eval-value">' + escapeHtml(evalText) + '</span>',
    '<div class="evaluation-bar" aria-label="Оценка Stockfish"><div class="eval-white-fill eval-from-' + evaluationBarAnchor(state.flipped) + '" style="height:' + height + '%"></div><div class="eval-center"></div></div>',
    '<span class="eval-side-label">БЕЛЫЕ</span><span class="eval-side-label dark-label">ЧЁРНЫЕ</span></div></div>',
    '<div class="board-controls"><button data-action="first" title="Начало" aria-label="Начало">|◀</button><button data-action="back" title="Назад" aria-label="Назад">←</button>',
    '<span class="ply-counter">' + path.length + " / " + Math.max(path.length, countNodes(state.root) - 1) + '</span>',
    '<button data-action="forward" title="Вперёд" aria-label="Вперёд">→</button><button data-action="last" title="Последняя позиция" aria-label="Последняя позиция">▶|</button>',
    '<span class="control-divider"></span><button data-action="flip" title="Перевернуть" aria-label="Перевернуть">⇅</button>',
    '<button class="editor-control" data-action="open-editor"><span>＋</span> Редактор доски</button>',
    '<button class="fen-control" data-action="import-fen" title="Ввести FEN">FEN</button></div>',
    '<div class="history-panel"><div class="panel-heading"><div><p class="eyebrow">MOVE HISTORY</p><h2>Ходы и варианты</h2></div>',
    '<span class="history-count">' + (path.length ? path.length + " ходов" : "Новая позиция") + "</span></div>",
    '<div class="move-list">' + renderMoveHistory() + "</div>",
    (branches.length ? '<div class="variation-row"><span>Варианты</span>' + branches.map((node, index) =>
      '<button class="variation-chip' + (state.current === node ? " active" : "") + '" data-branch="' + index + '">' +
      escapeHtml(node.move?.san || "Ход") + "</button>"
    ).join("") + "</div>" : ""),
    "</div></div>",
    '<aside class="analysis-column"><section class="recommendation-card"><div class="panel-heading"><div><p class="eyebrow">RECOMMENDATION</p><h2>Подсказки</h2></div><button class="icon-button compact" data-action="open-settings" title="Настройки">⚙</button></div>',
    '<div class="recommendation-item best-item"><span class="recommendation-label"><span class="legend-dot blue-dot"></span>Лучший ход</span>',
    '<strong class="recommendation-move">' + escapeHtml(state.best ? moveSan(currentFen(), state.best.uci) : "—") + '</strong>',
    '<span class="recommendation-eval">' + escapeHtml(formatEvaluation(state.best, currentGame().turn())) + " · Stockfish</span></div>",
    (state.creative && state.creative.uci !== state.best?.uci ?
      '<div class="recommendation-item creative-item"><span class="recommendation-label"><span class="legend-dot violet-dot"></span>Творческий ход</span>' +
      '<strong class="recommendation-move">' + escapeHtml(moveSan(currentFen(), state.creative.uci)) +
      (state.creative.creativity >= 70 ? ' <span class="brilliant-mark">‼</span>' : "") + '</strong>' +
      '<span class="recommendation-eval">' + escapeHtml(formatEvaluation(state.creative, currentGame().turn())) + " · repsachess " + state.creative.creativity + "/100</span></div>" :
      '<div class="creative-empty"><span class="legend-dot violet-dot"></span><span>Для этой позиции нет безопасной творческой альтернативы.</span></div>'),
    '<div class="recommendation-footer"><span>Сторона хода</span><strong>' + turn + "</strong></div></section>",
    '<section class="candidates-card"><div class="panel-heading"><div><p class="eyebrow">MULTIPV</p><h2>Линии анализа</h2></div><span class="depth-tag">' + (state.candidates[0]?.depth || "—") + " ply</span></div>",
    renderCandidates(),
    '<div class="candidate-note">Творческие варианты проходят проверку оценки. Движок работает на устройстве.</div></section>',
    '<div class="privacy-note"><span class="privacy-icon">◉</span><span>Позиция и расчёт остаются на этом устройстве.</span></div></aside></section>',
    '<footer class="footer"><span>repsachess <span class="footer-separator">·</span> ' + engineName() + '</span><span>Помощник для разрешённого анализа</span></footer>',
    modalMarkup(),
    '<div id="toast" class="toast" role="status" aria-live="polite"></div>',
    "</main>"
  ].join("");
  attachHandlers();
}

function countNodes(node) {
  if (!node) return 1;
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0);
}

function renderThenAnalyze() {
  state.candidates = [];
  state.best = null;
  state.creative = null;
  state.verifying = false;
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
  const fen = currentFen();
  const analysisId = ++state.analysisId;
  const isCurrentAnalysis = () => state.analysisId === analysisId && state.current?.fen === fen;
  let game;
  try {
    game = validatePositionFen(fen);
  } catch (error) {
    engine.stop();
    state.candidates = [];
    state.best = null;
    state.creative = null;
    state.verifying = false;
    state.engineStatus = "Позиция не поддерживается движком";
    render();
    showToast(error.message || "Позиция не поддерживается движком.");
    return;
  }
  const path = currentPath();
  const historyNodes = path.length ? [state.root, ...path.slice(0, -1)] : [];
  const historyFens = historyNodes.map((node) => node.fen);
  const outcome = getPositionOutcome(game, historyFens);
  if (outcome && outcome.type !== "claimable-draw") {
    engine.stop();
    state.candidates = [];
    state.best = null;
    state.creative = null;
    state.verifying = false;
    state.engineStatus = outcomeStatus(outcome);
    render();
    return;
  }
  const isCheck = game.isCheck();
  const claimNotice = outcome ? outcomeStatus(outcome) + " · " : "";
  state.engineStatus = claimNotice + (isCheck ? "Шах · " : "") + "Быстрый поиск · " + engineName();
  let lastUiUpdate = 0;
  engine.requestAnalysis({
    fen,
    multipv: 1,
    depth: 8,
    onUpdate: (lines) => {
      if (!isCurrentAnalysis()) return;
      const now = Date.now();
      if (now - lastUiUpdate < 350) return;
      lastUiUpdate = now;
      state.candidates = lines.map((line) => ({ ...line, fen }));
      state.best = state.candidates[0] || null;
      state.creative = null;
      state.engineStatus = claimNotice + (isCheck ? "Шах · " : "") + "Предварительно · глубина " + (lines[0]?.depth || 0) + " · " + engineName();
      render();
    },
    onComplete: (lines) => {
      if (!isCurrentAnalysis()) return;
      state.candidates = lines.map((line) => ({ ...line, fen }));
      state.best = state.candidates[0] || null;
      state.engineStatus = claimNotice + "Ищем кандидаты · предварительный ход найден · " + engineName();
      render();
      let candidateUiUpdate = 0;
      engine.requestAnalysis({
        fen,
        multipv: 8,
        depth: state.engineDepth,
        onUpdate: (candidateLines) => {
          if (!isCurrentAnalysis()) return;
          const now = Date.now();
          if (now - candidateUiUpdate < 500 && candidateLines[0]?.depth < state.engineDepth) return;
          candidateUiUpdate = now;
          state.candidates = candidateLines.map((line) => ({ ...line, fen }));
          state.best = state.candidates[0] || state.best;
          state.creative = null;
          state.engineStatus = claimNotice + "Кандидаты · глубина " + (candidateLines[0]?.depth || 0) + " · " + engineName();
          render();
        },
        onComplete: (candidateLines) => {
          if (!isCurrentAnalysis()) return;
          state.candidates = candidateLines.map((line) => ({ ...line, fen }));
          state.best = state.candidates[0] || state.best;
          const creative = chooseCreativeCandidate(state.candidates, state.maxLoss);
          state.creative = null;
          if (creative) {
            verifyCreativeCandidate(fen, claimNotice, analysisId, creative);
            return;
          }
          state.engineStatus = claimNotice + (isCheck ? "Шах · глубина " : "Готово · глубина ") + (candidateLines[0]?.depth || 0) + " · " + engineName();
          render();
        },
        onError: (message) => {
          if (!isCurrentAnalysis()) return;
          state.engineStatus = "Ошибка движка";
          render();
          showToast(message || "Stockfish не смог проанализировать позицию.");
        }
      });
    },
    onError: (message) => {
      if (!isCurrentAnalysis()) return;
      state.engineStatus = "Ошибка движка";
      render();
      showToast(message || "Stockfish не смог проанализировать позицию.");
    }
  });
}

function verifyCreativeCandidate(fen, statusPrefix = "", analysisId = state.analysisId, creativeCandidate = state.creative) {
  const isCurrentAnalysis = () => state.analysisId === analysisId && state.current?.fen === fen;
  if (!state.best?.uci || !creativeCandidate?.uci || state.best.uci === creativeCandidate.uci) return;
  state.verifying = true;
  state.creative = null;
  state.engineStatus = statusPrefix + "Проверяем творческий ход…";
  render();
  const verificationDepth = Math.min(40, Math.max(state.engineDepth, state.best.depth || 0) + 2);
  engine.requestAnalysis({
    fen,
    multipv: 2,
    depth: verificationDepth,
    rootMoves: [state.best.uci, creativeCandidate.uci],
    onUpdate: (lines) => {
      if (!isCurrentAnalysis() || !lines[0]) return;
      state.engineStatus = statusPrefix + "Проверка ходов · глубина " + lines[0].depth + " · " + engineName();
    },
    onComplete: (lines) => {
      if (!isCurrentAnalysis()) return;
      if (!lines[0]) {
        state.creative = null;
        state.verifying = false;
        state.engineStatus = statusPrefix + "Готово · творческий ход отклонён";
        render();
        return;
      }
      const refinedLines = lines.map((line) => ({ ...line, fen }));
      state.candidates = refinedLines;
      state.best = refinedLines[0] || null;
      const refinedCreative = chooseCreativeCandidate(refinedLines, state.maxLoss);
      if (refinedCreative) {
        state.creative = refinedCreative;
        state.engineStatus = statusPrefix + "Ход проверен · глубина " + (lines[0]?.depth || 0) + " · " + engineName();
      } else {
        state.creative = null;
        state.engineStatus = statusPrefix + "Творческий ход отклонён";
      }
      state.verifying = false;
      render();
    },
    onError: () => {
      if (!isCurrentAnalysis()) return;
      state.creative = null;
      state.verifying = false;
      state.engineStatus = statusPrefix + "Готово · творческий ход не прошёл проверку";
      render();
    }
  });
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
    error: ""
  };
  state.modal = "editor";
  state.menuOpen = false;
  render();
}

function editorFen() {
  const ep = state.editor.ep?.trim() || "-";
  return positionFromEditor(state.editor.board, state.editor.turn, state.editor.rights, ep, state.editor.halfmove, state.editor.fullmove);
}

function loadEditorFen(value) {
  state.editor.fenDraft = value;
  try {
    const game = validatePositionFen(value.trim());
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
    render();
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
    render();
    return;
  }
  if (state.selectedSquare === square) {
    state.selectedSquare = null;
    render();
    return;
  }
  addMove(state.selectedSquare, square, null);
}

function handleEditorSquare(square) {
  const file = square.charCodeAt(0) - 97;
  const row = 8 - Number(square[1]);
  const editor = state.editor;

  if (editor.tray === "erase") {
    editor.board[row][file] = null;
    editor.ep = "";
    editor.halfmove = 0;
    editor.fullmove = 1;
    editor.source = null;
    editor.fenDraft = null;
    editor.error = "";
    render();
    return;
  }

  if (editor.tray && editor.tray !== "move") {
    editor.board[row][file] = { type: editor.tray.type, color: editor.tray.color };
    editor.ep = "";
    editor.halfmove = 0;
    editor.fullmove = 1;
    editor.fenDraft = null;
    editor.error = "";
    render();
    return;
  }

  if (editor.source) {
    const fromFile = editor.source.charCodeAt(0) - 97;
    const fromRow = 8 - Number(editor.source[1]);
    if (editor.source === square) {
      editor.source = null;
    } else {
      editor.board[row][file] = editor.board[fromRow][fromFile];
      editor.board[fromRow][fromFile] = null;
      editor.ep = "";
      editor.halfmove = 0;
      editor.fullmove = 1;
      editor.fenDraft = null;
      editor.source = null;
      editor.error = "";
    }
    render();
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
  if (action === "editor-clear") {
    state.editor.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    state.editor.rights = { K: false, Q: false, k: false, q: false };
    state.editor.ep = "";
    state.editor.halfmove = 0;
    state.editor.fullmove = 1;
    state.editor.source = null;
    state.editor.fenDraft = null;
    state.editor.error = "";
    return render();
  }
  if (action === "editor-reset") {
    state.editor.board = cloneBoard(new Chess(START_FEN).board());
    state.editor.turn = "w";
    state.editor.rights = { K: true, Q: true, k: true, q: true };
    state.editor.ep = "";
    state.editor.halfmove = 0;
    state.editor.fullmove = 1;
    state.editor.source = null;
    state.editor.fenDraft = null;
    state.editor.error = "";
    return render();
  }
  if (action === "analyze-position") return applyEditorPosition();
  if (action === "load-fen") {
    return loadEditorFen(document.querySelector("#editor-fen")?.value || "");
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
    cell.addEventListener("click", () => {
      if (state.suppressNextClick) {
        state.suppressNextClick = false;
        return;
      }
      if (state.modal === "editor") handleEditorSquare(cell.dataset.square);
      else handleNormalSquare(cell.dataset.square);
    });
    cell.addEventListener("dragstart", (event) => {
      state.dragSource = cell.dataset.square;
      event.dataTransfer?.setData("text/plain", state.dragSource);
    });
    cell.addEventListener("dragover", (event) => event.preventDefault());
    cell.addEventListener("dragend", () => { state.dragSource = null; flushDeferredRender(); });
    cell.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !cell.querySelector(".piece")) return;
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
    cell.addEventListener("drop", (event) => {
      event.preventDefault();
      const from = state.dragSource || event.dataTransfer?.getData("text/plain");
      if (!from) return;
      finishSquareDrag(from, cell.dataset.square);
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
      state.editor.turn = button.dataset.turn;
      state.editor.fenDraft = null;
      render();
    });
  });

  rootElement.querySelectorAll("[data-right]").forEach((input) => {
    input.addEventListener("change", () => {
      state.editor.rights[input.dataset.right] = input.checked;
      state.editor.fenDraft = null;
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
  epInput?.addEventListener("input", () => {
    state.editor.ep = epInput.value.trim();
    state.editor.fenDraft = null;
  });
  const fenInput = rootElement.querySelector("#editor-fen");
  fenInput?.addEventListener("input", () => {
    state.editor.fenDraft = fenInput.value;
  });

  const depth = rootElement.querySelector("#depth-control");
  depth?.addEventListener("input", () => {
    rootElement.querySelector("#depth-value").value = depth.value;
    rootElement.querySelector("#depth-value").textContent = depth.value;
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

state.root = createNode(START_FEN);
state.current = state.root;
render();
registerPwa();
installKeyboardNavigation();
engine.start();
analyzeCurrent();
