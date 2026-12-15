import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Database,
  GitBranch,
  GitMerge,
  RefreshCw,
  Search,
  Sparkles,
  Target,
} from 'lucide-react';
import { api, type MendelOverviewResponse } from '../api';
import type {
  HybridMemoryDocument,
  SupportedCliAgent,
} from '../lib/mendelSwarmEngine';

const CLI_AGENT_OPTIONS: ReadonlyArray<{ id: SupportedCliAgent; label: string }> = [
  { id: 'antigravity', label: 'Google Antigravity' },
  { id: 'claude_code', label: 'Claude Code' },
  { id: 'codex', label: 'OpenAI Codex' },
  { id: 'opencode', label: 'OpenCode CLI' },
  { id: 'ollama_local', label: 'Local Ollama' },
];

const MEMORY_SOURCE_KINDS: ReadonlyArray<{ id: HybridMemoryDocument['sourceKind']; label: string }> = [
  { id: 'code', label: 'Code' },
  { id: 'rule', label: 'Rule' },
  { id: 'log', label: 'Log' },
  { id: 'jsonl', label: 'JSONL' },
  { id: 'pdf_note', label: 'PDF Note' },
];

export function MendelSwarmPanel() {
  const [overview, setOverview] = useState<MendelOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Pillar 1: Mendel cross-lineage & Bradley-Terry filter controls
  const [parentAId, setParentAId] = useState<string>('champ-ultralite-guard');
  const [parentBId, setParentBId] = useState<string>('champ-resilient-reconciler');
  const [variantCount, setVariantCount] = useState<number>(8);
  const [topKFinalists, setTopKFinalists] = useState<number>(2);
  const [ramBudgetMb, setRamBudgetMb] = useState<number>(250);

  // Pillar 2: ActiveSaddler safety-gate rollback co-evolution trigger
  const [rollbackScenario, setRollbackScenario] = useState<'auto_rollback' | 'degrade' | 'deny'>('auto_rollback');

  // Pillar 4: Cross-CLI Blackboard handoff inputs
  const [targetCli, setTargetCli] = useState<SupportedCliAgent>('claude_code');
  const [worktreeBranch, setWorktreeBranch] = useState('sprout-evo/mendel-7.0-continuum');
  const [newAgendaTitle, setNewAgendaTitle] = useState('');
  const [newAgendaPriority, setNewAgendaPriority] = useState<'P0' | 'P1' | 'P2'>('P1');

  // Pillar 5: Hybrid BM25 + Vector RRF Memory inputs
  const [memoryQuery, setMemoryQuery] = useState('MX130 kv cache rollback wasm');
  const [docSourceKind, setDocSourceKind] = useState<HybridMemoryDocument['sourceKind']>('rule');
  const [docTitle, setDocTitle] = useState('');
  const [docBody, setDocBody] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getMendelOverview();
      setOverview(data);
      setWorktreeBranch(data.state.blackboard.worktreeBranch);
      const latest = data.state.mendelRuns[0];
      if (latest) {
        setParentAId(latest.parentA.id);
        setParentBId(latest.parentB.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Sprout-OS 7.0 Mendel & Swarm Continuum.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleRunMendel() {
    if (parentAId === parentBId) {
      setError('Choose two different parent lineages for Mendel cross-lineage hybridization.');
      return;
    }
    setBusyAction('mendel');
    setError(null);
    try {
      const res = await api.runMendelHybridize({
        parentAId,
        parentBId,
        variantCount,
        topKFinalists,
        ramBudgetMb,
      });
      setOverview(res.overview);
      setStatusMsg(res.run.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mendel hybridization failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSynthesizeChallenge(armId?: string) {
    setBusyAction(armId ? `synth-${armId}` : 'synth');
    setError(null);
    try {
      const res = await api.synthesizeMendelChallenge(armId ? { armId } : {});
      setOverview(res.overview);
      setStatusMsg(
        `ActiveSaddler UCB1 picked '${res.selectedArm.failureSignature}' -> synthesized ${res.challenge.difficulty} test '${res.challenge.testTitle}'.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ActiveSaddler challenge synthesis failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTriggerSafetyRollback() {
    setBusyAction('rollback-trigger');
    setError(null);
    try {
      const res = await api.triggerMendelSafetyRollback({ scenario: rollbackScenario });
      setOverview(res.overview);
      setStatusMsg(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Safety-gate rollback curriculum trigger failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyChallenge(challengeId: string, passed: boolean) {
    setBusyAction(`verify-${challengeId}-${passed ? 'pass' : 'fail'}`);
    setError(null);
    try {
      const res = await api.verifyMendelChallenge({ challengeId, passed });
      setOverview(res.overview);
      setStatusMsg(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Curriculum challenge verification failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDualSpeedExplore() {
    setBusyAction('explore');
    setError(null);
    try {
      const res = await api.runMendelDualSpeedExplore({ domain: 'cross_cli_swarm_memory' });
      setOverview(res.overview);
      setStatusMsg(res.pass.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'RSIAgent dual-speed exploration failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEvolveRule(simulateBloatedRegression = false, ruleId?: string) {
    setBusyAction(simulateBloatedRegression ? 'rule-bloat' : ruleId ? `rule-${ruleId}` : 'rule-evolve');
    setError(null);
    try {
      const res = await api.evolveMendelRule({ ruleId, simulateBloatedRegression });
      setOverview(res.overview);
      setStatusMsg(res.event.reason);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'RuleEvolve mutation failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleHandoff(e: FormEvent) {
    e.preventDefault();
    setBusyAction('handoff');
    setError(null);
    try {
      const res = await api.handoffMendelBlackboard({
        toCli: targetCli,
        worktreeBranch: worktreeBranch.trim() || undefined,
        newAgendaTitle: newAgendaTitle.trim() || undefined,
        newAgendaPriority,
      });
      setOverview(res.overview);
      setNewAgendaTitle('');
      setStatusMsg(
        `Blackboard handoff ${res.receipt.fromCli} -> ${res.receipt.toCli} on '${res.receipt.worktreeBranch}' (${res.receipt.reExplanationTokensSaved} re-explanation tokens saved, lease ${res.receipt.leaseSha256.slice(0, 12)}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cross-CLI blackboard handoff failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSearchMemory(e: FormEvent) {
    e.preventDefault();
    const q = memoryQuery.trim();
    if (!q) return;
    setBusyAction('mem-search');
    setError(null);
    try {
      const res = await api.searchMendelHybridMemory({ query: q, limit: 5 });
      setOverview(res.overview);
      setStatusMsg(
        `Hybrid BM25 + Vector RRF matched ${res.result.hits.length}/${res.result.totalIndexedDocs} docs in ${res.result.latencyUs} µs (${res.result.estimatedIndexRamKb} KB RAM).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hybrid memory search failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleIndexMemory(e: FormEvent) {
    e.preventDefault();
    if (!docTitle.trim() || !docBody.trim()) {
      setError('Enter both a title and snippet body to index into Hybrid Memory.');
      return;
    }
    setBusyAction('mem-index');
    setError(null);
    try {
      const res = await api.indexMendelHybridMemory({
        sourceKind: docSourceKind,
        title: docTitle.trim(),
        body: docBody.trim(),
      });
      setOverview(res.overview);
      setMemoryQuery(res.doc.title);
      setDocTitle('');
      setDocBody('');
      setStatusMsg(
        `Indexed '${res.doc.title}' (${res.doc.sourceKind}) into local BM25 + Vector RRF memory with automatic secret scrubbing.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hybrid memory indexing failed.');
    } finally {
      setBusyAction(null);
    }
  }

  if (loading && !overview) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
        Loading Sprout-OS 7.0 — Mendel &amp; Swarm Continuum...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 text-xs text-rose-800 space-y-2">
        <div>{error || 'Unable to load Sprout-OS 7.0 Mendel & Swarm Continuum.'}</div>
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

  const { state } = overview;
  const latestMendel = state.mendelRuns[0] ?? null;
  const latestRsi = state.rsiDualSpeedPasses[0] ?? null;
  const totalRuleTokens = state.codingRules.reduce((acc, r) => acc + r.tokenCost, 0);
  const avgRulePass =
    state.codingRules.length > 0
      ? (state.codingRules.reduce((acc, r) => acc + r.passRatePct, 0) / state.codingRules.length).toFixed(1)
      : '0.0';
  const memSearch = state.lastMemorySearch;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex-1 min-w-[260px]">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <GitMerge className="w-4 h-4 text-teal-700 shrink-0" />
            <span>Sprout-OS 7.0 · Mendel &amp; Swarm Continuum</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Cross-lineage Mendel Gödel Machine with Bradley-Terry pairwise judging, ActiveSaddler failure-bandit
            curriculum, RuleEvolve self-pruning coding rules, zero-re-explanation Cross-CLI Blackboard worktree
            handoff, and sub-millisecond Hybrid BM25 + Vector RRF memory (&lt;5 MB RAM, 0 human approval bottlenecks).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Mendel State</span>
        </button>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Mendel MGM + BT Judge</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {latestMendel ? `${latestMendel.ciComputeSavedPct}% CI saved` : 'Ready'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {latestMendel
              ? `Top-${latestMendel.finalistsCount} of ${latestMendel.totalVariantsGenerated} · ${latestMendel.pairwiseMatchesEvaluated} BT duels`
              : 'Cross-lineage reaction norms'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">ActiveSaddler &amp; RSIAgent</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {state.failureBanditArms.length} arms · {state.synthesizedChallenges.length} tests
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {latestRsi ? `${latestRsi.frozenRulesCommitted.length} frozen rules · ${latestRsi.broadReposScanned} repos` : 'UCB1 failure curriculum'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">RuleEvolve Coding Rules</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {avgRulePass}% pass
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {state.codingRules.length} active rules · {totalRuleTokens} total tokens
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Continuum &amp; Hybrid RRF</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {memSearch ? `${memSearch.latencyUs} µs` : '<1 ms'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {state.blackboard.activeOwnerCli} · {memSearch ? `${memSearch.estimatedIndexRamKb} KB` : '<5 MB'} RAM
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

      {/* PILLAR 1: MENDEL GÖDEL MACHINE + BRADLEY-TERRY PAIRWISE JUDGE */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex-1 min-w-[240px]">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-700 shrink-0" />
              <span>1. Mendel Gödel Machine (MGM) Cross-Lineage Hybridization &amp; Bradley-Terry Judge</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Cross-breeds two distinct niche champions ({latestMendel?.parentA.name ?? 'safelatch/agy-guard'} ×{' '}
              {latestMendel?.parentB.name ?? 'anthropic-experimental/sandbox-runtime'}) into reaction-norm hybrids and
              applies a hard RAM-cap + iterative Bradley-Terry pairwise judge filter before expensive CI benchmarks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRunMendel()}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              {busyAction === 'mendel' ? 'Hybridizing...' : 'Run Mendel Hybrid + BT Judge'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-md">
          <label className="space-y-1 xl:col-span-4">
            <span className="text-[11px] font-medium text-slate-600">Parent Lineage A (Low-RAM / Speed)</span>
            <select
              aria-label="Mendel Parent Lineage A"
              value={parentAId}
              onChange={(e) => setParentAId(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono text-[11px]"
            >
              {(overview.lineagePool ?? (latestMendel ? [latestMendel.parentA, latestMendel.parentB] : [])).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.ramMb} MB · {p.errorRecoveryPct}% rec)
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 xl:col-span-4">
            <span className="text-[11px] font-medium text-slate-600">Parent Lineage B (Resilience / Proof)</span>
            <select
              aria-label="Mendel Parent Lineage B"
              value={parentBId}
              onChange={(e) => setParentBId(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono text-[11px]"
            >
              {(overview.lineagePool ?? (latestMendel ? [latestMendel.parentA, latestMendel.parentB] : [])).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.ramMb} MB · {p.errorRecoveryPct}% rec)
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-2 md:col-span-2 xl:col-span-4">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-600">Variants</span>
              <select
                aria-label="Mendel hybrid variant count"
                value={variantCount}
                onChange={(e) => setVariantCount(Number(e.target.value))}
                className="w-full px-1.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono text-[11px]"
              >
                <option value={6}>6</option>
                <option value={8}>8</option>
                <option value={10}>10</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-600">Top-K</span>
              <select
                aria-label="Bradley-Terry Top-K finalists"
                value={topKFinalists}
                onChange={(e) => setTopKFinalists(Number(e.target.value))}
                className="w-full px-1.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono text-[11px]"
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-600">RAM Cap</span>
              <select
                aria-label="Hard RAM cap MB"
                value={ramBudgetMb}
                onChange={(e) => setRamBudgetMb(Number(e.target.value))}
                className="w-full px-1.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono text-[11px]"
              >
                <option value={64}>64 MB</option>
                <option value={128}>128 MB</option>
                <option value={250}>250 MB</option>
              </select>
            </label>
          </div>
        </div>

        {latestMendel && (
          <div className="space-y-3">
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="px-3 py-2 font-medium whitespace-nowrap">Hybrid Variant</th>
                    <th className="px-3 py-2 font-medium">Reaction-Norm Trait Blend</th>
                    <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Est. RAM</th>
                    <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Recovery</th>
                    <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Latency</th>
                    <th className="px-3 py-2 font-medium text-right whitespace-nowrap">BT Strength</th>
                    <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Pairwise W/G</th>
                    <th className="px-3 py-2 font-medium whitespace-nowrap">Judge Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {latestMendel.candidates.map((cand) => {
                    const uniqueTrait = cand.reactionNormMutation || cand.inheritedTraits[cand.inheritedTraits.length - 1] || '';
                    const parentBlend = cand.inheritedTraits.slice(0, 2).join(' · ');
                    const verdictLabel =
                      cand.verdict === 'REJECTED_RAM_BUDGET'
                        ? `REJECTED (>${latestMendel.ramBudgetMb ?? 250} MB)`
                        : cand.selectedForFullBenchmark
                          ? `TOP-${latestMendel.topKRequested ?? 2} BENCHMARK FINALIST`
                          : 'PRUNED BY BT JUDGE';
                    const verdictClass =
                      cand.verdict === 'REJECTED_RAM_BUDGET'
                        ? 'text-rose-700'
                        : cand.selectedForFullBenchmark
                          ? 'text-teal-800'
                          : 'text-slate-400';

                    return (
                      <tr key={cand.candidateId} className={cand.selectedForFullBenchmark ? 'bg-teal-50/40' : ''}>
                        <td className="px-3 py-2 font-mono font-medium text-slate-900 whitespace-nowrap">
                          {cand.name}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          <span className="font-semibold text-slate-800">{uniqueTrait}</span>
                          {parentBlend ? <span className="text-slate-500"> · {parentBlend}</span> : null}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                          {cand.estimatedRamMb} MB
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                          {cand.estimatedRecoveryPct}%
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                          {cand.estimatedLatencyMs} ms
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right font-semibold text-teal-800 whitespace-nowrap">
                          {cand.bradleyTerryStrength.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                          {cand.pairwiseWins}/{cand.pairwiseComparisons}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] font-semibold whitespace-nowrap">
                          <span className={verdictClass}>{verdictLabel}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {Array.isArray(latestMendel.pairwiseDuels) && latestMendel.pairwiseDuels.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600">
                  <span className="font-semibold text-slate-800">
                    Decisive Bradley-Terry Pairwise Duels ({latestMendel.pairwiseMatchesEvaluated} total comparisons)
                  </span>
                  <span>
                    Receipt sha256:{latestMendel.receiptSha256.slice(0, 12)} · {latestMendel.ciComputeSavedPct}% CI compute saved
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                  {latestMendel.pairwiseDuels.slice(0, 3).map((duel, idx) => (
                    <div
                      key={`${duel.winnerId}-${duel.loserId}-${idx}`}
                      className="p-2.5 bg-slate-50 border border-slate-200 rounded-md font-mono text-[11px] space-y-0.5"
                    >
                      <div className="text-slate-900 font-semibold truncate">
                        {duel.winnerName} <span className="text-teal-700">&gt;</span> {duel.loserName}
                      </div>
                      <div className="text-slate-600 font-sans">
                        {duel.reason} <span className="font-mono text-slate-500">(+{duel.utilityMargin})</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* PILLAR 2 (ACTIVESADDLER + RSIAGENT) & PILLAR 3 (RULEEVOLVE) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Target className="w-4 h-4 text-teal-700 shrink-0" />
              <span>2. ActiveSaddler Failure-Bandit &amp; RSIAgent Dual-Speed</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Auto-triggers whenever Veritas safety gates emit AUTO_ROLLBACK, DEGRADE, or DENY, turning failure
              signatures into UCB1 bandit arms that synthesize and co-evolve targeted regression challenges.
            </p>
          </div>

          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center gap-2">
            <select
              aria-label="Safety-gate rollback scenario"
              value={rollbackScenario}
              onChange={(e) => setRollbackScenario(e.target.value as 'auto_rollback' | 'degrade' | 'deny')}
              className="px-2 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono text-[11px]"
            >
              <option value="auto_rollback">Gate: AUTO_ROLLBACK (F1 drop)</option>
              <option value="degrade">Gate: DEGRADE (RAM spike)</option>
              <option value="deny">Gate: DENY (Schema poison)</option>
            </select>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleTriggerSafetyRollback()}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              {busyAction === 'rollback-trigger' ? 'Auto-Generating...' : 'Trigger Gate Rollback → Auto-Generate Test'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleSynthesizeChallenge()}
              className="px-2.5 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {busyAction === 'synth' ? 'Synthesizing...' : 'Synthesize Bandit Test'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDualSpeedExplore()}
              className="px-2.5 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {busyAction === 'explore' ? 'Exploring...' : 'Run Broad→Deep Pass'}
            </button>
          </div>

          <div className="space-y-2">
            <div className="font-semibold text-slate-700">UCB1 Failure Bandit Arms ({state.failureBanditArms.length})</div>
            <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-48 overflow-y-auto">
              {state.failureBanditArms.slice(0, 5).map((arm) => (
                <div key={arm.armId} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono font-semibold text-slate-900 truncate">
                      {arm.failureSignature}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      gate={arm.sourceGate} · hits={arm.occurrences} · pulls={arm.pulls} · UCB1={arm.ucb1Priority.toFixed(3)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleSynthesizeChallenge(arm.armId)}
                    className="px-2 py-1 text-[11px] font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Target Arm
                  </button>
                </div>
              ))}
            </div>
          </div>

          {state.synthesizedChallenges.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-700">
                Synthesized Curriculum Challenges ({state.synthesizedChallenges.length})
              </div>
              <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-56 overflow-y-auto">
                {state.synthesizedChallenges.slice(0, 4).map((ch) => (
                  <div key={ch.challengeId} className="p-2.5 space-y-1 bg-slate-50/50">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-slate-900 truncate">{ch.testTitle}</span>
                      <span className="uppercase shrink-0 text-teal-800">
                        {ch.autoTriggeredByGate ? 'AUTO-GATE · ' : ''}
                        {ch.difficulty} · {ch.status === 'VERIFIED_FROZEN' ? 'FROZEN' : 'READY'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">{ch.expectedInvariant}</div>
                    {ch.status !== 'VERIFIED_FROZEN' && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleVerifyChallenge(ch.challengeId, true)}
                          className="px-2 py-0.5 text-[11px] font-medium rounded border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                        >
                          Verify &amp; Freeze
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleVerifyChallenge(ch.challengeId, false)}
                          className="px-2 py-0.5 text-[11px] font-medium rounded border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                        >
                          Fail &amp; Escalate
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {latestRsi && (
            <div className="border-t border-slate-200 pt-2.5 space-y-1">
              <div className="flex items-center justify-between font-mono text-[11px] text-slate-600">
                <span className="font-semibold text-slate-800">Latest RSIAgent Broad→Deep ({latestRsi.passId})</span>
                <span>{latestRsi.broadReposScanned} repos · {latestRsi.deepEdgeCasesProbed} edge probes</span>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-600">
                {latestRsi.frozenRulesCommitted.map((fr) => (
                  <li key={fr.ruleKey} className="font-mono">
                    <span className="text-teal-800 font-semibold">{fr.ruleKey}</span> — {fr.invariant}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-teal-700 shrink-0" />
              <span>3. RuleEvolve Self-Evolving Coding Rules (AGENTS.md / CLAUDE.md)</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Treats declarative coding rules as evolvable artifacts under a strict Pareto token-cost + pass-rate gate,
              automatically rejecting bloated or regressing prompt mutations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEvolveRule(false)}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              {busyAction === 'rule-evolve' ? 'Evolving...' : 'Evolve Coding Rules'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEvolveRule(true)}
              className="px-2.5 py-1.5 font-medium rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              {busyAction === 'rule-bloat' ? 'Testing...' : 'Test Bloated Rule Reject'}
            </button>
          </div>

          <div className="border border-slate-200 rounded-md divide-y divide-slate-200">
            {state.codingRules.map((rule) => (
              <div key={rule.ruleId} className="p-2.5 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-slate-900">
                    {rule.ruleId} · {rule.targetHarness} · Gen {rule.generation}
                  </span>
                  <span className="tabular-nums text-teal-800 font-semibold">
                    {rule.tokenCost} tok · {rule.passRatePct}% pass
                  </span>
                </div>
                <p className="text-slate-700">{rule.ruleText}</p>
              </div>
            ))}
          </div>

          {state.ruleEvolveEvents.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-700">Recent RuleEvolve Decisions</div>
              <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-40 overflow-y-auto">
                {state.ruleEvolveEvents.slice(0, 4).map((ev) => (
                  <div key={ev.eventId} className="p-2.5 space-y-0.5 bg-slate-50/50">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span
                        className={`font-semibold ${
                          ev.verdict === 'RULE_PROMOTED' ? 'text-emerald-800' : 'text-rose-700'
                        }`}
                      >
                        {ev.verdict}
                      </span>
                      <span className="tabular-nums text-slate-500">
                        {ev.tokensBefore}→{ev.tokensAfter} tok · {ev.passRateBeforePct}%→{ev.passRateAfterPct}%
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">{ev.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* PILLAR 4 (CROSS-CLI BLACKBOARD & WORKTREE) & PILLAR 5 (HYBRID BM25 + VECTOR RRF MEMORY) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-teal-700 shrink-0" />
              <span>4. Live Cross-CLI Blackboard &amp; Git Worktree Continuum</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Shares active context, prioritized agenda queue, atomic worktree lease, and secret-scrubbed SHA-256
              handoff receipts across Antigravity, Claude Code, Codex, OpenCode, and Local Ollama.
            </p>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1 font-mono text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-600">
                Active Owner: <strong className="text-teal-800">{state.blackboard.activeOwnerCli}</strong>
              </span>
              <span className="text-slate-600">
                Re-explanation Tokens: <strong className="text-emerald-800">0</strong>
              </span>
            </div>
            <div className="text-slate-600 truncate">
              Worktree: <strong className="text-slate-900">{state.blackboard.worktreeBranch}</strong> · Lease{' '}
              {state.blackboard.worktreeLockLeaseId}
            </div>
            <div className="font-sans text-slate-700 pt-1">{state.blackboard.activeContextSummary}</div>
          </div>

          <form onSubmit={(e) => void handleHandoff(e)} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-slate-600 font-medium">Target CLI Harness</span>
                <select
                  aria-label="Target CLI Harness"
                  value={targetCli}
                  onChange={(e) => setTargetCli(e.target.value as SupportedCliAgent)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900"
                >
                  {CLI_AGENT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label} ({opt.id})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-600 font-medium">Git Worktree Branch</span>
                <input
                  type="text"
                  value={worktreeBranch}
                  onChange={(e) => setWorktreeBranch(e.target.value)}
                  placeholder="sprout-evo/mendel-7.0-continuum"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newAgendaTitle}
                onChange={(e) => setNewAgendaTitle(e.target.value)}
                placeholder="Optional: enqueue new shared agenda item..."
                className="flex-1 min-w-[180px] px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900"
              />
              <select
                aria-label="New agenda priority"
                value={newAgendaPriority}
                onChange={(e) => setNewAgendaPriority(e.target.value as 'P0' | 'P1' | 'P2')}
                className="px-2 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono"
              >
                <option value="P0">P0</option>
                <option value="P1">P1</option>
                <option value="P2">P2</option>
              </select>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                {busyAction === 'handoff' ? 'Handing off...' : 'Handoff Worktree Context'}
              </button>
            </div>
          </form>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-700">
              Shared Agenda Queue ({state.blackboard.agenda.length})
            </div>
            <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-56 overflow-y-auto">
              {state.blackboard.agenda.slice(0, 5).map((item) => (
                <div key={item.taskId} className="p-2 flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-slate-900 font-medium truncate">{item.title}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {item.priority} · owner={item.ownerCli} · {item.status}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {state.blackboard.handoffHistory.length > 0 && (
            <div className="font-mono text-[11px] text-slate-600 border-t border-slate-200 pt-2">
              Latest receipt: {state.blackboard.handoffHistory[0].fromCli} →{' '}
              {state.blackboard.handoffHistory[0].toCli} ({state.blackboard.handoffHistory[0].reExplanationTokensSaved}{' '}
              tok saved · sha256:{state.blackboard.handoffHistory[0].leaseSha256.slice(0, 12)})
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Database className="w-4 h-4 text-teal-700 shrink-0" />
              <span>5. Sub-Millisecond Hybrid BM25 + Vector RRF Local Memory (&lt;5 MB)</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Zero-dependency local lexical BM25 + 64-dim hashed n-gram vector cosine fused via Reciprocal Rank Fusion
              (RRF) across code, logs, JSONL, PDF notes, and coding rules.
            </p>
          </div>

          <form onSubmit={(e) => void handleSearchMemory(e)} className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={memoryQuery}
                onChange={(e) => setMemoryQuery(e.target.value)}
                placeholder="Query local code, logs, JSONL, PDF notes, rules..."
                className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction !== null}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              {busyAction === 'mem-search' ? 'Searching...' : 'Search Hybrid Memory'}
            </button>
          </form>

          {memSearch && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600">
                <span>
                  Query: <strong className="text-slate-900">{memSearch.query}</strong>
                </span>
                <span className="tabular-nums">
                  {memSearch.latencyUs} µs · {memSearch.estimatedIndexRamKb} KB RAM ({memSearch.within5MbBudget ? 'within 5 MB' : 'over cap'}) · {memSearch.totalIndexedDocs} docs
                </span>
              </div>
              <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-44 overflow-y-auto">
                {memSearch.hits.length === 0 ? (
                  <div className="p-3 text-slate-500">No hybrid matches for this query.</div>
                ) : (
                  memSearch.hits.map((hit) => (
                    <div key={hit.docId} className="p-2.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="font-semibold text-slate-900 truncate">
                          [{hit.sourceKind}] {hit.title}
                        </span>
                        <span className="tabular-nums text-teal-800 shrink-0">
                          RRF {hit.rrfScore.toFixed(4)} · BM25 {hit.bm25Score} · Cos {hit.vectorCosine}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 line-clamp-2">{hit.snippet}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleIndexMemory(e)} className="border-t border-slate-200 pt-3 space-y-2">
            <div className="font-semibold text-slate-700">Index New Local Memory Document</div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Memory source kind"
                value={docSourceKind}
                onChange={(e) => setDocSourceKind(e.target.value as HybridMemoryDocument['sourceKind'])}
                className="px-2 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900 font-mono"
              >
                {MEMORY_SOURCE_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Snippet title (e.g., Wasm Filter Latency Benchmark)"
                className="flex-1 min-w-[160px] px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={docBody}
                onChange={(e) => setDocBody(e.target.value)}
                placeholder="Content to index (secrets are automatically redacted)..."
                className="flex-1 min-w-[200px] px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-900"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-3 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {busyAction === 'mem-index' ? 'Indexing...' : 'Index Memory Doc'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
