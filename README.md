# repsachess

Локальный шахматный анализатор с интерактивной доской, редактором позиций и Stockfish 19 Lite. Основная логика работает в браузере и не отправляет позицию на сервер.

## Запуск

Требуется Node.js 20.19+.

~~~powershell
npm install
npm run dev
~~~

Для настольного режима разработки используйте npm run desktop:dev. Для сборки PWA выполните npm run build, затем npm run preview.

Сборки:

- Android APK: `npm run package:android` → `dist/repsachess-android.apk` (debug-подпись для локальной установки).
- Windows portable EXE: `npm run package:windows` → `dist/repsachess-windows.exe`. Интерфейс встроен в EXE, запуск идёт в отдельном окне установленного Edge или Chrome; локальный сервер слушает только `127.0.0.1`.
- Linux AppImage: `npm run package:linux` на Linux x64; сборка AppImage требует возможности создавать symlink.

Встроенный smoke-тест Windows EXE проверяет отдачу HTML, JavaScript и Stockfish WASM локальным сервером. APK прошёл проверку подписи, однако его запуск на устройстве или эмуляторе здесь не проверен.

## Возможности

- Легальные ходы, рокировка, взятие на проходе и превращение пешки.
- Board Editor с расстановкой фигур, очередью хода, FEN и правами рокировки.
- Навигация по ходам, альтернативные продолжения и переворот доски.
- Локальный Stockfish 19 Lite в WebAssembly с MultiPV.
- Творческая подсказка среди безопасных кандидатов в пределах настроенной потери оценки.
- Установка как PWA и работа офлайн после первого открытия.

Stockfish.js поставляется под GPL-3.0; уведомление и текст лицензии находятся в public/engine.

## Сборочные ограничения

Для iOS IPA и macOS DMG нужны macOS и Xcode; эти сборки не подготовлены. Захват экрана, распознавание позиции и прозрачное внешнее наложение ещё не реализованы. Анализ выполняется локально в Stockfish 19 Lite.

## iPhone и iPad

Отдельный IPA пока не собран: для него нужны macOS, Xcode и подпись Apple. На iPhone приложение можно установить как веб-приложение: откройте https://repsaaa.github.io/repsachess-tal-style/ в Safari, нажмите «Поделиться» → «На экран Домой» и включите «Открывать как веб-приложение». После первой загрузки доска и Stockfish работают локально; сервер не получает шахматную позицию.

GitHub Pages сборка использует npm run build:pages и отдельную базу /repsachess-tal-style/.

Проверочный сводный файл исходников можно пересобрать командой npm run bundle:review; результат сохраняется в review/repsachess-code-review.md.

## Проверки

~~~powershell
npm test
npm run test:engine
npm run test:web
npm run build
~~~
