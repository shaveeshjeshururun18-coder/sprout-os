import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Film,
  Globe,
  Layers,
  Radar,
  RefreshCw,
  Share2,
  Terminal,
} from 'lucide-react';
import { api, type OmniMeshOverviewResponse } from '../api';
import { MapElitesGridMatrix } from './MapElitesGridMatrix';

export function OmniMeshPanel() {
  const [overview, setOverview] = useState<OmniMeshOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Interactive NDJSON stream input
  const [showNdjsonEditor, setShowNdjsonEditor] = useState(false);
  const [ndjsonInput, setNdjsonInput] = useState('');

  // Interactive Inside-Video Multimodal Extractor input
  const [selectedPreset, setSelectedPreset] = useState<'mcp_kv_swarm' | 'sqlite_fts5_python'>('mcp_kv_swarm');
  const [showVideoComposer, setShowVideoComposer] = useState(false);
  const [videoUrl, setVideoUrl] = useState('https://www.youtube.com/watch?v=IKN_pBp2VQg');
  const [videoTitle, setVideoTitle] = useState('Running Multi-Agent MCP Swarms on 8 GB Laptops with Quantized KV Cache');
  const [rawTranscript, setRawTranscript] = useState('');
  const [rawKeyframeOcr, setRawKeyframeOcr] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getOmniMeshOverview();
      setOverview(data);
      if (data.sampleNdjsonPreview && !ndjsonInput) {
        setNdjsonInput(data.sampleNdjsonPreview);
      }
      if (data.videoPresets?.mcp_kv_swarm && !rawTranscript) {
        const p = data.videoPresets.mcp_kv_swarm;
        setVideoUrl(p.videoUrl);
        setVideoTitle(p.title);
        setRawTranscript(p.rawTranscript);
        setRawKeyframeOcr(p.rawKeyframeOcr);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Sprout-OS 5.0 Omni Mesh.');
    } finally {
      setLoading(false);
    }
  }, [ndjsonInput, rawTranscript]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  function applyVideoPreset(key: 'mcp_kv_swarm' | 'sqlite_fts5_python') {
    setSelectedPreset(key);
    const p = overview?.videoPresets?.[key];
    if (p) {
      setVideoUrl(p.videoUrl);
      setVideoTitle(p.title);
      setRawTranscript(p.rawTranscript);
      setRawKeyframeOcr(p.rawKeyframeOcr);
    }
  }

  async function handleCopyText(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1400);
    } catch {
      // Clipboard may be unavailable in headless mode
    }
  }

  async function handleFirehoseScan() {
    setBusyAction('firehose');
    setError(null);
    try {
      const res = await api.scanOmniMeshFirehose(
        showNdjsonEditor && ndjsonInput.trim() ? { ndjson: ndjsonInput } : { mode: 'ndjson' },
      );
      setOverview(res.overview);
      setStatusMsg(
        `GH Archive NDJSON Stream (${res.scan.parsedEventsCount} raw events, 0 GitHub API quota): ${res.scan.breakoutCount} breakout(s), ${res.scan.fakeStarBlockedCount} Starsift botnet star-farm(s) blocked, ${res.scan.merkleDuplicatesSkipped} SWHID clone(s) skipped.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Firehose NDJSON scan failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCompileVideo(simulatePoisoned = false) {
    setBusyAction(simulatePoisoned ? 'video-poison' : 'video');
    setError(null);
    try {
      const payload = simulatePoisoned
        ? { simulatePoisoned: true }
        : showVideoComposer && (rawTranscript.trim() || rawKeyframeOcr.trim())
          ? { videoUrl, title: videoTitle, rawTranscript, rawKeyframeOcr }
          : { preset: selectedPreset };
      const res = await api.compileOmniMeshVideo(payload);
      setOverview(res.overview);
      setStatusMsg(
        `Inside-Video Extractor: ${res.workflow.status} (${res.workflow.extractedCommands?.length ?? 0} CLI command(s), ${res.workflow.extractedCodeSnippets?.length ?? 0} code snippet(s), ${res.workflow.compactJsonBytes.toLocaleString()} B / 15 KB cap).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video extraction failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleBuildMapElites() {
    setBusyAction('map-elites');
    setError(null);
    try {
      const res = await api.buildOmniMeshMapElites();
      setOverview(res.overview);
      setStatusMsg(
        `MAP-Elites 3D Grid rebuilt across ${res.grid.totalNodesEvaluated} tree nodes -> ${res.grid.populatedNiches}/${res.grid.totalPossibleNiches} niches (QD-Score ${res.grid.qdScore.toLocaleString()}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MAP-Elites build failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunDgm(parentNicheKey?: string, simulateRegression = false) {
    setBusyAction(simulateRegression ? 'dgm-reg' : 'dgm-ok');
    setError(null);
    try {
      const res = await api.mutateOmniMeshDgm({ parentNicheKey, simulateRegression });
      setOverview(res.overview);
      setStatusMsg(
        `Darwin Gödel Machine: ${res.event.verdict} (${res.event.parentScore} -> ${res.event.mutatedScore} on ${res.event.nicheKey}) · ${res.event.eventId}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'DGM mutation step failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportHarness() {
    setBusyAction('harness');
    setError(null);
    try {
      const res = await api.exportOmniMeshHarness();
      setOverview(res.overview);
      setStatusMsg(
        `Omni-Harness compiled ${res.bundle.totalVerifiedSkills} verified skills across ${res.bundle.exports.length} targets (.claude/skills <=1,536 chars, .agents/skills, .cursor/rules, /.well-known/mcp-server-card.json).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Omni-Harness export failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePublishFederation(simulatePrivateLeak = false) {
    setBusyAction(simulatePrivateLeak ? 'fed-leak' : 'fed-ok');
    setError(null);
    try {
      const res = await api.publishOmniMeshFederationPatch({ simulatePrivateLeak });
      setOverview(res.overview);
      setStatusMsg(
        `FederatedSkill Atlas: ${res.patch.status} (proof ${res.patch.proofRatio}, ${res.patch.privacyScrubbedCount} PII/secret(s) scrubbed) · ${res.patch.patchId}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'FederatedSkill publish failed.');
    } finally {
      setBusyAction(null);
    }
  }

  if (loading && !overview) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
        Loading Sprout-OS 5.0 — Universal Meta-Intelligence Mesh...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 text-xs text-rose-800 space-y-2">
        <div>{error || 'Unable to load Sprout-OS 5.0 Omni Mesh.'}</div>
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
  const firehose = state.lastFirehoseScan;
  const grid = state.mapElitesGrid;
  const harness = state.lastHarnessBundle;
  const latestVideo = state.compiledVideos[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex-1 min-w-[260px]">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Globe className="w-4 h-4 text-teal-700 shrink-0" />
            <span>Sprout-OS 5.0 · Universal Meta-Intelligence Mesh</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Planetary GH Archive NDJSON stream parser with Starsift botnet filtering, Inside-Video CLI &amp; code-snippet
            extraction, 3D MAP-Elites QD grid (Domain × RAM × Speed), Omni-Harness compiler, and FederatedSkill Atlas.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Mesh State</span>
        </button>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">GH Archive NDJSON Firehose</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {firehose ? `${firehose.breakoutCount} breakouts` : '0 API quota'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {firehose
              ? `${firehose.parsedEventsCount} events · ${firehose.fakeStarBlockedCount} fake blocked · ${firehose.merkleDuplicatesSkipped} SWHID`
              : 'Starsift + Breakout Predictor'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">MAP-Elites 3D QD Grid</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {grid.populatedNiches} niches · QD {grid.qdScore.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {grid.ultraLiteChampions} &lt;50MB · {grid.instantChampions} Instant · {grid.coveragePct}% cov
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Inside-Video Action Extractor</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            {state.compiledVideos.length} recipe(s)
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {latestVideo
              ? `${latestVideo.extractedCommands?.length ?? 0} CLI · ${latestVideo.extractedCodeSnippets?.length ?? 0} snippets`
              : 'YouTube CLI + Code Snippets'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-slate-500">Omni-Harness &amp; Federation</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {harness ? `${harness.exports.length} targets` : 'Ready'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            {state.federatedPatches.length} patch(es) · /.well-known/mcp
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

      {/* MECHANISM 1 (NDJSON FIREHOSE + STARSIFT + BREAKOUT) & MECHANISM 2 (INSIDE-VIDEO EXTRACTOR) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex-1 min-w-[200px]">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Radar className="w-4 h-4 text-teal-700 shrink-0" />
                <span>1. Planetary GH Archive NDJSON Stream &amp; Breakout Predictor</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Parses raw hourly GH Archive NDJSON events at 0 API quota, filters botnet star-farms via Starsift
                actor-age/burst heuristics, deduplicates SWHID clones, and predicts 7-day breakout probability.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleFirehoseScan()}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
            >
              {busyAction === 'firehose' ? 'Parsing Stream...' : 'Run GH Archive Firehose Scan'}
            </button>
            <button
              type="button"
              onClick={() => setShowNdjsonEditor((prev) => !prev)}
              className="px-3 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              {showNdjsonEditor ? 'Hide Raw NDJSON' : 'Edit Raw NDJSON Stream'}
            </button>
          </div>

          {showNdjsonEditor && (
            <div className="space-y-1">
              <label htmlFor="gh-ndjson-input" className="text-[11px] font-medium text-slate-700">
                Raw GH Archive NDJSON Lines (WatchEvent, PushEvent, ForkEvent, ReleaseEvent)
              </label>
              <textarea
                id="gh-ndjson-input"
                rows={4}
                value={ndjsonInput}
                onChange={(e) => setNdjsonInput(e.target.value)}
                className="w-full p-2 font-mono text-[11px] border border-slate-300 rounded-md bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          )}

          <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-80 overflow-y-auto">
            {firehose ? (
              firehose.verdicts.map((v, idx) => (
                <div key={`${v.repoFullName}-${idx}`} className="p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 truncate">{v.repoFullName}</span>
                    <span
                      className={
                        v.status === 'BREAKOUT_CANDIDATE'
                          ? 'text-emerald-800 font-semibold shrink-0'
                          : v.status === 'STARSIFT_FAKE_STAR_BLOCKED'
                            ? 'text-rose-800 font-semibold shrink-0'
                            : 'text-amber-800 font-semibold shrink-0'
                      }
                    >
                      {v.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{v.reason}</div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono tabular-nums text-slate-500">
                    <span>
                      Tier: <strong className="text-slate-700">{v.breakoutTier}</strong>
                    </span>
                    <span>·</span>
                    <span>Prob: {v.breakoutProbabilityPct ?? 0}%</span>
                    <span>·</span>
                    <span>Est 7d: ~{(v.predicted7dStars ?? 0).toLocaleString()}★</span>
                    <span>·</span>
                    <span>Starsift Risk: {v.starsiftSuspicionScore ?? 0}/100</span>
                    <span>·</span>
                    <span>{v.swhid.slice(0, 22)}…</span>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-4 text-center text-slate-500">
                Click &quot;Run GH Archive Firehose Scan&quot; to parse raw NDJSON events, filter botnet star-farms, and
                predict early breakouts.
              </div>
            )}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex-1 min-w-[200px]">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Film className="w-4 h-4 text-teal-700 shrink-0" />
                <span>2. Inside-Video Multimodal Action Extractor</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Parses YouTube tutorial transcripts &amp; keyframe IDE/terminal OCR into verified executable CLI
                commands, syntax-labeled code snippets, and &lt;15 KB signed recipes.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="video-preset-select" className="sr-only">
              Select YouTube tutorial preset
            </label>
            <select
              id="video-preset-select"
              value={selectedPreset}
              onChange={(e) => applyVideoPreset(e.target.value as 'mcp_kv_swarm' | 'sqlite_fts5_python')}
              className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
            >
              <option value="mcp_kv_swarm">Preset: MCP Swarm + KV Cache (CLI + JSON/PS1)</option>
              <option value="sqlite_fts5_python">Preset: SQLite FTS5 Sandbox (uvx + SQL + Python)</option>
            </select>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCompileVideo(false)}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
            >
              {busyAction === 'video' ? 'Extracting...' : 'Compile Video Workflow'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCompileVideo(true)}
              className="px-2.5 py-1.5 font-medium rounded-md border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 whitespace-nowrap"
            >
              Test Malicious Video Block
            </button>
            <button
              type="button"
              onClick={() => setShowVideoComposer((prev) => !prev)}
              className="px-2.5 py-1.5 font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {showVideoComposer ? 'Hide Inputs' : 'Custom YouTube Input'}
            </button>
          </div>

          {showVideoComposer && (
            <div className="space-y-2 p-3 rounded-md border border-slate-200 bg-slate-50">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="yt-url-input" className="text-[11px] font-medium text-slate-700">
                    YouTube URL / ID
                  </label>
                  <input
                    id="yt-url-input"
                    type="text"
                    value={videoUrl}
                    onChange={(e) => setVideoUrl(e.target.value)}
                    className="w-full h-8 px-2 font-mono text-[11px] border border-slate-300 rounded bg-white text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="yt-title-input" className="text-[11px] font-medium text-slate-700">
                    Tutorial Title
                  </label>
                  <input
                    id="yt-title-input"
                    type="text"
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    className="w-full h-8 px-2 text-[11px] border border-slate-300 rounded bg-white text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="yt-transcript-input" className="text-[11px] font-medium text-slate-700">
                  Timestamped Transcript ([MM:SS] lines or VTT/SRT)
                </label>
                <textarea
                  id="yt-transcript-input"
                  rows={2}
                  value={rawTranscript}
                  onChange={(e) => setRawTranscript(e.target.value)}
                  className="w-full p-2 font-mono text-[11px] border border-slate-300 rounded bg-white text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="yt-ocr-input" className="text-[11px] font-medium text-slate-700">
                  Keyframe Terminal / IDE OCR (CLI commands &amp; ```lang code snippets)
                </label>
                <textarea
                  id="yt-ocr-input"
                  rows={3}
                  value={rawKeyframeOcr}
                  onChange={(e) => setRawKeyframeOcr(e.target.value)}
                  className="w-full p-2 font-mono text-[11px] border border-slate-300 rounded bg-white text-slate-900"
                />
              </div>
            </div>
          )}

          {/* Extracted CLI Commands & Code Snippets Viewer */}
          <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-80 overflow-y-auto">
            {state.compiledVideos.length === 0 ? (
              <div className="p-4 text-center text-slate-500">
                Compile a YouTube tutorial above to inspect extracted executable CLI commands and code snippets.
              </div>
            ) : (
              state.compiledVideos.slice(0, 3).map((vid, idx) => (
                <div key={`${vid.recipeId}-${idx}`} className="p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 truncate">{vid.title}</span>
                    <span
                      className={
                        vid.status === 'VERIFIED_RECIPE_READY'
                          ? 'text-emerald-800 font-semibold shrink-0'
                          : 'text-rose-800 font-semibold shrink-0'
                      }
                    >
                      {vid.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{vid.reason}</div>

                  {Array.isArray(vid.extractedCommands) && vid.extractedCommands.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold text-slate-700 flex items-center gap-1">
                        <Terminal className="w-3 h-3 text-teal-700" />
                        <span>Executable CLI Commands ({vid.extractedCommands.length})</span>
                      </div>
                      {vid.extractedCommands.slice(0, 3).map((cmd, cIdx) => (
                        <div
                          key={`${cmd.id}-${cIdx}`}
                          className="flex items-center justify-between gap-2 bg-slate-900 text-slate-100 px-2.5 py-1.5 rounded font-mono text-[10px]"
                        >
                          <span className="truncate">
                            [{cmd.timestamp}] {cmd.command}
                          </span>
                          <button
                            type="button"
                            aria-label={`Copy command ${cmd.runtime}`}
                            onClick={() => void handleCopyText(cmd.id, cmd.command)}
                            className="text-slate-300 hover:text-white shrink-0"
                          >
                            {copiedId === cmd.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {Array.isArray(vid.extractedCodeSnippets) && vid.extractedCodeSnippets.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold text-slate-700 flex items-center gap-1">
                        <Code2 className="w-3 h-3 text-teal-700" />
                        <span>Extracted Code Snippets ({vid.extractedCodeSnippets.length})</span>
                      </div>
                      {vid.extractedCodeSnippets.slice(0, 2).map((snip, sIdx) => (
                        <div key={`${snip.id}-${sIdx}`} className="border border-slate-200 rounded bg-slate-50 p-2 space-y-1">
                          <div className="flex items-center justify-between font-mono text-[10px] text-slate-600">
                            <span>
                              [{snip.timestamp}] {snip.language} · {snip.lineCount} line(s)
                            </span>
                            <button
                              type="button"
                              aria-label={`Copy ${snip.language} snippet`}
                              onClick={() => void handleCopyText(snip.id, snip.code)}
                              className="inline-flex items-center gap-1 text-teal-800 hover:text-teal-950"
                            >
                              {copiedId === snip.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedId === snip.id ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                          <pre className="text-[10px] font-mono text-slate-800 overflow-x-auto whitespace-pre-wrap">
                            {snip.code.slice(0, 260)}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* MECHANISM 3: MAP-ELITES 3D QD NICHE GRID (Domain x RAM x Speed) + DGM HISTORY */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
        <MapElitesGridMatrix
          grid={grid}
          busy={busyAction !== null}
          onRebuildGrid={handleBuildMapElites}
          onMutateNiche={(nicheKey, simReg) => handleRunDgm(nicheKey, simReg)}
          compact
        />

        {state.dgmHistory.length > 0 && (
          <div className="border-t border-slate-200 pt-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-800">
              Darwin Gödel Machine (DGM) Autonomous Mutation Log ({state.dgmHistory.length})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {state.dgmHistory.slice(0, 4).map((ev, idx) => (
                <div key={`${ev.eventId}-${idx}`} className="p-2.5 border border-slate-200 rounded bg-slate-50/50 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 truncate">{ev.mutationName}</span>
                    <span
                      className={
                        ev.verdict === 'DGM_ELITE_PROMOTED'
                          ? 'text-emerald-800 font-semibold shrink-0'
                          : 'text-amber-800 font-semibold shrink-0'
                      }
                    >
                      {ev.verdict}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{ev.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* MECHANISM 4 (OMNI-HARNESS EXPORTER) & MECHANISM 5 (FEDERATEDSKILL ATLAS) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex-1 min-w-[200px]">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-teal-700 shrink-0" />
                <span>4. Universal Cross-Agent &quot;Omni-Harness&quot;</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Compiles verified capabilities once for Claude Code (&lt;=1,536 chars), Codex/Antigravity/Copilot (
                <code className="font-mono">.agents/skills</code>), Cursor/Grok (&lt;=25k tok), and{' '}
                <code className="font-mono">/.well-known/mcp-server-card.json</code>.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleExportHarness()}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 shrink-0"
            >
              Compile Omni-Harness Exports
            </button>
          </div>

          {harness && (
            <div className="space-y-2">
              <div className="border border-slate-200 rounded-md divide-y divide-slate-200">
                {harness.exports.map((ex, idx) => (
                  <div key={`${ex.harness}-${idx}`} className="p-2.5 flex items-center justify-between gap-2 font-mono text-[11px]">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{ex.outputPath}</div>
                      <div className="text-[10px] text-slate-500">
                        {ex.skillCount} skills · {ex.listingChars.toLocaleString()} ({ex.budgetLimit})
                      </div>
                    </div>
                    <span className={ex.withinBudget ? 'text-emerald-800 font-semibold shrink-0' : 'text-rose-800 font-semibold shrink-0'}>
                      {ex.withinBudget ? 'IN_BUDGET' : 'OVER_CAP'}
                    </span>
                  </div>
                ))}
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] font-mono text-slate-700">
                Swarm Conductor: {harness.swarmRoutes.map((r) => `${r.taskKind} -> ${r.assignedHarness}`).slice(0, 2).join(' · ')}
              </div>
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Share2 className="w-4 h-4 text-teal-700 shrink-0" />
              <span>5. Privacy-Preserving FederatedSkill Collective Atlas</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Shares only signed semantic skill patches + 100% passing TDD proofs to a zero-cost GitHub Pages Public
              Atlas—automatically scrubbing secrets/PII and blocking private chat transcripts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handlePublishFederation(false)}
              className="px-3 py-1.5 font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
            >
              Publish Federated Skill Diff
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handlePublishFederation(true)}
              className="px-3 py-1.5 font-medium rounded-md border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
            >
              Test Private Chat Leak Block
            </button>
          </div>

          <div className="border border-slate-200 rounded-md divide-y divide-slate-200 max-h-48 overflow-y-auto">
            {state.federatedPatches.length === 0 ? (
              <div className="p-4 text-center text-slate-500">
                Publish a scrubbed semantic skill diff or test the private transcript leak guard above.
              </div>
            ) : (
              state.federatedPatches.slice(0, 5).map((p, idx) => (
                <div key={`${p.patchId}-${idx}`} className="p-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-slate-900 truncate">
                      {p.patchId} · {p.skillName} ({p.proofRatio})
                    </span>
                    <span
                      className={
                        p.status === 'FEDERATED_PATCH_READY'
                          ? 'text-emerald-800 font-semibold shrink-0'
                          : 'text-rose-800 font-semibold shrink-0'
                      }
                    >
                      {p.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{p.reason}</div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
