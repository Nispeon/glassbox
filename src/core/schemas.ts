import { z } from 'zod';

export const ElementLocatorSchema = z.discriminatedUnion('by', [
  z.object({
    by: z.literal('role'),
    role: z.string().min(1),
    name: z.string().optional(),
    exact: z.boolean().optional(),
  }),
  z.object({
    by: z.literal('text'),
    text: z.string().min(1),
    exact: z.boolean().optional(),
  }),
  z.object({
    by: z.literal('label'),
    label: z.string().min(1),
    exact: z.boolean().optional(),
  }),
  z.object({
    by: z.literal('placeholder'),
    placeholder: z.string().min(1),
    exact: z.boolean().optional(),
  }),
  z.object({
    by: z.literal('testId'),
    testId: z.string().min(1),
  }),
  z.object({
    by: z.literal('css'),
    selector: z.string().min(1),
  }),
]);

export const StepHighlightSpecSchema = z.object({
  locator: ElementLocatorSchema,
  label: z.string().optional(),
});

export const StepActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('goto'), url: z.string().min(1) }),
  z.object({ type: z.literal('click'), locator: ElementLocatorSchema }),
  z.object({ type: z.literal('fill'), locator: ElementLocatorSchema, value: z.string() }),
  z.object({ type: z.literal('select'), locator: ElementLocatorSchema, value: z.string() }),
  z.object({
    type: z.literal('press'),
    locator: ElementLocatorSchema.optional(),
    key: z.string().min(1),
  }),
  z.object({
    type: z.literal('wait'),
    ms: z.number().int().min(0).max(30000).optional(),
    locator: ElementLocatorSchema.optional(),
  }),
  z.object({
    type: z.literal('assert'),
    locator: ElementLocatorSchema,
    state: z.enum(['visible', 'hidden']).optional(),
    textContains: z.string().optional(),
  }),
  z.object({
    type: z.literal('highlight'),
    locator: ElementLocatorSchema,
    label: z.string().optional(),
  }),
]);

export const DiagramLayerSchema = z.enum(['browser', 'api', 'service', 'db', 'external']);

export const DiagramNodeSpecSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  layer: DiagramLayerSchema,
  note: z.string().optional(),
  fileRef: z.string().optional(),
});

export const DiagramEdgeSpecSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
});

export const DiagramSpecSchema = z.object({
  title: z.string().optional(),
  nodes: z.array(DiagramNodeSpecSchema).min(1),
  edges: z.array(DiagramEdgeSpecSchema),
});

export const DiagramActivePathSchema = z.object({
  activeNodes: z.array(z.string()),
  activeEdges: z.array(z.string()),
});

export const CodePointerSchema = z.object({
  file: z.string().min(1),
  lines: z.string().optional(),
  summary: z.string().min(1),
  snippet: z.string().optional(),
});

export const WalkthroughStepSpecSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  headline: z.string().min(1),
  narration: z.string().trim().min(1).optional(),
  action: StepActionSchema,
  spotlightLabel: z.string().optional(),
  highlights: z.array(StepHighlightSpecSchema).optional(),
  explanation: z.string().optional(),
  backendSummary: z.string().optional(),
  codePointers: z.array(CodePointerSchema).optional(),
  activePath: DiagramActivePathSchema.optional(),
  diagram: DiagramSpecSchema.optional(),
});

export const WalkthroughPlanSchema = z.object({
  title: z.string().min(1),
  summary: z.string().optional(),
  baseUrl: z.string().min(1),
  repoPath: z.string().optional(),
  prRef: z.string().optional(),
  diagram: DiagramSpecSchema.optional(),
  steps: z.array(WalkthroughStepSpecSchema).min(1),
});

export const PlanEditOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add_step'),
    step: WalkthroughStepSpecSchema,
    atIndex: z.number().int().min(0).optional(),
  }),
  z.object({
    op: z.literal('update_step'),
    stepId: z.string().min(1),
    patch: WalkthroughStepSpecSchema.omit({ id: true }).partial(),
  }),
  z.object({
    op: z.literal('remove_step'),
    stepId: z.string().min(1),
  }),
  z.object({
    op: z.literal('reorder_steps'),
    stepIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    op: z.literal('set_diagram'),
    diagram: DiagramSpecSchema,
  }),
  z.object({
    op: z.literal('update_meta'),
    title: z.string().min(1).optional(),
    summary: z.string().optional(),
    baseUrl: z.string().min(1).optional(),
  }),
]);

export const ChatMessageSchema = z.object({
  id: z.string().min(1),
  sender: z.enum(['user', 'agent', 'system']),
  text: z.string().min(1),
  narration: z.string().trim().min(1).optional(),
  stepIndex: z.number().int().optional(),
  timestamp: z.number(),
});

export const CodeWalkthroughTagSchema = z.enum(['key-change', 'context', 'normal']);

export const CodeWalkthroughHunkRefSchema = z.object({
  file: z.string().min(1),
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  note: z.string().optional(),
  inlineDiff: z.string().optional(),
});

export const CodeWalkthroughStopSpecSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  tag: CodeWalkthroughTagSchema.optional(),
  summary: z.string().min(1),
  narration: z.string().trim().min(1).optional(),
  observations: z.string().optional(),
  linkedStepId: z.string().min(1).optional(),
  activePath: DiagramActivePathSchema.optional(),
  hunks: z.array(CodeWalkthroughHunkRefSchema),
});

export const CodeWalkthroughPlanSchema = z.object({
  title: z.string().min(1),
  summary: z.string().optional(),
  repoPath: z.string().optional(),
  baseRef: z.string().optional(),
  headRef: z.string().optional(),
  diagram: DiagramSpecSchema.optional(),
  stops: z.array(CodeWalkthroughStopSpecSchema).min(1),
});

export const CodeWalkthroughEditOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add_stop'),
    stop: CodeWalkthroughStopSpecSchema,
    atIndex: z.number().int().min(0).optional(),
  }),
  z.object({
    op: z.literal('update_stop'),
    stopId: z.string().min(1),
    patch: CodeWalkthroughStopSpecSchema.omit({ id: true }).partial(),
  }),
  z.object({
    op: z.literal('remove_stop'),
    stopId: z.string().min(1),
  }),
  z.object({
    op: z.literal('reorder_stops'),
    stopIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    op: z.literal('update_meta'),
    title: z.string().min(1).optional(),
    summary: z.string().optional(),
    repoPath: z.string().optional(),
    baseRef: z.string().optional(),
    headRef: z.string().optional(),
    diagram: DiagramSpecSchema.optional(),
  }),
]);
