export interface GuidedTourStep {
  id: string;
  title: string;
  description: string;
  targetSelector: string;
  mode: 'live' | 'code';
  openNetworkDrawer?: boolean;
  requiresCodeWalkthrough?: boolean;
}

export const DEMO_TOUR_STEPS: readonly GuidedTourStep[] = [
  {
    id: 'live-viewport',
    title: 'Live Embedded Browser & Spotlights',
    description:
      'Glassbox runs your local app right inside the walkthrough and draws pulsing Ocean Blue spotlights (with numbered badges) directly on the UI elements changed by the PR.',
    targetSelector: '[data-tour="live-viewport"]',
    mode: 'live',
  },
  {
    id: 'transport-bar',
    title: 'Step Transport & Frozen Snapshots',
    description:
      'Click Run next step to advance through the agent\'s plan, Replay from Step 1 to restart, or click any completed step pill to inspect its frozen snapshot without losing your live browser.',
    targetSelector: '[data-tour="transport-bar"]',
    mode: 'live',
  },
  {
    id: 'flow-diagram',
    title: 'Animated 5-Layer Flow Diagram',
    description:
      'Watch the backend path animate from Browser → API → Service → DB → External at every step. Click nodes for file links and notes, zoom/pan, or click Expand diagram for a full-screen view.',
    targetSelector: '[data-tour="flow-diagram"]',
    mode: 'live',
  },
  {
    id: 'network-drawer',
    title: 'Backend, Network & Code Pointers',
    description:
      'Automatically captures real HTTP requests/responses, JSON payloads, WebSocket frames, console logs, and direct code pointers for each step.',
    targetSelector: '[data-tour="network-drawer"]',
    mode: 'live',
    openNetworkDrawer: true,
  },
  {
    id: 'agent-chat',
    title: 'Live Interactive Agent Chat',
    description:
      'Ask questions about any step, request off-script edge-case tests (try typing "test invalid promo" or "test express"), or ask the agent to patch the walkthrough plan live.',
    targetSelector: '[data-tour="agent-chat"]',
    mode: 'live',
  },
  {
    id: 'view-switcher',
    title: 'Live ↔ Code Walkthrough Switcher',
    description:
      'Flip seamlessly between the live browser walkthrough and a full-window narrative Code Walkthrough of the PR diff.',
    targetSelector: '[data-tour="view-switcher"]',
    mode: 'code',
    requiresCodeWalkthrough: true,
  },
  {
    id: 'code-stops-rail',
    title: 'Narrative Stops & Diff Coverage',
    description:
      'Review code changes in logical story order across multiple files, with Key change / Context tags, reviewed progress, diff coverage, and a bucket for uncovered mechanical edits.',
    targetSelector: '[data-tour="code-stops-rail"]',
    mode: 'code',
    requiresCodeWalkthrough: true,
  },
  {
    id: 'code-diff-stage',
    title: 'Side-by-Side Diff & GitHub-Style Line Selection',
    description:
      'Compare changes side-by-side or unified. Click, Shift+click, or drag any line numbers to ask your coding agent a targeted question about those exact lines, or export Markdown/HTML.',
    targetSelector: '[data-tour="code-diff-stage"]',
    mode: 'code',
    requiresCodeWalkthrough: true,
  },
];

/**
 * Returns the ordered tour steps applicable to the active session.
 * Sessions without a Code Walkthrough omit the Code Walkthrough tour steps.
 */
export function getGuidedTourSteps(hasCodeWalkthrough: boolean): GuidedTourStep[] {
  return DEMO_TOUR_STEPS.filter((step) => hasCodeWalkthrough || !step.requiresCodeWalkthrough);
}
