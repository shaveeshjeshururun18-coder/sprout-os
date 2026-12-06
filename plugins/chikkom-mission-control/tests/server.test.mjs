import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleRpcRequest, collectChikkomStatus } from '../dist/server.mjs';

test('initialize and list tools & resources', () => {
  const init = handleRpcRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(init.result.serverInfo.name, 'chikkom-mission-control');

  const tools = handleRpcRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(tools.result.tools.length, 3);
  assert.equal(tools.result.tools[0].name, 'open_mission_control');

  const res = handleRpcRequest({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'ui://chikkom/panel.html' } });
  assert.ok(res.result.contents[0].text.includes('Chikkom Mission Control'));
});

test('collectChikkomStatus returns valid live metrics', () => {
  const status = collectChikkomStatus();
  assert.ok(status.pluginsCount >= 1);
  assert.ok(status.system.totalMemGb > 0);
});

test('collectChikkomStatus reads capabilityTree safely when missing, invalid, or valid', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chikkom-mc-'));
  try {
    const missing = collectChikkomStatus({ treePath: path.join(tmpDir, 'missing.json') });
    assert.equal(missing.capabilityTree.available, false);
    assert.equal(missing.capabilityTree.nodes.length, 0);

    const corruptPath = path.join(tmpDir, 'corrupt.json');
    fs.writeFileSync(corruptPath, '{bad json', 'utf8');
    const corrupt = collectChikkomStatus({ treePath: corruptPath });
    assert.equal(corrupt.capabilityTree.available, false);
    assert.equal(corrupt.capabilityTree.nodes.length, 0);

    const validPath = path.join(tmpDir, 'tree.json');
    fs.writeFileSync(
      validPath,
      JSON.stringify({
        updated_at: '2026-12-06T10:00:00Z',
        counts: { ALREADY_LIVE: 2, AUTO_GRAFT: 1, STAGE_ON_DEMAND: 1, SKIP_OVERLAP: 0, REJECT_HW_OR_RISK: 0 },
        nodes: [
          { canonical_id: 'github.com/safishamsi/graphify', name: 'safishamsi/graphify', branch: 'code_intel', verdict: 'AUTO_GRAFT' },
        ],
      }),
      'utf8',
    );
    const valid = collectChikkomStatus({ treePath: validPath });
    assert.equal(valid.capabilityTree.available, true);
    assert.equal(valid.capabilityTree.counts.AUTO_GRAFT, 1);
    assert.equal(valid.capabilityTree.nodes.length, 1);
    assert.equal(valid.capabilityTree.nodes[0].id, 'github.com/safishamsi/graphify');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
