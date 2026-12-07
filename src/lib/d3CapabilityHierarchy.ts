import type { ApiKeyPolicy } from './apiKeyHygiene';
import type { TreeFile, TreeNode, Verdict } from './types';

export type D3NodeKind = 'root' | 'branch' | 'group' | 'leaf';

export interface D3CapabilityDatum {
  id: string;
  name: string;
  kind: D3NodeKind;
  branchId?: string;
  verdict?: Verdict;
  apiKeyPolicy?: ApiKeyPolicy;
  integrationType?: string;
  ramMb?: number;
  score?: number;
  totalDescendants: number;
  liveDescendants: number;
  unneededKeyDescendants: number;
  collapsed?: boolean;
  treeNode?: TreeNode;
  children?: D3CapabilityDatum[];
}

const BRANCH_ORDER = [
  'code_intel',
  'ui_frontend',
  'models_router',
  'docs_web',
  'agent_harness',
  'cloud_swarm',
  'automation_workflows',
  'docs',
  'general',
];

const VERDICT_GROUP_ORDER: Verdict[] = [
  'ALREADY_LIVE',
  'REPLACE_CANDIDATE',
  'AUTO_GRAFT',
  'STAGE_ON_DEMAND',
  'SKIP_OVERLAP',
  'REJECT_HW_OR_RISK',
];

const DEFAULT_VERDICT_LABELS: Record<Verdict, string> = {
  ALREADY_LIVE: 'Live',
  REPLACE_CANDIDATE: 'Upgrade Swap',
  AUTO_GRAFT: 'Auto-Graft',
  STAGE_ON_DEMAND: 'Staged',
  SKIP_OVERLAP: 'Overlap',
  REJECT_HW_OR_RISK: 'Rejected',
};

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

const GROUP_THRESHOLD = 10;

export function buildFullCapabilityHierarchy(
  tree: Pick<TreeFile, 'env' | 'counts'>,
  nodes: TreeNode[],
  options?: {
    branchLabels?: Record<string, string>;
    verdictLabels?: Record<Verdict, string>;
  },
): D3CapabilityDatum {
  const branchLabels = options?.branchLabels ?? DEFAULT_BRANCH_LABELS;
  const verdictLabels = options?.verdictLabels ?? DEFAULT_VERDICT_LABELS;

  const byBranch = new Map<string, TreeNode[]>();
  for (const node of nodes) {
    const branchId = node.branch || 'general';
    const arr = byBranch.get(branchId) ?? [];
    arr.push(node);
    byBranch.set(branchId, arr);
  }

  const sortedBranchIds = [...byBranch.keys()].sort((a, b) => {
    const ia = BRANCH_ORDER.indexOf(a);
    const ib = BRANCH_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });

  const branchChildren: D3CapabilityDatum[] = sortedBranchIds.map((branchId) => {
    const branchNodes = byBranch.get(branchId) ?? [];
    const liveCount = branchNodes.filter((n) => n.verdict === 'ALREADY_LIVE').length;
    const unneededCount = branchNodes.filter(
      (n) => n.api_key_policy === 'unnecessary_key',
    ).length;

    let children: D3CapabilityDatum[];

    if (branchNodes.length > GROUP_THRESHOLD) {
      // Group large branches by verdict so expansion stays crisp and readable
      const byVerdict = new Map<Verdict, TreeNode[]>();
      for (const n of branchNodes) {
        const list = byVerdict.get(n.verdict) ?? [];
        list.push(n);
        byVerdict.set(n.verdict, list);
      }

      children = VERDICT_GROUP_ORDER.filter((v) => (byVerdict.get(v)?.length ?? 0) > 0).map(
        (verdict) => {
          const groupNodes = byVerdict.get(verdict) ?? [];
          const groupUnneeded = groupNodes.filter(
            (n) => n.api_key_policy === 'unnecessary_key',
          ).length;

          return {
            id: `group:${branchId}:${verdict}`,
            name: verdictLabels[verdict] || verdict,
            kind: 'group',
            branchId,
            verdict,
            totalDescendants: groupNodes.length,
            liveDescendants: verdict === 'ALREADY_LIVE' ? groupNodes.length : 0,
            unneededKeyDescendants: groupUnneeded,
            children: groupNodes.map((n) => toLeafDatum(n, branchId)),
          };
        },
      );
    } else {
      children = branchNodes.map((n) => toLeafDatum(n, branchId));
    }

    return {
      id: `branch:${branchId}`,
      name: branchLabels[branchId] || branchId,
      kind: 'branch',
      branchId,
      totalDescendants: branchNodes.length,
      liveDescendants: liveCount,
      unneededKeyDescendants: unneededCount,
      children,
    };
  });

  const totalLive = nodes.filter((n) => n.verdict === 'ALREADY_LIVE').length;
  const totalUnneeded = nodes.filter((n) => n.api_key_policy === 'unnecessary_key').length;

  return {
    id: 'root:sprout-os',
    name: 'Sprout-OS Core',
    kind: 'root',
    ramMb: Math.round(tree.env.free_ram_gb * 1024),
    totalDescendants: nodes.length,
    liveDescendants: totalLive,
    unneededKeyDescendants: totalUnneeded,
    children: branchChildren,
  };
}

