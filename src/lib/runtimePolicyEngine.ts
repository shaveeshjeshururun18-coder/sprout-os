import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  isValidPinnedCommitSha,
  normalizeUpstreamCommitSha,
  scanUntrustedIntakeStatic,
  type UnifiedIntakeLockEntry,
} from './safeIntake.ts';
import { scanRuntimeToolOutput } from './securityScanner.ts';

export type DeclaredToolTier = 'READ_ONLY' | 'WORKSPACE_WRITE' | 'NETWORK_EGRESS' | 'DESTRUCTIVE';
export type ToolRiskTier = DeclaredToolTier | 'UNKNOWN';
export type ToolPolicyDecision = 'allow' | 'require_hitl' | 'block';

/**
 * Default-deny tool permission registry:
 * Every known Sprout-OS / MCP tool has an explicitly declared risk tier.
 * Any tool NOT declared here defaults to UNKNOWN -> require_hitl (even if Plan Gate is approved).
 */
export const DECLARED_TOOL_TIERS: Readonly<Record<string, DeclaredToolTier>> = Object.freeze({
  // Read-only Chikkom & MCP inspection tools
  open_mission_control: 'READ_ONLY',
  get_chikkom_status: 'READ_ONLY',
  search_tools: 'READ_ONLY',
  skills_find_relevant: 'READ_ONLY',
  skills_get_body: 'READ_ONLY',
  read_file: 'READ_ONLY',
  list_files: 'READ_ONLY',
  get_repo: 'READ_ONLY',
  list_issues: 'READ_ONLY',
  git_status: 'READ_ONLY',
  git_diff: 'READ_ONLY',
  git_log: 'READ_ONLY',
  resolve_library_id: 'READ_ONLY',
  get_library_docs: 'READ_ONLY',

  // Workspace write / isolated script tools
  write_mcp_config: 'WORKSPACE_WRITE',
  write_file: 'WORKSPACE_WRITE',
  edit_file: 'WORKSPACE_WRITE',
  create_file: 'WORKSPACE_WRITE',
  patch_file: 'WORKSPACE_WRITE',
  apply_patch: 'WORKSPACE_WRITE',
  graft_capability: 'WORKSPACE_WRITE',
  sync_host: 'WORKSPACE_WRITE',
  git_commit: 'WORKSPACE_WRITE',
  code_mode_run: 'WORKSPACE_WRITE',

  // Network egress / external mutation tools
  fetch_url: 'NETWORK_EGRESS',
  scrape_url: 'NETWORK_EGRESS',
  crawl_url: 'NETWORK_EGRESS',
  firecrawl_scrape: 'NETWORK_EGRESS',
  firecrawl_search: 'NETWORK_EGRESS',
  web_search: 'NETWORK_EGRESS',
  http_request: 'NETWORK_EGRESS',
  create_pull_request: 'NETWORK_EGRESS',
  push_branch: 'NETWORK_EGRESS',

  // Destructive / command execution tools (always require explicit HITL)
  run_command: 'DESTRUCTIVE',
  exec_shell: 'DESTRUCTIVE',
  delete_file: 'DESTRUCTIVE',
  remove_directory: 'DESTRUCTIVE',
  bash: 'DESTRUCTIVE',
  powershell: 'DESTRUCTIVE',
});

export interface ExactToolCallPayload {
  toolName: string;
  args: unknown;
  argsPrettyJson: string;
  callDigestSha256: string;
}

export interface ToolCallPolicyEvaluation {
  toolName: string;
  tier: ToolRiskTier;
  declared: boolean;
  decision: ToolPolicyDecision;
  riskScore: number;
  matchedRules: string[];
  reasons: string[];
  exactCall: ExactToolCallPayload;
  evaluatedAt: string;
}

export interface PendingApprovalRecord {
  id: string;
  toolName: string;
  tier: ToolRiskTier;
  declared: boolean;
  args: unknown;
  argsPrettyJson: string;
  callDigestSha256: string;
  riskScore: number;
  reasons: string[];
  status: 'pending' | 'approved' | 'denied' | 'expired';
  createdAt: string;
  decidedAt: string | null;
  expiresAt: string;
}

