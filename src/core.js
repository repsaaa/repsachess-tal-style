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

export function evaluationBarAnchor(boardFlipped) {
  return boardFlipped ? "top" : "bottom";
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

export function inspectLine(fen, pv, maxPlies = 80) {
  const game = new Chess(fen);
  const rootColor = game.turn();
  const before = materialDifference(game, rootColor);
  let checks = 0;
  let captures = 0;
  let rootChecks = 0;
  let opponentChecks = 0;
  let rootCaptures = 0;
  let opponentCaptures = 0;
  let promotions = 0;
  let rootPromotions = 0;
  let opponentPromotions = 0;
  let firstMove = null;
  let parsedPlies = 0;
  let offeredSacrifice = null;
  let acceptedSacrifice = false;
  let sacrificeRecovered = false;

  const tokens = String(pv || "").trim().split(/\s+/).filter(Boolean).slice(0, Math.max(0, maxPlies));
  for (const token of tokens) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(token)) break;
    try {
      const move = game.move({
        from: token.slice(0, 2),
        to: token.slice(2, 4),
        promotion: token[4]?.toLowerCase()
      });
      if (!move) break;
      if (parsedPlies === 0) {
        firstMove = move;
        if (!move.captured) {
          const movedPiece = game.get(move.to);
          const legalTakes = game.moves({ verbose: true }).filter((reply) => reply.color !== rootColor && reply.to === move.to && reply.captured);
          if (movedPiece && legalTakes.length) {
            offeredSacrifice = {
              square: move.to,
              piece: movedPiece.type,
              value: PIECE_VALUES[movedPiece.type],
              capturable: true
            };
          }
        }
      } else if (parsedPlies === 1 && offeredSacrifice && move.color !== rootColor && move.to === offeredSacrifice.square && move.captured) {
        acceptedSacrifice = true;
      } else if (offeredSacrifice && acceptedSacrifice && move.color === rootColor && move.to === offeredSacrifice.square && move.captured) {
        sacrificeRecovered = true;
      }
      if (move.captured) {
        captures += PIECE_VALUES[move.captured];
        if (move.color === rootColor) rootCaptures += PIECE_VALUES[move.captured];
        else opponentCaptures += PIECE_VALUES[move.captured];
      }
      if (move.promotion) {
        promotions += 1;
        if (move.color === rootColor) {
          if (parsedPlies < 8) rootPromotions += 1;
        } else {
          opponentPromotions += 1;
        }
      }
      if (game.isCheck()) {
        checks += 1;
        if (move.color === rootColor) {
          if (parsedPlies < 8) rootChecks += 1;
        } else {
          opponentChecks += 1;
        }
      }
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
    rootChecks,
    opponentChecks,
    rootCaptures,
    opponentCaptures,
    offeredSacrifice,
    acceptedSacrifice,
    sacrificeRecovered,
    promotions,
    rootPromotions,
    opponentPromotions,
    parsedPlies,
    san: readPrincipalVariation(fen, pv)
  };
}

export function creativeScore(line) {
  const info = inspectLine(line.fen, line.pv);
  const soundSacrifice = info.offeredSacrifice && info.materialLoss >= 1 && !info.sacrificeRecovered;
  const sacrifice = soundSacrifice
    ? Math.min(1, info.offeredSacrifice.value / 5)
    : 0;
  // Reply difficulty requires a separate opponent-rooted engine search. Until that is available,
  // keep this signal neutral instead of inferring it from check count or PV length.
  const defenseDifficulty = Math.max(0, Math.min(1, Number(line.defenseDifficulty) || 0));
  const tactical = Math.min(1, (info.rootChecks * 0.5) + (info.rootPromotions * 0.55));
  const initiative = Math.min(1, (info.rootChecks * 0.5) + (soundSacrifice ? 0.2 : 0));
  const nonObvious = Math.max(0, Math.min(1, Number(line.nonObviousness) || 0));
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
  if (best?.bound || candidate?.bound) return false;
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

function hasCreativeEvidence(signals) {
  return (signals.offeredSacrifice?.capturable && signals.materialLoss >= 1 && !signals.sacrificeRecovered) ||
    signals.rootPromotions > 0 ||
    signals.rootChecks >= 2;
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
