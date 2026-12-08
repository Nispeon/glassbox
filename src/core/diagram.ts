import dagre from '@dagrejs/dagre';
import { DiagramSpecSchema } from './schemas.js';
import type {
  DiagramActivePath,
  DiagramLayout,
  DiagramNodeSpec,
  DiagramSpec,
  PositionedDiagramEdge,
  PositionedDiagramNode,
  WalkthroughPlan,
} from './types.js';

const DEFAULT_NODE_WIDTH = 220;
const BASE_NODE_HEIGHT = 72;
const EXTRA_LINE_HEIGHT = 20;
const CANVAS_MARGIN_X = 32;
const CANVAS_MARGIN_Y = 32;
const NODE_SEP = 60;
const RANK_SEP = 100;

function computeNodeDimensions(node: DiagramNodeSpec): { width: number; height: number } {
  const longestText = Math.max(
    node.label.length,
    node.note?.length ?? 0,
    node.fileRef?.length ?? 0,
  );
  const width = Math.max(DEFAULT_NODE_WIDTH, Math.min(300, longestText * 7 + 48));
  let height = BASE_NODE_HEIGHT;
  if (node.note) height += EXTRA_LINE_HEIGHT;
  if (node.fileRef) height += EXTRA_LINE_HEIGHT;
  return { width, height };
}

function validateDiagramSpec(spec: DiagramSpec): DiagramSpec {
  const parsed = DiagramSpecSchema.parse(spec);

  const nodeIds = new Set<string>();
  for (const node of parsed.nodes) {
    if (nodeIds.has(node.id)) {
      throw new Error(`Duplicate diagram node ID: "${node.id}"`);
    }
    nodeIds.add(node.id);
  }

  const edgeIds = new Set<string>();
  for (const edge of parsed.edges) {
    if (edgeIds.has(edge.id)) {
      throw new Error(`Duplicate diagram edge ID: "${edge.id}"`);
    }
    edgeIds.add(edge.id);
    if (!nodeIds.has(edge.from)) {
      throw new Error(`Diagram edge "${edge.id}" references missing source node "${edge.from}"`);
    }
    if (!nodeIds.has(edge.to)) {
      throw new Error(`Diagram edge "${edge.id}" references missing target node "${edge.to}"`);
    }
  }

  return parsed;
}

/**
 * Computes a deterministic left-to-right directed graph layout for a diagram
 * specification and marks active nodes and animated edges.
 */
export function buildDiagramLayout(
  spec: DiagramSpec,
  activePath?: DiagramActivePath,
): DiagramLayout {
  const validated = validateDiagramSpec(spec);

  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({
    rankdir: 'LR',
    nodesep: NODE_SEP,
    ranksep: RANK_SEP,
    marginx: CANVAS_MARGIN_X,
    marginy: CANVAS_MARGIN_Y,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  const dimensionsById = new Map<string, { width: number; height: number }>();
  for (const node of validated.nodes) {
    const dims = computeNodeDimensions(node);
    dimensionsById.set(node.id, dims);
    graph.setNode(node.id, {
      label: node.label,
      width: dims.width,
      height: dims.height,
    });
  }

  for (const edge of validated.edges) {
    // Dagre throws on self-loops in some layouts if not guarded; self-loops don't affect rank assignment.
    if (edge.from !== edge.to) {
      graph.setEdge(edge.from, edge.to, { label: edge.label ?? '' }, edge.id);
    }
  }

  dagre.layout(graph);

  const activeNodeSet = new Set(activePath?.activeNodes ?? []);
  const activeEdgeSet = new Set(activePath?.activeEdges ?? []);

  const rawNodes = validated.nodes.map((nodeSpec) => {
    const laidOut = graph.node(nodeSpec.id);
    const dims = dimensionsById.get(nodeSpec.id)!;
    const width = laidOut?.width ?? dims.width;
    const height = laidOut?.height ?? dims.height;
    const x = (laidOut?.x ?? width / 2 + CANVAS_MARGIN_X) - width / 2;
    const y = (laidOut?.y ?? height / 2 + CANVAS_MARGIN_Y) - height / 2;

    return {
      ...nodeSpec,
      position: { x, y },
      width,
      height,
      active: activeNodeSet.has(nodeSpec.id),
    } satisfies PositionedDiagramNode;
  });

  // Shift coordinates if dagre ever produces values below margin so everything stays >= margin
  let minX = Infinity;
  let minY = Infinity;
  for (const node of rawNodes) {
    if (node.position.x < minX) minX = node.position.x;
    if (node.position.y < minY) minY = node.position.y;
  }
  const offsetX = minX < CANVAS_MARGIN_X ? CANVAS_MARGIN_X - minX : 0;
  const offsetY = minY < CANVAS_MARGIN_Y ? CANVAS_MARGIN_Y - minY : 0;

  let maxRight = 0;
  let maxBottom = 0;
  const nodes: PositionedDiagramNode[] = rawNodes.map((node) => {
    const x = Math.round(node.position.x + offsetX);
    const y = Math.round(node.position.y + offsetY);
    maxRight = Math.max(maxRight, x + node.width);
    maxBottom = Math.max(maxBottom, y + node.height);
    return {
      ...node,
      position: { x, y },
    };
  });

  const edges: PositionedDiagramEdge[] = validated.edges.map((edgeSpec) => {
    const isActive = activeEdgeSet.has(edgeSpec.id);
    return {
      ...edgeSpec,
      active: isActive,
      animated: isActive,
    };
  });

  const width = Math.max(maxRight + CANVAS_MARGIN_X, DEFAULT_NODE_WIDTH + CANVAS_MARGIN_X * 2);
  const height = Math.max(maxBottom + CANVAS_MARGIN_Y, BASE_NODE_HEIGHT + CANVAS_MARGIN_Y * 2);

  return {
    ...(validated.title !== undefined ? { title: validated.title } : {}),
    nodes,
    edges,
    width,
    height,
  };
}

/**
 * Resolves and lays out the effective diagram for a given walkthrough step.
 */
export function resolveStepDiagram(plan: WalkthroughPlan, stepIndex: number): DiagramLayout | null {
  const step = plan.steps[stepIndex];
  if (step?.diagram) {
    const activePath: DiagramActivePath = step.activePath ?? {
      activeNodes: step.diagram.nodes.map((n) => n.id),
      activeEdges: step.diagram.edges.map((e) => e.id),
    };
    return buildDiagramLayout(step.diagram, activePath);
  }
  if (plan.diagram) {
    return buildDiagramLayout(plan.diagram, step?.activePath);
  }
  return null;
}
