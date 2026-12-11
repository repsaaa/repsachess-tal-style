# repsachess v0.2.43

- Stockfish 19 Full, MultiPV 5, target depth 12, and publication boundaries 3/6/9/12 are unchanged.
- Recommendation cards now include only checked post-move evaluations within 50 cp (0.50) of the best checked result at the same depth. The best checked result remains visible even when it is the only qualifying line.
- Mate and terminal outcomes remain in Stockfish's native result domain; no centipawn values are fabricated from mate distances.
- The list no longer fills empty slots with candidates outside the threshold. The board continues to draw at most three arrows from the visible filtered recommendations, preserving existing colors, widths, geometry, and layering.
- Android versionCode: 50.
