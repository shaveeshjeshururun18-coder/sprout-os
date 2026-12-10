import { createHash, randomBytes } from 'node:crypto';
import { isValidPinnedCommitSha, type UnifiedIntakeLockEntry } from './safeIntake.ts';
import { SRT_PINNED_PACKAGE, SRT_WINDOWS_PREREQUISITE } from './efficiencyEngine.ts';
import type { McpServerConfig } from './types.ts';

export type SecurityEventCategory =
  | 'firewall_block'
  | 'hitl_required'
  | 'hitl_decision'
  | 'secret_leak_blocked'
  | 'trust_revoked'
  | 'trust_restored'
  | 'rate_limited'
  | 'runtime_anomaly'
  | 'supply_chain_scan'
  | 'skill_demoted'
  | 'self_healing_diagnostic'
  | 'self_healing_repair';

export type SecurityEventSeverity = 'info' | 'warn' | 'high' | 'critical';

export interface SecurityEventRecord {
  id: string;
  timestamp: string;
  category: SecurityEventCategory;
  severity: SecurityEventSeverity;
  actor: string;
  target: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface SecurityEventStore {
  schema_version: 1;
  updated_at: string;
  events: SecurityEventRecord[];
}

export type RevocationTargetType = 'skill' | 'tool' | 'mcp_server';

export interface RevocationEntry {
  id: string;
  targetType: RevocationTargetType;
  targetId: string;
  reason: string;
  revokedAt: string;
  revokedBy: string;
  active: boolean;
  restoredAt: string | null;
}

export interface RevocationStore {
  schema_version: 1;
  updated_at: string;
  entries: RevocationEntry[];
}

export interface SecretLeakFinding {
  code: string;
  label: string;
  redactedPreview: string;
  location: string;
}

export interface SecretLeakScanResult {
  clean: boolean;
  blocked: boolean;
  findings: SecretLeakFinding[];
  scannedChars: number;
  scannedAt: string;
}

const SECRET_LEAK_RULES: Array<{ code: string; label: string; re: RegExp }> = [
  {
    code: 'github_pat',
    label: 'GitHub Personal Access Token',
    re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,})\b/g,
  },
  {
    code: 'aws_access_key',
    label: 'AWS Access Key ID',
    re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    code: 'openai_or_anthropic_key',
    label: 'LLM Provider API Key (OpenAI / Anthropic)',
    re: /\b(?:sk-ant-[A-Za-z0-9_-]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,})\b/g,
  },
  {
    code: 'google_api_key',
    label: 'Google API Key',
    re: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    code: 'slack_token',
    label: 'Slack API Token',
    re: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
  },
  {
    code: 'pem_private_key',
    label: 'PEM Private Key Material',
    re: /-----BEGIN\s+(?:RSA|EC|OPENSSH|DSA|PGP)?\s*PRIVATE KEY-----/g,
  },
  {
    code: 'bearer_jwt',
    label: 'Raw JWT / Bearer Credential',
    re: /\bBearer\s+eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g,
  },
];

function redactSecretSample(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 10) return '[REDACTED]';
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

/**
 * Scans tool arguments, outputs, files, or logs for raw secret material.
 * Never returns the raw secret value — only redacted previews.
 */
