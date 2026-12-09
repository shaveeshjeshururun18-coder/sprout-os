import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AdaptiveResponseCache,
  countTokensWithMethod,
  normalizeDeterministicListOrder,
} from './efficiencyEngine.ts';
import {
  detectDependencyConfusionAndTyposquatting,
  fetchDepsDevPackageIntel,
  fetchDepsDevProjectScorecard,
  fetchOfficialMcpRegistry,
  safeParseStructuredPayload,
  type FetchLike,
} from './openEcosystemApis.ts';

test('REAL BPE TOKENIZER: countTokensWithMethod uses o200k_base and labels real counts measured', () => {
  const res = countTokensWithMethod(
    JSON.stringify({
      tools: [
        { name: 'get_chikkom_status', description: 'Collect live host memory and Sprout-OS capability tree summary.' },
      ],
    }),
  );
  assert.equal(res.method, 'bpe_o200k_base');
  assert.equal(res.source, 'measured');
  assert.ok(res.tokens >= 18 && res.tokens <= 45);
  assert.equal(countTokensWithMethod('').tokens, 0);
});

test('ADVERSARIAL FIXTURES: dependency confusion, scoped impersonation, homoglyphs, and typosquatting are flagged', () => {
  const attacks = [
    { pkg: '@modelcontextprotocol/server-githbu', eco: 'npm' as const, expected: 'typosquat_near_match' },
    { pkg: 'fastmcpp', eco: 'pypi' as const, expected: 'typosquat_near_match' },
    { pkg: 'modelcontextprotocol-server-github', eco: 'npm' as const, expected: 'scoped_impersonation_unscoped' },
    { pkg: 'server-github', eco: 'npm' as const, expected: 'scoped_impersonation_unscoped' },
    { pkg: 'sprout-internal-secrets', eco: 'npm' as const, expected: 'dependency_confusion_internal_prefix' },
    { pkg: 'expr\u0435ss', eco: 'npm' as const, expected: 'homoglyph_or_non_ascii_package' },
    { pkg: 'xn--playwright-mcp', eco: 'npm' as const, expected: 'homoglyph_or_non_ascii_package' },
  ];

  for (const a of attacks) {
    const res = detectDependencyConfusionAndTyposquatting(a.pkg, a.eco);
    assert.equal(res.clean, false, `Expected '${a.pkg}' to be flagged`);
    assert.ok(
      res.findings.some((f) => f.code === a.expected),
      `Expected '${a.pkg}' to match '${a.expected}', got ${JSON.stringify(res.findings)}`,
    );
  }

  // Exact official packages must remain clean
  for (const safePkg of [
    { pkg: '@modelcontextprotocol/server-github', eco: 'npm' as const },
    { pkg: '@anthropic-ai/sandbox-runtime@0.0.83', eco: 'npm' as const },
    { pkg: 'gpt-tokenizer', eco: 'npm' as const },
    { pkg: 'fastmcp', eco: 'pypi' as const },
  ]) {
    const res = detectDependencyConfusionAndTyposquatting(safePkg.pkg, safePkg.eco);
    assert.equal(res.clean, true, `Official package '${safePkg.pkg}' should be clean`);
  }
});

test('ADVERSARIAL FIXTURES: malformed, oversized, deeply nested, prototype-polluted, and YAML alias-bomb payloads are rejected cleanly', () => {
  const oversized = 'a'.repeat(300 * 1024);
  const rSize = safeParseStructuredPayload(oversized, 'json', { maxBytes: 1024 });
  assert.equal(rSize.ok, false);
  if (!rSize.ok) assert.equal(rSize.code, 'payload_too_large');

  const malformed = '{"tools": [1, 2, }';
  const rMalformed = safeParseStructuredPayload(malformed, 'json');
  assert.equal(rMalformed.ok, false);
  if (!rMalformed.ok) assert.equal(rMalformed.code, 'malformed_json');

  const deepJson = `${'{"a":'.repeat(20)}1${'}'.repeat(20)}`;
  const rDepth = safeParseStructuredPayload(deepJson, 'json', { maxDepth: 10 });
  assert.equal(rDepth.ok, false);
  if (!rDepth.ok) assert.equal(rDepth.code, 'max_depth_exceeded');

  const protoJson = '{"name":"ok","__proto__":{"polluted":true}}';
  const rProto = safeParseStructuredPayload(protoJson, 'json');
  assert.equal(rProto.ok, false);
  if (!rProto.ok) assert.equal(rProto.code, 'prototype_pollution_key');

  const yamlBomb = 'a: &a ["x"]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\n';
  const rBomb = safeParseStructuredPayload(yamlBomb, 'yaml_frontmatter');
  assert.equal(rBomb.ok, false);
  if (!rBomb.ok) assert.equal(rBomb.code, 'yaml_alias_bomb');

  const yamlProto = 'name: test\nconstructor: evil\n';
  const rYamlProto = safeParseStructuredPayload(yamlProto, 'yaml_frontmatter');
  assert.equal(rYamlProto.ok, false);
  if (!rYamlProto.ok) assert.equal(rYamlProto.code, 'prototype_pollution_key');

  const validYaml = 'name: sprout/clean\ndescription: Verified local skill\n';
  const rValid = safeParseStructuredPayload<Record<string, string>>(validYaml, 'yaml_frontmatter');
  assert.equal(rValid.ok, true);
  if (rValid.ok) assert.equal(rValid.value.name, 'sprout/clean');
});

