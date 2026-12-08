import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  FolderSync,
  KeyRound,
  Moon,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { api, type OverviewResponse } from '../api';
import { VERDICT_ORDER } from '../lib/capabilityTree';
import { EfficiencyUpgradePanel } from './EfficiencyUpgradePanel';
import { HostSyncModal } from './HostSyncModal';
import { MiniLiveTreeSvg } from './LiveCapabilityTreeSvg';
import type { NavTab } from './Sidebar';
import { BRANCH_LABELS, VERDICT_BAR_CLASS, VERDICT_LABELS, VERDICT_TEXT_CLASS } from './verdictStyles';

interface MissionControlViewProps {
  data: OverviewResponse;
  busyAction: string | null;
  onTogglePlanGate: (patch: { active?: boolean; approved?: boolean }) => Promise<void>;
  onSwitchProfile: (profile: string) => Promise<void>;
  onRunAutoGraft: () => Promise<void>;
  onVerifyDrift: () => Promise<void>;
  onReapproveDrift: (server: string) => Promise<void>;
  onHibernateIdle: (opts?: { idleMinutes?: number; name?: string }) => Promise<void>;
  onPruneUnneededKeys: () => Promise<void>;
  onRollbackReceipt: (receiptId: string) => Promise<void>;
  onMaskSecrets: () => Promise<void>;
  onEvalSkill: (slug: string) => Promise<void>;
  onPruneCapability: (id: string) => Promise<void>;
  onRunRecipe: (
    id: string,
    approvedGate?: boolean,
  ) => Promise<{
    recipe: { id: string; title: string };
    pausedAtGate: string | null;
    executedSteps: Array<{ label: string; status: 'completed' | 'paused_for_gate' }>;
  } | null>;
  onSweepBranch: (branchQuery: string) => void;
  onOpenAutoDiscover: () => void;
  onNavigate: (tab: NavTab) => void;
}

const PROFILE_META: Record<string, { label: string; purpose: string }> = {
  'zero-key': { label: 'Zero-Key Lean', purpose: 'Strictly zero API keys (local git + context7)' },
  core: { label: 'Core', purpose: 'Low-RAM daily coding baseline' },
  'ui-21st': { label: 'UI + 21st', purpose: 'Frontend work with context7 docs' },
  'web-research': { label: 'Web Research', purpose: 'Adds web-search and api-anything' },
  'swarm-ruflo': { label: 'Swarm RuFlo', purpose: 'Multi-agent swarm (cap-checked)' },
};

const DEFAULT_CODE_MODE_SCRIPT = `const servers = mcp.listServers();
const remote = servers.filter((s) => s.transport === 'remote');
const totalMb = servers.reduce((acc, s) => acc + (s.ramEstimateMb || 0), 0);
return {
  activeServers: servers.length,
  remoteHttpsCount: remote.length,
  estimatedRamMb: totalMb,
  names: servers.map((s) => s.name),
};`;