export function scanPayloadForSecretLeaks(
  payload: unknown,
  location = 'payload',
): SecretLeakScanResult {
  const serialized =
    typeof payload === 'string'
      ? payload
      : (() => {
          try {
            return JSON.stringify(payload ?? '');
          } catch {
            return String(payload ?? '');
          }
        })();

  const findings: SecretLeakFinding[] = [];
  const seen = new Set<string>();

  for (const rule of SECRET_LEAK_RULES) {
    rule.re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.re.exec(serialized)) !== null) {
      const sample = match[0];
      // Ignore vault:// placeholders
      if (sample.includes('vault://')) continue;
      const preview = redactSecretSample(sample);
      const dedupeKey = `${rule.code}:${preview}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        findings.push({
          code: rule.code,
          label: rule.label,
          redactedPreview: preview,
          location,
        });
      }
      if (findings.length >= 20) break;
    }
  }

  return {
    clean: findings.length === 0,
    blocked: findings.length > 0,
    findings,
    scannedChars: serialized.length,
    scannedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
}

export function scrubSecretsFromText(text: string): string {
  let out = String(text || '');
  for (const rule of SECRET_LEAK_RULES) {
    rule.re.lastIndex = 0;
    out = out.replace(rule.re, `[REDACTED:${rule.code}]`);
  }
  return out;
}

export function buildEmptySecurityEventStore(): SecurityEventStore {
  return {
    schema_version: 1,
    updated_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    events: [],
  };
}

/**
 * Appends a sanitized event to the bounded Security Event Timeline (newest first).
 * Scrubs any raw secret material before storing.
 */
export function appendSecurityEvent(
  store: SecurityEventStore,
  input: Omit<SecurityEventRecord, 'id' | 'timestamp'>,
  maxEvents = 250,
): { store: SecurityEventStore; record: SecurityEventRecord } {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const safeMeta: Record<string, string | number | boolean> = {};
  if (input.metadata) {
    for (const [k, v] of Object.entries(input.metadata)) {
      safeMeta[k] = typeof v === 'string' ? scrubSecretsFromText(v) : v;
    }
  }
  const record: SecurityEventRecord = {
    id: `sec-${randomBytes(5).toString('hex')}`,
    timestamp: nowIso,
    category: input.category,
    severity: input.severity,
    actor: scrubSecretsFromText(input.actor),
    target: scrubSecretsFromText(input.target),
    summary: scrubSecretsFromText(input.summary),
    ...(Object.keys(safeMeta).length > 0 ? { metadata: safeMeta } : {}),
  };
  const nextEvents = [record, ...(store.events ?? [])].slice(0, Math.max(20, maxEvents));
  return {
    store: {
      schema_version: 1,
      updated_at: nowIso,
      events: nextEvents,
    },
    record,
  };
}

export function buildEmptyRevocationStore(): RevocationStore {
  return {
    schema_version: 1,
    updated_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    entries: [],
  };
}

export function revokeTrustTarget(
  store: RevocationStore,
  params: {
    targetType: RevocationTargetType;
    targetId: string;
    reason: string;
    revokedBy?: string;
  },
): { store: RevocationStore; entry: RevocationEntry } {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const cleanId = params.targetId.trim().toLowerCase();
  const entries = [...(store.entries ?? [])];
  const existingIdx = entries.findIndex(
    (e) => e.targetType === params.targetType && e.targetId.toLowerCase() === cleanId,
  );
  const entry: RevocationEntry = {
    id:
      existingIdx >= 0
        ? entries[existingIdx].id
        : `rev-${createHash('sha256').update(`${params.targetType}:${cleanId}`).digest('hex').slice(0, 10)}`,
    targetType: params.targetType,
    targetId: params.targetId.trim(),
    reason: scrubSecretsFromText(params.reason.trim() || 'Revoked by operator in Security Operations'),
    revokedAt: nowIso,
    revokedBy: params.revokedBy?.trim() || 'operator',
    active: true,
    restoredAt: null,
  };
  if (existingIdx >= 0) {
    entries[existingIdx] = entry;
  } else {
    entries.unshift(entry);
  }
  return {
    store: { schema_version: 1, updated_at: nowIso, entries },
    entry,
  };
}

export function restoreTrustTarget(
  store: RevocationStore,
  idOrTarget: string,
): { store: RevocationStore; entry: RevocationEntry | null } {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const key = idOrTarget.trim().toLowerCase();
  const entries = (store.entries ?? []).map((e) => ({ ...e }));
  const found = entries.find(
    (e) => e.id.toLowerCase() === key || e.targetId.toLowerCase() === key,
  );
  if (!found) {
    return { store, entry: null };
  }
  found.active = false;
  found.restoredAt = nowIso;
  return {
    store: { schema_version: 1, updated_at: nowIso, entries },
    entry: found,
  };
}

export function isTargetRevoked(
  store: RevocationStore | null | undefined,
  targetType: RevocationTargetType,
  targetId: string,
): RevocationEntry | null {
  if (!store?.entries?.length) return null;
  const clean = targetId.trim().toLowerCase().replace(/^sprout\//, '');
  return (
    store.entries.find(
      (e) =>
        e.active &&
        e.targetType === targetType &&
        e.targetId.trim().toLowerCase().replace(/^sprout\//, '') === clean,
    ) ?? null
  );
}

// ── Supply Chain Guardian & Dependency Risk Graph (GUAC + OSV-Scanner + Sigstore inspired) ──

export type LicenseCompatibility = 'compatible' | 'copyleft_review' | 'unknown';

export interface SupplyChainPackageRow {
  name: string;
  specVersion: string;
  resolvedVersion: string;
  section: 'dependencies' | 'devDependencies';
  exactPinned: boolean;
  versionDrift?: boolean;
  license: string;
  licenseStatus: LicenseCompatibility;
  vulnerabilities: Array<{ id: string; summary: string; severity: string }>;
  riskLevel: 'low' | 'medium' | 'high';
}

export interface SupplyChainGraphEdge {
  from: string;
  to: string;
  relation: 'depends_on' | 'upstream_pinned' | 'serves_mcp';
}

export interface SupplyChainReport {
  generatedAt: string;
  osvMode: 'live' | 'offline_static';
  osvNote: string;
  summary: {
    totalPackages: number;
    exactPinnedPackages: number;
    floatingRangePackages: number;
    vulnerablePackages: number;
    copyleftOrUnknownLicenses: number;
    lockedSkillsCount: number;
    upstreamPinnedSkillsCount: number;
    unpinnedUpstreamSkillsCount?: number;
    activeMcpServersCount: number;
  };
  packages: SupplyChainPackageRow[];
  edges: SupplyChainGraphEdge[];
}

export function classifyLicenseCompatibility(licenseRaw: string): LicenseCompatibility {
  const norm = String(licenseRaw || '').trim().toUpperCase();
  if (!norm || norm === 'UNKNOWN' || norm === 'UNLICENSED') return 'unknown';
  if (/(AGPL|GPL|LGPL|SSPL|BUSL)/.test(norm)) return 'copyleft_review';
  if (/(MIT|APACHE-2\.0|APACHE|BSD|ISC|MPL-2\.0|UNLICENSE|CC0|0BSD)/.test(norm)) {
    return 'compatible';
  }
  return 'unknown';
}

const EXACT_SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const EXACT_NPM_ALIAS_RE = /^npm:[^@\s]+@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/;
const EXACT_GIT_SHA_PIN_RE = /^(?:git\+https?:\/\/|github:)[^\s#]+#([0-9a-f]{40})$/i;

export function normalizeSemverVersion(spec: string): { resolved: string; exactPinned: boolean } {
  const raw = String(spec || '').trim();
  if (!raw) return { resolved: '', exactPinned: false };

  // Explicitly floating / wildcard / range / dist-tag forms are never exact pins
  if (
    raw === '*' ||
    /^(?:latest|next|canary|beta|alpha|rc)$/i.test(raw) ||
    /[*^~<>|]|\s+-\s+|\.x\b/i.test(raw)
  ) {
    const firstSemver = raw.match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/);
    return {
      resolved: firstSemver ? firstSemver[0] : raw.replace(/^[\^~>=<\s]+/, '').trim() || raw,
      exactPinned: false,
    };
  }

  if (EXACT_SEMVER_RE.test(raw)) {
    return { resolved: raw, exactPinned: true };
  }

  const npmAlias = raw.match(EXACT_NPM_ALIAS_RE);
  if (npmAlias) {
    return { resolved: npmAlias[1], exactPinned: true };
  }

  const gitShaPin = raw.match(EXACT_GIT_SHA_PIN_RE);
  if (gitShaPin) {
    return { resolved: gitShaPin[1], exactPinned: true };
  }

  // Unpinned git/file/workspace/http references are not exact pins
  return {
    resolved: raw,
    exactPinned: false,
  };
}

export function buildSupplyChainReport(params: {
  packageJson: {
    name?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  installedMeta?: Record<string, { version?: string; license?: string }>;
  lockfileEntries: Record<string, UnifiedIntakeLockEntry>;
  activeMcpServers: Record<string, McpServerConfig>;
  osvFindingsByPkg?: Record<string, Array<{ id: string; summary: string; severity: string }>>;
  osvMode?: 'live' | 'offline_static';
  osvNote?: string;
}): SupplyChainReport {
  const packages: SupplyChainPackageRow[] = [];
  const edges: SupplyChainGraphEdge[] = [];
  const appNode = params.packageJson.name || 'sprout-os-mission-control';

  const processSection = (
    deps: Record<string, string> | undefined,
    section: 'dependencies' | 'devDependencies',
  ) => {
    for (const [name, specVersion] of Object.entries(deps ?? {}).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const { resolved, exactPinned } = normalizeSemverVersion(specVersion);
      const installed = params.installedMeta?.[name];
      const resolvedVersion = installed?.version || resolved;
      const versionDrift = Boolean(
        exactPinned &&
          installed?.version &&
          EXACT_SEMVER_RE.test(resolved) &&
          installed.version !== resolved,
      );
      const license = installed?.license || 'Unknown';
      const licenseStatus = classifyLicenseCompatibility(license);
      const vulnerabilities = params.osvFindingsByPkg?.[name] ?? [];
      const riskLevel: 'low' | 'medium' | 'high' =
        vulnerabilities.length > 0
          ? 'high'
          : !exactPinned || versionDrift || licenseStatus === 'copyleft_review'
            ? 'medium'
            : 'low';

      packages.push({
        name,
        specVersion,
        resolvedVersion,
        section,
        exactPinned: exactPinned && !versionDrift,
        ...(versionDrift ? { versionDrift: true } : {}),
        license,
        licenseStatus,
        vulnerabilities,
        riskLevel,
      });
      edges.push({ from: appNode, to: `npm:${name}@${resolvedVersion}`, relation: 'depends_on' });
    }
  };

  processSection(params.packageJson.dependencies, 'dependencies');
  processSection(params.packageJson.devDependencies, 'devDependencies');

  const lockValues = Object.values(params.lockfileEntries ?? {});
  let upstreamPinnedSkillsCount = 0;
  let unpinnedUpstreamSkillsCount = 0;
  for (const entry of lockValues) {
    if (entry.upstreamRepo) {
      if (isValidPinnedCommitSha(entry.upstreamCommitSha)) {
        upstreamPinnedSkillsCount += 1;
        edges.push({
          from: `skill:${entry.name}`,
          to: `github:${entry.upstreamRepo}@${entry.upstreamCommitSha.slice(0, 12)}`,
          relation: 'upstream_pinned',
        });
      } else {
        unpinnedUpstreamSkillsCount += 1;
      }
    }
  }

  for (const [server, cfg] of Object.entries(params.activeMcpServers ?? {})) {
    edges.push({
      from: appNode,
      to: `mcp:${server} (${cfg.type})`,
      relation: 'serves_mcp',
    });
  }

  const exactPinnedPackages = packages.filter((p) => p.exactPinned).length;
  const vulnerablePackages = packages.filter((p) => p.vulnerabilities.length > 0).length;
  const copyleftOrUnknownLicenses = packages.filter((p) => p.licenseStatus !== 'compatible').length;

  return {
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    osvMode: params.osvMode ?? 'offline_static',
    osvNote:
      params.osvNote ??
      'Offline static supply-chain inventory (click Live OSV Scan to query free zero-key api.osv.dev).',
    summary: {
      totalPackages: packages.length,
      exactPinnedPackages,
      floatingRangePackages: packages.length - exactPinnedPackages,
      vulnerablePackages,
      copyleftOrUnknownLicenses,
      lockedSkillsCount: lockValues.length,
      upstreamPinnedSkillsCount,
      unpinnedUpstreamSkillsCount,
      activeMcpServersCount: Object.keys(params.activeMcpServers ?? {}).length,
    },
    packages,
    edges,
  };
}

/**
 * Queries the free, zero-API-key OSV.dev batch vulnerability endpoint for npm packages.
 * Falls back gracefully if network egress is unavailable.
 */
export async function queryOsvBatchForNpm(
  packages: Array<{ name: string; version: string }>,
  timeoutMs = 4500,
): Promise<{
  mode: 'live' | 'offline_static';
  note: string;
  findingsByPkg: Record<string, Array<{ id: string; summary: string; severity: string }>>;
}> {
  const findingsByPkg: Record<string, Array<{ id: string; summary: string; severity: string }>> = {};
  if (packages.length === 0) {
    return { mode: 'live', note: '0 packages to query.', findingsByPkg };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const queries = packages.map((p) => ({
      package: { name: p.name, ecosystem: 'npm' },
      version: p.version,
    }));
    const res = await fetch('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        mode: 'offline_static',
        note: `OSV.dev returned HTTP ${res.status}; fell back to offline static audit.`,
        findingsByPkg,
      };
    }
    const data = (await res.json()) as {
      results?: Array<{ vulns?: Array<{ id?: string; summary?: string; modified?: string }> }>;
    };
    const results = Array.isArray(data.results) ? data.results : [];
    let totalVulns = 0;
    for (let i = 0; i < packages.length; i += 1) {
      const vulns = results[i]?.vulns ?? [];
      if (vulns.length > 0) {
        totalVulns += vulns.length;
        findingsByPkg[packages[i].name] = vulns.map((v) => ({
          id: String(v.id || 'OSV-UNKNOWN'),
          summary: String(v.summary || 'Advisory reported by OSV.dev'),
          severity: 'advisory',
        }));
      }
    }
    return {
      mode: 'live',
      note: `Live OSV.dev batch query scanned ${packages.length} npm packages (${totalVulns} advisory hits).`,
      findingsByPkg,
    };
  } catch (err) {
    return {
      mode: 'offline_static',
      note: `OSV.dev unreachable (${err instanceof Error ? err.message : 'network error'}); showing offline static inventory.`,
      findingsByPkg,
    };
  } finally {
    clearTimeout(timer);
  }
}

// ── Per-Server Sandbox Profiles (OPA + srt Least-Privilege Policies) ──

export interface ServerSandboxProfile {
  server: string;
  transport: 'stdio' | 'remote';
  profileTier: 'local_repo_strict' | 'network_scoped' | 'remote_https_zero_ram';
  fsReadAllow: string[];
  fsWriteAllow: string[];
  fsDenyAlways: string[];
  networkAllowDomains: string[];
  allowedEnvKeys: string[];
  srtCommand: string | null;
  windowsPrerequisite: string | null;
  profileJson: string;
}

const DEFAULT_DENY_PATHS = [
  '~/.ssh',
  '~/.aws',
  '~/.gnupg',
  '~/.kube',
  '%LOCALAPPDATA%/Google/Chrome/User Data',
];

export function buildServerSandboxProfiles(
  mcpServers: Record<string, McpServerConfig>,
): ServerSandboxProfile[] {
  const profiles: ServerSandboxProfile[] = [];
  for (const [server, cfg] of Object.entries(mcpServers).sort(([a], [b]) => a.localeCompare(b))) {
    const key = server.toLowerCase();
    const allowedEnvKeys = Object.keys(cfg.env ?? {});
    if (cfg.type === 'remote') {
      let host = 'remote-mcp';
      try {
        host = new URL(cfg.serverUrl || 'https://localhost').hostname;
      } catch {
        host = 'remote-mcp';
      }
      const policyObj = {
        server,
        transport: 'remote',
        filesystem: { readAllow: [], writeAllow: [], deny: DEFAULT_DENY_PATHS },
        network: { allowDomains: [host], denyAllOtherEgress: true },
        envAllowlist: allowedEnvKeys,
      };
      profiles.push({
        server,
        transport: 'remote',
        profileTier: 'remote_https_zero_ram',
        fsReadAllow: [],
        fsWriteAllow: [],
        fsDenyAlways: DEFAULT_DENY_PATHS,
        networkAllowDomains: [host],
        allowedEnvKeys,
        srtCommand: null,
        windowsPrerequisite: null,
        profileJson: JSON.stringify(policyObj, null, 2),
      });
      continue;
    }

    const isGitOnly = key === 'git' || key.includes('filesystem');
    const isGithub = key.includes('github');
    const isFirecrawl = key.includes('firecrawl');

    const fsReadAllow = isGitOnly ? ['./workspace'] : ['./workspace/docs/discovery'];
    const fsWriteAllow = isGitOnly ? ['./workspace'] : [];
    const networkAllowDomains = isGitOnly
      ? []
      : isGithub
        ? ['api.github.com', 'github.com']
        : isFirecrawl
          ? ['api.firecrawl.dev']
          : ['localhost'];

    const args = (cfg.args ?? []).join(' ');
    const originalCmd = `${cfg.command || ''}${args ? ` ${args}` : ''}`.trim();
    const srtCommand = `npx --yes ${SRT_PINNED_PACKAGE} -- ${originalCmd}`;

    const policyObj = {
      server,
      transport: 'stdio',
      sandboxPackage: SRT_PINNED_PACKAGE,
      filesystem: {
        readAllow: fsReadAllow,
        writeAllow: fsWriteAllow,
        deny: DEFAULT_DENY_PATHS,
      },
      network: {
        allowDomains: networkAllowDomains,
        denyAllOtherEgress: true,
      },
      envAllowlist: allowedEnvKeys,
      secretBroker: 'vault://',
    };

    profiles.push({
      server,
      transport: 'stdio',
      profileTier: isGitOnly ? 'local_repo_strict' : 'network_scoped',
      fsReadAllow,
      fsWriteAllow,
      fsDenyAlways: DEFAULT_DENY_PATHS,
      networkAllowDomains,
      allowedEnvKeys,
      srtCommand,
      windowsPrerequisite: SRT_WINDOWS_PREREQUISITE,
      profileJson: JSON.stringify(policyObj, null, 2),
    });
  }
  return profiles;
}
