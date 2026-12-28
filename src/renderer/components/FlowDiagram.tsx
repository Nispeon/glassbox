import { useEffect, useId, useRef, useState } from 'react';
import type {
  DiagramLayer,
  DiagramLayout,
  PositionedDiagramEdge,
  PositionedDiagramNode,
} from '../../core/types.js';
import { useI18n } from '../i18n/context.js';
import { MinusIcon, PlusIcon } from './Icons.js';

export interface FlowDiagramProps {
  layout: DiagramLayout;
  modalOpen: boolean;
  onModalOpenChange: (open: boolean) => void;
}

const LAYER_STYLES: Record<
  DiagramLayer,
  { fill: string; stroke: string; badgeBg: string; badgeText: string }
> = {
  browser: {
    fill: '#0c2338',
    stroke: '#0ea5e9',
    badgeBg: 'rgba(14, 165, 233, 0.22)',
    badgeText: '#7dd3fc',
  },
  api: {
    fill: '#102834',
    stroke: '#06b6d4',
    badgeBg: 'rgba(6, 182, 212, 0.22)',
    badgeText: '#67e8f9',
  },
  service: {
    fill: '#231639',
    stroke: '#a855f7',
    badgeBg: 'rgba(168, 85, 247, 0.22)',
    badgeText: '#d8b4fe',
  },
  db: {
    fill: '#112a1d',
    stroke: '#22c55e',
    badgeBg: 'rgba(34, 197, 94, 0.22)',
    badgeText: '#86efac',
  },
  external: {
    fill: '#2c1f10',
    stroke: '#f59e0b',
    badgeBg: 'rgba(245, 158, 11, 0.22)',
    badgeText: '#fcd34d',
  },
};

