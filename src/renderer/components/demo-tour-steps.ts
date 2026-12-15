import { en } from '../i18n/locales/en.js';
import type { GuidedTourStepCopy, GuidedTourStepId } from '../i18n/types.js';

export interface GuidedTourStep {
  id: GuidedTourStepId;
  title: string;
  description: string;
  targetSelector: string;
  mode: 'live' | 'code';
  openNetworkDrawer?: boolean;
  requiresCodeWalkthrough?: boolean;
}

interface GuidedTourStepDefinition {
  id: GuidedTourStepId;
  targetSelector: string;
  mode: 'live' | 'code';
  openNetworkDrawer?: boolean;
  requiresCodeWalkthrough?: boolean;
}

const TOUR_STEP_DEFINITIONS: readonly GuidedTourStepDefinition[] = [
  {
    id: 'live-viewport',
    targetSelector: '[data-tour="live-viewport"]',
    mode: 'live',
  },
  {
    id: 'transport-bar',
    targetSelector: '[data-tour="transport-bar"]',
    mode: 'live',
  },
  {
    id: 'flow-diagram',
    targetSelector: '[data-tour="flow-diagram"]',
    mode: 'live',
  },
  {
    id: 'network-drawer',
    targetSelector: '[data-tour="network-drawer"]',
    mode: 'live',
    openNetworkDrawer: true,
  },
  {
    id: 'agent-chat',
    targetSelector: '[data-tour="agent-chat"]',
    mode: 'live',
  },
  {
    id: 'view-switcher',
    targetSelector: '[data-tour="view-switcher"]',
    mode: 'code',
    requiresCodeWalkthrough: true,
  },
  {
    id: 'code-stops-rail',
    targetSelector: '[data-tour="code-stops-rail"]',
    mode: 'code',
    requiresCodeWalkthrough: true,
  },
  {
    id: 'code-diff-stage',
    targetSelector: '[data-tour="code-diff-stage"]',
    mode: 'code',
    requiresCodeWalkthrough: true,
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
