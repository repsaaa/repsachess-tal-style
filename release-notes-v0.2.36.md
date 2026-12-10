# repsachess v0.2.36

- Escape Stockfish error text before rendering the empty creative recommendation.
- Ignore late engine-ready notifications after analysis has started, so they cannot overwrite terminal/error/stopped UI status.
- No changes to chess ranking, thresholds, depth, evaluation, or board behavior.
- Android release: signed APK, package `com.repsachess.app`, version code 43.

## Verification

- `npm test`
- `npm run test:engine`
- `npm run test:web`
- `npm run test:pages`
- `npm run build`