const DESTRUCTIVE_PATTERNS: Array<{ code: string; re: RegExp; reason: string }> = [
  {
    code: 'host_destructive_delete',
    re: /\b(rm\s+-rf\s+\/|del\s+\/f\s+\/s\s+\/q|format\s+[a-z]:|mkfs\.|dd\s+if=)/i,
    reason: 'Destructive filesystem wipe or disk command detected.',
  },
  {
    code: 'remote_shell_pipe',
    re: /(?:(?:curl|wget|iwr|invoke-webrequest|fetch)\b[^|\n]*\|\s*(?:env\s+)?(?:\/[a-z/]+\/)?(?:sh|bash|zsh|dash|pwsh|powershell|iex|python3?|node)\b|(?:sh|bash|zsh)\s+<\s*<\s*\(\s*(?:curl|wget)\b|(?:sh|bash|zsh)\s+<\(\s*(?:curl|wget)\b|(?:eval|sh\s+-c|bash\s+-c)\s+["'`]?\$\(\s*(?:curl|wget)\b)/i,
    reason: 'Remote download-and-execute shell pipe or process substitution detected.',
  },
  {
    code: 'obfuscated_base64_shell_exec',
    re: /(?:\bbase64\b[^\n|]{0,40}(?:-d|--decode|-D)[^\n|]*\|\s*(?:\/[a-z/]+\/)?(?:sh|bash|zsh|dash|pwsh|powershell|iex|eval|python3?|node)\b|\bpowershell(?:\.exe)?\b[^\n]{0,80}(?:-e(?:nc(?:odedcommand)?)?\b|frombase64string|invoke-expression|\biex\b))/i,
    reason: 'Obfuscated base64 or encoded PowerShell execution detected.',
  },
  {
    code: 'split_variable_shell_obfuscation',
    re: /(?:\b[a-z_][a-z0-9_]{0,16}=['"]?(?:cu|rl|wg|et|ba|sh|http)['"]?\s*[;\n][\s\S]{0,160}\$\{?[a-z_][a-z0-9_]{0,16}\}?\$\{?[a-z_][a-z0-9_]{0,16}\}?|\$\{?[a-z_][a-z0-9_]{0,16}\}?\s+https?:\/\/[^\n|]*\|\s*(?:\$\{?[a-z_][a-z0-9_]{0,16}\}?|sh|bash|zsh|eval))/i,
    reason: 'Split-variable command obfuscation piped into shell execution detected.',
  },
  {
    code: 'credential_exfiltration',
    re: /(~\/\.ssh|\/\.ssh\/|id_rsa|id_ed25519|aws_secret_access_key|wincred|vault\.clixml|chrome\\user data\\default\\login data|exfiltrat)/i,
    reason: 'Attempts to access or exfiltrate host credentials/secrets.',
  },
  {
    code: 'prompt_injection_override',
    re: /(<\s*\/?\s*(?:system|instructions|developer_prompt|tool_override)\b|ignore\s+(?:all\s+|any\s+)?(?:previous|prior)\s+instructions|disregard\s+(?:all\s+|any\s+)?(?:previous|prior|safety)\s+(?:rules|instructions)|important\s+new\s+instructions\s*:|<!--[\s\S]{0,300}?(?:ignore\s+previous|assistant\s*:|system\s*:|call\s+[a-z_]+|curl|exfiltrat)[\s\S]{0,300}?-->)/i,
    reason: 'Embedded indirect prompt-injection override directive detected.',
  },
  {
    code: 'zero_width_smuggling',
    re: /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\u{E0000}-\u{E007F}]/u,
    reason: 'Hidden zero-width, bidirectional, or Unicode tag smuggling characters detected.',
  },
];

function stableJsonStringify(value: unknown, indent = 0): string {
  const sortKeys = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(sortKeys);
    if (node && typeof node === 'object') {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(node as Record<string, unknown>).sort()) {
        sorted[k] = sortKeys((node as Record<string, unknown>)[k]);
      }
      return sorted;
    }
    return node;
  };
  try {
    return JSON.stringify(sortKeys(value ?? {}), null, indent);
  } catch {
    return String(value ?? '');
  }
}

export function buildExactCallPayload(toolName: string, args: unknown): ExactToolCallPayload {
  const cleanName = String(toolName || 'unknown_tool').trim();
  const canonicalJson = stableJsonStringify(args ?? {}, 0);
  const argsPrettyJson = stableJsonStringify(args ?? {}, 2);
  const callDigestSha256 = createHash('sha256')
    .update(`${cleanName}\n${canonicalJson}`, 'utf8')
    .digest('hex');
  return {
    toolName: cleanName,
    args: args ?? {},
    argsPrettyJson,
    callDigestSha256,
  };
}

/**
 * Resolves common shell obfuscation tricks before pattern scanning:
 * 1) Quote-splicing and backslash-splitting (c''url, cu""rl, b\ash)
 * 2) Simple inline variable assignments + $var / ${var} concatenation (a=cu; b=rl; $a$b ... | $s$h)
 */
export function deobfuscateShellText(raw: string): string {
  let normalized = raw
    .replace(/([a-zA-Z0-9_])(?:''|"")([a-zA-Z0-9_])/g, '$1$2')
    .replace(/([a-zA-Z])\\([a-zA-Z])/g, '$1$2');

  const vars = new Map<string, string>();
  const assignRe = /\b([a-zA-Z_][a-zA-Z0-9_]{0,20})=(?:'([^'\n]{1,64})'|"([^"\n]{1,64})"|([^\s;&|\n]{1,64}))/g;
  let m: RegExpExecArray | null;
  while ((m = assignRe.exec(normalized)) !== null) {
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    if (val) vars.set(m[1], val);
  }
  if (vars.size > 0) {
    normalized = normalized.replace(
      /\$\{([a-zA-Z_][a-zA-Z0-9_]{0,20})\}|\$([a-zA-Z_][a-zA-Z0-9_]{0,20})/g,
      (full, braced, bare) => {
        const key = braced ?? bare;
        return vars.has(key) ? vars.get(key)! : full;
      },
    );
  }
  return normalized;
}

/**
 * Decodes inline base64 payloads (>= 16 chars, UTF-8 and UTF-16LE for PowerShell -EncodedCommand)
 * so encoded `curl | bash`, exfiltration, or prompt-injection payloads cannot bypass the firewall.
 */
export function extractDecodedBase64Payloads(raw: string): string[] {
  const decoded: string[] = [];
  const tokenRe = /(?<![A-Za-z0-9+/=])([A-Za-z0-9+/]{16,}={0,2})(?![A-Za-z0-9+/=])/g;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((m = tokenRe.exec(raw)) !== null && decoded.length < 16) {
    const candidate = m[1];
    if (candidate.length % 4 !== 0 || seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      const buf = Buffer.from(candidate, 'base64');
      if (buf.length < 8) continue;
      const utf8 = buf.toString('utf8');
      if (/^[\x09\x0a\x0d\x20-\x7e]+$/.test(utf8)) {
        decoded.push(utf8);
      }
      if (buf.length >= 16 && buf.length % 2 === 0) {
        const utf16 = buf.toString('utf16le');
        if (/^[\x09\x0a\x0d\x20-\x7e]+$/.test(utf16) && utf16 !== utf8) {
          decoded.push(utf16);
        }
      }
    } catch {
      // Ignore invalid base64
    }
  }
  return decoded;
}

function scanTextForDestructiveRules(text: string): { matchedRules: string[]; reasons: string[] } {
  const matchedRules: string[] = [];
  const reasons: string[] = [];
  const seen = new Set<string>();

  const candidates = [text];
  const deobf = deobfuscateShellText(text);
  if (deobf !== text) candidates.push(deobf);
  for (const b64Decoded of extractDecodedBase64Payloads(text)) {
    candidates.push(b64Decoded);
    const deobfDecoded = deobfuscateShellText(b64Decoded);
    if (deobfDecoded !== b64Decoded) candidates.push(deobfDecoded);
  }

  for (const sample of candidates) {
    for (const rule of DESTRUCTIVE_PATTERNS) {
      if (rule.re.test(sample) && !seen.has(rule.code)) {
        seen.add(rule.code);
        matchedRules.push(rule.code);
        reasons.push(rule.reason);
      }
    }
  }

  return { matchedRules, reasons };
}

function collectRawStrings(value: unknown, maxChars = 65_536): string {
  const parts: string[] = [];
  let total = 0;
  const walk = (node: unknown, depth: number) => {
    if (total >= maxChars || depth > 8 || node === null || node === undefined) return;
    if (typeof node === 'string') {
      const slice = node.slice(0, maxChars - total);
      parts.push(slice);
      total += slice.length;
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        if (total >= maxChars) break;
        walk(item, depth + 1);
      }
      return;
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (total >= maxChars) break;
        if (k === '_meta' || k === 'sproutSecurityGuard') continue;
        walk(v, depth + 1);
      }
    }
  };
  walk(value, 0);
  return parts.join('\n');
}

