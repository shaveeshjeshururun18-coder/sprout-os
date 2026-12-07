export type CompatibilityVerdict = 'COMPATIBLE' | 'CONDITIONAL' | 'INCOMPATIBLE_HOST';

export interface RepoIntelligenceReport {
  analyzedAt: string;
  owner: string;
  repo: string;
  fullName: string;
  url: string;
  stars: number;
  forks: number;
  openIssues: number;
  license: string;
  commercialSafe: boolean;
  lastPushedAt: string;
  daysSincePush: number;
  primaryLanguage: string;
  runtimes: string[];
  archetype: 'MCP Server' | 'CLI / Tool' | 'AI Agent / Framework' | 'Web App / SaaS' | 'Library / SDK' | 'Knowledge / Skills';
  hasTests: boolean;
  hasCi: boolean;
  hasDocker: boolean;
  hasSkillMd: boolean;
  dependencyCount: number;
  heavyDependencies: string[];
  riskFlags: string[];
  estimatedRamMb: number;
  estimatedVramGb: number;
  installMethod: 'skill_md' | 'remote_mcp' | 'npx' | 'uvx' | 'pip' | 'npm' | 'binary_or_go' | 'docker';
  safeVerifyCommand: string;
  hostEnvelope: {
    hostRamGb: number;
    hostVramGb: number;
    fitsRam: boolean;
    fitsVram: boolean;
    verdict: CompatibilityVerdict;
    summary: string;
  };
  scores: {
    architecture: number;
    maintenance: number;
    safety: number;
    practicalUtility: number;
    overall: number;
  };
  highlights: string[];
}

export interface RepoAnalysisInput {
  owner: string;
  repo: string;
  url: string;
  description: string;
  stars: number;
  forks: number;
  openIssues: number;
  license: string;
  pushedAt: string;
  language: string;
  topics: string[];
  rootFiles: string[];
  packageJson?: {
    name?: string;
    bin?: unknown;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  } | null;
  pyprojectText?: string | null;
  requirementsText?: string | null;
  readmeExcerpt?: string | null;
  hostRamGb?: number;
  hostVramGb?: number;
  nowMs?: number;
}

const HEAVY_DEP_PATTERNS: Array<{ pattern: RegExp; label: string; ramMb: number; vramGb: number }> = [
  { pattern: /\b(torch|pytorch|torchvision|torchaudio)\b/i, label: 'PyTorch (heavy ML runtime)', ramMb: 1800, vramGb: 2.5 },
  { pattern: /\b(vllm|deepspeed|bitsandbytes|triton|flash-attn|xformers|cuda)\b/i, label: 'CUDA/GPU Inference Stack', ramMb: 2600, vramGb: 6.0 },
  { pattern: /\b(tensorflow|keras|jax)\b/i, label: 'TensorFlow/JAX Runtime', ramMb: 1600, vramGb: 2.5 },
  { pattern: /\b(diffusers|stable-diffusion|comfy)\b/i, label: 'Diffusion Image Pipeline', ramMb: 2800, vramGb: 4.0 },
  { pattern: /\b(playwright|puppeteer|selenium|chromium)\b/i, label: 'Headless Browser Engine', ramMb: 420, vramGb: 0 },
  { pattern: /\b(electron)\b/i, label: 'Electron Desktop Shell', ramMb: 380, vramGb: 0 },
  { pattern: /\b(transformers|sentence-transformers|chromadb|faiss)\b/i, label: 'Local Embedding/Transformers', ramMb: 650, vramGb: 0.8 },
];

