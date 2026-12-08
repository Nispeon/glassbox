import { describe, expect, it } from 'vitest';
import { buildDiagramLayout, resolveStepDiagram } from '../../src/core/diagram.js';
import type { DiagramLayout, DiagramSpec, PositionedDiagramNode, WalkthroughPlan } from '../../src/core/types.js';

function boxesOverlap(a: PositionedDiagramNode, b: PositionedDiagramNode): boolean {
  return (
    a.position.x < b.position.x + b.width &&
    a.position.x + a.width > b.position.x &&
    a.position.y < b.position.y + b.height &&
    a.position.y + a.height > b.position.y
  );
}

function assertNoOverlapsAndWithinCanvas(layout: DiagramLayout): void {
  for (let i = 0; i < layout.nodes.length; i++) {
    const node = layout.nodes[i]!;
    expect(node.position.x).toBeGreaterThanOrEqual(0);
    expect(node.position.y).toBeGreaterThanOrEqual(0);
    expect(node.position.x + node.width).toBeLessThanOrEqual(layout.width);
    expect(node.position.y + node.height).toBeLessThanOrEqual(layout.height);

    for (let j = i + 1; j < layout.nodes.length; j++) {
      const other = layout.nodes[j]!;
      expect(boxesOverlap(node, other)).toBe(false);
    }
  }
}

describe('buildDiagramLayout', () => {
  it('lays out nodes across layers without overlap and marks the active step path', () => {
    const spec: DiagramSpec = {
      title: 'Checkout Flow',
      nodes: [
        { id: 'ui', label: 'Checkout Form', layer: 'browser', fileRef: 'src/Checkout.tsx:42' },
        { id: 'api', label: 'POST /orders', layer: 'api', note: 'Validates payload' },
        { id: 'svc', label: 'OrderService', layer: 'service' },
        { id: 'db', label: 'orders table', layer: 'db' },
      ],
      edges: [
        { id: 'e1', from: 'ui', to: 'api', label: 'JSON body' },
        { id: 'e2', from: 'api', to: 'svc', label: 'createOrder()' },
        { id: 'e3', from: 'svc', to: 'db', label: 'INSERT' },
      ],
    };

    const layout = buildDiagramLayout(spec, {
      activeNodes: ['ui', 'api'],
      activeEdges: ['e1'],
    });

    expect(layout.title).toBe('Checkout Flow');
    expect(layout.nodes).toHaveLength(4);
    expect(layout.edges).toHaveLength(3);

    const ui = layout.nodes.find((n) => n.id === 'ui')!;
    const api = layout.nodes.find((n) => n.id === 'api')!;
    const db = layout.nodes.find((n) => n.id === 'db')!;

    expect(ui.active).toBe(true);
    expect(api.active).toBe(true);
    expect(db.active).toBe(false);

    // Nodes flow left-to-right across the directed graph without colliding
    expect(ui.position.x).toBeLessThan(api.position.x);
    expect(api.position.x).toBeLessThan(db.position.x);
    assertNoOverlapsAndWithinCanvas(layout);

    const e1 = layout.edges.find((e) => e.id === 'e1')!;
    const e2 = layout.edges.find((e) => e.id === 'e2')!;
    expect(e1.active).toBe(true);
    expect(e1.animated).toBe(true);
    expect(e2.active).toBe(false);
    expect(e2.animated).toBe(false);
  });

  it('produces deterministic coordinates for branching graphs', () => {
    const spec: DiagramSpec = {
      nodes: [
        { id: 'ui', label: 'Submit', layer: 'browser' },
        { id: 'api', label: 'API Gateway', layer: 'api' },
        { id: 'db', label: 'Postgres', layer: 'db' },
        { id: 'ext', label: 'Stripe', layer: 'external' },
        { id: 'done', label: 'Webhook Ack', layer: 'service' },
      ],
      edges: [
        { id: 'e1', from: 'ui', to: 'api' },
        { id: 'e2', from: 'api', to: 'db' },
        { id: 'e3', from: 'api', to: 'ext' },
        { id: 'e4', from: 'db', to: 'done' },
        { id: 'e5', from: 'ext', to: 'done' },
      ],
    };

    const first = buildDiagramLayout(spec);
    const second = buildDiagramLayout(spec);

    expect(first).toEqual(second);
    assertNoOverlapsAndWithinCanvas(first);
  });

  it('handles cycles, self-loops, and disconnected nodes gracefully without overlap', () => {
    const spec: DiagramSpec = {
      nodes: [
        { id: 'a', label: 'Worker', layer: 'service' },
        { id: 'b', label: 'Queue', layer: 'external' },
        { id: 'c', label: 'Orphan Cache', layer: 'db' },
      ],
      edges: [
        { id: 'e1', from: 'a', to: 'b' },
        { id: 'e2', from: 'b', to: 'a' },
        { id: 'e3', from: 'a', to: 'a', label: 'retry' },
      ],
    };

    const layout = buildDiagramLayout(spec, {
      activeNodes: ['a', 'b'],
      activeEdges: ['e1', 'e3'],
    });

    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(3);
    assertNoOverlapsAndWithinCanvas(layout);
  });

  it('rejects invalid diagram specs, duplicate IDs, and dangling edges with descriptive errors', () => {
    expect(() =>
      buildDiagramLayout({
        nodes: [],
        edges: [],
      }),
    ).toThrow();

    expect(() =>
      buildDiagramLayout({
        nodes: [
          { id: 'dup', label: 'First', layer: 'browser' },
          { id: 'dup', label: 'Second', layer: 'api' },
        ],
        edges: [],
      }),
    ).toThrow(/duplicate.*node.*dup/i);

    expect(() =>
      buildDiagramLayout({
        nodes: [{ id: 'a', label: 'A', layer: 'browser' }],
        edges: [{ id: 'e1', from: 'missing-src', to: 'a' }],
      }),
    ).toThrow(/e1.*missing-src/);

    expect(() =>
      buildDiagramLayout({
        nodes: [{ id: 'a', label: 'A', layer: 'browser' }],
        edges: [{ id: 'e2', from: 'a', to: 'missing-dst' }],
      }),
    ).toThrow(/e2.*missing-dst/);

    expect(() =>
      buildDiagramLayout({
        nodes: [
          { id: 'a', label: 'A', layer: 'browser' },
          { id: 'b', label: 'B', layer: 'api' },
        ],
        edges: [
          { id: 'dup-edge', from: 'a', to: 'b' },
          { id: 'dup-edge', from: 'b', to: 'a' },
        ],
      }),
    ).toThrow(/duplicate.*edge.*dup-edge/i);
  });
});

