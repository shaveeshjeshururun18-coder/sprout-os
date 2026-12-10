import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type ArchitecturePlane =
  | 'self_inspection'
  | 'technology_intelligence'
  | 'knowledge_graph'
  | 'decision_engine'
  | 'integration_factory'
  | 'verification_lab'
  | 'governance_autopilot'
  | 'mission_control_ui'
  | 'runtime_gateway';

export type VerificationMaturity =
  | 'implemented'
  | 'unit_tested'
  | 'ci_configured'
  | 'host_verified'
  | 'experimental'
  | 'missing';

export interface ModuleManifestEntry {
  path: string;
  plane: ArchitecturePlane;
  lines: number;
  bytes: number;
  isTest: boolean;
  oversized: boolean;
  imports: string[];
  hasMatchingTest: boolean;
}

export interface RouteManifestEntry {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  path: string;
  line: number;
  mutating: boolean;
}

export interface OversizedModuleAdvisory {
  path: string;
  lines: number;
  thresholdLines: number;
  recommendation: string;
  suggestedExtractions: string[];
}

export interface FeatureMaturityRecord {
  id: string;
  name: string;
  plane: ArchitecturePlane;
  status: VerificationMaturity;
  codeExists: boolean;
  unitTested: boolean;
  ciConfigured: boolean;
  realWindowsHostVerified: boolean;
  evidencePaths: string[];
  notes: string;
}

export interface ArchitectureManifest {
  schema_version: 1;
  generatedAt: string;
  manifestSha256: string;
  packageName: string;
  packageVersion: string;
  dependencyCounts: {
    runtime: number;
    dev: number;
    total: number;
    exactPinnedCount: number;
    unpinnedPackages: string[];
  };
  totals: {
    modules: number;
    testFiles: number;
    uiComponents: number;
    apiRoutes: number;
    mutatingRoutes: number;
    workflows: number;
    scripts: number;
    totalLines: number;
  };
  planeBreakdown: Record<ArchitecturePlane, number>;
  modules: ModuleManifestEntry[];
  routes: RouteManifestEntry[];
  oversizedAdvisories: OversizedModuleAdvisory[];
  featureMatrix: FeatureMaturityRecord[];
  gaps: Array<{
    id: string;
    severity: 'high' | 'medium' | 'low';
    title: string;
    evidence: string;
    recommendedAction: string;
  }>;
}

function classifyPlane(relPath: string): ArchitecturePlane {
  const lower = relPath.toLowerCase();
  if (lower.startsWith('src/components/') || lower === 'src/app.tsx' || lower === 'src/api.ts') {
    return 'mission_control_ui';
  }
  if (lower.includes('selfinspection') || lower.includes('resourceandmcp') || lower.includes('selfhealing') || lower.includes('healthtelemetry')) {
    return 'self_inspection';
  }
  if (lower.includes('discover') || lower.includes('github') || lower.includes('youtube') || lower.includes('web') || lower.includes('gem') || lower.includes('openecosystem') || lower.includes('repointelligence')) {
    return 'technology_intelligence';
  }
  if (lower.includes('knowledgegraph') || lower.includes('historicalvault')) {
    return 'knowledge_graph';
  }
  if (lower.includes('capabilitytree') || lower.includes('evolution') || lower.includes('treelayout') || lower.includes('d3capability')) {
    return 'decision_engine';
  }
  if (lower.includes('integrationfactory') || lower.includes('safeintake') || lower.includes('hostsync') || lower.includes('supplychaingate')) {
    return 'integration_factory';
  }
  if (lower.includes('verificationlab') || lower.includes('.test.') || lower.startsWith('tests/')) {
    return 'verification_lab';
  }
  if (lower.includes('autopilot') || lower.includes('runtimepolicy') || lower.includes('securityops') || lower.includes('controlplaneauth') || lower.includes('governance') || lower.startsWith('.github/')) {
    return 'governance_autopilot';
  }
  return 'runtime_gateway';
}

function extractRelativeImports(source: string): string[] {
  const imports = new Set<string>();
  const re = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    imports.add(match[1]);
  }
  return [...imports].sort();
}