export function analyzeRepositoryIntelligence(input: RepoAnalysisInput): RepoIntelligenceReport {
  const nowMs = input.nowMs ?? Date.now();
  const analyzedAt = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const hostRamGb = input.hostRamGb ?? 7.88;
  const hostVramGb = input.hostVramGb ?? 2.0;

  const filesLower = input.rootFiles.map((f) => f.toLowerCase());
  const hasPackageJson = filesLower.includes('package.json') || Boolean(input.packageJson);
  const hasPyproject = filesLower.includes('pyproject.toml') || Boolean(input.pyprojectText);
  const hasRequirements = filesLower.includes('requirements.txt') || Boolean(input.requirementsText);
  const hasCargo = filesLower.includes('cargo.toml');
  const hasGoMod = filesLower.includes('go.mod');
  const hasCMake = filesLower.includes('cmakelists.txt') || filesLower.includes('makefile');
  const hasDocker = filesLower.some((f) => f.includes('dockerfile') || f.includes('docker-compose'));
  const hasSkillMd = filesLower.includes('skill.md');
  const hasCi = filesLower.includes('.github');
  const hasTests =
    filesLower.some((f) => /^(tests?|__tests__|spec|pytest\.ini|vitest\.config|jest\.config)/.test(f)) ||
    Boolean(input.packageJson?.scripts?.test);

  const runtimes: string[] = [];
  if (hasPackageJson) runtimes.push('Node.js / TypeScript');
  if (hasPyproject || hasRequirements) runtimes.push('Python');
  if (hasGoMod) runtimes.push('Go');
  if (hasCargo) runtimes.push('Rust');
  if (hasCMake) runtimes.push('C / C++');
  if (input.language) {
    const langLower = input.language.toLowerCase();
    const alreadyCovered = runtimes.some((r) => r.toLowerCase().includes(langLower));
    if (!alreadyCovered) runtimes.unshift(input.language);
  }
  if (hasDocker) runtimes.push('Docker');

  // Gather dependencies from package.json + pyproject.toml + requirements.txt
  const depNames: string[] = [];
  if (input.packageJson?.dependencies) {
    depNames.push(...Object.keys(input.packageJson.dependencies));
  }
  if (input.packageJson?.devDependencies) {
    depNames.push(...Object.keys(input.packageJson.devDependencies));
  }
  if (input.requirementsText) {
    for (const line of input.requirementsText.split(/\r?\n/)) {
      const cleaned = line.trim().replace(/[#;].*$/, '').split(/[=<>!~\[]/)[0].trim();
      if (cleaned && /^[a-z0-9._-]+$/i.test(cleaned)) depNames.push(cleaned);
    }
  }
  if (input.pyprojectText) {
    const depMatches = input.pyprojectText.matchAll(/"([a-zA-Z0-9._-]+)(?:[=<>!~\[]|")/g);
    for (const m of depMatches) {
      if (m[1] && m[1].length >= 2 && m[1].length <= 45) depNames.push(m[1]);
    }
  }
  const uniqueDeps = [...new Set(depNames.map((d) => d.toLowerCase()))];

  const combinedText = `${input.repo} ${input.description} ${input.topics.join(' ')} ${uniqueDeps.join(' ')} ${(input.readmeExcerpt || '').slice(0, 2500)}`;

  // Detect archetype
  let archetype: RepoIntelligenceReport['archetype'] = 'Library / SDK';
  if (hasSkillMd || /\bskill\.md\b|awesome-/i.test(combinedText)) {
    archetype = 'Knowledge / Skills';
  } else if (/\bmcp\b|model context protocol|@modelcontextprotocol/i.test(combinedText)) {
    archetype = 'MCP Server';
  } else if (/\b(agent|agentic|swarm|orchestrat|langgraph|crewai|workflow)\b/i.test(combinedText)) {
    archetype = 'AI Agent / Framework';
  } else if (input.packageJson?.bin || hasGoMod || hasCargo || /\bcli\b|command[- ]line/i.test(combinedText)) {
    archetype = 'CLI / Tool';
  } else if (/\b(next|vite|react|svelte|saas|dashboard|web app|frontend)\b/i.test(combinedText)) {
    archetype = 'Web App / SaaS';
  }

  // Heavy dependency & hardware footprint estimation
  const heavyDependencies: string[] = [];
  let estimatedRamMb = hasSkillMd ? 0 : hasGoMod || hasCargo || hasCMake ? 45 : hasPackageJson ? 95 : hasPyproject || hasRequirements ? 130 : 60;
  let estimatedVramGb = 0;

  for (const rule of HEAVY_DEP_PATTERNS) {
    if (rule.pattern.test(uniqueDeps.join(' ')) || rule.pattern.test(input.description)) {
      heavyDependencies.push(rule.label);
      estimatedRamMb = Math.max(estimatedRamMb, rule.ramMb);
      estimatedVramGb = Math.max(estimatedVramGb, rule.vramGb);
    }
  }
  if (hasDocker && /\bdocker compose up\b/i.test(input.readmeExcerpt || '') && !hasPackageJson && !hasPyproject) {
    estimatedRamMb = Math.max(estimatedRamMb, 900);
  }

  // Risk checks
  const riskFlags: string[] = [];
  const commercialSafe = /\b(mit|apache|bsd|isc|unlicense|0bsd|mpl)\b/i.test(input.license || '');
  if (!input.license || /unknown|none|noassertion/i.test(input.license)) {
    riskFlags.push('No verified SPDX license detected');
  } else if (!commercialSafe) {
    riskFlags.push(`Non-permissive license (${input.license}) — review before commercial redistribution`);
  }
  if (input.packageJson?.scripts?.postinstall && /curl|wget|powershell|sh\s+-c/i.test(input.packageJson.scripts.postinstall)) {
    riskFlags.push('Shell download detected in npm postinstall script');
  }
  if (/(curl\s+[^|\n]+\|\s*(ba)?sh|iwr\s+[^|\n]+\|\s*iex)/i.test(input.readmeExcerpt || '')) {
    riskFlags.push('README recommends piping remote script directly into shell');
  }

  // Freshness / maintenance
  const pushedMs = Date.parse(input.pushedAt || '');
  const daysSincePush = Number.isFinite(pushedMs) ? Math.max(0, Math.floor((nowMs - pushedMs) / 86_400_000)) : 365;
  if (daysSincePush > 365) {
    riskFlags.push(`No commits in ${daysSincePush} days (stale maintenance)`);
  }

  // Determine cleanest install method + safe dry-run verify command
  let installMethod: RepoIntelligenceReport['installMethod'] = 'npm';
  let safeVerifyCommand = `git clone --depth 1 ${input.url}`;
  if (hasSkillMd) {
    installMethod = 'skill_md';
    safeVerifyCommand = `Inspect SKILL.md (0 MB RAM — safe zero-daemon graft)`;
  } else if (archetype === 'MCP Server' && /https:\/\/[^\s)"]+\/mcp/i.test(input.readmeExcerpt || '')) {
    installMethod = 'remote_mcp';
    safeVerifyCommand = `Probe remote HTTPS MCP endpoint (0 MB local RAM)`;
  } else if (hasPackageJson && (input.packageJson?.bin || archetype === 'MCP Server')) {
    installMethod = 'npx';
    safeVerifyCommand = `npx -y ${input.packageJson?.name || input.repo} --help`;
  } else if (hasPyproject) {
    installMethod = 'uvx';
    safeVerifyCommand = `uvx ${input.repo} --help`;
  } else if (hasRequirements) {
    installMethod = 'pip';
    safeVerifyCommand = `python -m venv .venv && pip install -r requirements.txt`;
  } else if (hasGoMod || hasCargo) {
    installMethod = 'binary_or_go';
    safeVerifyCommand = hasGoMod ? `go test ./...` : `cargo check`;
  } else if (hasDocker) {
    installMethod = 'docker';
    safeVerifyCommand = `docker build --no-cache -t ${input.repo.toLowerCase()} .`;
  }

  // Compatibility Lab Verdict against 7.88 GB RAM / 2.0 GB MX130 VRAM host
  const ramCeilingMb = Math.round(hostRamGb * 1024 * 0.45); // Never allow a single tool to eat >45% of total RAM
  const fitsRam = estimatedRamMb <= ramCeilingMb;
  const fitsVram = estimatedVramGb <= hostVramGb;
  let verdict: CompatibilityVerdict = 'COMPATIBLE';
  let hostSummary = `Fits host comfortably (~${estimatedRamMb} MB RAM, ${estimatedVramGb.toFixed(1)} GB VRAM vs ${hostRamGb} GB RAM / ${hostVramGb} GB MX130).`;

  if (!fitsVram || estimatedRamMb > hostRamGb * 1024 * 0.75) {
    verdict = 'INCOMPATIBLE_HOST';
    hostSummary = `Exceeds local host limits (~${estimatedRamMb} MB RAM / ${estimatedVramGb.toFixed(1)} GB VRAM needed vs ${hostVramGb} GB MX130). Route to free cloud API or Watchlist.`;
  } else if (!fitsRam || heavyDependencies.length > 0 || riskFlags.length >= 2) {
    verdict = 'CONDITIONAL';
    hostSummary = `Runs conditionally on host (~${estimatedRamMb} MB RAM) — stage on demand and close idle stdio servers before launching.`;
  }

  // Sub-scores (0-100)
  const architecture = Math.min(
    100,
    55 + (hasTests ? 15 : 0) + (hasCi ? 10 : 0) + (hasSkillMd || archetype === 'MCP Server' ? 12 : 6) + (uniqueDeps.length > 0 && uniqueDeps.length <= 25 ? 8 : 0),
  );
  const maintenance = Math.min(
    100,
    (daysSincePush <= 30 ? 55 : daysSincePush <= 120 ? 45 : daysSincePush <= 365 ? 30 : 12) +
      (input.stars >= 5000 ? 35 : input.stars >= 500 ? 28 : input.stars >= 100 ? 20 : 12) +
      (input.forks >= 50 ? 10 : 5),
  );
  const safety = Math.max(
    15,
    95 - riskFlags.length * 22 - (heavyDependencies.length > 1 ? 10 : 0),
  );
  const practicalUtility = Math.min(
    100,
    58 +
      (verdict === 'COMPATIBLE' ? 22 : verdict === 'CONDITIONAL' ? 10 : 0) +
      (commercialSafe ? 12 : 0) +
      (installMethod === 'skill_md' || installMethod === 'remote_mcp' || installMethod === 'npx' || installMethod === 'uvx' ? 8 : 2),
  );
  const overall = Math.round(architecture * 0.25 + maintenance * 0.25 + safety * 0.25 + practicalUtility * 0.25);

  const highlights: string[] = [
    `Detected ${archetype} built with ${runtimes.join(', ') || 'source files'} (${uniqueDeps.length} parsed dependencies).`,
    `Install path: ${installMethod} · ${hasTests ? 'Test suite present' : 'No root test directory detected'} · ${hasCi ? 'GitHub Actions CI present' : 'No CI folder in root'}.`,
    commercialSafe
      ? `Commercial-safe permissive license (${input.license}).`
      : `License caution: ${input.license || 'Unverified'}.`,
  ];

  return {
    analyzedAt,
    owner: input.owner,
    repo: input.repo,
    fullName: `${input.owner}/${input.repo}`,
    url: input.url,
    stars: input.stars,
    forks: input.forks,
    openIssues: input.openIssues,
    license: input.license || 'Unknown',
    commercialSafe,
    lastPushedAt: (input.pushedAt || '').slice(0, 10) || 'unknown',
    daysSincePush,
    primaryLanguage: input.language || runtimes[0] || 'Unknown',
    runtimes,
    archetype,
    hasTests,
    hasCi,
    hasDocker,
    hasSkillMd,
    dependencyCount: uniqueDeps.length,
    heavyDependencies,
    riskFlags,
    estimatedRamMb,
    estimatedVramGb,
    installMethod,
    safeVerifyCommand,
    hostEnvelope: {
      hostRamGb,
      hostVramGb,
      fitsRam,
      fitsVram,
      verdict,
      summary: hostSummary,
    },
    scores: {
      architecture,
      maintenance,
      safety,
      practicalUtility,
      overall,
    },
    highlights,
  };
}
