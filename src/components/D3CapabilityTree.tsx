import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  KeyRound,
  Maximize2,
  ShieldCheck,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ApiKeyPolicy } from '../lib/apiKeyHygiene';
import {
  buildFullCapabilityHierarchy,
  collectAllCollapsibleIds,
  createInitialCollapsedIds,
  findAncestorIdsForLeaf,
  pruneHierarchyByCollapsed,
  toggleCollapsedId,
  type D3CapabilityDatum,
} from '../lib/d3CapabilityHierarchy';
import type { TreeFile, TreeNode, Verdict } from '../lib/types';
import { BRANCH_LABELS, VERDICT_LABELS } from './verdictStyles';

export type D3TreeLayoutMode = 'tidy' | 'radial';

interface D3CapabilityTreeProps {
  tree: TreeFile;
  nodes: TreeNode[];
  selectedId: string | null;
  onSelectNode: (canonicalId: string) => void;
  focusedBranch: string;
  keyFilter: 'ALL' | ApiKeyPolicy;
  onChangeKeyFilter: (filter: 'ALL' | ApiKeyPolicy) => void;
  activeUnnecessaryCount?: number;
  onPruneUnneededKeys?: () => void;
  busyAction?: string | null;
}

const VERDICT_PALETTE: Record<Verdict, { fill: string; stroke: string; text: string }> = {
  ALREADY_LIVE: { fill: '#059669', stroke: '#047857', text: '#065F46' },
  AUTO_GRAFT: { fill: '#0F766E', stroke: '#115E59', text: '#115E59' },
  REPLACE_CANDIDATE: { fill: '#0D9488', stroke: '#0F766E', text: '#0F766E' },
  STAGE_ON_DEMAND: { fill: '#FEF3C7', stroke: '#D97706', text: '#B45309' },
  SKIP_OVERLAP: { fill: '#F1F5F9', stroke: '#94A3B8', text: '#475569' },
  REJECT_HW_OR_RISK: { fill: '#FFE4E6', stroke: '#E11D48', text: '#BE123C' },
};

const SVG_WIDTH = 960;
const SVG_HEIGHT = 590;
const ANIMATION_MS = 380;

