/** Describe whether the analysis UI should wait, show a result, or show a stopped state. */
export function analysisWaitState({ result = null, engineStatus = "", analysisPaused = false,
  backgroundPaused = false, targetDepth = 10 } = {}) {
  const status = String(engineStatus || "").trim();
  if (analysisPaused || backgroundPaused) return { kind: "stopped", text: status ||
    (backgroundPaused ? "Анализ приостановлен в фоне" : "Остановлено") };
  if (/^(мат|пат|ничья|можно заявить)/i.test(status)) return { kind: "stopped", text: status };
  if (/^(ошиб|не удалось|позиция не поддерживается движком|финальный рейтинг|не все дочерние оценки|общий предел времени|цель .*не достигнута|поиск остановлен|остановлено)/i.test(status) ||
      /полного предыдущего результата|полного согласованного результата нет|согласованн.*нет/i.test(status)) {
    return { kind: /^(ошиб|позиция не поддерживается движком)/i.test(status) ? "error" : "stopped", text: status };
  }
  if (result?.partial) {
    if (result.reason === "incomplete-ranking") return { kind: "stopped", text:
      "Целевой поиск выполнен, но полный набор дочерних оценок не собран · сохранён предыдущий согласованный результат" };
    if (result.reason === "incomplete-multipv") return { kind: "stopped", text:
      `Поиск достиг ${targetDepth} ply, но итоговый MultiPV неполон · сохранён последний согласованный результат` };
    return { kind: "stopped", text: `Цель глубины ${targetDepth} ply не достигнута · показан частичный результат` };
  }
  if (result?.complete === false) return { kind: "progress", text: "Предварительно · анализ продолжается" };
  if (result) return null;
  if (/загрузка/i.test(status)) return { kind: "loading", text: "Загружается Stockfish 19 Full" };
  return { kind: "loading", text: "Считаем позицию…" };
}

export function creativeRecommendationEmptyText(waitState, result = null) {
  if (waitState?.kind === "loading" || waitState?.kind === "progress") return "Ищем подходящий ход.";
  if (!waitState && result?.complete && !result.partial) return "Подходящего хода нет.";
  return waitState?.text || "Подходящий ход недоступен.";
}

export function missingBestEvaluationText(waitState) {
  if (waitState?.kind === "loading" || waitState?.kind === "progress") return "Оценка после хода: анализируется";
  return waitState?.text || "Оценка после хода недоступна";
}

export function shouldApplyEngineReadyProgress({ progress, engineStatus = "", analysisId = 0, finalResult = null } = {}) {
  return progress?.ready === true && !finalResult && Number(analysisId) === 0 && /^загрузка stockfish$/i.test(String(engineStatus).trim());
}
