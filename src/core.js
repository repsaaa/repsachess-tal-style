import { Chess } from "chess.js";

export const PIECE_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 });
export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const MAX_WDL_EXPECTED_SCORE_LOSS = 0.05;

export function scoreToNumber(candidate) {
  if (candidate?.mate === undefined || candidate.mate === null) return Number(candidate?.cp || 0);
  return candidate.mate > 0
    ? 100000 - candidate.mate * 100
    : -100000 - candidate.mate * 100;
}

export function formatEvaluation(candidate, sideToMove = "w") {
  if (!candidate) return "—";
  const perspective = sideToMove === "b" ? -1 : 1;
  if (candidate.mate !== undefined && candidate.mate !== null) {
    const mate = Number(candidate.mate) * perspective;
    return mate > 0 ? "M" + mate : "−M" + Math.abs(mate);
  }
  const cp = Number(candidate.cp || 0) * perspective;
  const pawns = (cp / 100).toFixed(2);
  return cp > 0 ? "+" + pawns : cp < 0 ? "−" + Math.abs(Number(pawns)).toFixed(2) : "0.00";
}

export function materialByColor(game, color) {
  return game.board().flat().reduce((total, piece) => {
    if (!piece || piece.color !== color) return total;
    return total + PIECE_VALUES[piece.type];
  }, 0);
}

export function materialDifference(game, color) {
  const opponent = color === "w" ? "b" : "w";
  return materialByColor(game, color) - materialByColor(game, opponent);
}

export function readPrincipalVariation(fen, pv, maxPlies = 10) {
  const game = new Chess(fen);
  const sans = [];
  for (const token of String(pv || "").split(/\s+/).slice(0, maxPlies)) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(token)) break;
    try {
      const move = game.move({
        from: token.slice(0, 2),
        to: token.slice(2, 4),
        promotion: token[4]?.toLowerCase()
      });
      if (!move) break;
      sans.push(move.san);
    } catch {
      break;
    }
  }
  return sans;
}

export function groupMoveHistory(path) {
  const groups = [];
  for (const node of path || []) {
    const fields = String(node?.parent?.fen || "").trim().split(/\s+/);
    const turn = fields[1];
    const moveNumber = Number(fields[5]);
    const color = node?.move?.color;
    if ((turn !== "w" && turn !== "b") || !Number.isInteger(moveNumber) || moveNumber < 1 || color !== turn) continue;

    let group = groups.at(-1);
    const colorKey = color === "w" ? "white" : "black";
    if (!group || group.moveNumber !== moveNumber || group[colorKey]) {
      group = {
        moveNumber,
        prefix: moveNumber + (color === "w" ? "." : "..."),
        white: null,
        black: null
      };
      groups.push(group);
    }
    group[colorKey] = node;
  }
  return groups;
}

export function inspectLine(fen, pv) {
  const game = new Chess(fen);
  const rootColor = game.turn();
  const before = materialDifference(game, rootColor);
  let checks = 0;
  let captures = 0;
  let promotions = 0;
  let firstMove = null;
  let parsedPlies = 0;

  for (const token of String(pv || "").split(/\s+/).slice(0, 8)) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(token)) break;
    try {
      const move = game.move({
        from: token.slice(0, 2),
        to: token.slice(2, 4),
        promotion: token[4]?.toLowerCase()
      });
      if (!move) break;
      if (parsedPlies === 0) firstMove = move;
      if (move.captured) captures += PIECE_VALUES[move.captured];
      if (move.promotion) promotions += 1;
      if (game.isCheck()) checks += 1;
      parsedPlies += 1;
    } catch {
      break;
    }
  }

  const after = materialDifference(game, rootColor);
  return {
    rootColor,
    firstMove,
    materialLoss: Math.max(0, before - after),
    checks,
    captures,
    promotions,
    parsedPlies,
    san: readPrincipalVariation(fen, pv)
  };
}