function shortLabel(name: string, maxLen = 28): string {
  const clean = name.includes('/') ? name.split('/').slice(-1)[0] : name;
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function keyPolicyLabel(policy?: ApiKeyPolicy): string {
  if (policy === 'necessary_key') return 'Necessary Key';
  if (policy === 'unnecessary_key') return 'Unneeded Key';
  return 'Zero Key';
}

function radialPoint(angle: number, radius: number): [number, number] {
  return [radius * Math.cos(angle - Math.PI / 2), radius * Math.sin(angle - Math.PI / 2)];
}

function getNodeCoords(
  node: d3.HierarchyPointNode<D3CapabilityDatum>,
  mode: D3TreeLayoutMode,
): { px: number; py: number } {
  if (mode === 'radial') {
    const [rx, ry] = radialPoint(node.x, node.y);
    return { px: rx, py: ry };
  }
  return { px: node.y, py: node.x };
}

function hexagonPath(r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = ((i * 60 - 30) * Math.PI) / 180;
    pts.push(`${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

function leafTeardropPath(r: number): string {
  const w = r * 1.15;
  const h = r * 1.25;
  return `M ${h.toFixed(1)} 0 C ${(h * 0.35).toFixed(1)} ${w.toFixed(1)}, ${(-h * 0.65).toFixed(1)} ${w.toFixed(1)}, ${(-h * 0.95).toFixed(1)} 0 C ${(-h * 0.65).toFixed(1)} ${(-w).toFixed(1)}, ${(h * 0.35).toFixed(1)} ${(-w).toFixed(1)}, ${h.toFixed(1)} 0 Z`;
}

function buildNodeGlyphPath(d: D3CapabilityDatum): string {
  if (d.kind === 'root') return hexagonPath(12);
  if (d.kind === 'branch') return hexagonPath(8.5);
  if (d.kind === 'group') {
    const r = 6.5;
    return `M 0 ${-r} L ${r} 0 L 0 ${r} L ${-r} 0 Z`;
  }
  const itype = (d.integrationType ?? '').toLowerCase();
  if (itype.includes('mcp')) return hexagonPath(7);
  if (itype === 'skill' || itype === 'skill_md' || itype === 'cli_wrapper') {
    return leafTeardropPath(6.2);
  }
  const r = 6;
  return `M ${-r},0 A ${r},${r} 0 1,0 ${r},0 A ${r},${r} 0 1,0 ${-r},0 Z`;
}

function getNodeFill(d: D3CapabilityDatum, isSelected: boolean): string {
  if (d.kind === 'root') return '#0F172A';
  if (d.kind === 'branch') return d.collapsed ? '#0F766E' : '#FFFFFF';
  if (d.kind === 'group') {
    if (d.collapsed && d.verdict) return VERDICT_PALETTE[d.verdict].stroke;
    return '#FFFFFF';
  }
  if (isSelected) return '#0F766E';
  return d.verdict ? VERDICT_PALETTE[d.verdict].fill : '#F1F5F9';
}

function getNodeStroke(d: D3CapabilityDatum, isSelected: boolean, onLineage: boolean): string {
  if (isSelected) return '#0F172A';
  if (d.kind === 'root') return '#0F766E';
  if (d.kind === 'branch') return onLineage ? '#0F766E' : '#0F766E';
  if (d.kind === 'group') return d.verdict ? VERDICT_PALETTE[d.verdict].stroke : '#64748B';
  if (d.apiKeyPolicy === 'unnecessary_key') return '#E11D48';
  return d.verdict ? VERDICT_PALETTE[d.verdict].stroke : '#64748B';
}

function buildLinkPath(
  source: { px: number; py: number },
  target: { px: number; py: number },
  mode: D3TreeLayoutMode,
): string {
  if (mode === 'radial') {
    const mx = (source.px + target.px) * 0.5;
    const my = (source.py + target.py) * 0.5;
    return `M ${source.px.toFixed(1)},${source.py.toFixed(1)} Q ${(mx * 0.85).toFixed(1)},${(my * 0.85).toFixed(1)} ${target.px.toFixed(1)},${target.py.toFixed(1)}`;
  }
  const midX = (source.px + target.px) / 2;
  return `M ${source.px.toFixed(1)},${source.py.toFixed(1)} C ${midX.toFixed(1)},${source.py.toFixed(1)} ${midX.toFixed(1)},${target.py.toFixed(1)} ${target.px.toFixed(1)},${target.py.toFixed(1)}`;
}

function describeNodeAria(d: D3CapabilityDatum): string {
  if (d.kind === 'root') {
    return `${d.name}, ${d.totalDescendants} capabilities total, ${d.liveDescendants} live`;
  }
  if (d.kind === 'branch' || d.kind === 'group') {
    const state = d.collapsed ? 'collapsed, activate to expand' : 'expanded, activate to collapse';
    return `${d.name}, ${d.totalDescendants} capabilities (${d.liveDescendants} live), ${state}`;
  }
  const verdict = d.verdict ? VERDICT_LABELS[d.verdict] : '';
  return `${d.name}, ${verdict}, ${keyPolicyLabel(d.apiKeyPolicy)}, ${d.ramMb ?? 0} MB RAM`;
}

export function D3CapabilityTree({
  tree,
  nodes,
  selectedId,
  onSelectNode,
  focusedBranch,
  keyFilter,
  onChangeKeyFilter,
  activeUnnecessaryCount = 0,
  onPruneUnneededKeys,
  busyAction,
}: D3CapabilityTreeProps) {
  const [layoutMode, setLayoutMode] = useState<D3TreeLayoutMode>('tidy');
  const [osReducedMotion, setOsReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [userReducedMotion, setUserReducedMotion] = useState<boolean>(false);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [hoveredDatum, setHoveredDatum] = useState<D3CapabilityDatum | null>(null);
  const [visibleNodeCount, setVisibleNodeCount] = useState<number>(0);

  const effectiveReducedMotion = osReducedMotion || userReducedMotion;

  // Live listener for OS / browser prefers-reduced-motion media query changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setOsReducedMotion(mq.matches);
    const handler = (event: MediaQueryListEvent) => {
      setOsReducedMotion(event.matches);
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const fullHierarchy = useMemo(
    () =>
      buildFullCapabilityHierarchy(tree, nodes, {
        branchLabels: BRANCH_LABELS,
        verdictLabels: VERDICT_LABELS,
      }),
    [tree, nodes],
  );

  // Track collapsed branch/group IDs cleanly; reset sensibly when filter context changes
  const filterSignature = `${focusedBranch}|${keyFilter}|${nodes.length}`;
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() =>
    createInitialCollapsedIds(fullHierarchy, {
      expandSingleBranchId: focusedBranch !== 'ALL' ? focusedBranch : null,
    }),
  );

  const prevFilterSigRef = useRef<string>(filterSignature);
  useEffect(() => {
    if (prevFilterSigRef.current !== filterSignature) {
      prevFilterSigRef.current = filterSignature;
      setCollapsedIds(
        createInitialCollapsedIds(fullHierarchy, {
          expandSingleBranchId: focusedBranch !== 'ALL' ? focusedBranch : null,
        }),
      );
    }
  }, [filterSignature, fullHierarchy, focusedBranch]);

  const visibleHierarchy = useMemo(
    () => pruneHierarchyByCollapsed(fullHierarchy, collapsedIds),
    [fullHierarchy, collapsedIds],
  );

  const ancestorIds = useMemo(
    () => findAncestorIdsForLeaf(fullHierarchy, selectedId),
    [fullHierarchy, selectedId],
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

  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomLayerRef = useRef<SVGGElement | null>(null);
  const linksLayerRef = useRef<SVGGElement | null>(null);
  const nodesLayerRef = useRef<SVGGElement | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  // Remember previous node coordinates & click origin so expand/contract smoothly animates from parent
  const prevPositionsRef = useRef<Map<string, { px: number; py: number }>>(new Map());
  const toggleOriginRef = useRef<{ px: number; py: number } | null>(null);
  const lastBoundsRef = useRef<{ minX: number; maxX: number; minY: number; maxY: number } | null>(null);
  const hasAutoFittedRef = useRef<boolean>(false);

  // Keep latest callbacks in refs so D3 event listeners never go stale
  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  const fitCamera = useCallback(
    (animate: boolean, bounds?: { minX: number; maxX: number; minY: number; maxY: number }) => {
      if (!svgRef.current || !zoomBehaviorRef.current) return;
      const svgSel = d3.select(svgRef.current);
      const effectiveBounds = bounds ?? lastBoundsRef.current ?? undefined;
      const padX = 44;
      const padY = 42;
      let targetTransform: d3.ZoomTransform;

      if (
        effectiveBounds &&
        Number.isFinite(effectiveBounds.minX) &&
        Number.isFinite(effectiveBounds.maxX)
      ) {
        const leftExtent =
          layoutMode === 'radial' ? effectiveBounds.minX - 155 : effectiveBounds.minX - 132;
        const rightExtent =
          layoutMode === 'radial' ? effectiveBounds.maxX + 155 : effectiveBounds.maxX + 335;
        const topExtent =
          layoutMode === 'radial' ? effectiveBounds.minY - 125 : effectiveBounds.minY - 34;
        const bottomExtent =
          layoutMode === 'radial' ? effectiveBounds.maxY + 125 : effectiveBounds.maxY + 34;

        const contentW = Math.max(300, rightExtent - leftExtent);
        const contentH = Math.max(220, bottomExtent - topExtent);
        const scale = Math.max(
          0.42,
          Math.min(1.04, Math.min((SVG_WIDTH - padX) / contentW, (SVG_HEIGHT - padY) / contentH)),
        );
        const cx = (leftExtent + rightExtent) / 2;
        const cy = (topExtent + bottomExtent) / 2;
        const tx = SVG_WIDTH / 2 - cx * scale;
        const ty = SVG_HEIGHT / 2 - cy * scale;
        targetTransform = d3.zoomIdentity.translate(tx, ty).scale(scale);
      } else {
        targetTransform =
          layoutMode === 'radial'
            ? d3.zoomIdentity.translate(SVG_WIDTH / 2, SVG_HEIGHT / 2).scale(0.88)
            : d3.zoomIdentity.translate(128, SVG_HEIGHT / 2).scale(0.88);
      }

      if (animate && !effectiveReducedMotion) {
        svgSel
          .transition()
          .duration(ANIMATION_MS)
          .ease(d3.easeCubicOut)
          .call(zoomBehaviorRef.current.transform, targetTransform);
      } else {
        svgSel.call(zoomBehaviorRef.current.transform, targetTransform);
      }
    },
    [effectiveReducedMotion, layoutMode],
  );

  // Mount D3 Zoom behavior once
  useEffect(() => {
    if (!svgRef.current || !zoomLayerRef.current) return;
    const svgSel = d3.select(svgRef.current);
    const zoomLayerSel = d3.select(zoomLayerRef.current);

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.4, 2.4])
      .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        zoomLayerSel.attr('transform', event.transform.toString());
        setZoomPct(Math.round(event.transform.k * 100));
      });

    zoomBehaviorRef.current = zoomBehavior;
    svgSel.call(zoomBehavior).on('dblclick.zoom', null);

    return () => {
      svgSel.on('.zoom', null);
    };
  }, []);

  // Re-fit when switching layout mode
  useEffect(() => {
    hasAutoFittedRef.current = false;
    prevPositionsRef.current.clear();
  }, [layoutMode, filterSignature]);

  // Core D3 hierarchical layout + smooth enter/update/exit transitions
  useEffect(() => {
    if (!linksLayerRef.current || !nodesLayerRef.current) return;

    const linksGroup = d3.select(linksLayerRef.current);
    const nodesGroup = d3.select(nodesLayerRef.current);

    const root = d3.hierarchy<D3CapabilityDatum>(visibleHierarchy);
    const descendantsCount = root.descendants().length;
    setVisibleNodeCount(descendantsCount);

    let layoutRoot: d3.HierarchyPointNode<D3CapabilityDatum>;
    if (layoutMode === 'radial') {
      const radialRadius = Math.max(210, Math.min(310, 175 + root.leaves().length * 5.2));
      const treeLayout = d3
        .tree<D3CapabilityDatum>()
        .size([2 * Math.PI, radialRadius])
        .separation((a, b) => (a.parent === b.parent ? 1.15 : 1.75) / Math.max(1, a.depth));
      layoutRoot = treeLayout(root);
    } else {
      const verticalSpacing = descendantsCount > 24 ? 26 : 32;
      const horizontalSpacing = 225;
      const treeLayout = d3
        .tree<D3CapabilityDatum>()
        .nodeSize([verticalSpacing, horizontalSpacing])
        .separation((a, b) => (a.parent === b.parent ? 1 : 1.38));
      layoutRoot = treeLayout(root);
    }

    const renderedNodes = layoutRoot.descendants();
    const renderedLinks = layoutRoot.links();

    const coordMap = new Map<string, { px: number; py: number }>();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const n of renderedNodes) {
      const coords = getNodeCoords(n, layoutMode);
      coordMap.set(n.data.id, coords);
      if (coords.px < minX) minX = coords.px;
      if (coords.px > maxX) maxX = coords.px;
      if (coords.py < minY) minY = coords.py;
      if (coords.py > maxY) maxY = coords.py;
    }

    const duration = effectiveReducedMotion ? 0 : ANIMATION_MS;
    const prevPositions = prevPositionsRef.current;

    const resolveOrigin = (
      node: d3.HierarchyPointNode<D3CapabilityDatum>,
    ): { px: number; py: number } => {
      if (toggleOriginRef.current) return toggleOriginRef.current;
      let cursor = node.parent;
      while (cursor) {
        const hit = prevPositions.get(cursor.data.id);
        if (hit) return hit;
        cursor = cursor.parent;
      }
      return coordMap.get(layoutRoot.data.id) ?? { px: 0, py: 0 };
    };

    // --- 1. LINKS (curved cubic Bezier paths with smooth expand/contract) ---
    const linkJoin = linksGroup
      .selectAll<SVGPathElement, d3.HierarchyPointLink<D3CapabilityDatum>>('path.d3-tree-link')
      .data(renderedLinks, (l) => `${l.source.data.id}->${l.target.data.id}`);

    const linkEnter = linkJoin
      .enter()
      .append('path')
      .attr('class', 'd3-tree-link')
      .attr('fill', 'none')
      .attr('stroke-linecap', 'round')
      .attr('d', (l) => {
        const o = resolveOrigin(l.target);
        return buildLinkPath(o, o, layoutMode);
      })
      .attr('opacity', duration === 0 ? 1 : 0);

    const linkMerge = linkEnter.merge(linkJoin);

    type LinkDatum = d3.HierarchyPointLink<D3CapabilityDatum>;
    const linkD = (l: LinkDatum) => {
      const s = coordMap.get(l.source.data.id) ?? { px: 0, py: 0 };
      const t = coordMap.get(l.target.data.id) ?? { px: 0, py: 0 };
      return buildLinkPath(s, t, layoutMode);
    };
    const linkStroke = (l: LinkDatum) => {
      const targetId = l.target.data.id;
      if (ancestorIds.has(targetId)) return '#0F766E';
      if (l.target.data.apiKeyPolicy === 'unnecessary_key') return '#E11D48';
      if (l.target.data.liveDescendants > 0) return '#0F766E';
      return '#94A3B8';
    };
    const linkStrokeWidth = (l: LinkDatum) => {
      if (ancestorIds.has(l.target.data.id)) return 2.4;
      if (l.target.data.kind === 'branch') return 2.1;
      return 1.35;
    };
    const linkStrokeOpacity = (l: LinkDatum) => {
      if (ancestorIds.has(l.target.data.id)) return 0.95;
      if (l.target.data.liveDescendants > 0) return 0.62;
      return 0.45;
    };
    const linkDash = (l: LinkDatum) =>
      l.target.data.apiKeyPolicy === 'unnecessary_key' ? '4 3' : null;

    if (duration === 0) {
      linkMerge
        .attr('d', linkD)
        .attr('stroke', linkStroke)
        .attr('stroke-width', linkStrokeWidth)
        .attr('stroke-opacity', linkStrokeOpacity)
        .attr('stroke-dasharray', linkDash)
        .attr('opacity', 1);
    } else {
      linkMerge
        .transition()
        .duration(duration)
        .ease(d3.easeCubicOut)
        .attr('d', linkD)
        .attr('stroke', linkStroke)
        .attr('stroke-width', linkStrokeWidth)
        .attr('stroke-opacity', linkStrokeOpacity)
        .attr('stroke-dasharray', linkDash)
        .attr('opacity', 1);
    }

    const linkExit = linkJoin.exit<d3.HierarchyPointLink<D3CapabilityDatum>>();
    if (duration === 0) {
      linkExit.remove();
    } else {
      linkExit
        .transition()
        .duration(duration)
        .ease(d3.easeCubicOut)
        .attr('opacity', 0)
        .attr('d', (l) => {
          const anchor =
            toggleOriginRef.current ??
            coordMap.get(l.source.data.id) ??
            prevPositions.get(l.source.data.id) ?? { px: 0, py: 0 };
          return buildLinkPath(anchor, anchor, layoutMode);
        })
        .remove();
    }

    // --- 2. NODES (Root, Branches, Groups, Capability Leaves) ---
    const nodeJoin = nodesGroup
      .selectAll<SVGGElement, d3.HierarchyPointNode<D3CapabilityDatum>>('g.d3-tree-node')
      .data(renderedNodes, (n) => n.data.id);

    const nodeEnter = nodeJoin
      .enter()
      .append('g')
      .attr('class', 'd3-tree-node cursor-pointer focus:outline-none')
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr('data-node-id', (n) => n.data.id)
      .attr('data-node-kind', (n) => n.data.kind)
      .attr('transform', (n) => {
        const o = resolveOrigin(n);
        return `translate(${o.px.toFixed(1)},${o.py.toFixed(1)})`;
      })
      .attr('opacity', duration === 0 ? 1 : 0);

    // Invisible hit-target rect stays directly on outer group so hit area never shifts on hover
    nodeEnter
      .append('rect')
      .attr('class', 'd3-node-hit')
      .attr('fill', 'transparent')
      .attr('x', -14)
      .attr('y', -12)
      .attr('width', 210)
      .attr('height', 24)
      .attr('rx', 4);

    // Separate entrance wrapper so fill-mode: both never blocks inner hover scaling
    const nodeEnterMotion = nodeEnter
      .append('g')
      .attr('class', 'd3-node-enter')
      .style('animation-delay', (n, idx) =>
        duration === 0 ? '0ms' : `${Math.min(n.depth * 42 + (idx % 8) * 16, 200)}ms`,
      );

    // Separate hover-scale wrapper around the geometric node glyph + halos
    const nodeEnterHover = nodeEnterMotion.append('g').attr('class', 'd3-node-hover');

    // Subtle hover focus halo ring (compositor opacity + scale transition)
    nodeEnterHover
      .append('circle')
      .attr('class', 'd3-node-hover-ring')
      .attr('fill', 'none')
      .attr('stroke', '#0F766E')
      .attr('stroke-width', 1.5)
      .attr('pointer-events', 'none');

    // Subtle selection halo circle
    nodeEnterHover
      .append('circle')
      .attr('class', 'd3-node-halo')
      .attr('fill', 'none')
      .attr('pointer-events', 'none');

    // Primary crisp geometric glyph (hexagon for MCPs/branches, leaf for skills, diamond for groups)
    nodeEnterHover.append('path').attr('class', 'd3-node-glyph');

    // Expand/collapse indicator or key warning dot
    nodeEnterHover
      .append('text')
      .attr('class', 'd3-node-inner-badge font-mono tabular-nums')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.33em')
      .attr('font-size', '9px')
      .attr('font-weight', '700')
      .attr('pointer-events', 'none');

    // Readable text label with subtle canvas stroke halo (outside hover scale so text stays crisp)
    nodeEnterMotion
      .append('text')
      .attr('class', 'd3-node-label')
      .attr('paint-order', 'stroke')
      .attr('stroke', '#F8FAFC')
      .attr('stroke-width', 3.5)
      .attr('stroke-linejoin', 'round');

    // Secondary metadata label (RAM / counts / key flag)
    nodeEnterMotion
      .append('text')
      .attr('class', 'd3-node-sublabel font-mono tabular-nums')
      .attr('paint-order', 'stroke')
      .attr('stroke', '#F8FAFC')
      .attr('stroke-width', 3)
      .attr('stroke-linejoin', 'round');

    const nodeMerge = nodeEnter.merge(nodeJoin);

    // Bind live click, keyboard, and hover interactions
    const activateNode = (n: d3.HierarchyPointNode<D3CapabilityDatum>) => {
      const coords = coordMap.get(n.data.id);
      if (n.data.kind === 'leaf' && n.data.treeNode) {
        onSelectNodeRef.current(n.data.treeNode.canonical_id);
        return;
      }
      if (n.data.kind === 'branch' || n.data.kind === 'group') {
        toggleOriginRef.current = coords ?? null;
        setCollapsedIds((prev) => toggleCollapsedId(prev, n.data.id));
      }
    };

    const setHoveredLinks = (hoveredId: string | null) => {
      linksGroup
        .selectAll<SVGPathElement, LinkDatum>('path.d3-tree-link')
        .classed(
          'is-hovered',
          (l) => Boolean(hoveredId && (l.source.data.id === hoveredId || l.target.data.id === hoveredId)),
        );
    };

    nodeMerge
      .attr('aria-label', (n) => describeNodeAria(n.data))
      .attr('aria-expanded', (n) =>
        n.data.kind === 'branch' || n.data.kind === 'group'
          ? n.data.collapsed
            ? 'false'
            : 'true'
          : null,
      )
      .on('click', (event: MouseEvent, n) => {
        event.stopPropagation();
        activateNode(n);
      })
      .on('keydown', (event: KeyboardEvent, n) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          activateNode(n);
        }
      })
      .on('mouseenter', (_event: MouseEvent, n) => {
        setHoveredDatum(n.data);
        setHoveredLinks(n.data.id);
      })
      .on('mouseleave', () => {
        setHoveredDatum(null);
        setHoveredLinks(null);
      })
      .on('focus', (_event: FocusEvent, n) => {
        setHoveredDatum(n.data);
        setHoveredLinks(n.data.id);
      })
      .on('blur', () => {
        setHoveredDatum(null);
        setHoveredLinks(null);
      });

    // Style hit-targets, halos, glyphs, badges, and text
    nodeMerge
      .select<SVGRectElement>('rect.d3-node-hit')
      .attr('x', (n) => {
        if (layoutMode === 'radial') return -14;
        if (n.data.kind === 'root') return -130;
        if ((n.data.kind === 'branch' || n.data.kind === 'group') && !n.data.collapsed) return -168;
        return -14;
      })
      .attr('width', (n) => {
        if (layoutMode === 'radial') return 28;
        if (n.data.kind === 'root') return 148;
        if ((n.data.kind === 'branch' || n.data.kind === 'group') && !n.data.collapsed) return 182;
        return 236;
      });

    nodeMerge
      .select<SVGCircleElement>('circle.d3-node-hover-ring')
      .attr('r', (n) => {
        if (n.data.kind === 'root') return 18.5;
        if (n.data.kind === 'branch') return 14;
        if (n.data.kind === 'group') return 12.5;
        return 11.5;
      })
      .attr('stroke', (n) =>
        n.data.apiKeyPolicy === 'unnecessary_key' ? '#E11D48' : '#0F766E',
      );

    nodeMerge
      .select<SVGCircleElement>('circle.d3-node-halo')
      .attr('r', (n) => {
        const isSelected = Boolean(n.data.treeNode && n.data.treeNode.canonical_id === selectedId);
        if (isSelected) return 12.5;
        if (n.data.apiKeyPolicy === 'unnecessary_key') return 11;
        return 0;
      })
      .attr('stroke', (n) => {
        const isSelected = Boolean(n.data.treeNode && n.data.treeNode.canonical_id === selectedId);
        if (isSelected) return '#0F766E';
        if (n.data.apiKeyPolicy === 'unnecessary_key') return '#E11D48';
        return 'none';
      })
      .attr('stroke-width', (n) => {
        const isSelected = Boolean(n.data.treeNode && n.data.treeNode.canonical_id === selectedId);
        return isSelected ? 2 : 1.4;
      })
      .attr('stroke-dasharray', (n) =>
        n.data.apiKeyPolicy === 'unnecessary_key' ? '3 2.5' : null,
      );

    nodeMerge
      .select<SVGPathElement>('path.d3-node-glyph')
      .attr('d', (n) => buildNodeGlyphPath(n.data))
      .attr('fill', (n) =>
        getNodeFill(n.data, Boolean(n.data.treeNode && n.data.treeNode.canonical_id === selectedId)),
      )
      .attr('stroke', (n) =>
        getNodeStroke(
          n.data,
          Boolean(n.data.treeNode && n.data.treeNode.canonical_id === selectedId),
          ancestorIds.has(n.data.id),
        ),
      )
      .attr('stroke-width', (n) => {
        const isSelected = Boolean(n.data.treeNode && n.data.treeNode.canonical_id === selectedId);
        if (isSelected || n.data.kind === 'root') return 2.2;
        if (n.data.kind === 'branch') return 1.8;
        return 1.5;
      });

    nodeMerge
      .select<SVGTextElement>('text.d3-node-inner-badge')
      .text((n) => {
        if (n.data.kind === 'root') return String(n.data.liveDescendants);
        if (n.data.kind === 'branch' || n.data.kind === 'group') {
          return n.data.collapsed ? '+' : '−';
        }
        if (n.data.apiKeyPolicy === 'unnecessary_key') return '!';
        if (n.data.apiKeyPolicy === 'necessary_key') return 'K';
        return '';
      })
      .attr('fill', (n) => {
        if (n.data.kind === 'root') return '#99F6E4';
        if (n.data.kind === 'branch' || n.data.kind === 'group') {
          return n.data.collapsed ? '#FFFFFF' : '#0F766E';
        }
        return n.data.apiKeyPolicy === 'unnecessary_key' ? '#BE123C' : '#FFFFFF';
      });

    nodeMerge
      .select<SVGTextElement>('text.d3-node-label')
      .text((n) => {
        if (n.data.kind === 'root') return n.data.name;
        if (n.data.kind === 'branch' || n.data.kind === 'group') {
          return n.data.collapsed
            ? `${n.data.name} (+${n.data.totalDescendants})`
            : `${n.data.name} (${n.data.totalDescendants})`;
        }
        return shortLabel(n.data.name, layoutMode === 'radial' ? 20 : 28);
      })
      .attr('font-size', (n) => {
        if (n.data.kind === 'root') return '12px';
        if (n.data.kind === 'branch') return '11.5px';
        return '11px';
      })
      .attr('font-weight', (n) => {
        const isSelected = Boolean(n.data.treeNode && n.data.treeNode.canonical_id === selectedId);
        if (isSelected || n.data.kind === 'root' || n.data.kind === 'branch') return '600';
        return '500';
      })
      .attr('fill', (n) => {
        const isSelected = Boolean(n.data.treeNode && n.data.treeNode.canonical_id === selectedId);
        if (isSelected) return '#0F766E';
        if (n.data.apiKeyPolicy === 'unnecessary_key') return '#9F1239';
        return '#0F172A';
      })
      .attr('text-anchor', (n) => {
        if (layoutMode === 'radial') {
          if (n.depth === 0) return 'middle';
          return n.x < Math.PI ? 'start' : 'end';
        }
        if (n.data.kind === 'root') return 'end';
        if ((n.data.kind === 'branch' || n.data.kind === 'group') && !n.data.collapsed) {
          return 'end';
        }
        return 'start';
      })
      .attr('x', (n) => {
        if (layoutMode === 'radial') {
          if (n.depth === 0) return 0;
          return n.x < Math.PI ? 12 : -12;
        }
        if (n.data.kind === 'root') return -18;
        if ((n.data.kind === 'branch' || n.data.kind === 'group') && !n.data.collapsed) {
          return -14;
        }
        return 14;
      })
      .attr('dy', (n) => (layoutMode === 'radial' && n.depth === 0 ? '24px' : '0.32em'))
      .attr('transform', (n) => {
        if (layoutMode !== 'radial' || n.depth === 0) return null;
        const deg = (n.x * 180) / Math.PI - 90;
        const flip = n.x >= Math.PI ? 180 : 0;
        return `rotate(${(deg + flip).toFixed(1)})`;
      });

    // Subtle secondary telemetry for leaves in tidy mode (RAM + Key tag)
    nodeMerge
      .select<SVGTextElement>('text.d3-node-sublabel')
      .text((n) => {
        if (layoutMode === 'radial') return '';
        if (n.data.kind === 'leaf') {
          const keyTag =
            n.data.apiKeyPolicy === 'unnecessary_key'
              ? 'Unneeded Key'
              : n.data.apiKeyPolicy === 'necessary_key'
                ? 'Necessary Key'
                : 'Zero Key';
          return `${n.data.ramMb ?? 0}MB · ${keyTag}`;
        }
        return '';
      })
      .attr('font-size', '9.5px')
      .attr('fill', (n) =>
        n.data.apiKeyPolicy === 'unnecessary_key'
          ? '#BE123C'
          : n.data.apiKeyPolicy === 'necessary_key'
            ? '#0F766E'
            : '#64748B',
      )
      .attr('x', (n) => {
        const labelLen = shortLabel(n.data.name, 28).length;
        return Math.max(142, 22 + labelLen * 6.3);
      })
      .attr('dy', '0.32em');

    // Animate node positions smoothly (or snap instantaneously when reduced-motion is enabled)
    if (duration === 0) {
      nodeMerge
        .attr('transform', (n) => {
          const c = coordMap.get(n.data.id) ?? { px: 0, py: 0 };
          return `translate(${c.px.toFixed(1)},${c.py.toFixed(1)})`;
        })
        .attr('opacity', 1);
    } else {
      nodeMerge
        .transition()
        .duration(duration)
        .ease(d3.easeCubicOut)
        .attr('transform', (n) => {
          const c = coordMap.get(n.data.id) ?? { px: 0, py: 0 };
          return `translate(${c.px.toFixed(1)},${c.py.toFixed(1)})`;
        })
        .attr('opacity', 1);
    }

    // Smooth contraction exit animation back toward parent node
    const nodeExit = nodeJoin.exit<d3.HierarchyPointNode<D3CapabilityDatum>>();
    if (duration === 0) {
      nodeExit.remove();
    } else {
      nodeExit
        .transition()
        .duration(duration)
        .ease(d3.easeCubicOut)
        .attr('transform', (n) => {
          const anchor =
            toggleOriginRef.current ??
            (n.parent ? coordMap.get(n.parent.data.id) : undefined) ??
            coordMap.get(layoutRoot.data.id) ?? { px: 0, py: 0 };
          return `translate(${anchor.px.toFixed(1)},${anchor.py.toFixed(1)})`;
        })
        .attr('opacity', 0)
        .remove();
    }

    // Persist new positions & bounds for the next transition cycle
    const wasToggle = toggleOriginRef.current !== null;
    prevPositionsRef.current = coordMap;
    toggleOriginRef.current = null;
    const currentBounds = { minX, maxX, minY, maxY };
    lastBoundsRef.current = currentBounds;

    // Auto-fit on initial render/layout change, and glide camera gently on branch expand/contract
    if (!hasAutoFittedRef.current) {
      hasAutoFittedRef.current = true;
      fitCamera(false, currentBounds);
    } else if (wasToggle) {
      fitCamera(true, currentBounds);
    }
  }, [visibleHierarchy, layoutMode, selectedId, ancestorIds, effectiveReducedMotion, fitCamera]);

  function handleZoomBy(factor: number) {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    const svgSel = d3.select(svgRef.current);
    if (effectiveReducedMotion) {
      svgSel.call(zoomBehaviorRef.current.scaleBy, factor);
    } else {
      svgSel
        .transition()
        .duration(180)
        .ease(d3.easeCubicOut)
        .call(zoomBehaviorRef.current.scaleBy, factor);
    }
  }

  function handleExpandAll() {
    toggleOriginRef.current = null;
    setCollapsedIds(new Set());
    hasAutoFittedRef.current = false;
  }

  function handleCollapseToBranches() {
    toggleOriginRef.current = null;
    setCollapsedIds(collectAllCollapsibleIds(fullHierarchy));
    hasAutoFittedRef.current = false;
  }

  const activeReadoutNode = useMemo(() => {
    if (hoveredDatum) return hoveredDatum;
    const selectedLeaf = nodes.find((n) => n.canonical_id === selectedId);
    if (!selectedLeaf) return null;
    return {
      id: `leaf:${selectedLeaf.canonical_id}`,
      name: selectedLeaf.name,
      kind: 'leaf' as const,
      verdict: selectedLeaf.verdict,
      apiKeyPolicy: selectedLeaf.api_key_policy ?? 'zero_key',
      integrationType: selectedLeaf.integration_type,
      ramMb: selectedLeaf.ram_footprint_mb,
      totalDescendants: 1,
      liveDescendants: selectedLeaf.verdict === 'ALREADY_LIVE' ? 1 : 0,
      unneededKeyDescendants: selectedLeaf.api_key_policy === 'unnecessary_key' ? 1 : 0,
      treeNode: selectedLeaf,
    };
  }, [hoveredDatum, nodes, selectedId]);

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md"
            role="group"
            aria-label="D3 tree layout"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('tidy')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'tidy'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hierarchy Tree
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('radial')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'radial'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Radial Tree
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
          <button
            type="button"
            onClick={handleExpandAll}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ChevronsUpDown className="w-3.5 h-3.5" />
            <span>Expand All</span>
          </button>
          <button
            type="button"
            onClick={handleCollapseToBranches}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ChevronsDownUp className="w-3.5 h-3.5" />
            <span>Collapse</span>
          </button>
          <button
            type="button"
            data-testid="d3-motion-toggle"
            onClick={() => setUserReducedMotion((v) => !v)}
            title={
              osReducedMotion
                ? 'OS prefers-reduced-motion is enabled (animations disabled automatically)'
                : 'Toggle reduced motion for D3 transitions'
            }
            aria-pressed={effectiveReducedMotion}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              effectiveReducedMotion
                ? 'border-teal-300 bg-teal-50 text-teal-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{osReducedMotion ? 'OS Reduced Motion' : userReducedMotion ? 'Reduced Motion' : 'Smooth Motion'}</span>
          </button>

          <div className="inline-flex items-center border border-slate-300 rounded-md bg-white overflow-hidden">
            <button
              type="button"
              aria-label="Zoom out D3 tree"
              onClick={() => handleZoomBy(0.84)}
              className="p-1.5 text-slate-600 hover:bg-slate-50 border-r border-slate-200"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset D3 tree camera"
              onClick={() => fitCamera(true)}
              className="px-2 py-1 text-[11px] font-mono tabular-nums text-slate-700 hover:bg-slate-50 border-r border-slate-200"
            >
              {zoomPct}%
            </button>
            <button
              type="button"
              aria-label="Zoom in D3 tree"
              onClick={() => handleZoomBy(1.18)}
              className="p-1.5 text-slate-600 hover:bg-slate-50"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            aria-label="Fit D3 tree to viewport"
            onClick={() => fitCamera(true)}
            className="p-1.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Unnecessary API Key Action Strip */}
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

      {/* D3 SVG Viewport */}
      <div className="relative bg-[#F8FAFC]">
        {nodes.length === 0 ? (
          <div className="h-[460px] flex flex-col items-center justify-center p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">
              No capability nodes match the current tree filters.
            </p>
            <button
              type="button"
              onClick={() => onChangeKeyFilter('ALL')}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              Clear API key filter
            </button>
          </div>
        ) : (
          <svg
            ref={svgRef}
            data-testid="d3-capability-tree-svg"
            data-reduced-motion={effectiveReducedMotion ? 'true' : 'false'}
            data-layout-mode={layoutMode}
            data-visible-nodes={visibleNodeCount}
            role="img"
            aria-label="Interactive D3 capability hierarchy tree"
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="w-full h-[560px] block select-none cursor-grab active:cursor-grabbing"
          >
            <defs>
              <pattern
                id="d3-tree-dot-grid"
                width="26"
                height="26"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="1.5" cy="1.5" r="0.95" fill="#CBD5E1" opacity="0.55" />
              </pattern>
            </defs>

            <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill="url(#d3-tree-dot-grid)" />

            <g ref={zoomLayerRef}>
              <g ref={linksLayerRef} />
              <g ref={nodesLayerRef} />
            </g>
          </svg>
        )}

        {/* Active Node Status Strip */}
        {activeReadoutNode && (
          <div className="px-4 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <span className="font-semibold text-slate-900 truncate max-w-[260px]">
                {activeReadoutNode.name}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              {activeReadoutNode.kind === 'leaf' ? (
                <>
                  <span className="font-mono text-slate-600">
                    {activeReadoutNode.integrationType}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    {activeReadoutNode.ramMb ?? 0} MB RAM
                  </span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span
                    className={`font-semibold ${
                      activeReadoutNode.apiKeyPolicy === 'unnecessary_key'
                        ? 'text-rose-700'
                        : activeReadoutNode.apiKeyPolicy === 'necessary_key'
                          ? 'text-teal-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {keyPolicyLabel(activeReadoutNode.apiKeyPolicy)}
                  </span>
                </>
              ) : (
                <span className="font-mono tabular-nums text-slate-600">
                  {activeReadoutNode.totalDescendants} capabilities · {activeReadoutNode.liveDescendants} live · click node to {activeReadoutNode.collapsed ? 'expand' : 'collapse'}
                </span>
              )}
            </div>
            <span className="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap shrink-0">
              {visibleNodeCount} nodes visible · click +/− branches to expand
            </span>
          </div>
        )}
      </div>

      {/* Crisp Legend Footer */}
      <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-8 -8 16 16" aria-hidden="true">
              <path d={leafTeardropPath(5.5)} fill="#059669" stroke="#047857" strokeWidth="1.2" />
            </svg>
            <span>Skill / CLI</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-8 -8 16 16" aria-hidden="true">
              <path d={hexagonPath(5.5)} fill="#0F766E" stroke="#115E59" strokeWidth="1.2" />
            </svg>
            <span>MCP / Branch</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-8 -8 16 16" aria-hidden="true">
              <path d="M 0 -5 L 5 0 L 0 5 L -5 0 Z" fill="#FFFFFF" stroke="#D97706" strokeWidth="1.4" />
            </svg>
            <span>Verdict Group</span>
          </span>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span className="text-emerald-700 font-medium">Solid = Zero Key</span>
          <span className="text-teal-700 font-medium">K = Necessary</span>
          <span className="text-rose-700 font-medium">Dashed ! = Unneeded</span>
        </div>

        <span className="font-mono tabular-nums text-slate-500">
          D3 v7 · drag to pan · scroll to zoom
        </span>
      </div>
    </div>
  );
}
