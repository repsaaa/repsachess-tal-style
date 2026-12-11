export const ANALYSIS_ENGINE_PROFILE = "full";
export const ANALYSIS_TARGET_DEPTH = 15;
export const ANALYSIS_RECOMMENDATION_COUNT = 5;
export const ANALYSIS_SKILL_LEVEL = 20;
export const ANALYSIS_LIMIT_STRENGTH = false;
export const ANALYSIS_SHOW_WDL = true;
export const ANALYSIS_DEPTH_BOUNDARIES = Object.freeze([3, 6, 9, 12, ANALYSIS_TARGET_DEPTH]);

export function createAnalysisConfig(engineProfile = ANALYSIS_ENGINE_PROFILE) {
  return Object.freeze({
    engineProfile: String(engineProfile || "full"),
    targetDepth: ANALYSIS_TARGET_DEPTH,
    recommendationCount: ANALYSIS_RECOMMENDATION_COUNT,
    skillLevel: ANALYSIS_SKILL_LEVEL,
    limitStrength: ANALYSIS_LIMIT_STRENGTH,
    showWdl: ANALYSIS_SHOW_WDL
  });
}
