import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Board Editor is built from board controls and has no FEN import or copy workflow", async () => {
  const [main, editor] = await Promise.all([read("../src/main.js"), read("../src/editor.js")]);
  const markup = main.slice(main.indexOf("function editorMarkup()"), main.indexOf("function settingsMarkup()"));
  assert.doesNotMatch(markup, /editor-fen|load-fen|copy-fen|Загрузить FEN|Копировать FEN/);
  assert.doesNotMatch(editor, /fenDraft|FEN/);
  assert.match(main, /data-action="import-fen"/, "main Analysis Board keeps its independent FEN entry point");
  assert.match(main, /data-action="apply-fen"/, "Analysis Board FEN modal applies an imported position");
  assert.match(main, /validatePositionFen\(text\)/, "FEN is validated before replacing the current position");
  assert.match(main, /id="analysis-fen-input"/, "FEN entry remains separate from the Board Editor");
  assert.match(markup, /data-action="analyze-position"/, "the edited board can still be applied");
  assert.doesNotMatch(markup, /history-panel|recommendation-card|recommendation-line|arrow-overlay|editor-preview-toggle|Предпросмотр анализа/,
    "the editor contains no history, recommendations, PV hints, arrows, or engine-preview control");
  assert.doesNotMatch(main, /scheduleEditorPreview|editorPreviewTimer/, "draft edits cannot schedule a Stockfish search");
  assert.match(main, /state\.root = createNode\(game\.fen\(\)\);[\s\S]*?renderThenAnalyze\(\{ force: true \}\)/,
    "Apply validates the assembled FEN and starts the normal single search");
  assert.match(main, /function createNode\(fen, parent = null, move = null\)\s*\{[^}]*postMoveEvaluation:\s*null/s,
    "a newly applied editor position starts a fresh root without inherited child-position evaluation");
  assert.match(main, /if \(action === "reset-board"\)[\s\S]*?state\.root = createNode\(START_FEN\);[\s\S]*?state\.current = state\.root/s,
    "starting a new game creates a new forecast-free root");
});

test("Android fits content below system bars and does not add a second WebView inset", async () => {
  const [activity, css] = await Promise.all([
    read("../android/app/src/main/java/com/repsachess/app/MainActivity.java"),
    read("../src/style.css")
  ]);
  assert.match(activity, /setDecorFitsSystemWindows\(true\)/);
  assert.doesNotMatch(activity, /setOnApplyWindowInsetsListener|setPadding\(systemBars/);
  assert.match(css, /\.editor-screen\s*\{[^}]*inset:\s*env\(safe-area-inset-top\) 0 0/s);
  assert.match(css, /\.editor-topbar\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;[^}]*z-index:\s*20/s);
  assert.match(css, /\.editor-topbar \.icon-button, \.editor-topbar \.primary-button\s*\{[^}]*min-height:\s*44px/s);
});
