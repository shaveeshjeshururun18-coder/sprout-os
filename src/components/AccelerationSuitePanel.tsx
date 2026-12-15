import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Code2,
  Cpu,
  Database,
  ExternalLink,
  HardDrive,
  Play,
  PowerOff,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from 'lucide-react';
import { api, type AccelerationOverviewResponse } from '../api';
import type { VirtualToolDescriptor } from '../lib/accelerationEngine';
import type { ContextSandboxIngestResult, ContextSearchHit } from '../lib/contextSandbox';

const SAMPLE_HOST_DOCTOR_LOG = [
  '=== SPROUT-OS WINDOWS HOST DOCTOR TELEMETRY REPORT ===',
  'Host Hardware Profile: 8 GB Physical RAM | NVIDIA GeForce MX130 (2048 MB VRAM) | Strict 5-Stdio-MCP Ceiling',
  'Audit Chain Status: SHA-256 hash-chained log verified intact across 142 events.',
  ...Array.from(
    { length: 120 },
    (_, i) =>
      `[2026-12-14T08:${String(i % 60).padStart(2, '0')}:00Z] [probe-${i + 1}] service=sprout-mcp-worker-${(i % 5) + 1} status=OK rss_mb=${38 + (i % 19)} latency_ms=${11 + (i % 27)} policy=default-deny-active`,
  ),
  '[CRITICAL_ADVISORY] NVIDIA MX130 VRAM budget (2048 MB) reached 84% during local quantization probe; LRU hibernation policy recommends evicting idle stdio slots after 180s to protect Windows UI responsiveness.',
  '[SECURITY_CHECK] Simulated leaked credential scan check: ghp_1234567890abcdefghijklmnopqrstuvwx must be redacted before SQLite FTS5 indexing.',
  ...Array.from(
    { length: 50 },
    (_, i) =>
      `[2026-12-14T09:${String(i % 60).padStart(2, '0')}:00Z] [tree-node-${i + 1}] stage=STAGE_ON_DEMAND ram_budget=0MB_dormant license=MIT verdict_verified=true`,
  ),
].join('\n');

