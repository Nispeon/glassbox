import { en } from '../i18n/locales/en.js';
import type { GuidedTourStepCopy, GuidedTourStepId } from '../i18n/types.js';

export interface GuidedTourStep {
  id: GuidedTourStepId;
  title: string;
  description: string;
  targetSelector: string;
  secondaryTargetSelector?: string;
  mode: 'live' | 'code';
  interactive?: boolean;
  openNetworkDrawer?: boolean;
  requiresCodeWalkthrough?: boolean;
  quickActionMessage?: string;
}

interface GuidedTourStepDefinition {
  id: GuidedTourStepId;
  targetSelector: string;
  secondaryTargetSelector?: string;
  mode: 'live' | 'code';
  interactive?: boolean;
  openNetworkDrawer?: boolean;
  requiresCodeWalkthrough?: boolean;
  quickActionMessage?: string;
}

const TOUR_STEP_DEFINITIONS: readonly GuidedTourStepDefinition[] = [
  {
    id: 'language',
    targetSelector: '[data-tour="language-select"]',
    mode: 'live',
    interactive: true,
  },
  {
    id: 'run-next-step',
    targetSelector: '[data-tour="left-pane"]',
    mode: 'live',
    interactive: true,
  },
  {
    id: 'flow-diagram',
    targetSelector: '[data-tour="flow-diagram"]',
    mode: 'live',
    interactive: true,
  },
  {
    id: 'network-drawer',
    targetSelector: '[data-tour="network-drawer"]',
    mode: 'live',
    openNetworkDrawer: true,
    interactive: true,
  },
  {
    id: 'agent-chat',
    targetSelector: '[data-tour="agent-chat"]',
    mode: 'live',
    interactive: true,
    quickActionMessage: 'test invalid promo',
  },
  {
    id: 'code-tab',
    targetSelector: '[data-tour="code-tab"]',
    mode: 'live',
    requiresCodeWalkthrough: true,
    interactive: true,
  },
  {
    id: 'code-diff-stage',
    targetSelector: '[data-tour="code-diff-stage"]',
    mode: 'code',
    requiresCodeWalkthrough: true,
    interactive: true,
  },
];

export const DEMO_TOUR_STEPS: readonly GuidedTourStep[] = TOUR_STEP_DEFINITIONS.map((def) => ({
  ...def,
  title: en.tour.steps[def.id].title,
  description: en.tour.steps[def.id].description,
}));

/**
 * Returns the ordered tour steps applicable to the active session, localized with
 * the provided step copy (defaulting to English).
 */
export function getGuidedTourSteps(
  hasCodeWalkthrough: boolean,
  localizedSteps: Record<GuidedTourStepId, GuidedTourStepCopy> = en.tour.steps,
): GuidedTourStep[] {
  return TOUR_STEP_DEFINITIONS.filter(
    (step) => hasCodeWalkthrough || !step.requiresCodeWalkthrough,
  ).map((def) => ({
    ...def,
    title: localizedSteps[def.id].title,
    description: localizedSteps[def.id].description,
  }));
}
