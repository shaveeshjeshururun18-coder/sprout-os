import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSeedAegisCollectiveState } from './aegisCollectiveEngine.ts';
import {
  escapeAtlasHtml,
  generateCapabilityAtlasBundle,
} from './capabilityAtlasGenerator.ts';
import type { MapElitesCell } from './omniMeshEngine.ts';

describe('Sprout-OS 8.0 — Static $0 Capability Atlas Generator', () => {
  it('escapes HTML entities to block XSS injection in static GitHub Pages output', () => {
    const escaped = escapeAtlasHtml('<script>alert("x")</script> & \'test\'');
    assert.equal(escaped, '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;test&#39;');
  });

  it('generates index.html, .well-known/agent.json, .well-known/mcp-server-card.json, and verified SHA-256 manifest', () => {
    const aegisState = createSeedAegisCollectiveState('2026-12-15T00:00:00Z');
    const elites: MapElitesCell[] = [
      {
        nicheKey: 'security::ultra_lite_<50mb::instant_<50ms',
        domain: 'security',
        ramTier: 'ultra_lite_<50mb',
        speedTier: 'instant_<50ms',
        execMode: 'zero_llm_script',
        championId: 'champ-1',
        championName: 'SafeGuard <script>xss</script>',
        championVerdict: 'COMPATIBLE',
        fitnessScore: 96,
        ramMb: 24,
        estimatedLatencyMs: 12,
        challengersEvaluated: 4,
        challengers: [],
        generation: 3,
      },
    ];

    const bundle = generateCapabilityAtlasBundle({
      baseUrl: 'https://shaveeshjeshururun18-coder.github.io/sprout-os/',
      generatedAt: '2026-12-15T00:00:00Z',
      treeNodeCount: 390,
      mapElites: elites,
      aegisState,
      mcpCard: {
        schema_version: '2026-07-28',
        name: 'sprout-os-omni-mesh',
        description: 'Federated Capability Registry',
        endpoint: 'http://127.0.0.1:3000/mcp',
        wellKnownPath: '/.well-known/mcp-server-card.json',
        transport: 'stdio+streamable-http',
      },
    });

    assert.equal(bundle.baseUrl, 'https://shaveeshjeshururun18-coder.github.io/sprout-os');
    assert.equal(bundle.manifest.zeroExternalCdn, true);
    assert.equal(bundle.manifest.zeroHumanApprovalGate, true);
    assert.equal(bundle.stats.treeNodeCount, 390);
    assert.equal(bundle.stats.mapElitesCount, 1);

    const byPath = new Map(bundle.files.map((f) => [f.relativePath, f]));
    assert.ok(byPath.has('index.html'));
    assert.ok(byPath.has('.well-known/agent.json'));
    assert.ok(byPath.has('.well-known/mcp-server-card.json'));
    assert.ok(byPath.has('atlas-manifest.json'));

    // XSS payload must be escaped inside generated HTML
    const html = byPath.get('index.html')!.content;
    assert.ok(!html.includes('<script>xss</script>'));
    assert.ok(html.includes('&lt;script&gt;xss&lt;/script&gt;'));
    assert.ok(html.includes('Sprout-OS 8.0 — Public Capability Atlas'));

    // .well-known cards are valid JSON pointing at the public GitHub Pages origin
    const agentCard = JSON.parse(byPath.get('.well-known/agent.json')!.content) as {
      protocolVersion: string;
      url: string;
      capabilities: { zeroHumanApprovalGate: boolean };
    };
    assert.equal(agentCard.protocolVersion, '0.2.6');
    assert.equal(agentCard.url, 'https://shaveeshjeshururun18-coder.github.io/sprout-os/a2a/rpc');
    assert.equal(agentCard.capabilities.zeroHumanApprovalGate, true);

    const mcpCard = JSON.parse(byPath.get('.well-known/mcp-server-card.json')!.content) as {
      schema_version: string;
      endpoint: string;
      eliteCount: number;
    };
    assert.equal(mcpCard.schema_version, '2026-07-28');
    assert.equal(mcpCard.endpoint, 'https://shaveeshjeshururun18-coder.github.io/sprout-os/mcp');
    assert.equal(mcpCard.eliteCount, 1);

    // Every manifest checksum matches the exact file SHA-256
    for (const entry of bundle.manifest.files) {
      const file = byPath.get(entry.path);
      assert.ok(file, `Missing file ${entry.path}`);
      const digest = createHash('sha256').update(file.content, 'utf8').digest('hex');
      assert.equal(entry.sha256, digest);
      assert.equal(entry.bytes, file.bytes);
    }
  });
});
