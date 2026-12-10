import { Chess } from "chess.js";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const MAX_WDL_EXPECTED_SCORE_LOSS = 0.05;

function isFiniteScore(value) {
  return (typeof value === "number" || typeof value === "string") &&
    !(typeof value === "string" && value.trim() === "") && Number.isFinite(Number(value));
}

function isIntegerScore(value) {
  return (typeof value === "number" || typeof value === "string") &&
    !(typeof value === "string" && value.trim() === "") && Number.isInteger(Number(value));
}


function formatScore(candidate, perspective) {
  if (!candidate) return "—";
  if (candidate.terminalOutcome?.type === "checkmate") {
    return "Мат · победа " + (candidate.terminalOutcome.winner === "w" ? "белых" : "чёрных");
  }
  if (candidate.terminalOutcome) {
    return candidate.terminalOutcome.type === "stalemate" ? "Пат · ничья" : "Ничья";
  }
  if (candidate.mate !== undefined && candidate.mate !== null) {
    const mate = Number(candidate.mate) * perspective;
    return mate > 0 ? "M" + mate : "−M" + Math.abs(mate);
  }
  if (!isFiniteScore(candidate.cp)) return "—";
  const cp = Number(candidate.cp) * perspective;
  const pawns = (cp / 100).toFixed(2);
  return cp > 0 ? "+" + pawns : cp < 0 ? "−" + Math.abs(Number(pawns)).toFixed(2) : "0.00";
}

/** Display a Stockfish score from White's perspective. UCI cp/mate are for the root side to move. */
export function formatWhitePerspectiveEvaluation(candidate, sideToMove = "w") {
  return formatScore(candidate, sideToMove === "b" ? -1 : 1);
}

/** Backwards-compatible alias; prefer the explicit perspective name in UI code. */
export const formatEvaluation = formatWhitePerspectiveEvaluation;

/** UCI candidate scores are already expressed for the side that is to move. */
export function formatSideToMoveEvaluation(candidate) {
  return formatScore(candidate, 1);
}

export function evaluationBarAnchor(boardFlipped) {
  return boardFlipped ? "top" : "bottom";
}

/** Convert root-side-to-move WDL to a White expected-score fill; null means WDL is absent. */
export function evaluationBarFill(candidate, sideToMove = "w") {
  if (candidate?.terminalOutcome?.type === "checkmate") return candidate.terminalOutcome.winner === "w" ? 96 : 4;
  if (candidate?.terminalOutcome) return 50;
  if (!Array.isArray(candidate?.wdl) || candidate.wdl.length !== 3) return null;
  const values = candidate.wdl.map(Number);
  if (values.some((value) => !Number.isFinite(value) || value < 0)) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return null;
  const [wins, draws] = values;
  const expectedForSideToMove = (wins + draws / 2) / total;
  const expectedForWhite = sideToMove === "b" ? 1 - expectedForSideToMove : expectedForSideToMove;
  return Math.max(4, Math.min(96, 4 + expectedForWhite * 92));
}


export function readPrincipalVariation(fen, pv, maxPlies = 80) {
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

export function positionAfterUci(fen, uci) {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(String(uci || ""))) {
    throw new Error("Некорректный UCI-ход.");
  }
  const game = new Chess(fen);
  const move = game.move({
    from: uci.slice(0, 2).toLowerCase(),
    to: uci.slice(2, 4).toLowerCase(),
    promotion: uci[4]?.toLowerCase()
  });
  if (!move) throw new Error("UCI-ход не подходит к этой позиции.");
  return game.fen();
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


function hasValidScore(line) {
  if (line?.mate !== undefined && line.mate !== null) {
    return line.cp == null && isIntegerScore(line.mate);
  }
  return line?.mate == null && isFiniteScore(line?.cp);
}

export function isValidStockfishLine(positionFen, line, positionId = null) {
  try {
  if (!hasValidScore(line) || line.bound != null || !/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(line.uci || "")) return false;
  if (!Number.isInteger(Number(line.depth)) || Number(line.depth) < 1 ||
      !Number.isInteger(Number(line.multipv)) || Number(line.multipv) < 1 || typeof line.pv !== "string") return false;
  if (line.wdl != null && (!Array.isArray(line.wdl) || line.wdl.length !== 3 ||
      line.wdl.some((value) => !Number.isFinite(Number(value)) || Number(value) < 0) ||
      line.wdl.reduce((total, value) => total + Number(value), 0) <= 0)) return false;
  if (positionFen) {
    const fenId = canonicalPositionId(positionFen);
    if (positionId && positionId !== fenId) return false;
    if (line.fen && canonicalPositionId(line.fen) !== fenId) return false;
    if (line.positionId && line.positionId !== fenId) return false;
    const tokens = String(line.pv || "").trim().split(/\s+/).filter(Boolean);
    if (!tokens.length || tokens[0].toLowerCase() !== line.uci.toLowerCase()) return false;
    const game = new Chess(positionFen);
    for (const token of tokens) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(token)) return false;
      const move = game.move({
        from: token.slice(0, 2).toLowerCase(),
        to: token.slice(2, 4).toLowerCase(),
        promotion: token[4]?.toLowerCase()
      });
      if (!move || move.lan !== token.toLowerCase()) return false;
    }
  }
  return true;
  } catch {
    return false;
  }
}

