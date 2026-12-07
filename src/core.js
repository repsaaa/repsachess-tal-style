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


export function formatEvaluation(candidate, sideToMove = "w") {
  if (!candidate) return "—";
  const perspective = sideToMove === "b" ? -1 : 1;
  if (candidate.mate !== undefined && candidate.mate !== null) {
    const mate = Number(candidate.mate) * perspective;
    return mate > 0 ? "M" + mate : "−M" + Math.abs(mate);
  }
  if (!isFiniteScore(candidate.cp)) return "—";
  const cp = Number(candidate.cp) * perspective;
  const pawns = (cp / 100).toFixed(2);
  return cp > 0 ? "+" + pawns : cp < 0 ? "−" + Math.abs(Number(pawns)).toFixed(2) : "0.00";
}

export function evaluationBarAnchor(boardFlipped) {
  return boardFlipped ? "top" : "bottom";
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

export function isCompleteMultiPvSnapshot(lines, expectedPvs, positionId = null, positionFen = null) {
  if (!Array.isArray(lines) || !Number.isInteger(expectedPvs) || expectedPvs < 1 ||
      lines.length !== expectedPvs) return false;
  const depth = Number(lines[0]?.depth);
  if (!Number.isInteger(depth) || depth < 1) return false;
  let snapshotFen = positionFen || lines.find((line) => line?.fen)?.fen || null;
  let snapshotId = positionId || (snapshotFen ? canonicalPositionId(snapshotFen) : null);
  if (snapshotFen && snapshotId !== canonicalPositionId(snapshotFen)) return false;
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

/**
 * Selects the highest Stockfish-ranked safe alternative from one complete,
 * same-position, same-depth MultiPV snapshot. This intentionally uses no
 * tactical or stylistic classification.
 */
export function selectStockfishAlternative(lines, { expectedPvs, positionId, fen, maxLoss = 50 } = {}) {
  const count = expectedPvs ?? lines?.length;
  if (!isCompleteMultiPvSnapshot(lines, count, positionId, fen) || count < 3) return null;
  const baseline = lines[0];
  const candidates = lines.slice(2).filter((line) => isCandidateSafe(baseline, line, maxLoss));
  const candidate = candidates[0];
  return candidate ? { ...candidate, loss: evaluationLoss(baseline, candidate) } : null;
}

const MATERIAL_VALUE = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 });

function slidingAttacks(board, color) {
  const rays = [];
  const directions = {
    b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
    r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
    q: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]
  };
  for (let row = 0; row < 8; row += 1) {
    for (let file = 0; file < 8; file += 1) {
      const piece = board[row][file];
      if (!piece || piece.color !== color || !directions[piece.type]) continue;
      for (const [dr, df] of directions[piece.type]) {
        let r = row + dr;
        let f = file + df;
        while (r >= 0 && r < 8 && f >= 0 && f < 8) {
          const target = board[r][f];
          if (target) {
            if (target.color !== color && (target.type === "k" || target.type === "q" || target.type === "r" || target.type === "b")) {
              const square = (rank, col) => String.fromCharCode(97 + col) + String(8 - rank);
              rays.push({ source: square(row, file), target: square(r, f), targetType: target.type });
            }
            break;
          }
          r += dr;
          f += df;
        }
      }
    }
  }
  return rays;
}

/** Explains a PV pattern; this never changes Stockfish's score or safety decision. */
export function classifyStockfishIdea(fen, candidate) {
  if (!fen || !candidate?.pv) return null;
  try {
    const game = new Chess(fen);
    const color = game.turn();
    const before = game.board();
    const tokens = String(candidate.pv).trim().split(/\s+/).filter(Boolean);
    if (tokens.length < 2) return null;
    const first = game.move({ from: tokens[0].slice(0, 2), to: tokens[0].slice(2, 4), promotion: tokens[0][4]?.toLowerCase() });
    if (!first) return null;
    const movedPiece = game.get(first.to);
    if (!movedPiece) return null;
    const afterFirst = game.board();

    // Conservative proof: the line explicitly accepts a moved piece and the
    // exchange gives up more material than the first move won.
    const reply = game.move({ from: tokens[1].slice(0, 2), to: tokens[1].slice(2, 4), promotion: tokens[1][4]?.toLowerCase() });
    if (reply && reply.to === first.to && reply.captured &&
        MATERIAL_VALUE[reply.captured] > (MATERIAL_VALUE[first.captured] || 0)) {
      return { type: "sacrifice-in-pv", label: "Жертва в PV", plies: 2 };
    }

    if (first.captured || first.san.includes("+") || first.san.includes("#")) return null;
    const beforeRays = new Set(slidingAttacks(before, color).map((ray) => ray.source + ":" + ray.target));
    const opened = slidingAttacks(afterFirst, color).filter((ray) => !beforeRays.has(ray.source + ":" + ray.target));
    if (!opened.length) return null;

    for (let index = 2; index < tokens.length; index += 1) {
      const token = tokens[index];
      const move = game.move({ from: token.slice(0, 2), to: token.slice(2, 4), promotion: token[4]?.toLowerCase() });
      if (!move) break;
      if (move.color !== color || !move.captured) continue;
      if (opened.some((ray) => ray.source === move.from && ray.target === move.to)) {
        return { type: "preparatory-line", label: "Подготовка линии для взятия по PV", plies: index + 1 };
      }
    }
    return null;
  } catch {
    return null;
  }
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
