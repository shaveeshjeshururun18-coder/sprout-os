import type { TreeNode, Verdict } from './types';
import type { ApiKeyPolicy } from './apiKeyHygiene';

export type TreeVisualMode = 'canopy' | 'branches';

export interface SvgBranchLayout {
  branchId: string;
  label: string;
  x: number;
  y: number;
  controlX1: number;
  controlY1: number;
  controlX2: number;
  controlY2: number;
  pathD: string;
  strokeWidth: number;
  totalNodes: number;
  liveCount: number;
  zeroKeyCount: number;
  unnecessaryKeyCount: number;
  orderIndex: number;
}

export interface SvgLeafLayout {
  node: TreeNode;
  branchId: string;
  x: number;
  y: number;
  twigPathD: string;
  radius: number;
  angleDeg: number;
  verdict: Verdict;
  apiKeyPolicy: ApiKeyPolicy;
  staggerMs: number;
  labelX: number;
  labelY: number;
  labelAnchor: 'start' | 'middle' | 'end';
  showLabelByDefault: boolean;
}

export interface LiveTreeLayout {
  mode: TreeVisualMode;
  width: number;
  height: number;
  rootX: number;
  rootY: number;
  trunkTopX: number;
  trunkTopY: number;
  trunkPathD: string;
  branches: SvgBranchLayout[];
  leaves: SvgLeafLayout[];
  hiddenLeafCount: number;
}

const BRANCH_ORDER = [
  'code_intel',
  'ui_frontend',
  'models_router',
  'docs_web',
  'agent_harness',
  'cloud_swarm',
  'automation_workflows',
  'general',
];

