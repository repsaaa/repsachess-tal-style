import test from "node:test";
import assert from "node:assert/strict";
import { analysisWaitState } from "../src/analysisStatus.js";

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
