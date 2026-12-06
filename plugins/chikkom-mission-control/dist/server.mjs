import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_URI = 'ui://chikkom/panel.html';

function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function collectChikkomStatus(options = {}) {
  const home = os.homedir();
  const geminiDir = path.join(home, '.gemini');
  const configDir = path.join(geminiDir, 'config');
  const pluginsDir = path.join(configDir, 'plugins');

  let plugins = [];
  try {
    plugins = fs
      .readdirSync(pluginsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const pDir = path.join(pluginsDir, d.name);
        const manifest =
          readJsonSafe(path.join(pDir, 'plugin.json')) ||
          readJsonSafe(path.join(pDir, '.antigravity-plugin', 'plugin.json')) ||
          {};
        return {
          dir: d.name,
          name: manifest.displayName || manifest.name || d.name,
          version: manifest.version || 'unknown',
          hasHooks: fs.existsSync(path.join(pDir, 'hooks.json')),
          hasMcp: fs.existsSync(path.join(pDir, 'mcp_config.json')),
          hasSidecar: fs.existsSync(path.join(pDir, 'sidecars')),
        };
      });
  } catch {
    plugins = [];
  }

  const hooksCfg = readJsonSafe(path.join(configDir, 'hooks.json'), {});
  const mcpCfg = readJsonSafe(path.join(configDir, 'mcp_config.json'), {});
  const planGatePath = path.join(configDir, 'plan_gate.json');
  const planGate = readJsonSafe(planGatePath, { active: false, approved: false, plan_file: '' });

  const customModelsPath = path.join(geminiDir, 'antigravity', 'custom_models.json');
  const customModelsRaw = readJsonSafe(customModelsPath, null);
  let customModelCount = 0;
  let providerNames = [];
  if (Array.isArray(customModelsRaw)) {
    customModelCount = customModelsRaw.length;
  } else if (customModelsRaw && typeof customModelsRaw === 'object') {
    const modelsArr = Array.isArray(customModelsRaw.models) ? customModelsRaw.models : [];
    customModelCount = modelsArr.length;
    if (customModelsRaw.providers && typeof customModelsRaw.providers === 'object') {
      providerNames = Object.keys(customModelsRaw.providers);
    }
  }

  return {
    timestamp: new Date().toISOString(),
    system: {
      platform: process.platform,
      nodeVersion: process.version,
      totalMemGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
      freeMemGb: Number((os.freemem() / 1024 ** 3).toFixed(2)),
    },
    pluginsCount: plugins.length,
    plugins,
    globalHooks: Object.entries(hooksCfg || {}).map(([key, val]) => ({
      name: key,
      enabled: val?.enabled !== false,
      events: Object.keys(val || {}).filter((k) => k !== 'enabled'),
    })),
    globalMcpServers: Object.keys(mcpCfg?.mcpServers || {}),
    planGate: {
      exists: fs.existsSync(planGatePath),
      active: Boolean(planGate?.active),
      approved: Boolean(planGate?.approved),
      planFile: String(planGate?.plan_file || ''),
    },
    customModels: {
      count: customModelCount,
      providers: providerNames,
    },
    capabilityTree: readCapabilityTree(
      options?.treePath || process.env.CHIKKOM_TREE_JSON || 'd:/chikkom/docs/discovery/tree.json',
    ),
  };
}

function readCapabilityTree(treePath) {
  const empty = { available: false, updatedAt: '', counts: {}, nodes: [] };
  const raw = readJsonSafe(treePath, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return empty;
  }
  const nodes = Array.isArray(raw.nodes)
    ? raw.nodes.map((n) => ({
        id: String(n?.canonical_id || n?.id || ''),
        name: String(n?.name || ''),
        branch: String(n?.branch || 'general'),
        verdict: String(n?.verdict || 'STAGE_ON_DEMAND'),
      }))
    : [];
  return {
    available: true,
    updatedAt: String(raw.updated_at || ''),
    counts: raw.counts && typeof raw.counts === 'object' ? raw.counts : {},
    nodes,
  };
}

export function togglePlanGate(patch = {}) {
  const planGatePath = path.join(os.homedir(), '.gemini', 'config', 'plan_gate.json');
  const current = readJsonSafe(planGatePath, { active: false, approved: false, plan_file: '' });
  const next = {
    active: typeof patch.active === 'boolean' ? patch.active : !Boolean(current.active),
    approved: typeof patch.approved === 'boolean' ? patch.approved : Boolean(current.approved),
    plan_file: typeof patch.plan_file === 'string' ? patch.plan_file : String(current.plan_file || ''),
  };
  fs.mkdirSync(path.dirname(planGatePath), { recursive: true });
  fs.writeFileSync(planGatePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

const TOOLS = [
  {
    name: 'open_mission_control',
    description: 'Open the Chikkom Mission Control interactive dashboard in the Antigravity side panel or full-page view.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    _meta: {
      ui: { resourceUri: UI_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Chikkom Control' },
          { type: 'global', title: 'Chikkom Control' },
        ],
      },
    },
  },
  {
    name: 'get_chikkom_status',
    description: 'Return live local status of installed Antigravity plugins, hooks, MCP servers, plan_gate, and RAM.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    _meta: {
      ui: { resourceUri: UI_URI, visibility: ['app'] },
    },
  },
  {
    name: 'toggle_plan_gate',
    description: 'Toggle or update plan_gate.json active/approved flags.',
    inputSchema: {
      type: 'object',
      properties: {
        active: { type: 'boolean' },
        approved: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: { resourceUri: UI_URI, visibility: ['app'] },
    },
  },
];

export function handleRpcRequest(req) {
  const { id, method, params } = req || {};
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: {
          name: 'chikkom-mission-control',
          version: '1.0.0',
        },
      },
    };
  }
  if (method === 'notifications/initialized') {
    return null;
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }
  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: UI_URI,
            name: 'Chikkom Mission Control UI',
            mimeType: 'text/html;profile=mcp-app',
          },
        ],
      },
    };
  }
  if (method === 'resources/read') {
    const uri = params?.uri;
    if (uri !== UI_URI) {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource: ${uri}` } };
    }
    const html = fs.readFileSync(path.join(__dirname, 'panel.html'), 'utf8');
    return {
      jsonrpc: '2.0',
      id,
      result: {
        contents: [{ uri: UI_URI, mimeType: 'text/html;profile=mcp-app', text: html }],
      },
    };
  }
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    if (name === 'open_mission_control' || name === 'get_chikkom_status') {
      const status = collectChikkomStatus();
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: `Chikkom Mission Control: ${status.pluginsCount} plugins, ${status.globalMcpServers.length} global MCP servers, ${status.system.freeMemGb}/${status.system.totalMemGb} GB RAM free.`,
            },
          ],
          structuredContent: status,
        },
      };
    }
    if (name === 'toggle_plan_gate') {
      const next = togglePlanGate(args);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `plan_gate updated: active=${next.active}, approved=${next.approved}` }],
          structuredContent: next,
        },
      };
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } };
  }
  if (id !== undefined) {
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = handleRpcRequest(req);
      if (res) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
      }
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } })}\n`,
      );
    }
  });
}
