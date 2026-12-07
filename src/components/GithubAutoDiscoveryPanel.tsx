import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  ExternalLink,
  Globe,
  Layers,
  Plus,
  RefreshCw,
  ScanSearch,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Video,
} from 'lucide-react';
import { api, type GithubDiscoverResponse, type OverviewResponse } from '../api';
import {
  BLUEPRINT_CATEGORIES,
  type DiscoveredGithubCandidate,
  type DiscoveryTrack,
} from '../lib/githubDiscovery';
import { RUBRIC_META } from '../lib/discoveryStore';
import type { ProjectEntry, WatchlistItem } from '../lib/types';
import type { WebDiscoveryItem } from '../lib/webDiscovery';
import { CrossTabClipperCard } from './CrossTabClipperCard';
import { YoutubeChannelRadarCard } from './YoutubeChannelRadarCard';
import { VERDICT_LABELS, VERDICT_TEXT_CLASS } from './verdictStyles';

interface GithubAutoDiscoveryPanelProps {
  data: OverviewResponse;
  sweepResult: GithubDiscoverResponse | null;
  sweepError: string | null;
  hasAutoSwept: boolean;
  busyAction: string | null;
  customQuery: string;
  onCustomQueryChange: (value: string) => void;
  scanStatus: string | null;
  onScanCurrentPage: () => void;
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
  onSaveSingle: (entry: ProjectEntry) => Promise<void>;
  onBulkSaveNew: (entries: ProjectEntry[]) => Promise<void>;
  onAddWatch: (item: Omit<WatchlistItem, 'canonical_id'>) => Promise<void>;
  onDeleteTasteTerm: (term: string) => Promise<void>;
  onEditInForm: (candidate: DiscoveredGithubCandidate) => void;
}

type InboxFilter = 'all' | 'new' | 'fresh' | 'evergreen';
type WebFeedFilter = 'all' | 'news' | 'models';
type YoutubeExtractResult = Awaited<ReturnType<typeof api.extractYoutubeRepos>>;

