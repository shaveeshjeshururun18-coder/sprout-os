import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../api';
import { IDE_SYNC_TARGETS, type HostSyncPlan, type IdeSyncTargetId } from '../lib/hostSync';

interface HostSyncModalProps {
  open: boolean;
  onClose: () => void;
  onMaskSecrets: () => Promise<void>;
  busyAction: string | null;
}

export function HostSyncModal({
  open,
  onClose,
  onMaskSecrets,
  busyAction,
}: HostSyncModalProps) {
  const [targetDir, setTargetDir] = useState('C:\\Users\\HP\\.gemini\\config');
  const [selectedTargets, setSelectedTargets] = useState<IdeSyncTargetId[]>(['gemini']);
  const [plan, setPlan] = useState<HostSyncPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const loadPreview = useCallback(async (dir: string, targets: IdeSyncTargetId[]) => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.previewHostSync(dir, targets);
      setPlan(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview host sync diff.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadPreview(targetDir, selectedTargets);
    }
  }, [open, loadPreview, selectedTargets]);

  if (!open) return null;

  function toggleTarget(id: IdeSyncTargetId) {
    setSelectedTargets((prev) => {
      const exists = prev.includes(id);
      if (exists && prev.length === 1) return prev; // Keep at least one target selected
      return exists ? prev.filter((item) => item !== id) : [...prev, id];
    });
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setCopiedKey(`${key}-fallback`);
    }
  }

  async function handleDownloadScript() {
    setDownloading(true);
    try {
      const res = await api.getHostSyncScript(targetDir, selectedTargets);
      const blob = new Blob([res.script], { type: 'text/plain;charset=utf-8' });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = res.filename || 'sync-host.ps1';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate sync-host.ps1');
    } finally {
      setDownloading(false);
    }
  }

  async function handleMaskAndRefresh() {
    await onMaskSecrets();
    await loadPreview(targetDir, selectedTargets);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="host-sync-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 id="host-sync-title" className="text-base font-semibold text-slate-900">
              Multi-IDE Windows Host Sync Bridge
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Diffs approved workspace artifacts and syncs into Gemini CLI, Claude Code, Cursor IDE, or VS Code with per-target timestamped backups and Windows DPAPI vault resolution.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Host Sync modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Multi-IDE Target Profiles */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">Target IDE Profiles</span>
              <span className="font-mono text-slate-500">
                {selectedTargets.length} selected · per-target _backups/ enabled
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {IDE_SYNC_TARGETS.map((tgt) => {
                const checked = selectedTargets.includes(tgt.id);
                return (
                  <label
                    key={tgt.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-teal-600 bg-teal-50/40 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTarget(tgt.id)}
                      className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {tgt.label}{' '}
                        <span className="font-mono font-normal text-slate-500">({tgt.mcpFilename})</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 truncate">
                        {tgt.id === 'gemini' ? targetDir : tgt.targetDir}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Primary Gemini Target Path Form */}
          <div className="flex flex-col sm:flex-row gap-2.5 items-end">
            <div className="flex-1 w-full">
              <label
                htmlFor="host-sync-target"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Primary Gemini CLI Directory Override
              </label>
              <input
                id="host-sync-target"
                type="text"
                value={targetDir}
                onChange={(e) => setTargetDir(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadPreview(targetDir, selectedTargets)}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Diff</span>
            </button>
          </div>

          {error && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
              {error}
            </div>
          )}

          {plan && (
            <>
              {/* Secret Hygiene Indicator */}
              {plan.secretsClean ? (
                <div
                  role="status"
                  className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      <strong>Secrets Clean</strong> · Zero raw credentials detected in workspace configs or receipts. Vault placeholders resolve locally via <span className="font-mono">-ResolveVault</span>.
                    </span>
                  </div>
                  <span className="font-mono text-emerald-800 whitespace-nowrap shrink-0">
                    {plan.approvedCount} approved · {plan.skippedUnapprovedCount} skipped
                  </span>
                </div>
              ) : (
                <div
                  role="alert"
                  className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">
                        Unmasked credentials found in workspace artifacts
                      </div>
                      <div className="font-mono text-[11px] text-amber-900 mt-0.5 break-all">
                        {plan.flaggedPaths.join(' · ')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleMaskAndRefresh()}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-amber-800 text-white hover:bg-amber-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Mask Now
                  </button>
                </div>
              )}

              {/* File Diff Table */}
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs gap-2">
                  <span className="font-semibold text-slate-800">
                    Workspace Artifact Diff ({plan.artifacts.length} file{plan.artifacts.length === 1 ? '' : 's'}) · Targets: {plan.targets.map((t) => t.label).join(', ')}
                  </span>
                  <span className="font-mono text-slate-500 truncate max-w-[260px]">
                    Backup: {plan.backupDir}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 px-3.5 font-medium">Artifact</th>
                        <th className="py-2 px-3 font-medium">Diff</th>
                        <th className="py-2 px-3 font-medium">Gate</th>
                        <th className="py-2 px-3.5 font-medium">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {plan.artifacts.map((art) => (
                        <tr key={art.relativePath} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3.5">
                            <div className="font-mono font-medium text-slate-900">
                              {art.relativePath}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 truncate max-w-[300px]">
                              {art.targetPath}
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono whitespace-nowrap">
                            <span
                              className={
                                art.diffStatus === 'added'
                                  ? 'text-teal-700 font-semibold'
                                  : art.diffStatus === 'modified'
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-slate-500'
                              }
                            >
                              {art.diffStatus}
                            </span>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={
                                art.approved
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-slate-500'
                              }
                            >
                              {art.statusLabel}
                            </span>
                          </td>
                          <td className="py-2 px-3.5 font-mono text-slate-600 whitespace-nowrap">
                            {art.receiptId || 'none'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Copyable PowerShell Commands */}
              <div className="space-y-2.5 text-xs">
                <div>
                  <div className="text-slate-600 font-medium mb-1">
                    1. Preview without writing (DryRun for selected IDEs)
                  </div>
                  <pre className="p-2.5 bg-slate-50 border border-slate-200 rounded-md font-mono text-[11px] text-slate-800 overflow-x-auto">
                    {plan.dryRunCommand}
                  </pre>
                </div>
                <div>
                  <div className="text-slate-600 font-medium mb-1">
                    2. Backup, resolve Windows DPAPI vault keys, and sync selected IDEs
                  </div>
                  <pre className="p-2.5 bg-slate-50 border border-slate-200 rounded-md font-mono text-[11px] text-slate-800 overflow-x-auto">
                    {plan.applyCommand}
                  </pre>
                </div>
                <div>
                  <div className="text-slate-600 font-medium mb-1">
                    3. Or auto-detect installed Windows IDE folders automatically
                  </div>
                  <pre className="p-2.5 bg-slate-50 border border-slate-200 rounded-md font-mono text-[11px] text-slate-800 overflow-x-auto">
                    {plan.autoDetectCommand}
                  </pre>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!plan}
              onClick={() => plan && void copyText('dryrun', plan.dryRunCommand)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {copiedKey === 'dryrun' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedKey === 'dryrun' ? 'Copied DryRun' : 'Copy DryRun'}</span>
            </button>
            <button
              type="button"
              disabled={!plan}
              onClick={() => plan && void copyText('apply', plan.applyCommand)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {copiedKey === 'apply' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-white" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedKey === 'apply' ? 'Copied Apply' : 'Copy Apply'}</span>
            </button>
            <button
              type="button"
              disabled={!plan}
              onClick={() => plan && void copyText('autodetect', plan.autoDetectCommand)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedKey === 'autodetect' ? 'Copied AutoDetect' : 'Copy AutoDetect'}</span>
            </button>
            <button
              type="button"
              disabled={!plan}
              onClick={() => plan && void copyText('rollback', plan.rollbackScript)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedKey === 'rollback' ? 'Copied Rollback' : 'Copy Rollback'}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadScript()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Preparing...' : 'Download sync-host.ps1'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
