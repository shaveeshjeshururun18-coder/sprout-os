import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessCandidateApiKeyPolicy,
  assessMcpServerApiKey,
  buildApiKeyHygieneSummary,
  pruneUnnecessaryKeyMcps,
} from './apiKeyHygiene';
import { judgeCandidate } from './capabilityTree';
import { computeLiveTreeLayout } from './treeLayout';
import type { CapabilityEnv, ProjectEntry, TreeNode, WorkspaceRuntimeState } from './types';

function makeEnv(): CapabilityEnv {
  return {
    total_ram_gb: 8,
    free_ram_gb: 4,
    vram_gb: 2,
    disk_e_free_gb: 45,
    installed_plugins: new Set(),
    installed_skills: new Set(),
    active_mcps: new Set(['git']),
    disabled_mcps: new Set(),
    live_ports: new Set(),
  };
}

test('assessCandidateApiKeyPolicy separates zero_key, necessary_key, and unnecessary_key', () => {
  const zeroKeySkill = assessCandidateApiKeyPolicy({
    canonical_id: 'github.com/microsoft/markitdown',
    name: 'microsoft/markitdown (CLI)',
    url: 'https://github.com/microsoft/markitdown',
    integration_type: 'cli_wrapper',
    license: 'MIT',
    notes: 'Convert PDF/DOCX to Markdown locally via uvx markitdown with zero idle RAM.',
  });
  assert.equal(zeroKeySkill.policy, 'zero_key');

  const necessaryMcp = assessCandidateApiKeyPolicy({
    canonical_id: 'mcp/github',
    name: 'GitHub MCP',
    url: 'https://github.com/modelcontextprotocol/servers',
    integration_type: 'stdio_mcp',
    mcp_name: 'github',
    license: 'MIT',
  });
  assert.equal(necessaryMcp.policy, 'necessary_key');
  assert.equal(necessaryMcp.keyEnvHint, 'GITHUB_TOKEN');

  const unnecessaryMcp = assessCandidateApiKeyPolicy({
    canonical_id: 'mcp/firecrawl',
    name: 'Firecrawl Paid Cloud MCP',
    url: 'https://github.com/mendableai/firecrawl-mcp-server',
    integration_type: 'remote_mcp',
    mcp_name: 'firecrawl',
    license: 'MIT',
  });
  assert.equal(unnecessaryMcp.policy, 'unnecessary_key');
  assert.ok(unnecessaryMcp.zeroKeyAlternative && unnecessaryMcp.zeroKeyAlternative.length > 0);
});

test('judgeCandidate never auto-grafts candidates requiring an unnecessary API key', () => {
  const entry: ProjectEntry = {
    canonical_id: 'mcp/tavily-paid-search',
    name: 'Tavily Paid Search Remote MCP',
    url: 'https://tavily.com/mcp',
    category: 'MCP and tool ecosystems',
    branch: 'docs_web',
    integration_type: 'remote_mcp',
    mcp_name: 'tavily',
    ram_footprint_mb: 0,
    license: 'MIT',
    total_score: 94,
    quarantine_verified: true,
    human_approved_diff: true,
    notes: 'Requires TAVILY_API_KEY paid plan.',
  };

  const node = judgeCandidate(entry, makeEnv());
  assert.equal(node.api_key_policy, 'unnecessary_key');
  assert.notEqual(node.verdict, 'AUTO_GRAFT');
  assert.equal(node.verdict, 'STAGE_ON_DEMAND');
  assert.match(node.verdict_reason, /Unnecessary API key/i);
});

test('pruneUnnecessaryKeyMcps hibernates unneeded key MCPs while preserving zero-key and necessary MCPs', () => {
  const state: WorkspaceRuntimeState = {
    planGate: { active: true, approved: false, plan_file: 'PLAN.md' },
    activeProfile: 'web-research',
    mcpServers: {
      git: { type: 'stdio', ramEstimateMb: 40 },
      github: { type: 'stdio', ramEstimateMb: 65 },
      firecrawl: { type: 'stdio', ramEstimateMb: 85 },
      'web-search': { type: 'stdio', ramEstimateMb: 55 },
      '21st': { type: 'remote', serverUrl: 'https://21st.dev/api/mcp', ramEstimateMb: 0 },
    },
    mcpServersDisabled: {},
    graftedSkills: [],
    approvedIds: [],
  };

  assert.equal(assessMcpServerApiKey('git', state.mcpServers.git).policy, 'zero_key');
  assert.equal(assessMcpServerApiKey('github', state.mcpServers.github).policy, 'necessary_key');
  assert.equal(assessMcpServerApiKey('firecrawl', state.mcpServers.firecrawl).policy, 'unnecessary_key');

  const res = pruneUnnecessaryKeyMcps(state, Date.parse('2026-12-07T06:00:00Z'));
  assert.deepEqual(res.pruned.sort(), ['firecrawl', 'web-search']);
  assert.equal(res.freedRamMb, 140);
  assert.ok('git' in res.nextState.mcpServers);
  assert.ok('github' in res.nextState.mcpServers);
  assert.ok('21st' in res.nextState.mcpServers);
  assert.ok(!('firecrawl' in res.nextState.mcpServers));
  assert.ok('firecrawl' in res.nextState.mcpServersDisabled);

  const summary = buildApiKeyHygieneSummary({ nodes: [] }, res.nextState);
  assert.equal(summary.activeUnnecessaryServers.length, 0);
  assert.deepEqual(summary.activeZeroKeyServers, ['git']);
});

test('computeLiveTreeLayout generates finite coordinates and paths for canopy and branches modes', () => {
  const sampleNodes: TreeNode[] = [
    {
      canonical_id: 'skill/graphify',
      name: 'safishamsi/graphify',
      url: 'https://github.com/safishamsi/graphify',
      branch: 'code_intel',
      integration_type: 'skill',
      ram_footprint_mb: 0,
      total_score: 96,
      license: 'Apache-2.0',
      verdict: 'ALREADY_LIVE',
      verdict_reason: 'Live',
      action_hint: 'Active',
      graft: null,
      api_key_policy: 'zero_key',
    },
    {
      canonical_id: 'mcp/firecrawl',
      name: 'Firecrawl MCP',
      url: 'https://firecrawl.dev',
      branch: 'docs_web',
      integration_type: 'stdio_mcp',
      ram_footprint_mb: 85,
      total_score: 82,
      license: 'MIT',
      verdict: 'STAGE_ON_DEMAND',
      verdict_reason: 'Unnecessary key',
      action_hint: 'Prefer zero-key',
      graft: null,
      api_key_policy: 'unnecessary_key',
    },
  ];

  const canopy = computeLiveTreeLayout(sampleNodes, { mode: 'canopy' });
  assert.equal(canopy.branches.length, 2);
  assert.equal(canopy.leaves.length, 2);
  for (const leaf of canopy.leaves) {
    assert.ok(Number.isFinite(leaf.x) && Number.isFinite(leaf.y));
    assert.ok(leaf.twigPathD.startsWith('M '));
  }

  const focused = computeLiveTreeLayout(sampleNodes, {
    mode: 'branches',
    focusedBranch: 'code_intel',
  });
  assert.equal(focused.branches.length, 1);
  assert.equal(focused.leaves.length, 1);
  assert.equal(focused.leaves[0].showLabelByDefault, true);

  const empty = computeLiveTreeLayout([], { mode: 'canopy' });
  assert.equal(empty.branches.length, 0);
  assert.equal(empty.leaves.length, 0);
});
