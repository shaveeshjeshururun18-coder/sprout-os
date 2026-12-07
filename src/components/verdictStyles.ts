import type { Verdict } from '../lib/types';

export const VERDICT_LABELS: Record<Verdict, string> = {
  ALREADY_LIVE: 'Live',
  AUTO_GRAFT: 'Auto-Graft',
  REPLACE_CANDIDATE: 'Upgrade Swap',
  STAGE_ON_DEMAND: 'Staged',
  SKIP_OVERLAP: 'Overlap',
  REJECT_HW_OR_RISK: 'Rejected',
};

export const VERDICT_TEXT_CLASS: Record<Verdict, string> = {
  ALREADY_LIVE: 'text-emerald-700',
  AUTO_GRAFT: 'text-teal-700',
  REPLACE_CANDIDATE: 'text-teal-800',
  STAGE_ON_DEMAND: 'text-amber-700',
  SKIP_OVERLAP: 'text-slate-600',
  REJECT_HW_OR_RISK: 'text-rose-700',
};

export const VERDICT_BAR_CLASS: Record<Verdict, string> = {
  ALREADY_LIVE: 'bg-emerald-600',
  AUTO_GRAFT: 'bg-teal-600',
  REPLACE_CANDIDATE: 'bg-teal-700',
  STAGE_ON_DEMAND: 'bg-amber-500',
  SKIP_OVERLAP: 'bg-slate-400',
  REJECT_HW_OR_RISK: 'bg-rose-600',
};

export const BRANCH_LABELS: Record<string, string> = {
  code_intel: 'Code Intelligence',
  ui_frontend: 'UI & Frontend',
  models_router: 'Models & Router',
  docs_web: 'Docs & Web',
  agent_harness: 'Agent Harness',
  cloud_swarm: 'Cloud Swarm',
  automation_workflows: 'Automation',
  docs: 'Docs & Guides',
  general: 'General',
};