export function MissionControlView({
  data,
  busyAction,
  onTogglePlanGate,
  onSwitchProfile,
  onRunAutoGraft,
  onVerifyDrift,
  onReapproveDrift,
  onHibernateIdle,
  onPruneUnneededKeys,
  onRollbackReceipt,
  onMaskSecrets,
  onEvalSkill,
  onPruneCapability,
  onRunRecipe,
  onSweepBranch,
  onOpenAutoDiscover,
  onNavigate,
}: MissionControlViewProps) {
  const [hostSyncOpen, setHostSyncOpen] = useState(false);
  const [codeScript, setCodeScript] = useState(DEFAULT_CODE_MODE_SCRIPT);
  const [codeRunning, setCodeRunning] = useState(false);
  const [codeOutput, setCodeOutput] = useState<{
    ok: boolean;
    summary: string;
    estimatedTokensSaved: number;
    durationMs: number;
    error?: string;
  } | null>(null);
  const [pausedRecipeGates, setPausedRecipeGates] = useState<Record<string, string>>({});

  const { tree, runtimeState, receipts, mcpProfiles } = data;
  const totalNodes = Math.max(1, tree.nodes.length);
  const activeServers = Object.entries(runtimeState.mcpServers);
  const stdioCount = activeServers.filter(([, cfg]) => cfg.type === 'stdio').length;
  const activeRamMb = activeServers.reduce((sum, [, cfg]) => sum + (cfg.ramEstimateMb || 0), 0);

  const driftLockedServers = Object.entries(runtimeState.mcpServersDisabled).filter(
    ([, cfg]) => cfg.lockStatus === 'drift_locked',
  );

  const autoGraftNodes = tree.nodes.filter((n) => n.verdict === 'AUTO_GRAFT');
  const topStagedNodes = tree.nodes.filter((n) => n.verdict === 'STAGE_ON_DEMAND').slice(0, 5);
  const telemetryItems = Object.values(data.telemetry?.items ?? {});
  const staleSet = new Set(data.staleIds ?? []);
  const coverageMap = data.coverageMap ?? [];
  const recipes = data.recipes ?? [];
  const shadowAudit = data.shadowMcpAudit;
  const vaultRefs = data.vaultRefs ?? [];
  const secretsClean = data.secretsAudit?.secretsClean ?? true;
  const flaggedSecretPaths = data.secretsAudit?.flaggedPaths ?? [];

  async function handleRunCodeSandbox() {
    setCodeRunning(true);
    try {
      const res = await api.runCodeMode(codeScript);
      setCodeOutput({
        ok: res.ok,
        summary: res.summary,
        estimatedTokensSaved: res.estimatedTokensSaved,
        durationMs: res.durationMs,
        error: res.error,
      });
    } catch (err) {
      setCodeOutput({
        ok: false,
        summary: '',
        estimatedTokensSaved: 0,
        durationMs: 0,
        error: err instanceof Error ? err.message : 'Sandbox execution failed',
      });
    } finally {
      setCodeRunning(false);
    }
  }

  async function handleTriggerRecipe(id: string, approvedGate: boolean) {
    const res = await onRunRecipe(id, approvedGate);
    if (!res) return;
    if (res.pausedAtGate) {
      setPausedRecipeGates((prev) => ({ ...prev, [id]: res.pausedAtGate! }));
    } else {
      setPausedRecipeGates((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Section Header Bar with Windows Host Sync Bridge trigger */}
      <section className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-slate-900">Host Envelope</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {tree.env.total_ram_gb} GB RAM ({data.mcpStatus.system.freeMemGb} GB live free)
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{tree.env.vram_gb} GB MX130 VRAM</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className={secretsClean ? 'text-emerald-700 font-medium' : 'text-amber-700 font-semibold'}>
            {secretsClean ? 'Secrets Clean (vault://)' : `${flaggedSecretPaths.length} unmasked secret(s)`}
          </span>
          {data.sqliteCache && (
            <>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-500">
                Cache: {data.sqliteCache.entries} ({data.sqliteCache.backend})
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!secretsClean && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onMaskSecrets}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Mask Now</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setHostSyncOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderSync className="w-3.5 h-3.5" />
            <span>Sync to Host</span>
          </button>
        </div>
      </section>

      {/* Top 4-column flat metric strip */}
      <section
        aria-label="Capability summary metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Live Capabilities</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {tree.counts.ALREADY_LIVE}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {tree.env.installed_plugins_count} plugins · {tree.env.installed_skills_count} skills
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Auto-Graft Ready</div>
          <div className="mt-1.5 text-2xl font-bold text-teal-700 font-mono tabular-nums">
            {tree.counts.AUTO_GRAFT}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Zero-RAM safe skills &amp; remote MCPs
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Staged on Demand</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {tree.counts.STAGE_ON_DEMAND}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Held to protect {tree.env.total_ram_gb} GB host RAM
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Active Stdio MCPs</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {stdioCount} / 5
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            ~{activeRamMb} MB estimated MCP RAM
          </div>
        </div>
      </section>

      {/* Live SVG Capability Tree Preview + API Key Necessity Guard */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7">
          <MiniLiveTreeSvg tree={tree} onOpenFullTree={() => onNavigate('tree')} />
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  API Key Necessity Guard
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Keep skills and MCP servers zero-key by default; allow external API keys only when strictly necessary.
                </p>
              </div>
              <KeyRound className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            </div>

            {data.apiKeyAudit && (
              <>
                <div className="grid grid-cols-3 gap-2 text-xs border-y border-slate-100 py-3">
                  <div>
                    <div className="text-slate-500">Zero Key</div>
                    <div className="font-mono tabular-nums text-base font-bold text-emerald-700">
                      {data.apiKeyAudit.zeroKeyCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Necessary</div>
                    <div className="font-mono tabular-nums text-base font-bold text-teal-700">
                      {data.apiKeyAudit.necessaryKeyCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Unneeded</div>
                    <div className="font-mono tabular-nums text-base font-bold text-rose-700">
                      {data.apiKeyAudit.unnecessaryKeyCount}
                    </div>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="font-medium text-slate-700">Active MCP Key Posture</div>
                  {data.apiKeyAudit.activeMcpRows.length === 0 ? (
                    <p className="text-slate-500">
                      Zero active MCP servers running — 0 unneeded keys, 0 MB RAM.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {data.apiKeyAudit.activeMcpRows.map((row) => (
                        <li
                          key={row.serverName}
                          className="py-1.5 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-medium text-slate-900">
                              {row.serverName}
                              {row.keyEnvHint && (
                                <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                                  vault://{row.keyEnvHint}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {row.zeroKeyAlternative || row.reason}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                              row.policy === 'unnecessary_key'
                                ? 'text-rose-700'
                                : row.policy === 'necessary_key'
                                  ? 'text-teal-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {row.label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={
                busyAction !== null ||
                (data.apiKeyAudit?.activeUnnecessaryServers.length ?? 0) === 0
              }
              onClick={() => void onPruneUnneededKeys()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                Hibernate Unneeded Key MCPs ({data.apiKeyAudit?.activeUnnecessaryServers.length ?? 0})
              </span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null || runtimeState.activeProfile === 'zero-key'}
              onClick={() => void onSwitchProfile('zero-key')}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              Switch to Zero-Key Lean
            </button>
          </div>
        </div>
      </section>

      {/* Sprout-OS 2.0 Efficiency & Runtime Guard Engines */}
      {data.efficiencyReport && <EfficiencyUpgradePanel report={data.efficiencyReport} />}

      {/* Two-column operational grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: MCP Profile Switcher, Drift Verify, Sleep Idle & Plan Gate */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Zero-RAM MCP Profile Switcher
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Switch active MCP presets while capping local stdio servers at 5 max and verifying remote tool hashes.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={onVerifyDrift}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                  <span>{busyAction === 'verify-drift' ? 'Probing...' : 'Verify Drift'}</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || stdioCount === 0}
                  onClick={() => void onHibernateIdle({ idleMinutes: 15 })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Moon className="w-3.5 h-3.5 text-slate-600" />
                  <span>Sleep Idle &gt;15m</span>
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg" role="group" aria-label="MCP profile presets">
              {Object.keys(mcpProfiles).map((profileKey) => {
                const isActive = runtimeState.activeProfile === profileKey;
                const meta = PROFILE_META[profileKey] ?? { label: profileKey, purpose: '' };
                return (
                  <button
                    key={profileKey}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => onSwitchProfile(profileKey)}
                    className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>

            {driftLockedServers.length > 0 && (
              <div role="alert" className="mt-4 p-3.5 bg-rose-50 border border-rose-200 rounded-md space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-rose-900">
                  <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />
                  <span>Tool Hash Drift Locked ({driftLockedServers.length}) — Deny-by-Default</span>
                </div>
                {driftLockedServers.map(([srvName, cfg]) => {
                  const lockedReceipt = receipts.find(
                    (r) => r.status === 'drift_locked' && r.receipt_id.includes(srvName),
                  );
                  return (
                    <div key={srvName} className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-rose-200/70">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-rose-900">{srvName}</span>
                        {cfg.lockedTools && cfg.lockedTools.length > 0 && (
                          <span className="text-rose-800 ml-2 font-mono">
                            drifted: {cfg.lockedTools.join(', ')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void onReapproveDrift(srvName)}
                          className="px-2.5 py-1 text-xs font-medium rounded bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
                        >
                          Re-Approve
                        </button>
                        {lockedReceipt && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void onRollbackReceipt(lockedReceipt.receipt_id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-rose-300 bg-white text-rose-800 hover:bg-rose-50 whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Rollback</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Server</th>
                    <th className="py-2 px-3 font-medium">Transport</th>
                    <th className="py-2 px-3 font-medium">Pin Status</th>
                    <th className="py-2 pl-3 font-medium text-right">Est. RAM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeServers.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-4 text-slate-500">
                        All local stdio servers are currently hibernated (0 MB RAM). Switch a profile above to re-enable.
                      </td>
                    </tr>
                  ) : (
                    activeServers.map(([name, cfg]) => (
                      <tr key={name} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3">
                          <div className="font-mono font-medium text-slate-900">{name}</div>
                          <div className="font-mono text-[11px] text-slate-500 truncate max-w-[220px]">
                            {cfg.serverUrl || `${cfg.command ?? ''} ${(cfg.args ?? []).join(' ')}`}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {cfg.type === 'remote' ? 'Remote HTTPS' : 'Local stdio'}
                        </td>
                        <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                          <span
                            className={
                              cfg.lockStatus === 'drift_locked'
                                ? 'text-rose-700 font-semibold'
                                : cfg.lockStatus === 'probe_unverified'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }
                          >
                            {cfg.lockStatus || (cfg.type === 'remote' ? 'verified' : 'local-cap')}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {cfg.ramEstimateMb} MB
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                {runtimeState.planGate.active ? (
                  <ShieldCheck className="w-4 h-4 text-teal-700" />
                ) : (
                  <ShieldOff className="w-4 h-4 text-slate-400" />
                )}
                <span>Plan Gate Guard</span>
              </div>
              <p className="text-xs text-slate-500">
                Status:{' '}
                <strong className="text-slate-800">
                  {runtimeState.planGate.active
                    ? runtimeState.planGate.approved
                      ? 'Active · Approved'
                      : 'Active · Locked'
                    : 'Off'}
                </strong>{' '}
                · Plan file: <span className="font-mono">{runtimeState.planGate.plan_file || 'none'}</span>
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  onTogglePlanGate({ active: !runtimeState.planGate.active })
                }
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                {runtimeState.planGate.active ? 'Disable Plan Gate' : 'Enable Plan Gate'}
              </button>
              {runtimeState.planGate.active && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    onTogglePlanGate({ approved: !runtimeState.planGate.approved })
                  }
                  className="px-3.5 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {runtimeState.planGate.approved ? 'Revoke Approval' : 'Approve Plan'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Verdict Breakdown & Action Queue */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          <div className="p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Capability Tree Verdicts
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('tree')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
              >
                <span>Inspect tree</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {VERDICT_ORDER.map((verdict) => {
                const count = tree.counts[verdict] ?? 0;
                const pct = Math.round((count / totalNodes) * 100);
                return (
                  <div key={verdict} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className={`font-medium ${VERDICT_TEXT_CLASS[verdict]}`}>
                        {VERDICT_LABELS[verdict]}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${VERDICT_BAR_CLASS[verdict]}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Guarded Auto-Growth Queue
              </h3>
              <button
                type="button"
                disabled={busyAction !== null || autoGraftNodes.length === 0}
                onClick={onRunAutoGraft}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'grow' ? 'animate-spin' : ''}`} />
                <span>Run Auto-Graft ({autoGraftNodes.length})</span>
              </button>
            </div>

            {autoGraftNodes.length > 0 ? (
              <ul className="divide-y divide-slate-100 text-xs">
                {autoGraftNodes.map((node) => (
                  <li key={node.canonical_id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{node.name}</div>
                      <div className="text-slate-500">
                        {node.branch} · {node.integration_type} · {node.ram_footprint_mb} MB
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-teal-700 shrink-0">
                      {node.total_score}/100
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">
                All eligible zero-RAM candidates are currently live. Run an automated Fresh + Evergreen GitHub sweep to discover new repos.
              </p>
            )}

            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onOpenAutoDiscover}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Auto-Discover GitHub Repos</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Capability Coverage Map & Vault / Shadow MCP Audit */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Capability Coverage Map</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Identifies blind-spot branches with zero active tools so discovery sweeps target real gaps.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {coverageMap.filter((c) => c.blindSpot).length} blind spot(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Branch</th>
                  <th className="py-2 px-2 font-medium text-right">Live</th>
                  <th className="py-2 px-2 font-medium text-right">Auto-Graft</th>
                  <th className="py-2 px-2 font-medium text-right">Staged</th>
                  <th className="py-2 pl-3 font-medium text-right">Status / Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {coverageMap.map((cell) => (
                  <tr key={cell.branch} className="hover:bg-slate-50/70">
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      {BRANCH_LABELS[cell.branch] || cell.branch}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {cell.liveCount}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-teal-700">
                      {cell.autoGraftCount}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-700">
                      {cell.stagedCount}
                    </td>
                    <td className="py-2 pl-3 text-right whitespace-nowrap">
                      {cell.blindSpot ? (
                        <button
                          type="button"
                          onClick={() => onSweepBranch(cell.suggestedSweepQuery || cell.branch.replace('_', ' '))}
                          className="text-xs font-medium text-amber-800 hover:underline"
                        >
                          Blind Spot · Sweep Gap
                        </button>
                      ) : (
                        <span className="text-slate-500">Covered</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Vault Broker &amp; Shadow MCP Audit
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Secret-free <span className="font-mono">vault://</span> resolution and unregistered host MCP detection.
              </p>
            </div>
            <span className="text-xs font-mono text-emerald-700 font-medium">
              {vaultRefs.length} vault ref(s)
            </span>
          </div>

          <div className="text-xs space-y-1.5 border-t border-slate-100 pt-3">
            <div className="font-medium text-slate-700">Referenced Vault Keys</div>
            {vaultRefs.length === 0 ? (
              <p className="text-slate-500">No vault:// placeholders needed for current active MCP servers.</p>
            ) : (
              <div className="font-mono text-slate-800 break-all">
                {vaultRefs
                  .map((ref) =>
                    typeof ref === 'string'
                      ? ref
                      : `${ref.vaultUri} (${ref.source === 'process.env' ? 'env set' : 'DPAPI / unset'})`,
                  )
                  .join(' · ')}
              </div>
            )}
          </div>

          {shadowAudit && (
            <div className="text-xs space-y-1.5 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-700">Host Config Audit</span>
                <span
                  className={
                    shadowAudit.unregisteredServers.length > 0
                      ? 'font-semibold text-amber-700'
                      : 'text-emerald-700 font-medium'
                  }
                >
                  {shadowAudit.unregisteredServers.length > 0
                    ? `${shadowAudit.unregisteredServers.length} shadow MCP(s)`
                    : 'No shadow MCPs'}
                </span>
              </div>
              <p className="text-slate-600">
                {shadowAudit.hostConfigFound
                  ? `Audited ${shadowAudit.hostConfigPath} · ${shadowAudit.syncedServersCount} synced server(s).`
                  : `Host config not mounted in web sandbox (${shadowAudit.hostConfigPath}) · ${shadowAudit.syncedServersCount} workspace server(s) tracked.`}
              </p>
              {shadowAudit.unregisteredServers.length > 0 && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-amber-900 font-mono flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Unregistered:{' '}
                    {shadowAudit.unregisteredServers
                      .map((srv) => `${srv.name} (${srv.transport})`)
                      .join(', ')}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Usage Telemetry / A/B Skill Evals / 30d Prune + Code Mode Sandbox */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Usage Telemetry, A/B Evals &amp; 30-Day Prune
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Evaluate skill trigger quality and prune capabilities unused for 30+ days.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {staleSet.size} stale
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-2 font-medium">Capability</th>
                  <th className="py-2 px-2 font-medium text-right">Calls</th>
                  <th className="py-2 px-2 font-medium">Last Used</th>
                  <th className="py-2 pl-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {telemetryItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-3 text-slate-500">
                      No telemetry records yet.
                    </td>
                  </tr>
                ) : (
                  telemetryItems.slice(0, 8).map((item) => {
                    const key = `${item.kind}:${item.id}`;
                    const isStale = staleSet.has(key);
                    return (
                      <tr key={key} className="hover:bg-slate-50/70">
                        <td className="py-2 pr-2">
                          <div className="font-mono font-medium text-slate-900">
                            {item.id}
                            <span className="ml-1.5 text-slate-400 font-normal">{item.kind}</span>
                          </div>
                          {item.ab_eval && (
                            <div className="text-[11px] text-teal-800 font-mono">
                              A/B: {item.ab_eval.pass_rate_with_skill}% vs {item.ab_eval.pass_rate_without_skill}% ({item.ab_eval.delta_pct >= 0 ? '+' : ''}{item.ab_eval.delta_pct}%)
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                          {item.invocations}
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums whitespace-nowrap">
                          <span className={isStale ? 'text-amber-700 font-semibold' : 'text-slate-600'}>
                            {item.last_used_at}
                            {isStale ? ' · stale' : ''}
                          </span>
                        </td>
                        <td className="py-2 pl-2 text-right whitespace-nowrap space-x-1.5">
                          {item.kind === 'skill' && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void onEvalSkill(item.id)}
                              className="px-2 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                            >
                              A/B Eval
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void onPruneCapability(key)}
                            aria-label={`Prune ${item.id}`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Prune</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Code Mode Sandbox Runner */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-teal-700" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Programmatic Tool Calling (Code Mode)
                </h2>
                <p className="text-xs text-slate-500">
                  Filter MCP outputs inside a zero-RAM sandbox and return compact summaries only.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={codeRunning}
              onClick={() => void handleRunCodeSandbox()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{codeRunning ? 'Running...' : 'Run Sandbox'}</span>
            </button>
          </div>

          <label htmlFor="code-mode-script" className="sr-only">
            Code Mode filtering script
          </label>
          <textarea
            id="code-mode-script"
            rows={5}
            value={codeScript}
            onChange={(e) => setCodeScript(e.target.value)}
            className="w-full p-2.5 text-xs font-mono border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
          />

          {codeOutput && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                <span className={codeOutput.ok ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                  {codeOutput.ok ? 'Sandbox OK' : 'Sandbox Error'}
                </span>
                <span className="text-slate-500">
                  {codeOutput.durationMs} ms · ~{codeOutput.estimatedTokensSaved} prompt tokens saved
                </span>
              </div>
              <pre className="p-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono text-slate-800 overflow-x-auto max-h-40">
                {codeOutput.ok ? codeOutput.summary : codeOutput.error}
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* Composable Macro Recipes */}
      {recipes.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Composable Macro Recipes
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Multi-step MCP + skill chains stored in <span className="font-mono">docs/discovery/recipes/</span> with explicit human approval gates.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {recipes.length} recipe(s)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recipes.map((recipe) => {
              const pausedGate = pausedRecipeGates[recipe.id];
              return (
                <div
                  key={recipe.id}
                  className="border border-slate-200 rounded-md p-4 space-y-2.5 bg-slate-50/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{recipe.title}</div>
                      <p className="text-xs text-slate-600 mt-0.5">{recipe.description}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTriggerRecipe(recipe.id, false)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3" />
                      <span>Run Recipe</span>
                    </button>
                  </div>

                  <ol className="space-y-1 text-xs text-slate-700 list-decimal list-inside">
                    {recipe.steps.map((step, idx) => (
                      <li key={idx} className="font-mono text-[11px]">
                        <span>{step.label}</span>
                        {step.requiresHumanGate && (
                          <span className="ml-1.5 font-sans font-semibold text-amber-800">
                            · human gate
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>

                  {pausedGate && (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-amber-900">
                        Paused at gate: <strong>{pausedGate}</strong>
                      </span>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleTriggerRecipe(recipe.id, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Approve Gate &amp; Complete</span>
                      </button>
                    </div>
                  )}

                  {recipe.lastRunAt && (
                    <div className="text-[11px] font-mono text-slate-500">
                      Last completed: {recipe.lastRunAt}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Priority Staged Candidates & Recent Receipts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Top Staged Capabilities (Approve On Demand)
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('tree')}
              className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
            >
              Manage all staged
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Capability</th>
                  <th className="py-2 px-3 font-medium">Type</th>
                  <th className="py-2 px-3 font-medium text-right">RAM</th>
                  <th className="py-2 pl-3 font-medium text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topStagedNodes.map((node) => (
                  <tr key={node.canonical_id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-slate-900">{node.name}</div>
                      <div className="text-slate-500">{node.branch} · {node.license}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">{node.integration_type}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {node.ram_footprint_mb} MB
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {node.total_score}/100
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-slate-900">Recent Graft Receipts</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {receipts.length} logged
            </span>
          </div>
          {receipts.length === 0 ? (
            <p className="text-xs text-slate-500">No graft receipts found in docs/discovery/receipts.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs">
              {receipts.slice(0, 6).map((rec) => (
                <li key={rec.receipt_id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono font-medium text-slate-900 truncate">
                      {rec.canonical_id}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {rec.action} · {rec.timestamp}
                    </div>
                  </div>
                  <span
                    className={`font-medium shrink-0 ${
                      rec.status === 'rolled_back' || rec.status === 'drift_locked'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {rec.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <HostSyncModal
        open={hostSyncOpen}
        onClose={() => setHostSyncOpen(false)}
        onMaskSecrets={onMaskSecrets}
        busyAction={busyAction}
      />
    </div>
  );
}