export function GithubAutoDiscoveryPanel({
  data,
  sweepResult,
  sweepError,
  hasAutoSwept,
  busyAction,
  customQuery,
  onCustomQueryChange,
  scanStatus,
  onScanCurrentPage,
  onRunSweep,
  onRunPipeline,
  onRunWebDiscovery,
  onCrawlAwesome,
  onRefreshOverview,
  onSaveSingle,
  onBulkSaveNew,
  onAddWatch,
  onDeleteTasteTerm,
  onEditInForm,
}: GithubAutoDiscoveryPanelProps) {
  const [category, setCategory] = useState<string>(sweepResult?.category || 'all');
  const [track, setTrack] = useState<DiscoveryTrack>(sweepResult?.track || 'both');
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [webFilter, setWebFilter] = useState<WebFeedFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const autoTriggeredRef = useRef(false);

  // YouTube / Shorts Video-to-Repo Auto-Extractor state
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [forceRefreshUrl, setForceRefreshUrl] = useState(false);
  const [extractingVideo, setExtractingVideo] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoResult, setVideoResult] = useState<YoutubeExtractResult | null>(null);

  // Official MCP Registry direct feed state
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [registryItems, setRegistryItems] = useState<WebDiscoveryItem[]>([]);

  // Automatically fetch live GitHub repos on first visit so the user never has to start from an empty screen
  useEffect(() => {
    if (!hasAutoSwept && !sweepResult && !autoTriggeredRef.current && busyAction === null) {
      autoTriggeredRef.current = true;
      void onRunSweep({
        category: 'all',
        track: 'both',
        query: '',
        autoSave: false,
      });
    }
  }, [hasAutoSwept, sweepResult, busyAction, onRunSweep]);

  async function handleFetchOfficialRegistry() {
    setRegistryLoading(true);
    setRegistryError(null);
    try {
      const res = await api.fetchMcpRegistry(customQuery.trim() || undefined);
      setRegistryItems(res.items);
    } catch (err) {
      setRegistryError(err instanceof Error ? err.message : 'Unable to reach Official MCP Registry.');
    } finally {
      setRegistryLoading(false);
    }
  }

  async function extractTargetUrl(targetUrl: string, autoIntegrate: boolean) {
    if (!targetUrl.trim()) {
      setVideoError('Paste any website, news article, YouTube video, YouTube Shorts, or docs URL first.');
      return;
    }
    setYoutubeUrl(targetUrl.trim());
    setVideoError(null);
    setExtractingVideo(true);
    try {
      const res = await api.extractYoutubeRepos(targetUrl.trim(), autoIntegrate, forceRefreshUrl);
      setVideoResult(res);
      if (autoIntegrate && (res.savedCount > 0 || (res.watchSavedCount ?? 0) > 0 || (res.graftedCount ?? 0) > 0)) {
        await onRefreshOverview();
      }
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Unable to extract source resources.');
    } finally {
      setExtractingVideo(false);
    }
  }

  async function runYoutubeExtract(autoIntegrate: boolean) {
    await extractTargetUrl(youtubeUrl, autoIntegrate);
  }

  async function handleExtractYoutube(e: FormEvent) {
    e.preventDefault();
    await runYoutubeExtract(false);
  }

  const enrichedCandidates = useMemo(() => {
    if (!sweepResult) return [];
    return sweepResult.candidates.map((cand) => {
      const existingProj = data.catalogue.projects[cand.canonicalId];
      const existingWatch = data.watchlist.items[cand.canonicalId];
      const duplicateStatus: DiscoveredGithubCandidate['duplicateStatus'] = existingProj
        ? 'in_catalogue'
        : existingWatch
          ? 'in_watchlist'
          : 'new';
      return {
        ...cand,
        duplicateStatus,
        existingScore: existingProj?.total_score ?? cand.existingScore,
      };
    });
  }, [sweepResult, data.catalogue.projects, data.watchlist.items]);

  const newQualifyingCandidates = useMemo(
    () =>
      enrichedCandidates.filter(
        (c) => c.duplicateStatus === 'new' && !c.archived && !c.entry.risk_flag && c.totalScore >= 65,
      ),
    [enrichedCandidates],
  );

  const visibleCandidates = useMemo(() => {
    return enrichedCandidates.filter((c) => {
      if (filter === 'new') return c.duplicateStatus === 'new';
      if (filter === 'fresh') return c.track === 'fresh';
      if (filter === 'evergreen') return c.track === 'evergreen';
      return true;
    });
  }, [enrichedCandidates, filter]);

  const counts = useMemo(
    () => ({
      total: enrichedCandidates.length,
      newCount: enrichedCandidates.filter((c) => c.duplicateStatus === 'new').length,
      inCatalogueCount: enrichedCandidates.filter((c) => c.duplicateStatus === 'in_catalogue').length,
      freshCount: enrichedCandidates.filter((c) => c.track === 'fresh').length,
      evergreenCount: enrichedCandidates.filter((c) => c.track === 'evergreen').length,
    }),
    [enrichedCandidates],
  );

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void onRunSweep({
      category,
      track,
      query: customQuery.trim(),
      autoSave: false,
      forceRefresh: true,
    });
  }

  const isFetching = busyAction === 'github-discover';
  const isBulkSaving = busyAction === 'bulk-save';

  return (
    <div className="space-y-5">
      {/* Phase 1.4 Checkpointed Sweep Recovery Banner */}
      {data.checkpoint && (
        <section
          role="status"
          className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-semibold">
              Incomplete discovery sweep checkpoint detected ({data.checkpoint.completed_stages.length} stage(s) saved)
            </div>
            <div className="font-mono text-[11px] text-amber-900">
              Completed: {data.checkpoint.completed_stages.join(', ') || 'none'}
              {data.checkpoint.pending_stages && data.checkpoint.pending_stages.length > 0
                ? ` · Pending: ${data.checkpoint.pending_stages.join(', ')}`
                : ''}
              {data.checkpoint.lastError ? ` · Last error: ${data.checkpoint.lastError}` : ''}
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void onRunPipeline({
                category: data.checkpoint?.category || category,
                query: data.checkpoint?.query || customQuery.trim(),
                resume: true,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-amber-800 text-white hover:bg-amber-900 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Resume Last Sweep</span>
          </button>
        </section>
      )}

      {/* Phase 1.1 Cross-Tab Clipper + A2A v1.0 Probe + Experimental WebMCP */}
      <CrossTabClipperCard
        data={data}
        busyAction={busyAction}
        onInjectClippedRepos={(repoQuery) => {
          onCustomQueryChange(repoQuery);
          void onRunSweep({
            category: 'all',
            track: 'both',
            query: repoQuery,
            autoSave: false,
            forceRefresh: true,
          });
        }}
        onRefreshOverview={onRefreshOverview}
        onDeleteTasteTerm={onDeleteTasteTerm}
      />

      {/* Unlimited Quality YouTube Creator Radar + Zero-Key Web Research & Free Addons Pack */}
      <YoutubeChannelRadarCard
        data={data}
        busyAction={busyAction}
        onRefreshOverview={onRefreshOverview}
        onExtractUrl={extractTargetUrl}
      />

      {/* Websites, News, YouTube Shorts & Docs Extractor */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Websites, Internet News, YouTube &amp; Shorts Extractor
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Paste any AI website, news article, docs URL, YouTube video, or YouTube Short to extract linked GitHub repos, MCP packages, and Hugging Face models (cached 24h to preserve quotas).
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={forceRefreshUrl}
              onChange={(e) => setForceRefreshUrl(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Force Refresh (bypass 24h cache)</span>
          </label>
        </div>

        <form onSubmit={handleExtractYoutube} className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="yt-extract-url" className="sr-only">
            Website, news article, YouTube Short, video, or docs URL
          </label>
          <div className="relative flex-1">
            <Video className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="yt-extract-url"
              type="url"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="https://... (AI news site, docs, Hugging Face, YouTube Short, or video URL)"
              className="w-full h-9 pl-8 pr-3 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={extractingVideo || busyAction !== null}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${extractingVideo ? 'animate-spin' : ''}`} />
              <span>{extractingVideo ? 'Extracting...' : 'Extract GitHub Repos'}</span>
            </button>
            <button
              type="button"
              disabled={extractingVideo || busyAction !== null}
              onClick={() => void runYoutubeExtract(true)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Extract &amp; Auto-Integrate</span>
            </button>
          </div>
        </form>

        {videoResult && (videoResult.savedCount > 0 || (videoResult.graftedCount ?? 0) > 0 || (videoResult.watchSavedCount ?? 0) > 0) && (
          <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
            Auto-integrated {videoResult.savedCount} repository(ies) into catalogue.json, logged {videoResult.watchSavedCount ?? 0} MCP/docs lead(s) to watchlist.json, and auto-grafted {videoResult.graftedCount ?? 0} zero-RAM capability(ies).
          </div>
        )}

        {videoError && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
            {videoError}
          </div>
        )}

        {videoResult && (
          <div className="border border-slate-200 rounded-md bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
              <div className="space-y-0.5 min-w-0 flex-1">
                <div className="font-semibold text-slate-900">{videoResult.video.title}</div>
                <div className="text-slate-600">
                  {videoResult.video.stream} · Source: {videoResult.video.creator} · Date:{' '}
                  <span className="font-mono">{videoResult.video.uploadDate}</span> · Access:{' '}
                  <span className="font-medium text-slate-800">{videoResult.video.accessLevel}</span> · Match:{' '}
                  <span className="font-medium text-teal-800">{videoResult.video.matchStatus}</span>
                </div>
                {videoResult.video.descriptionSnippet && (
                  <p className="text-slate-600 pt-1 leading-relaxed">
                    {videoResult.video.descriptionSnippet}
                  </p>
                )}
                {videoResult.video.transcriptSnippet && (
                  <p className="text-slate-500 pt-0.5 leading-relaxed">
                    <span className="font-medium text-slate-700">Captions:</span>{' '}
                    {videoResult.video.transcriptSnippet}
                  </p>
                )}
              </div>
              <a
                href={videoResult.video.videoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline shrink-0"
              >
                <span>Open source</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {videoResult.securityFindings && videoResult.securityFindings.length > 0 && (
              <div role="alert" className="p-2.5 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-900 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
                <div>
                  <span className="font-semibold">Pre-Graft Security Audit:</span>{' '}
                  {videoResult.securityFindings.map((f) => `${f.rule} (${f.detail})`).join(' · ')}
                </div>
              </div>
            )}

            {videoResult.extractedResources && videoResult.extractedResources.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-800">
                  Extracted MCPs, Packages, Models &amp; Docs ({videoResult.extractedResources.length})
                </div>
                <ul className="divide-y divide-slate-100">
                  {videoResult.extractedResources.map((res) => (
                    <li
                      key={`${res.kind}:${res.url}:${res.label}`}
                      className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium text-teal-800 uppercase tracking-wide text-[11px]">
                          {res.kind.replace('_', ' ')}
                        </span>
                        <a
                          href={res.url}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono font-medium text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                        >
                          <span>{res.label}</span>
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                        </a>
                        {res.installCommand && (
                          <code className="px-1.5 py-0.5 bg-slate-100 text-slate-800 rounded font-mono text-[11px]">
                            {res.installCommand}
                          </code>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {res.searchQuery && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => {
                              onCustomQueryChange(res.searchQuery || '');
                              void onRunSweep({
                                category: 'all',
                                track: 'both',
                                query: res.searchQuery || '',
                                autoSave: false,
                                forceRefresh: true,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Search className="w-3 h-3" />
                            <span>Find Repo</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            void onAddWatch({
                              name: res.label,
                              url: res.url,
                              status: 'watch',
                              reason: `Extracted (${res.kind}) from ${videoResult.video.title}${res.installCommand ? ` — ${res.installCommand}` : ''}`,
                              source_stream:
                                videoResult.video.stream === 'YouTube Shorts'
                                  ? 'YouTube Shorts'
                                  : videoResult.video.stream === 'YouTube Long-Form'
                                    ? 'YouTube Long-Form'
                                    : 'Official Docs',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          <BookmarkPlus className="w-3 h-3" />
                          <span>Watch</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {videoResult.candidates.length === 0 ? (
              <div className="text-xs text-slate-600">
                No direct GitHub repository link was exposed in accessible page metadata ({videoResult.video.accessLevel}). You can log it on the Watchlist as <span className="font-mono">mentioned-not-verified</span>.
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-md">
                {videoResult.candidates.map((rawCand) => {
                  const inCat = Boolean(data.catalogue.projects[rawCand.canonicalId]);
                  return (
                    <li key={rawCand.canonicalId} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs">
                          <a
                            href={rawCand.htmlUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono font-semibold text-slate-900 hover:text-teal-700"
                          >
                            <span>{rawCand.fullName}</span>
                            <ExternalLink className="w-3 h-3 text-slate-400" />
                          </a>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {rawCand.stars.toLocaleString('en-US')} stars
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono text-slate-700">{rawCand.licenseDisplay}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {rawCand.totalScore}/100
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className={`font-medium ${VERDICT_TEXT_CLASS[rawCand.verdict.verdict]}`}>
                            {VERDICT_LABELS[rawCand.verdict.verdict]}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">{rawCand.description}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {inCat ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md whitespace-nowrap">
                            <Check className="w-3.5 h-3.5" />
                            <span>In Catalogue</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void onSaveSingle(rawCand.entry)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add to Catalogue</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditInForm(rawCand)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Score</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Search Controls Card */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Automated Omni-Channel Discovery (GitHub + Web News + Models + YouTube)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Sweeps GitHub (Fresh + Evergreen), live internet news &amp; websites (Hacker News, Web News, Dev.to), Hugging Face AI models &amp; papers, and YouTube Shorts/Videos—scoring and auto-grafting zero-RAM capabilities.
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label htmlFor="gh-category" className="block text-xs font-medium text-slate-700 mb-1">
              Blueprint Capability Category
            </label>
            <select
              id="gh-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {BLUEPRINT_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="gh-track" className="block text-xs font-medium text-slate-700 mb-1">
              Discovery Track
            </label>
            <select
              id="gh-track"
              value={track}
              onChange={(e) => setTrack(e.target.value as DiscoveryTrack)}
              className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="both">Both Tracks (Fresh + Evergreen)</option>
              <option value="fresh">Track A: Fresh Releases &amp; Updates</option>
              <option value="evergreen">Track B: Evergreen (Any Age)</option>
            </select>
          </div>

          <div className="md:col-span-5">
            <label htmlFor="gh-custom-query" className="block text-xs font-medium text-slate-700 mb-1">
              Optional Capability Keyword Override
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="gh-custom-query"
                type="text"
                value={customQuery}
                onChange={(e) => onCustomQueryChange(e.target.value)}
                placeholder="e.g. mcp server, code graph, or click Scan Page..."
                className="w-full h-9 pl-8 pr-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void onRunPipeline({
                    category,
                    query: customQuery.trim(),
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'full-pipeline' ? 'animate-spin' : ''}`} />
                <span>
                  {busyAction === 'full-pipeline'
                    ? 'Running Full Auto-Pipeline...'
                    : 'Run Full Auto-Pipeline (All Sources + Graft)'}
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void onRunWebDiscovery({
                    category,
                    query: customQuery.trim(),
                    autoSave: true,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Globe className={`w-3.5 h-3.5 ${busyAction === 'web-discover' ? 'animate-spin' : ''}`} />
                <span>{busyAction === 'web-discover' ? 'Scanning Web & Models...' : 'Scan Web, News & Models'}</span>
              </button>

              <button
                type="submit"
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                <span>{isFetching ? 'Fetching GitHub Repos...' : 'Fetch GitHub Repos'}</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void onRunSweep({
                    category,
                    track,
                    query: customQuery.trim(),
                    autoSave: true,
                    forceRefresh: true,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Fetch &amp; Auto-Integrate New</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void onCrawlAwesome({
                    category,
                    autoSave: false,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Layers className={`w-3.5 h-3.5 ${busyAction === 'awesome-crawl' ? 'animate-spin' : ''}`} />
                <span>{busyAction === 'awesome-crawl' ? 'Crawling Awesome Lists...' : 'Crawl Awesome Lists'}</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null || registryLoading}
                onClick={() => void handleFetchOfficialRegistry()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Globe className={`w-3.5 h-3.5 ${registryLoading ? 'animate-spin' : ''}`} />
                <span>{registryLoading ? 'Loading MCP Registry...' : 'Official MCP Registry'}</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onScanCurrentPage}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <ScanSearch className="w-3.5 h-3.5" />
                <span>Scan Page</span>
              </button>
            </div>

            <p className="text-xs text-slate-500">
              {scanStatus || 'Zero-RAM skills/CLIs/remote MCPs auto-graft safely; security-flagged items are blocked before staging.'}
            </p>
          </div>
        </form>

        {registryError && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
            {registryError}
          </div>
        )}

        {registryItems.length > 0 && (
          <div className="border border-slate-200 rounded-md bg-slate-50/70 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                Official MCP Registry (registry.modelcontextprotocol.io · {registryItems.length} latest)
              </span>
              <button
                type="button"
                onClick={() => setRegistryItems([])}
                className="text-slate-500 hover:text-slate-900 underline"
              >
                Hide
              </button>
            </div>
            <ul className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-md text-xs">
              {registryItems.slice(0, 8).map((item) => (
                <li key={item.id} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono font-semibold text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                    >
                      <span>{item.title}</span>
                      <ExternalLink className="w-3 h-3 text-slate-400" />
                    </a>
                    <div className="text-slate-500 truncate">{item.summary}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void onAddWatch({
                        name: item.title,
                        url: item.url,
                        status: 'watch',
                        reason: `Official MCP Registry (${item.publishedAt}) — ${item.publisher}`,
                        source_stream: 'Official Docs',
                        trigger: { kind: 'remote_mcp_available' },
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <BookmarkPlus className="w-3 h-3" />
                    <span>Watch</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {sweepError && (
        <div role="alert" className="p-4 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
          <div>
            <div className="font-semibold">GitHub discovery request did not complete</div>
            <div className="mt-0.5">{sweepError}</div>
          </div>
        </div>
      )}

      {sweepResult?.warnings && sweepResult.warnings.length > 0 && (
        <div role="status" className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
          {sweepResult.warnings.join(' · ')}
        </div>
      )}

      {/* Discovered YouTube Shorts & Long-Form Videos from Full Pipeline */}
      {sweepResult?.videoDiscoveries && sweepResult.videoDiscoveries.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Discovered YouTube Shorts &amp; Long-Form Videos ({sweepResult.videoDiscoveries.length})
            </h3>
            {sweepResult.reportFilename && (
              <span className="text-xs font-mono text-teal-800">
                Report updated: {sweepResult.reportFilename}
              </span>
            )}
          </div>
          <ul className="divide-y divide-slate-100">
            {sweepResult.videoDiscoveries.map((vd) => (
              <li key={vd.videoId} className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-teal-800">{vd.stream}</span>
                  <span className="text-slate-300">·</span>
                  <a
                    href={vd.videoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                  >
                    <span>{vd.title}</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-500">{vd.creator}</span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono text-slate-500">{vd.uploadDate}</span>
                </div>
                <div className="text-xs text-slate-600 shrink-0">
                  {vd.accessLevel} · <span className="font-medium text-slate-800">{vd.matchStatus}</span> ({vd.repoCount} repos)
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Live Internet News, Websites & Agentic AI Models */}
      {((sweepResult?.webNews && sweepResult.webNews.length > 0) ||
        (sweepResult?.aiModels && sweepResult.aiModels.length > 0)) && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Live Internet News, Websites &amp; Agentic AI Models (
                {(sweepResult.webNews?.length ?? 0) + (sweepResult.aiModels?.length ?? 0)})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Real-time developer news, websites, daily AI papers, and Hugging Face models—click Extract Site to pull linked GitHub repos &amp; MCPs.
              </p>
            </div>
            <div
              className="inline-flex p-0.5 bg-slate-100 rounded-md"
              role="group"
              aria-label="Filter web news and models"
            >
              {(
                [
                  ['all', `All (${(sweepResult.webNews?.length ?? 0) + (sweepResult.aiModels?.length ?? 0)})`],
                  ['news', `Web & News (${sweepResult.webNews?.length ?? 0})`],
                  ['models', `AI Models (${sweepResult.aiModels?.length ?? 0})`],
                ] as Array<[WebFeedFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setWebFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    webFilter === key
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            {(webFilter === 'all' || webFilter === 'news') &&
              (sweepResult.webNews ?? []).map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-slate-50/60"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-teal-800">
                        {item.sources && item.sources.length > 1
                          ? item.sources.join(' + ')
                          : item.source}
                      </span>
                      {item.socialProofScore && item.socialProofScore > 10 && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-emerald-800">
                            Social Proof {item.socialProofScore}
                          </span>
                        </>
                      )}
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                      >
                        <span>{item.title}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-slate-500">
                      <span>{item.publisher}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{item.publishedAt}</span>
                      {item.scoreMetric && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">{item.scoreMetric}</span>
                        </>
                      )}
                      {item.linkedGithubRepos.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-emerald-800 font-medium">
                            {item.linkedGithubRepos.map((r) => `${r.owner}/${r.repo}`).join(', ')}
                          </span>
                        </>
                      )}
                    </div>
                    {item.securityFindings && item.securityFindings.length > 0 && (
                      <div className="text-rose-700 font-medium flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.securityFindings.map((f) => f.rule).join(' · ')}</span>
                      </div>
                    )}
                    {item.summary && (
                      <p className="text-slate-600 line-clamp-2">{item.summary}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={extractingVideo || busyAction !== null}
                      onClick={() => void extractTargetUrl(item.url, true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Globe className="w-3 h-3" />
                      <span>Extract Site</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void onAddWatch({
                          name: item.title.slice(0, 120),
                          url: item.url,
                          status: 'watch',
                          reason: `${(item.sources ?? [item.source]).join(' + ')} (${item.publishedAt}) — ${item.publisher}`,
                          source_stream: item.stream,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      <span>Watch</span>
                    </button>
                  </div>
                </div>
              ))}

            {(webFilter === 'all' || webFilter === 'models') &&
              (sweepResult.aiModels ?? []).map((model) => (
                <div
                  key={model.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-slate-50/60"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-slate-800">HF Model</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <a
                        href={model.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono font-semibold text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                      >
                        <span>{model.modelId}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-600">{model.pipelineTag}</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span
                        className={`font-medium ${
                          model.fitsLocalHost ? 'text-emerald-800' : 'text-amber-800'
                        }`}
                      >
                        {model.hardwareTag}
                        {model.parameterHint
                          ? ` (${model.parameterHint}${model.quantHint ? ` · ${model.quantHint}` : ''} · ~${model.estimatedRamGb} GB)`
                          : ''}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-slate-500">
                      <span className="font-mono">{model.license}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{model.likes.toLocaleString('en-US')} likes</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{model.downloads.toLocaleString('en-US')} downloads</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">updated {model.updatedAt}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void onAddWatch({
                          name: model.modelId,
                          url: model.url,
                          status: model.fitsLocalHost ? 'verified' : 'watch',
                          reason: `HF ${model.pipelineTag} (${model.parameterHint || 'size unknown'}, ${model.license}) · ${model.likes} likes`,
                          source_stream: 'Papers / Models / Datasets',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      <span>Watch</span>
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Loading skeleton */}
      {(isFetching || busyAction === 'full-pipeline' || busyAction === 'web-discover') && !sweepResult && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
          <div className="h-4 w-64 bg-slate-100 rounded" />
          <div className="h-12 w-full bg-slate-100 rounded" />
          <div className="h-12 w-full bg-slate-100 rounded" />
          <div className="h-12 w-full bg-slate-100 rounded" />
        </div>
      )}

      {/* Candidate Inbox */}
      {sweepResult && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {/* Inbox toolbar */}
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div
                className="inline-flex p-0.5 bg-slate-100 rounded-md"
                role="group"
                aria-label="Filter discovered repositories"
              >
                {(
                  [
                    ['all', `All (${counts.total})`],
                    ['new', `New (${counts.newCount})`],
                    ['fresh', `Track A: Fresh (${counts.freshCount})`],
                    ['evergreen', `Track B: Evergreen (${counts.evergreenCount})`],
                  ] as Array<[InboxFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      filter === key
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {counts.inCatalogueCount} in catalogue
                {sweepResult.summary.preFilteredCount ? ` · ${sweepResult.summary.preFilteredCount} pre-filtered` : ''}
                {sweepResult.summary.etag304Count ? ` · ${sweepResult.summary.etag304Count} 304 cached` : ''}
                {sweepResult.summary.securityBlockedCount ? ` · ${sweepResult.summary.securityBlockedCount} security-blocked` : ''}
                {' · '}synced {sweepResult.fetchedAt.slice(11, 19)} UTC
              </span>
            </div>

            {newQualifyingCandidates.length > 0 && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void onBulkSaveNew(newQualifyingCandidates.map((c) => c.entry))}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {isBulkSaving
                    ? 'Saving to Catalogue...'
                    : `Add All New to Catalogue (${newQualifyingCandidates.length})`}
                </span>
              </button>
            )}
          </div>

          {/* Candidate Rows */}
          {visibleCandidates.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No repositories match the current filter. Switch filters or run a broader capability query above.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200">
              {visibleCandidates.map((cand) => {
                const isExpanded = expandedId === cand.canonicalId;
                const hardwareTone =
                  cand.hardwareTag === 'Zero-RAM Safe'
                    ? 'text-emerald-800'
                    : cand.hardwareTag === 'Host Exceeded' || cand.hardwareTag === 'Heavy RAM/VRAM (>2GB)'
                      ? 'text-amber-800'
                      : 'text-slate-700';
                return (
                  <li key={cand.canonicalId} className="p-4 hover:bg-slate-50/60 transition-colors">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      {/* Left: Repo Identity, Verified Facts, Integration Inference */}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <a
                            href={cand.htmlUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-sm font-semibold text-slate-900 hover:text-teal-700 font-mono"
                          >
                            <span>{cand.fullName}</span>
                            <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </a>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span
                            className={`text-xs font-medium ${
                              cand.track === 'fresh' ? 'text-teal-700' : 'text-slate-700'
                            }`}
                          >
                            {cand.track === 'fresh' ? 'Track A: Fresh' : 'Track B: Evergreen'}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="text-xs text-slate-600">{cand.ageLabel}</span>
                          {cand.etag304 && (
                            <>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className="text-xs font-mono text-slate-500">304 ETag</span>
                            </>
                          )}
                          {cand.archived && (
                            <>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className="text-xs font-semibold text-rose-700">Archived</span>
                            </>
                          )}
                        </div>

                        <p className="text-xs text-slate-700 leading-relaxed line-clamp-2">
                          {cand.description}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          <span className="font-mono tabular-nums text-slate-700">
                            {cand.stars.toLocaleString('en-US')} stars
                            {cand.starVelocityPerWeek >= 1 ? ` (+${Math.round(cand.starVelocityPerWeek)}/wk)` : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{cand.language}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              cand.hasIdentifiedLicense
                                ? 'font-mono text-slate-700'
                                : 'font-medium text-amber-700'
                            }
                          >
                            {cand.licenseDisplay}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">pushed {cand.pushedAt}</span>
                          <span aria-hidden="true">·</span>
                          <span>{cand.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {cand.integrationType} (~{cand.ramFootprintMb} MB)
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`inline-flex items-center gap-1 font-medium ${hardwareTone}`}>
                            <Cpu className="w-3 h-3 shrink-0" />
                            <span>{cand.hardwareTag}</span>
                          </span>
                          {cand.entry.openssf_score !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-teal-800 font-medium">
                                OpenSSF {cand.entry.openssf_score.toFixed(1)}/10
                              </span>
                            </>
                          )}
                        </div>

                        {cand.fingerprint && cand.fingerprint.detectedStack !== 'unknown' && (
                          <div className="text-xs text-slate-600 font-mono">
                            Fingerprint: {cand.fingerprint.detectedStack}
                            {cand.fingerprint.heavyDeps.length > 0 ? ` · heavy: ${cand.fingerprint.heavyDeps.join(', ')}` : ''}
                            {cand.fingerprint.mcpDeps.length > 0 ? ` · mcp: ${cand.fingerprint.mcpDeps.slice(0, 3).join(', ')}` : ''}
                          </div>
                        )}

                        {cand.semanticOverlap && (
                          <div className="text-xs text-amber-800">
                            Semantic overlap with active tree tool: <span className="font-mono font-medium">{cand.semanticOverlap.overlappedName}</span> ({Math.round(cand.semanticOverlap.similarity * 100)}% similarity)
                          </div>
                        )}

                        {cand.securityFindings && cand.securityFindings.length > 0 && (
                          <div className="text-xs text-rose-700 font-medium flex items-center gap-1">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Security Audit: {cand.securityFindings.map((f) => `${f.severity.toUpperCase()} — ${f.rule}`).join(' · ')}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Right: Pre-Score, Verdict, Actions */}
                      <div className="flex flex-wrap lg:flex-nowrap items-center justify-between lg:justify-end gap-4 shrink-0">
                        <div className="text-left lg:text-right">
                          <div className="text-sm font-bold font-mono tabular-nums text-slate-900">
                            {cand.totalScore} / 100
                            <span className="ml-2 text-xs font-normal font-sans text-slate-600">
                              {cand.action}
                            </span>
                          </div>
                          <div className={`text-xs font-medium mt-0.5 ${VERDICT_TEXT_CLASS[cand.verdict.verdict]}`}>
                            {VERDICT_LABELS[cand.verdict.verdict]} · Confidence: {cand.confidence}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {cand.duplicateStatus === 'in_catalogue' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md whitespace-nowrap">
                              <Check className="w-3.5 h-3.5" />
                              <span>In Catalogue</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void onSaveSingle(cand.entry)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add to Catalogue</span>
                            </button>
                          )}

                          {cand.duplicateStatus === 'new' && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() =>
                                void onAddWatch({
                                  name: cand.fullName,
                                  url: cand.htmlUrl,
                                  status: 'watch',
                                  reason: `${cand.ageLabel}; ${cand.action}; ${cand.licenseDisplay} — ${cand.description.slice(0, 120)}`,
                                  source_stream: cand.track === 'evergreen' ? 'GitHub Evergreen' : 'GitHub Fresh',
                                })
                              }
                              title="Add to Watchlist"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <BookmarkPlus className="w-3.5 h-3.5" />
                              <span>Watch</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onEditInForm(cand)}
                            title="Load into Manual Intake to customize rubric scores"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>Score</span>
                          </button>

                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-label={`Toggle rubric details for ${cand.fullName}`}
                            onClick={() => setExpandedId(isExpanded ? null : cand.canonicalId)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Expandable Evidence & 7-Dimension Breakdown */}
                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
                        <div className="lg:col-span-7 space-y-1.5">
                          <div className="font-medium text-slate-800">
                            Verified Evidence &amp; Integration Path
                          </div>
                          <p className="text-slate-600 leading-relaxed">{cand.reasoning}</p>
                          <div className="text-slate-600">
                            <span className="font-medium text-slate-800">Path:</span>{' '}
                            {cand.integrationPath}
                          </div>
                          <div className="text-slate-600">
                            <span className="font-medium text-slate-800">Judge Verdict:</span>{' '}
                            {cand.verdict.verdict_reason}
                          </div>
                          {cand.homepage && (
                            <div>
                              <a
                                href={cand.homepage}
                                target="_blank"
                                rel="noreferrer"
                                className="text-teal-700 hover:underline font-mono"
                              >
                                Docs / Homepage: {cand.homepage}
                              </a>
                            </div>
                          )}
                        </div>
                        <div className="lg:col-span-5">
                          <div className="font-medium text-slate-800 mb-1.5">
                            100-Point Rubric Breakdown
                          </div>
                          <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                            {RUBRIC_META.map((dim) => (
                              <div key={dim.key} className="flex justify-between gap-2">
                                <dt className="text-slate-500 truncate">{dim.label}</dt>
                                <dd className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                                  {cand.scores[dim.key]}/{dim.max}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
