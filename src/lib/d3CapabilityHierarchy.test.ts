import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullCapabilityHierarchy,
  collectAllCollapsibleIds,
  createInitialCollapsedIds,
  findAncestorIdsForLeaf,
  pruneHierarchyByCollapsed,
  toggleCollapsedId,
} from './d3CapabilityHierarchy';
import type { TreeFile, TreeNode } from './types';

function makeNode(
  id: string,
  branch: string,
  verdict: TreeNode['verdict'] = 'ALREADY_LIVE',
  apiKeyPolicy: TreeNode['api_key_policy'] = 'zero_key',
): TreeNode {
  return {
    canonical_id: id,
    name: id,
    url: `https://github.com/${id}`,
    branch,
    integration_type: 'skill',
    ram_footprint_mb: 0,
    total_score: 90,
    license: 'MIT',
    verdict,
    verdict_reason: 'Test reason',
    action_hint: 'Active',
    graft: null,
    api_key_policy: apiKeyPolicy,
  };
}

const SAMPLE_TREE_META: Pick<TreeFile, 'env' | 'counts'> = {
  env: {
    total_ram_gb: 8,
    free_ram_gb: 4.5,
    vram_gb: 2,
    disk_e_free_gb: 50,
    active_mcps_count: 2,
    installed_plugins_count: 5,
    installed_skills_count: 20,
  },
  counts: {
    ALREADY_LIVE: 12,
    REPLACE_CANDIDATE: 0,
    AUTO_GRAFT: 0,
    STAGE_ON_DEMAND: 5,
    SKIP_OVERLAP: 0,
    REJECT_HW_OR_RISK: 1,
  },
};

test('buildFullCapabilityHierarchy groups large branches by verdict and keeps small branches flat', () => {
  const nodes: TreeNode[] = [
    makeNode('code/a', 'code_intel', 'ALREADY_LIVE'),
    makeNode('code/b', 'code_intel', 'STAGE_ON_DEMAND'),
    // 12 nodes in docs_web (> 10 threshold -> grouped by verdict)
    ...Array.from({ length: 7 }, (_, i) => makeNode(`docs/live-${i}`, 'docs_web', 'ALREADY_LIVE')),
    ...Array.from({ length: 5 }, (_, i) =>
      makeNode(`docs/staged-${i}`, 'docs_web', 'STAGE_ON_DEMAND', i === 0 ? 'unnecessary_key' : 'zero_key'),
    ),
  ];

  const root = buildFullCapabilityHierarchy(SAMPLE_TREE_META, nodes);
  assert.equal(root.kind, 'root');
  assert.equal(root.totalDescendants, 14);
  assert.equal(root.children?.length, 2);

  const codeBranch = root.children![0];
  assert.equal(codeBranch.branchId, 'code_intel');
  assert.equal(codeBranch.children?.[0]?.kind, 'leaf');

  const docsBranch = root.children![1];
  assert.equal(docsBranch.branchId, 'docs_web');
  assert.equal(docsBranch.children?.length, 2);
  assert.equal(docsBranch.children?.[0]?.kind, 'group');
  assert.equal(docsBranch.children?.[0]?.verdict, 'ALREADY_LIVE');
  assert.equal(docsBranch.children?.[1]?.verdict, 'STAGE_ON_DEMAND');
  assert.equal(docsBranch.unneededKeyDescendants, 1);
});

test('collapse, expand, pruneHierarchyByCollapsed, and findAncestorIdsForLeaf behave deterministically', () => {
  const nodes: TreeNode[] = [
    ...Array.from({ length: 5 }, (_, i) => makeNode(`code/${i}`, 'code_intel', 'ALREADY_LIVE')),
    ...Array.from({ length: 12 }, (_, i) =>
      makeNode(`docs/${i}`, 'docs_web', i < 6 ? 'ALREADY_LIVE' : 'STAGE_ON_DEMAND'),
    ),
  ];

  const root = buildFullCapabilityHierarchy(SAMPLE_TREE_META, nodes);
  const initialCollapsed = createInitialCollapsedIds(root);

  // First branch open, second branch collapsed by default
  assert.equal(initialCollapsed.has('branch:code_intel'), false);
  assert.equal(initialCollapsed.has('branch:docs_web'), true);

  const prunedInitial = pruneHierarchyByCollapsed(root, initialCollapsed);
  assert.equal(prunedInitial.children?.[0]?.collapsed, false);
  assert.equal(prunedInitial.children?.[0]?.children?.length, 5);
  assert.equal(prunedInitial.children?.[1]?.collapsed, true);
  assert.equal(prunedInitial.children?.[1]?.children, undefined);

  // Expanding docs_web reveals its verdict groups
  const afterExpand = toggleCollapsedId(initialCollapsed, 'branch:docs_web');
  const prunedExpanded = pruneHierarchyByCollapsed(root, afterExpand);
  assert.equal(prunedExpanded.children?.[1]?.collapsed, false);
  assert.equal(prunedExpanded.children?.[1]?.children?.length, 2);

  // Collapse all collapses every non-root branch & group
  const allCollapsible = collectAllCollapsibleIds(root);
  assert.ok(allCollapsible.has('branch:code_intel'));
  assert.ok(allCollapsible.has('branch:docs_web'));
  assert.ok(allCollapsible.has('group:docs_web:ALREADY_LIVE'));

  // Ancestor lineage lookup traces root -> branch -> group -> leaf
  const lineage = findAncestorIdsForLeaf(root, 'docs/0');
  assert.ok(lineage.has('root:sprout-os'));
  assert.ok(lineage.has('branch:docs_web'));
  assert.ok(lineage.has('group:docs_web:ALREADY_LIVE'));
  assert.ok(lineage.has('leaf:docs/0'));
});
