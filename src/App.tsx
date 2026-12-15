import { useCallback, useEffect, useState } from 'react';
import { Menu, Power, RefreshCw } from 'lucide-react';
import { api, type GithubDiscoverResponse, type OverviewResponse } from './api';
import { CapabilityTreeView } from './components/CapabilityTreeView';
import { DiscoveryIntakeView } from './components/DiscoveryIntakeView';
import { FailoverRouterView } from './components/FailoverRouterView';
import { IntelligenceCoreView } from './components/IntelligenceCoreView';
import { MissionControlView } from './components/MissionControlView';
import { ReportsWatchlistView } from './components/ReportsWatchlistView';
import { SafeIntakeGateView } from './components/SafeIntakeGateView';
import { SecurityOpsView } from './components/SecurityOpsView';
import { Sidebar, type NavTab } from './components/Sidebar';
import type { DiscoveryTrack } from './lib/githubDiscovery';
import type { RejectionReasonTag } from './lib/governance';
import type { ProjectEntry, WatchlistItem } from './lib/types';

const TAB_TITLES: Record<NavTab, string> = {
  overview: 'Mission Control',
  secops: 'Security Ops',
  quarantine: 'Safe Intake Gate',
  tree: 'Capability Tree',
  intake: 'Discovery Intake',
  intelligence: 'Intelligence 2.0',
  reports: 'Reports & Watchlist',
  router: 'Failover Router',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Persisted GitHub auto-discovery inbox state across tab navigation
  const [githubSweep, setGithubSweep] = useState<GithubDiscoverResponse | null>(null);
  const [githubSweepError, setGithubSweepError] = useState<string | null>(null);
  const [hasAutoSwept, setHasAutoSwept] = useState(false);
  const [presetIntakeQuery, setPresetIntakeQuery] = useState<string>('');

  const loadOverview = useCallback(async () => {
    try {
      const overview = await api.getOverview();
      setData(overview);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Sprout-OS state.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  function flash(kind: 'ok' | 'err', text: string) {
    setNotice({ kind, text });
  }

  async function handleEvaluateTree() {
    setBusyAction('evaluate');
    try {
      await api.evaluateTree();
      await loadOverview();
      flash('ok', 'Capability Tree re-evaluated and synced to tree.json and TREE.md.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Tree evaluation failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleKillSwitch() {
    setBusyAction('kill-switch');
    try {
      const res = await api.triggerKillSwitch();
      await loadOverview();
      flash(
        'ok',
        res.killed.length > 0
          ? `Kill Switch hibernated ${res.killed.length} local stdio MCP(s) (${res.freedRamMb} MB reclaimed) and engaged standby safety lock.`
          : 'Kill Switch confirmed 0 active local stdio MCPs and engaged standby safety lock.',
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Kill Switch failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunAutoGraft(onlyId?: string) {
    setBusyAction('grow');
    try {
      const res = await api.growTree({ onlyId });
      await loadOverview();
      if (res.errors.length > 0) {
        flash('err', `Auto-graft completed with errors: ${res.errors[0].error}`);
      } else if (res.grafted.length > 0) {
        flash('ok', `Guarded Auto-Graft installed ${res.grafted.length} capability receipt(s).`);
      } else {
        flash('ok', 'No new AUTO_GRAFT capabilities pending.');
      }
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Auto-graft failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproveStaged(canonicalId: string) {
    setBusyAction('approve');
    try {
      const res = await api.approveStaged(canonicalId);
      await loadOverview();
      flash('ok', `Promoted ${canonicalId} — receipt ${res.receipt.receipt_id} recorded.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Promotion failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSwapCandidate(canonicalId: string) {
    setBusyAction('swap');
    try {
      const res = await api.swapCandidate(canonicalId);
      await loadOverview();
      flash('ok', `Upgrade-swap applied for ${canonicalId} — backup receipt ${res.receipt.receipt_id} logged.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Upgrade-swap failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRollbackReceipt(receiptId: string) {
    setBusyAction('rollback');
    try {
      await api.rollbackReceipt(receiptId);
      await loadOverview();
      flash('ok', `Rolled back receipt ${receiptId} and re-evaluated Capability Tree.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Rollback failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyDrift() {
    setBusyAction('verify-drift');
    try {
      const res = await api.verifyMcpDrift();
      await loadOverview();
      const locked = res.results.filter((r) => r.status === 'drift_locked');
      if (locked.length > 0) {
        flash(
          'err',
          `Tool hash drift detected! Locked ${locked.map((l) => l.server).join(', ')} deny-by-default.`,
        );
      } else {
        flash(
          'ok',
          res.results.length > 0
            ? `Verified ${res.results.length} remote MCP server(s) with no unauthorized tool drift.`
            : 'No active remote HTTPS MCP servers to probe.',
        );
      }
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'MCP drift check failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReapproveDrift(server: string) {
    setBusyAction('reapprove-drift');
    try {
      const res = await api.reapproveMcpDrift(server);
      await loadOverview();
      flash('ok', `Re-pinned remote MCP '${server}' tool hashes (${res.receipt.receipt_id}).`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to re-pin MCP server.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleHibernateIdle(opts?: { idleMinutes?: number; name?: string }) {
    setBusyAction('hibernate');
    try {
      const res = await api.hibernateMcps(opts ?? { idleMinutes: 15 });
      await loadOverview();
      flash(
        'ok',
        res.hibernated.length > 0
          ? `Hibernated ${res.hibernated.join(', ')} — reclaimed ~${res.freedRamMb} MB estimated RAM.`
          : 'No idle local stdio MCPs exceeded the sleep threshold.',
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Stdio hibernation failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePruneUnneededKeys() {
    setBusyAction('prune-unneeded-keys');
    try {
      const res = await api.pruneUnneededKeyMcps();
      await loadOverview();
      flash(
        'ok',
        res.pruned.length > 0
          ? `Hibernated ${res.pruned.length} unnecessary API-key MCP(s) (${res.pruned.join(', ')}) and reclaimed ~${res.freedRamMb} MB RAM.`
          : 'All active MCP servers are already zero-key or strictly necessary.',
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to prune unnecessary API-key MCPs.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMaskSecrets() {
    setBusyAction('mask-secrets');
    try {
      const res = await api.maskHostSecrets();
      await loadOverview();
      flash(
        'ok',
        res.scrubbedCount > 0
          ? `Masked ${res.scrubbedCount} raw token(s) into vault:// references.`
          : 'Workspace configs and receipts are already secret-free.',
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to mask secrets.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEvalSkill(slug: string) {
    setBusyAction(`eval-${slug}`);
    try {
      const res = await api.evalSkill(slug);
      await loadOverview();
      flash(
        'ok',
        `Evaluated skill '${slug}': ${res.evalResult.passRateWithSkill}% with skill vs ${res.evalResult.passRateWithoutSkill}% baseline (${res.evalResult.deltaPct >= 0 ? '+' : ''}${res.evalResult.deltaPct}%).`,
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Skill evaluation failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePruneCapability(id: string) {
    setBusyAction(`prune-${id}`);
    try {
      await api.pruneCapability(id);
      await loadOverview();
      flash('ok', `Pruned stale capability '${id}' and logged receipt.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Capability prune failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunRecipe(id: string, approvedGate = false) {
    setBusyAction(`recipe-${id}`);
    try {
      const res = await api.runRecipe(id, approvedGate);
      await loadOverview();
      if (res.pausedAtGate) {
        flash('ok', `Recipe '${res.recipe.title}' paused at automated safety check: ${res.pausedAtGate}.`);
      } else {
        flash('ok', `Completed macro recipe '${res.recipe.title}' (${res.executedSteps.length} steps).`);
      }
      return res;
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Macro recipe run failed.');
      return null;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRejectTaste(body: {
    canonicalId: string;
    name: string;
    reasonTag: RejectionReasonTag;
    keywords?: string[];
  }) {
    setBusyAction('taste-reject');
    try {
      await api.rejectTasteCandidate(body);
      await loadOverview();
      flash('ok', `Tagged '${body.name}' as ${body.reasonTag} in taste profile exclusions.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to update taste profile.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteTasteTerm(term: string) {
    setBusyAction('taste-del');
    try {
      await api.deleteTasteTerm(term);
      await loadOverview();
      flash('ok', `Removed '${term}' from taste profile exclusions.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to remove taste term.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEvaluateWatchlistTriggers() {
    setBusyAction('watch-triggers');
    try {
      const res = await api.evaluateWatchlistTriggers();
      await loadOverview();
      flash(
        'ok',
        res.promoted.length > 0
          ? `Auto-graduated ${res.promoted.length} watchlist item(s) matching host hardware thresholds.`
          : 'Checked watchlist hardware triggers — no new items met graduation thresholds yet.',
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Hardware trigger check failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTogglePlanGate(patch: { active?: boolean; approved?: boolean }) {
    setBusyAction('plan-gate');
    try {
      await api.updatePlanGate(patch);
      await loadOverview();
      flash('ok', 'Plan Gate state updated.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to update Plan Gate.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSwitchProfile(profile: string) {
    setBusyAction('profile');
    try {
      const res = await api.switchMcpProfile(profile);
      await loadOverview();
      flash(
        'ok',
        `Switched MCP profile to '${profile}' (${res.switched.stdioCount}/5 local stdio MCPs active).`,
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Profile switch rejected by RAM cap.');
    } finally {
      setBusyAction(null);
    }
  }

  const handleRunGithubSweep = useCallback(
    async (opts: {
      category: string;
      track: DiscoveryTrack;
      query: string;
      autoSave: boolean;
      forceRefresh?: boolean;
    }) => {
      setBusyAction('github-discover');
      setGithubSweepError(null);
      setHasAutoSwept(true);
      try {
        const res = await api.discoverGithubRepos({
          category: opts.category,
          track: opts.track,
          query: opts.query || undefined,
          autoSave: opts.autoSave,
          forceRefresh: opts.forceRefresh,
        });
        setGithubSweep(res);
        if (res.summary.savedCount > 0 || (res.summary.graftedCount ?? 0) > 0) {
          await loadOverview();
          flash(
            'ok',
            `Fetched ${res.summary.total} GitHub repos (${res.summary.freshCount} Fresh, ${res.summary.evergreenCount} Evergreen), saved ${res.summary.savedCount} new entries, and auto-grafted ${res.summary.graftedCount ?? 0} zero-RAM capabilities.`,
          );
        } else {
          flash(
            'ok',
            `Fetched ${res.summary.total} verified GitHub repos (${res.summary.newCount} new, ${res.summary.inCatalogueCount} already in catalogue).`,
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'GitHub discovery failed.';
        setGithubSweepError(msg);
        flash('err', msg);
      } finally {
        setBusyAction(null);
      }
    },
    [loadOverview],
  );

  const handleRunFullPipeline = useCallback(
    async (opts: { category: string; query: string; resume?: boolean }) => {
      setBusyAction('full-pipeline');
      setGithubSweepError(null);
      setHasAutoSwept(true);
      try {
        const res = await api.runFullPipeline({
          category: opts.category,
          query: opts.query || undefined,
          includeYoutube: true,
          includeWeb: true,
          autoIntegrate: true,
          resume: opts.resume,
        });
        setGithubSweep(res);
        await loadOverview();
        flash(
          'ok',
          `${opts.resume ? 'Resumed sweep' : 'Full sweep'} integrated ${res.summary.savedCount} GitHub repos + ${res.summary.webCount ?? 0} web/news leads + ${res.summary.modelCount ?? 0} AI models + ${res.summary.youtubeCount ?? 0} YouTube Shorts/Videos, auto-grafted ${res.summary.graftedCount ?? 0} zero-RAM capabilities, and updated ${res.reportFilename ?? 'daily report'}.`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Full discovery pipeline failed.';
        setGithubSweepError(msg);
        flash('err', msg);
      } finally {
        setBusyAction(null);
      }
    },
    [loadOverview],
  );

  const handleRunWebDiscovery = useCallback(
    async (opts: { category: string; query: string; autoSave: boolean }) => {
      setBusyAction('web-discover');
      setGithubSweepError(null);
      setHasAutoSwept(true);
      try {
        const res = await api.discoverWebAndModels({
          category: opts.category,
          query: opts.query || undefined,
          autoSave: opts.autoSave,
        });
        setGithubSweep(res);
        if (res.summary.savedCount > 0 || (res.summary.watchSavedCount ?? 0) > 0 || (res.summary.graftedCount ?? 0) > 0) {
          await loadOverview();
        }
        flash(
          'ok',
          `Scanned ${res.summary.webCount ?? 0} live web/news & registry entries, ${res.summary.modelCount ?? 0} Hugging Face AI models, and ${res.summary.total} linked GitHub repos.`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Web & AI models discovery failed.';
        setGithubSweepError(msg);
        flash('err', msg);
      } finally {
        setBusyAction(null);
      }
    },
    [loadOverview],
  );

  const handleCrawlAwesomeLists = useCallback(
    async (opts: { category: string; autoSave: boolean }) => {
      setBusyAction('awesome-crawl');
      setGithubSweepError(null);
      setHasAutoSwept(true);
      try {
        const res = await api.crawlAwesomeLists({
          category: opts.category,
          autoSave: opts.autoSave,
        });
        setGithubSweep(res);
        if (res.summary.savedCount > 0 || (res.summary.graftedCount ?? 0) > 0) {
          await loadOverview();
        }
        flash(
          'ok',
          `Crawled curated awesome-lists: verified ${res.summary.total} niche repos (${res.summary.newCount} new, ${res.summary.securityBlockedCount ?? 0} security-blocked).`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Awesome-list crawl failed.';
        setGithubSweepError(msg);
        flash('err', msg);
      } finally {
        setBusyAction(null);
      }
    },
    [loadOverview],
  );

  async function handleSaveProject(
    entry: Omit<ProjectEntry, 'canonical_id'> & { canonical_id?: string },
  ) {
    setBusyAction('save-project');
    try {
      const res = await api.upsertCatalogueProject(entry);
      await loadOverview();
      const graftedCount = res.grafted?.length ?? 0;
      flash(
        'ok',
        graftedCount > 0
          ? `Saved ${res.saved.name} (${res.saved.total_score}/100) and auto-grafted ${graftedCount} capability receipt.`
          : `Saved ${res.saved.name} (${res.saved.total_score}/100) to catalogue.json and updated Capability Tree.`,
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleBulkSaveProjects(entries: ProjectEntry[]) {
    setBusyAction('bulk-save');
    try {
      const res = await api.bulkUpsertCatalogue(entries);
      await loadOverview();
      const graftedCount = res.grafted?.length ?? 0;
      flash(
        'ok',
        `Added ${res.addedCount} new GitHub repos to catalogue.json (${res.updatedCount} updated) and auto-grafted ${graftedCount} zero-RAM capabilities.`,
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Bulk catalogue save failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateReport() {
    setBusyAction('report');
    try {
      const res = await api.generateReport();
      await loadOverview();
      flash('ok', `Generated daily discovery report ${res.filename} (Sections A–M).`);
      return res.filename;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddWatchItem(item: Omit<WatchlistItem, 'canonical_id'>) {
    setBusyAction('watch-add');
    try {
      await api.upsertWatchlistItem(item);
      await loadOverview();
      flash('ok', `Saved '${item.name}' to watchlist.json.`);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteWatchItem(id: string) {
    setBusyAction('watch-del');
    try {
      await api.deleteWatchlistItem(id);
      await loadOverview();
      flash('ok', 'Removed entry from watchlist.json.');
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-6 space-y-3">
          <div className="h-5 w-40 bg-slate-100 rounded" />
          <div className="h-3 w-full bg-slate-100 rounded" />
          <div className="h-3 w-3/4 bg-slate-100 rounded" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md bg-white border border-rose-200 rounded-lg p-6 space-y-3">
          <h1 className="text-base font-semibold text-slate-900">Unable to load Sprout-OS</h1>
          <p className="text-xs text-rose-700">{error || 'Unexpected empty state.'}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadOverview();
            }}
            className="px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const stdioCount = Object.values(data.runtimeState.mcpServers).filter(
    (cfg) => cfg.type === 'stdio',
  ).length;

  function handleSelectTab(tab: NavTab) {
    setActiveTab(tab);
    setNotice(null);
  }

  function handleSweepBranch(branchQuery: string) {
    setPresetIntakeQuery(branchQuery);
    setActiveTab('intake');
    setNotice(null);
  }

  async function handleTriggerDailySync() {
    setBusyAction('daily-sync');
    setNotice(null);
    try {
      const res = await api.runDailySyncNow();
      await loadOverview();
      setNotice({
        kind: 'ok',
        text: res.skipped
          ? 'Background discovery sync is already running.'
          : res.dailySync.lastSummary || 'Repository and web discovery synced.',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to sync discovery data.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        tree={data.tree}
        autoGraftCount={data.tree.counts.AUTO_GRAFT}
        stdioCount={stdioCount}
        dailySync={data.dailySync}
        syncing={busyAction === 'daily-sync' || busyAction === 'full-pipeline'}
        onSyncNow={() => void handleTriggerDailySync()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Bar Contract: Breadcrumb on left, max 2 controls on right */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="p-2 -ml-2 text-slate-600 hover:text-slate-900 md:hidden"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">Sprout-OS</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-semibold text-slate-900 truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleKillSwitch}
              title="Emergency 1-click hibernation of all local stdio MCPs and standby safety lock"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Kill Switch</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleEvaluateTree}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'evaluate' ? 'animate-spin' : ''}`} />
              <span>Evaluate Tree</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto space-y-5">
          {notice && (
            <div
              role={notice.kind === 'err' ? 'alert' : 'status'}
              className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-4 ${
                notice.kind === 'err'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-teal-50 border-teal-200 text-teal-900'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-xs font-medium underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <MissionControlView
              data={data}
              busyAction={busyAction}
              onTogglePlanGate={handleTogglePlanGate}
              onSwitchProfile={handleSwitchProfile}
              onRunAutoGraft={() => handleRunAutoGraft()}
              onVerifyDrift={handleVerifyDrift}
              onReapproveDrift={handleReapproveDrift}
              onHibernateIdle={handleHibernateIdle}
              onPruneUnneededKeys={handlePruneUnneededKeys}
              onRollbackReceipt={handleRollbackReceipt}
              onMaskSecrets={handleMaskSecrets}
              onEvalSkill={handleEvalSkill}
              onPruneCapability={handlePruneCapability}
              onRunRecipe={handleRunRecipe}
              onSweepBranch={handleSweepBranch}
              onOpenAutoDiscover={() => {
                setActiveTab('intake');
                setNotice(null);
              }}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'tree' && (
            <CapabilityTreeView
              data={data}
              busyAction={busyAction}
              onRunAutoGraft={handleRunAutoGraft}
              onApproveStaged={handleApproveStaged}
              onSwapCandidate={handleSwapCandidate}
              onRollbackReceipt={handleRollbackReceipt}
              onRejectTaste={handleRejectTaste}
              onPruneUnneededKeys={handlePruneUnneededKeys}
            />
          )}

          {activeTab === 'intake' && (
            <DiscoveryIntakeView
              data={data}
              busyAction={busyAction}
              sweepResult={githubSweep}
              sweepError={githubSweepError}
              hasAutoSwept={hasAutoSwept}
              presetQuery={presetIntakeQuery}
              onClearPresetQuery={() => setPresetIntakeQuery('')}
              onRunSweep={handleRunGithubSweep}
              onRunPipeline={handleRunFullPipeline}
              onRunWebDiscovery={handleRunWebDiscovery}
              onCrawlAwesome={handleCrawlAwesomeLists}
              onRefreshOverview={loadOverview}
              onSaveProject={handleSaveProject}
              onBulkSaveProjects={handleBulkSaveProjects}
              onAddWatchItem={handleAddWatchItem}
              onDeleteTasteTerm={handleDeleteTasteTerm}
            />
          )}

          {activeTab === 'secops' && <SecurityOpsView />}

          {activeTab === 'quarantine' && (
            <SafeIntakeGateView onRefreshOverview={loadOverview} />
          )}

          {activeTab === 'intelligence' && (
            <IntelligenceCoreView onRefreshOverview={loadOverview} />
          )}

          {activeTab === 'reports' && (
            <ReportsWatchlistView
              data={data}
              busyAction={busyAction}
              onGenerateReport={handleGenerateReport}
              onAddWatchItem={handleAddWatchItem}
              onDeleteWatchItem={handleDeleteWatchItem}
              onEvaluateWatchlistTriggers={handleEvaluateWatchlistTriggers}
            />
          )}

          {activeTab === 'router' && (
            <FailoverRouterView data={data} onRefresh={loadOverview} />
          )}
        </main>
      </div>
    </div>
  );
}
