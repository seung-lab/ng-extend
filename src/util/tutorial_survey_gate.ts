/**
 * The Get Started survey (components/TutorialSurvey.vue, Ames 2026-12-08)
 * holds the Merge tutorial back while it waits for its turn or is open, so
 * Merge's first box does not start beside it (toolbar_staging.ts,
 * getStartedFinished). Its own file so toolbar_staging imports no component.
 */
let holding = false;
export function setSurveyHold(on: boolean): void { holding = on; }
export function surveyHolding(): boolean { return holding; }
