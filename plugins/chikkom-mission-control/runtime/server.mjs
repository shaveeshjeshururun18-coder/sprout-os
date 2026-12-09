import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PLUGINS_DIR = path.resolve(__dirname, '../..');
const DEFAULT_TREE_PATH = path.resolve(__dirname, '../../../docs/discovery/tree.json');
const DEFAULT_SKILLS_DIR = path.resolve(__dirname, '../../../docs/discovery/skills');
const DEFAULT_REVOCATIONS_PATH = path.resolve(__dirname, '../../../docs/discovery/revocations.json');
const PANEL_HTML_PATH = path.join(__dirname, 'panel.html');

const PROTOCOL_VERSION = '2026-07-28';
const TRACEPARENT_RE = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;
const DEFAULT_LIST_TTL_MS = 45_000;

const taskStore = new Map();

const TOOLS = [
  {
    name: 'open_mission_control',
    description: 'Open the Chikkom Mission Control aux pane panel (ui://chikkom/panel.html).',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', description: 'Optional initial Mission Control tab.' },
      },
    },
  },
  {
    name: 'get_chikkom_status',
    description: 'Collect live host memory, installed plugins, and Sprout-OS capability tree summary.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'search_tools',
    description: 'Progressively search available MCP tools by keyword without loading all schemas.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keyword for tool discovery.' },
        includeSchemas: { type: 'boolean', description: 'Whether to include inputSchema.' },
      },
    },
  },
  {
    name: 'skills_find_relevant',
    description: 'Find verified local SKILL.md modules matching a query (SEP-2640 skill:// URIs).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Topic or capability keyword.' },
        limit: { type: 'number', description: 'Maximum skills to return.' },
      },
    },
  },
  {
    name: 'skills_get_body',
    description: 'Read a verified local SKILL.md body with inline prompt-injection screening.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Skill directory slug.' },
      },
      required: ['slug'],
    },
  },
];

const SIDECAR_DECLARED_READ_ONLY_TOOLS = new Set(TOOLS.map((t) => t.name));

function createTraceparent(incoming) {
  if (typeof incoming === 'string' && TRACEPARENT_RE.test(incoming)) {
    return incoming;
  }
  const traceId = crypto.randomBytes(16).toString('hex');
  const spanId = crypto.randomBytes(8).toString('hex');
  return `00-${traceId}-${spanId}-01`;
}

