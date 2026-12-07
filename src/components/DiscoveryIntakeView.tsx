import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Download, Plus, RefreshCw } from 'lucide-react';
import {
  api,
  type GithubDiscoverResponse,
  type GithubLiveRateLimitResponse,
  type OverviewResponse,
} from '../api';
import { judgeCandidate } from '../lib/capabilityTree';
import {
  ACTION_LABELS,
  canonicalKey,
  checkDuplicate,
  FRESHNESS_LABELS,
  RUBRIC_META,
} from '../lib/discoveryStore';
import {
  buildRepoSweepQuery,
  extractGithubReposFromText,
  type DiscoveredGithubCandidate,
  type DiscoveryTrack,
} from '../lib/githubDiscovery';
import type {
  ActionLabel,
  CapabilityEnv,
  FreshnessLabel,
  ProjectEntry,
  RubricScores,
  SourceStream,
  VideoAccessLevel,
  VideoMatchStatus,
  WatchlistItem,
} from '../lib/types';
import { GithubAutoDiscoveryPanel } from './GithubAutoDiscoveryPanel';
import { VERDICT_LABELS, VERDICT_TEXT_CLASS } from './verdictStyles';

interface DiscoveryIntakeViewProps {
  data: OverviewResponse;
  busyAction: string | null;
  sweepResult: GithubDiscoverResponse | null;
  sweepError: string | null;
  hasAutoSwept: boolean;
  presetQuery?: string;
  onClearPresetQuery?: () => void;
  onRunSweep: (opts: {
    category: string;
    track: DiscoveryTrack;
    query: string;
    autoSave: boolean;
    forceRefresh?: boolean;
  }) => Promise<void>;
  onRunPipeline: (opts: { category: string; query: string; resume?: boolean }) => Promise<void>;
  onRunWebDiscovery: (opts: { category: string; query: string; autoSave: boolean }) => Promise<void>;
  onCrawlAwesome: (opts: { category: string; autoSave: boolean }) => Promise<void>;
  onRefreshOverview: () => Promise<void>;
  onSaveProject: (
    entry: Omit<ProjectEntry, 'canonical_id'> & { canonical_id?: string },
  ) => Promise<void>;
  onBulkSaveProjects: (entries: ProjectEntry[]) => Promise<void>;
  onAddWatchItem: (item: Omit<WatchlistItem, 'canonical_id'>) => Promise<void>;
  onDeleteTasteTerm: (term: string) => Promise<void>;
}

const SOURCE_STREAMS: SourceStream[] = [
  'GitHub Fresh',
  'GitHub Evergreen',
  'Official Docs',
  'Developer Communities',
  'Papers / Models / Datasets',
  'Visual / Design Systems',
  'YouTube Long-Form',
  'YouTube Shorts',
];

const CATEGORIES = [
  'Agents and orchestration',
  'MCP and tool ecosystems',
  'Memory and knowledge',
  'APIs and developer building blocks',
  'Browser and computer use',
  'Multimodal',
  'Engineering quality',
  'App and game development',
  'Design and visual systems',
  'Models and data',
];

const BRANCHES = [
  'code_intel',
  'ui_frontend',
  'models_router',
  'docs_web',
  'agent_harness',
  'cloud_swarm',
  'automation_workflows',
];

const INTEGRATION_TYPES = [
  'skill',
  'cli_wrapper',
  'remote_mcp',
  'stdio_mcp',
  'plugin',
  'workspace_repo',
  'local_model',
  'router_backend',
  'gateway',
  'desktop_app',
  'saas',
];

const DEFAULT_SCORES: RubricScores = {
  agent_relevance: 22,
  capability_impact: 18,
  integration_feasibility: 14,
  reliability_maintenance: 13,
  documentation_examples: 8,
  security_privacy: 9,
  license_cost_fit: 5,
};

