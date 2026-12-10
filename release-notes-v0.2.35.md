# repsachess v0.2.35

- Uses one shared analysis state for recommendation placeholders and engine status.
- After terminal positions, engine errors, timeouts, incomplete searches, or manual stops, the interface no longer claims that a creative move or post-move evaluation is still being calculated.
- Keeps Stockfish 19 Full, ranking, depth, publication stages, evaluation, arrows, and Board Editor behavior unchanged.
- Android release: signed APK, package `com.repsachess.app`, version code 42.

## Verification

- `npm test`
- `npm run test:engine`
- `npm run test:web`
- `npm run test:pages`
- `npm run build`