function toLeafDatum(node: TreeNode, branchId: string): D3CapabilityDatum {
  return {
    id: `leaf:${node.canonical_id}`,
    name: node.name,
    kind: 'leaf',
    branchId,
    verdict: node.verdict,
    apiKeyPolicy: node.api_key_policy ?? 'zero_key',
    integrationType: node.integration_type,
    ramMb: node.ram_footprint_mb,
    score: node.total_score,
    totalDescendants: 1,
    liveDescendants: node.verdict === 'ALREADY_LIVE' ? 1 : 0,
    unneededKeyDescendants: node.api_key_policy === 'unnecessary_key' ? 1 : 0,
    treeNode: node,
  };
}

/**
 * Default expanded state: Root is open, first branch (or focused branch) is open,
 * and remaining large branches/sub-groups start collapsed so the user can expand cleanly.
 */
export function createInitialCollapsedIds(
  fullRoot: D3CapabilityDatum,
  options?: { expandSingleBranchId?: string | null; expandAllWhenSmall?: number },
): Set<string> {
  const collapsed = new Set<string>();
  const smallThreshold = options?.expandAllWhenSmall ?? 14;

  // When a filter narrows the tree to <= 14 items, open everything so the user sees all matches immediately
  if (fullRoot.totalDescendants <= smallThreshold) {
    return collapsed;
  }

  const branches = fullRoot.children ?? [];
  const defaultOpenBranchId = options?.expandSingleBranchId
    ? `branch:${options.expandSingleBranchId}`
    : branches[0]?.id;

  for (const branch of branches) {
    if (branch.id !== defaultOpenBranchId) {
      collapsed.add(branch.id);
    }
    for (const child of branch.children ?? []) {
      if (child.kind === 'group') {
        // Inside an open branch, keep Live group open and collapse Staged/Rejected groups until clicked
        if (branch.id !== defaultOpenBranchId || child.verdict !== 'ALREADY_LIVE') {
          collapsed.add(child.id);
        }
      }
    }
  }

  return collapsed;
}

export function toggleCollapsedId(current: ReadonlySet<string>, nodeId: string): Set<string> {
  const next = new Set(current);
  if (next.has(nodeId)) {
    next.delete(nodeId);
  } else {
    next.add(nodeId);
  }
  return next;
}

export function collectAllCollapsibleIds(node: D3CapabilityDatum, out = new Set<string>()): Set<string> {
  if (node.kind !== 'root' && node.children && node.children.length > 0) {
    out.add(node.id);
  }
  for (const child of node.children ?? []) {
    collectAllCollapsibleIds(child, out);
  }
  return out;
}

/**
 * Produces a pruned hierarchy clone honoring `collapsedIds`.
 * Collapsed parent nodes retain `collapsed: true` and omit `children` so D3 transitions
 * smoothly animate expansion and contraction.
 */
export function pruneHierarchyByCollapsed(
  node: D3CapabilityDatum,
  collapsedIds: ReadonlySet<string>,
): D3CapabilityDatum {
  const hasKids = Boolean(node.children && node.children.length > 0);
  const isCollapsed = hasKids && node.kind !== 'root' && collapsedIds.has(node.id);

  if (!hasKids || isCollapsed) {
    return {
      ...node,
      collapsed: isCollapsed,
      children: undefined,
    };
  }

  return {
    ...node,
    collapsed: false,
    children: node.children!.map((c) => pruneHierarchyByCollapsed(c, collapsedIds)),
  };
}

/**
 * Returns the set of ancestor node IDs leading to the selected capability leaf,
 * allowing D3 to highlight the active lineage from Root -> Branch -> Group -> Leaf.
 */
export function findAncestorIdsForLeaf(
  node: D3CapabilityDatum,
  targetCanonicalId: string | null,
): Set<string> {
  const result = new Set<string>();
  if (!targetCanonicalId) return result;
  const targetId = `leaf:${targetCanonicalId}`;

  function dfs(curr: D3CapabilityDatum, path: string[]): boolean {
    const nextPath = [...path, curr.id];
    if (curr.id === targetId) {
      for (const id of nextPath) result.add(id);
      return true;
    }
    for (const child of curr.children ?? []) {
      if (dfs(child, nextPath)) return true;
    }
    return false;
  }

  dfs(node, []);
  return result;
}
