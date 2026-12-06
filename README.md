# repsachess

Локальный шахматный анализатор с интерактивной доской, редактором позиций и Stockfish 19. На устройствах с достаточной памятью выбирается полная однопоточная нейросетевая сборка; при нехватке ресурсов или ошибке запуска используется Stockfish 19 Lite. Позиция не отправляется на сервер.

## Скачать

- [Последний релиз Android и Linux](https://github.com/repsaaa/repsachess-tal-style/releases/latest) — APK и AppImage, когда они доступны.
- [Windows в Edge или Chrome](https://repsaaa.github.io/repsachess-tal-style/) — установить PWA через меню браузера; EXE снят с распространения после предупреждения Defender.
- [iPhone и iPad в Safari](https://repsaaa.github.io/repsachess-tal-style/) — «Поделиться» → «На экран Домой»; для этой версии доступна PWA, IPA не собран.

## Запуск

Требуется Node.js 20.19+.

~~~powershell
npm install
npm run dev
~~~

Для настольного режима разработки используйте npm run desktop:dev. Для сборки PWA выполните npm run build, затем npm run preview.

Сборки:

- Android APK: `npm run package:android` → `dist/repsachess-android-v0.1.5.apk`. При наличии локального файла `tools/signing/release-signing.local.json` собирается подписанная, недебажная release-версия; без него — debug APK для разработки. Подпись не гарантирует, что Chrome или Play Protect перестанут предупреждать о загрузке APK с сайта.
- Windows: portable EXE временно снят с распространения после обнаружения `Trojan:Win32/Wacatac.B!ml` в сборке v0.1.1. Не скачивайте и не восстанавливайте старый v0.1.1 EXE; пока используйте веб-версию в Edge/Chrome.
- Linux AppImage: GitHub Actions собирает `repsachess-linux.AppImage` для релиза на Linux x64. Локально `npm run package:linux` запускается на Linux x64; сборка требует возможности создавать symlink.

Windows EXE остаётся отключённым после предупреждения Microsoft Defender в сборке v0.1.1. Не отключайте антивирус и не используйте старый EXE. Для Windows используйте PWA в Edge/Chrome; для iPhone/iPad установите PWA из Safari. Каждый новый APK нужно отдельно проверить локальным антивирусом; подпись не снимает предупреждение о sideload или репутации загрузки.

## Возможности

- Легальные ходы, рокировка, взятие на проходе и превращение пешки.
- Board Editor с расстановкой фигур, очередью хода, FEN и правами рокировки.
- Навигация по ходам, альтернативные продолжения и переворот доски.
- Полная сборка Stockfish 19 WebAssembly на поддерживаемых устройствах, Lite fallback, MultiPV и адаптивный Hash.
- Быстрая предварительная подсказка, затем анализ кандидатов до глубины 24 по умолчанию; настройка глубины до 40.
- Творческая подсказка среди безопасных кандидатов в пределах настроенной потери оценки.
- Установка как PWA и работа офлайн после первого открытия.

Stockfish.js поставляется под GPL-3.0; уведомление и текст лицензии находятся в public/engine.

## Сборочные ограничения

Для iOS IPA и macOS DMG нужны macOS и Xcode; эти сборки не подготовлены. Захват экрана, распознавание позиции и прозрачное внешнее наложение ещё не реализованы. Полный Stockfish занимает около 95 МБ дополнительно; при невозможности загрузить/запустить его приложение автоматически переключается на Lite.

## iPhone и iPad

**Установка на iPhone/iPad:** откройте [repsachess в Safari](https://repsaaa.github.io/repsachess-tal-style/), нажмите **Поделиться → На экран Домой → Добавить**. Приложение появится на домашнем экране и после первой загрузки сможет работать офлайн; шахматная позиция остаётся на устройстве.

Это веб-приложение PWA, а не файл IPA из App Store. Нативный IPA требует macOS, Xcode и подписи Apple; в доступном Windows-окружении он не собран.

## Windows

Откройте [repsachess в Edge или Chrome](https://repsaaa.github.io/repsachess-tal-style/) и установите веб-приложение через меню браузера. EXE не распространяется: прежний файл вызвал предупреждение Defender, а новая неподписанная сборка всё равно может показывать предупреждение SmartScreen.

GitHub Pages сборка использует npm run build:pages и отдельную базу /repsachess-tal-style/.

## Проверки

~~~powershell
npm test
npm run test:engine
npm run test:web
npm run build
~~~