export function isValidMultiPvPrefix(lines, expectedPvs, positionId = null, positionFen = null) {
  if (!Array.isArray(lines) || !Number.isInteger(expectedPvs) || expectedPvs < 1 ||
      lines.length < 1 || lines.length > expectedPvs) return false;
  const depth = Number(lines[0]?.depth);
  if (!Number.isInteger(depth) || depth < 1) return false;
  let snapshotFen = positionFen || lines.find((line) => line?.fen)?.fen || null;
  let snapshotId = positionId || (snapshotFen ? canonicalPositionId(snapshotFen) : null);
  if (snapshotFen && snapshotId !== canonicalPositionId(snapshotFen)) return false;
  const generations = new Set(lines.map((line) => line?.snapshotGeneration).filter((value) => value != null));
  const taggedRows = lines.filter((line) => line?.snapshotGeneration != null).length;
  if (generations.size > 1 || (taggedRows > 0 && taggedRows !== lines.length)) return false;
  return lines.every((line, index) => {
    if (!line || line.multipv !== index + 1 || line.depth !== depth || line.bound != null ||
        !line.uci || typeof line.pv !== "string") return false;
    if (line.positionId && snapshotId && line.positionId !== snapshotId) return false;
    if (line.fen) {
      const lineId = canonicalPositionId(line.fen);
      if (snapshotId && lineId !== snapshotId) return false;
      if (!snapshotId) snapshotId = lineId;
      snapshotFen ||= line.fen;
    }
    return isValidStockfishLine(snapshotFen, line, snapshotId);
  });
}

/** UCI scores and WDL are expressed from the side-to-move perspective. */
export function isOrderedMultiPvPrefix(lines) {
  if (!Array.isArray(lines) || lines.length < 2) return Array.isArray(lines);
  const wdlScore = (line) => {
    if (!Array.isArray(line?.wdl) || line.wdl.length !== 3) return null;
    const [wins, draws, losses] = line.wdl.map(Number);
    const total = wins + draws + losses;
    return total > 0 && [wins, draws, losses].every((value) => Number.isFinite(value) && value >= 0)
      ? (wins + draws / 2) / total : null;
  };
  for (let index = 1; index < lines.length; index += 1) {
    const better = lines[index - 1];
    const worse = lines[index];
    if (better.mate == null && worse.mate == null && isFiniteScore(better.cp) && isFiniteScore(worse.cp)) {
      if (Number(better.cp) + 2 < Number(worse.cp)) return false;
      continue;
    }
    if (better.mate != null && worse.mate != null && isIntegerScore(better.mate) && isIntegerScore(worse.mate)) {
      // Positive mate: shorter is better. Negative mate: longer resistance is better.
      const rank = (mate) => mate > 0 ? 100000 - mate : mate < 0 ? -100000 - mate : 0;
      if (rank(Number(better.mate)) + 1 < rank(Number(worse.mate))) return false;
      continue;
    }
    const betterWdl = wdlScore(better);
    const worseWdl = wdlScore(worse);
    if (betterWdl !== null && worseWdl !== null && betterWdl + 0.005 < worseWdl) return false;
  }
  return true;
}

export function isCompleteMultiPvSnapshot(lines, expectedPvs, positionId = null, positionFen = null) {
  return Array.isArray(lines) && Number.isInteger(expectedPvs) && lines.length === expectedPvs &&
    isValidMultiPvPrefix(lines, expectedPvs, positionId, positionFen);
}

export function evaluationLoss(best, candidate) {
  if (!best || !candidate) return Infinity;
  if (best.mate != null || candidate.mate != null ||
      !isFiniteScore(best.cp) || !isFiniteScore(candidate.cp)) return Infinity;
  return Math.max(0, Number(best.cp) - Number(candidate.cp));
}