const DEFAULT_BRANCH_LABELS: Record<string, string> = {
  code_intel: 'Code Intelligence',
  ui_frontend: 'UI & Frontend',
  models_router: 'Models & Router',
  docs_web: 'Docs & Web',
  agent_harness: 'Agent Harness',
  cloud_swarm: 'Cloud Swarm',
  automation_workflows: 'Automation',
  docs: 'Docs & Guides',
  general: 'General',
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Pure deterministic layout engine for the Living SVG Capability Tree.
 * Supports:
 * - 'canopy': Botanical bottom-to-top living tree (Root Trunk -> Curved Limbs -> Leaf Canopy)
 * - 'branches': Left-to-right architectural dendrogram with crisp horizontal labels
 */
export function computeLiveTreeLayout(
  nodes: TreeNode[],
  options: {
    mode: TreeVisualMode;
    focusedBranch?: string | null;
    maxLeavesPerBranch?: number;
    branchLabels?: Record<string, string>;
  },
): LiveTreeLayout {
  const labels = options.branchLabels ?? DEFAULT_BRANCH_LABELS;
  const focused = options.focusedBranch && options.focusedBranch !== 'ALL'
    ? options.focusedBranch
    : null;

  const grouped = new Map<string, TreeNode[]>();
  for (const node of nodes) {
    const key = node.branch || 'general';
    const list = grouped.get(key) ?? [];
    list.push(node);
    grouped.set(key, list);
  }

  const activeBranchIds = [...grouped.keys()].sort((a, b) => {
    const ia = BRANCH_ORDER.indexOf(a);
    const ib = BRANCH_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });

  const visibleBranchIds = focused
    ? activeBranchIds.filter((b) => b === focused)
    : activeBranchIds;

  if (options.mode === 'branches') {
    return computeHorizontalBranchesLayout(
      visibleBranchIds,
      grouped,
      labels,
      focused ? 24 : (options.maxLeavesPerBranch ?? 8),
    );
  }

  return computeOrganicCanopyLayout(
    visibleBranchIds,
    grouped,
    labels,
    focused ? 26 : (options.maxLeavesPerBranch ?? 10),
  );
}

function computeOrganicCanopyLayout(
  branchIds: string[],
  grouped: Map<string, TreeNode[]>,
  labels: Record<string, string>,
  maxLeavesPerBranch: number,
): LiveTreeLayout {
  const width = 1120;
  const height = 650;
  const rootX = width / 2;
  const rootY = 592;
  const trunkTopX = width / 2;
  const trunkTopY = 446;

  // Slightly curved organic trunk from root base to fork crown
  const trunkPathD = `M ${rootX} ${rootY} C ${rootX - 6} ${rootY - 52}, ${trunkTopX + 5} ${trunkTopY + 56}, ${trunkTopX} ${trunkTopY}`;

  const branches: SvgBranchLayout[] = [];
  const leaves: SvgLeafLayout[] = [];
  let hiddenLeafCount = 0;

  const count = Math.max(1, branchIds.length);
  const spreadStartDeg = count === 1 ? -90 : -158;
  const spreadEndDeg = count === 1 ? -90 : -22;

  branchIds.forEach((branchId, idx) => {
    const allBranchNodes = grouped.get(branchId) ?? [];
    const shownNodes = allBranchNodes.slice(0, maxLeavesPerBranch);
    hiddenLeafCount += Math.max(0, allBranchNodes.length - shownNodes.length);

    const t = count === 1 ? 0.5 : idx / (count - 1);
    const angleDeg = spreadStartDeg + t * (spreadEndDeg - spreadStartDeg);
    const angleRad = (angleDeg * Math.PI) / 180;

    // Gentle arch + alternating tier offset so adjacent branch hub labels never collide
    const centerBias = 1 - Math.abs(t - 0.5) * 2;
    const altTierOffset = count > 3 ? (idx % 2 === 0 ? -18 : 18) : 0;
    const limbRadiusX = count === 1 ? 0 : 350 + (1 - centerBias) * 90;
    const limbRadiusY = count === 1 ? 175 : 188 + centerBias * 64 + altTierOffset;

    const bx = round1(trunkTopX + Math.cos(angleRad) * limbRadiusX);
    const by = round1(trunkTopY + Math.sin(angleRad) * limbRadiusY);

    const c1x = round1(trunkTopX + (bx - trunkTopX) * 0.24);
    const c1y = round1(trunkTopY - 72);
    const c2x = round1(trunkTopX + (bx - trunkTopX) * 0.72);
    const c2y = round1(by + 38);

    const pathD = `M ${trunkTopX} ${trunkTopY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${bx} ${by}`;

    const liveCount = allBranchNodes.filter((n) => n.verdict === 'ALREADY_LIVE').length;
    const zeroKeyCount = allBranchNodes.filter(
      (n) => (n.api_key_policy ?? 'zero_key') === 'zero_key',
    ).length;
    const unnecessaryKeyCount = allBranchNodes.filter(
      (n) => n.api_key_policy === 'unnecessary_key',
    ).length;

    branches.push({
      branchId,
      label: labels[branchId] || branchId,
      x: bx,
      y: by,
      controlX1: c1x,
      controlY1: c1y,
      controlX2: c2x,
      controlY2: c2y,
      pathD,
      strokeWidth: Math.min(7, 2.5 + Math.log2(allBranchNodes.length + 1)),
      totalNodes: allBranchNodes.length,
      liveCount,
      zeroKeyCount,
      unnecessaryKeyCount,
      orderIndex: idx,
    });

    // Fan leaves organically around the branch canopy node
    const leafCount = shownNodes.length;
    const isSingleFocus = count === 1;
    const fanHalfSpan = isSingleFocus ? 78 : Math.min(54, 24 + leafCount * 4.5);

    shownNodes.forEach((node, lIdx) => {
      const lt = leafCount === 1 ? 0.5 : lIdx / (leafCount - 1);
      const leafAngleDeg =
        (isSingleFocus ? -90 : angleDeg) - fanHalfSpan + lt * fanHalfSpan * 2;
      const leafAngleRad = (leafAngleDeg * Math.PI) / 180;

      // Alternate inner/outer concentric canopy rings so leaves never pile on top of each other
      const ring = isSingleFocus ? lIdx % 3 : lIdx % 2;
      const baseDist = isSingleFocus ? 92 + ring * 52 : 56 + ring * 30;
      const lx = round1(Math.max(46, Math.min(width - 46, bx + Math.cos(leafAngleRad) * baseDist)));
      const ly = round1(Math.max(44, Math.min(trunkTopY - 12, by + Math.sin(leafAngleRad) * baseDist)));

      const midX = round1((bx + lx) / 2 + (ring === 0 ? -7 : 7));
      const midY = round1((by + ly) / 2 - 8);
      const twigPathD = `M ${bx} ${by} Q ${midX} ${midY} ${lx} ${ly}`;

      const scoreNorm = Math.max(0, Math.min(1, (node.total_score || 60) / 100));
      const radius = round1(6.5 + scoreNorm * 4.5);

      const labelAnchor: 'start' | 'middle' | 'end' =
        lx < bx - 12 ? 'end' : lx > bx + 12 ? 'start' : 'middle';
      const labelOffsetX = labelAnchor === 'end' ? -12 : labelAnchor === 'start' ? 12 : 0;
      const labelOffsetY = labelAnchor === 'middle' ? -13 : 4;

      leaves.push({
        node,
        branchId,
        x: lx,
        y: ly,
        twigPathD,
        radius,
        angleDeg: round1(leafAngleDeg),
        verdict: node.verdict,
        apiKeyPolicy: node.api_key_policy ?? 'zero_key',
        staggerMs: idx * 75 + lIdx * 38,
        labelX: round1(lx + labelOffsetX),
        labelY: round1(ly + labelOffsetY),
        labelAnchor,
        showLabelByDefault: isSingleFocus,
      });
    });
  });

  return {
    mode: 'canopy',
    width,
    height,
    rootX,
    rootY,
    trunkTopX,
    trunkTopY,
    trunkPathD,
    branches,
    leaves,
    hiddenLeafCount,
  };
}

function computeHorizontalBranchesLayout(
  branchIds: string[],
  grouped: Map<string, TreeNode[]>,
  labels: Record<string, string>,
  maxLeavesPerBranch: number,
): LiveTreeLayout {
  const width = 1040;
  const rowHeight = 28;
  const branchGap = 24;

  let hiddenLeafCount = 0;
  const branchSlices = branchIds.map((branchId) => {
    const all = grouped.get(branchId) ?? [];
    const shown = all.slice(0, maxLeavesPerBranch);
    hiddenLeafCount += Math.max(0, all.length - shown.length);
    return { branchId, all, shown };
  });

  const totalRows = branchSlices.reduce((acc, s) => acc + Math.max(1, s.shown.length), 0);
  const height = Math.max(
    460,
    80 + totalRows * rowHeight + Math.max(0, branchSlices.length - 1) * branchGap,
  );

  const rootX = 88;
  const rootY = round1(height / 2);
  const trunkTopX = 196;
  const trunkTopY = rootY;
  const trunkPathD = `M ${rootX} ${rootY} L ${trunkTopX} ${trunkTopY}`;

  const branchColX = 395;
  const leafColX = 640;

  const branches: SvgBranchLayout[] = [];
  const leaves: SvgLeafLayout[] = [];

  let cursorY = 44;

  branchSlices.forEach(({ branchId, all, shown }, idx) => {
    const blockHeight = Math.max(1, shown.length) * rowHeight;
    const by = round1(cursorY + blockHeight / 2 - rowHeight / 2);

    const c1x = round1(trunkTopX + 86);
    const c1y = trunkTopY;
    const c2x = round1(branchColX - 86);
    const c2y = by;
    const pathD = `M ${trunkTopX} ${trunkTopY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${branchColX} ${by}`;

    const liveCount = all.filter((n) => n.verdict === 'ALREADY_LIVE').length;
    const zeroKeyCount = all.filter(
      (n) => (n.api_key_policy ?? 'zero_key') === 'zero_key',
    ).length;
    const unnecessaryKeyCount = all.filter(
      (n) => n.api_key_policy === 'unnecessary_key',
    ).length;

    branches.push({
      branchId,
      label: labels[branchId] || branchId,
      x: branchColX,
      y: by,
      controlX1: c1x,
      controlY1: c1y,
      controlX2: c2x,
      controlY2: c2y,
      pathD,
      strokeWidth: Math.min(5.5, 2 + Math.log2(all.length + 1)),
      totalNodes: all.length,
      liveCount,
      zeroKeyCount,
      unnecessaryKeyCount,
      orderIndex: idx,
    });

    shown.forEach((node, lIdx) => {
      const ly = round1(cursorY + lIdx * rowHeight);
      const tc1x = round1(branchColX + 95);
      const tc2x = round1(leafColX - 85);
      const twigPathD = `M ${branchColX} ${by} C ${tc1x} ${by}, ${tc2x} ${ly}, ${leafColX} ${ly}`;
      const scoreNorm = Math.max(0, Math.min(1, (node.total_score || 60) / 100));
      const radius = round1(6 + scoreNorm * 3.5);

      leaves.push({
        node,
        branchId,
        x: leafColX,
        y: ly,
        twigPathD,
        radius,
        angleDeg: 0,
        verdict: node.verdict,
        apiKeyPolicy: node.api_key_policy ?? 'zero_key',
        staggerMs: idx * 60 + lIdx * 24,
        labelX: round1(leafColX + 16),
        labelY: round1(ly + 4),
        labelAnchor: 'start',
        showLabelByDefault: true,
      });
    });

    cursorY += blockHeight + branchGap;
  });

  return {
    mode: 'branches',
    width,
    height,
    rootX,
    rootY,
    trunkTopX,
    trunkTopY,
    trunkPathD,
    branches,
    leaves,
    hiddenLeafCount,
  };
}
