# repsachess v0.2.39

- Stockfish 19 Full now publishes coherent recommendation snapshots at 3, 6, 9, 12, and 15 ply, then freezes the final result.
- MultiPV remains 5; Skill Level remains 20 and `UCI_LimitStrength=false`.
- Recommendation arrows now follow the exact center-to-center axis of their source and destination squares; the blue arrow is drawn on top.
- Updated browser performance measurements to report first complete recommendations at depth 3 and final completion at depth 15.
- Android package versionCode: 46.

The first recommendation and final-analysis timings must be taken from actual runtime benchmark output for the target device. The test suite does not imply a fixed response time across devices.
