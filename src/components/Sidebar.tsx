import {
  Clock,
  FileText,
  GitBranch,
  Layers,
  LayoutDashboard,
  Network,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { TreeFile } from '../lib/types';
import { formatLastSyncedLabel, type DailySyncStatus } from '../lib/syncScheduler';

export type NavTab =
  | 'overview'
  | 'secops'
  | 'quarantine'
  | 'tree'
  | 'intake'
  | 'intelligence'
  | 'reports'
  | 'router';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  tree: TreeFile;
  autoGraftCount: number;
  stdioCount: number;
  dailySync?: DailySyncStatus;
  syncing?: boolean;
  onSyncNow?: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Mission Control', icon: LayoutDashboard },
  { id: 'secops', label: 'Security Ops', icon: ShieldAlert },
  { id: 'quarantine', label: 'Safe Intake Gate', icon: ShieldCheck },
  { id: 'tree', label: 'Capability Tree', icon: GitBranch },
  { id: 'intake', label: 'Discovery Intake', icon: PlusCircle },
  { id: 'intelligence', label: 'Intelligence 2.0', icon: Layers },
  { id: 'reports', label: 'Reports & Watchlist', icon: FileText },
  { id: 'router', label: 'Failover Router', icon: Network },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  tree,
  autoGraftCount,
  stdioCount,
  dailySync,
  syncing = false,
  onSyncNow,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col justify-between bg-white border-r border-slate-200">
      <div>
        <div className="flex items-center justify-between px-5 h-14 border-b border-slate-200">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Sprout-OS
          </span>
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="p-2 text-slate-500 hover:text-slate-900 md:hidden"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav aria-label="Workspace sections" className="p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </span>
                {item.id === 'tree' && autoGraftCount > 0 && (
                  <span className="font-mono tabular-nums text-xs font-semibold text-teal-700">
                    {autoGraftCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-200 text-xs text-slate-600">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-900 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>Last Synced</span>
            </span>
            {onSyncNow && (
              <button
                type="button"
                disabled={syncing || dailySync?.inFlight}
                onClick={onSyncNow}
                aria-label="Sync discovery pipeline now"
                title="Refresh GitHub & Web discovery now (auto-runs every 24h)"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-900 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${syncing || dailySync?.inFlight ? 'animate-spin' : ''}`} />
                <span>{syncing || dailySync?.inFlight ? 'Syncing' : 'Sync'}</span>
              </button>
            )}
          </div>
          <div
            className="flex items-center justify-between font-mono tabular-nums text-[11px]"
            title={dailySync?.lastSyncedAt ? `Last synced UTC: ${dailySync.lastSyncedAt} · Next scheduled: ${dailySync.nextSyncAt}` : 'Automatic sync runs every 24 hours'}
          >
            <span className="text-slate-800 font-medium">
              {syncing || dailySync?.inFlight
                ? 'Refreshing...'
                : formatLastSyncedLabel(dailySync?.lastSyncedAt)}
            </span>
            <span className="text-slate-500">
              {dailySync?.intervalHours ?? 24}h auto
            </span>
          </div>
        </div>

        <div className="p-4 space-y-1.5">
          <div className="font-semibold text-slate-900">Host Hardware Budget</div>
          <div className="flex justify-between font-mono tabular-nums">
            <span>System RAM</span>
            <span>
              {tree.env.free_ram_gb} / {tree.env.total_ram_gb} GB
            </span>
          </div>
          <div className="flex justify-between font-mono tabular-nums">
            <span>GPU VRAM (MX130)</span>
            <span>{tree.env.vram_gb.toFixed(1)} GB</span>
          </div>
          <div className="flex justify-between font-mono tabular-nums">
            <span>E:\ Model Storage</span>
            <span>{tree.env.disk_e_free_gb} GB free</span>
          </div>
          <div className="flex justify-between font-mono tabular-nums">
            <span>Active Stdio Cap</span>
            <span>{stdioCount} / 5 max</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden md:block w-64 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div className="w-64 h-full shadow-lg">{navContent}</div>
          <button
            type="button"
            aria-label="Dismiss navigation backdrop"
            className="flex-1 bg-slate-900/30"
            onClick={onCloseMobile}
          />
        </div>
      )}
    </>
  );
}