export function creativeScore(line) {
  const info = inspectLine(line.fen, line.pv);
  const sacrifice = Math.min(1, info.materialLoss / 3.5);
  const defenseDifficulty = Math.min(1, (info.checks * 0.34) + (info.captures * 0.1) + (info.parsedPlies >= 6 ? 0.2 : 0));
  const tactical = Math.min(1, (info.checks * 0.22) + (info.captures * 0.12) + (info.promotions * 0.55));
  const initiative = Math.min(1, (info.checks * 0.25) + (info.captures * 0.08) + (info.parsedPlies >= 6 ? 0.12 : 0));
  const nonObvious = line.isBest ? 0 : 1;
  const score = Math.round(
    sacrifice * 35 +
    defenseDifficulty * 25 +
    tactical * 20 +
    initiative * 15 +
    nonObvious * 5
  );
  return { score, info };
}

export function evaluationLoss(best, candidate) {
  if (!best || !candidate) return Infinity;
  if (best.mate !== undefined && best.mate !== null) {
    if (best.mate > 0) {
      if (candidate.mate === undefined || candidate.mate === null || candidate.mate <= 0) return Infinity;
      return Math.max(0, (candidate.mate - best.mate) * 100);
    }
    if (best.mate < 0 && candidate.mate !== undefined && candidate.mate !== null && candidate.mate < 0) {
      return Math.max(0, (Math.abs(best.mate) - Math.abs(candidate.mate)) * 100);
    }
    return 0;
  }
  if (candidate.mate !== undefined && candidate.mate !== null) {
    if (candidate.mate > 0) return 0;
    return Infinity;
  }
  return Math.max(0, Number(best.cp || 0) - Number(candidate.cp || 0));
}

export function evaluationSafetyLimit(best, maxLoss = 50) {
  const configuredLimit = Math.max(0, Number(maxLoss) || 0);
  return Math.abs(Number(best?.cp || 0)) <= 100 && (best?.mate === undefined || best?.mate === null)
    ? Math.min(configuredLimit, 35)
    : configuredLimit;
}

function expectedScore(wdl) {
  if (!Array.isArray(wdl) || wdl.length !== 3) return null;
  const [wins, draws, losses] = wdl.map(Number);
  const total = wins + draws + losses;
  if (!Number.isFinite(total) || total <= 0) return null;
  return (wins + draws / 2) / total;
}

export function wdlExpectedScoreLoss(best, candidate) {
  const bestExpectedScore = expectedScore(best?.wdl);
  const candidateExpectedScore = expectedScore(candidate?.wdl);
  if (bestExpectedScore === null || candidateExpectedScore === null) return null;
  return Math.max(0, bestExpectedScore - candidateExpectedScore);
}

export function isCandidateSafe(best, candidate, maxLoss = 50) {
  if (evaluationLoss(best, candidate) > evaluationSafetyLimit(best, maxLoss)) return false;
  const wdlLoss = wdlExpectedScoreLoss(best, candidate);
  return wdlLoss === null || wdlLoss <= MAX_WDL_EXPECTED_SCORE_LOSS + 1e-9;
}

export function chooseCreativeCandidate(candidates, maxLoss = 50) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const best = candidates.reduce((top, item) => scoreToNumber(item) > scoreToNumber(top) ? item : top, candidates[0]);
  if (best.mate !== undefined && best.mate !== null && best.mate < 0) return null;

  const eligible = candidates
    .filter((item) => item.uci && item.uci !== best.uci)
    .map((item) => {
      const loss = evaluationLoss(best, item);
      const creativity = creativeScore({ ...item, fen: best.fen, isBest: false });
      return { ...item, loss, creativity: creativity.score, signals: creativity.info };
    })
    .filter((item) => isCandidateSafe(best, item, maxLoss) && item.creativity >= 35 && hasCreativeEvidence(item.signals))
    .sort((a, b) => b.creativity - a.creativity || a.loss - b.loss);

  return eligible[0] || null;
}