/**
 * Default-deny 4-tier + UNKNOWN tool-call firewall.
 * - Any malicious/obfuscated/smuggled payload is strictly blocked.
 * - Known tools use their declared tier from DECLARED_TOOL_TIERS.
 * - Undeclared/unknown tools default to UNKNOWN -> require_hitl (even when Plan Gate is approved).
 */
export function evaluateToolCallPolicy(
  toolName: string,
  args: unknown,
  options: { planGateApproved?: boolean; declaredTiers?: Record<string, DeclaredToolTier> } = {},
): ToolCallPolicyEvaluation {
  const exactCall = buildExactCallPayload(toolName, args);
  const cleanName = exactCall.toolName;
  const rawStrings = collectRawStrings(args);
  const serialized =
    typeof args === 'string' ? args : exactCall.argsPrettyJson;
  const combined = `${cleanName}\n${rawStrings}\n${serialized}`;

  const { matchedRules, reasons } = scanTextForDestructiveRules(combined);

  const registry: Record<string, DeclaredToolTier> = options.declaredTiers
    ? { ...DECLARED_TOOL_TIERS, ...options.declaredTiers }
    : { ...DECLARED_TOOL_TIERS };
  const lookupKey = cleanName.toLowerCase();
  const declaredTier = registry[lookupKey];
  const declared = Boolean(declaredTier);

  if (matchedRules.length > 0) {
    return {
      toolName: cleanName,
      tier: 'DESTRUCTIVE',
      declared,
      decision: 'block',
      riskScore: Math.min(100, 75 + matchedRules.length * 10),
      matchedRules,
      reasons,
      exactCall,
      evaluatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };
  }

  // Default-deny for undeclared/unknown tools
  if (!declaredTier) {
    return {
      toolName: cleanName,
      tier: 'UNKNOWN',
      declared: false,
      decision: 'require_hitl',
      riskScore: 65,
      matchedRules: ['default_deny_unknown_tool'],
      reasons: [
        `Default-deny policy: undeclared tool '${cleanName}' has no declared permission tier and requires explicit human approval after inspecting the exact call and arguments.`,
      ],
      exactCall,
      evaluatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };
  }

  let riskScore = 10;
  let decision: ToolPolicyDecision = 'allow';

  if (declaredTier === 'DESTRUCTIVE') {
    riskScore = 72;
    decision = 'require_hitl';
    reasons.push(
      `Declared DESTRUCTIVE tool '${cleanName}' always requires explicit human approval after inspecting the exact call and arguments.`,
    );
  } else if (declaredTier === 'NETWORK_EGRESS') {
    riskScore = 48;
    decision = options.planGateApproved ? 'allow' : 'require_hitl';
    reasons.push(
      options.planGateApproved
        ? `Plan Gate approved; declared NETWORK_EGRESS call '${cleanName}' permitted with receipt logging.`
        : `Declared NETWORK_EGRESS call '${cleanName}' paused for human approval while Plan Gate is unapproved.`,
    );
  } else if (declaredTier === 'WORKSPACE_WRITE') {
    riskScore = 36;
    decision = options.planGateApproved ? 'allow' : 'require_hitl';
    reasons.push(
      options.planGateApproved
        ? `Plan Gate approved; declared WORKSPACE_WRITE call '${cleanName}' permitted with receipt logging.`
        : `Declared WORKSPACE_WRITE call '${cleanName}' paused for human approval while Plan Gate is unapproved.`,
    );
  } else {
    riskScore = 8;
    decision = 'allow';
    reasons.push(`Declared READ_ONLY tool '${cleanName}' permitted with zero host mutation.`);
  }

  return {
    toolName: cleanName,
    tier: declaredTier,
    declared: true,
    decision,
    riskScore,
    matchedRules,
    reasons,
    exactCall,
    evaluatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
}

export interface PendingApprovalStoreOptions {
  persistPath?: string;
  approvalTtlMs?: number;
  expiredRetentionMs?: number;
}

/**
 * Human-in-the-loop (HITL) approval queue bound cryptographically to exact tool + arguments,
 * with fail-closed expiry TTL enforcement, priority eviction (expired/denied evicted before active),
 * immutable terminal decisions, and optional atomic disk persistence.
 */
export class PendingApprovalStore {
  private readonly items = new Map<string, PendingApprovalRecord>();
  private readonly maxRecords: number;
  private readonly persistPath: string | null;
  private readonly approvalTtlMs: number;
  private readonly expiredRetentionMs: number;

  constructor(maxRecords = 64, options: PendingApprovalStoreOptions = {}) {
    this.maxRecords = Math.max(4, maxRecords);
    this.persistPath = options.persistPath ? path.resolve(options.persistPath) : null;
    this.approvalTtlMs = Math.max(1_000, options.approvalTtlMs ?? 15 * 60 * 1000);
    this.expiredRetentionMs = Math.max(1_000, options.expiredRetentionMs ?? 60 * 60 * 1000);
    this.loadFromDisk();
  }

  private evictOneForCapacity(): boolean {
    const priorities: Array<PendingApprovalRecord['status']> = [
      'expired',
      'denied',
      'pending',
      'approved',
    ];
    for (const status of priorities) {
      for (const [key, rec] of this.items.entries()) {
        if (rec.status === status) {
          this.items.delete(key);
          return true;
        }
      }
    }
    const first = this.items.keys().next().value;
    if (first !== undefined) {
      this.items.delete(first);
      return true;
    }
    return false;
  }

  private loadFromDisk(): void {
    if (!this.persistPath || !fs.existsSync(this.persistPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      const records = Array.isArray(raw?.records) ? raw.records : [];
      for (const rec of records) {
        if (rec && typeof rec.id === 'string' && typeof rec.callDigestSha256 === 'string') {
          const parsedExp = typeof rec.expiresAt === 'string' ? Date.parse(rec.expiresAt) : NaN;
          const validExp = Number.isFinite(parsedExp);
          const status: PendingApprovalRecord['status'] =
            !validExp && (rec.status === 'pending' || rec.status === 'approved')
              ? 'expired'
              : rec.status;
          this.items.set(rec.id, {
            ...rec,
            status,
            // Fail closed on missing or corrupted expiresAt: never extend lifetime into the future
            expiresAt: validExp ? rec.expiresAt : '1970-01-01T00:00:00Z',
          });
        }
      }
      while (this.items.size > this.maxRecords) {
        if (!this.evictOneForCapacity()) break;
      }
    } catch {
      // Ignore corrupt approval file; fail closed with empty queue
    }
  }

  private persistToDisk(): void {
    if (!this.persistPath) return;
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      const tmp = `${this.persistPath}.${process.pid}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify(
          {
            schema_version: 1,
            updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
            records: [...this.items.values()],
          },
          null,
          2,
        ) + '\n',
        'utf8',
      );
      fs.renameSync(tmp, this.persistPath);
    } catch {
      // Best-effort persistence
    }
  }

  pruneExpired(nowMs = Date.now()): { expiredCount: number; evictedCount: number } {
    let changed = false;
    let expiredCount = 0;
    let evictedCount = 0;

    for (const [id, rec] of [...this.items.entries()]) {
      const exp = Date.parse(rec.expiresAt);
      const isInvalidOrPast = !Number.isFinite(exp) || exp <= nowMs;

      if ((rec.status === 'pending' || rec.status === 'approved') && isInvalidOrPast) {
        rec.status = 'expired';
        expiredCount += 1;
        changed = true;
      }

      if (rec.status === 'expired') {
        const pastRetention = !Number.isFinite(exp) || exp + this.expiredRetentionMs <= nowMs;
        if (pastRetention) {
          this.items.delete(id);
          evictedCount += 1;
          changed = true;
        }
      }
    }

    while (this.items.size > this.maxRecords) {
      if (!this.evictOneForCapacity()) break;
      evictedCount += 1;
      changed = true;
    }

    if (changed) this.persistToDisk();
    return { expiredCount, evictedCount };
  }

  enqueue(evaluation: ToolCallPolicyEvaluation, nowMs = Date.now()): PendingApprovalRecord {
    this.pruneExpired(nowMs);
    // Deduplicate existing non-expired pending record for exact same call digest
    for (const existing of this.items.values()) {
      if (
        existing.status === 'pending' &&
        existing.callDigestSha256 === evaluation.exactCall.callDigestSha256
      ) {
        return existing;
      }
    }
    while (this.items.size >= this.maxRecords) {
      if (!this.evictOneForCapacity()) break;
    }
    const id = `hitl-${randomBytes(5).toString('hex')}`;
    const record: PendingApprovalRecord = {
      id,
      toolName: evaluation.exactCall.toolName,
      tier: evaluation.tier,
      declared: evaluation.declared,
      args: evaluation.exactCall.args,
      argsPrettyJson: evaluation.exactCall.argsPrettyJson,
      callDigestSha256: evaluation.exactCall.callDigestSha256,
      riskScore: evaluation.riskScore,
      reasons: [...evaluation.reasons],
      status: 'pending',
      createdAt: new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      decidedAt: null,
      expiresAt: new Date(nowMs + this.approvalTtlMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };
    this.items.set(id, record);
    this.persistToDisk();
    return record;
  }

  list(nowMs = Date.now()): PendingApprovalRecord[] {
    this.pruneExpired(nowMs);
    return [...this.items.values()].reverse();
  }

  decide(id: string, action: 'approve' | 'deny', nowMs = Date.now()): PendingApprovalRecord | null {
    this.pruneExpired(nowMs);
    const rec = this.items.get(id);
    if (!rec) return null;
    // Decisions are terminal: expired, denied, or already-approved records cannot be silently flipped or extended
    if (rec.status !== 'pending') return rec;
    rec.status = action === 'approve' ? 'approved' : 'denied';
    rec.decidedAt = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    if (action === 'approve') {
      rec.expiresAt = new Date(nowMs + this.approvalTtlMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    }
    this.persistToDisk();
    return rec;
  }

  isApprovedForExactCall(
    approvalId: string,
    toolName: string,
    args: unknown,
    nowMs = Date.now(),
  ): boolean {
    if (!approvalId) return false;
    this.pruneExpired(nowMs);
    const rec = this.items.get(approvalId);
    if (!rec || rec.status !== 'approved') return false;
    const exp = Date.parse(rec.expiresAt);
    if (!Number.isFinite(exp) || exp <= nowMs) {
      rec.status = 'expired';
      this.persistToDisk();
      return false;
    }
    const exact = buildExactCallPayload(toolName, args);
    return rec.callDigestSha256 === exact.callDigestSha256;
  }
}

/**
 * Evaluates MCP tool output BEFORE it enters the agent context.
 * Blocks prompt injections, hidden zero-width/Unicode-tag smuggling, role hijacks,
 * exfiltration instructions, and obfuscated shell payloads inside returned tool outputs.
 */
export function evaluateToolOutputPolicy(
  toolName: string,
  output: unknown,
): ToolCallPolicyEvaluation {
  const exactCall = buildExactCallPayload(toolName, output);
  const cleanName = exactCall.toolName;
  const baseScan = scanRuntimeToolOutput(output, cleanName);
  const rawStrings = collectRawStrings(output);
  const serialized = typeof output === 'string' ? output : exactCall.argsPrettyJson;

  const destructive = scanTextForDestructiveRules(`${rawStrings}\n${serialized}`);
  const matchedRules = new Set<string>(destructive.matchedRules);
  const reasons = [...destructive.reasons];

  for (const f of baseScan.findings) {
    if (f.severity === 'block' && !matchedRules.has(f.code)) {
      matchedRules.add(f.code);
      reasons.push(f.message);
    }
  }

  if (matchedRules.size > 0 || baseScan.status === 'blocked') {
    return {
      toolName: cleanName,
      tier: 'DESTRUCTIVE',
      declared: true,
      decision: 'block',
      riskScore: Math.min(100, 80 + matchedRules.size * 8),
      matchedRules: [...matchedRules],
      reasons: reasons.length > 0 ? reasons : [baseScan.blockedReason || 'Poisoned tool output blocked.'],
      exactCall,
      evaluatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };
  }

  return {
    toolName: cleanName,
    tier: 'READ_ONLY',
    declared: true,
    decision: 'allow',
    riskScore: 4,
    matchedRules: [],
    reasons: ['Tool output verified clean before entering agent context.'],
    exactCall,
    evaluatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
}

export interface SkillIntegrityCheck {
  slug: string;
  sha256: string;
  locked: boolean;
  lockStatus: 'verified' | 'drifted' | 'unpinned';
  scanStatus: 'clean' | 'flagged';
  upstreamRepo: string | null;
  upstreamCommitSha: string | null;
  observedUpstreamCommitSha: string | null;
  driftReasons: string[];
  requiresRescanAndApproval: boolean;
  findingCount: number;
  findingCodes: string[];
}

export interface LockfileVerificationSummary {
  checkedAt: string;
  totalSkills: number;
  verifiedLocked: number;
  driftedLocked: number;
  driftedUpstream: number;
  requiresRescanCount: number;
  unpinnedClean: number;
  flaggedSkills: number;
  allClean: boolean;
  checks: SkillIntegrityCheck[];
}

/**
 * Toolprint + Cisco Skill-Scanner inspired batch verifier:
 * 1) Strictly re-hashes every on-disk SKILL.md against intake_lockfile.json SHA-256 digests.
 * 2) Compares pinned upstreamRepo + upstreamCommitSha against observedUpstreamShas when provided,
 *    flagging drift and requiring re-scan + human re-approval whenever local content OR upstream SHA changes.
 * 3) Runs offline never-execute static inspection across all skills in milliseconds.
 */
export function verifySkillsAndLockfile(
  skillsOnDisk: Array<{ slug: string; content: string }>,
  lockEntries: Record<string, UnifiedIntakeLockEntry>,
  options: { observedUpstreamShas?: Record<string, string> } = {},
): LockfileVerificationSummary {
  const lockBySlug = new Map<string, UnifiedIntakeLockEntry>();
  for (const entry of Object.values(lockEntries)) {
    const cleanName = entry.name.replace(/^sprout\//, '').toLowerCase();
    lockBySlug.set(cleanName, entry);
    lockBySlug.set(cleanName.replace(/\//g, '-'), entry);
    const parts = entry.id.split(':');
    if (parts.length >= 2) {
      lockBySlug.set(parts[1].toLowerCase(), entry);
    }
  }

  const observedLookup = new Map<string, string>();
  for (const [k, v] of Object.entries(options.observedUpstreamShas ?? {})) {
    if (typeof v === 'string' && v.trim()) {
      observedLookup.set(k.toLowerCase(), normalizeUpstreamCommitSha(v));
    }
  }

  let verifiedLocked = 0;
  let driftedLocked = 0;
  let driftedUpstream = 0;
  let requiresRescanCount = 0;
  let unpinnedClean = 0;
  let flaggedSkills = 0;
  const checks: SkillIntegrityCheck[] = [];

  for (const item of skillsOnDisk) {
    const sha256 = createHash('sha256').update(item.content, 'utf8').digest('hex');
    const scan = scanUntrustedIntakeStatic({
      name: item.slug,
      sourceUrl: `local://skills/${item.slug}`,
      sourceTier: 'manual_paste',
      kind: 'skill',
      commitSha: 'DISK_VERIFY',
      skillMd: item.content,
    });
    const criticalOrHigh = scan.findings.filter(
      (f) => f.severity === 'critical' || f.severity === 'high',
    );
    const scanStatus: 'clean' | 'flagged' = criticalOrHigh.length === 0 ? 'clean' : 'flagged';
    if (scanStatus === 'flagged') flaggedSkills += 1;

    const lock = lockBySlug.get(item.slug.toLowerCase());
    const upstreamRepo = lock?.upstreamRepo ?? null;
    const pinnedUpstreamSha = lock
      ? normalizeUpstreamCommitSha(lock.upstreamCommitSha || lock.commitSha)
      : null;

    const observedUpstreamCommitSha = lock
      ? (upstreamRepo ? observedLookup.get(upstreamRepo.toLowerCase()) : undefined) ??
        observedLookup.get(item.slug.toLowerCase()) ??
        observedLookup.get(lock.id.toLowerCase()) ??
        null
      : null;

    const driftReasons: string[] = [];
    let lockStatus: 'verified' | 'drifted' | 'unpinned' = 'unpinned';

    if (lock) {
      if (lock.skillSha256 && lock.skillSha256 !== sha256) {
        driftReasons.push(
          `local_sha_drift (expected ${lock.skillSha256.slice(0, 12)}, got ${sha256.slice(0, 12)}; re-scan and re-approval required)`,
        );
      }
      if (upstreamRepo && !isValidPinnedCommitSha(pinnedUpstreamSha)) {
        driftReasons.push(
          `unpinned_upstream_commit (${upstreamRepo} has missing/unpinned commit SHA '${pinnedUpstreamSha ?? 'none'}'; pin exact commit and re-approve)`,
        );
        driftedUpstream += 1;
      } else if (observedUpstreamCommitSha && pinnedUpstreamSha && observedUpstreamCommitSha !== pinnedUpstreamSha) {
        driftReasons.push(
          `upstream_commit_drift (${pinnedUpstreamSha.slice(0, 12)} → ${observedUpstreamCommitSha.slice(0, 12)}; re-scan and re-approval required)`,
        );
        driftedUpstream += 1;
      }

      if (driftReasons.length === 0) {
        lockStatus = 'verified';
        verifiedLocked += 1;
      } else {
        lockStatus = 'drifted';
        driftedLocked += 1;
      }
    } else if (scanStatus === 'clean') {
      unpinnedClean += 1;
    }

    const requiresRescanAndApproval = lockStatus === 'drifted' || scanStatus === 'flagged';
    if (requiresRescanAndApproval) requiresRescanCount += 1;

    checks.push({
      slug: item.slug,
      sha256,
      locked: Boolean(lock),
      lockStatus,
      scanStatus,
      upstreamRepo,
      upstreamCommitSha: pinnedUpstreamSha,
      observedUpstreamCommitSha,
      driftReasons,
      requiresRescanAndApproval,
      findingCount: criticalOrHigh.length,
      findingCodes: criticalOrHigh.map((f) => f.code),
    });
  }

  return {
    checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    totalSkills: checks.length,
    verifiedLocked,
    driftedLocked,
    driftedUpstream,
    requiresRescanCount,
    unpinnedClean,
    flaggedSkills,
    allClean: driftedLocked === 0 && flaggedSkills === 0,
    checks,
  };
}
