export * from './types.js';
export * from './schemas.js';
export { buildDiagramLayout, resolveStepDiagram } from './diagram.js';
export {
  exportCodeWalkthroughToHtml,
  exportCodeWalkthroughToMarkdown,
} from './code-walkthrough-export.js';
export {
  buildSideBySideRows,
  parseUnifiedDiff,
  resolveCodeWalkthroughDiff,
  type ResolvedCodeWalkthroughDiff,
} from './git-diff.js';
export {
  computeContextGaps,
  computeExpandRequestRange,
  computeHunkBounds,
  DEFAULT_EXPAND_CHUNK_LINES,
  MAX_EXPAND_ALL_LINES,
  mergeExpandedContextLines,
  sliceTextLines,
  type ComputeContextGapsOptions,
  type HunkBounds,
  type MergeExpandedContextParams,
} from './diff-context.js';
export {
  createWalkthroughEngine,
  type AwaitUserEventOptions,
  type GitDiffProvider,
  type ReplayOptions,
  type WalkthroughEngine,
  type WalkthroughEngineDeps,
} from './engine.js';
export {
  createTrackpadSwipeTracker,
  mapAppCommandToNavAction,
  mapKeyInputToNavAction,
  mapMouseButtonToNavAction,
  type BrowserNavAction,
  type BrowserNavigationState,
  type KeyInputLike,
  type TrackpadSwipeIndicator,
  type TrackpadSwipeResult,
  type TrackpadSwipeTracker,
  type TrackpadSwipeTrackerOptions,
  type TrackpadWheelSample,
} from './navigation-gestures.js';
