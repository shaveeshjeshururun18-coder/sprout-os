import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyRound,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ApiKeyPolicy } from '../lib/apiKeyHygiene';
import {
  computeLiveTreeLayout,
  type SvgLeafLayout,
  type TreeVisualMode,
} from '../lib/treeLayout';
import type { TreeFile, TreeNode, Verdict } from '../lib/types';
import { BRANCH_LABELS, VERDICT_LABELS } from './verdictStyles';

interface LiveCapabilityTreeSvgProps {
  tree: TreeFile;
  nodes: TreeNode[];
  selectedId: string | null;
  onSelectNode: (canonicalId: string) => void;
  focusedBranch: string;
  onChangeFocusedBranch: (branch: string) => void;
  keyFilter: 'ALL' | ApiKeyPolicy;
  onChangeKeyFilter: (filter: 'ALL' | ApiKeyPolicy) => void;
  activeUnnecessaryCount?: number;
  onPruneUnneededKeys?: () => void;
  busyAction?: string | null;
}

const VERDICT_COLORS: Record<
  Verdict,
  { fill: string; stroke: string; core: string; sap: string }
> = {
  ALREADY_LIVE: {
    fill: '#059669',
    stroke: '#047857',
    core: '#D1FAE5',
    sap: '#10B981',
  },
  AUTO_GRAFT: {
    fill: '#0F766E',
    stroke: '#115E59',
    core: '#CCFBF1',
    sap: '#14B8A6',
  },
  REPLACE_CANDIDATE: {
    fill: '#0D9488',
    stroke: '#0F766E',
    core: '#CCFBF1',
    sap: '#14B8A6',
  },
  STAGE_ON_DEMAND: {
    fill: '#FEF3C7',
    stroke: '#D97706',
    core: '#B45309',
    sap: '#F59E0B',
  },
  SKIP_OVERLAP: {
    fill: '#F1F5F9',
    stroke: '#94A3B8',
    core: '#64748B',
    sap: '#94A3B8',
  },
  REJECT_HW_OR_RISK: {
    fill: '#FFE4E6',
    stroke: '#E11D48',
    core: '#BE123C',
    sap: '#FB7185',
  },
};

function keyPolicyLabel(policy: ApiKeyPolicy): string {
  if (policy === 'zero_key') return 'Zero Key';
  if (policy === 'necessary_key') return 'Necessary Key';
  return 'Unneeded Key';
}

function keyPolicyTextClass(policy: ApiKeyPolicy): string {
  if (policy === 'zero_key') return 'text-emerald-700';
  if (policy === 'necessary_key') return 'text-teal-700';
  return 'text-rose-700';
}

function shortNodeName(name: string, maxLen = 22): string {
  const cleaned = name.includes('/') ? name.split('/').slice(-1)[0] : name;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

function renderNodeShape(leaf: SvgLeafLayout, isSelected: boolean) {
  const colors = VERDICT_COLORS[leaf.verdict] ?? VERDICT_COLORS.STAGE_ON_DEMAND;
  const r = isSelected ? leaf.radius + 2 : leaf.radius;
  const itype = leaf.node.integration_type.toLowerCase();

  // MCP servers render as crisp hexagons
  if (itype.includes('mcp')) {
    const pts: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const a = ((i * 60 - 30) * Math.PI) / 180;
      pts.push(`${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`);
    }
    return (
      <polygon
        points={pts.join(' ')}
        fill={colors.fill}
        stroke={isSelected ? '#0F172A' : colors.stroke}
        strokeWidth={isSelected ? 2.2 : 1.6}
      />
    );
  }

  // Skills & CLI wrappers render as botanical leaves rotated along their twig
  if (itype === 'skill' || itype === 'skill_md' || itype === 'cli_wrapper') {
    const rot = leaf.angleDeg + 90;
    const h = r * 1.38;
    const w = r * 0.92;
    return (
      <g transform={`rotate(${rot.toFixed(1)})`}>
        <path
          d={`M 0 ${(-h).toFixed(1)} C ${w.toFixed(1)} ${(-h * 0.45).toFixed(1)}, ${w.toFixed(1)} ${(h * 0.48).toFixed(1)}, 0 ${(h * 0.85).toFixed(1)} C ${(-w).toFixed(1)} ${(h * 0.48).toFixed(1)}, ${(-w).toFixed(1)} ${(-h * 0.45).toFixed(1)}, 0 ${(-h).toFixed(1)} Z`}
          fill={colors.fill}
          stroke={isSelected ? '#0F172A' : colors.stroke}
          strokeWidth={isSelected ? 2 : 1.5}
        />
        <line
          x1="0"
          y1={(-h * 0.55).toFixed(1)}
          x2="0"
          y2={(h * 0.55).toFixed(1)}
          stroke={colors.core}
          strokeWidth="1"
          strokeOpacity="0.7"
        />
      </g>
    );
  }

  // Plugins, gateways, local models, and repos render as clean precision circles with inner core
  return (
    <>
      <circle
        r={r}
        fill={colors.fill}
        stroke={isSelected ? '#0F172A' : colors.stroke}
        strokeWidth={isSelected ? 2.2 : 1.6}
      />
      <circle r={Math.max(2, r * 0.34)} fill={colors.core} opacity="0.85" />
    </>
  );
}