function computeEdgeGeometry(
  edge: PositionedDiagramEdge,
  nodesById: Map<string, PositionedDiagramNode>,
): { path: string; labelX: number; labelY: number } | null {
  const fromNode = nodesById.get(edge.from);
  const toNode = nodesById.get(edge.to);
  if (!fromNode || !toNode) return null;

  if (fromNode.id === toNode.id) {
    const cx = fromNode.position.x + fromNode.width / 2;
    const topY = fromNode.position.y;
    const path = `M ${cx - 24} ${topY} C ${cx - 24} ${topY - 46}, ${cx + 24} ${topY - 46}, ${cx + 24} ${topY}`;
    return { path, labelX: cx, labelY: topY - 40 };
  }

  const startX = fromNode.position.x + fromNode.width;
  const startY = fromNode.position.y + fromNode.height / 2;
  const endX = toNode.position.x;
  const endY = toNode.position.y + toNode.height / 2;
  const curveOffset = Math.max(44, Math.abs(endX - startX) * 0.45);

  const path = `M ${startX} ${startY} C ${startX + curveOffset} ${startY}, ${endX - curveOffset} ${endY}, ${endX} ${endY}`;
  return {
    path,
    labelX: (startX + endX) / 2,
    labelY: (startY + endY) / 2 - 10,
  };
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

export function FlowDiagram({ layout, modalOpen, onModalOpenChange }: FlowDiagramProps) {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const didDragRef = useRef(false);
  const uid = useId().replace(/:/g, '');

  const nodesById = new Map(layout.nodes.map((node) => [node.id, node]));
  const selectedNode = selectedNodeId ? nodesById.get(selectedNodeId) ?? null : null;

  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [layout.title, layout.nodes.length]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onModalOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, onModalOpenChange]);

  const adjustZoom = (delta: number) => {
    setZoom((prev) => Math.max(0.5, Math.min(2, Number((prev + delta).toFixed(2)))));
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const startPan = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = pan.x;
    const originY = pan.y;
    didDragRef.current = false;
    setIsPanning(true);

    const onMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        didDragRef.current = true;
      }
      setPan({ x: Math.round(originX + dx), y: Math.round(originY + dy) });
    };

    const onUp = () => {
      setIsPanning(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const renderGraphSvg = (suffix: string, inModal: boolean) => {
    const activeArrowId = `gb-arrow-active-${uid}-${suffix}`;
    const idleArrowId = `gb-arrow-idle-${uid}-${suffix}`;
    const glowFilterId = `gb-glow-${uid}-${suffix}`;
    const stageWidthPct = Math.round(zoom * 100);

    return (
      <div
        data-testid={`diagram-canvas-${suffix}`}
        className={`gb-diagram-canvas ${inModal ? 'gb-diagram-canvas--modal' : ''} ${
          isPanning ? 'gb-diagram-canvas--panning' : ''
        }`}
        onMouseDown={startPan}
      >
        <div
          data-testid={`diagram-stage-${suffix}`}
          className="gb-diagram-stage"
          style={{
            width: `${stageWidthPct}%`,
            height: inModal ? `${stageWidthPct}%` : undefined,
            transform: `translate(${pan.x}px, ${pan.y}px)`,
          }}
        >
        <svg
          width="100%"
          height={inModal ? '100%' : undefined}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          preserveAspectRatio="xMidYMid meet"
          style={{ display: 'block', width: '100%', height: inModal ? '100%' : 'auto' }}
          role="img"
          aria-label={layout.title ?? t.flowDiagram.svgAriaLabelFallback}
        >
          <defs>
            <marker
              id={activeArrowId}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
            </marker>
            <marker
              id={idleArrowId}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
            </marker>
            <filter id={glowFilterId} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {layout.edges.map((edge) => {
            const geom = computeEdgeGeometry(edge, nodesById);
            if (!geom) return null;

            return (
              <g key={edge.id} data-animated={edge.animated ? 'true' : 'false'}>
                {edge.animated ? (
                  <path
                    d={geom.path}
                    fill="none"
                    stroke="#0ea5e9"
                    strokeOpacity={0.32}
                    strokeWidth={6}
                    filter={`url(#${glowFilterId})`}
                  />
                ) : null}

                <path
                  d={geom.path}
                  fill="none"
                  stroke={edge.active ? '#38bdf8' : '#475569'}
                  strokeWidth={edge.active ? 2.4 : 1.6}
                  className={edge.animated ? 'gb-flow-edge-animated' : undefined}
                  markerEnd={`url(#${edge.active ? activeArrowId : idleArrowId})`}
                />

                {edge.animated ? (
                  <circle r={4} fill="#bae6fd" filter={`url(#${glowFilterId})`}>
                    <animateMotion dur="1.6s" repeatCount="indefinite" path={geom.path} />
                  </circle>
                ) : null}

                {edge.label ? (
                  <g transform={`translate(${geom.labelX}, ${geom.labelY})`}>
                    <rect
                      x={-Math.min(72, edge.label.length * 3.6 + 8)}
                      y={-10}
                      width={Math.min(144, edge.label.length * 7.2 + 16)}
                      height={18}
                      rx={4}
                      fill="#050c14"
                      stroke={edge.active ? '#0ea5e9' : '#1c3247'}
                      strokeWidth={1}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={10}
                      fill={edge.active ? '#bae6fd' : '#94a3b8'}
                    >
                      {truncateText(edge.label, 20)}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {layout.nodes.map((node) => {
            const palette = LAYER_STYLES[node.layer];
            const isSelected = selectedNodeId === node.id;
            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={node.label}
                aria-pressed={isSelected}
                className="gb-diagram-node"
                onClick={() => {
                  if (didDragRef.current) {
                    didDragRef.current = false;
                    return;
                  }
                  setSelectedNodeId((prev) => (prev === node.id ? null : node.id));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedNodeId((prev) => (prev === node.id ? null : node.id));
                  }
                }}
              >
                <rect
                  x={node.position.x}
                  y={node.position.y}
                  width={node.width}
                  height={node.height}
                  rx={10}
                  ry={10}
                  fill={palette.fill}
                  stroke={isSelected ? '#ffffff' : palette.stroke}
                  strokeWidth={isSelected || node.active ? 2.4 : 1.2}
                  strokeOpacity={node.active || isSelected ? 1 : 0.45}
                  className="gb-diagram-node-rect"
                  filter={node.active ? `url(#${glowFilterId})` : undefined}
                />

                <rect
                  x={node.position.x + 12}
                  y={node.position.y + 10}
                  width={68}
                  height={18}
                  rx={9}
                  fill={palette.badgeBg}
                />
                <text
                  x={node.position.x + 46}
                  y={node.position.y + 19}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={10}
                  fontWeight={700}
                  fill={palette.badgeText}
                >
                  {node.layer.toUpperCase()}
                </text>

                <text
                  x={node.position.x + 12}
                  y={node.position.y + 46}
                  fontSize={13}
                  fontWeight={700}
                  fill="#f8fafc"
                >
                  {truncateText(node.label, 28)}
                </text>
              </g>
            );
          })}
        </svg>
        </div>
      </div>
    );
  };

  const renderNodeDetails = () =>
    selectedNode ? (
      <div
        className="gb-node-detail"
        role="region"
        aria-label={t.flowDiagram.selectedNodeDetailsAriaLabel}
      >
        <div className="gb-node-detail-header">
          <span>
            {selectedNode.label} ({selectedNode.layer})
          </span>
          <button
            type="button"
            className="gb-btn gb-btn--sm"
            onClick={() => setSelectedNodeId(null)}
          >
            {t.flowDiagram.dismissButton}
          </button>
        </div>
        {selectedNode.note ? (
          <p className="gb-node-detail-note">{selectedNode.note}</p>
        ) : null}
        {selectedNode.fileRef ? (
          <div className="gb-node-detail-file">{selectedNode.fileRef}</div>
        ) : null}
      </div>
    ) : null;

  const renderControls = (inModal: boolean) => (
    <div className="gb-diagram-toolbar">
      <div className="gb-diagram-controls">
        <button
          type="button"
          className="gb-btn gb-btn--sm gb-btn--icon"
          aria-label={t.flowDiagram.zoomOutAriaLabel}
          onClick={() => adjustZoom(-0.2)}
        >
          <MinusIcon size={13} />
        </button>
        <span className="gb-count-badge">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="gb-btn gb-btn--sm gb-btn--icon"
          aria-label={t.flowDiagram.zoomInAriaLabel}
          onClick={() => adjustZoom(0.2)}
        >
          <PlusIcon size={13} />
        </button>
        <button
          type="button"
          className="gb-btn gb-btn--sm"
          onClick={resetView}
        >
          {t.flowDiagram.resetZoomButton}
        </button>
      </div>
      {inModal ? (
        <button
          type="button"
          className="gb-btn gb-btn--sm"
          onClick={() => onModalOpenChange(false)}
        >
          {t.flowDiagram.closeDiagramButton}
        </button>
      ) : (
        <button
          type="button"
          className="gb-btn gb-btn--sm"
          onClick={() => onModalOpenChange(true)}
        >
          {t.flowDiagram.expandDiagramButton}
        </button>
      )}
    </div>
  );

  return (
    <div className="gb-diagram-wrap">
      {renderControls(false)}
      {renderGraphSvg('inline', false)}
      {renderNodeDetails()}

      {modalOpen ? (
        <div
          className="gb-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={layout.title ?? t.flowDiagram.expandedDialogAriaLabelFallback}
        >
          <div className="gb-modal">
            <div className="gb-modal-header">
              <span>{layout.title ?? t.flowDiagram.modalTitleFallback}</span>
              {renderControls(true)}
            </div>
            <div className="gb-modal-body">
              {renderGraphSvg('modal', true)}
              {renderNodeDetails()}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