export function validateCreativeCandidate(candidates, candidateUci, maxLoss = 50) {
  if (!Array.isArray(candidates) || candidates.length === 0) return { best: null, creative: null };
  const best = candidates.reduce((top, item) => scoreToNumber(item) > scoreToNumber(top) ? item : top, candidates[0]);
  const creative = candidates.find((item) => item.uci === candidateUci) || null;
  if (!creative || creative.uci === best.uci || (best.mate !== undefined && best.mate !== null && best.mate < 0) ||
      !isCandidateSafe(best, creative, maxLoss)) {
    return { best, creative: null };
  }
  return { best, creative };
}

function hasCreativeEvidence(signals) {
  return signals.materialLoss >= 1 ||
    signals.promotions > 0 ||
    signals.checks >= 2 ||
    (signals.captures >= 2 && signals.parsedPlies >= 6);
}

export function positionFromEditor(board, turn, rights, ep = "-", halfmove = 0, fullmove = 1) {
  const rows = board.map((row) => {
    let empty = 0;
    let rowText = "";
    for (const piece of row) {
      if (!piece) {
        empty += 1;
      } else {
        if (empty) rowText += String(empty);
        empty = 0;
        rowText += piece.color === "w" ? piece.type.toUpperCase() : piece.type.toLowerCase();
      }
    }
    if (empty) rowText += String(empty);
    return rowText;
  });
  const castling = [
    rights.K ? "K" : "",
    rights.Q ? "Q" : "",
    rights.k ? "k" : "",
    rights.q ? "q" : ""
  ].join("") || "-";
  const halfmoveClock = Number.isInteger(Number(halfmove)) && Number(halfmove) >= 0 ? Number(halfmove) : 0;
  const fullmoveNumber = Number.isInteger(Number(fullmove)) && Number(fullmove) >= 1 ? Number(fullmove) : 1;
  return rows.join("/") + " " + turn + " " + castling + " " + (ep || "-") + " " + halfmoveClock + " " + fullmoveNumber;
}

function repetitionKey(fen) {
  return String(fen || "").trim().split(/\s+/).slice(0, 4).join(" ");
}

export function getPositionOutcome(game, historyFens = []) {
  if (game.isCheckmate()) return { type: "checkmate", winner: game.turn() === "w" ? "b" : "w" };
  if (game.isStalemate()) return { type: "stalemate" };
  if (game.isInsufficientMaterial()) return { type: "draw", reason: "insufficient-material" };
  const key = repetitionKey(game.fen());
  const occurrences = [game.fen(), ...historyFens].filter((fen) => repetitionKey(fen) === key).length;
  const halfmoveClock = Number(game.fen().trim().split(/\s+/)[4] || 0);

  // FIDE automatic draws: 75 moves without a pawn move/capture, or fivefold repetition.
  // Checkmate above takes precedence when it is delivered on the final move.
  if (halfmoveClock >= 150) return { type: "draw", reason: "seventy-five-move-rule" };
  if (occurrences >= 5) return { type: "draw", reason: "fivefold-repetition" };

  if (game.isDrawByFiftyMoves()) return { type: "claimable-draw", reason: "fifty-move-rule" };
  if (occurrences >= 3) return { type: "claimable-draw", reason: "threefold-repetition" };
  return null;
}

export function validatePositionFen(fen) {
  const game = new Chess(fen);
  const board = game.board();
  const kings = { w: 0, b: 0 };
  let opposingKingSquare = null;
  for (let rowIndex = 0; rowIndex < board.length; rowIndex += 1) {
    const row = board[rowIndex];
    for (let file = 0; file < row.length; file += 1) {
      const piece = row[file];
      if (piece?.type === "k") {
        kings[piece.color] += 1;
        if (piece.color !== game.turn()) opposingKingSquare = String.fromCharCode(97 + file) + String(8 - rowIndex);
      }
    }
  }
  if (kings.w !== 1 || kings.b !== 1) {
    throw new Error("На доске должен быть ровно один белый и один чёрный король.");
  }
  if (game.isAttacked(opposingKingSquare, game.turn())) {
    throw new Error("Позиция некорректна: король стороны, которая не ходит, находится под шахом.");
  }
  return game;
}
