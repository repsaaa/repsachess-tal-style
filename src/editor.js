const RIGHTS_FOR_ROOK_SQUARE = Object.freeze({ h1: "K", a1: "Q", h8: "k", a8: "q" });

export function cloneEditorSnapshot(editor) {
  return {
    board: editor.board.map((row) => row.map((piece) => piece ? { ...piece } : null)),
    turn: editor.turn,
    rights: { ...editor.rights },
    ep: editor.ep,
    halfmove: editor.halfmove,
    fullmove: editor.fullmove,
    fenDraft: editor.fenDraft,
    error: ""
  };
}

export function rememberEditorChange(editor) {
  editor.undo ??= [];
  editor.redo ??= [];
  editor.undo.push(cloneEditorSnapshot(editor));
  if (editor.undo.length > 100) editor.undo.shift();
  editor.redo.length = 0;
}

export function restoreEditorHistory(editor, direction) {
  const from = direction === "undo" ? "undo" : "redo";
  const to = direction === "undo" ? "redo" : "undo";
  if (!editor[from]?.length) return false;
  editor[to].push(cloneEditorSnapshot(editor));
  const snapshot = editor[from].pop();
  Object.assign(editor, snapshot);
  editor.source = null;
  editor.fenDraft = null;
  editor.error = "";
  return true;
}

export function setEditorTurn(editor, turn) {
  if (turn !== "w" && turn !== "b") throw new Error("Очередь хода должна быть w или b.");
  if (editor.turn === turn) return false;
  rememberEditorChange(editor);
  editor.turn = turn;
  editor.ep = "";
  editor.fenDraft = null;
  editor.source = null;
  return true;
}

function squareCoordinates(square) {
  if (!/^[a-h][1-8]$/.test(square)) throw new Error("Некорректная клетка доски.");
  return { row: 8 - Number(square[1]), file: square.charCodeAt(0) - 97 };
}

function clearPieceRights(editor, piece, square) {
  if (!piece) return;
  if (piece.type === "k") {
    for (const right of piece.color === "w" ? ["K", "Q"] : ["k", "q"]) editor.rights[right] = false;
  }
  if (piece.type === "r" && RIGHTS_FOR_ROOK_SQUARE[square]) editor.rights[RIGHTS_FOR_ROOK_SQUARE[square]] = false;
}

function resetEditorMetadata(editor) {
  editor.ep = "";
  editor.halfmove = 0;
  editor.fullmove = 1;
  editor.fenDraft = null;
  editor.error = "";
  editor.previewId = (editor.previewId || 0) + 1;
}

export function eraseEditorPiece(editor, square) {
  const { row, file } = squareCoordinates(square);
  const current = editor.board[row][file];
  if (!current) return false;
  rememberEditorChange(editor);
  clearPieceRights(editor, current, square);
  editor.board[row][file] = null;
  editor.source = null;
  resetEditorMetadata(editor);
  return true;
}

export function placeEditorPiece(editor, square, piece) {
  const { row, file } = squareCoordinates(square);
  if (!piece || !["w", "b"].includes(piece.color) || !"pnbrqk".includes(piece.type)) {
    throw new Error("Выбрана неизвестная шахматная фигура.");
  }
  const existing = editor.board[row][file];
  if (existing?.color === piece.color && existing?.type === piece.type &&
      (piece.type !== "k" || editor.board.flat().filter((item) => item?.color === piece.color && item.type === "k").length === 1)) {
    return false;
  }
  rememberEditorChange(editor);
  clearPieceRights(editor, existing, square);
  if (piece.type === "k") {
    for (let r = 0; r < 8; r += 1) {
      for (let f = 0; f < 8; f += 1) {
        const found = editor.board[r][f];
        if (found?.type === "k" && found.color === piece.color) {
          clearPieceRights(editor, found, String.fromCharCode(97 + f) + String(8 - r));
          editor.board[r][f] = null;
        }
      }
    }
  }
  editor.board[row][file] = { type: piece.type, color: piece.color };
  editor.source = null;
  resetEditorMetadata(editor);
  return true;
}

export function moveEditorPiece(editor, from, to) {
  const source = squareCoordinates(from);
  const target = squareCoordinates(to);
  const piece = editor.board[source.row][source.file];
  if (!piece || from === to) return false;
  rememberEditorChange(editor);
  clearPieceRights(editor, piece, from);
  clearPieceRights(editor, editor.board[target.row][target.file], to);
  editor.board[target.row][target.file] = piece;
  editor.board[source.row][source.file] = null;
  editor.source = null;
  resetEditorMetadata(editor);
  return true;
}
