import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Copy, Cpu, FilePlus2, Trash2 } from 'lucide-react';
import { api, type OverviewResponse } from '../api';
import type { WatchlistItem } from '../lib/types';

interface ReportsWatchlistViewProps {
  data: OverviewResponse;
  busyAction: string | null;
  onGenerateReport: () => Promise<string>;
  onAddWatchItem: (item: Omit<WatchlistItem, 'canonical_id'>) => Promise<void>;
  onDeleteWatchItem: (id: string) => Promise<void>;
  onEvaluateWatchlistTriggers: () => Promise<void>;
}

function renderInline(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(text.slice(lastIdx, match.index));
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="px-1 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else {
      const linkMatch = raw.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      if (linkMatch) {
        tokens.push(
          <a
            key={key++}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer"
            className="text-teal-700 hover:underline font-medium"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        tokens.push(raw);
      }
    }
    lastIdx = match.index + raw.length;
  }
  if (lastIdx < text.length) {
    tokens.push(text.slice(lastIdx));
  }
  return tokens;
}

function SafeMarkdownView({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Group consecutive Markdown table rows into a semantic HTML table
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i += 1;
      }
      i -= 1;

      const parseRow = (row: string) =>
        row
          .slice(1, -1)
          .split('|')
          .map((cell) => cell.trim());

      const headers = tableLines[0] ? parseRow(tableLines[0]) : [];
      const bodyRows = tableLines
        .slice(1)
        .filter((r) => !/^\|[\s:-]+\|$/.test(r.replace(/\|/g, '|')))
        .filter((r) => !parseRow(r).every((c) => /^:?-+:?$/.test(c)))
        .map(parseRow);

      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto my-3 border border-slate-200 rounded-md">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="py-2 px-3 font-medium whitespace-nowrap">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bodyRows.map((cells, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50/60">
                  {cells.map((cell, cIdx) => (
                    <td key={cIdx} className="py-2 px-3 text-slate-700 align-top">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (line.startsWith('# ')) {
      blocks.push(
        <h2 key={i} className="text-lg font-bold text-slate-900 pt-1">
          {renderInline(line.slice(2))}
        </h2>,
      );
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h3
          key={i}
          className="text-sm font-semibold text-slate-900 pt-4 border-t border-slate-100"
        >
          {renderInline(line.slice(3))}
        </h3>,
      );
    } else if (line.startsWith('---')) {
      blocks.push(<hr key={i} className="border-slate-200 my-2" />);
    } else if (line.startsWith('- ')) {
      blocks.push(
        <div key={i} className="pl-3 text-slate-700">
          • {renderInline(line.slice(2))}
        </div>,
      );
    } else if (!line.trim()) {
      blocks.push(<div key={i} className="h-1" />);
    } else {
      blocks.push(
        <p key={i} className="text-slate-700">
          {renderInline(line)}
        </p>,
      );
    }
  }

  return <div className="space-y-2 text-xs text-slate-800 leading-relaxed">{blocks}</div>;
}

export function ReportsWatchlistView({
  data,
  busyAction,
  onGenerateReport,
  onAddWatchItem,
  onDeleteWatchItem,
  onEvaluateWatchlistTriggers,
}: ReportsWatchlistViewProps) {
  const [subTab, setSubTab] = useState<'reports' | 'watchlist'>('reports');
  const [selectedReport, setSelectedReport] = useState<string>(
    data.reports[0]?.filename ?? '',
  );
  const [reportContent, setReportContent] = useState<string>('');
  const [loadingReport, setLoadingReport] = useState(false);
  const [copied, setCopied] = useState(false);

  // Watchlist form state
  const [watchName, setWatchName] = useState('');
  const [watchUrl, setWatchUrl] = useState('');
  const [watchStatus, setWatchStatus] = useState<'mentioned-not-verified' | 'watch' | 'verified'>(
    'mentioned-not-verified',
  );
  const [watchReason, setWatchReason] = useState('');
  const [watchError, setWatchError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedReport && data.reports[0]?.filename) {
      setSelectedReport(data.reports[0].filename);
    }
  }, [data.reports, selectedReport]);

  useEffect(() => {
    if (!selectedReport) return;
    let active = true;
    setLoadingReport(true);
    api
      .getReport(selectedReport)
      .then((res) => {
        if (active) setReportContent(res.content);
      })
      .catch(() => {
        if (active) setReportContent('Failed to load report content.');
      })
      .finally(() => {
        if (active) setLoadingReport(false);
      });
    return () => {
      active = false;
    };
  }, [selectedReport]);

  async function handleGenerate() {
    const filename = await onGenerateReport();
    setSelectedReport(filename);
    const loaded = await api.getReport(filename);
    setReportContent(loaded.content);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(reportContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in headless context
    }
  }

  async function handleWatchSubmit(e: FormEvent) {
    e.preventDefault();
    setWatchError(null);
    if (!watchName.trim()) {
      setWatchError('Watchlist item name is required.');
      return;
    }
    if (!watchReason.trim()) {
      setWatchError('Provide a concise reason or verification gap.');
      return;
    }
    try {
      await onAddWatchItem({
        name: watchName.trim(),
        url: watchUrl.trim(),
        status: watchStatus,
        reason: watchReason.trim(),
      });
      setWatchName('');
      setWatchUrl('');
      setWatchReason('');
    } catch (err) {
      setWatchError(err instanceof Error ? err.message : 'Failed to save watchlist entry.');
    }
  }

  const watchItems = Object.values(data.watchlist.items);
  const digest = data.digest;

  return (
    <div className="space-y-5">
      {/* Since Last Sweep Delta Digest */}
      {digest && (
        <section
          aria-label="Since last sweep digest"
          className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-semibold text-slate-900">Since Last Sweep</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-emerald-700 font-medium">
              {digest.newlyGrafted.length} grafted
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-amber-700">
              {digest.newlyStaged.length} staged
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-700">
              {digest.watchlistPromotions.length} watchlist graduated
            </span>
            {digest.driftWarnings.length > 0 && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-rose-700 font-semibold">
                  {digest.driftWarnings.length} drift lock alert(s)
                </span>
              </>
            )}
          </div>
          <span className="font-mono text-slate-500 text-[11px]">
            Captured {digest.capturedAt.slice(0, 19)} UTC
          </span>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'reports'}
            onClick={() => setSubTab('reports')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'reports' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daily Reports A–M ({data.reports.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'watchlist'}
            onClick={() => setSubTab('watchlist')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'watchlist' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Watchlist ({watchItems.length})
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {subTab === 'watchlist' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void onEvaluateWatchlistTriggers()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Cpu className="w-3.5 h-3.5 text-teal-700" />
              <span>Check Hardware Triggers</span>
            </button>
          )}
          {subTab === 'reports' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleGenerate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Generate Today&apos;s Report (A–M)</span>
            </button>
          )}
        </div>
      </div>

      {subTab === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-3 space-y-1">
            <div className="px-2 py-1 text-xs font-semibold text-slate-700">
              Saved Discovery Reports
            </div>
            {data.reports.length === 0 ? (
              <p className="px-2 py-3 text-xs text-slate-500">
                No reports yet. Click Generate to build Sections A–M.
              </p>
            ) : (
              data.reports.map((rep) => (
                <button
                  key={rep.filename}
                  type="button"
                  onClick={() => setSelectedReport(rep.filename)}
                  className={`w-full text-left px-2.5 py-2 rounded-md text-xs transition-colors ${
                    selectedReport === rep.filename
                      ? 'bg-teal-50 text-teal-900 font-medium'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <div className="font-mono truncate">{rep.filename}</div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    {rep.date} · {(rep.sizeBytes / 1024).toFixed(1)} KB
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-9 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div className="text-xs font-mono text-slate-600">
                docs/discovery/reports/{selectedReport || 'none'}
              </div>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!reportContent}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copied ? 'Copied' : 'Copy Markdown'}</span>
              </button>
            </div>

            {loadingReport ? (
              <div className="space-y-2 py-4">
                <div className="h-4 bg-slate-100 rounded w-1/3" />
                <div className="h-3 bg-slate-100 rounded w-full" />
                <div className="h-3 bg-slate-100 rounded w-5/6" />
              </div>
            ) : (
              <SafeMarkdownView content={reportContent} />
            )}
          </div>
        </div>
      )}

      {subTab === 'watchlist' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
            {watchItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Watchlist is empty. Log unverified mentions or candidates to revisit.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Project / Mention</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Verification Gap / Trigger</th>
                      <th className="py-2.5 px-4 font-medium text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {watchItems.map((item) => (
                      <tr key={item.canonical_id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{item.name}</div>
                          <div className="font-mono text-slate-500 break-all">
                            {item.url || 'No verified URL'}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              item.status === 'mentioned-not-verified'
                                ? 'text-amber-700'
                                : item.status === 'verified'
                                  ? 'text-emerald-700'
                                  : 'text-slate-700'
                            }`}
                          >
                            {item.status}
                          </span>
                          {item.trigger?.promotedAt && (
                            <div className="text-[11px] font-mono text-teal-700">
                              graduated {item.trigger.promotedAt.slice(0, 10)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          <div>{item.reason}</div>
                          {item.trigger && (
                            <div className="text-[11px] font-mono text-teal-800 mt-0.5">
                              Trigger: {item.trigger.kind}
                              {item.trigger.thresholdGb !== undefined
                                ? ` <= ${item.trigger.thresholdGb} GB`
                                : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => onDeleteWatchItem(item.canonical_id)}
                            aria-label={`Remove ${item.name} from watchlist`}
                            className="p-1.5 text-slate-400 hover:text-rose-700 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <form
            onSubmit={handleWatchSubmit}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Add Watchlist Entry</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Log unverified video mentions honestly as mentioned-not-verified until confirmed.
              </p>
            </div>
            {watchError && (
              <div role="alert" className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs text-rose-800">
                {watchError}
              </div>
            )}
            <div>
              <label htmlFor="watch-name" className="block text-xs font-medium text-slate-700 mb-1">
                Name
              </label>
              <input
                id="watch-name"
                type="text"
                value={watchName}
                onChange={(e) => setWatchName(e.target.value)}
                placeholder="e.g. youtube-transcript-cli"
                className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="watch-url" className="block text-xs font-medium text-slate-700 mb-1">
                URL (Leave blank if unverified)
              </label>
              <input
                id="watch-url"
                type="text"
                value={watchUrl}
                onChange={(e) => setWatchUrl(e.target.value)}
                placeholder="https://github.com/..."
                className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="watch-status" className="block text-xs font-medium text-slate-700 mb-1">
                Verification Status
              </label>
              <select
                id="watch-status"
                value={watchStatus}
                onChange={(e) =>
                  setWatchStatus(
                    e.target.value as 'mentioned-not-verified' | 'watch' | 'verified',
                  )
                }
                className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="mentioned-not-verified">mentioned-not-verified</option>
                <option value="watch">watch</option>
                <option value="verified">verified</option>
              </select>
            </div>
            <div>
              <label htmlFor="watch-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Verification Gap / Context
              </label>
              <textarea
                id="watch-reason"
                rows={3}
                value={watchReason}
                onChange={(e) => setWatchReason(e.target.value)}
                placeholder="What still needs verification (license, URL, Windows support)?"
                className="w-full p-2.5 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction !== null}
              className="w-full px-4 py-2 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              Save to Watchlist
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
