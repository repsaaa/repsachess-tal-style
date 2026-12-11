import test from "node:test";
import assert from "node:assert/strict";
import { analysisWaitState, missingBestEvaluationText, shouldApplyEngineReadyProgress } from "../src/analysisStatus.js";
import { ANALYSIS_TARGET_DEPTH } from "../src/analysisConfig.js";

test("terminal errors and final incomplete results are reported as stopped, never as running", () => {
  for (const engineStatus of [
    "Ошибка движка · Worker упал",
    "Позиция не поддерживается движком",
    "Финальный рейтинг Stockfish несопоставим; полного предыдущего результата нет",
    "Не все дочерние оценки готовы; полного предыдущего результата нет",
    "Общий предел времени анализа достигнут до первого полного согласованного набора",
    "Поиск остановлен до первого полного согласованного результата"
  ]) {
    const state = analysisWaitState({ engineStatus });
    assert.ok(["error", "stopped"].includes(state.kind), engineStatus);
    assert.doesNotMatch(state.text, /продолжается|считаем позицию/i, engineStatus);
  }
  assert.equal(analysisWaitState({ result: { complete: true }, engineStatus: "Ошибка движка · Worker упал" }).kind, "error",
    "an error is visible even when the last coherent snapshot is retained");
  assert.equal(analysisWaitState({ result: { complete: false }, engineStatus: "Ошибка движка · Worker упал" }).kind, "error",
    "an error overrides a retained preliminary snapshot");
  assert.equal(analysisWaitState({ result: { complete: false, partial: true }, engineStatus: "Ошибка движка · Worker упал" }).kind, "error",
    "an error also overrides a retained partial preliminary snapshot");
  assert.equal(analysisWaitState({ engineStatus: "Позиция не поддерживается движком" }).kind, "error",
    "an unsupported position is reported as an error instead of a loading spinner");
});

test("terminal game outcomes and manual/background stops do not claim analysis continues", () => {
  assert.deepEqual(analysisWaitState({ engineStatus: "Мат · победа белых" }),
    { kind: "stopped", text: "Мат · победа белых" });
  assert.equal(analysisWaitState({ analysisPaused: true, engineStatus: "Остановлено" }).kind, "stopped");
  assert.equal(analysisWaitState({ backgroundPaused: true }).kind, "stopped");
});

test("only active preliminary snapshots and loading states show progress", () => {
  assert.equal(analysisWaitState({ result: { complete: false } }).kind, "progress");
  assert.equal(analysisWaitState({ engineStatus: "Загрузка Stockfish" }).kind, "loading");
  assert.equal(analysisWaitState({ result: { complete: true } }), null);
});

test("best evaluation placeholder follows the shared active analysis state", () => {
  for (const waitState of [
    analysisWaitState({ engineStatus: "Загрузка Stockfish" }),
    analysisWaitState({ result: { complete: false } })
  ]) {
    assert.equal(missingBestEvaluationText(waitState), "Оценка после хода: анализируется");
  }
});

test("terminal, error, timeout, incomplete and manual-stop states never claim a candidate is being searched", () => {
  const stoppedCases = [
    { engineStatus: "Мат · победа белых" },
    { engineStatus: "Ошибка движка · Worker упал" },
    { engineStatus: "Общий предел времени анализа достигнут до первого полного согласованного набора" },
    { engineStatus: "Поиск остановлен до первого полного согласованного результата" },
    { result: { complete: false, partial: true, reason: "incomplete-ranking" } },
    { analysisPaused: true, engineStatus: "Остановлено" }
  ];
  for (const input of stoppedCases) {
    const waitState = analysisWaitState(input);
    assert.notEqual(waitState.kind, "loading");
    assert.notEqual(waitState.kind, "progress");
    assert.doesNotMatch(missingBestEvaluationText(waitState), /анализируется/i);
  }
});

test("completed result has no pending best-evaluation placeholder", () => {
  const result = { complete: true, partial: false };
  const waitState = analysisWaitState({ result, engineStatus: "Анализ завершён" });
  assert.equal(waitState, null);
  assert.equal(missingBestEvaluationText(waitState), "Оценка после хода недоступна");
});

test("partial results report the configured depth target", () => {
  const targetDepth = new RegExp(ANALYSIS_TARGET_DEPTH + " ply");
  assert.match(analysisWaitState({ result: { partial: true, reason: "incomplete-multipv" } }).text, targetDepth);
  assert.match(analysisWaitState({ result: { partial: true, reason: "depth-limit" } }).text, targetDepth);
});

test("late Stockfish ready progress only updates the untouched startup state", () => {
  const ready = { ready: true, percent: 1 };
  assert.equal(shouldApplyEngineReadyProgress({ progress: ready, engineStatus: "Загрузка Stockfish" }), true);
  for (const input of [
    { engineStatus: "Мат · победа белых", analysisId: 1 },
    { engineStatus: "Пат · ничья", analysisId: 1 },
    { engineStatus: "Ошибка движка · Worker упал", analysisId: 1 },
    { engineStatus: "Остановлено", analysisId: 1 },
    { engineStatus: "Загрузка Stockfish", analysisId: 1 },
    { engineStatus: "Загрузка Stockfish", finalResult: { complete: true } },
    { engineStatus: "Загрузка Stockfish", progress: { ready: false } }
  ]) {
    assert.equal(shouldApplyEngineReadyProgress({ progress: ready, ...input }), false, JSON.stringify(input));
  }
});
