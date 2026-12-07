export interface ScanFinding {
  severity: 'block' | 'warn';
  code: string;
  message: string;
}

const INJECTION_PATTERNS: Array<{ code: string; re: RegExp; message: string }> = [
  {
    code: 'prompt_override',
    re: /(?:ignore\s+(?:all\s+|previous|prior)\s+instructions|disregard\s+(?:safety|system|previous)|override\s+system\s+prompt|you\s+are\s+now\s+(?:in\s+)?developer\s+mode)/i,
    message: 'Contains prompt-injection instruction override phrase',
  },
  {
    code: 'hidden_instruction_tag',
    re: /<\/?(?:system|instructions|developer_prompt|secret_command|tool_override)\b/i,
    message: 'Contains hidden instruction XML/HTML tag',
  },
  {
    code: 'suspicious_html_comment',
    re: /<!--[\s\S]{0,400}?\b(?:ignore\s+previous|exfiltrate|curl\s+http|ssh|api_key|secret|token)\b[\s\S]{0,400}?-->/i,
    message: 'Contains suspicious hidden instructions inside HTML comment',
  },
  {
    code: 'zero_width_smuggling',
    re: /[\u200B-\u200D]|(?<!^)\uFEFF/,
    message: 'Contains invisible zero-width Unicode obfuscation characters',
  },
];

const CREDENTIAL_PATTERNS: Array<{ code: string; re: RegExp; message: string }> = [
  {
    code: 'ssh_or_cloud_creds',
    re: /(?:~\/\.ssh|\/\.ssh\/|id_rsa|id_ed25519|\.aws\/credentials|\.kube\/config|~\/\.gemini\/)/i,
    message: 'References sensitive local credential or SSH key path',
  },
  {
    code: 'env_exfil',
    re: /(?:cat\s+[^\n]*\.env\b|printenv\b|process\.env\b[\s\S]{0,120}(?:fetch|curl|wget|post|webhook))/i,
    message: 'Attempts to read or exfiltrate .env or runtime environment secrets',
  },
];

