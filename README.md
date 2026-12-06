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

- Android APK: `npm run package:android` → `dist/repsachess-android-v0.1.3.apk`. При наличии локального файла `tools/signing/release-signing.local.json` собирается подписанная, недебажная release-версия; без него — debug APK для разработки. Подпись не гарантирует, что Chrome или Play Protect перестанут предупреждать о загрузке APK с сайта.
- Windows: portable EXE временно снят с распространения после обнаружения `Trojan:Win32/Wacatac.B!ml` в сборке v0.1.1. Не скачивайте и не восстанавливайте старый v0.1.1 EXE; пока используйте веб-версию в Edge/Chrome.
- Linux AppImage: GitHub Actions собирает `repsachess-linux.AppImage` для релиза на Linux x64. Локально `npm run package:linux` запускается на Linux x64; сборка требует возможности создавать symlink.

APK проходит локальное сканирование Microsoft Defender и проверку подписи, однако запуск на физическом Android-устройстве здесь не проверен. Для установки без sideload используйте PWA в Chrome. Windows EXE отключён до проверки новой упаковки.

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

**Установка на iPhone/iPad:** откройте [repsachess в Safari](https://repsaaa.github.io/repsachess-tal-style/), нажмите **Поделиться → На экран Домой → Добавить**. Приложение появится на домашнем экране и после первой загрузки сможет работать офлайн; шахматная позиция остаётся на устройстве.

Это веб-приложение PWA, а не файл IPA из App Store. Нативный IPA требует macOS, Xcode и подписи Apple; в доступном Windows-окружении он не собран.

GitHub Pages сборка использует npm run build:pages и отдельную базу /repsachess-tal-style/.

## Проверки

~~~powershell
npm test
npm run test:engine
npm run test:web
npm run build
~~~
