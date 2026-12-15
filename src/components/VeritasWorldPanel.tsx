import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Cpu,
  GitBranch,
  Network,
  RefreshCw,
  Scale,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { api, type VeritasOverviewResponse } from '../api';
import { runBrowserWebGpuVectorCompute, type WebGpuVectorBenchmarkResult } from '../lib/webgpuCompute';

export function VeritasWorldPanel() {
  const [overview, setOverview] = useState<VeritasOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [gpuResult, setGpuResult] = useState<WebGpuVectorBenchmarkResult | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getVeritasOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Sprout-OS 6.0 Veritas Engine.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handlePredict(simulateLowConfidence = false) {
    setBusyAction(simulateLowConfidence ? 'pred-low' : 'pred-hi');
    setError(null);
    try {
      const res = await api.predictVeritasForesight({ simulateLowConfidence });
      setOverview(res.overview);
      setStatusMsg(
        `WorldEvolver Foresight: ${res.prediction.verdict} (${Math.round(res.prediction.confidence * 100)}% conf vs 80% gate) -> ${res.prediction.predictedPostState}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WorldEvolver prediction failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRevise() {
    setBusyAction('revise');
    setError(null);
    try {
      const res = await api.reviseVeritasWorldModel();
      setOverview(res.overview);
      setStatusMsg(
        `Single-Observation Revision (${res.revision.revisionId}): distilled persistent rule for '${res.revision.updatedRule.toolName}' (${Math.round(res.revision.updatedRule.confidence * 100)}% conf).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rule revision failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyProof(mode: 'certified' | 'property_only' | 'reward_hack') {
    setBusyAction(`proof-${mode}`);
    setError(null);
    try {
      const res = await api.verifyVeritasProof({ mode });
      setOverview(res.overview);
      setStatusMsg(
        `Proof-Carrying Gate: ${res.audit.verdict} · Tier ${res.audit.verificationTier} (${res.audit.boundaryPassCount}/${res.audit.boundaryTotalCount} boundary checks).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Proof verification failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunMcts(simulateFidelityGap = false) {
    setBusyAction(simulateFidelityGap ? 'mcts-gap' : 'mcts-ok');
    setError(null);
    try {
      const res = await api.runVeritasMctsPlanner({ simulateFidelityGap });
      setOverview(res.overview);
      setStatusMsg(
        `Neurosymbolic PDDL + MCTS: ${res.plan.steps.length} valid-by-construction step(s), masked ${res.plan.maskedInvalidOperatorsCount} invalid ops, Structural F1=${res.plan.structuralFidelity.f1.toFixed(2)} (${res.plan.structuralFidelity.status}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MCTS planner failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunCausal() {
    setBusyAction('causal');
    setError(null);
    try {
      const res = await api.runVeritasCausalDiscovery();
      setOverview(res.overview);
      setStatusMsg(
        `Traceable Causal Discovery: ${res.report.verifiedEdgesCount} statistically verified edges, ${res.report.rejectedUngroundedCount} ungrounded LLM-text edge(s) blocked, ${res.report.hypotheses.length} multi-hop hypotheses synthesized.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Causal discovery failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunWasm() {
    setBusyAction('wasm');
    setError(null);
    try {
      const res = await api.runVeritasWasmIsolate({ usedRamMb: 2850, deltaRamMb: 2, ramCapMb: 4096 });
      setOverview(res.overview);
      setStatusMsg(res.run.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Native Wasm isolate run failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunWebGpu() {
    setBusyAction('webgpu');
    setError(null);
    try {
      const result = await runBrowserWebGpuVectorCompute();
      setGpuResult(result);
      setStatusMsg(
        `Client Vector Compute (${result.backend}): scored ${result.vectorCount}×${result.dimensions} capability vectors in ${result.elapsedMs} ms (zero CUDA toolchain required).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WebGPU vector compute failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEvaluateGate(scenario: 'allow' | 'degrade' | 'deny' | 'auto_rollback') {
    setBusyAction(`gate-${scenario}`);
    setError(null);
    try {
      const res = await api.evaluateVeritasEpistemicGate({ scenario });
      setOverview(res.overview);
      const saddlerNote = res.activeSaddlerTrigger?.triggered
        ? ` -> ActiveSaddler auto-generated ${res.activeSaddlerTrigger.difficulty} challenge '${res.activeSaddlerTrigger.challengeId}' on arm '${res.activeSaddlerTrigger.failureSignature}' (UCB1=${res.activeSaddlerTrigger.ucb1Priority.toFixed(3)}).`
        : '';
      setStatusMsg(
        `4-State Autonomous Epistemic Gate: ${res.decision.state} on '${res.decision.actionName}' · ${res.decision.autonomousRecoveryPlan}${saddlerNote}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Epistemic gate evaluation failed.');
    } finally {
      setBusyAction(null);
    }
  }

  if (loading && !overview) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
        Loading Sprout-OS 6.0 — Veritas &amp; World-Model Engine...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 text-xs text-rose-800 space-y-2">
        <div>{error || 'Unable to load Sprout-OS 6.0 Veritas Engine.'}</div>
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
  const latestPlan = state.recentPlans[0] ?? null;
  const latestWasm = state.wasmRuns[0] ?? null;
  const latestProof = state.proofAudits[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex-1 min-w-[260px]">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Brain className="w-4 h-4 text-teal-700 shrink-0" />
            <span>Sprout-OS 6.0 · Veritas &amp; World-Model Engine</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            WorldEvolver selective foresight, Lean 4 / Z3 anti-reward-hacking proof gates, Neurosymbolic PDDL+MCTS
            planning, traceable causal discovery, native WebAssembly micro-isolates + WebGPU compute, and autonomous
            4-state epistemic governance (zero human approval bottlenecks).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Veritas State</span>
        </button>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">WorldEvolver Rules</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {state.worldRules.length} rules
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            &gt;=80% foresight gate · {state.recentRevisions.length} revision(s)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Proof-Carrying Gate</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {latestProof ? latestProof.verificationTier : 'Ready'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {state.proofAudits.length} audit(s) · Faithful non-rounded tiers
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">PDDL + MCTS / Causal</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {latestPlan ? `F1 ${latestPlan.structuralFidelity.f1.toFixed(2)}` : 'Ready'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {state.causalReport.verifiedEdgesCount} causal edges · {state.causalReport.hypotheses.length} hypotheses
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Wasm Isolate &amp; Epistemic</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {latestWasm ? `${latestWasm.executionUs} µs` : '<2 MB Wasm'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            0 host imports · 0 stdio slots · {state.epistemicDecisions.length} gate log(s)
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

      {/* PILLAR 1 (WORLDEVOLVER) & PILLAR 2 (PROOF-CARRYING ANTI-REWARD-HACKING) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Zap className="w-4 h-4 text-teal-700 shrink-0" />
              <span>1. WorldEvolver Selective Foresight &amp; Single-Observation Revision</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Simulates symbolic state transitions before execution, injects predictions only when confidence &gt;= 80%,
              and distills persistent heuristic rules from a single mismatch.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handlePredict(false)}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
            >
              Predict State Transition
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handlePredict(true)}
              className="px-2.5 py-1.5 font-medium rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap"
            >
              Test Low-Confidence Filter
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRevise()}
              className="px-2.5 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              Distill Mismatch Rule
            </button>
          </div>

          <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-56 overflow-y-auto">
            {state.recentPredictions.length > 0 &&
              state.recentPredictions.slice(0, 3).map((p, idx) => (
                <div key={`${p.predictionId}-${idx}`} className="p-2.5 space-y-0.5 bg-slate-50/50">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 truncate">
                      {p.toolName} ({Math.round(p.confidence * 100)}%)
                    </span>
                    <span
                      className={
                        p.verdict === 'FORESIGHT_INJECTED'
                          ? 'text-emerald-800 font-semibold shrink-0'
                          : 'text-amber-800 font-semibold shrink-0'
                      }
                    >
                      {p.verdict}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{p.reason}</div>
                </div>
              ))}
            {state.worldRules.slice(0, 4).map((r, idx) => (
              <div key={`${r.ruleId}-${idx}`} className="p-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-slate-900 truncate">{r.toolName}</span>
                  <span className="text-teal-800 tabular-nums shrink-0">
                    {Math.round(r.confidence * 100)}% · {r.source === 'single_observation_revision' ? 'revised' : 'prior'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">{r.learnedHeuristic}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <span>2. Proof-Carrying Skills &amp; Anti-Reward-Hacking Gate</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Enforces honest verification tiers (<span className="font-mono">UNVERIFIED / TEST_GATED / PROPERTY_CHECKED / PROOF_CERTIFIED</span>)
              and blocks deleted assertions or bypass stubs before DGM promotion.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleVerifyProof('certified')}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
            >
              Verify Lean 4 Proof
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleVerifyProof('property_only')}
              className="px-2.5 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              Test Property-Only Tier
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleVerifyProof('reward_hack')}
              className="px-2.5 py-1.5 font-medium rounded-md border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 whitespace-nowrap"
            >
              Test Reward-Hack Block
            </button>
          </div>

          <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-56 overflow-y-auto">
            {state.proofAudits.length === 0 ? (
              <div className="p-4 text-center text-slate-500">
                Run a Lean 4 proof check, faithful property check, or reward-hack block test above.
              </div>
            ) : (
              state.proofAudits.slice(0, 5).map((a, idx) => (
                <div key={`${a.certificateId}-${idx}`} className="p-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 truncate">
                      {a.skillName} · {a.verificationTier}
                    </span>
                    <span
                      className={
                        a.verdict === 'PROOF_PROMOTE_READY'
                          ? 'text-emerald-800 font-semibold shrink-0'
                          : 'text-rose-800 font-semibold shrink-0'
                      }
                    >
                      {a.verdict}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{a.reason}</div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* PILLAR 3 (NEUROSYMBOLIC PDDL + MCTS) & PILLAR 4 (TRACEABLE CAUSAL DISCOVERY) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-teal-700 shrink-0" />
              <span>3. Neurosymbolic PDDL Masking + Mini-MCTS Planner</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Masks invalid operators by symbolic preconditions, searches valid-by-construction plans with UCB1 MCTS,
              and audits structural entity fidelity F1 before execution.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRunMcts(false)}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
            >
              Run PDDL + MCTS Planner
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRunMcts(true)}
              className="px-2.5 py-1.5 font-medium rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap"
            >
              Test Structural Fidelity Gap
            </button>
          </div>

          {latestPlan && (
            <div className="border border-slate-200 rounded-md p-3 space-y-2 bg-slate-50/40">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span className="font-semibold text-slate-900">
                  {latestPlan.steps.length} valid steps · {latestPlan.maskedInvalidOperatorsCount} masked ops
                </span>
                <span
                  className={
                    latestPlan.structuralFidelity.status === 'FIDELITY_PASS'
                      ? 'text-emerald-800 font-semibold'
                      : 'text-amber-800 font-semibold'
                  }
                >
                  F1={latestPlan.structuralFidelity.f1.toFixed(2)} · {latestPlan.structuralFidelity.status}
                </span>
              </div>
              <ol className="space-y-1 font-mono text-[11px] text-slate-700">
                {latestPlan.steps.map((st) => (
                  <li key={st.operatorId} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {st.step}. {st.operatorName}
                    </span>
                    <span className="text-slate-500 shrink-0">{st.ramMb} MB</span>
                  </li>
                ))}
              </ol>
              {latestPlan.structuralFidelity.missingEntities.length > 0 && (
                <div className="text-[11px] text-amber-900 font-mono">
                  Missing entities caught: {latestPlan.structuralFidelity.missingEntities.join(', ')}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex-1 min-w-[200px]">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Network className="w-4 h-4 text-teal-700 shrink-0" />
                <span>4. Traceable Causal Discovery (THGAgents)</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Validates directional causal edges with statistical significance (p &lt;= 0.05), rejects ungrounded
                LLM-text-only edges, and synthesizes multi-hop testable hypotheses.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRunCausal()}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 shrink-0"
            >
              Run Causal Discovery Loop
            </button>
          </div>

          <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-80 overflow-y-auto">
            {state.causalReport.hypotheses.map((h, idx) => (
              <div key={`${h.hypothesisId}-${idx}`} className="p-2.5 space-y-0.5 bg-teal-50/40">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-slate-900 truncate">{h.chain.join(' → ')}</span>
                  <span className="text-teal-800 font-semibold shrink-0">Critic {h.criticScore}/100</span>
                </div>
                <div className="text-[11px] text-slate-600">{h.falsificationExperiment}</div>
                <div className="text-[10px] font-mono text-slate-500">Citations: {h.citations.join(', ')}</div>
              </div>
            ))}
            {state.causalReport.edges
              .filter((e) => !e.verifiedCausal)
              .map((e, idx) => (
                <div key={`${e.edgeId}-${idx}`} className="p-2.5 space-y-0.5 bg-rose-50/40">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 truncate">
                      {e.sourceNode} → {e.targetNode}
                    </span>
                    <span className="text-rose-800 font-semibold shrink-0">UNGROUNDED_REJECTED</span>
                  </div>
                  <div className="text-[11px] text-rose-800">{e.rejectionReason}</div>
                </div>
              ))}
          </div>
        </section>
      </div>

      {/* PILLAR 5 (NATIVE WASM ISOLATES + BROWSER WEBGPU) & PILLAR 6 (4-STATE AUTONOMOUS EPISTEMIC GATE) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-teal-700 shrink-0" />
              <span>5. Native WebAssembly Micro-Isolates &amp; Browser WebGPU Offload</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Runs pure-compute tools via Node&apos;s built-in <code className="font-mono">WebAssembly.instantiate</code>{' '}
              (0 host imports, &lt;2 MB RAM, 0 stdio slots) and accelerates vector math via WebGPU WGSL shaders.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRunWasm()}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
            >
              Run Native Wasm Isolate
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRunWebGpu()}
              className="px-3 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              Run Browser WebGPU Vector Compute
            </button>
          </div>

          <div className="space-y-2">
            {latestWasm ? (
              <div className="p-3 border border-slate-200 rounded bg-slate-50 font-mono text-[11px] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {latestWasm.runId} · {latestWasm.moduleBytes} B Wasm
                  </span>
                  <span className="text-emerald-800 font-semibold">{latestWasm.executionUs} µs · 0 host imports</span>
                </div>
                <div className="text-slate-600">
                  FS: {latestWasm.filesystemAccess} · Net: {latestWasm.networkAccess} · Est RAM: {latestWasm.estimatedIsolateRamMb} MB
                </div>
                <div className="text-teal-800">
                  Outputs: score_dot={latestWasm.dotScoreResult} · ram_fits={String(latestWasm.ramFitsResult)} · SHA {latestWasm.moduleSha256.slice(0, 14)}…
                </div>
              </div>
            ) : (
              <div className="p-3 border border-slate-200 rounded text-center text-slate-500">
                Click &quot;Run Native Wasm Isolate&quot; to execute the capability-isolated Wasm kernel.
              </div>
            )}

            {gpuResult && (
              <div className="p-3 border border-slate-200 rounded bg-white font-mono text-[11px] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{gpuResult.backend}</span>
                  <span className="text-teal-800 font-semibold">{gpuResult.elapsedMs} ms</span>
                </div>
                <div className="text-[10px] text-slate-500">{gpuResult.adapterInfo}</div>
                <div className="text-[10px] text-slate-700">
                  Top matches: {gpuResult.topMatches.map((m) => `${m.label} (${m.cosineSimilarity})`).join(' · ')}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Scale className="w-4 h-4 text-teal-700 shrink-0" />
              <span>6. 4-State Autonomous Epistemic Governance Gate</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Deterministic <span className="font-mono">ALLOW / DEGRADE / DENY / AUTO_ROLLBACK</span> execution policy
              backed by SHA-256 challenge packets—zero manual human approval required.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEvaluateGate('allow')}
              className="px-2.5 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
            >
              Test ALLOW
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEvaluateGate('degrade')}
              className="px-2.5 py-1.5 font-medium rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap"
            >
              Test DEGRADE
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEvaluateGate('deny')}
              className="px-2.5 py-1.5 font-medium rounded-md border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 whitespace-nowrap"
            >
              Test DENY
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEvaluateGate('auto_rollback')}
              className="px-2.5 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              Test AUTO_ROLLBACK
            </button>
          </div>

          <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-48 overflow-y-auto">
            {state.epistemicDecisions.length === 0 ? (
              <div className="p-4 text-center text-slate-500">
                Evaluate ALLOW, DEGRADE, DENY, or AUTO_ROLLBACK scenarios above to verify autonomous epistemic governance.
              </div>
            ) : (
              state.epistemicDecisions.slice(0, 5).map((d, idx) => (
                <div key={`${d.decisionId}-${idx}`} className="p-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 truncate">{d.actionName}</span>
                    <span
                      className={
                        d.state === 'ALLOW'
                          ? 'text-emerald-800 font-semibold shrink-0'
                          : d.state === 'DEGRADE'
                            ? 'text-amber-800 font-semibold shrink-0'
                            : 'text-rose-800 font-semibold shrink-0'
                      }
                    >
                      {d.state}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{d.reasons.join(' ')}</div>
                  <div className="text-[10px] font-mono text-slate-500">
                    Recovery: {d.autonomousRecoveryPlan} · SHA {d.challengePacketSha256.slice(0, 12)}…
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
