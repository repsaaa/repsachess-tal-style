export const ANALYSIS_TARGET_DEPTH = 12;
export const ANALYSIS_RECOMMENDATION_COUNT = 5;
export const ANALYSIS_DEPTH_BOUNDARIES = Object.freeze([2, 4, 6, 8, 10, ANALYSIS_TARGET_DEPTH]);

export function createAnalysisConfig(engineProfile = "full") {
  return Object.freeze({
    engineProfile: String(engineProfile || "full"),
    targetDepth: ANALYSIS_TARGET_DEPTH,
    recommendationCount: ANALYSIS_RECOMMENDATION_COUNT,
    skillLevel: 20,
    limitStrength: false,
    showWdl: true
  });
}
