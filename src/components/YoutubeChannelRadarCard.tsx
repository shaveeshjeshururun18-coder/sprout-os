import { useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  ExternalLink,
  Globe,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Tv,
} from 'lucide-react';
import {
  api,
  type FreeWebResearchResponse,
  type HiddenGemHuntResponse,
  type OverviewResponse,
  type YoutubeChannelsSweepResponse,
} from '../api';
import type { YoutubeChannelsStore } from '../lib/youtubeChannels';
import { AutopilotCard } from './AutopilotCard';
import { HistoricalVaultCard } from './HistoricalVaultCard';

interface YoutubeChannelRadarCardProps {
  data: OverviewResponse;
  busyAction: string | null;
  onRefreshOverview: () => Promise<void>;
  onExtractUrl?: (url: string, autoIntegrate: boolean) => Promise<void>;
}

export function YoutubeChannelRadarCard({
  data,
  busyAction,
  onRefreshOverview,
  onExtractUrl,
}: YoutubeChannelRadarCardProps) {
  const [localStore, setLocalStore] = useState<YoutubeChannelsStore | null>(null);
  const store = localStore ?? data.youtubeChannels ?? null;
  const addons = data.freeResearchAddons ?? [];
  const hiddenGemPacks = data.hiddenGemPacks ?? [];

  // Hidden-Gem Multi-Search Hunter state
  const [gemCustomQuery, setGemCustomQuery] = useState('');
  const [huntingAllGems, setHuntingAllGems] = useState(false);
  const [huntingPackId, setHuntingPackId] = useState<string | null>(null);
  const [autoTrackCreators, setAutoTrackCreators] = useState(true);
  const [gemError, setGemError] = useState<string | null>(null);
  const [gemResult, setGemResult] = useState<HiddenGemHuntResponse | null>(null);

  // YouTube Channel Radar state
  const [channelInput, setChannelInput] = useState('');
  const [channelFocus, setChannelFocus] = useState('');
  const [addingChannel, setAddingChannel] = useState(false);
  const [sweepingChannelId, setSweepingChannelId] = useState<string | null>(null);
  const [sweepingAll, setSweepingAll] = useState(false);
  const [saveAllQuality, setSaveAllQuality] = useState(true);
  const [forceRescan, setForceRescan] = useState(false);
  const [radarError, setRadarError] = useState<string | null>(null);
  const [sweepSummary, setSweepSummary] = useState<YoutubeChannelsSweepResponse | null>(null);
  const [showAllChannels, setShowAllChannels] = useState(false);
  const [showAllArchived, setShowAllArchived] = useState(false);

  // Zero-Key Free Web Research state
  const [ddgQuery, setDdgQuery] = useState('');
  const [searchingDdg, setSearchingDdg] = useState(false);
  const [ddgError, setDdgError] = useState<string | null>(null);
  const [ddgResult, setDdgResult] = useState<FreeWebResearchResponse | null>(null);

  // Free Addons Pack state
  const [installingAddonId, setInstallingAddonId] = useState<string | null>(null);
  const [installingAllAddons, setInstallingAllAddons] = useState(false);
  const [addonNotice, setAddonNotice] = useState<string | null>(null);
  const [addonError, setAddonError] = useState<string | null>(null);

  const channels = store?.channels ?? [];
  const enabledCount = channels.filter((c) => c.enabled).length;
  const recentVideos = store?.recentVideos ?? [];
  const visibleChannels = showAllChannels ? channels : channels.slice(0, 6);
  const visibleVideos = showAllArchived ? recentVideos : recentVideos.slice(0, 6);
  const installedAddonsCount = addons.filter((a) => a.installedInCatalogue).length;

  async function handleAddChannel(e: FormEvent) {
    e.preventDefault();
    if (!channelInput.trim()) {
      setRadarError('Enter a YouTube @handle, channel URL, video URL, or UC... channel ID.');
      return;
    }
    setRadarError(null);
    setAddingChannel(true);
    try {
      const res = await api.addYoutubeChannel(channelInput.trim(), channelFocus.trim() || undefined);
      setLocalStore(res.youtubeChannels);
      setChannelInput('');
      setChannelFocus('');
      await onRefreshOverview();
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : 'Unable to add YouTube channel.');
    } finally {
      setAddingChannel(false);
    }
  }

  async function handleToggleChannel(channelId: string, enabled: boolean) {
    setRadarError(null);
    try {
      const res = await api.toggleYoutubeChannel(channelId, enabled);
      setLocalStore(res.youtubeChannels);
      await onRefreshOverview();
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : 'Unable to update channel.');
    }
  }

  async function handleDeleteChannel(channelId: string) {
    setRadarError(null);
    try {
      const res = await api.deleteYoutubeChannel(channelId);
      setLocalStore(res.youtubeChannels);
      await onRefreshOverview();
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : 'Unable to remove channel.');
    }
  }

  async function handleSweepChannels(targetChannelId?: string) {
    setRadarError(null);
    if (targetChannelId) {
      setSweepingChannelId(targetChannelId);
    } else {
      setSweepingAll(true);
    }
    try {
      const res = await api.sweepYoutubeChannels({
        channelId: targetChannelId,
        forceRescan,
        saveAllQuality,
        autoGraftSafe: true,
      });
      setSweepSummary(res);
      setLocalStore(res.youtubeChannels);
      await onRefreshOverview();
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : 'YouTube channel radar sweep failed.');
    } finally {
      setSweepingAll(false);
      setSweepingChannelId(null);
    }
  }

  async function runDdgSearch(autoSave: boolean) {
    const q = ddgQuery.trim() || 'free mcp server agentic ai github';
    setDdgError(null);
    setSearchingDdg(true);
    try {
      const res = await api.runFreeWebResearch(q, autoSave);
      setDdgResult(res);
      if (autoSave && res.savedCount > 0) {
        await onRefreshOverview();
      }
    } catch (err) {
      setDdgError(err instanceof Error ? err.message : 'Zero-key web research failed.');
    } finally {
      setSearchingDdg(false);
    }
  }

  async function handleDdgSubmit(e: FormEvent) {
    e.preventDefault();
    await runDdgSearch(false);
  }

  async function handleInstallAddons(addonIds?: string[]) {
    setAddonError(null);
    setAddonNotice(null);
    if (addonIds && addonIds.length === 1) {
      setInstallingAddonId(addonIds[0]);
    } else {
      setInstallingAllAddons(true);
    }
    try {
      const res = await api.installFreeResearchPack({ addonIds, autoGraft: true });
      setAddonNotice(
        `Saved ${res.installedCount} free research addon(s) into catalogue.json and auto-grafted ${res.graftedCount} zero-RAM capability(ies).`,
      );
      await onRefreshOverview();
    } catch (err) {
      setAddonError(err instanceof Error ? err.message : 'Failed to install free research addons.');
    } finally {
      setInstallingAllAddons(false);
      setInstallingAddonId(null);
    }
  }

  async function handleHuntHiddenGems(
    packIds?: string[],
    opts: { useCustomOnly?: boolean; unlimitedDynamic?: boolean } = {},
  ) {
    setGemError(null);
    if (packIds && packIds.length === 1) {
      setHuntingPackId(packIds[0]);
    } else {
      setHuntingAllGems(true);
    }
    try {
      const res = await api.huntHiddenGems({
        packIds: opts.useCustomOnly || opts.unlimitedDynamic ? [] : packIds,
        customQuery: opts.unlimitedDynamic ? undefined : gemCustomQuery.trim() || undefined,
        unlimitedDynamic: opts.unlimitedDynamic,
        saveAllQuality,
        autoTrackCreators,
        autoGraftSafe: true,
      });
      setGemResult(res);
      setLocalStore(res.youtubeChannels);
      await onRefreshOverview();
    } catch (err) {
      setGemError(err instanceof Error ? err.message : 'Hidden-Gem multi-search hunt failed.');
    } finally {
      setHuntingAllGems(false);
      setHuntingPackId(null);
    }
  }

  function handleCustomGemSubmit(e: FormEvent) {
    e.preventDefault();
    if (!gemCustomQuery.trim()) {
      void handleHuntHiddenGems([], { unlimitedDynamic: true });
      return;
    }
    void handleHuntHiddenGems([], { useCustomOnly: true });
  }

  const isRadarBusy =
    sweepingAll ||
    sweepingChannelId !== null ||
    addingChannel ||
    huntingAllGems ||
    huntingPackId !== null ||
    busyAction !== null;

  return (
    <div className="space-y-5">
      {/* Offline Background Autopilot: Initial Boom -> Slow Unlimited Trickle */}
      <AutopilotCard
        data={data}
        busyAction={busyAction}
        onRefreshOverview={onRefreshOverview}
      />

      {/* All-Time Profitable Asset & Knowledge Vault (History -> 2026: GitHubs, PDFs, Docs, Videos & Shorts) */}
      <HistoricalVaultCard
        data={data}
        busyAction={busyAction}
        onRefreshOverview={onRefreshOverview}
      />

      {/* Section 0: Problem-Driven Hidden-Gem Multi-Search Hunter (Shorts + Videos + Web + GitHub) */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Compass className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Unlimited Hidden-Gem Hunter (Shorts, Videos, Web &amp; GitHub)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Rotates across 960+ dynamic problem searches (plus your custom queue and topics learned from existing repos) across YouTube Shorts, videos, DuckDuckGo, and GitHub—following moved repos and saving everything worth keeping.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isRadarBusy}
              onClick={() => void handleHuntHiddenGems([], { unlimitedDynamic: true })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Compass className={`w-3.5 h-3.5 ${huntingAllGems ? 'animate-spin' : ''}`} />
              <span>Hunt Next Unlimited Search</span>
            </button>
            <button
              type="button"
              disabled={isRadarBusy}
              onClick={() => void handleHuntHiddenGems()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${huntingAllGems ? 'animate-spin' : ''}`} />
              <span>{huntingAllGems ? 'Hunting...' : 'Hunt Starter Packs'}</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleCustomGemSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="gem-custom-query" className="sr-only">
            Custom problem-driven hidden gem search
          </label>
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="gem-custom-query"
              type="text"
              value={gemCustomQuery}
              onChange={(e) => setGemCustomQuery(e.target.value)}
              placeholder='Try a problem query: e.g. "run open weight models on normal laptop no GPU" or "free coding agent"'
              className="w-full h-9 pl-8 pr-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <button
            type="submit"
            disabled={isRadarBusy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Hunt Custom Query</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoTrackCreators}
              onChange={(e) => setAutoTrackCreators(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Auto-add newly discovered GitHub-sharing YouTube creators to Radar</span>
          </label>
        </div>

        {gemError && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
            {gemError}
          </div>
        )}

        {gemResult && (
          <div role="status" className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950 space-y-2">
            <div className="font-semibold">
              Ran {gemResult.youtubeQueriesRun} YouTube queries · inspected {gemResult.videosInspected} Shorts/videos · found {gemResult.reposFound} hidden GitHub repo(s) · saved {gemResult.savedToCatalogueCount} to Catalogue &amp; {gemResult.savedToWatchlistCount} to Watchlist
            </div>
            {(gemResult.newlyTrackedCreators.length > 0 || gemResult.followedMoves.length > 0 || gemResult.graftedCount > 0) && (
              <div className="font-mono text-[11px] text-emerald-900 space-y-0.5">
                {gemResult.newlyTrackedCreators.length > 0 && (
                  <div>
                    Auto-tracked new creators: {gemResult.newlyTrackedCreators.map((c) => `${c.name} (${c.handle})`).join(', ')}
                  </div>
                )}
                {gemResult.followedMoves.length > 0 && (
                  <div>
                    Followed moved repos: {gemResult.followedMoves.map((m) => `${m.from} -> ${m.to}`).join(', ')}
                  </div>
                )}
                {gemResult.graftedCount > 0 && (
                  <div>Zero-RAM safe capabilities auto-grafted: {gemResult.graftedCount}</div>
                )}
              </div>
            )}
            {gemResult.candidates.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] pt-1">
                {gemResult.candidates.slice(0, 10).map((c) => (
                  <a
                    key={c.canonicalId}
                    href={c.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-teal-900 hover:underline inline-flex items-center gap-1"
                  >
                    <span>{c.fullName}</span>
                    <span className="text-slate-600">({c.stars.toLocaleString('en-US')}★ · {c.totalScore}/100)</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {hiddenGemPacks.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {hiddenGemPacks.map((pack) => {
              const isHuntingThis = huntingPackId === pack.id;
              return (
                <div
                  key={pack.id}
                  className="border border-slate-200 rounded-md p-3 bg-slate-50/40 flex flex-col justify-between gap-2 text-xs"
                >
                  <div className="space-y-1">
                    <div className="font-semibold text-slate-900">{pack.label}</div>
                    <p className="text-slate-600 leading-relaxed">{pack.description}</p>
                    <div className="font-mono text-[11px] text-slate-500">
                      {pack.youtubeQueries.length} YT queries · {pack.webQueries.length} web · {pack.githubQueries.length} GitHub
                    </div>
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={isRadarBusy}
                      onClick={() => void handleHuntHiddenGems([pack.id])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 ${isHuntingThis ? 'animate-spin' : ''}`} />
                      <span>{isHuntingThis ? 'Hunting...' : 'Hunt Pack'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 1: Unlimited Quality YouTube Creator Channel Radar */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Tv className="w-4 h-4 text-teal-700 shrink-0" />
              <span>YouTube Creator Radar — Unlimited Quality Videos &amp; Shorts</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tracks active Agentic AI &amp; GitHub YouTube channels via zero-key Atom RSS (no daily cap). Every quality video, Short, and GitHub repo is archived and saved—whether usable on 8 GB RAM or staged/rejected for reference.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {enabledCount}/{channels.length} channels · {recentVideos.length} archived
            </span>
            <button
              type="button"
              disabled={isRadarBusy || enabledCount === 0}
              onClick={() => void handleSweepChannels()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sweepingAll ? 'animate-spin' : ''}`} />
              <span>{sweepingAll ? 'Sweeping All Channels...' : 'Sweep All Channels (Unlimited)'}</span>
            </button>
          </div>
        </div>

        {/* Radar Controls + Add Channel Form */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={saveAllQuality}
                onChange={(e) => setSaveAllQuality(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Always save all quality repos (usable + unusable)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={forceRescan}
                onChange={(e) => setForceRescan(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Rescan previously seen uploads</span>
            </label>
          </div>
          {store?.lastSweepAt && (
            <span className="font-mono text-[11px] text-slate-500">
              Last radar sweep: {store.lastSweepAt.replace('T', ' ').replace('Z', ' UTC')}
            </span>
          )}
        </div>

        <form onSubmit={handleAddChannel} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5">
            <label htmlFor="yt-add-channel" className="sr-only">
              YouTube channel handle, channel URL, or video URL
            </label>
            <input
              id="yt-add-channel"
              type="text"
              value={channelInput}
              onChange={(e) => setChannelInput(e.target.value)}
              placeholder="Add channel: @handle, youtube.com/@creator, or any video URL"
              className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div className="md:col-span-5">
            <label htmlFor="yt-add-focus" className="sr-only">
              Channel topic focus (optional)
            </label>
            <input
              id="yt-add-focus"
              type="text"
              value={channelFocus}
              onChange={(e) => setChannelFocus(e.target.value)}
              placeholder="Optional focus (e.g. MCP servers, agentic coding, open-source GitHub)"
              className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={isRadarBusy}
              className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingChannel ? 'Adding...' : 'Track Channel'}</span>
            </button>
          </div>
        </form>

        {radarError && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
            {radarError}
          </div>
        )}

        {sweepSummary && (
          <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950 space-y-1">
            <div className="font-semibold">
              Swept {sweepSummary.channelsChecked} channel(s) · read {sweepSummary.totalFeedEntriesRead} recent uploads · archived {sweepSummary.qualityVideosCaptured} quality video(s)/Shorts
            </div>
            <div className="font-mono text-[11px] text-emerald-900">
              Repos extracted: {sweepSummary.reposExtracted} · Saved to Catalogue (all verdicts): {sweepSummary.savedToCatalogueCount} · Saved to Watchlist: {sweepSummary.savedToWatchlistCount} · Zero-RAM auto-grafted: {sweepSummary.graftedCount} · Low-signal skipped: {sweepSummary.skippedLowSignal}
            </div>
            {sweepSummary.warnings.length > 0 && (
              <div className="text-amber-900 pt-1">
                Notes: {sweepSummary.warnings.slice(0, 3).join(' · ')}
              </div>
            )}
          </div>
        )}

        {/* Tracked Channels List */}
        {channels.length > 0 && (
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <ul className="divide-y divide-slate-200">
              {visibleChannels.map((ch) => {
                const isSweepingThis = sweepingChannelId === ch.channelId;
                return (
                  <li
                    key={ch.channelId}
                    className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex items-start gap-2.5 flex-1">
                      <input
                        type="checkbox"
                        checked={ch.enabled}
                        aria-label={`Enable radar tracking for ${ch.name}`}
                        onChange={(e) => void handleToggleChannel(ch.channelId, e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 shrink-0"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <a
                            href={`https://www.youtube.com/channel/${ch.channelId}`}
                            target="_blank"
                            rel="noreferrer"
                            className={`font-semibold inline-flex items-center gap-1 ${
                              ch.enabled ? 'text-slate-900 hover:text-teal-700' : 'text-slate-400 line-through'
                            }`}
                          >
                            <span>{ch.name}</span>
                            <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                          </a>
                          <span className="font-mono text-slate-500">{ch.handle}</span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {ch.qualityVideosSaved} quality vids · {ch.reposFoundTotal} repos
                          </span>
                        </div>
                        <p className="text-slate-500 truncate">{ch.focus}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-6 sm:pl-0">
                      <button
                        type="button"
                        disabled={isRadarBusy}
                        onClick={() => void handleSweepChannels(ch.channelId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className={`w-3 h-3 ${isSweepingThis ? 'animate-spin' : ''}`} />
                        <span>{isSweepingThis ? 'Sweeping...' : 'Sweep'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isRadarBusy}
                        onClick={() => void handleDeleteChannel(ch.channelId)}
                        aria-label={`Remove ${ch.name}`}
                        title={`Remove ${ch.name}`}
                        className="p-1.5 rounded border border-slate-200 text-slate-500 hover:text-rose-700 hover:border-rose-200 disabled:opacity-50 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {channels.length > 6 && (
              <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-mono tabular-nums">
                  Showing {visibleChannels.length} of {channels.length} tracked channels
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllChannels((prev) => !prev)}
                  className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900"
                >
                  {showAllChannels ? (
                    <>
                      <span>Show fewer</span>
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      <span>Show all {channels.length} channels</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Archived Quality Videos & Shorts */}
        {recentVideos.length > 0 && (
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900">
                Archived Quality Videos &amp; Shorts ({recentVideos.length} saved)
              </span>
              {recentVideos.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllArchived((prev) => !prev)}
                  className="font-medium text-teal-700 hover:text-teal-900"
                >
                  {showAllArchived ? 'Show latest 6' : `Show all ${recentVideos.length}`}
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-200">
              {visibleVideos.map((vid) => (
                <li key={vid.videoId} className="px-3.5 py-2.5 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium text-teal-800">{vid.stream}</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <a
                        href={vid.videoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                      >
                        <span>{vid.title}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                    </div>
                    <span className="font-mono tabular-nums text-slate-700 shrink-0">
                      Quality {vid.qualityScore}/100 · {vid.publishedAt}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500">
                    <span>{vid.channelName}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {vid.savedToCatalogueIds.length > 0
                        ? `Saved ${vid.savedToCatalogueIds.length} repo(s) to Catalogue`
                        : vid.savedToWatchlistId
                          ? 'Saved to Watchlist'
                          : 'Archived'}
                    </span>
                    {vid.extractedRepos.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-emerald-800">
                          {vid.extractedRepos.map((r) => `${r.owner}/${r.repo}`).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Section 2: Zero-Key Free Web Research & Free Addons Pack */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <PackagePlus className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Zero-Key Web Research &amp; Free Research Addons Pack</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live DuckDuckGo HTML web research + Jina Reader Markdown fallback built in (zero API keys), plus {addons.length} verified MIT/Apache-2.0 free web research MCPs, Obsidian MCP &amp; vault skills, YouTube transcript tools, free AI agent indexes, and no-card Free LLM API directories.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {installedAddonsCount}/{addons.length} in Catalogue
            </span>
            <button
              type="button"
              disabled={installingAllAddons || installingAddonId !== null || busyAction !== null}
              onClick={() => void handleInstallAddons()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className={`w-3.5 h-3.5 ${installingAllAddons ? 'animate-spin' : ''}`} />
              <span>
                {installingAllAddons ? 'Installing Pack...' : 'Install All Free Addons & Auto-Graft Safe'}
              </span>
            </button>
          </div>
        </div>

        {/* DuckDuckGo Zero-Key Live Web Research Bar */}
        <form onSubmit={handleDdgSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="ddg-free-query" className="sr-only">
            Zero-key DuckDuckGo web search query
          </label>
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="ddg-free-query"
              type="text"
              value={ddgQuery}
              onChange={(e) => setDdgQuery(e.target.value)}
              placeholder="Live zero-key web search: e.g. free mcp server youtube transcript github"
              className="w-full h-9 pl-8 pr-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={searchingDdg || busyAction !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Globe className={`w-3.5 h-3.5 ${searchingDdg ? 'animate-spin' : ''}`} />
              <span>{searchingDdg ? 'Searching Web...' : 'Search Web (Zero Key)'}</span>
            </button>
            <button
              type="button"
              disabled={searchingDdg || busyAction !== null}
              onClick={() => void runDdgSearch(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Search &amp; Save Repos</span>
            </button>
          </div>
        </form>

        {ddgError && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
            {ddgError}
          </div>
        )}

        {ddgResult && (
          <div className="border border-slate-200 rounded-md bg-slate-50/70 p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">
                {ddgResult.engine} · {ddgResult.results.length} results · {ddgResult.extractedRepos.length} GitHub repos
                {ddgResult.savedCount > 0 ? ` · Saved ${ddgResult.savedCount} to Catalogue` : ''}
              </div>
              <button
                type="button"
                onClick={() => setDdgResult(null)}
                className="text-slate-500 hover:text-slate-900 underline"
              >
                Clear
              </button>
            </div>
            {ddgResult.extractedRepos.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-emerald-800">
                <span className="text-slate-600 font-sans font-medium">Repos found:</span>
                {ddgResult.extractedRepos.slice(0, 8).map((r) => (
                  <a
                    key={r.url}
                    href={r.url}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:underline"
                  >
                    {r.owner}/{r.repo}
                  </a>
                ))}
              </div>
            )}
            <ul className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-md">
              {ddgResult.results.slice(0, 6).map((item) => (
                <li key={item.url} className="p-2.5 flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                    >
                      <span>{item.title}</span>
                      <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                    </a>
                    {item.snippet && <p className="text-slate-500 line-clamp-2">{item.snippet}</p>}
                  </div>
                  {onExtractUrl && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void onExtractUrl(item.url, false)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <span>Extract via Jina</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {addonError && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
            {addonError}
          </div>
        )}

        {addonNotice && (
          <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
            {addonNotice}
          </div>
        )}

        {/* Verified Free Addons Grid */}
        {addons.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {addons.map((addon) => {
              const isInstallingThis = installingAddonId === addon.id;
              return (
                <div
                  key={addon.id}
                  className="border border-slate-200 rounded-md p-3.5 bg-slate-50/40 flex flex-col justify-between gap-2.5 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={addon.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono font-semibold text-slate-900 hover:text-teal-700 inline-flex items-center gap-1 min-w-0"
                      >
                        <span className="truncate">{addon.name}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                      <span className="font-mono tabular-nums text-slate-600 shrink-0">
                        {addon.ramMb} MB
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                      <span className="font-medium text-teal-800">{addon.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-emerald-800">{addon.keyRequirement}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{addon.license}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{addon.integrationType}</span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">{addon.summary}</p>
                    {addon.hostedEndpoint && (
                      <div className="font-mono text-[11px] text-slate-500 truncate">
                        Hosted MCP: {addon.hostedEndpoint}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-end pt-1">
                    {addon.installedInCatalogue ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
                        <Check className="w-3.5 h-3.5" />
                        <span>In Catalogue</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={installingAllAddons || installingAddonId !== null || busyAction !== null}
                        onClick={() => void handleInstallAddons([addon.id])}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{isInstallingThis ? 'Installing...' : 'Install Addon'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
