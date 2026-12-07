import { useMemo, useState, type FormEvent } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Copy,
  Globe,
  Link2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { api, type OverviewResponse } from '../api';
import { buildRepoSweepQuery } from '../lib/githubDiscovery';
import type { A2aAgentCardSummary } from '../lib/types';

interface CrossTabClipperCardProps {
  data: OverviewResponse;
  busyAction: string | null;
  onInjectClippedRepos: (query: string) => void;
  onRefreshOverview: () => Promise<void>;
  onDeleteTasteTerm: (term: string) => Promise<void>;
}

function buildBookmarkletCode(origin: string, token: string): string {
  const safeOrigin = origin.replace(/'/g, '');
  const safeToken = token.replace(/'/g, '');
  const body = `(()=>{const u=Array.from(document.querySelectorAll('a[href]')).map(a=>a.href).filter(Boolean);const t=(document.body&&document.body.innerText||'').slice(0,18000);fetch('${safeOrigin}/api/intake/clip?token=${encodeURIComponent(safeToken)}',{method:'POST',headers:{'Content-Type':'application/json','X-Sprout-Clip-Token':'${safeToken}'},body:JSON.stringify({pageUrl:location.href,pageTitle:document.title,urls:u.slice(0,250),textSnippets:[t]})}).then(r=>r.json()).then(d=>{const el=document.createElement('div');el.textContent='Sprout-OS clipped '+(d.receivedCount||0)+' items';el.style.cssText='position:fixed;bottom:16px;right:16px;z-index:2147483647;background:#0f766e;color:#fff;padding:10px 14px;border-radius:8px;font:12px/1.4 system-ui,sans-serif';document.body.appendChild(el);setTimeout(()=>el.remove(),3200);}).catch(()=>{});})();`;
  return `javascript:${body}`;
}

export function CrossTabClipperCard({
  data,
  busyAction,
  onInjectClippedRepos,
  onRefreshOverview,
  onDeleteTasteTerm,
}: CrossTabClipperCardProps) {
  const [copiedBookmarklet, setCopiedBookmarklet] = useState(false);
  const [a2aUrl, setA2aUrl] = useState('');
  const [a2aBusy, setA2aBusy] = useState(false);
  const [a2aError, setA2aError] = useState<string | null>(null);
  const [a2aCard, setA2aCard] = useState<A2aAgentCardSummary | null>(null);
  const [webMcpEnabled, setWebMcpEnabled] = useState(false);
  const [copiedWebMcp, setCopiedWebMcp] = useState(false);

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  const clipToken = data.clipToken || '';
  const bookmarkletCode = useMemo(
    () => buildBookmarkletCode(origin, clipToken),
    [origin, clipToken],
  );

  const hasBrowserModelContext =
    typeof document !== 'undefined' &&
    'modelContext' in (document as unknown as Record<string, unknown>);

  const webMcpSnippet = `if ('modelContext' in document && document.modelContext?.registerTool) {
  document.modelContext.registerTool({
    name: 'sprout_clip_current_page',
    description: 'Send discovered GitHub, MCP, and Hugging Face links to Sprout-OS',
    inputSchema: { type: 'object', properties: { note: { type: 'string' } } },
    execute: async () => fetch('${origin}/api/intake/clip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sprout-Clip-Token': '${clipToken}' },
      body: JSON.stringify({ pageUrl: location.href, pageTitle: document.title, urls: [...document.querySelectorAll('a[href]')].map(a => a.href) })
    }).then(r => r.json())
  });
}`;

  const lastClipped = data.lastClippedBatch ?? null;
  const excludedTerms = data.tasteProfile?.excluded_terms ?? [];

  async function handleCopyBookmarklet() {
    try {
      await navigator.clipboard.writeText(bookmarkletCode);
      setCopiedBookmarklet(true);
      setTimeout(() => setCopiedBookmarklet(false), 1800);
    } catch {
      // Clipboard unavailable in headless browser
    }
  }

  async function handleCopyWebMcp() {
    try {
      await navigator.clipboard.writeText(webMcpSnippet);
      setCopiedWebMcp(true);
      setTimeout(() => setCopiedWebMcp(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function handleProbeA2a(e: FormEvent) {
    e.preventDefault();
    if (!a2aUrl.trim()) {
      setA2aError('Enter an https:// agent domain to probe /.well-known/agent-card.json');
      return;
    }
    setA2aBusy(true);
    setA2aError(null);
    setA2aCard(null);
    try {
      const res = await api.probeA2a(a2aUrl.trim(), true);
      setA2aCard(res.card);
      await onRefreshOverview();
    } catch (err) {
      setA2aError(err instanceof Error ? err.message : 'A2A Agent Card probe failed.');
    } finally {
      setA2aBusy(false);
    }
  }

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Item 1.1 Cross-Tab Clipper Bookmarklet */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Cross-Tab Clipper Bookmarklet (YouTube, Blogs &amp; Awesome Lists)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Drag to your bookmarks bar or copy JS. Clicking it on any external browser tab clips GitHub repos, npx/uvx MCPs, and Hugging Face links to localhost using your workspace token.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
            Token: {clipToken ? `${clipToken.slice(0, 8)}...` : 'generating'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('text/uri-list', bookmarkletCode);
              e.dataTransfer.setData('text/plain', bookmarkletCode);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            title="Drag this button onto your browser bookmarks bar"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 cursor-grab active:cursor-grabbing whitespace-nowrap shrink-0"
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Send to Sprout-OS</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyBookmarklet()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {copiedBookmarklet ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedBookmarklet ? 'Copied Bookmarklet JS' : 'Copy Bookmarklet JS'}</span>
          </button>

          <button
            type="button"
            onClick={() => void onRefreshOverview()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Check Clipped Inbox</span>
          </button>
        </div>

        {lastClipped ? (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 truncate">
                  Last Clipped: {lastClipped.pageTitle}
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  {lastClipped.extractedRepos.length} new repos · {lastClipped.extractedLeads.length} leads · {lastClipped.skippedDuplicates.length} duplicates skipped · {lastClipped.clippedAt.slice(11, 19)} UTC
                </div>
              </div>
              {lastClipped.extractedRepos.length > 0 && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    onInjectClippedRepos(buildRepoSweepQuery(lastClipped.extractedRepos, 25))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Search className="w-3 h-3" />
                  <span>Fetch &amp; Score Clipped Repos</span>
                </button>
              )}
            </div>
            {lastClipped.extractedRepos.length > 0 && (
              <div className="font-mono text-[11px] text-teal-800 break-all">
                {lastClipped.extractedRepos
                  .slice(0, 6)
                  .map((r) => `${r.owner}/${r.repo}`)
                  .join(' · ')}
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-slate-500">
            No external tab clipped yet. Click the bookmarklet on any YouTube video, GitHub Awesome List, or AI docs tab to push links here without leaving your browser.
          </div>
        )}

        {/* Taste Profile Exclusions */}
        {excludedTerms.length > 0 && (
          <div className="pt-2 border-t border-slate-100 text-xs space-y-1.5">
            <div className="font-medium text-slate-700">
              Active Taste Exclusions ({excludedTerms.length} terms filtered from future sweeps)
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-700">
              {excludedTerms.map((term) => (
                <span
                  key={term}
                  className="inline-flex items-center gap-1 px-2 py-0.5 border border-slate-200 bg-slate-50 rounded"
                >
                  <span>-{term}</span>
                  <button
                    type="button"
                    aria-label={`Remove excluded term ${term}`}
                    onClick={() => void onDeleteTasteTerm(term)}
                    className="text-slate-400 hover:text-rose-700"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right: A2A v1.0 Agent Card Probe & Experimental WebMCP Toggle */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="space-y-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              A2A v1.0 Agent Card Discovery
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Probe <span className="font-mono">/.well-known/agent-card.json</span> on any public HTTPS remote agent and verify JWS signature metadata.
            </p>
          </div>

          <form onSubmit={handleProbeA2a} className="flex gap-2">
            <label htmlFor="a2a-probe-url" className="sr-only">
              Public HTTPS agent URL
            </label>
            <div className="relative flex-1">
              <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="a2a-probe-url"
                type="url"
                value={a2aUrl}
                onChange={(e) => setA2aUrl(e.target.value)}
                placeholder="https://agent.example.com"
                className="w-full h-8 pl-8 pr-2.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <button
              type="submit"
              disabled={a2aBusy}
              className="px-3 h-8 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {a2aBusy ? 'Probing...' : 'Probe A2A'}
            </button>
          </form>

          {a2aError && (
            <div role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded p-2">
              {a2aError}
            </div>
          )}

          {a2aCard && (
            <div className="text-xs bg-emerald-50 border border-emerald-200 rounded p-2.5 space-y-0.5">
              <div className="font-semibold text-emerald-900">
                {a2aCard.name} · A2A v{a2aCard.protocolVersion} · {a2aCard.skillsCount} skills
              </div>
              <div className="font-mono text-[11px] text-emerald-800">
                Signature: {a2aCard.signatureMethod} ({a2aCard.signatureValid ? 'verified' : 'unverified'})
              </div>
            </div>
          )}
        </div>

        {/* Experimental WebMCP Opt-In Toggle */}
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <Sparkles className="w-3.5 h-3.5 text-teal-700" />
              <span>Experimental WebMCP (Chrome 146+)</span>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={webMcpEnabled}
                onChange={(e) => setWebMcpEnabled(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Opt-in</span>
            </label>
          </div>
          <p className="text-xs text-slate-500">
            Browser API status:{' '}
            <span className="font-mono text-slate-700">
              {hasBrowserModelContext ? 'document.modelContext detected' : 'not exposed in current browser'}
            </span>
          </p>
          {webMcpEnabled && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Link2 className="w-3 h-3" />
                  document.modelContext.registerTool()
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyWebMcp()}
                  className="text-teal-700 font-medium hover:underline"
                >
                  {copiedWebMcp ? 'Copied' : 'Copy snippet'}
                </button>
              </div>
              <pre className="p-2 bg-slate-50 border border-slate-200 rounded font-mono text-[10px] text-slate-700 overflow-x-auto max-h-28">
                {webMcpSnippet}
              </pre>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