export function AccelerationSuitePanel() {
  const [overview, setOverview] = useState<AccelerationOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Step 1: Virtual MCP Router state
  const [toolQuery, setToolQuery] = useState('');
  const [toolMatches, setToolMatches] = useState<
    Array<{
      toolId: string;
      serverId: string;
      serverName: string;
      branch: string;
      verdict: string;
      score: number;
      estimatedRamMb: number;
      isWarm: boolean;
      description: string;
    }>
  >([]);
  const [searchingTools, setSearchingTools] = useState(false);
  const [inspectedSchema, setInspectedSchema] = useState<VirtualToolDescriptor | null>(null);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);

  // Step 2: SQLite FTS5 Context Sandbox state
  const [sandboxTool, setSandboxTool] = useState('doctor_host_ps1');
  const [sandboxContent, setSandboxContent] = useState('');
  const [ingestingSandbox, setIngestingSandbox] = useState(false);
  const [lastIngest, setLastIngest] = useState<ContextSandboxIngestResult | null>(null);
  const [ftsQuery, setFtsQuery] = useState('MX130 hibernation');
  const [ftsHandleFilter, setFtsHandleFilter] = useState('');
  const [ftsHits, setFtsHits] = useState<ContextSearchHit[]>([]);
  const [searchingFts, setSearchingFts] = useState(false);

  // Step 3: OpenAlex + arXiv state
  const [academicQuery, setAcademicQuery] = useState('Model Context Protocol agent sandbox');
  const [enrichingAcademic, setEnrichingAcademic] = useState(false);
  const [academicErrors, setAcademicErrors] = useState<string[]>([]);

  // Step 4: Frozen-Evaluator Cloud RAM Profiler state
  const [profileRepo, setProfileRepo] = useState('mksglu/context-mode');
  const [profileImage, setProfileImage] = useState('node:22-alpine');
  const [profileRssMb, setProfileRssMb] = useState('54');
  const [profileColdStartMs, setProfileColdStartMs] = useState('390');
  const [evaluatingProfile, setEvaluatingProfile] = useState(false);

  // Step 5: Skill Crystallizer state
  const [skillName, setSkillName] = useState('Zero-LLM Context & RAM Guard Sweep');
  const [skillDesc, setSkillDesc] = useState(
    'Verified 3-step virtual MCP search, host telemetry check, and FTS5 log digest with 0 LLM tokens on replay.',
  );
  const [skillLang, setSkillLang] = useState<'typescript' | 'python'>('typescript');
  const [crystallizing, setCrystallizing] = useState(false);
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, initialTools] = await Promise.all([
        api.getAccelerationOverview(),
        api.searchVirtualMcpTools({ query: '', limit: 8 }),
      ]);
      setOverview(ov);
      setToolMatches(initialTools.results ?? []);
      if (ov.crystallizer.skills.length > 0) {
        setSelectedSkillId((prev) => prev ?? ov.crystallizer.skills[0].skillId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Sprout-OS Acceleration Suite.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleSearchVirtualTools(e?: FormEvent) {
    if (e) e.preventDefault();
    setSearchingTools(true);
    setError(null);
    try {
      const res = await api.searchVirtualMcpTools({ query: toolQuery, limit: 10 });
      setToolMatches(res.results ?? []);
      setOverview((prev) =>
        prev ? { ...prev, virtualMcp: { ...prev.virtualMcp, pool: res.pool } } : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Virtual MCP tool search failed.');
    } finally {
      setSearchingTools(false);
    }
  }

  async function handleInspectVirtualTool(toolId: string) {
    setError(null);
    try {
      const res = await api.inspectVirtualMcpSchema(toolId);
      setInspectedSchema(res.schema);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect virtual tool schema.');
    }
  }

  async function handleDispatchVirtualTool(toolId: string) {
    setDispatchingId(toolId);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.dispatchVirtualMcpTool(toolId, { action: 'health_probe', dryRun: true });
      setOverview((prev) =>
        prev ? { ...prev, virtualMcp: { ...prev.virtualMcp, pool: res.pool } } : prev,
      );
      setStatusMsg(
        res.outcome.evictedServerId
          ? `Dispatched ${toolId} — LRU evicted '${res.outcome.evictedServerId}' to preserve the 5-active-stdio-MCP ceiling.`
          : `Dispatched ${toolId} (${res.outcome.spawned ? 'lazy-spawned into slot' : 'reused warm slot'}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Virtual MCP dispatch failed.');
    } finally {
      setDispatchingId(null);
    }
  }

  async function handleHibernate(mode: 'lru' | 'sweep_idle', serverId?: string) {
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.hibernateVirtualMcpSlot({ mode, serverId });
      setOverview((prev) =>
        prev ? { ...prev, virtualMcp: { ...prev.virtualMcp, pool: res.pool } } : prev,
      );
      setStatusMsg(
        res.hibernated.length > 0
          ? `Hibernated ${res.hibernated.join(', ')} (reclaimed ${res.reclaimedRamMb} MB estimated RAM).`
          : 'No active or idle virtual MCP slots required hibernation.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hibernation request failed.');
    }
  }

  async function handleIngestSandbox(contentOverride?: string, toolOverride?: string) {
    const payloadContent = (contentOverride ?? sandboxContent).trim();
    const sourceTool = (toolOverride ?? sandboxTool).trim() || 'terminal_output';
    if (!payloadContent) {
      setError('Enter terminal or JSON output (or load the 14 KB sample log) before ingesting.');
      return;
    }
    setIngestingSandbox(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.ingestContextSandbox({
        sourceTool,
        content: payloadContent,
        contentType: 'log',
      });
      setLastIngest(res.result);
      if (res.result.handle) {
        setFtsHandleFilter(res.result.handle);
      }
      setOverview((prev) => (prev ? { ...prev, contextSandbox: res.stats } : prev));
      setStatusMsg(
        res.result.sandboxed
          ? `Sandboxed ${res.result.originalBytes.toLocaleString()} bytes -> ${res.result.summaryBytes} bytes (${res.result.compressionRatioPct}% saved, handle ${res.result.handle}, ${res.result.secretsRedactedCount} secret redacted).`
          : `Payload (${res.result.originalBytes} B) is below the 4 KB threshold and passed directly.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SQLite FTS5 ingest failed.');
    } finally {
      setIngestingSandbox(false);
    }
  }

  async function handleSearchFts(e?: FormEvent) {
    if (e) e.preventDefault();
    if (!ftsQuery.trim()) return;
    setSearchingFts(true);
    setError(null);
    try {
      const res = await api.searchContextSandbox({
        query: ftsQuery.trim(),
        handle: ftsHandleFilter.trim() || undefined,
        limit: 6,
      });
      setFtsHits(res.hits);
      setOverview((prev) => (prev ? { ...prev, contextSandbox: res.stats } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SQLite FTS5 search failed.');
    } finally {
      setSearchingFts(false);
    }
  }

  async function handleEnrichAcademic(e: FormEvent) {
    e.preventDefault();
    if (!academicQuery.trim()) return;
    setEnrichingAcademic(true);
    setError(null);
    setAcademicErrors([]);
    try {
      const res = await api.enrichOpenAlexResearch({ query: academicQuery.trim(), limit: 5 });
      setOverview(res.overview);
      setAcademicErrors(res.errors);
      setStatusMsg(
        `OpenAlex + arXiv enrichment returned ${res.enrichments.length} works and extracted ${res.linkedRepos.length} linked GitHub repo(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OpenAlex + arXiv enrichment failed.');
    } finally {
      setEnrichingAcademic(false);
    }
  }

  async function handleEvaluateRamProfile(e: FormEvent) {
    e.preventDefault();
    if (!profileRepo.trim()) return;
    setEvaluatingProfile(true);
    setError(null);
    try {
      const res = await api.evaluateFrozenRamProfile({
        repo: profileRepo.trim(),
        image: profileImage.trim() || 'node:22-alpine',
        peakRssMb: Number(profileRssMb) || 64,
        coldStartMs: Number(profileColdStartMs) || 400,
        exitCode: 0,
      });
      setOverview(res.overview);
      setStatusMsg(
        `Recorded Frozen-Evaluator profile for ${res.profile.repo}: ${res.profile.verdict} (${res.profile.peakRssMb} MB RSS).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Frozen RAM evaluation failed.');
    } finally {
      setEvaluatingProfile(false);
    }
  }

  async function handleCrystallizeSkill(e: FormEvent) {
    e.preventDefault();
    if (!skillName.trim()) return;
    setCrystallizing(true);
    setError(null);
    try {
      const res = await api.crystallizeSkillWorkflow({
        name: skillName.trim(),
        description: skillDesc.trim(),
        language: skillLang,
        steps: [
          {
            toolId: 'sprout_search_tools',
            arguments: { query: 'mcp security' },
            succeeded: true,
            durationMs: 12,
          },
          {
            toolId: 'get_chikkom_status',
            arguments: {},
            succeeded: true,
            durationMs: 24,
          },
          {
            toolId: 'ctx_search',
            arguments: { query: 'MX130 hibernation', limit: 3 },
            succeeded: true,
            durationMs: 8,
          },
        ],
      });
      setOverview(res.overview);
      setSelectedSkillId(res.skill.skillId);
      setStatusMsg(
        `Crystallized '${res.skill.name}' (${res.skill.language}, SHA-256 ${res.skill.scriptSha256.slice(0, 12)}…) — 0 LLM tokens on replay.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skill crystallization failed.');
    } finally {
      setCrystallizing(false);
    }
  }

  if (loading && !overview) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
        Loading Sprout-OS 5-Step Efficiency &amp; Autonomy Acceleration Suite...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 text-xs text-rose-800 space-y-2">
        <div>{error || 'Unable to load Acceleration Suite.'}</div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-800"
        >
          Retry
        </button>
      </div>
    );
  }

  const { pool } = overview.virtualMcp;
  const sb = overview.contextSandbox;
  const selectedSkill =
    overview.crystallizer.skills.find((s) => s.skillId === selectedSkillId) ??
    overview.crystallizer.skills[0] ??
    null;

  return (
    <div className="space-y-6">
      {/* Header Banner + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Zap className="w-4 h-4 text-teal-700 shrink-0" />
            <span>5-Step Efficiency &amp; Autonomy Acceleration Suite</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Engineered for 8 GB RAM / 2 GB MX130 VRAM / strict 5-active-stdio-MCP Windows laptops: Lazy Virtual MCP
            Router, SQLite FTS5 Context Sandbox, OpenAlex + arXiv Citation Boost, Frozen Cloud RAM Profiler, and
            Zero-LLM Skill Crystallizer.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Acceleration State</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Virtual MCP Schema Savings</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {pool.schemaTokenSavingsPct}% saved
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {pool.metaToolsCount} meta-tools → {pool.catalogToolCount} virtual tools
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Active Local Stdio Slots</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {pool.activeSlots.length} / {pool.maxActiveSlots} slots
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {pool.activeRamMb} MB active · {pool.dormantToolCount} dormant (0 MB)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">SQLite FTS5 Context Sandbox</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {sb.totalTokensSaved.toLocaleString()} tok saved
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {sb.engine} · {sb.totalBuffers} buffers · {sb.averageCompressionPct}% avg cut
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Zero-LLM Crystallized Skills</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {overview.crystallizer.totalSkills} ready
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            ~{overview.crystallizer.totalTokensSavedPerCycle.toLocaleString()} tok saved/cycle
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950">
          {statusMsg}
        </div>
      )}

      {/* STEP 1: LAZY-LOADING VIRTUAL MCP ROUTER + 5-SLOT LRU HIBERNATION */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Step 1 · Virtual MCP Dispatch Shim &amp; 5-Slot LRU Hibernation</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Collapses {pool.catalogToolCount} capability nodes ({pool.catalogFullSchemaTokens.toLocaleString()} full
              schema tokens) into 3 meta-tools ({pool.metaToolsSchemaTokens} tokens). Spawns stdio processes lazily and
              auto-evicts the LRU slot when a 6th server is needed or idle &gt; 180s.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleHibernate('lru')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            >
              <PowerOff className="w-3.5 h-3.5 text-amber-700" />
              <span>Hibernate LRU Slot</span>
            </button>
            <button
              type="button"
              onClick={() => void handleHibernate('sweep_idle')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
              <span>Sweep Idle (180s)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Virtual Tool Search & Dispatch */}
          <div className="lg:col-span-7 space-y-3">
            <form onSubmit={(e) => void handleSearchVirtualTools(e)} className="flex items-center gap-2">
              <label htmlFor="virtual-mcp-search" className="sr-only">
                Search virtual MCP catalog
              </label>
              <input
                id="virtual-mcp-search"
                type="text"
                value={toolQuery}
                onChange={(e) => setToolQuery(e.target.value)}
                placeholder="Search 280+ dormant virtual tools (e.g., github, memory, security, sqlite)..."
                className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
              />
              <button
                type="submit"
                disabled={searchingTools}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Search Tools</span>
              </button>
            </form>

            <div className="border border-slate-200 rounded-md overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Virtual Tool</th>
                    <th className="px-3 py-2 font-semibold">Branch</th>
                    <th className="px-3 py-2 font-semibold text-right">Est. RAM</th>
                    <th className="px-3 py-2 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {toolMatches.slice(0, 8).map((tool) => (
                    <tr key={tool.toolId} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{tool.serverName}</div>
                        <div className="text-[11px] font-mono text-slate-500">{tool.toolId}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{tool.branch}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-700">
                        {tool.estimatedRamMb} MB
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleInspectVirtualTool(tool.toolId)}
                            className="px-2 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          >
                            Inspect
                          </button>
                          <button
                            type="button"
                            disabled={dispatchingId === tool.toolId}
                            onClick={() => void handleDispatchVirtualTool(tool.toolId)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-teal-700 text-white hover:bg-teal-800"
                          >
                            <Play className="w-3 h-3" />
                            <span>Dispatch</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {toolMatches.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                        No matching virtual tools found. Clear the filter to browse all {pool.catalogToolCount} nodes.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {inspectedSchema && (
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 font-mono">
                    sprout_inspect_schema({inspectedSchema.toolId})
                  </span>
                  <button
                    type="button"
                    onClick={() => setInspectedSchema(null)}
                    className="text-[11px] text-slate-600 hover:text-slate-900 underline"
                  >
                    Close
                  </button>
                </div>
                <pre className="text-[11px] font-mono bg-white border border-slate-200 rounded p-2 overflow-x-auto text-slate-800">
                  {JSON.stringify(inspectedSchema.inputSchema, null, 2)}
                </pre>
              </div>
            )}
          </div>

          {/* Right: Live 5-Slot Active Pool + Eviction Telemetry */}
          <div className="lg:col-span-5 space-y-3">
            <div className="border border-slate-200 rounded-md p-3 space-y-2 bg-slate-50/70">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  Active Stdio Slots ({pool.activeSlots.length} / {pool.maxActiveSlots})
                </span>
                <span className="font-mono text-[11px] text-slate-600">
                  Dispatches: {pool.totalDispatches} · LRU Evictions: {pool.totalEvictions}
                </span>
              </div>
              {pool.activeSlots.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center bg-white border border-dashed border-slate-200 rounded">
                  0 active stdio processes (0 MB RAM). Click &quot;Dispatch&quot; on any virtual tool to lazy-spawn into a
                  slot.
                </div>
              ) : (
                <ul className="divide-y divide-slate-200 bg-white border border-slate-200 rounded text-xs">
                  {pool.activeSlots.map((slot) => (
                    <li key={slot.serverId} className="p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{slot.serverName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {slot.estimatedRamMb} MB · {slot.callCount} calls · idle {slot.idleSeconds}s
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleHibernate('lru', slot.serverId)}
                        className="px-2 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
                      >
                        Hibernate
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {pool.recentEvents.length > 0 && (
              <div className="border border-slate-200 rounded-md p-3 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-800">Recent Slot Lifecycle Events</div>
                <ul className="space-y-1 max-h-36 overflow-y-auto text-[11px] font-mono text-slate-600">
                  {pool.recentEvents.slice(0, 6).map((ev, i) => (
                    <li key={`${ev.timestamp}-${i}`} className="flex items-start justify-between gap-2">
                      <span className="truncate">{ev.detail}</span>
                      <span className="uppercase text-teal-800 shrink-0">{ev.action}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* STEP 2: SQLITE FTS5 CONTEXT-MODE OUTPUT SANDBOX */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Database className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Step 2 · SQLite FTS5 Context-Mode Output Sandbox (&gt; 4 KB Gate)</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Intercepts oversized tool/terminal/JSON responses (&gt; 4,096 B), redacts secrets, indexes chunks into
              Node 22 built-in SQLite FTS5 (BM25), and returns a ~300 B handle saving 95–99% of LLM context tokens.
            </p>
          </div>
          <button
            type="button"
            disabled={ingestingSandbox}
            onClick={() => {
              setSandboxTool('doctor_host_ps1');
              setSandboxContent(SAMPLE_HOST_DOCTOR_LOG);
              void handleIngestSandbox(SAMPLE_HOST_DOCTOR_LOG, 'doctor_host_ps1');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Ingest 14 KB Sample Host Log</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Ingest Form */}
          <div className="lg:col-span-6 space-y-2.5">
            <div className="flex items-center gap-2">
              <label htmlFor="sandbox-source-tool" className="text-xs font-medium text-slate-700 shrink-0">
                Source Tool
              </label>
              <input
                id="sandbox-source-tool"
                type="text"
                value={sandboxTool}
                onChange={(e) => setSandboxTool(e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-900 font-mono"
              />
            </div>
            <label htmlFor="sandbox-raw-output" className="sr-only">
              Raw tool output to sandbox
            </label>
            <textarea
              id="sandbox-raw-output"
              rows={5}
              value={sandboxContent}
              onChange={(e) => setSandboxContent(e.target.value)}
              placeholder="Paste any >4 KB terminal log, JSON payload, or doc dump to test automatic SQLite FTS5 sandboxing and secret redaction..."
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white text-slate-900"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-slate-500">
                Engine: {sb.engine} · Threshold: {sb.thresholdBytes.toLocaleString()} B · Stored chunks: {sb.totalChunks}
              </span>
              <button
                type="button"
                disabled={ingestingSandbox}
                onClick={() => void handleIngestSandbox()}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
              >
                {ingestingSandbox ? 'Indexing...' : 'Sandbox Output'}
              </button>
            </div>

            {lastIngest && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-teal-800">
                    {lastIngest.sandboxed ? `Handle: ${lastIngest.handle}` : 'Passed Directly (< 4 KB)'}
                  </span>
                  <span className="text-slate-600">
                    {lastIngest.originalBytes.toLocaleString()} B → {lastIngest.summaryBytes} B (
                    {lastIngest.compressionRatioPct}% saved · {lastIngest.secretsRedactedCount} secrets redacted)
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-700 break-words">{lastIngest.summary}</div>
              </div>
            )}
          </div>

          {/* Right: BM25 ctx_search */}
          <div className="lg:col-span-6 space-y-2.5">
            <form onSubmit={(e) => void handleSearchFts(e)} className="flex flex-wrap items-center gap-2">
              <label htmlFor="fts-query-input" className="sr-only">
                BM25 FTS5 search query
              </label>
              <input
                id="fts-query-input"
                type="text"
                value={ftsQuery}
                onChange={(e) => setFtsQuery(e.target.value)}
                placeholder="Query sandboxed outputs via ctx_search (e.g., MX130 hibernation)..."
                className="flex-1 min-w-[180px] px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
              />
              <button
                type="submit"
                disabled={searchingFts}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Search FTS5</span>
              </button>
            </form>

            {sb.buffers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">Scope:</span>
                <button
                  type="button"
                  onClick={() => setFtsHandleFilter('')}
                  className={`px-2 py-0.5 rounded border font-mono ${
                    !ftsHandleFilter
                      ? 'border-teal-700 bg-teal-50 text-teal-800 font-semibold'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  All ({sb.buffers.length})
                </button>
                {sb.buffers.slice(0, 4).map((buf) => (
                  <button
                    key={buf.handle}
                    type="button"
                    onClick={() => setFtsHandleFilter(buf.handle)}
                    className={`px-2 py-0.5 rounded border font-mono ${
                      ftsHandleFilter === buf.handle
                        ? 'border-teal-700 bg-teal-50 text-teal-800 font-semibold'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {buf.handle} ({buf.compressionRatioPct}%)
                  </button>
                ))}
              </div>
            )}

            <div className="border border-slate-200 rounded-md divide-y divide-slate-200 min-h-[120px] bg-slate-50/40">
              {ftsHits.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500">
                  Ingest a &gt;4 KB log and click &quot;Search FTS5&quot; to retrieve BM25-ranked snippets without
                  expanding LLM context.
                </div>
              ) : (
                ftsHits.map((hit, idx) => (
                  <div key={`${hit.handle}-${hit.chunkIndex}-${idx}`} className="p-3 text-xs bg-white space-y-1">
                    <div className="flex items-center justify-between font-mono text-[11px] text-slate-500">
                      <span className="text-teal-800 font-semibold">
                        {hit.handle} · {hit.sourceTool} · chunk #{hit.chunkIndex}
                      </span>
                      <span>BM25: {hit.bm25Score}</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-800 whitespace-pre-wrap break-words">
                      {hit.snippet}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      {/* STEP 3 & STEP 4 SIDE-BY-SIDE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* STEP 3: OPENALEX CITATION VELOCITY + ARXIV CODE LINKING */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Step 3 · OpenAlex Citation Velocity + arXiv Code Linking</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Queries free OpenAlex Polite Pool (100k req/day, no API key) + arXiv XML, extracts linked GitHub repos
              from abstracts, and awards bounded Evidence Confidence Boosts (+0 to +18).
            </p>
          </div>

          <form onSubmit={(e) => void handleEnrichAcademic(e)} className="flex items-center gap-2">
            <label htmlFor="openalex-query" className="sr-only">
              OpenAlex and arXiv search topic
            </label>
            <input
              id="openalex-query"
              type="text"
              value={academicQuery}
              onChange={(e) => setAcademicQuery(e.target.value)}
              placeholder="Topic (e.g., Model Context Protocol, SQLite FTS5 agent)..."
              className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
            />
            <button
              type="submit"
              disabled={enrichingAcademic}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{enrichingAcademic ? 'Querying...' : 'Enrich Papers'}</span>
            </button>
          </form>

          {academicErrors.length > 0 && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900">
              {academicErrors.join(' · ')}
            </div>
          )}

          <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-72 overflow-y-auto">
            {overview.academicResearch.enrichments.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                Allowlisted hosts: {overview.academicResearch.allowlistedHosts.join(', ')}. Run a query to fetch
                peer-cited works and extract linked GitHub repositories.
              </div>
            ) : (
              overview.academicResearch.enrichments.slice(0, 8).map((work) => (
                <div key={work.workId} className="p-3 text-xs space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <a
                      href={work.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-slate-900 hover:text-teal-800 inline-flex items-center gap-1"
                    >
                      <span>{work.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                    <span className="font-mono text-[11px] font-semibold text-teal-800 shrink-0">
                      +{work.evidenceConfidenceBoost} boost
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600">
                    {work.publicationYear ?? 'n/a'} · {work.citedByCount} citations ({work.citationsPerYear}/yr)
                    {work.fwci !== null ? ` · FWCI ${work.fwci}` : ''}
                    {work.arxivId ? ` · arXiv:${work.arxivId}` : ''}
                  </div>
                  {work.linkedGithubRepos.length > 0 && (
                    <div className="text-[11px] font-mono text-emerald-800">
                      Linked repos: {work.linkedGithubRepos.join(', ')}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        {/* STEP 4: FROZEN-EVALUATOR CLOUD CONTAINER RAM PROFILER */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-teal-700 shrink-0" />
                <span>Step 4 · Frozen-Evaluator Cloud RAM Profiler (RSIHub)</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Immutable evaluator contract ({overview.frozenProfiler.evaluatorSha256.slice(0, 12)}…) profiles
                candidates in isolated <code className="font-mono">--network=none --read-only --memory=512m</code>{' '}
                containers before staging.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5">
              <ShieldCheck className="w-3 h-3" />
              <span>Frozen v{overview.frozenProfiler.spec.evaluatorVersion}</span>
            </span>
          </div>

          <form onSubmit={(e) => void handleEvaluateRamProfile(e)} className="grid grid-cols-12 gap-2 text-xs">
            <div className="col-span-5">
              <label htmlFor="profile-repo" className="block text-[11px] text-slate-600 mb-0.5">
                Candidate Repo
              </label>
              <input
                id="profile-repo"
                type="text"
                value={profileRepo}
                onChange={(e) => setProfileRepo(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div className="col-span-3">
              <label htmlFor="profile-rss" className="block text-[11px] text-slate-600 mb-0.5">
                Peak RSS (MB)
              </label>
              <input
                id="profile-rss"
                type="number"
                min={1}
                max={2048}
                value={profileRssMb}
                onChange={(e) => setProfileRssMb(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div className="col-span-4 flex items-end">
              <button
                type="submit"
                disabled={evaluatingProfile}
                className="w-full px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
              >
                {evaluatingProfile ? 'Recording...' : 'Evaluate Slot Fit'}
              </button>
            </div>
          </form>

          <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 font-semibold">Candidate</th>
                  <th className="px-3 py-2 font-semibold text-right">Peak RSS</th>
                  <th className="px-3 py-2 font-semibold text-right">Cold Start</th>
                  <th className="px-3 py-2 font-semibold text-right">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {overview.frozenProfiler.profiles.slice(0, 6).map((p) => (
                  <tr key={p.candidateId}>
                    <td className="px-3 py-2 font-mono text-slate-900">{p.repo}</td>
                    <td className="px-3 py-2 font-mono tabular-nums text-right">{p.peakRssMb} MB</td>
                    <td className="px-3 py-2 font-mono tabular-nums text-right">{p.coldStartMs} ms</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-right font-semibold">
                      <span
                        className={
                          p.verdict === 'FITS_8GB_SLOT'
                            ? 'text-emerald-800'
                            : p.verdict === 'TIGHT_STAGE_ONLY'
                              ? 'text-amber-800'
                              : 'text-rose-800'
                        }
                      >
                        {p.verdict}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            CLI: npx tsx scripts/cloud-ram-profiler.ts --candidate={profileRepo} --image={profileImage}
          </div>
        </section>
      </div>

      {/* STEP 5: DETERMINISTIC SKILL CRYSTALLIZER */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Code2 className="w-4 h-4 text-teal-700 shrink-0" />
            <span>Step 5 · Deterministic Skill Crystallizer (Zero-LLM Replay + Test Gate)</span>
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Converts verified multi-step MCP call traces into deterministic TypeScript or Python scripts with built-in
            test gates and SHA-256 integrity hashes. Rejects failed steps, leaked secrets, and shell-injection patterns.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={(e) => void handleCrystallizeSkill(e)} className="lg:col-span-5 space-y-3 text-xs">
            <div>
              <label htmlFor="crystallize-name" className="block font-medium text-slate-700 mb-1">
                Crystallized Skill Name
              </label>
              <input
                id="crystallize-name"
                type="text"
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="crystallize-desc" className="block font-medium text-slate-700 mb-1">
                Workflow Description
              </label>
              <input
                id="crystallize-desc"
                type="text"
                value={skillDesc}
                onChange={(e) => setSkillDesc(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900"
              />
            </div>
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <label htmlFor="crystallize-lang" className="block font-medium text-slate-700 mb-1">
                  Target Runtime
                </label>
                <select
                  id="crystallize-lang"
                  value={skillLang}
                  onChange={(e) => setSkillLang(e.target.value === 'python' ? 'python' : 'typescript')}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900"
                >
                  <option value="typescript">TypeScript (Node 22 + node:test gate)</option>
                  <option value="python">Python 3 (unittest gate)</option>
                </select>
              </div>
              <div className="pt-5">
                <button
                  type="submit"
                  disabled={crystallizing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>{crystallizing ? 'Crystallizing...' : 'Crystallize 3-Step Trace'}</span>
                </button>
              </div>
            </div>

            <div className="border border-slate-200 rounded-md divide-y divide-slate-200">
              {overview.crystallizer.skills.map((skill) => (
                <button
                  key={skill.skillId}
                  type="button"
                  onClick={() => setSelectedSkillId(skill.skillId)}
                  className={`w-full text-left p-3 transition-colors ${
                    selectedSkill?.skillId === skill.skillId ? 'bg-teal-50' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{skill.name}</span>
                    <span className="font-mono text-[11px] text-teal-800">0 LLM tok</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                    {skill.language} · {skill.stepCount} steps · saves ~{skill.estimatedTokensSavedPerRun} tok/run ·{' '}
                    {skill.scriptSha256.slice(0, 10)}…
                  </div>
                </button>
              ))}
            </div>
          </form>

          <div className="lg:col-span-7 space-y-2.5 text-xs">
            {selectedSkill ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900">
                    Generated Deterministic Script · <span className="font-mono text-teal-800">{selectedSkill.slug}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    SHA-256: {selectedSkill.scriptSha256.slice(0, 18)}…
                  </div>
                </div>
                <pre className="p-3 bg-slate-900 text-slate-100 rounded-md text-[11px] font-mono overflow-x-auto max-h-60">
                  {selectedSkill.scriptCode}
                </pre>
                <div className="font-semibold text-slate-800">Generated Test Gate</div>
                <pre className="p-3 bg-slate-50 border border-slate-200 text-slate-800 rounded-md text-[11px] font-mono overflow-x-auto max-h-40">
                  {selectedSkill.testGateCode}
                </pre>
              </>
            ) : (
              <div className="p-6 text-center text-slate-500 border border-dashed border-slate-200 rounded-md">
                Crystallize a verified 3-step tool sequence to generate a zero-LLM script and test gate.
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