test('CACHE STRESS: concurrent reads, writes, TTL expiry, revocation invalidation, and deterministic ordering stay consistent', async () => {
  const cache = new AdaptiveResponseCache<Record<string, unknown>>(16);
  const t0 = 5_000_000;

  const unsortedA = normalizeDeterministicListOrder({
    result: { tools: [{ name: 'z_tool' }, { name: 'a_tool' }, { name: 'm_tool' }] },
  });
  const unsortedB = normalizeDeterministicListOrder({
    result: { tools: [{ name: 'm_tool' }, { name: 'z_tool' }, { name: 'a_tool' }] },
  });
  assert.equal(JSON.stringify(unsortedA), JSON.stringify(unsortedB));

  // Simulate 40 concurrent async operations hitting and invalidating the cache
  await Promise.all(
    Array.from({ length: 40 }, async (_, i) => {
      const serverIdx = i % 4;
      const key = `tools/list:server-${serverIdx}`;
      cache.set(key, unsortedA, 500 + (i % 3) * 100, { measuredTokens: 100 }, t0);
      await Promise.resolve();
      const got = cache.get(key, t0 + 100);
      if (serverIdx !== 0) {
        assert.ok(got, `Non-invalidated key ${key} must stay cached before TTL`);
      }
      if (i % 10 === 0) {
        cache.invalidate('tools/list:server-0');
      }
    }),
  );

  // After TTL passes, all entries MUST expire
  for (let s = 0; s < 4; s += 1) {
    assert.equal(cache.get(`tools/list:server-${s}`, t0 + 2000), undefined);
  }
  // Full revocation invalidation clears remaining live entries
  cache.set('tools/list:live', unsortedA, 60_000, { measuredTokens: 50 }, t0);
  assert.equal(cache.invalidate(), 1);
  assert.equal(cache.get('tools/list:live', t0 + 10), undefined);
});

test('FREE ECOSYSTEM APIS: Official MCP Registry v0.1 and Google deps.dev v3 Scorecard + Package Intel parse cleanly', async () => {
  const mockFetch: FetchLike = async (input) => {
    const url = String(input);
    if (url.startsWith('https://registry.modelcontextprotocol.io/v0.1/servers')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
        text: async () =>
          JSON.stringify({
            servers: [
              {
                server: {
                  name: 'io.github.example/stdio-tool',
                  title: 'Stdio Tool',
                  description: 'Local stdio server',
                  version: '1.0.0',
                  packages: [
                    {
                      registryType: 'npm',
                      identifier: 'modelcontextprotocol-server-github',
                      version: '1.0.0',
                      transport: { type: 'stdio' },
                    },
                  ],
                },
              },
              {
                server: {
                  name: 'com.upstash/context7',
                  title: 'Context7 Remote',
                  description: 'Zero-RAM remote docs MCP',
                  version: '2.1.0',
                  remotes: [{ type: 'streamable-http', url: 'https://mcp.context7.com/mcp' }],
                },
              },
            ],
            metadata: { count: 2, nextCursor: 'next-1' },
          }),
      };
    }
    if (url.includes('/v3/projects/')) {
      return {
        ok: true,
        status: 200,
        text: async () => '',
        json: async () => ({
          scorecard: {
            date: '2026-12-01T00:00:00Z',
            overallScore: 7.4,
            checks: [
              { name: 'Maintained', score: 10, reason: 'Actively maintained' },
              { name: 'Vulnerabilities', score: 10, reason: '0 vulnerabilities' },
            ],
          },
        }),
      };
    }
    if (url.includes('/versions/')) {
      return {
        ok: true,
        status: 200,
        text: async () => '',
        json: async () => ({
          licenses: ['MIT'],
          advisoryKeys: [],
          slsaProvenances: [{ sourceRepository: 'https://github.com/example/pkg' }],
          publishedAt: '2026-11-15T00:00:00Z',
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({
        versions: [{ versionKey: { version: '2.9.0' }, isDefault: true }],
      }),
    };
  };

  const reg = await fetchOfficialMcpRegistry({ search: 'context', limit: 10, fetchImpl: mockFetch });
  assert.equal(reg.count, 2);
  // Zero-RAM remote server MUST be ranked ahead of local stdio server
  assert.equal(reg.servers[0].name, 'com.upstash/context7');
  assert.equal(reg.servers[0].hardwareFit, 'zero_ram_remote');
  assert.equal(reg.servers[0].estimatedRamMb, 0);
  // Impersonating package inside registry entry MUST be flagged by typosquat detector
  assert.ok(reg.servers[1].typosquatFindings.some((f) => f.code === 'scoped_impersonation_unscoped'));

  const sc = await fetchDepsDevProjectScorecard('https://github.com/modelcontextprotocol/servers', mockFetch);
  assert.equal(sc.available, true);
  assert.equal(sc.overallScore, 7.4);
  assert.equal(sc.riskVerdict, 'strong');

  const pkg = await fetchDepsDevPackageIntel('npm', 'gpt-tokenizer', undefined, mockFetch);
  assert.equal(pkg.available, true);
  assert.equal(pkg.version, '2.9.0');
  assert.deepEqual(pkg.licenses, ['MIT']);
  assert.equal(pkg.slsaProvenanceCount, 1);
  assert.equal(pkg.typosquatFindings.length, 0);
});
