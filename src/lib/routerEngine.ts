import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type BackendName = 'gemini' | 'kilo' | 'fcc' | 'ollama';
export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(MODULE_DIR, '..', '..');

let cachedPythonBin: string | null = null;

function resolvePythonBin(): string {
  if (cachedPythonBin) return cachedPythonBin;
  const candidates = [
    process.env.SPROUT_PYTHON,
    process.platform === 'win32' ? 'python' : 'python3',
    'python',
    'python3',
  ].filter((v): v is string => Boolean(v && v.trim()));
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore', timeout: 2000 });
      cachedPythonBin = bin;
      return bin;
    } catch {
      // Try next binary
    }
  }
  throw new Error('Python interpreter not found for gateway.failover_policy single source of truth.');
}

/**
 * Calls the single canonical Python failover/ranking implementation (`gateway/failover_policy.py`)
 * via stdin/stdout JSON (no shell interpolation).
 */
export function invokePythonFailoverPolicy<T>(payload: Record<string, unknown>): T {
  const pythonBin = resolvePythonBin();
  const stdout = execFileSync(pythonBin, ['-m', 'gateway.failover_policy'], {
    cwd: REPO_ROOT,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 5000,
  });
  return JSON.parse(stdout) as T;
}

export const FALLBACK_MODEL: Record<BackendName, string> = {
  gemini: 'mega-flash',
  fcc: 'opencode_zen/nemotron-3.5-lightning-free',
  kilo: 'nvidia/nemotron-3.5-lightning:free',
  ollama: 'qwen3.5:0.8b',
};

export const ORDER: BackendName[] = ['gemini', 'kilo', 'fcc', 'ollama'];

const BREAKER_BASE_MS = 15_000;
const BREAKER_CAP_MS = 300_000;
const FAILURES_TO_OPEN = 3;
const EMA_OLD_WEIGHT = 0.7;
const EMA_NEW_WEIGHT = 0.3;

export interface W3cTraceContext {
  traceparent: string;
  tracestate: string;
}

function randomHex(bytes: number): string {
  const out: string[] = [];
  const arr = new Uint8Array(bytes);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < bytes; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  for (const b of arr) {
    out.push(b.toString(16).padStart(2, '0'));
  }
  return out.join('');
}

export function createW3cTraceContext(
  tracestate = 'sprout=mission-control',
  existingTraceparent?: string,
): W3cTraceContext {
  if (
    existingTraceparent &&
    /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/i.test(existingTraceparent.trim())
  ) {
    const parts = existingTraceparent.trim().split('-');
    return {
      traceparent: `00-${parts[1].toLowerCase()}-${randomHex(8)}-${parts[3].toLowerCase()}`,
      tracestate,
    };
  }
  return {
    traceparent: `00-${randomHex(16)}-${randomHex(8)}-01`,
    tracestate,
  };
}

export interface HealthSnapshot {
  name: BackendName;
  base_url: string;
  format: 'openai' | 'anthropic';
  state: CircuitState;
  consecutive_failures: number;
  ema_latency_ms: number | null;
  retry_in_s: number;
  cooldown_remaining_s: number;
  cooldown_reason: string;
  fallback_model: string;
}

export class BackendHealth {
  public readonly name: BackendName;
  public readonly baseUrl: string;
  public readonly format: 'openai' | 'anthropic';
  public state: CircuitState = 'CLOSED';
  public consecutiveFailures = 0;
  public openCount = 0;
  public nextRetryAtMs = 0;
  public cooldownUntilMs = 0;
  public cooldownReason = '';
  public emaLatencyMs: number | null = null;

  constructor(
    name: BackendName,
    baseUrl: string,
    format: 'openai' | 'anthropic',
    initialLatencyMs: number | null = null,
  ) {
    this.name = name;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.format = format;
    this.emaLatencyMs = initialLatencyMs;
  }

  public allowRequest(nowMs = Date.now()): boolean {
    if (nowMs < this.cooldownUntilMs) {
      return false;
    }
    if (this.cooldownUntilMs > 0 && nowMs >= this.cooldownUntilMs) {
      this.cooldownUntilMs = 0;
      this.cooldownReason = '';
    }
    if (this.state === 'CLOSED') return true;
    if (this.state === 'OPEN' && nowMs >= this.nextRetryAtMs) {
      this.state = 'HALF_OPEN';
      return true;
    }
    return this.state === 'HALF_OPEN';
  }

  public recordQuotaCooldown(
    cooldownMs: number,
    reason = 'Quota rate-limit cooldown',
    nowMs = Date.now(),
  ): void {
    const clampedMs = Math.max(1_000, Math.min(cooldownMs, 3_600_000));
    this.cooldownUntilMs = nowMs + clampedMs;
    this.cooldownReason = reason;
  }