export function DiscoveryIntakeView({
  data,
  busyAction,
  sweepResult,
  sweepError,
  hasAutoSwept,
  presetQuery,
  onClearPresetQuery,
  onRunSweep,
  onRunPipeline,
  onRunWebDiscovery,
  onCrawlAwesome,
  onRefreshOverview,
  onSaveProject,
  onBulkSaveProjects,
  onAddWatchItem,
  onDeleteTasteTerm,
}: DiscoveryIntakeViewProps) {
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [inspectingGithub, setInspectingGithub] = useState(false);
  const [sweepQuery, setSweepQuery] = useState('');
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [rateLimitStatus, setRateLimitStatus] = useState<GithubLiveRateLimitResponse | null>(null);
  const [checkingRateLimit, setCheckingRateLimit] = useState(false);

  useEffect(() => {
    if (presetQuery && presetQuery.trim()) {
      setSweepQuery(presetQuery.trim());
      setMode('auto');
      setScanStatus(`Loaded blind-spot branch sweep query: "${presetQuery.trim()}".`);
      onClearPresetQuery?.();
    }
  }, [presetQuery, onClearPresetQuery]);

  const scanCurrentPage = useCallback(() => {
    const fragments: string[] = [];
    if (typeof document !== 'undefined' && document.body) {
      document.body.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
        if (a.href) fragments.push(a.href);
      });
      document.body
        .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
        .forEach((el) => {
          if (el.id === 'gh-custom-query') return;
          if (el.value) fragments.push(el.value);
        });
      if (document.body.innerText) {
        fragments.push(document.body.innerText);
      }
    }

    const found = extractGithubReposFromText(fragments.join('\n'));
    if (found.length === 0) {
      setScanStatus('No GitHub repository URLs found on the current page.');
      return;
    }

    const maxBatch = 25;
    const query = buildRepoSweepQuery(found, maxBatch);
    setSweepQuery(query);
    setMode('auto');
    const usedCount = Math.min(found.length, maxBatch);
    setScanStatus(
      found.length > usedCount
        ? `Scanned page: extracted ${found.length} unique GitHub repos, injected the first ${usedCount} into the query field.`
        : `Scanned page: extracted ${usedCount} unique GitHub repo${usedCount === 1 ? '' : 's'} into the query field.`,
    );
  }, []);

  const refreshRateLimit = useCallback(async () => {
    setCheckingRateLimit(true);
    try {
      const live = await api.getGithubRateLimit();
      setRateLimitStatus(live);
    } catch {
      setRateLimitStatus({
        ok: false,
        authenticated: false,
        tokenConfigured: false,
        tokenValid: null,
        checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        search: null,
        core: null,
        error: 'Unable to reach /api/github/rate-limit',
      });
    } finally {
      setCheckingRateLimit(false);
    }
  }, []);

  useEffect(() => {
    void refreshRateLimit();
  }, [refreshRateLimit, sweepResult?.fetchedAt]);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [branch, setBranch] = useState('code_intel');
  const [integrationType, setIntegrationType] = useState('cli_wrapper');
  const [integrationPath, setIntegrationPath] = useState('SKILL.md + zero-RAM CLI');
  const [ramMb, setRamMb] = useState(0);
  const [ramMinGb, setRamMinGb] = useState(0);
  const [license, setLicense] = useState('MIT');
  const [freshness, setFreshness] = useState<FreshnessLabel>('newly trending');
  const [action, setAction] = useState<ActionLabel>('Integrate soon');
  const [sourceStream, setSourceStream] = useState<SourceStream>('GitHub Fresh');
  const [notes, setNotes] = useState('');
  const [overlapsTool, setOverlapsTool] = useState('');
  const [riskFlag, setRiskFlag] = useState(false);
  const [riskReason, setRiskReason] = useState('');
  const [scores, setScores] = useState<RubricScores>(DEFAULT_SCORES);

  // Honest video extraction fields
  const [videoTitle, setVideoTitle] = useState('');
  const [videoCreator, setVideoCreator] = useState('');
  const [videoDate, setVideoDate] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoAccess, setVideoAccess] = useState<VideoAccessLevel>('Description only');
  const [videoMatch, setVideoMatch] = useState<VideoMatchStatus>('Verified link');
  const [videoTakeaway, setVideoTakeaway] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  function populateFromCandidate(cand: DiscoveredGithubCandidate) {
    setName(cand.fullName);
    setUrl(cand.htmlUrl);
    setCategory(CATEGORIES.includes(cand.category) ? cand.category : CATEGORIES[0]);
    setBranch(BRANCHES.includes(cand.branch) ? cand.branch : 'code_intel');
    setIntegrationType(
      INTEGRATION_TYPES.includes(cand.integrationType) ? cand.integrationType : 'workspace_repo',
    );
    setIntegrationPath(cand.integrationPath);
    setRamMb(cand.ramFootprintMb);
    setRamMinGb(cand.entry.ram_min_gb ?? 0);
    setLicense(cand.licenseDisplay);
    setFreshness(cand.ageLabel);
    setAction(cand.action);
    setSourceStream(
      (cand.entry.video_source?.stream as SourceStream | undefined) ||
        (cand.track === 'evergreen' ? 'GitHub Evergreen' : 'GitHub Fresh'),
    );
    if (cand.entry.video_source) {
      setVideoTitle(cand.entry.video_source.title);
      setVideoCreator(cand.entry.video_source.creator);
      setVideoDate(cand.entry.video_source.upload_date);
      setVideoUrl(cand.entry.video_source.video_url);
      setVideoAccess(cand.entry.video_source.access_level);
      setVideoMatch(cand.entry.video_source.match_status);
      setVideoTakeaway(cand.entry.video_source.takeaway);
    }
    setNotes(cand.entry.notes || cand.description);
    setOverlapsTool(cand.entry.overlaps_tool || '');
    setRiskFlag(Boolean(cand.entry.risk_flag));
    setRiskReason(cand.entry.risk_reason || '');
    setScores(cand.scores);
    setFormError(null);
    setSavedBanner(`Loaded verified GitHub metadata for ${cand.fullName} (${cand.stars.toLocaleString('en-US')} stars, ${cand.licenseDisplay}).`);
  }

  async function handleInspectGithubUrl() {
    const target = url.trim() || name.trim();
    if (!target) {
      setFormError('Paste a GitHub URL or owner/repo slug first to auto-fill.');
      return;
    }
    setFormError(null);
    setSavedBanner(null);
    setInspectingGithub(true);
    try {
      const res = await api.inspectGithubRepo(target);
      populateFromCandidate(res.candidate);
      void refreshRateLimit();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to fetch GitHub repository.');
    } finally {
      setInspectingGithub(false);
    }
  }

  const isVideoStream =
    sourceStream === 'YouTube Long-Form' || sourceStream === 'YouTube Shorts';

  const totalScore = useMemo(
    () => Object.values(scores).reduce((acc, v) => acc + v, 0),
    [scores],
  );

  const duplicateCheck = useMemo(() => {
    if (!url.trim() && !name.trim()) return null;
    return checkDuplicate(url, name, data.catalogue, data.watchlist);
  }, [url, name, data.catalogue, data.watchlist]);

  const previewJudge = useMemo(() => {
    const env: CapabilityEnv = {
      total_ram_gb: data.tree.env.total_ram_gb,
      free_ram_gb: data.tree.env.free_ram_gb,
      vram_gb: data.tree.env.vram_gb,
      disk_e_free_gb: data.tree.env.disk_e_free_gb,
      installed_plugins: new Set(['agy-fast', 'agy-powertools', 'context-mode', 'safelatch']),
      installed_skills: new Set(data.runtimeState.graftedSkills.map((s) => s.toLowerCase())),
      active_mcps: new Set(Object.keys(data.runtimeState.mcpServers).map((k) => k.toLowerCase())),
      disabled_mcps: new Set(
        Object.keys(data.runtimeState.mcpServersDisabled).map((k) => k.toLowerCase()),
      ),
      live_ports: new Set([8001, 11434]),
    };

    const existing = duplicateCheck?.existingProject;
    const candidate: ProjectEntry = {
      ...(existing ?? {}),
      canonical_id: canonicalKey(url || name || 'preview/candidate'),
      name: name || existing?.name || 'Untitled candidate',
      url: url || existing?.url || 'https://github.com/owner/repo',
      category,
      branch,
      integration_type: integrationType,
      ram_footprint_mb: Number(ramMb) || 0,
      ram_min_gb: Number(ramMinGb) || 0,
      license,
      total_score: totalScore,
      overlaps_tool: overlapsTool.trim() || existing?.overlaps_tool,
      risk_flag: riskFlag || existing?.risk_flag,
      risk_reason: riskReason.trim() || existing?.risk_reason,
    };

    return judgeCandidate(candidate, env);
  }, [
    data,
    duplicateCheck,
    name,
    url,
    category,
    branch,
    integrationType,
    ramMb,
    ramMinGb,
    license,
    totalScore,
    overlapsTool,
    riskFlag,
    riskReason,
  ]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSavedBanner(null);

    if (!name.trim()) {
      setFormError('Project name is required.');
      return;
    }
    if (!url.trim() || !/^https?:\/\/.+/.test(url.trim())) {
      setFormError('Provide a valid http(s) repository or documentation URL (never fabricate URLs).');
      return;
    }
    if (isVideoStream && (!videoTitle.trim() || !videoUrl.trim())) {
      setFormError('Video sources require an exact video title and direct URL.');
      return;
    }

    const slug = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);

    const entry: Omit<ProjectEntry, 'canonical_id'> = {
      name: name.trim(),
      url: url.trim(),
      category,
      branch,
      integration_type: integrationType,
      integration_path: integrationPath.trim() || integrationType,
      ram_footprint_mb: Number(ramMb) || 0,
      ram_min_gb: Number(ramMinGb) || undefined,
      age_label: freshness,
      license: license.trim() || 'unknown',
      total_score: totalScore,
      scores,
      action,
      source_stream: sourceStream,
      notes: notes.trim() || undefined,
      overlaps_tool: overlapsTool.trim() || undefined,
      risk_flag: riskFlag || undefined,
      risk_reason: riskFlag ? riskReason.trim() || 'Flagged in intake security gate' : undefined,
      skill_slug: integrationType === 'skill' || integrationType === 'cli_wrapper' ? slug : undefined,
      graft:
        integrationType === 'cli_wrapper'
          ? {
              kind: 'cli_wrapper',
              slug,
              skill_md: `---\nname: ${slug}\ndescription: Zero-RAM CLI skill wrapper for ${name.trim()}.\n---\n\n# ${name.trim()}\n\nSource: ${url.trim()}\n`,
            }
          : integrationType === 'remote_mcp'
            ? {
                kind: 'remote_mcp',
                mcp_name: slug,
                server_entry: { serverUrl: url.trim() },
              }
            : null,
      video_source: isVideoStream
        ? {
            stream: sourceStream,
            title: videoTitle.trim(),
            creator: videoCreator.trim() || 'unknown',
            upload_date: videoDate.trim() || 'unknown',
            video_url: videoUrl.trim(),
            access_level: videoAccess,
            match_status: videoMatch,
            takeaway: videoTakeaway.trim() || notes.trim() || 'Recorded via Discovery Intake',
          }
        : undefined,
    };

    try {
      await onSaveProject(entry);
      setSavedBanner(
        `Saved ${name.trim()} (${totalScore}/100) to catalogue.json and re-evaluated Capability Tree (${VERDICT_LABELS[previewJudge.verdict]}).`,
      );
      setName('');
      setUrl('');
      setNotes('');
      setVideoTitle('');
      setVideoUrl('');
      setVideoTakeaway('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save project.');
    }
  }

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200/80"
          role="tablist"
          aria-label="Discovery intake mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'auto'}
            onClick={() => setMode('auto')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'auto'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Auto-Discover GitHub
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manual'}
            onClick={() => setMode('manual')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'manual'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Manual &amp; Video Intake
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Live GitHub API Rate Limit Status Indicator */}
          <div
            role="status"
            aria-label="GitHub API rate limit status"
            className="inline-flex items-center gap-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded-md text-xs text-slate-700"
          >
            {(() => {
              const s = rateLimitStatus;
              if (!s) {
                return (
                  <>
                    <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" aria-hidden="true" />
                    <span className="text-slate-500">Checking GitHub API...</span>
                  </>
                );
              }
              const searchExhausted = s.search !== null && s.search.remaining === 0;
              const coreExhausted = s.core !== null && s.core.remaining === 0;
              const searchLow =
                s.search !== null && s.search.limit > 0 && s.search.remaining / s.search.limit <= 0.2;
              const coreLow =
                s.core !== null && s.core.limit > 0 && s.core.remaining / s.core.limit <= 0.2;

              let dotClass = 'bg-emerald-600';
              let authLabel = 'GITHUB_TOKEN';
              let authTextClass = 'text-emerald-800';

              if (!s.ok || s.tokenValid === false || searchExhausted || coreExhausted) {
                dotClass = 'bg-rose-600';
                authTextClass = 'text-rose-700';
                authLabel =
                  s.tokenValid === false
                    ? 'Token invalid'
                    : searchExhausted || coreExhausted
                      ? 'Rate limited'
                      : 'API unavailable';
              } else if (!s.authenticated) {
                dotClass = 'bg-amber-500';
                authTextClass = 'text-amber-800';
                authLabel = 'No GITHUB_TOKEN';
              } else if (searchLow || coreLow) {
                dotClass = 'bg-amber-500';
                authTextClass = 'text-amber-800';
              }

              const resetTime =
                s.search && s.search.used > 0
                  ? s.search.resetAt.slice(11, 19)
                  : s.core && s.core.used > 0
                    ? s.core.resetAt.slice(11, 19)
                    : null;

              return (
                <>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
                  <span className={`font-medium whitespace-nowrap ${authTextClass}`}>
                    {authLabel}
                  </span>
                  {s.ok && s.search && s.core ? (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums whitespace-nowrap">
                        Search {s.search.remaining}/{s.search.limit}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums whitespace-nowrap">
                        Core {s.core.remaining}/{s.core.limit}
                      </span>
                      {resetTime && (
                        <>
                          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-500 hidden sm:inline whitespace-nowrap">
                            resets {resetTime} UTC
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    s.error && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-rose-700 truncate max-w-[240px]" title={s.error}>
                          {s.error}
                        </span>
                      </>
                    )
                  )}
                </>
              );
            })()}
            <button
              type="button"
              onClick={() => void refreshRateLimit()}
              disabled={checkingRateLimit}
              aria-label="Refresh GitHub API rate limit"
              title="Refresh live GitHub API rate limit"
              className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-50 transition-colors shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${checkingRateLimit ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <span className="text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
            304 Cache Hits: {rateLimitStatus?.etag304Hits ?? data.sessionEtag304Hits ?? 0}
          </span>

          <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
            Catalogue: {Object.keys(data.catalogue.projects).length} · Watchlist: {Object.keys(data.watchlist.items).length}
          </span>
        </div>
      </div>

      {mode === 'auto' ? (
        <GithubAutoDiscoveryPanel
          data={data}
          sweepResult={sweepResult}
          sweepError={sweepError}
          hasAutoSwept={hasAutoSwept}
          busyAction={busyAction}
          customQuery={sweepQuery}
          onCustomQueryChange={(val) => {
            setSweepQuery(val);
            if (scanStatus) setScanStatus(null);
          }}
          scanStatus={scanStatus}
          onScanCurrentPage={scanCurrentPage}
          onRunSweep={onRunSweep}
          onRunPipeline={onRunPipeline}
          onRunWebDiscovery={onRunWebDiscovery}
          onCrawlAwesome={onCrawlAwesome}
          onRefreshOverview={onRefreshOverview}
          onSaveSingle={onSaveProject}
          onBulkSaveNew={onBulkSaveProjects}
          onAddWatch={onAddWatchItem}
          onDeleteTasteTerm={onDeleteTasteTerm}
          onEditInForm={(cand) => {
            populateFromCandidate(cand);
            setMode('manual');
          }}
        />
      ) : (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            {formError && (
              <div role="alert" className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {formError}
              </div>
            )}
            {savedBanner && (
              <div role="status" className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{savedBanner}</span>
              </div>
            )}

            {/* Section 1: Deduplication & Identity */}
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    1. Deduplication &amp; Candidate Identity
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Paste any GitHub URL or owner/repo and click Auto-Fill to fetch verified live metadata, or enter non-GitHub/video leads manually.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={inspectingGithub || busyAction !== null}
                  onClick={() => void handleInspectGithubUrl()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {inspectingGithub ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{inspectingGithub ? 'Fetching...' : 'Auto-Fill from GitHub'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="intake-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Project / Repository Name
                  </label>
                  <input
                    id="intake-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. safishamsi/graphify"
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="intake-url" className="block text-xs font-medium text-slate-700 mb-1">
                    Canonical URL
                  </label>
                  <input
                    id="intake-url"
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://github.com/owner/repo"
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

          {duplicateCheck && (duplicateCheck.inCatalogue || duplicateCheck.inWatchlist) && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <div className="font-semibold">Duplicate detected ({duplicateCheck.canonicalId})</div>
                <div className="mt-0.5">
                  {duplicateCheck.inCatalogue && duplicateCheck.existingProject
                    ? `Already in catalogue.json (Score ${duplicateCheck.existingProject.total_score}/100, last verified ${duplicateCheck.existingProject.last_verified ?? 'unknown'}). Submitting will update the existing record.`
                    : `Present on watchlist.json (${duplicateCheck.existingWatch?.status}).`}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="intake-stream" className="block text-xs font-medium text-slate-700 mb-1">
                Source Stream
              </label>
              <select
                id="intake-stream"
                value={sourceStream}
                onChange={(e) => setSourceStream(e.target.value as SourceStream)}
                className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {SOURCE_STREAMS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="intake-freshness" className="block text-xs font-medium text-slate-700 mb-1">
                Freshness (Separate from Score)
              </label>
              <select
                id="intake-freshness"
                value={freshness}
                onChange={(e) => setFreshness(e.target.value as FreshnessLabel)}
                className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {FRESHNESS_LABELS.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="intake-action" className="block text-xs font-medium text-slate-700 mb-1">
                Action Label
              </label>
              <select
                id="intake-action"
                value={action}
                onChange={(e) => setAction(e.target.value as ActionLabel)}
                className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {ACTION_LABELS.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="intake-category" className="block text-xs font-medium text-slate-700 mb-1">
                Category
              </label>
              <select
                id="intake-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="intake-branch" className="block text-xs font-medium text-slate-700 mb-1">
                Tree Branch
              </label>
              <select
                id="intake-branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="intake-itype" className="block text-xs font-medium text-slate-700 mb-1">
                Integration Type
              </label>
              <select
                id="intake-itype"
                value={integrationType}
                onChange={(e) => setIntegrationType(e.target.value)}
                className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {INTEGRATION_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="intake-license" className="block text-xs font-medium text-slate-700 mb-1">
                License
              </label>
              <input
                id="intake-license"
                type="text"
                value={license}
                onChange={(e) => setLicense(e.target.value)}
                placeholder="MIT / Apache-2.0 / unknown"
                className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="intake-ram" className="block text-xs font-medium text-slate-700 mb-1">
                Idle RAM Footprint (MB)
              </label>
              <input
                id="intake-ram"
                type="number"
                min={0}
                max={32768}
                value={ramMb}
                onChange={(e) => setRamMb(Number(e.target.value))}
                className="w-full h-9 px-3 text-xs font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label htmlFor="intake-ram-gb" className="block text-xs font-medium text-slate-700 mb-1">
                Min Model RAM (GB)
              </label>
              <input
                id="intake-ram-gb"
                type="number"
                min={0}
                max={128}
                step={0.5}
                value={ramMinGb}
                onChange={(e) => setRamMinGb(Number(e.target.value))}
                className="w-full h-9 px-3 text-xs font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label htmlFor="intake-overlap" className="block text-xs font-medium text-slate-700 mb-1">
                Overlaps Existing Tool (Optional)
              </label>
              <input
                id="intake-overlap"
                type="text"
                value={overlapsTool}
                onChange={(e) => setOverlapsTool(e.target.value)}
                placeholder="e.g. gateway/router.py"
                className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="intake-path" className="block text-xs font-medium text-slate-700 mb-1">
                Integration Path Summary
              </label>
              <input
                id="intake-path"
                type="text"
                value={integrationPath}
                onChange={(e) => setIntegrationPath(e.target.value)}
                className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label htmlFor="intake-notes" className="block text-xs font-medium text-slate-700 mb-1">
                Engineering Notes &amp; Evidence
              </label>
              <input
                id="intake-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Concrete utility, constraints, verified facts"
                className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={riskFlag}
                onChange={(e) => setRiskFlag(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Flag security / credential hygiene risk</span>
            </label>
            {riskFlag && (
              <input
                type="text"
                value={riskReason}
                onChange={(e) => setRiskReason(e.target.value)}
                placeholder="Specify risk reason"
                aria-label="Risk reason"
                className="flex-1 min-w-[200px] h-8 px-3 text-xs border border-rose-300 rounded-md"
              />
            )}
          </div>
        </section>

        {/* Honest Video-to-Resource Extraction */}
        {isVideoStream && (
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Video-to-Resource Extraction ({sourceStream})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                State exact access level honestly; never claim to have watched a video if only metadata or description was inspected.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="vid-title" className="block text-xs font-medium text-slate-700 mb-1">
                  Exact Video Title
                </label>
                <input
                  id="vid-title"
                  type="text"
                  value={videoTitle}
                  onChange={(e) => setVideoTitle(e.target.value)}
                  className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="vid-url" className="block text-xs font-medium text-slate-700 mb-1">
                  Direct Video URL
                </label>
                <input
                  id="vid-url"
                  type="url"
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/shorts/..."
                  className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="vid-creator" className="block text-xs font-medium text-slate-700 mb-1">
                  Creator
                </label>
                <input
                  id="vid-creator"
                  type="text"
                  value={videoCreator}
                  onChange={(e) => setVideoCreator(e.target.value)}
                  placeholder="Channel name or unknown"
                  className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="vid-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Upload Date
                </label>
                <input
                  id="vid-date"
                  type="text"
                  value={videoDate}
                  onChange={(e) => setVideoDate(e.target.value)}
                  placeholder="YYYY-MM-DD or unknown"
                  className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="vid-access" className="block text-xs font-medium text-slate-700 mb-1">
                  Honest Access Level
                </label>
                <select
                  id="vid-access"
                  value={videoAccess}
                  onChange={(e) => setVideoAccess(e.target.value as VideoAccessLevel)}
                  className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="Watched/visually inspected">Watched/visually inspected</option>
                  <option value="Captions/transcript available">Captions/transcript available</option>
                  <option value="Description only">Description only</option>
                  <option value="Metadata only">Metadata only</option>
                </select>
              </div>
              <div>
                <label htmlFor="vid-match" className="block text-xs font-medium text-slate-700 mb-1">
                  Match Status
                </label>
                <select
                  id="vid-match"
                  value={videoMatch}
                  onChange={(e) => setVideoMatch(e.target.value as VideoMatchStatus)}
                  className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="Verified link">Verified link</option>
                  <option value="Likely match">Likely match</option>
                  <option value="Mentioned - not verified">Mentioned - not verified</option>
                  <option value="No repository link found">No repository link found</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="vid-takeaway" className="block text-xs font-medium text-slate-700 mb-1">
                Practical Engineering Takeaway
              </label>
              <input
                id="vid-takeaway"
                type="text"
                value={videoTakeaway}
                onChange={(e) => setVideoTakeaway(e.target.value)}
                className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </section>
        )}

        {/* Section 2: 100-Point Rubric */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                2. 100-Point Evaluation Rubric
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every dimension is strictly bounded; Freshness is tracked separately above.
              </p>
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {totalScore} / 100
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {RUBRIC_META.map((dim) => (
              <div key={dim.key} className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-6">
                  <label htmlFor={`rubric-${dim.key}`} className="text-xs font-medium text-slate-900">
                    {dim.label} (max {dim.max})
                  </label>
                  <p className="text-xs text-slate-500">{dim.description}</p>
                </div>
                <div className="sm:col-span-4">
                  <input
                    id={`rubric-${dim.key}`}
                    type="range"
                    min={0}
                    max={dim.max}
                    value={scores[dim.key]}
                    onChange={(e) =>
                      setScores((prev) => ({
                        ...prev,
                        [dim.key]: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-teal-700"
                  />
                </div>
                <div className="sm:col-span-2 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                  {scores[dim.key]} / {dim.max}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Live Usability Judge Preview */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4 lg:sticky lg:top-20">
        <div>
          <div className="text-xs font-medium text-slate-500">Live Usability Judge Preview</div>
          <div className={`mt-1 text-xl font-bold ${VERDICT_TEXT_CLASS[previewJudge.verdict]}`}>
            {VERDICT_LABELS[previewJudge.verdict]} ({previewJudge.verdict})
          </div>
        </div>

        <p className="text-xs text-slate-700 leading-relaxed">{previewJudge.verdict_reason}</p>

        <dl className="space-y-2 text-xs border-t border-slate-100 pt-3">
          <div className="flex justify-between">
            <dt className="text-slate-500">Rubric Total</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-900">
              {totalScore} / 100
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Freshness Track</dt>
            <dd className="text-slate-800">{freshness}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Idle RAM Gate</dt>
            <dd className="font-mono tabular-nums text-slate-800">
              {ramMb} MB (auto-graft &lt;= 50 MB)
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Action Hint</dt>
            <dd className="text-slate-800 text-right">{previewJudge.action_hint}</dd>
          </div>
        </dl>

        <button
          type="submit"
          disabled={busyAction !== null}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Save to Catalogue &amp; Evaluate Tree</span>
        </button>
      </aside>
    </form>
      )}
    </div>
  );
}