export function formatEvaluationDelta(best, candidate, sideToMove = "w") {
  if (!best || !candidate) return "—";
  if (best.mate != null || candidate.mate != null) {
    return formatEvaluation(best, sideToMove) + " → " + formatEvaluation(candidate, sideToMove);
  }
  const loss = evaluationLoss(best, candidate);
  if (!Number.isFinite(loss)) return "—";
  return loss === 0 ? "0.00" : "−" + (loss / 100).toFixed(2);
}

export function evaluationSafetyLimit(best, maxLoss = 50) {
  return Math.min(50, Math.max(0, Number(maxLoss) || 0));
}

/** For cp/cp PV2, use the configured pawn threshold only. Mate scores keep outcome checks. */
export function isSecondMoveWithinThreshold(best, second, maxLoss = 50) {
  if (!best || !second || best.bound != null || second.bound != null) return false;
  if (best.mate != null || second.mate != null) return isCandidateSafe(best, second, maxLoss);
  if (!isFiniteScore(best.cp) || !isFiniteScore(second.cp)) return false;
  return evaluationLoss(best, second) <= evaluationSafetyLimit(best, maxLoss);
}

function expectedScore(wdl) {
  if (!Array.isArray(wdl) || wdl.length !== 3) return null;
  const values = wdl.map(Number);
  if (values.some((value) => !Number.isFinite(value) || value < 0)) return null;
  const [wins, draws, losses] = values;
  const total = wins + draws + losses;
  if (total <= 0) return null;
  return (wins + draws / 2) / total;
}

export function wdlExpectedScoreLoss(best, candidate) {
  const bestExpectedScore = expectedScore(best?.wdl);
  const candidateExpectedScore = expectedScore(candidate?.wdl);
  if (bestExpectedScore === null || candidateExpectedScore === null) return null;
  return Math.max(0, bestExpectedScore - candidateExpectedScore);
}

export function isCandidateSafe(best, candidate, maxLoss = 50) {
  if (best?.bound || candidate?.bound) return false;
  const bestIsMate = best?.mate != null;
  const candidateIsMate = candidate?.mate != null;
  const wdlLoss = wdlExpectedScoreLoss(best, candidate);
  const wdlSafe = wdlLoss !== null && wdlLoss <= MAX_WDL_EXPECTED_SCORE_LOSS + 1e-9;

  if (!bestIsMate && !candidateIsMate) {
    if (evaluationLoss(best, candidate) > evaluationSafetyLimit(best, maxLoss)) return false;
    return wdlLoss === null || wdlSafe;
  }

  // A mate score has no centipawn equivalent. Use the actual forced outcome
  // when both lines report mate; for mixed mate/cp scores require comparable
  // WDL from both lines or refuse to recommend the alternative.
  if (bestIsMate && candidateIsMate) {
    if (best.mate > 0 && candidate.mate < 0) return false;
    if (best.mate < 0 && candidate.mate < 0 && Math.abs(candidate.mate) < Math.abs(best.mate)) return false;
    return wdlLoss === null || wdlSafe;
  }
  if (candidateIsMate && candidate.mate < 0) return false;
  return wdlLoss !== null && wdlSafe;
}