  public recordSuccess(latencyMs: number): void {
    this.consecutiveFailures = 0;
    this.openCount = 0;
    this.cooldownUntilMs = 0;
    this.cooldownReason = '';
    this.state = 'CLOSED';
    this.emaLatencyMs =
      this.emaLatencyMs === null
        ? latencyMs
        : EMA_OLD_WEIGHT * this.emaLatencyMs + EMA_NEW_WEIGHT * latencyMs;
  }

  public recordFailure(nowMs = Date.now()): void {
    this.consecutiveFailures += 1;
    if (this.state === 'HALF_OPEN' || this.consecutiveFailures >= FAILURES_TO_OPEN) {
      this.state = 'OPEN';
      this.openCount += 1;
      const backoff = Math.min(BREAKER_BASE_MS * 2 ** (this.openCount - 1), BREAKER_CAP_MS);
      this.nextRetryAtMs = nowMs + backoff;
    }
  }

  public reset(): void {
    this.state = 'CLOSED';
    this.consecutiveFailures = 0;
    this.openCount = 0;
    this.nextRetryAtMs = 0;
    this.cooldownUntilMs = 0;
    this.cooldownReason = '';
  }

  public snapshot(nowMs = Date.now()): HealthSnapshot {
    const cooldownRemainingS =
      this.cooldownUntilMs > nowMs
        ? Math.max(0, Number(((this.cooldownUntilMs - nowMs) / 1000).toFixed(1)))
        : 0;
    return {
      name: this.name,
      base_url: this.baseUrl,
      format: this.format,
      state: this.state,
      consecutive_failures: this.consecutiveFailures,
      ema_latency_ms:
        this.emaLatencyMs !== null ? Number(this.emaLatencyMs.toFixed(1)) : null,
      retry_in_s:
        this.state === 'OPEN'
          ? Math.max(0, Number(((this.nextRetryAtMs - nowMs) / 1000).toFixed(1)))
          : 0,
      cooldown_remaining_s: cooldownRemainingS,
      cooldown_reason: cooldownRemainingS > 0 ? this.cooldownReason : '',
      fallback_model: FALLBACK_MODEL[this.name],
    };
  }
}

export function selectCandidates(
  model: string,
  catalogs: Record<BackendName, Set<string>>,
  enabled: Set<BackendName>,
  healthMap?: Partial<Record<BackendName, BackendHealth>>,
  nowMs = Date.now(),
): Array<[BackendName, string]> {
  const serializedCatalogs: Record<string, string[]> = {};
  for (const [k, set] of Object.entries(catalogs)) {
    serializedCatalogs[k] = [...set];
  }
  const allowMap: Record<string, boolean> = {};
  if (healthMap) {
    for (const [k, bh] of Object.entries(healthMap)) {
      if (bh) allowMap[k] = bh.allowRequest(nowMs);
    }
  }
  return invokePythonFailoverPolicy<Array<[BackendName, string]>>({
    op: 'select_candidates',
    model,
    catalogs: serializedCatalogs,
    enabled: [...enabled],
    allowMap: healthMap ? allowMap : null,
  });
}

export interface TieredRouteResult {
  complexity: 'mechanical' | 'standard' | 'deep';
  selectedBackend: BackendName | null;
  selectedModel: string | null;
  ollamaGatedByRam: boolean;
  reason: string;
  chain: Array<[BackendName, string]>;
}

export function selectTieredRoute(opts: {
  complexity: 'mechanical' | 'standard' | 'deep';
  freeRamGb: number;
  catalogs: Record<BackendName, Set<string>>;
  enabled: Set<BackendName>;
  healthMap?: Partial<Record<BackendName, BackendHealth>>;
  nowMs?: number;
}): TieredRouteResult {
  const { complexity, freeRamGb, catalogs, enabled, healthMap, nowMs = Date.now() } = opts;
  const serializedCatalogs: Record<string, string[]> = {};
  for (const [k, set] of Object.entries(catalogs)) {
    serializedCatalogs[k] = [...set];
  }
  const allowMap: Record<string, boolean> = {};
  if (healthMap) {
    for (const [k, bh] of Object.entries(healthMap)) {
      if (bh) allowMap[k] = bh.allowRequest(nowMs);
    }
  }
  return invokePythonFailoverPolicy<TieredRouteResult>({
    op: 'select_tiered_route',
    complexity,
    freeRamGb,
    catalogs: serializedCatalogs,
    enabled: [...enabled],
    allowMap: healthMap ? allowMap : null,
  });
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((p): p is { type: string; text?: string } => Boolean(p && typeof p === 'object'))
      .filter((p) => p.type === 'text')
      .map((p) => p.text ?? '')
      .join('\n');
  }
  return '';
}

