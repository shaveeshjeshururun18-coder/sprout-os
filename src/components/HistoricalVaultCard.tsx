import { useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  ExternalLink,
  FileText,
  FolderGit2,
  Link2,
  PlayCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api, type OverviewResponse, type VaultHarvestResponse } from '../api';
import {
  HISTORICAL_ERA_LABELS,
  VAULT_FORMAT_LABELS,
  type KnowledgeVaultStore,
  type VaultAssetFormat,
  type VaultAssetItem,
  type VaultEraBucket,
} from '../lib/historicalVault';

interface HistoricalVaultCardProps {
  data: OverviewResponse;
  busyAction: string | null;
  onRefreshOverview: () => Promise<void>;
}

type FormatFilter = 'all' | 'pdf' | 'doc' | 'github' | 'youtube' | 'in_use';
type EraFilter = 'all' | VaultEraBucket;

export function HistoricalVaultCard({
  data,
  busyAction,
  onRefreshOverview,
}: HistoricalVaultCardProps) {
  const [localVault, setLocalVault] = useState<KnowledgeVaultStore | null>(null);
  const vault = localVault ?? data.knowledgeVault ?? null;
  const eraPacks = data.historicalEraPacks ?? [];

  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [eraFilter, setEraFilter] = useState<EraFilter>('all');
  const [searchText, setSearchText] = useState('');
  const [customTopic, setCustomTopic] = useState('');
  const [directUrl, setDirectUrl] = useState('');
  const [showAll, setShowAll] = useState(false);

  const [harvestingId, setHarvestingId] = useState<string | null>(null);
  const [extractingUrl, setExtractingUrl] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [harvestSummary, setHarvestSummary] = useState<VaultHarvestResponse | null>(null);
  const [urlExtractMsg, setUrlExtractMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const items = vault?.items ?? [];
    return {
      total: items.length,
      inUse: items.filter((i) => i.usageStatus === 'in_use').length,
      pdfs: items.filter((i) => i.format === 'pdf').length,
      docs: items.filter((i) => i.format === 'doc').length,
      github: items.filter((i) => i.format === 'github' || i.format === 'awesome_list').length,
      youtube: items.filter((i) => i.format === 'youtube_video' || i.format === 'youtube_short').length,
      foundations: items.filter((i) => i.era === 'foundations_pre_2022').length,
      modern: items.filter((i) => i.era === 'modern_2022_2024').length,
      current: items.filter((i) => i.era === 'current_2025_now').length,
    };
  }, [vault]);

  const filteredItems = useMemo(() => {
    const items = vault?.items ?? [];
    const q = searchText.trim().toLowerCase();
    return items.filter((item) => {
      if (item.usageStatus === 'archived') return false;
      if (formatFilter === 'in_use' && item.usageStatus !== 'in_use') return false;
      if (formatFilter === 'pdf' && item.format !== 'pdf') return false;
      if (formatFilter === 'doc' && item.format !== 'doc') return false;
      if (formatFilter === 'github' && item.format !== 'github' && item.format !== 'awesome_list') return false;
      if (formatFilter === 'youtube' && item.format !== 'youtube_video' && item.format !== 'youtube_short') return false;
      if (eraFilter !== 'all' && item.era !== eraFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.summary} ${item.whyProfitable} ${item.profitableDomain} ${item.authorOrOrg} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [vault, formatFilter, eraFilter, searchText]);

  if (!vault) return null;

  const isBusy = harvestingId !== null || extractingUrl || busyAction !== null;
  const visibleItems = showAll ? filteredItems : filteredItems.slice(0, 12);

  async function handleHarvest(eraPackId: string, topic = '') {
    setError(null);
    setUrlExtractMsg(null);
    setHarvestingId(topic ? 'custom-topic' : eraPackId);
    try {
      const res = await api.harvestHistoricalVault({
        eraPackId: topic ? 'all_eras' : eraPackId,
        customTopic: topic || undefined,
        saveReposToCatalogue: true,
      });
      setLocalVault(res.vault);
      setHarvestSummary(res);
      if (topic) setCustomTopic('');
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Historical harvest failed.');
    } finally {
      setHarvestingId(null);
    }
  }

  async function handleTopicSubmit(e: FormEvent) {
    e.preventDefault();
    if (!customTopic.trim()) return;
    await handleHarvest('all_eras', customTopic.trim());
  }

  async function handleExtractUrlSubmit(e: FormEvent) {
    e.preventDefault();
    if (!directUrl.trim()) return;
    setError(null);
    setUrlExtractMsg(null);
    setExtractingUrl(true);
    try {
      const res = await api.extractVaultUrl(directUrl.trim());
      setLocalVault(res.vault);
      setDirectUrl('');
      setUrlExtractMsg(
        `Extracted "${res.item.title}" (${VAULT_FORMAT_LABELS[res.item.format]}) into your active Project Stack${res.savedReposToCatalogue > 0 ? ` + saved ${res.savedReposToCatalogue} linked GitHub repo(s)` : ''}.`,
      );
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract URL.');
    } finally {
      setExtractingUrl(false);
    }
  }

  async function handleToggleUse(item: VaultAssetItem) {
    setError(null);
    setTogglingId(item.id);
    const nextStatus: VaultAssetItem['usageStatus'] = item.usageStatus === 'in_use' ? 'usable' : 'in_use';
    try {
      const res = await api.setVaultItemStatus(item.id, nextStatus);
      setLocalVault(res.vault);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update project stack status.');
    } finally {
      setTogglingId(null);
    }
  }

  function renderFormatIcon(format: VaultAssetFormat) {
    if (format === 'pdf') return <FileText className="w-3.5 h-3.5 text-rose-700 shrink-0" />;
    if (format === 'doc') return <BookOpen className="w-3.5 h-3.5 text-indigo-700 shrink-0" />;
    if (format === 'youtube_video' || format === 'youtube_short') {
      return <PlayCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />;
    }
    return <FolderGit2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />;
  }

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Archive className="w-4 h-4 text-teal-700 shrink-0" />
            <span>All-Time Profitable Asset &amp; Knowledge Vault (History → 2026)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Extracts and unifies everything usable from history to today—timeless GitHub foundations, direct arXiv &amp; technical PDFs, official docs, and evergreen YouTube videos/Shorts—scored for immediate commercial project usability and synced to <code className="font-mono text-slate-700">KNOWLEDGE_VAULT.md</code>.
          </p>
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={() => void handleHarvest('all_eras')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${harvestingId === 'all_eras' ? 'animate-spin' : ''}`} />
          <span>{harvestingId === 'all_eras' ? 'Harvesting History → 2026...' : 'Harvest History → Now (All Formats)'}</span>
        </button>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Usable Vault Total</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">{stats.total} assets</div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Active Project Stack</div>
          <div className="font-mono tabular-nums font-semibold text-teal-800 mt-0.5">{stats.inUse} in use</div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">PDFs &amp; Papers</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">{stats.pdfs}</div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">Docs &amp; Playbooks</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">{stats.docs}</div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">GitHub Pillars</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">{stats.github}</div>
        </div>
        <div className="border border-slate-200 rounded-md p-2.5 bg-slate-50/50">
          <div className="text-[11px] text-slate-500">YouTube &amp; Shorts</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">{stats.youtube}</div>
        </div>
      </div>

      {/* Era Harvest Buttons */}
      {eraPacks.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
          {eraPacks.map((pack) => (
            <div
              key={pack.id}
              className="border border-slate-200 rounded-md p-3 bg-slate-50/40 flex flex-col justify-between gap-2"
            >
              <div>
                <div className="font-semibold text-slate-900">{pack.label}</div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{pack.description}</p>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleHarvest(pack.id)}
                className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3 h-3 ${harvestingId === pack.id ? 'animate-spin' : ''}`} />
                <span>{harvestingId === pack.id ? 'Harvesting...' : 'Harvest Era'}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Dual Extraction Bar: Topic Harvest + Direct PDF/Doc/Video/Repo URL Extract */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 border-t border-slate-100 pt-3">
        <form onSubmit={handleTopicSubmit} className="flex gap-2">
          <label htmlFor="vault-topic-input" className="sr-only">
            Harvest all eras by topic (PDFs, Docs, GitHub, YouTube)
          </label>
          <input
            id="vault-topic-input"
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder='Harvest any topic across all eras: e.g. "PDF RAG SaaS", "AI voice agent"...'
            className="flex-1 h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            disabled={isBusy || !customTopic.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{harvestingId === 'custom-topic' ? 'Extracting...' : 'Extract Topic'}</span>
          </button>
        </form>

        <form onSubmit={handleExtractUrlSubmit} className="flex gap-2">
          <label htmlFor="vault-direct-url" className="sr-only">
            Extract any PDF, arXiv, Doc, YouTube, or GitHub URL directly into the vault
          </label>
          <input
            id="vault-direct-url"
            type="url"
            value={directUrl}
            onChange={(e) => setDirectUrl(e.target.value)}
            placeholder="Paste any PDF, arXiv, Official Doc, YouTube, or GitHub URL..."
            className="flex-1 h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            disabled={isBusy || !directUrl.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{extractingUrl ? 'Saving...' : 'Extract URL'}</span>
          </button>
        </form>
      </div>

      {/* Status & Error Banners */}
      {error && (
        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
          {error}
        </div>
      )}

      {urlExtractMsg && (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950">
          {urlExtractMsg}
        </div>
      )}

      {harvestSummary && (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950">
          <strong>{harvestSummary.eraLabel}</strong> — Added{' '}
          <span className="font-mono font-semibold">{harvestSummary.addedToVault}</span> new &amp; refreshed{' '}
          <span className="font-mono font-semibold">{harvestSummary.updatedInVault}</span> usable assets (
          {harvestSummary.extractedPdfsCount} PDFs, {harvestSummary.extractedDocsCount} docs,{' '}
          {harvestSummary.extractedReposCount} repos, {harvestSummary.extractedVideosCount} videos/Shorts;{' '}
          {harvestSummary.savedToCatalogueCount} repos saved to Catalogue).
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center gap-1 border border-slate-200 rounded-md p-0.5 bg-slate-50">
          {(
            [
              { id: 'all', label: `All (${stats.total})` },
              { id: 'in_use', label: `In Project (${stats.inUse})` },
              { id: 'pdf', label: `PDFs (${stats.pdfs})` },
              { id: 'doc', label: `Docs (${stats.docs})` },
              { id: 'github', label: `GitHub (${stats.github})` },
              { id: 'youtube', label: `YouTube (${stats.youtube})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFormatFilter(tab.id)}
              className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                formatFilter === tab.id
                  ? 'bg-white text-slate-900 font-medium shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by historical era"
            value={eraFilter}
            onChange={(e) => setEraFilter(e.target.value as EraFilter)}
            className="h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
          >
            <option value="all">All Eras (History → 2026)</option>
            <option value="foundations_pre_2022">Foundations ≤2021 ({stats.foundations})</option>
            <option value="modern_2022_2024">Modern 2022–2024 ({stats.modern})</option>
            <option value="current_2025_now">Current 2025–Now ({stats.current})</option>
          </select>

          <input
            type="search"
            aria-label="Filter vault assets"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter by title, domain, PDF..."
            className="h-8 w-52 px-2.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
      </div>

      {/* Vault Assets List */}
      <div className="border border-slate-200 rounded-md overflow-hidden">
        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-900">
            Showing {visibleItems.length} of {filteredItems.length} usable assets
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            Persisted: docs/discovery/knowledge_vault.json &amp; KNOWLEDGE_VAULT.md
          </span>
        </div>

        {visibleItems.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No vault assets match this filter. Clear filters or click <strong>Harvest History → Now</strong>.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200 text-xs">
            {visibleItems.map((item) => {
              const isUsed = item.usageStatus === 'in_use';
              return (
                <li
                  key={item.id}
                  className={`px-3.5 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                    isUsed ? 'bg-teal-50/35' : 'bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {renderFormatIcon(item.format)}
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-slate-900 hover:text-teal-800 inline-flex items-center gap-1"
                      >
                        <span>{item.title}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                      {item.pdfUrl && item.pdfUrl !== item.url && (
                        <a
                          href={item.pdfUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-[11px] font-medium text-rose-700 hover:underline whitespace-nowrap"
                        >
                          [Direct PDF]
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 font-mono">
                      <span className="text-slate-700 font-medium">{VAULT_FORMAT_LABELS[item.format]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{HISTORICAL_ERA_LABELS[item.era]}{item.year ? ` (${item.year})` : ''}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-teal-800 font-sans font-medium">{item.profitableDomain}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.licenseTier} ({item.license})</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums font-semibold text-slate-800">Score {item.usabilityScore}/100</span>
                    </div>

                    <p className="text-slate-600 leading-relaxed">{item.whyProfitable}</p>

                    {item.linkedGithubRepos.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        <span className="text-slate-500">Linked Code:</span>
                        {item.linkedGithubRepos.slice(0, 3).map((r) => (
                          <a
                            key={r.url}
                            href={r.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-teal-700 hover:underline"
                          >
                            {r.owner}/{r.repo}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={togglingId === item.id}
                      onClick={() => void handleToggleUse(item)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        isUsed
                          ? 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {isUsed && <Check className="w-3.5 h-3.5" />}
                      <span>{isUsed ? 'In Project Stack' : 'Use in Project'}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {filteredItems.length > 12 && (
          <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 text-center">
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className="text-xs font-medium text-teal-700 hover:text-teal-900"
            >
              {showAll ? 'Show Compact Top 12' : `Show All ${filteredItems.length} Usable Assets`}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