export function LiveCapabilityTreeSvg({
  tree,
  nodes,
  selectedId,
  onSelectNode,
  focusedBranch,
  onChangeFocusedBranch,
  keyFilter,
  onChangeKeyFilter,
  activeUnnecessaryCount = 0,
  onPruneUnneededKeys,
  busyAction,
}: LiveCapabilityTreeSvgProps) {
  const [mode, setMode] = useState<TreeVisualMode>('canopy');
  const [motionPaused, setMotionPaused] = useState(false);
  const [growthCycle, setGrowthCycle] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredLeaf, setHoveredLeaf] = useState<SvgLeafLayout | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  // Respect OS prefers-reduced-motion automatically on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (mq.matches) setMotionPaused(true);
    }
  }, []);

  const layout = useMemo(
    () =>
      computeLiveTreeLayout(nodes, {
        mode,
        focusedBranch: focusedBranch === 'ALL' ? null : focusedBranch,
        maxLeavesPerBranch: focusedBranch !== 'ALL' ? 24 : mode === 'branches' ? 7 : 10,
        branchLabels: BRANCH_LABELS,
      }),
    [nodes, mode, focusedBranch],
  );

  const keyCounts = useMemo(() => {
    let zero = 0;
    let necessary = 0;
    let unnecessary = 0;
    for (const n of tree.nodes) {
      const p = n.api_key_policy ?? 'zero_key';
      if (p === 'zero_key') zero += 1;
      else if (p === 'necessary_key') necessary += 1;
      else unnecessary += 1;
    }
    return { zero, necessary, unnecessary };
  }, [tree.nodes]);

  const activeNode = useMemo(() => {
    if (hoveredLeaf) return hoveredLeaf.node;
    return nodes.find((n) => n.canonical_id === selectedId) ?? null;
  }, [hoveredLeaf, nodes, selectedId]);

  function handleReplayGrowth() {
    setMotionPaused(false);
    setGrowthCycle((c) => c + 1);
  }

  function handleResetCamera() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if ((e.target as HTMLElement).closest('[data-tree-interactive="true"]')) return;
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!dragging || !dragStartRef.current) return;
    const dx = (e.clientX - dragStartRef.current.x) / zoom;
    const dy = (e.clientY - dragStartRef.current.y) / zoom;
    setPan({
      x: Math.max(-360, Math.min(360, dragStartRef.current.panX + dx)),
      y: Math.max(-260, Math.min(260, dragStartRef.current.panY + dy)),
    });
  }

  function handlePointerUp() {
    setDragging(false);
    dragStartRef.current = null;
  }

  const viewBoxWidth = layout.width / zoom;
  const viewBoxHeight = layout.height / zoom;
  const viewBoxX = (layout.width - viewBoxWidth) / 2 - pan.x;
  const viewBoxY = (layout.height - viewBoxHeight) / 2 - pan.y;

  return (
    <div
      className={`bg-white border border-slate-200 rounded-lg overflow-hidden ${
        motionPaused ? 'sprout-motion-paused' : ''
      }`}
    >
      {/* Top Interactive Tree Controls */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md"
            role="group"
            aria-label="Tree layout mode"
          >
            <button
              type="button"
              onClick={() => {
                setMode('canopy');
                handleResetCamera();
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                mode === 'canopy'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Organic Canopy
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('branches');
                handleResetCamera();
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                mode === 'branches'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Branch Map
            </button>
          </div>

          <div
            className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md"
            role="group"
            aria-label="API key necessity filter"
          >
            <button
              type="button"
              onClick={() => onChangeKeyFilter('ALL')}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                keyFilter === 'ALL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Keys
            </button>
            <button
              type="button"
              onClick={() => onChangeKeyFilter('zero_key')}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                keyFilter === 'zero_key'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Zero-Key ({keyCounts.zero})
            </button>
            <button
              type="button"
              onClick={() => onChangeKeyFilter('necessary_key')}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                keyFilter === 'necessary_key'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Necessary ({keyCounts.necessary})
            </button>
            <button
              type="button"
              onClick={() => onChangeKeyFilter('unnecessary_key')}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                keyFilter === 'unnecessary_key'
                  ? 'bg-white text-rose-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unneeded ({keyCounts.unnecessary})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {focusedBranch !== 'ALL' && (
            <button
              type="button"
              onClick={() => {
                onChangeFocusedBranch('ALL');
                handleResetCamera();
              }}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0"
            >
              All Branches
            </button>
          )}
          <button
            type="button"
            onClick={handleReplayGrowth}
            title="Replay tree growth animation from root to leaves"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Replay Growth</span>
          </button>
          <button
            type="button"
            onClick={() => setMotionPaused((p) => !p)}
            aria-label={motionPaused ? 'Play tree animations' : 'Pause tree animations'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {motionPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{motionPaused ? 'Play' : 'Pause'}</span>
          </button>
          <div className="inline-flex items-center border border-slate-300 rounded-md bg-white overflow-hidden">
            <button
              type="button"
              aria-label="Zoom out tree"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
              className="p-1.5 text-slate-600 hover:bg-slate-50 border-r border-slate-200"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset tree zoom"
              onClick={handleResetCamera}
              className="px-2 py-1 text-[11px] font-mono tabular-nums text-slate-700 hover:bg-slate-50 border-r border-slate-200"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in tree"
              onClick={() => setZoom((z) => Math.min(2.1, Number((z + 0.15).toFixed(2))))}
              className="p-1.5 text-slate-600 hover:bg-slate-50"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            aria-label="Fit tree to viewport"
            onClick={handleResetCamera}
            className="p-1.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* API Key Hygiene Action Banner (only surfaces when active unnecessary keys exist) */}
      {activeUnnecessaryCount > 0 && onPruneUnneededKeys && (
        <div className="px-4 py-2.5 border-b border-amber-200 bg-amber-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-950">
            <KeyRound className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>
              <strong>{activeUnnecessaryCount}</strong> active MCP server(s) rely on an unnecessary paid API key where zero-key local tools exist.
            </span>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onPruneUnneededKeys}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Hibernate Unneeded Key MCPs</span>
          </button>
        </div>
      )}

      {/* Living SVG Canvas */}
      <div className="relative bg-[#F8FAFC]">
        {layout.branches.length === 0 ? (
          <div className="h-[420px] flex flex-col items-center justify-center p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">
              No capability nodes match the current tree filters.
            </p>
            <button
              type="button"
              onClick={() => {
                onChangeFocusedBranch('ALL');
                onChangeKeyFilter('ALL');
              }}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              Show full living tree
            </button>
          </div>
        ) : (
          <svg
            key={`${mode}-${focusedBranch}-${growthCycle}`}
            data-testid="live-capability-tree-svg"
            role="img"
            aria-label="Live animated Sprout-OS capability tree visualization"
            viewBox={`${viewBoxX.toFixed(1)} ${viewBoxY.toFixed(1)} ${viewBoxWidth.toFixed(1)} ${viewBoxHeight.toFixed(1)}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className={`w-full block select-none ${
              mode === 'branches' ? 'min-h-[540px] max-h-[680px]' : 'h-[560px]'
            } ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          >
            <defs>
              {/* Subtle technical botanical dot-grid */}
              <pattern
                id="sprout-grid-dots"
                width="28"
                height="28"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="1.5" cy="1.5" r="1" fill="#CBD5E1" opacity="0.55" />
              </pattern>

              <linearGradient id="sprout-trunk-grad" x1="0%" y1="100%" x2="0%" y2="0%">
                <stop offset="0%" stopColor="#0F172A" />
                <stop offset="55%" stopColor="#1E293B" />
                <stop offset="100%" stopColor="#0F766E" />
              </linearGradient>

              <linearGradient id="sprout-limb-grad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#0F766E" />
                <stop offset="100%" stopColor="#14B8A6" />
              </linearGradient>

              <radialGradient id="sprout-canopy-halo" cx="50%" cy="42%" r="52%">
                <stop offset="0%" stopColor="#0D9488" stopOpacity="0.08" />
                <stop offset="70%" stopColor="#059669" stopOpacity="0.03" />
                <stop offset="100%" stopColor="#F8FAFC" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Canvas background & subtle architectural grid */}
            <rect
              x={-400}
              y={-400}
              width={layout.width + 800}
              height={layout.height + 800}
              fill="url(#sprout-grid-dots)"
            />

            {mode === 'canopy' && (
              <>
                <ellipse
                  cx={layout.width / 2}
                  cy={245}
                  rx={430}
                  ry={215}
                  fill="url(#sprout-canopy-halo)"
                />
                {/* Clean ground baseline under root trunk */}
                <line
                  x1={110}
                  y1={layout.rootY + 14}
                  x2={layout.width - 110}
                  y2={layout.rootY + 14}
                  stroke="#CBD5E1"
                  strokeWidth="1.5"
                  strokeDasharray="4 6"
                />
                {/* Subtle organic roots anchoring into the host budget */}
                <path
                  d={`M ${layout.rootX} ${layout.rootY + 6} Q ${layout.rootX - 42} ${layout.rootY + 16}, ${layout.rootX - 96} ${layout.rootY + 26}`}
                  fill="none"
                  stroke="#64748B"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  pathLength={1}
                  className="sprout-path-grow"
                />
                <path
                  d={`M ${layout.rootX} ${layout.rootY + 6} Q ${layout.rootX + 42} ${layout.rootY + 16}, ${layout.rootX + 96} ${layout.rootY + 26}`}
                  fill="none"
                  stroke="#64748B"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  pathLength={1}
                  className="sprout-path-grow"
                />
              </>
            )}

            {/* Main Sprout-OS Core Trunk */}
            <path
              id={`sprout-trunk-${growthCycle}`}
              d={layout.trunkPathD}
              fill="none"
              stroke="url(#sprout-trunk-grad)"
              strokeWidth={mode === 'canopy' ? 11 : 6}
              strokeLinecap="round"
              pathLength={1}
              className="sprout-path-grow"
            />

            {/* Primary Branches */}
            {layout.branches.map((branch) => {
              const isFocused = focusedBranch === branch.branchId;
              const branchPathId = `branch-path-${branch.branchId}-${growthCycle}`;
              const hasLive = branch.liveCount > 0;
              return (
                <g key={branch.branchId}>
                  <path
                    id={branchPathId}
                    d={branch.pathD}
                    fill="none"
                    stroke={isFocused ? '#0F766E' : hasLive ? '#0F766E' : '#94A3B8'}
                    strokeOpacity={isFocused ? 0.95 : hasLive ? 0.72 : 0.45}
                    strokeWidth={isFocused ? branch.strokeWidth + 1.5 : branch.strokeWidth}
                    strokeLinecap="round"
                    pathLength={1}
                    className="sprout-path-grow"
                    style={{ animationDelay: `${branch.orderIndex * 65}ms` }}
                  />

                  {/* Live animated sap pulse traveling up active branches */}
                  {!motionPaused && hasLive && (
                    <circle r="3.2" fill="#10B981" opacity="0">
                      <animateMotion
                        dur={`${(2.8 + (branch.orderIndex % 3) * 0.6).toFixed(1)}s`}
                        repeatCount="indefinite"
                        begin={`${(branch.orderIndex * 0.35).toFixed(2)}s`}
                        path={branch.pathD}
                      />
                      <animate
                        attributeName="opacity"
                        values="0;0.9;0.9;0"
                        keyTimes="0;0.1;0.86;1"
                        dur={`${(2.8 + (branch.orderIndex % 3) * 0.6).toFixed(1)}s`}
                        repeatCount="indefinite"
                        begin={`${(branch.orderIndex * 0.35).toFixed(2)}s`}
                      />
                    </circle>
                  )}
                </g>
              );
            })}

            {/* Twigs connecting Branches to Leaves */}
            {layout.leaves.map((leaf) => {
              const isSelected = leaf.node.canonical_id === selectedId;
              const isHovered = hoveredLeaf?.node.canonical_id === leaf.node.canonical_id;
              const colors = VERDICT_COLORS[leaf.verdict] ?? VERDICT_COLORS.STAGE_ON_DEMAND;
              return (
                <g key={`twig-${leaf.node.canonical_id}`}>
                  <path
                    d={leaf.twigPathD}
                    fill="none"
                    stroke={
                      isSelected || isHovered
                        ? '#0F172A'
                        : leaf.apiKeyPolicy === 'unnecessary_key'
                          ? '#E11D48'
                          : colors.stroke
                    }
                    strokeWidth={isSelected || isHovered ? 2.2 : 1.25}
                    strokeOpacity={isSelected || isHovered ? 0.95 : 0.45}
                    strokeDasharray={leaf.apiKeyPolicy === 'unnecessary_key' ? '3 3' : undefined}
                    strokeLinecap="round"
                    pathLength={1}
                    className="sprout-twig-grow"
                    style={{ animationDelay: `${leaf.staggerMs}ms` }}
                  />
                  {/* Live pulse along active/live leaves */}
                  {!motionPaused && leaf.verdict === 'ALREADY_LIVE' && (
                    <circle r="2.2" fill="#059669" opacity="0">
                      <animateMotion
                        dur="2.4s"
                        repeatCount="indefinite"
                        begin={`${((leaf.staggerMs % 1500) / 1000).toFixed(2)}s`}
                        path={leaf.twigPathD}
                      />
                      <animate
                        attributeName="opacity"
                        values="0;0.85;0.85;0"
                        keyTimes="0;0.12;0.84;1"
                        dur="2.4s"
                        repeatCount="indefinite"
                        begin={`${((leaf.staggerMs % 1500) / 1000).toFixed(2)}s`}
                      />
                    </circle>
                  )}
                </g>
              );
            })}

            {/* Branch Hub Nodes (Clickable to Focus/Expand) */}
            {layout.branches.map((branch, branchIdx) => {
              const isFocused = focusedBranch === branch.branchId;
              const labelYOffset = mode === 'canopy' ? 24 : -14;
              const boxWidth = Math.max(82, Math.min(124, branch.label.length * 6.6 + 16));
              return (
                <g
                  key={`hub-${branch.branchId}`}
                  data-tree-interactive="true"
                  role="button"
                  tabIndex={0}
                  aria-label={`Focus branch ${branch.label} (${branch.totalNodes} capabilities, ${branch.liveCount} live)`}
                  onClick={() =>
                    onChangeFocusedBranch(isFocused ? 'ALL' : branch.branchId)
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChangeFocusedBranch(isFocused ? 'ALL' : branch.branchId);
                    }
                  }}
                  transform={`translate(${branch.x}, ${branch.y})`}
                  className="sprout-node-root cursor-pointer focus:outline-none"
                >
                  <g
                    className="sprout-hub-enter"
                    style={{ animationDelay: `${Math.min(branchIdx * 45, 220)}ms` }}
                  >
                    <g className="sprout-node-hoverable">
                      <circle
                        r={isFocused ? 18 : 15}
                        fill="none"
                        stroke="#0F766E"
                        strokeWidth="1.5"
                        pointerEvents="none"
                        className="sprout-hover-halo"
                      />
                      <circle
                        r={isFocused ? 14 : 11}
                        fill={isFocused ? '#0F766E' : '#FFFFFF'}
                        stroke={isFocused ? '#0F172A' : '#0F766E'}
                        strokeWidth={isFocused ? 2.2 : 1.8}
                      />
                      <text
                        textAnchor="middle"
                        y="3.5"
                        className="font-mono tabular-nums text-[10px] font-semibold"
                        fill={isFocused ? '#FFFFFF' : '#0F172A'}
                      >
                        {branch.totalNodes}
                      </text>
                    </g>
                    <g transform={`translate(0, ${labelYOffset})`}>
                      <rect
                        x={-(boxWidth / 2)}
                        y={-9.5}
                        width={boxWidth}
                        height={18}
                        rx={4}
                        fill="#FFFFFF"
                        fillOpacity="0.95"
                        stroke={isFocused ? '#0F766E' : '#CBD5E1'}
                        strokeWidth="1"
                      />
                      <text
                        textAnchor="middle"
                        y="3"
                        className="text-[10.5px] font-semibold"
                        fill="#0F172A"
                      >
                        {branch.label}
                      </text>
                    </g>
                  </g>
                </g>
              );
            })}

            {/* Leaf & MCP Capability Nodes */}
            {layout.leaves.map((leaf) => {
              const isSelected = leaf.node.canonical_id === selectedId;
              const isHovered = hoveredLeaf?.node.canonical_id === leaf.node.canonical_id;
              const showLabel = leaf.showLabelByDefault || isSelected || isHovered;
              const isUnneededKey = leaf.apiKeyPolicy === 'unnecessary_key';
              const isNecessaryKey = leaf.apiKeyPolicy === 'necessary_key';

              return (
                <g
                  key={`leaf-${leaf.node.canonical_id}`}
                  data-tree-interactive="true"
                  role="button"
                  tabIndex={0}
                  aria-label={`${leaf.node.name} — ${VERDICT_LABELS[leaf.verdict]}, ${keyPolicyLabel(leaf.apiKeyPolicy)}, ${leaf.node.ram_footprint_mb} MB RAM`}
                  onClick={() => onSelectNode(leaf.node.canonical_id)}
                  onMouseEnter={() => setHoveredLeaf(leaf)}
                  onMouseLeave={() => setHoveredLeaf((prev) => (prev?.node.canonical_id === leaf.node.canonical_id ? null : prev))}
                  onFocus={() => setHoveredLeaf(leaf)}
                  onBlur={() => setHoveredLeaf((prev) => (prev?.node.canonical_id === leaf.node.canonical_id ? null : prev))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectNode(leaf.node.canonical_id);
                    }
                  }}
                  transform={`translate(${leaf.x}, ${leaf.y})`}
                  className="sprout-node-root cursor-pointer focus:outline-none"
                >
                  {/* Animated growth + gentle canopy breeze + crisp hover scale wrappers */}
                  <g
                    className="sprout-leaf-bloom"
                    style={{ animationDelay: `${leaf.staggerMs}ms` }}
                  >
                    <g
                      className={mode === 'canopy' ? 'sprout-leaf-sway' : undefined}
                      style={{ animationDelay: `${(leaf.staggerMs % 2400)}ms` }}
                    >
                      <g className="sprout-node-hoverable">
                        {/* Subtle hover/focus halo ring */}
                        <circle
                          r={leaf.radius + 5.5}
                          fill="none"
                          stroke={isUnneededKey ? '#E11D48' : '#0F766E'}
                          strokeWidth="1.4"
                          pointerEvents="none"
                          className="sprout-hover-halo"
                        />

                        {/* Selection pulse ring */}
                        {isSelected && (
                          <circle
                            r={leaf.radius + 7}
                            fill="none"
                            stroke="#0F766E"
                            strokeWidth="1.8"
                            className="sprout-selected-pulse"
                          />
                        )}

                        {/* Unnecessary API Key dashed warning halo */}
                        {isUnneededKey && (
                          <circle
                            r={leaf.radius + 4.5}
                            fill="none"
                            stroke="#E11D48"
                            strokeWidth="1.3"
                            strokeDasharray="2.5 2.5"
                          />
                        )}

                        {renderNodeShape(leaf, isSelected || isHovered)}

                        {/* Compact Key Indicator dot ONLY when a key is involved (necessary or unneeded) */}
                        {(isNecessaryKey || isUnneededKey) && (
                          <g transform={`translate(${(leaf.radius * 0.78).toFixed(1)}, ${(-leaf.radius * 0.78).toFixed(1)})`}>
                            <circle
                              r="3.8"
                              fill={isUnneededKey ? '#E11D48' : '#0F766E'}
                              stroke="#FFFFFF"
                              strokeWidth="1"
                            />
                            <text
                              textAnchor="middle"
                              y="2.3"
                              fill="#FFFFFF"
                              className="font-mono text-[6.5px] font-bold"
                            >
                              {isUnneededKey ? '!' : 'K'}
                            </text>
                          </g>
                        )}
                      </g>
                    </g>
                  </g>

                  {/* Readable Node Label */}
                  {showLabel && (
                    <g transform={`translate(${(leaf.labelX - leaf.x).toFixed(1)}, ${(leaf.labelY - leaf.y).toFixed(1)})`}>
                      <text
                        textAnchor={leaf.labelAnchor}
                        className={`text-[10.5px] ${
                          isSelected || isHovered ? 'font-bold' : 'font-medium'
                        }`}
                        fill={isSelected || isHovered ? '#0F172A' : '#334155'}
                        paintOrder="stroke"
                        stroke="#F8FAFC"
                        strokeWidth="3.5"
                        strokeLinejoin="round"
                      >
                        {shortNodeName(leaf.node.name, mode === 'branches' ? 30 : 20)}
                        {mode === 'branches'
                          ? ` · ${leaf.node.ram_footprint_mb}MB · ${keyPolicyLabel(leaf.apiKeyPolicy)}`
                          : ''}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Sprout-OS Root Trunk Core Card */}
            <g transform={`translate(${layout.rootX}, ${layout.rootY})`}>
              <rect
                x={mode === 'canopy' ? -86 : -76}
                y={-20}
                width={mode === 'canopy' ? 172 : 152}
                height={40}
                rx={6}
                fill="#0F172A"
                stroke="#0F766E"
                strokeWidth="1.5"
              />
              <text
                textAnchor="middle"
                y="-3"
                fill="#FFFFFF"
                className="text-[11.5px] font-bold"
              >
                Sprout-OS Core
              </text>
              <text
                textAnchor="middle"
                y="12"
                fill="#99F6E4"
                className="font-mono tabular-nums text-[9.5px]"
              >
                {tree.counts.ALREADY_LIVE} live · {tree.env.free_ram_gb}/{tree.env.total_ram_gb} GB RAM
              </text>
            </g>
          </svg>
        )}

        {/* Quiet Floating Bottom-Left Active Node Readout */}
        {activeNode && (
          <div className="px-4 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <span className="font-semibold text-slate-900 truncate max-w-[260px]">
                {activeNode.name}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono text-slate-600">{activeNode.integration_type}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700">
                {activeNode.ram_footprint_mb} MB RAM
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span
                className={`font-semibold ${keyPolicyTextClass(
                  activeNode.api_key_policy ?? 'zero_key',
                )}`}
              >
                {keyPolicyLabel(activeNode.api_key_policy ?? 'zero_key')}
              </span>
              {activeNode.zero_key_alternative && (
                <>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="text-slate-600 truncate max-w-[340px]">
                    {activeNode.zero_key_alternative}
                  </span>
                </>
              )}
            </div>

            {layout.hiddenLeafCount > 0 && (
              <span className="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                Click any branch hub to expand +{layout.hiddenLeafCount} more leaves
              </span>
            )}
          </div>
        )}
      </div>

      {/* Compact Legend Footer */}
      <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
              <path
                d="M 0 -6 C 4 -2, 4 3, 0 5 C -4 3, -4 -2, 0 -6 Z"
                fill="#059669"
                stroke="#047857"
                strokeWidth="1.2"
              />
            </svg>
            <span>Skill / CLI</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
              <polygon
                points="5,-3 5,3 0,6 -5,3 -5,-3 0,-6"
                fill="#0F766E"
                stroke="#115E59"
                strokeWidth="1.2"
              />
            </svg>
            <span>MCP Server</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
              <circle r="4.5" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.4" />
            </svg>
            <span>Staged / Plugin</span>
          </span>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span className="text-emerald-700 font-medium">Solid = Zero Key</span>
          <span className="text-teal-700 font-medium">K = Necessary Key (vault://)</span>
          <span className="text-rose-700 font-medium">Dashed ! = Unneeded Key</span>
        </div>

        <span className="font-mono tabular-nums text-slate-500">
          {layout.leaves.length} shown / {nodes.length} filtered · drag canvas to pan
        </span>
      </div>
    </div>
  );
}

/**
 * Compact live animated SVG tree preview for Mission Control.
 */
export function MiniLiveTreeSvg({
  tree,
  onOpenFullTree,
}: {
  tree: TreeFile;
  onOpenFullTree: () => void;
}) {
  const layout = useMemo(
    () =>
      computeLiveTreeLayout(tree.nodes, {
        mode: 'canopy',
        maxLeavesPerBranch: 5,
        branchLabels: BRANCH_LABELS,
      }),
    [tree.nodes],
  );

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden h-full flex flex-col">
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">
            Live Capability Tree Canopy
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time animated SVG map of {tree.nodes.length} skills, plugins, and MCP servers branching from Sprout-OS Core.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenFullTree}
          className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
        >
          Open Interactive Tree
        </button>
      </div>

      <div className="bg-[#F8FAFC] flex-1 flex items-center">
        <svg
          data-testid="mini-live-tree-svg"
          role="img"
          aria-label="Live Sprout-OS capability tree preview"
          viewBox={`55 55 ${layout.width - 110} ${layout.height - 90}`}
          className="w-full h-[275px] block"
        >
          <path
            d={layout.trunkPathD}
            fill="none"
            stroke="#0F172A"
            strokeWidth="9"
            strokeLinecap="round"
            pathLength={1}
            className="sprout-path-grow"
          />

          {layout.branches.map((branch) => (
            <g key={branch.branchId}>
              <path
                d={branch.pathD}
                fill="none"
                stroke={branch.liveCount > 0 ? '#0F766E' : '#94A3B8'}
                strokeOpacity={branch.liveCount > 0 ? 0.72 : 0.4}
                strokeWidth={branch.strokeWidth}
                strokeLinecap="round"
                pathLength={1}
                className="sprout-path-grow"
              />
              {branch.liveCount > 0 && (
                <circle r="3" fill="#10B981" opacity="0">
                  <animateMotion
                    dur={`${(2.8 + (branch.orderIndex % 3) * 0.6).toFixed(1)}s`}
                    repeatCount="indefinite"
                    path={branch.pathD}
                  />
                  <animate
                    attributeName="opacity"
                    values="0;0.9;0.9;0"
                    keyTimes="0;0.1;0.85;1"
                    dur={`${(2.8 + (branch.orderIndex % 3) * 0.6).toFixed(1)}s`}
                    repeatCount="indefinite"
                  />
                </circle>
              )}
            </g>
          ))}

          {layout.leaves.map((leaf) => {
            const colors = VERDICT_COLORS[leaf.verdict] ?? VERDICT_COLORS.STAGE_ON_DEMAND;
            return (
              <g key={leaf.node.canonical_id}>
                <path
                  d={leaf.twigPathD}
                  fill="none"
                  stroke={leaf.apiKeyPolicy === 'unnecessary_key' ? '#E11D48' : colors.stroke}
                  strokeWidth="1.2"
                  strokeOpacity="0.45"
                  strokeDasharray={leaf.apiKeyPolicy === 'unnecessary_key' ? '3 3' : undefined}
                />
                <g transform={`translate(${leaf.x}, ${leaf.y})`} className="sprout-leaf-sway">
                  {renderNodeShape(leaf, false)}
                </g>
              </g>
            );
          })}

          {layout.branches.map((branch) => (
            <g key={`mini-hub-${branch.branchId}`} transform={`translate(${branch.x}, ${branch.y})`}>
              <circle r="9" fill="#FFFFFF" stroke="#0F766E" strokeWidth="1.6" />
              <text
                textAnchor="middle"
                y="3"
                fill="#0F172A"
                className="font-mono tabular-nums text-[9px] font-semibold"
              >
                {branch.totalNodes}
              </text>
              <text
                textAnchor="middle"
                y="21"
                fill="#334155"
                paintOrder="stroke"
                stroke="#F8FAFC"
                strokeWidth="3"
                className="text-[10px] font-semibold"
              >
                {branch.label}
              </text>
            </g>
          ))}

          <g transform={`translate(${layout.rootX}, ${layout.rootY - 10})`}>
            <rect
              x={-72}
              y={-15}
              width={144}
              height={30}
              rx={5}
              fill="#0F172A"
              stroke="#0F766E"
              strokeWidth="1.4"
            />
            <text textAnchor="middle" y="4" fill="#FFFFFF" className="text-[11px] font-bold">
              Sprout-OS ({tree.counts.ALREADY_LIVE} live)
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
}