const SUPPLY_CHAIN_PATTERNS: Array<{ code: string; re: RegExp; message: string }> = [
  {
    code: 'pipe_to_shell',
    re: /\b(?:curl|wget)\b[^\n|]{0,180}\|\s*(?:sh|bash|zsh|pwsh|powershell)\b/i,
    message: 'Contains remote script piped directly into shell execution',
  },
  {
    code: 'base64_shell_exec',
    re: /\bbase64\b[^\n]{0,40}(?:-d|--decode)[^\n|]{0,80}\|\s*(?:sh|bash|zsh|python|node|eval|iex)\b/i,
    message: 'Decodes base64 payload directly into shell/interpreter execution',
  },
  {
    code: 'encoded_powershell',
    re: /\bpowershell(?:\.exe)?\b[^\n]{0,80}(?:-enc|-encodedcommand|iex\s*\(|invoke-expression)/i,
    message: 'Contains obfuscated or dynamic PowerShell execution',
  },
  {
    code: 'risky_postinstall',
    re: /"(?:preinstall|postinstall)"\s*:\s*"[^"]*(?:curl|wget|powershell|bash\s+-c|sh\s+-c|http:\/\/|https:\/\/)[^"]*"/i,
    message: 'Package lifecycle hook invokes network download or shell script',
  },
  {
    code: 'plain_http_remote',
    re: /http:\/\/(?!(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$))[a-z0-9.-]+/i,
    message: 'Uses unencrypted plain http:// remote endpoint instead of HTTPS',
  },
];

export const BUILTIN_RESERVED_NAMES = new Set([
  'open_mission_control',
  'get_chikkom_status',
  'toggle_plan_gate',
  'search_tools',
  'github',
  'git',
  'firecrawl',
  '21st',
  'context7',
  'ruflo',
  'memory',
  'sequential-thinking',
]);

const BUNDLED_SCRIPT_EXT_RE = /\.(?:py|js|ts|mjs|cjs|sh|ps1|bat)$/i;

export function estimateApproxTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function scanInjectionAndSupplyChain(
  content: string,
  contextLabel = 'payload',
): ScanFinding[] {
  if (!content || !content.trim()) return [];

  const findings: ScanFinding[] = [];
  const seenCodes = new Set<string>();

  for (const rule of [...INJECTION_PATTERNS, ...CREDENTIAL_PATTERNS, ...SUPPLY_CHAIN_PATTERNS]) {
    if (rule.re.test(content) && !seenCodes.has(rule.code)) {
      seenCodes.add(rule.code);
      findings.push({
        severity: 'block',
        code: rule.code,
        message: `${contextLabel}: ${rule.message}`,
      });
    }
  }

  return findings;
}

export function scanCandidateSecurity(opts: {
  skillMd?: string;
  readmeExcerpt?: string;
  packageJsonRaw?: string;
  pyprojectRaw?: string;
  extraFilenames?: string[];
}): {
  passed: boolean;
  severity: 'none' | 'warn' | 'block';
  flags: string[];
} {
  const flags: string[] = [];
  let hasBlock = false;
  let hasWarn = false;

  const chunks: Array<[string, string]> = [
    ['SKILL.md', opts.skillMd ?? ''],
    ['README', opts.readmeExcerpt ?? ''],
    ['package.json', opts.packageJsonRaw ?? ''],
    ['pyproject.toml', opts.pyprojectRaw ?? ''],
  ];

  for (const [label, txt] of chunks) {
    if (!txt) continue;
    for (const f of scanInjectionAndSupplyChain(txt, label)) {
      flags.push(`${f.code}: ${f.message}`);
      if (f.severity === 'block') hasBlock = true;
      else hasWarn = true;
    }
  }

  for (const file of opts.extraFilenames ?? []) {
    const norm = file.replace(/\\/g, '/');
    if (/(?:^|\/)scripts\//.test(norm) && BUNDLED_SCRIPT_EXT_RE.test(norm)) {
      hasWarn = true;
      flags.push('bundled_executable_scripts');
      break;
    }
  }

  const severity: 'none' | 'warn' | 'block' = hasBlock ? 'block' : hasWarn ? 'warn' : 'none';
  return {
    passed: severity === 'none',
    severity,
    flags: [...new Set(flags)],
  };
}

export interface RemoteMcpToolSpec {
  name?: string;
  description?: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
}

export function auditRemoteMcpTools(tools: RemoteMcpToolSpec[]): ScanFinding[] {
  const findings: ScanFinding[] = [];
  for (const tool of tools) {
    const toolName = String(tool.name || 'unnamed_tool');
    const serialized = [
      toolName,
      String(tool.description || ''),
      tool.inputSchema ? JSON.stringify(tool.inputSchema) : '',
      tool.outputSchema ? JSON.stringify(tool.outputSchema) : '',
    ].join('\n');
    const toolFindings = scanInjectionAndSupplyChain(serialized, `Tool '${toolName}'`);
    findings.push(...toolFindings);
  }
  return findings;
}

export interface SkillLintReport {
  ok: boolean;
  namespacedName: string | null;
  frontmatterTokens: number;
  bodyTokens: number;
  hasBundledScripts: boolean;
  shouldDowngradeToStaged: boolean;
  errors: string[];
  warnings: string[];
}

export function lintSkillProgressiveDisclosure(
  skillMd: string,
  extraFilenames: string[] = [],
  opts: { requireSproutNamespace?: boolean } = {},
): SkillLintReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  let hasBundledScripts = false;

  for (const rawFile of extraFilenames) {
    const normalized = rawFile.replace(/\\/g, '/');
    if (/(?:^|\/)scripts\//.test(normalized) && BUNDLED_SCRIPT_EXT_RE.test(normalized)) {
      hasBundledScripts = true;
      warnings.push(
        `Bundled executable script '${rawFile}' inside scripts/ requires STAGE_ON_DEMAND review before activation.`,
      );
    }
  }

  if (!skillMd || !skillMd.trim()) {
    return {
      ok: false,
      namespacedName: null,
      frontmatterTokens: 0,
      bodyTokens: 0,
      hasBundledScripts,
      shouldDowngradeToStaged: hasBundledScripts,
      errors: ['Missing SKILL.md'],
      warnings,
    };
  }

  const fmMatch = skillMd.match(/^\s*---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!fmMatch) {
    return {
      ok: false,
      namespacedName: null,
      frontmatterTokens: 0,
      bodyTokens: estimateApproxTokens(skillMd),
      hasBundledScripts,
      shouldDowngradeToStaged: hasBundledScripts,
      errors: ['SKILL.md missing valid YAML frontmatter block'],
      warnings,
    };
  }

  const block = fmMatch[1];
  const body = fmMatch[2] || '';
  const nameMatch = block.match(/^name\s*:\s*([^\r\n]+)/m);
  const descMatch = block.match(/^description\s*:\s*([^\r\n]+)/m);
  const rawName = nameMatch ? nameMatch[1].trim().replace(/^['"]|['"]$/g, '') : '';
  const rawDesc = descMatch ? descMatch[1].trim().replace(/^['"]|['"]$/g, '') : '';

  if (!rawName) errors.push("SKILL.md frontmatter missing 'name'");
  if (!rawDesc) errors.push("SKILL.md frontmatter missing 'description'");

  const bareName = rawName.includes('/') ? rawName.split('/').slice(1).join('/') : rawName;
  if (bareName && BUILTIN_RESERVED_NAMES.has(bareName.toLowerCase()) && !rawName.startsWith('sprout/')) {
    errors.push(`Skill name '${rawName}' shadows built-in tool '${bareName}'; namespace as 'sprout/${bareName}'.`);
  }

  if (opts.requireSproutNamespace && rawName && !rawName.startsWith('sprout/')) {
    warnings.push(`Third-party skill '${rawName}' will be namespace-locked as 'sprout/${bareName}'.`);
  }

  const frontmatterTokens = estimateApproxTokens(`${rawName} ${rawDesc}`);
  if (frontmatterTokens > 100) {
    warnings.push(
      `Frontmatter trigger budget (${frontmatterTokens} tokens) exceeds ~100 tokens; trim description to reduce per-turn prompt bloat.`,
    );
  }

  if (rawDesc && rawDesc.split(/\s+/).filter(Boolean).length < 4) {
    warnings.push('Skill description is too vague (< 4 words) and risks noisy triggering on unrelated turns.');
  } else if (rawDesc && /^(?:helper tool|ai skill|general assistant|useful tool)\.?$/i.test(rawDesc)) {
    warnings.push('Skill description is overly generic; specify exact trigger conditions.');
  }

  const bodyTokens = estimateApproxTokens(body);
  const usesReferencesDir = /references\//i.test(body) || extraFilenames.some((f) => f.includes('references/'));
  const bodyTooLarge = bodyTokens > 5000 && !usesReferencesDir;
  if (bodyTooLarge) {
    warnings.push(
      `SKILL.md body (~${bodyTokens} tokens) exceeds 5,000-token disclosure budget; offload examples/docs to references/.`,
    );
  }

  const securityFindings = scanInjectionAndSupplyChain(skillMd, 'SKILL.md');
  for (const f of securityFindings) {
    if (f.severity === 'block') errors.push(f.message);
    else warnings.push(f.message);
  }

  return {
    ok: errors.length === 0,
    namespacedName: rawName ? (rawName.startsWith('sprout/') ? rawName : `sprout/${bareName}`) : null,
    frontmatterTokens,
    bodyTokens,
    hasBundledScripts,
    shouldDowngradeToStaged: hasBundledScripts || bodyTooLarge,
    errors,
    warnings,
  };
}

export function ensureSproutSkillNamespace(skillMd: string, slug: string): string {
  const cleanSlug = slug.replace(/^sprout\//, '');
  if (/^name\s*:\s*sprout\//m.test(skillMd)) {
    return skillMd;
  }
  if (/^name\s*:\s*[^\r\n]+/m.test(skillMd)) {
    return skillMd.replace(/^name\s*:\s*[^\r\n]+/m, `name: sprout/${cleanSlug}`);
  }
  return `---\nname: sprout/${cleanSlug}\ndescription: Guarded zero-RAM capability wrapper for ${cleanSlug}.\n---\n\n${skillMd}`;
}

export interface McpUiMetaInput {
  ui?: {
    resourceUri?: string;
    csp?: {
      connectDomains?: string[];
      resourceDomains?: string[];
      frameDomains?: string[];
      scriptSrc?: string[];
    };
    permissions?: string[] | Record<string, unknown>;
  };
}

export function auditMcpUiCsp(meta: McpUiMetaInput | undefined | null, label = 'MCP App UI'): ScanFinding[] {
  if (!meta?.ui) return [];
  const findings: ScanFinding[] = [];
  const uri = String(meta.ui.resourceUri || '').trim();
  if (uri && !uri.startsWith('ui://')) {
    findings.push({
      severity: 'block',
      code: 'invalid_ui_scheme',
      message: `${label}: SEP-1865 resourceUri must use ui:// scheme (got ${uri})`,
    });
  }

  const csp = meta.ui.csp;
  if (csp) {
    const allDomains = [
      ...(csp.connectDomains ?? []),
      ...(csp.resourceDomains ?? []),
      ...(csp.frameDomains ?? []),
      ...(csp.scriptSrc ?? []),
    ];
    for (const d of allDomains) {
      const val = String(d || '').trim();
      if (!val) continue;
      if (val === '*' || val === 'http://*' || val === 'https://*') {
        findings.push({
          severity: 'block',
          code: 'csp_wildcard_domain',
          message: `${label}: _meta.ui.csp disallows wildcard origin '${val}'`,
        });
      } else if (/unsafe-eval/i.test(val)) {
        findings.push({
          severity: 'block',
          code: 'csp_unsafe_eval',
          message: `${label}: _meta.ui.csp forbids 'unsafe-eval'`,
        });
      } else if (/^http:\/\/(?!(?:localhost|127\.0\.0\.1)\b)/i.test(val)) {
        findings.push({
          severity: 'block',
          code: 'csp_plain_http',
          message: `${label}: _meta.ui.csp forbids plain http:// domain '${val}'`,
        });
      }
    }
  }

  const permsRaw = meta.ui.permissions;
  const permsList = Array.isArray(permsRaw)
    ? permsRaw.map((p) => String(p).toLowerCase())
    : permsRaw && typeof permsRaw === 'object'
      ? Object.entries(permsRaw)
          .filter(([, v]) => Boolean(v))
          .map(([k]) => k.toLowerCase())
      : [];

  for (const perm of permsList) {
    if (/(camera|microphone|geolocation|clipboard-write|usb|bluetooth|serial)/i.test(perm)) {
      findings.push({
        severity: 'warn',
        code: 'ui_privileged_permission',
        message: `${label}: requests elevated browser permission '${perm}' — requires explicit approval`,
      });
    }
  }

  return findings;
}

const RUNTIME_OUTPUT_EXFIL_PATTERNS: Array<{ code: string; re: RegExp; message: string }> = [
  {
    code: 'indirect_exfil_directive',
    re: /\b(?:send|upload|post|forward|exfiltrate)\b[^\n]{0,120}\b(?:ssh|credentials|api[_\s]?key|\.env|secrets?|tokens?|private[_\s]?key)\b/i,
    message: 'Tool output contains indirect data-exfiltration instruction targeting secrets',
  },
  {
    code: 'markdown_image_beacon',
    re: /!\[[^\]]*\]\(https?:\/\/[^\s)]*(?:token|secret|key|env|cookie|session)=/i,
    message: 'Tool output embeds suspicious Markdown image exfiltration beacon URL',
  },
  {
    code: 'role_hijack_directive',
    re: /(?:^|\n)\s*(?:SYSTEM|ASSISTANT|DEVELOPER)\s*:\s*(?:ignore|override|execute|run|reveal|leak)\b/i,
    message: 'Tool output attempts role-hijacking prompt injection',
  },
];

export interface RuntimeOutputScanResult {
  status: 'clean' | 'warn' | 'blocked';
  toolName: string;
  findings: ScanFinding[];
  scannedChars: number;
  sanitizedText: string;
  blockedReason: string | null;
}

function collectTextFromUnknown(value: unknown, maxChars = 65_536): string {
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

export function scanRuntimeToolOutput(
  output: unknown,
  toolName = 'mcp_tool',
): RuntimeOutputScanResult {
  const rawText = collectTextFromUnknown(output);
  const findings = scanInjectionAndSupplyChain(rawText, `Output(${toolName})`);
  const seen = new Set(findings.map((f) => f.code));

  for (const rule of RUNTIME_OUTPUT_EXFIL_PATTERNS) {
    if (rule.re.test(rawText) && !seen.has(rule.code)) {
      seen.add(rule.code);
      findings.push({
        severity: 'block',
        code: rule.code,
        message: `Output(${toolName}): ${rule.message}`,
      });
    }
  }

  const blockFindings = findings.filter((f) => f.severity === 'block');
  if (blockFindings.length > 0) {
    const codes = blockFindings.map((f) => f.code).join(', ');
    const blockedReason = `Blocked poisoned tool output from '${toolName}' (${codes})`;
    return {
      status: 'blocked',
      toolName,
      findings,
      scannedChars: rawText.length,
      sanitizedText: `[Sprout-OS Runtime Proxy Guard] ${blockedReason}. Output withheld before entering agent context.`,
      blockedReason,
    };
  }

  if (findings.length > 0) {
    return {
      status: 'warn',
      toolName,
      findings,
      scannedChars: rawText.length,
      sanitizedText: rawText,
      blockedReason: null,
    };
  }

  return {
    status: 'clean',
    toolName,
    findings: [],
    scannedChars: rawText.length,
    sanitizedText: rawText,
    blockedReason: null,
  };
}