/** Selects the lowest-ranked still-safe Stockfish alternative from #3 onward. */
export function selectStockfishAlternative(lines, { expectedPvs, positionId, fen, maxLoss = 50 } = {}) {
  const count = expectedPvs ?? lines?.length;
  if (!isCompleteMultiPvSnapshot(lines, count, positionId, fen) || !isOrderedMultiPvPrefix(lines) || count < 3) return null;
  const baseline = lines[0];
  const candidates = lines.slice(2).filter((line) => isCandidateSafe(baseline, line, maxLoss));
  const candidate = candidates.at(-1);
  return candidate ? { ...candidate, loss: evaluationLoss(baseline, candidate) } : null;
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

/** Return only outcomes that are already determined by the position itself.
 * Claimable draws are deliberately excluded; no score or PV is synthesized. */
export function getTerminalPositionOutcome(fenOrGame, historyFens = []) {
  try {
    const game = fenOrGame instanceof Chess ? fenOrGame : new Chess(fenOrGame);
    const outcome = getPositionOutcome(game, historyFens);
    if (!outcome || outcome.type === "claimable-draw") return null;
    return outcome.winner === undefined && (outcome.type === "stalemate" || outcome.type === "draw")
      ? { ...outcome, winner: null } : outcome;
  } catch { return null; }
}

export function validatePositionFen(fen) {
  const fields = String(fen || "").trim().split(/\s+/);
  if (fields.length !== 6) throw new Error("Укажите FEN полностью: расстановка, очередь хода, рокировка, взятие на проходе и счётчики.");
  if (!/^\d+$/.test(fields[4]) || !/^\d+$/.test(fields[5]) || Number(fields[5]) < 1) {
    throw new Error("В FEN должны быть неотрицательный счётчик полуходов и номер хода от 1.");
  }
  let game;
  try {
    game = new Chess(fields.join(" "));
  } catch (error) {
    throw new Error("Некорректная FEN-позиция: " + (error.message || "проверьте запись и правила шахмат."));
  }
  const board = game.board();
  const kings = { w: 0, b: 0 };
  const pieceCounts = { w: 0, b: 0 };
  const pawnCounts = { w: 0, b: 0 };
  let opposingKingSquare = null;
  let whiteKingPosition = null;
  let blackKingPosition = null;
  for (let rowIndex = 0; rowIndex < board.length; rowIndex += 1) {
    const row = board[rowIndex];
    for (let file = 0; file < row.length; file += 1) {
      const piece = row[file];
      if (piece) {
        pieceCounts[piece.color] += 1;
        if (piece.type === "p") pawnCounts[piece.color] += 1;
        if (piece.type === "p" && (rowIndex === 0 || rowIndex === 7)) {
          throw new Error("Пешка не может находиться на первой или восьмой горизонтали без превращения.");
        }
      }
      if (piece?.type === "k") {
        kings[piece.color] += 1;
        if (piece.color === "w") whiteKingPosition = [file, 7 - rowIndex];
        else blackKingPosition = [file, 7 - rowIndex];
        if (piece.color !== game.turn()) opposingKingSquare = String.fromCharCode(97 + file) + String(8 - rowIndex);
      }
    }
  }
  if (kings.w !== 1 || kings.b !== 1) {
    throw new Error("На доске должен быть ровно один белый и один чёрный король.");
  }
  if (pieceCounts.w > 16 || pieceCounts.b > 16 || pawnCounts.w > 8 || pawnCounts.b > 8) {
    throw new Error("Позиция содержит невозможное количество фигур или пешек.");
  }
  if (Math.max(Math.abs(whiteKingPosition[0] - blackKingPosition[0]), Math.abs(whiteKingPosition[1] - blackKingPosition[1])) <= 1) {
    throw new Error("Короли не могут находиться на соседних клетках.");
  }
  if (game.isAttacked(opposingKingSquare, game.turn())) {
    throw new Error("Позиция некорректна: король стороны, которая не ходит, находится под шахом.");
  }
  const rights = fields[2] === "-" ? "" : fields[2];
  const castlingSquares = {
    K: ["e1", "h1", "w"], Q: ["e1", "a1", "w"],
    k: ["e8", "h8", "b"], q: ["e8", "a8", "b"]
  };
  for (const right of rights) {
    const [kingSquare, rookSquare, color] = castlingSquares[right] || [];
    if (!kingSquare || game.get(kingSquare)?.type !== "k" || game.get(kingSquare)?.color !== color ||
        game.get(rookSquare)?.type !== "r" || game.get(rookSquare)?.color !== color) {
      throw new Error("Право рокировки требует короля и ладью на исходных клетках.");
    }
  }
  const ep = fields[3];
  if (ep !== "-") {
    if (Number(fields[4]) !== 0) {
      throw new Error("После хода с взятием на проходе счётчик полуходов в FEN должен быть равен нулю.");
    }
    const [file, rankText] = ep;
    const rank = Number(rankText);
    const expectedRank = game.turn() === "b" ? 3 : 6;
    const pawnSquare = file + String(rank + (game.turn() === "b" ? 1 : -1));
    const startSquare = file + String(rank + (game.turn() === "b" ? -1 : 1));
    const justMovedColor = game.turn() === "b" ? "w" : "b";
    const pawn = game.get(pawnSquare);
    if (rank !== expectedRank || game.get(ep) || pawn?.type !== "p" || pawn.color !== justMovedColor || game.get(startSquare)) {
      throw new Error("Некорректное поле взятия на проходе в FEN.");
    }
  }
  return game;
}

export function canonicalPositionId(fen) {
  // Halfmove count can affect draw rules; fullmove count cannot affect the
  // position or engine result. Chess.js also normalizes non-capturable EP.
  return validatePositionFen(fen).fen().split(" ").slice(0, 5).join(" ");
}