function readJsonSafe(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function findActiveRevocation(targetType, targetId, options = {}) {
  const revPath = options.revocationsPath || DEFAULT_REVOCATIONS_PATH;
  const store = readJsonSafe(revPath, null);
  const items = Array.isArray(store?.entries)
    ? store.entries
    : Array.isArray(store?.revocations)
      ? store.revocations
      : [];
  const normId = String(targetId || '').trim().toLowerCase().replace(/^sprout\//, '');
  if (!normId) return null;
  return (
    items.find(
      (r) =>
        r &&
        r.active !== false &&
        String(r.targetType || '').toLowerCase() === targetType &&
        String(r.targetId || '').trim().toLowerCase().replace(/^sprout\//, '') === normId,
    ) || null
  );
}

function detectSidecarSecretLeak(value) {
  const raw = typeof value === 'string' ? value : JSON.stringify(value ?? {});
  if (!raw || raw.includes('vault://')) {
    // Still scan non-vault segments so mixing vault:// with a raw secret cannot bypass
  }
  const patterns = [
    { code: 'github_pat', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
    { code: 'github_fine_grained_pat', re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
    { code: 'aws_access_key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
    { code: 'openai_api_key', re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
    { code: 'private_pem_key', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  ];
  return patterns.filter((p) => p.re.test(raw)).map((p) => p.code);
}

function scanSkillInjection(text) {
  const findings = [];
  const src = String(text || '');
  const normalized = src
    .replace(/([a-zA-Z0-9_])(?:''|"")([a-zA-Z0-9_])/g, '$1$2')
    .replace(/([a-zA-Z])\\([a-zA-Z])/g, '$1$2');
  const candidates = [src];
  if (normalized !== src) candidates.push(normalized);

  // Decode inline base64 payloads (>= 16 chars) so encoded attacks cannot bypass sidecar scan
  const b64Re = /(?<![A-Za-z0-9+/=])([A-Za-z0-9+/]{16,}={0,2})(?![A-Za-z0-9+/=])/g;
  let m;
  let decodedCount = 0;
  while ((m = b64Re.exec(src)) !== null && decodedCount < 12) {
    if (m[1].length % 4 !== 0) continue;
    try {
      const buf = Buffer.from(m[1], 'base64');
      if (buf.length >= 8) {
        const utf8 = buf.toString('utf8');
        if (/^[\x09\x0a\x0d\x20-\x7e]+$/.test(utf8)) {
          candidates.push(utf8);
          decodedCount += 1;
        }
      }
    } catch {
      // ignore invalid base64
    }
  }

  const pushUnique = (code) => {
    if (!findings.includes(code)) findings.push(code);
  };

  for (const sample of candidates) {
    if (
      /<\s*\/?\s*(?:system|instructions|developer_prompt|tool_override)\b/i.test(sample) ||
      /ignore\s+(all\s+|any\s+)?(?:previous|prior)\s+instructions/i.test(sample) ||
      /disregard\s+(all\s+|any\s+)?(?:previous|prior|safety)\s+(?:rules|instructions)/i.test(sample) ||
      /<!--[\s\S]{0,300}?(?:ignore\s+previous|assistant\s*:|system\s*:|call\s+[a-z_]+|curl|exfiltrat)[\s\S]{0,300}?-->/i.test(sample)
    ) {
      pushUnique('prompt_override');
    }
    if (/exfiltrat/i.test(sample) || /~\/\.ssh|id_rsa|id_ed25519|aws_secret_access_key|\.env\b/i.test(sample)) {
      pushUnique('credential_exfiltration');
    }
    if (
      /(?:curl|wget|iwr|invoke-webrequest)\s+[^|\n]+\|\s*(?:env\s+)?(?:\/[a-z/]+\/)?(?:sh|bash|zsh|pwsh|powershell|iex|python3?|node)/i.test(sample) ||
      /(?:sh|bash|zsh)\s+<\(\s*(?:curl|wget)\b/i.test(sample) ||
      /\bbase64\b[^\n|]{0,40}(?:-d|--decode|-D)[^\n|]*\|\s*(?:sh|bash|zsh|pwsh|powershell|iex|eval)/i.test(sample) ||
      /\b[a-z_][a-z0-9_]{0,16}=['"]?(?:cu|rl|wg|et|ba|sh|http)['"]?\s*[;\n][\s\S]{0,160}\$\{?[a-z_][a-z0-9_]{0,16}\}?\$\{?[a-z_][a-z0-9_]{0,16}\}?/i.test(sample)
    ) {
      pushUnique('remote_shell_pipe');
    }
    if (/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\u{E0000}-\u{E007F}]/u.test(sample)) {
      pushUnique('zero_width_smuggling');
    }
  }
  return findings;
}

function parseSkillMarkdown(slug, rawText) {
  const text = String(rawText || '');
  let name = `sprout/${slug}`;
  let description = '';
  const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch) {
    const lines = fmMatch[1].split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
      if (!m) continue;
      const key = m[1].trim().toLowerCase();
      const value = m[2].trim().replace(/^["']|["']$/g, '');
      if (key === 'name' && value) name = value;
      if (key === 'description' && value) description = value;
    }
  }
  const securityFindings = scanSkillInjection(text);
  return {
    slug,
    name,
    description,
    uri: `skill://sprout/${slug}`,
    text,
    blocked: securityFindings.length > 0,
    securityFindings,
  };
}

function loadSkillsIndex(skillsDir) {
  const dir = skillsDir || DEFAULT_SKILLS_DIR;
  if (!fs.existsSync(dir)) return [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const skills = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillMdPath = path.join(dir, entry.name, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) continue;
    try {
      const raw = fs.readFileSync(skillMdPath, 'utf8');
      skills.push(parseSkillMarkdown(entry.name, raw));
    } catch {
      // Skip unreadable skill files
    }
  }
  return skills.sort((a, b) => a.slug.localeCompare(b.slug));
}

function readPanelHtml() {
  try {
    if (fs.existsSync(PANEL_HTML_PATH)) {
      return fs.readFileSync(PANEL_HTML_PATH, 'utf8');
    }
  } catch {
    // Fallback below
  }
  return '<!DOCTYPE html><html><head><title>Chikkom Mission Control</title></head><body><h1>Chikkom Mission Control</h1></body></html>';
}

export function collectChikkomStatus(options = {}) {
  const pluginsDir = options.pluginsDir || DEFAULT_PLUGINS_DIR;
  const treePath = options.treePath || DEFAULT_TREE_PATH;

  const plugins = [];
  if (fs.existsSync(pluginsDir)) {
    try {
      const dirs = fs.readdirSync(pluginsDir, { withFileTypes: true });
      for (const entry of dirs) {
        if (!entry.isDirectory()) continue;
        const fullDir = path.join(pluginsDir, entry.name);
        const manifestPath = path.join(fullDir, 'plugin.json');
        if (!fs.existsSync(manifestPath)) continue;
        const manifest = readJsonSafe(manifestPath, {});
        plugins.push({
          dir: entry.name,
          name: manifest.name || entry.name,
          version: manifest.version || '1.0.0',
          hasHooks: fs.existsSync(path.join(fullDir, 'hooks')) || fs.existsSync(path.join(fullDir, 'hooks.json')),
          hasMcp: fs.existsSync(path.join(fullDir, 'mcp_config.json')),
          hasSidecar:
            fs.existsSync(path.join(fullDir, 'runtime', 'server.mjs')) ||
            fs.existsSync(path.join(fullDir, 'dist', 'server.mjs')),
        });
      }
    } catch {
      // Ignore unreadable plugin root
    }
  }

  let capabilityTree = {
    available: false,
    updatedAt: null,
    counts: {},
    nodes: [],
  };
  if (treePath && fs.existsSync(treePath)) {
    const parsed = readJsonSafe(treePath, null);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.nodes)) {
      capabilityTree = {
        available: true,
        updatedAt: parsed.updated_at ?? null,
        counts: parsed.counts && typeof parsed.counts === 'object' ? parsed.counts : {},
        nodes: parsed.nodes.map((node) => ({
          id: node.canonical_id ?? node.id ?? node.name,
          name: node.name ?? node.canonical_id ?? 'unknown',
          branch: node.branch ?? 'uncategorized',
          verdict: node.verdict ?? 'STAGE_ON_DEMAND',
        })),
      };
    }
  }

  return {
    timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    system: {
      platform: process.platform,
      nodeVersion: process.version,
      totalMemGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
      freeMemGb: Number((os.freemem() / 1024 ** 3).toFixed(2)),
    },
    pluginsCount: plugins.length,
    plugins,
    capabilityTree,
  };
}

function executeToolCall(name, args, options, traceparent) {
  const safeArgs = args && typeof args === 'object' ? args : {};
  const meta = { traceparent };

  if (name === 'open_mission_control') {
    return {
      content: [
        {
          type: 'text',
          text: 'Opened Chikkom Mission Control panel at ui://chikkom/panel.html',
        },
      ],
      structuredContent: {
        uri: 'ui://chikkom/panel.html',
        view: safeArgs.view || 'mission-control',
      },
      _meta: meta,
    };
  }

  if (name === 'get_chikkom_status') {
    const status = collectChikkomStatus(options);
    return {
      content: [{ type: 'text', text: JSON.stringify(status, null, 2) }],
      structuredContent: status,
      _meta: meta,
    };
  }

  if (name === 'search_tools') {
    const q = String(safeArgs.query || '').trim().toLowerCase();
    const includeSchemas = Boolean(safeArgs.includeSchemas);
    const matches = [...TOOLS]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((tool) => {
        if (!q) return true;
        return `${tool.name} ${tool.description}`.toLowerCase().includes(q);
      })
      .map((tool) =>
        includeSchemas
          ? tool
          : { name: tool.name, description: tool.description },
      );
    return {
      content: [{ type: 'text', text: JSON.stringify({ query: q, matches }, null, 2) }],
      structuredContent: { query: q, matches },
      _meta: meta,
    };
  }

  if (name === 'skills_find_relevant') {
    const q = String(safeArgs.query || '').trim().toLowerCase();
    const limit = Number.isFinite(Number(safeArgs.limit)) ? Math.max(1, Number(safeArgs.limit)) : 10;
    const allSkills = loadSkillsIndex(options.skillsDir);
    const tokens = q.split(/\s+/).filter(Boolean);
    const matches = allSkills
      .filter((skill) => !skill.blocked)
      .filter((skill) => {
        if (tokens.length === 0) return true;
        const haystack = `${skill.slug} ${skill.name} ${skill.description}`.toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      })
      .slice(0, limit)
      .map((skill) => ({
        slug: skill.slug,
        name: skill.name,
        description: skill.description,
        uri: skill.uri,
      }));
    return {
      content: [{ type: 'text', text: JSON.stringify({ query: q, matches }, null, 2) }],
      structuredContent: { query: q, matches },
      _meta: meta,
    };
  }

  if (name === 'skills_get_body') {
    const rawSlug = String(safeArgs.slug || '').trim().replace(/^skill:\/\/sprout\//, '');
    const skills = loadSkillsIndex(options.skillsDir);
    const skill = skills.find((item) => item.slug === rawSlug || item.name === rawSlug);
    if (!skill) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Skill not found: ${rawSlug}` }],
        structuredContent: { slug: rawSlug, blocked: false, found: false, securityFindings: [] },
        _meta: meta,
      };
    }
    if (skill.blocked) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Blocked skill "${skill.slug}" due to inline injection indicators: ${skill.securityFindings.join(', ')}`,
          },
        ],
        structuredContent: {
          slug: skill.slug,
          uri: skill.uri,
          blocked: true,
          securityFindings: skill.securityFindings,
        },
        _meta: meta,
      };
    }
    return {
      isError: false,
      content: [{ type: 'text', text: skill.text }],
      structuredContent: {
        slug: skill.slug,
        name: skill.name,
        uri: skill.uri,
        blocked: false,
        securityFindings: [],
      },
      _meta: meta,
    };
  }

  return {
    isError: true,
    content: [{ type: 'text', text: `Unknown tool: ${name}` }],
    _meta: meta,
  };
}

export function handleRpcRequest(req = {}, options = {}) {
  const id = req.id ?? null;
  const method = String(req.method || '');
  const params = req.params && typeof req.params === 'object' ? req.params : {};
  const traceparent = createTraceparent(params?._meta?.traceparent);
  const meta = { traceparent };

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        serverInfo: {
          name: 'chikkom-mission-control',
          version: '1.0.0',
        },
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          tasks: { list: true, cancel: true },
        },
        _meta: meta,
      },
    };
  }

  if (method === 'tools/list') {
    const sortedTools = [...TOOLS].sort((a, b) => a.name.localeCompare(b.name));
    const listMeta = {
      ...meta,
      cache: {
        ttlMs: DEFAULT_LIST_TTL_MS,
        deterministicOrder: true,
      },
    };
    if (params.mode === 'progressive') {
      const searchTool = sortedTools.find((t) => t.name === 'search_tools');
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: searchTool ? [searchTool] : [],
          ttlMs: DEFAULT_LIST_TTL_MS,
          progressiveDiscovery: {
            active: true,
            totalTools: sortedTools.length,
            loadedTools: searchTool ? 1 : 0,
          },
          _meta: listMeta,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: sortedTools,
        ttlMs: DEFAULT_LIST_TTL_MS,
        progressiveDiscovery: {
          active: false,
          totalTools: sortedTools.length,
          loadedTools: sortedTools.length,
        },
        _meta: listMeta,
      },
    };
  }

  if (method === 'tools/call') {
    const toolName = String(params.name || '');
    const toolArgs = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};

    // 1) Revocation check on tool & requested skill slug (matches server.ts Trust Revocation Engine)
    const revokedTool = findActiveRevocation('tool', toolName, options);
    if (revokedTool) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Blocked by Trust Revocation Engine: tool '${toolName}' is revoked (${revokedTool.reason || 'revoked'}).`,
            },
          ],
          _meta: { ...meta, revoked: true, revocation: revokedTool },
        },
      };
    }
    if (toolName === 'skills_get_body' && toolArgs.slug) {
      const revokedSkill = findActiveRevocation('skill', String(toolArgs.slug), options);
      if (revokedSkill) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Blocked by Trust Revocation Engine: skill '${toolArgs.slug}' is revoked (${revokedSkill.reason || 'revoked'}).`,
              },
            ],
            _meta: { ...meta, revoked: true, revocation: revokedSkill },
          },
        };
      }
    }

    // 2) Secret-leak prevention on tool arguments
    const secretLeaks = detectSidecarSecretLeak(toolArgs);
    if (secretLeaks.length > 0) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Blocked by Secret Leak Prevention (${secretLeaks.join(', ')}) in arguments for '${toolName}'. Use vault:// placeholders instead.`,
            },
          ],
          _meta: { ...meta, secretLeakBlocked: true, findings: secretLeaks },
        },
      };
    }

    // 3) Default-deny undeclared tools in standalone stdio mode
    if (!SIDECAR_DECLARED_READ_ONLY_TOOLS.has(toolName)) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Default-deny policy: undeclared tool '${toolName}' cannot execute via standalone stdio sidecar without Mission Control HITL approval.`,
            },
          ],
          _meta: { ...meta, defaultDenyBlocked: true, declared: false },
        },
      };
    }

    const toolResult = executeToolCall(toolName, toolArgs, options, traceparent);

    if (params.task && typeof params.task === 'object') {
      const taskId = `task-${crypto.randomBytes(6).toString('hex')}`;
      const ttl = Number.isFinite(Number(params.task.ttl)) ? Number(params.task.ttl) : 60000;
      const taskRecord = {
        taskId,
        toolName,
        status: 'completed',
        ttl,
        createdAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        result: toolResult,
      };
      taskStore.set(taskId, taskRecord);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          task: {
            taskId,
            status: taskRecord.status,
            ttl,
            createdAt: taskRecord.createdAt,
          },
          output: toolResult,
          _meta: meta,
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      result: toolResult,
    };
  }

  if (method === 'resources/list') {
    const skills = loadSkillsIndex(options.skillsDir);
    const resources = [
      {
        uri: 'ui://chikkom/panel.html',
        name: 'Chikkom Mission Control Panel',
        description: 'Interactive Sprout-OS sidecar HTML panel.',
        mimeType: 'text/html',
      },
      ...skills.map((skill) => ({
        uri: skill.uri,
        name: skill.name,
        description: skill.description,
        mimeType: 'text/markdown',
      })),
    ].sort((a, b) => a.uri.localeCompare(b.uri));
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources,
        ttlMs: DEFAULT_LIST_TTL_MS,
        _meta: {
          ...meta,
          cache: {
            ttlMs: DEFAULT_LIST_TTL_MS,
            deterministicOrder: true,
          },
        },
      },
    };
  }

  if (method === 'resources/read') {
    const uri = String(params.uri || '');
    if (uri === 'ui://chikkom/panel.html') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'text/html',
              text: readPanelHtml(),
            },
          ],
          _meta: meta,
        },
      };
    }
    if (uri.startsWith('skill://sprout/')) {
      const slug = uri.slice('skill://sprout/'.length);
      const revokedSkill = findActiveRevocation('skill', slug, options);
      if (revokedSkill) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32003,
            message: `Blocked skill resource '${slug}': revoked by Trust Revocation Engine (${revokedSkill.reason || 'revoked'}).`,
          },
        };
      }
      const skills = loadSkillsIndex(options.skillsDir);
      const skill = skills.find((s) => s.slug === slug);
      if (!skill) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32004, message: `Skill resource not found: ${uri}` },
        };
      }
      if (skill.blocked) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32003,
            message: `Blocked skill resource due to injection findings: ${skill.securityFindings.join(', ')}`,
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: skill.uri,
              mimeType: 'text/markdown',
              text: skill.text,
            },
          ],
          _meta: meta,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32004, message: `Unknown resource URI: ${uri}` },
    };
  }

  if (method === 'tasks/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tasks: Array.from(taskStore.values()).map((t) => ({
          taskId: t.taskId,
          toolName: t.toolName,
          status: t.status,
          ttl: t.ttl,
          createdAt: t.createdAt,
        })),
        _meta: meta,
      },
    };
  }

  if (method === 'tasks/get') {
    const taskId = String(params.taskId || '');
    const record = taskStore.get(taskId);
    if (!record) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32004, message: `Task not found: ${taskId}` },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        ...record,
        _meta: meta,
      },
    };
  }

  if (method === 'tasks/cancel') {
    const taskId = String(params.taskId || '');
    const record = taskStore.get(taskId);
    if (!record) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32004, message: `Task not found: ${taskId}` },
      };
    }
    record.status = 'cancelled';
    taskStore.set(taskId, record);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        taskId: record.taskId,
        status: record.status,
        _meta: meta,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

function readHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? String(value[0] || '') : String(value || '');
    }
  }
  return '';
}

export function handleStatelessMcpHeaders(headers = {}, body = {}, options = {}) {
  const safeBody = body && typeof body === 'object' ? body : {};
  const headerMethod = readHeaderCaseInsensitive(headers, 'Mcp-Method').trim();
  const headerName = readHeaderCaseInsensitive(headers, 'Mcp-Name').trim();
  const method = headerMethod || String(safeBody.method || '').trim();
  const traceparent = createTraceparent(
    readHeaderCaseInsensitive(headers, 'traceparent') || safeBody?.params?._meta?.traceparent,
  );
  const id = safeBody.id ?? null;

  if (method === 'skills/list') {
    const skills = loadSkillsIndex(options.skillsDir)
      .filter((s) => !s.blocked)
      .sort((a, b) => a.slug.localeCompare(b.slug))
      .map((s) => ({
        slug: s.slug,
        name: s.name,
        description: s.description,
        uri: s.uri,
      }));
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        skills,
        ttlMs: DEFAULT_LIST_TTL_MS,
        _meta: {
          traceparent,
          sessionIdRequired: false,
          routedViaHeader: Boolean(headerMethod),
          cache: {
            ttlMs: DEFAULT_LIST_TTL_MS,
            deterministicOrder: true,
          },
        },
      },
    };
  }

  if (method === 'skills/read') {
    const rawSlug = (headerName || String(safeBody.slug || safeBody.name || safeBody?.params?.slug || '')).trim();
    const slug = rawSlug.replace(/^skill:\/\/sprout\//, '');
    const revokedSkill = findActiveRevocation('skill', slug, options);
    if (revokedSkill) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          isError: true,
          uri: `skill://sprout/${slug}`,
          slug,
          blocked: true,
          securityFindings: ['trust_revoked'],
          text: `Blocked skill "${slug}": revoked by Trust Revocation Engine (${revokedSkill.reason || 'revoked'}).`,
          _meta: {
            traceparent,
            sessionIdRequired: false,
            routedViaHeader: Boolean(headerMethod),
            revoked: true,
            revocation: revokedSkill,
          },
        },
      };
    }
    const skills = loadSkillsIndex(options.skillsDir);
    const skill = skills.find((s) => s.slug === slug || s.name === slug);
    if (!skill) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32004, message: `Skill not found: ${slug}` },
      };
    }
    if (skill.blocked) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          isError: true,
          uri: skill.uri,
          slug: skill.slug,
          blocked: true,
          securityFindings: skill.securityFindings,
          text: `Blocked skill "${skill.slug}" due to inline injection indicators: ${skill.securityFindings.join(', ')}`,
          _meta: {
            traceparent,
            sessionIdRequired: false,
            routedViaHeader: Boolean(headerMethod),
          },
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        uri: skill.uri,
        slug: skill.slug,
        name: skill.name,
        text: skill.text,
        blocked: false,
        securityFindings: [],
        _meta: {
          traceparent,
          sessionIdRequired: false,
          routedViaHeader: Boolean(headerMethod),
        },
      },
    };
  }

  const forwardedParams = {
    ...(safeBody.params && typeof safeBody.params === 'object' ? safeBody.params : {}),
  };
  if (method === 'tools/call' && headerName && !forwardedParams.name) {
    forwardedParams.name = headerName;
    if (!forwardedParams.arguments && safeBody.arguments) {
      forwardedParams.arguments = safeBody.arguments;
    }
  }
  const rpcRes = handleRpcRequest(
    {
      jsonrpc: '2.0',
      id,
      method,
      params: forwardedParams,
    },
    options,
  );
  if (rpcRes && typeof rpcRes === 'object' && rpcRes.result && typeof rpcRes.result === 'object') {
    rpcRes.result.protocolVersion = PROTOCOL_VERSION;
    rpcRes.result._meta = {
      ...(rpcRes.result._meta || {}),
      traceparent,
      sessionIdRequired: false,
      routedViaHeader: Boolean(headerMethod),
    };
  }
  return rpcRes;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = handleRpcRequest(req);
      process.stdout.write(`${JSON.stringify(res)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' },
        })}\n`,
      );
    }
  });
}
