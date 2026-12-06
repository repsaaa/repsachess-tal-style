import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  eraseEditorPiece,
  moveEditorPiece,
  placeEditorPiece,
  restoreEditorHistory,
  setEditorTurn
} from "../src/editor.js";

function editorFromFen(fen = new Chess().fen()) {
  const game = new Chess(fen);
  const fields = game.fen().split(" ");
  const rights = fields[2] || "-";
  return {
    board: game.board().map((row) => row.map((piece) => piece ? { type: piece.type, color: piece.color } : null)),
    turn: game.turn(),
    rights: { K: rights.includes("K"), Q: rights.includes("Q"), k: rights.includes("k"), q: rights.includes("q") },
    ep: fields[3] === "-" ? "" : fields[3],
    halfmove: Number(fields[4]),
    fullmove: Number(fields[5]),
    source: null,
    undo: [],
    redo: []
  };
}

function pieceAt(editor, square) {
  return editor.board[8 - Number(square[1])][square.charCodeAt(0) - 97];
}

test("setting a king relocates the existing king and clears both castling rights", () => {
  const editor = editorFromFen();
  assert.equal(placeEditorPiece(editor, "e4", { color: "w", type: "k" }), true);
  assert.equal(pieceAt(editor, "e1"), null);
  assert.deepEqual(pieceAt(editor, "e4"), { color: "w", type: "k" });
  assert.equal(editor.board.flat().filter((piece) => piece?.color === "w" && piece.type === "k").length, 1);
  assert.deepEqual([editor.rights.K, editor.rights.Q], [false, false]);
});

test("moving or erasing an original rook clears its matching castling right", () => {
  const editor = editorFromFen();
  moveEditorPiece(editor, "h1", "h2");
  assert.equal(editor.rights.K, false);
  assert.equal(editor.rights.Q, true);
  assert.equal(eraseEditorPiece(editor, "a8"), true);
  assert.equal(editor.rights.q, false);
});

test("undo and redo restore board placement and castling flags", () => {
  const editor = editorFromFen();
  moveEditorPiece(editor, "e1", "e2");
  assert.equal(pieceAt(editor, "e2")?.type, "k");
  assert.equal(editor.rights.K, false);
  assert.equal(restoreEditorHistory(editor, "undo"), true);
  assert.equal(pieceAt(editor, "e1")?.type, "k");
  assert.equal(editor.rights.K, true);
  assert.equal(restoreEditorHistory(editor, "redo"), true);
  assert.equal(pieceAt(editor, "e2")?.type, "k");
  assert.equal(editor.rights.K, false);
});

test("changing the side to move clears an incompatible en-passant square and undo restores it", () => {
  const editor = editorFromFen("4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1");
  assert.equal(setEditorTurn(editor, "w"), true);
  assert.equal(editor.ep, "");
  assert.equal(restoreEditorHistory(editor, "undo"), true);
  assert.equal(editor.turn, "b");
  assert.equal(editor.ep, "e3");
  assert.equal(restoreEditorHistory(editor, "redo"), true);
  assert.equal(editor.turn, "w");
  assert.equal(editor.ep, "");
  assert.equal(setEditorTurn(editor, "w"), false);
});

test("does not add duplicate no-op editor history for identical piece placement", () => {
  const editor = editorFromFen();
  assert.equal(placeEditorPiece(editor, "a2", { color: "w", type: "p" }), false);
  assert.equal(editor.undo.length, 0);
});
