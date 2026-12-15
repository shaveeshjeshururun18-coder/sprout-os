/**
 * Sprout-OS 8.0 — Static $0 GitHub Pages Capability Atlas Builder
 *
 * Usage:
 *   npx tsx scripts/build-capability-atlas.ts [--out-dir=atlas-dist] [--base-url=https://...]
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  createSeedAegisCollectiveState,
  type AegisCollectiveState,
} from '../src/lib/aegisCollectiveEngine.ts';
import {
  generateCapabilityAtlasBundle,
  type FederatedMcpCardLike,
} from '../src/lib/capabilityAtlasGenerator.ts';
import type { MapElitesCell, OmniMeshState } from '../src/lib/omniMeshEngine.ts';

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function parseArg(prefix: string, fallback: string): string {
  const match = process.argv.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() || fallback : fallback;
}

function main(): void {
  const rootDir = path.resolve(process.cwd());
  const discoveryDir = path.join(rootDir, 'docs', 'discovery');
  const outDirRel = parseArg('--out-dir=', 'atlas-dist');
  const outDir = path.resolve(rootDir, outDirRel);
  if (!outDir.startsWith(rootDir + path.sep)) {
    throw new Error(`Refusing to write Capability Atlas outside workspace root: ${outDir}`);
  }

  const baseUrl = parseArg(
    '--base-url=',
    'https://shaveeshjeshururun18-coder.github.io/sprout-os',
  );

  const treeDoc = readJsonSafe<{ nodes?: unknown[]; total_nodes?: number }>(
    path.join(discoveryDir, 'tree.json'),
  );
  const treeNodeCount =
    typeof treeDoc?.total_nodes === 'number'
      ? treeDoc.total_nodes
      : Array.isArray(treeDoc?.nodes)
        ? treeDoc.nodes.length
        : 0;

  const omniDoc = readJsonSafe<OmniMeshState>(path.join(discoveryDir, 'omni_mesh_state.json'));
  const mapElites: MapElitesCell[] = Array.isArray(omniDoc?.mapElitesGrid?.elites)
    ? omniDoc.mapElitesGrid.elites
    : [];

  const aegisDoc = readJsonSafe<AegisCollectiveState>(
    path.join(discoveryDir, 'aegis_collective_state.json'),
  );
  const aegisState =
    aegisDoc && aegisDoc.schema_version === 1 ? aegisDoc : createSeedAegisCollectiveState();

  const mcpCard = readJsonSafe<FederatedMcpCardLike>(
    path.join(discoveryDir, 'federated_mcp_card.json'),
  ) ?? {
    schema_version: '2026-07-28',
    name: 'sprout-os-omni-mesh',
    description: 'Universal Meta-Intelligence Mesh & Verified Capability Registry (8 GB RAM safe)',
    endpoint: `${baseUrl}/mcp`,
    wellKnownPath: '/.well-known/mcp-server-card.json',
    transport: 'stdio+streamable-http',
    eliteCount: mapElites.length,
  };

  const bundle = generateCapabilityAtlasBundle({
    baseUrl,
    treeNodeCount,
    mapElites,
    aegisState,
    mcpCard,
  });

  fs.rmSync(outDir, { recursive: true, force: true });
  for (const file of bundle.files) {
    const target = path.resolve(outDir, file.relativePath);
    if (!target.startsWith(outDir + path.sep)) {
      throw new Error(`Unsafe atlas artifact path: ${file.relativePath}`);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content, 'utf8');
  }

  // Ensure GitHub Pages serves .well-known/ without Jekyll stripping dotfiles
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

  console.log(
    `[build-capability-atlas] Built ${bundle.files.length} files into ${path.relative(rootDir, outDir)} ` +
      `(tree=${bundle.stats.treeNodeCount}, elites=${bundle.stats.mapElitesCount}, slsa=${bundle.stats.slsaEnvelopesCount}, temporal=${bundle.stats.temporalActiveCount}+${bundle.stats.temporalSupersededCount}).`,
  );
}

main();