describe('resolveStepDiagram', () => {
  const planDiagram: DiagramSpec = {
    title: 'Shared Flow',
    nodes: [
      { id: 'ui', label: 'UI', layer: 'browser' },
      { id: 'api', label: 'API', layer: 'api' },
    ],
    edges: [{ id: 'e1', from: 'ui', to: 'api' }],
  };

  const stepDiagram: DiagramSpec = {
    title: 'Step Specific',
    nodes: [
      { id: 'svc', label: 'AuthService', layer: 'service' },
      { id: 'db', label: 'Users DB', layer: 'db' },
    ],
    edges: [{ id: 'se1', from: 'svc', to: 'db' }],
  };

  it('uses step-level diagram and animates all edges when step has no activePath', () => {
    const plan: WalkthroughPlan = {
      title: 'Auth',
      baseUrl: 'http://localhost:3000',
      diagram: planDiagram,
      steps: [
        {
          id: 's1',
          title: 'Login',
          headline: 'Authenticate user',
          action: { type: 'goto', url: '/login' },
          diagram: stepDiagram,
        },
      ],
    };

    const layout = resolveStepDiagram(plan, 0);
    expect(layout).not.toBeNull();
    expect(layout!.title).toBe('Step Specific');
    expect(layout!.edges[0]!.animated).toBe(true);
    expect(layout!.edges[0]!.active).toBe(true);
  });

  it('uses step-level diagram with explicit step.activePath when provided', () => {
    const plan: WalkthroughPlan = {
      title: 'Auth',
      baseUrl: 'http://localhost:3000',
      diagram: planDiagram,
      steps: [
        {
          id: 's1',
          title: 'Login',
          headline: 'Authenticate user',
          action: { type: 'goto', url: '/login' },
          diagram: stepDiagram,
          activePath: { activeNodes: ['svc'], activeEdges: [] },
        },
      ],
    };

    const layout = resolveStepDiagram(plan, 0);
    expect(layout).not.toBeNull();
    expect(layout!.nodes.find((n) => n.id === 'svc')!.active).toBe(true);
    expect(layout!.nodes.find((n) => n.id === 'db')!.active).toBe(false);
    expect(layout!.edges[0]!.animated).toBe(false);
  });

  it('falls back to plan.diagram with step.activePath when step has no diagram', () => {
    const plan: WalkthroughPlan = {
      title: 'Auth',
      baseUrl: 'http://localhost:3000',
      diagram: planDiagram,
      steps: [
        {
          id: 's1',
          title: 'Open page',
          headline: 'Open app',
          action: { type: 'goto', url: '/' },
          activePath: { activeNodes: ['ui'], activeEdges: ['e1'] },
        },
      ],
    };

    const layout = resolveStepDiagram(plan, 0);
    expect(layout).not.toBeNull();
    expect(layout!.title).toBe('Shared Flow');
    expect(layout!.nodes.find((n) => n.id === 'ui')!.active).toBe(true);
    expect(layout!.nodes.find((n) => n.id === 'api')!.active).toBe(false);
    expect(layout!.edges[0]!.animated).toBe(true);
  });

  it('returns null when neither step nor plan has a diagram', () => {
    const plan: WalkthroughPlan = {
      title: 'Simple',
      baseUrl: 'http://localhost:3000',
      steps: [
        {
          id: 's1',
          title: 'Open',
          headline: 'Open app',
          action: { type: 'goto', url: '/' },
        },
      ],
    };

    expect(resolveStepDiagram(plan, 0)).toBeNull();
  });
});