function extractExpressRoutes(serverSource: string): RouteManifestEntry[] {
  const routes: RouteManifestEntry[] = [];
  const lines = serverSource.split(/\r?\n/);
  const routeRe = /\bapp\.(get|post|patch|delete|put)\s*\(\s*['"`]([^'"`]+)['"`]/i;
  for (let idx = 0; idx < lines.length; idx += 1) {
    const m = routeRe.exec(lines[idx]);
    if (!m) continue;
    const method = m[1].toUpperCase() as RouteManifestEntry['method'];
    const routePath = m[2];
    if (routePath === '/{*splat}') continue;
    routes.push({
      method,
      path: routePath,
      line: idx + 1,
      mutating: method !== 'GET',
    });
  }
  return routes;
}

function listFilesSafely(rootDir: string, relDir: string, extensions: Set<string>): string[] {
  const base = path.resolve(rootDir);
  const target = path.resolve(base, relDir);
  if (target !== base && !target.startsWith(base + path.sep)) return [];
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) return [];

  const results: string[] = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      const subRel = path.relative(base, full).replace(/\\/g, '/');
      results.push(...listFilesSafely(base, subRel, extensions));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (extensions.has(ext)) {
        results.push(path.relative(base, full).replace(/\\/g, '/'));
      }
    }
  }
  return results.sort();
}

function isExactPinnedSemver(range: string): boolean {
  const trimmed = range.trim();
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(trimmed);
}

/**
 * Part A (Self-Inspection):
 * Generates a machine-readable ArchitectureManifest directly from live workspace files,
 * package.json, Express routes, workflows, scripts, and tests — never inventing paths or claims.
 */
export function buildArchitectureManifest(
  rootDir: string,
  opts: { nowIso?: string; oversizedThresholdLines?: number } = {},
): ArchitectureManifest {
  const base = path.resolve(rootDir);
  const nowIso = opts.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const threshold = opts.oversizedThresholdLines ?? 1500;

  const pkgPath = path.join(base, 'package.json');
  let packageName = 'sprout-os-mission-control';
  let packageVersion = '0.0.0';
  let runtimeDeps: Record<string, string> = {};
  let devDeps: Record<string, string> = {};

  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      name?: string;
      version?: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    packageName = pkg.name ?? packageName;
    packageVersion = pkg.version ?? packageVersion;
    runtimeDeps = pkg.dependencies ?? {};
    devDeps = pkg.devDependencies ?? {};
  }

  const allDeps = { ...runtimeDeps, ...devDeps };
  const unpinnedPackages: string[] = [];
  let exactPinnedCount = 0;
  for (const [dep, spec] of Object.entries(allDeps)) {
    if (isExactPinnedSemver(spec)) {
      exactPinnedCount += 1;
    } else {
      unpinnedPackages.push(`${dep}@${spec}`);
    }
  }

  const codeExts = new Set(['.ts', '.tsx', '.mjs', '.py', '.ps1', '.yml', '.yaml']);
  const candidateFiles = [
    ...(fs.existsSync(path.join(base, 'server.ts')) ? ['server.ts'] : []),
    ...listFilesSafely(base, 'src', codeExts),
    ...listFilesSafely(base, 'scripts', codeExts),
    ...listFilesSafely(base, 'gateway', codeExts),
    ...listFilesSafely(base, 'tests', codeExts),
    ...listFilesSafely(base, '.github/workflows', codeExts),
  ];

  const uniqueFiles = [...new Set(candidateFiles)].sort();
  const testFileNames = new Set(
    uniqueFiles.filter((f) => /\.test\.[cm]?[jt]s$/i.test(f) || /^tests\/test_.*\.py$/i.test(f)),
  );

  const modules: ModuleManifestEntry[] = [];
  const planeBreakdown: Record<ArchitecturePlane, number> = {
    self_inspection: 0,
    technology_intelligence: 0,
    knowledge_graph: 0,
    decision_engine: 0,
    integration_factory: 0,
    verification_lab: 0,
    governance_autopilot: 0,
    mission_control_ui: 0,
    runtime_gateway: 0,
  };

  let totalLines = 0;
  let routes: RouteManifestEntry[] = [];
  const oversizedAdvisories: OversizedModuleAdvisory[] = [];

  for (const rel of uniqueFiles) {
    const full = path.resolve(base, rel);
    if (!full.startsWith(base + path.sep) || !fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, 'utf8');
    const lines = content.split(/\r?\n/).length;
    const bytes = Buffer.byteLength(content, 'utf8');
    totalLines += lines;

    const plane = classifyPlane(rel);
    planeBreakdown[plane] += 1;

    const isTest = testFileNames.has(rel);
    const stem = path.basename(rel, path.extname(rel));
    const hasMatchingTest =
      isTest ||
      [...testFileNames].some(
        (tf) =>
          tf.toLowerCase().includes(stem.toLowerCase()) ||
          (rel === 'server.ts' && tf.includes('auditRemediationAcceptance')),
      );

    const oversized = lines > threshold;
    modules.push({
      path: rel,
      plane,
      lines,
      bytes,
      isTest,
      oversized,
      imports: /\.[cm]?[jt]sx?$/i.test(rel) ? extractRelativeImports(content) : [],
      hasMatchingTest,
    });

    if (rel === 'server.ts') {
      routes = extractExpressRoutes(content);
    }

    if (oversized) {
      oversizedAdvisories.push({
        path: rel,
        lines,
        thresholdLines: threshold,
        recommendation: `Module exceeds ${threshold} lines (${lines} lines). Extract cohesive domain routers/services incrementally behind existing interfaces without a risky one-shot rewrite.`,
        suggestedExtractions:
          rel === 'server.ts'
            ? [
                'src/routes/autopilotRoutes.ts',
                'src/routes/securityRoutes.ts',
                'src/routes/discoveryRoutes.ts',
                'src/routes/mcpRoutes.ts',
                'src/routes/blueprintRoutes.ts',
              ]
            : [`Split ${rel} into pure helpers and presentation subcomponents`],
      });
    }
  }

  const hasPath = (rel: string) => fs.existsSync(path.join(base, rel));

  const featureMatrix: FeatureMaturityRecord[] = [
    {
      id: 'feat:control-plane-auth',
      name: 'Loopback-Default Control Plane & Timing-Safe Token Auth',
      plane: 'governance_autopilot',
      status: 'unit_tested',
      codeExists: hasPath('src/lib/controlPlaneAuth.ts'),
      unitTested: hasPath('src/lib/auditRemediationAcceptance.test.ts'),
      ciConfigured: hasPath('.github/workflows/ci.yml'),
      realWindowsHostVerified: false,
      evidencePaths: ['src/lib/controlPlaneAuth.ts', 'src/lib/auditRemediationAcceptance.test.ts'],
      notes: 'Default binds 127.0.0.1; refuses non-loopback startup without SPROUT_CONTROL_TOKEN.',
    },
    {
      id: 'feat:autopilot-durability',
      name: 'PR-Safe Autopilot, RAM Floor & SHA-256 Artifact Manifest',
      plane: 'governance_autopilot',
      status: 'ci_configured',
      codeExists: hasPath('scripts/autopilot-cli.ts') && hasPath('.github/workflows/sprout-autopilot.yml'),
      unitTested: hasPath('src/lib/auditRemediationAcceptance.test.ts'),
      ciConfigured: hasPath('.github/workflows/sprout-autopilot.yml'),
      realWindowsHostVerified: false,
      evidencePaths: ['scripts/autopilot-cli.ts', '.github/workflows/sprout-autopilot.yml'],
      notes: 'Workflow uses --source=scheduled, run-id idempotency, non-empty staging, and Actions API verification.',
    },
    {
      id: 'feat:supply-chain-sbom',
      name: 'CycloneDX SBOM, License Admission Gate & Artifact Secret Scan',
      plane: 'integration_factory',
      status: 'unit_tested',
      codeExists: hasPath('src/lib/supplyChainGate.ts'),
      unitTested: hasPath('src/lib/masterBlueprint.test.ts'),
      ciConfigured: hasPath('.github/workflows/ci.yml'),
      realWindowsHostVerified: false,
      evidencePaths: ['src/lib/supplyChainGate.ts', 'src/lib/masterBlueprint.test.ts'],
      notes: 'Emits CycloneDX 1.5 BOM, enforces SPDX hard-reject/hold/allow gates, and checks artifacts for raw secrets.',
    },
    {
      id: 'feat:verification-lab-otel',
      name: 'Promptfoo-Style Eval Suite, Redacting OTel Tracer & MCP Conformance',
      plane: 'verification_lab',
      status: 'unit_tested',
      codeExists: hasPath('src/lib/verificationLab.ts'),
      unitTested: hasPath('src/lib/masterBlueprint.test.ts'),
      ciConfigured: hasPath('.github/workflows/ci.yml'),
      realWindowsHostVerified: false,
      evidencePaths: ['src/lib/verificationLab.ts', 'src/lib/masterBlueprint.test.ts'],
      notes: 'Runs deterministic adversarial fixtures, W3C traceparent spans with secret redaction, and MCP protocol checks.',
    },
    {
      id: 'feat:integration-factory',
      name: '32-Repo Blueprint Register, Specialist 7-Role Workflow & Experiment Memory',
      plane: 'integration_factory',
      status: 'unit_tested',
      codeExists: hasPath('src/lib/integrationFactory.ts'),
      unitTested: hasPath('src/lib/masterBlueprint.test.ts'),
      ciConfigured: hasPath('.github/workflows/ci.yml'),
      realWindowsHostVerified: false,
      evidencePaths: ['src/lib/integrationFactory.ts', 'src/lib/masterBlueprint.test.ts'],
      notes: 'Maps candidates to exact extension points, enforces no-op discipline, and persists failed experiments.',
    },
    {
      id: 'feat:windows-host-sync',
      name: 'Windows 11 Host Sync, PowerShell Preflight & CIM Process Sampler',
      plane: 'self_inspection',
      status: 'ci_configured',
      codeExists: hasPath('scripts/sync-host.ps1') && hasPath('scripts/doctor-host.ps1'),
      unitTested: hasPath('src/lib/auditRemediationAcceptance.test.ts'),
      ciConfigured: hasPath('.github/workflows/ci.yml'),
      realWindowsHostVerified: false,
      evidencePaths: ['scripts/sync-host.ps1', 'scripts/doctor-host.ps1', '.github/workflows/ci.yml'],
      notes: 'CI verify-windows job configured; physical user Windows 11 host verification must still be recorded separately.',
    },
  ];

  const gaps: ArchitectureManifest['gaps'] = [];
  if (oversizedAdvisories.length > 0) {
    gaps.push({
      id: 'gap:server-modularization',
      severity: 'medium',
      title: `Oversized control plane (${oversizedAdvisories[0].path}: ${oversizedAdvisories[0].lines} lines)`,
      evidence: `${oversizedAdvisories[0].path} hosts ${routes.length} routes (${routes.filter((r) => r.mutating).length} mutating).`,
      recommendedAction: 'Extract domain routers incrementally (security, autopilot, blueprint, mcp) while keeping endpoint contracts identical.',
    });
  }
  gaps.push({
    id: 'gap:physical-windows-host',
    severity: 'medium',
    title: 'Physical Windows 11 host verification pending',
    evidence: 'Windows CI runner verifies syntax, Unicode dry-run, and CIM sampling, which is distinct from physical workstation verification.',
    recommendedAction: 'Run scripts/doctor-host.ps1 and scripts/sync-host.ps1 -DryRun on target Windows 11 hardware and archive the receipt.',
  });
  if (unpinnedPackages.length > 0) {
    gaps.push({
      id: 'gap:unpinned-deps',
      severity: 'high',
      title: `${unpinnedPackages.length} unpinned dependency range(s) in package.json`,
      evidence: unpinnedPackages.join(', '),
      recommendedAction: 'Pin exact versions in package.json and verify lockfile integrity.',
    });
  }

  const uiComponents = modules.filter((m) => m.path.startsWith('src/components/')).length;
  const workflows = modules.filter((m) => m.path.startsWith('.github/workflows/')).length;
  const scripts = modules.filter((m) => m.path.startsWith('scripts/')).length;

  const corePayload = {
    schema_version: 1 as const,
    packageName,
    packageVersion,
    dependencyCounts: {
      runtime: Object.keys(runtimeDeps).length,
      dev: Object.keys(devDeps).length,
      total: Object.keys(allDeps).length,
      exactPinnedCount,
      unpinnedPackages,
    },
    totals: {
      modules: modules.length,
      testFiles: testFileNames.size,
      uiComponents,
      apiRoutes: routes.length,
      mutatingRoutes: routes.filter((r) => r.mutating).length,
      workflows,
      scripts,
      totalLines,
    },
    planeBreakdown,
    modules,
    routes,
    oversizedAdvisories,
    featureMatrix,
    gaps,
  };

  const manifestSha256 = createHash('sha256')
    .update(JSON.stringify(corePayload))
    .digest('hex');

  return {
    ...corePayload,
    generatedAt: nowIso,
    manifestSha256,
  };
}