export function oaiToAnthropic(payload: Record<string, unknown>): Record<string, unknown> {
  const sysParts: string[] = [];
  const msgs: Array<{ role: string; content: unknown }> = [];
  const rawMessages = Array.isArray(payload.messages)
    ? (payload.messages as Array<Record<string, unknown>>)
    : [];

  for (const m of rawMessages) {
    const role = String(m.role ?? 'user');
    const content = m.content;
    if (role === 'system') {
      sysParts.push(textOf(content));
      continue;
    }
    if (role === 'tool') {
      msgs.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: String(m.tool_call_id ?? ''),
            content: textOf(content),
          },
        ],
      });
      continue;
    }
    if (role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      const blocks: Array<Record<string, unknown>> = [];
      if (content) {
        blocks.push({ type: 'text', text: textOf(content) });
      }
      for (const tc of m.tool_calls as Array<Record<string, unknown>>) {
        const fn = (tc.function as Record<string, unknown>) || {};
        let inp: Record<string, unknown> = {};
        try {
          inp = JSON.parse(String(fn.arguments || '{}'));
        } catch {
          inp = {};
        }
        blocks.push({
          type: 'tool_use',
          id: String(tc.id ?? ''),
          name: String(fn.name ?? ''),
          input: inp,
        });
      }
      msgs.push({ role: 'assistant', content: blocks });
      continue;
    }
    msgs.push({ role, content });
  }

  const merged: Array<{ role: string; content: unknown }> = [];
  for (const m of msgs) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === m.role) {
      if (typeof prev.content === 'string' && typeof m.content === 'string') {
        prev.content = `${prev.content}\n${m.content}`;
      } else {
        const a = Array.isArray(prev.content)
          ? prev.content
          : [{ type: 'text', text: String(prev.content ?? '') }];
        const b = Array.isArray(m.content)
          ? m.content
          : [{ type: 'text', text: String(m.content ?? '') }];
        prev.content = [...a, ...b];
      }
    } else {
      merged.push(m);
    }
  }

  const out: Record<string, unknown> = {
    model: String(payload.model ?? ''),
    max_tokens: Number(payload.max_tokens ?? payload.max_completion_tokens ?? 8192),
    messages: merged,
  };
  if (sysParts.length > 0) out.system = sysParts.join('\n\n');
  if (payload.stream) out.stream = true;
  if (payload.temperature !== undefined) out.temperature = payload.temperature;
  if (payload.top_p !== undefined) out.top_p = payload.top_p;

  if (Array.isArray(payload.tools)) {
    out.tools = (payload.tools as Array<Record<string, unknown>>)
      .filter((t) => t.type === 'function' && t.function && typeof t.function === 'object')
      .map((t) => {
        const fn = t.function as Record<string, unknown>;
        return {
          name: String(fn.name ?? ''),
          description: String(fn.description ?? ''),
          input_schema: fn.parameters ?? { type: 'object' },
        };
      });
  }

  const tc = payload.tool_choice;
  if (tc === 'auto') out.tool_choice = { type: 'auto' };
  else if (tc === 'required') out.tool_choice = { type: 'any' };
  else if (tc && typeof tc === 'object' && 'function' in tc) {
    const fn = (tc as { function?: { name?: string } }).function;
    if (fn?.name) out.tool_choice = { type: 'tool', name: fn.name };
  }

  return out;
}

export function anthropicToOai(
  resp: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  const texts: string[] = [];
  const toolCalls: Array<Record<string, unknown>> = [];

  for (const b of (resp.content as Array<Record<string, unknown>>) || []) {
    if (b.type === 'text') {
      texts.push(String(b.text ?? ''));
    } else if (b.type === 'tool_use') {
      toolCalls.push({
        id: String(b.id ?? ''),
        type: 'function',
        function: {
          name: String(b.name ?? ''),
          arguments: JSON.stringify(b.input ?? {}),
        },
      });
    }
  }

  const msg: Record<string, unknown> = {
    role: 'assistant',
    content: texts.join('\n') || null,
  };
  if (toolCalls.length > 0) msg.tool_calls = toolCalls;

  const stopMap: Record<string, string> = {
    end_turn: 'stop',
    stop_sequence: 'stop',
    tool_use: 'tool_calls',
    max_tokens: 'length',
  };
  const finish = stopMap[String(resp.stop_reason ?? '')] ?? 'stop';
  const u = (resp.usage as Record<string, number>) || {};
  const promptTokens = u.input_tokens ?? 0;
  const completionTokens = u.output_tokens ?? 0;

  return {
    id: String(resp.id ?? 'chatcmpl-router'),
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: msg, finish_reason: finish }],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  };
}
