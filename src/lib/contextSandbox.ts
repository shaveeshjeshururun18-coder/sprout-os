/**
 * Sprout-OS Step 2: SQLite FTS5 + BM25 Context-Mode Output Sandbox
 *
 * Inspired by mksglu/context-mode:
 * - Intercepts any tool/terminal/JSON output larger than `thresholdBytes` (default 4 KB).
 * - Redacts sensitive tokens/secrets before persistence so credentials never enter the index.
 * - Chunks and indexes the output into Node 22's built-in `node:sqlite` FTS5 virtual table.
 * - Returns a compact (~300-byte) structural summary + `ctxHandle` so the LLM context saves
 *   95–99% of tokens while retaining instant BM25 full-text search via `ctx_search(query)`.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_CONTEXT_THRESHOLD_BYTES = 4096;
export const DEFAULT_CHUNK_MAX_CHARS = 900;
export const DEFAULT_MAX_BUFFERS = 120;

export interface ContextSandboxIngestInput {
  sourceTool: string;
  content: string;
  contentType?: 'text' | 'json' | 'log' | 'markdown';
  thresholdBytes?: number;
  nowIso?: string;
}

export interface ContextSandboxIngestResult {
  sandboxed: boolean;
  handle: string | null;
  sourceTool: string;
  contentType: 'text' | 'json' | 'log' | 'markdown';
  originalBytes: number;
  summaryBytes: number;
  estimatedTokensRaw: number;
  estimatedTokensSummary: number;
  compressionRatioPct: number;
  chunkCount: number;
  secretsRedactedCount: number;
  summary: string;
  contentSha256: string;
  createdAt: string;
  engine: 'sqlite-fts5' | 'memory-fallback';
}

export interface ContextSearchHit {
  handle: string;
  sourceTool: string;
  chunkIndex: number;
  heading: string;
  snippet: string;
  bm25Score: number;
}

export interface ContextSandboxBufferMeta {
  handle: string;
  sourceTool: string;
  contentType: string;
  originalBytes: number;
  summaryBytes: number;
  compressionRatioPct: number;
  chunkCount: number;
  secretsRedactedCount: number;
  contentSha256: string;
  createdAt: string;
  summary: string;
}

export interface ContextSandboxStats {
  engine: 'sqlite-fts5' | 'memory-fallback';
  thresholdBytes: number;
  totalBuffers: number;
  totalChunks: number;
  totalRawBytes: number;
  totalSummaryBytes: number;
  totalTokensSaved: number;
  averageCompressionPct: number;
  buffers: ContextSandboxBufferMeta[];
}

const SANDBOX_SECRET_PATTERNS: RegExp[] = [
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{18,}\b/g,
  /\bAIza[0-9A-Za-z\-_]{35}\b/g,
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  /Bearer\s+[A-Za-z0-9._-]{20,}/gi,
  /-----BEGIN\s+(?:RSA|OPENSSH|EC|DSA|PGP)?\s*PRIVATE KEY-----[\s\S]*?-----END\s+(?:RSA|OPENSSH|EC|DSA|PGP)?\s*PRIVATE KEY-----/g,
];

export function redactSandboxSecrets(text: string): { sanitized: string; redactedCount: number } {
  let sanitized = String(text ?? '');
  let redactedCount = 0;
  for (const re of SANDBOX_SECRET_PATTERNS) {
    sanitized = sanitized.replace(re, () => {
      redactedCount += 1;
      return '[REDACTED_SECRET]';
    });
  }
  return { sanitized, redactedCount };
}

function estimateTokens(text: string): number {
  const bytes = Buffer.byteLength(text, 'utf8');
  return Math.max(1, Math.ceil(bytes / 4));
}

function detectContentType(text: string, hint?: 'text' | 'json' | 'log' | 'markdown'): 'text' | 'json' | 'log' | 'markdown' {
  if (hint) return hint;
  const trimmed = text.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // fall through
    }
  }
  if (/^#{1,3}\s+/m.test(trimmed)) return 'markdown';
  if (/^\[\d{4}-\d{2}-\d{2}|(?:INFO|WARN|ERROR|DEBUG)\b/m.test(trimmed)) return 'log';
  return 'text';
}

function chunkContentForFts(
  content: string,
  contentType: 'text' | 'json' | 'log' | 'markdown',
  maxChunkChars = DEFAULT_CHUNK_MAX_CHARS,
): Array<{ heading: string; body: string }> {
  const chunks: Array<{ heading: string; body: string }> = [];
  const lines = content.split(/\r?\n/);
  let currentHeading = `${contentType}:start`;
  let currentLines: string[] = [];
  let currentLen = 0;

  const flush = () => {
    const body = currentLines.join('\n').trim();
    if (body) {
      chunks.push({ heading: currentHeading, body });
    }
    currentLines = [];
    currentLen = 0;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (contentType === 'markdown' && /^#{1,4}\s+/.test(line)) {
      flush();
      currentHeading = line.replace(/^#+\s+/, '').trim().slice(0, 80) || `section-${i + 1}`;
    } else if (contentType === 'log' && /(?:ERROR|WARN|FAIL|CRITICAL)/i.test(line) && currentLen > maxChunkChars / 2) {
      flush();
      currentHeading = `log-line-${i + 1}`;
    }

    if (currentLen + line.length + 1 > maxChunkChars && currentLines.length > 0) {
      flush();
      currentHeading = `${contentType}:lines-${Math.max(1, i - 1)}..${i + 15}`;
    }

    if (line.length > maxChunkChars) {
      for (let pos = 0; pos < line.length; pos += maxChunkChars) {
        chunks.push({
          heading: `${currentHeading}:part-${Math.floor(pos / maxChunkChars) + 1}`,
          body: line.slice(pos, pos + maxChunkChars),
        });
      }
      continue;
    }

    currentLines.push(line);
    currentLen += line.length + 1;
  }
  flush();

  if (chunks.length === 0 && content.trim()) {
    chunks.push({ heading: `${contentType}:chunk-0`, body: content.trim().slice(0, maxChunkChars) });
  }
  return chunks;
}

function buildCompactSummary(input: {
  handle: string;
  sourceTool: string;
  contentType: 'text' | 'json' | 'log' | 'markdown';
  content: string;
  originalBytes: number;
  chunkCount: number;
}): string {
  const lines = input.content.split(/\r?\n/);
  let detail = '';

  if (input.contentType === 'json') {
    try {
      const parsed = JSON.parse(input.content) as unknown;
      if (Array.isArray(parsed)) {
        detail = `JSON array (${parsed.length} items)`;
      } else if (parsed && typeof parsed === 'object') {
        const keys = Object.keys(parsed as Record<string, unknown>).slice(0, 8);
        detail = `JSON keys=[${keys.join(', ')}]`;
      }
    } catch {
      detail = `${lines.length} lines`;
    }
  } else if (input.contentType === 'log') {
    const errors = lines.filter((l) => /\b(?:ERROR|FAIL|CRITICAL|EXCEPTION)\b/i.test(l)).length;
    const warns = lines.filter((l) => /\bWARN(?:ING)?\b/i.test(l)).length;
    detail = `${lines.length} log lines (${errors} errors, ${warns} warnings)`;
  } else {
    const headings = lines
      .filter((l) => /^#{1,3}\s+/.test(l))
      .map((l) => l.replace(/^#+\s+/, '').trim())
      .slice(0, 4);
    detail = headings.length > 0 ? `sections=[${headings.join(' | ')}]` : `${lines.length} lines`;
  }

  return `[CTX_SANDBOX handle=${input.handle} tool=${input.sourceTool} raw=${input.originalBytes}B chunks=${input.chunkCount} ${detail}] Query via ctx_search(query, "${input.handle}").`;
}

function sanitizeFtsQuery(rawQuery: string): string {
  const tokens = String(rawQuery || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.\-/]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 12);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
}

interface MemoryChunkRow {
  handle: string;
  sourceTool: string;
  chunkIndex: number;
  heading: string;
  body: string;
}

export class SqliteFtsContextSandbox {
  private db: DatabaseSync | null = null;
  private engine: 'sqlite-fts5' | 'memory-fallback' = 'memory-fallback';
  private memBuffers = new Map<string, ContextSandboxBufferMeta>();
  private memChunks: MemoryChunkRow[] = [];
  private readonly maxBuffers: number;
  private readonly defaultThresholdBytes: number;

  constructor(
    dbPath: string = ':memory:',
    options: { maxBuffers?: number; thresholdBytes?: number } = {},
  ) {
    this.maxBuffers = Math.max(10, options.maxBuffers ?? DEFAULT_MAX_BUFFERS);
    this.defaultThresholdBytes = Math.max(256, options.thresholdBytes ?? DEFAULT_CONTEXT_THRESHOLD_BYTES);

    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    try {
      const db = new DatabaseSync(dbPath);
      db.exec(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS ctx_buffers (
          handle TEXT PRIMARY KEY,
          source_tool TEXT NOT NULL,
          content_type TEXT NOT NULL,
          original_bytes INTEGER NOT NULL,
          summary_bytes INTEGER NOT NULL,
          compression_ratio_pct REAL NOT NULL,
          chunk_count INTEGER NOT NULL,
          secrets_redacted_count INTEGER NOT NULL,
          content_sha256 TEXT NOT NULL,
          summary TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_epoch_ms INTEGER NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS ctx_chunks_fts USING fts5(
          handle UNINDEXED,
          source_tool UNINDEXED,
          chunk_index UNINDEXED,
          heading,
          body,
          tokenize = 'porter unicode61'
        );
      `);
      this.db = db;
      this.engine = 'sqlite-fts5';
    } catch {
      this.db = null;
      this.engine = 'memory-fallback';
    }
  }

  getEngine(): 'sqlite-fts5' | 'memory-fallback' {
    return this.engine;
  }

  ingest(input: ContextSandboxIngestInput): ContextSandboxIngestResult {
    const nowIso = input.nowIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const sourceTool = String(input.sourceTool || 'unknown_tool').trim().slice(0, 80) || 'unknown_tool';
    const threshold = Math.max(256, input.thresholdBytes ?? this.defaultThresholdBytes);
    const { sanitized, redactedCount } = redactSandboxSecrets(input.content);
    const contentType = detectContentType(sanitized, input.contentType);
    const originalBytes = Buffer.byteLength(sanitized, 'utf8');
    const contentSha256 = createHash('sha256').update(sanitized, 'utf8').digest('hex');

    if (originalBytes <= threshold) {
      const tokens = estimateTokens(sanitized);
      return {
        sandboxed: false,
        handle: null,
        sourceTool,
        contentType,
        originalBytes,
        summaryBytes: originalBytes,
        estimatedTokensRaw: tokens,
        estimatedTokensSummary: tokens,
        compressionRatioPct: 0,
        chunkCount: 0,
        secretsRedactedCount: redactedCount,
        summary: sanitized,
        contentSha256,
        createdAt: nowIso,
        engine: this.engine,
      };
    }

    const handle = `ctx_${contentSha256.slice(0, 12)}`;
    const chunks = chunkContentForFts(sanitized, contentType);
    const summary = buildCompactSummary({
      handle,
      sourceTool,
      contentType,
      content: sanitized,
      originalBytes,
      chunkCount: chunks.length,
    });
    const summaryBytes = Buffer.byteLength(summary, 'utf8');
    const compressionRatioPct = Number(
      Math.max(0, Math.min(99.9, ((originalBytes - summaryBytes) / Math.max(1, originalBytes)) * 100)).toFixed(2),
    );
    const nowEpoch = Date.parse(nowIso) || Date.now();

    if (this.db) {
      this.db.prepare(`DELETE FROM ctx_chunks_fts WHERE handle = ?`).run(handle);
      this.db
        .prepare(
          `INSERT INTO ctx_buffers (
            handle, source_tool, content_type, original_bytes, summary_bytes,
            compression_ratio_pct, chunk_count, secrets_redacted_count,
            content_sha256, summary, created_at, updated_epoch_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(handle) DO UPDATE SET
            source_tool = excluded.source_tool,
            content_type = excluded.content_type,
            original_bytes = excluded.original_bytes,
            summary_bytes = excluded.summary_bytes,
            compression_ratio_pct = excluded.compression_ratio_pct,
            chunk_count = excluded.chunk_count,
            secrets_redacted_count = excluded.secrets_redacted_count,
            content_sha256 = excluded.content_sha256,
            summary = excluded.summary,
            created_at = excluded.created_at,
            updated_epoch_ms = excluded.updated_epoch_ms`,
        )
        .run(
          handle,
          sourceTool,
          contentType,
          originalBytes,
          summaryBytes,
          compressionRatioPct,
          chunks.length,
          redactedCount,
          contentSha256,
          summary,
          nowIso,
          nowEpoch,
        );

      const insertChunk = this.db.prepare(
        `INSERT INTO ctx_chunks_fts (handle, source_tool, chunk_index, heading, body) VALUES (?, ?, ?, ?, ?)`,
      );
      for (let idx = 0; idx < chunks.length; idx += 1) {
        insertChunk.run(handle, sourceTool, idx, chunks[idx].heading, chunks[idx].body);
      }

      // Enforce bounded buffer cap
      const staleHandles = this.db
        .prepare(
          `SELECT handle FROM ctx_buffers WHERE handle NOT IN (
            SELECT handle FROM ctx_buffers ORDER BY updated_epoch_ms DESC LIMIT ?
          )`,
        )
        .all(this.maxBuffers) as Array<{ handle: string }>;
      for (const row of staleHandles) {
        this.db.prepare(`DELETE FROM ctx_chunks_fts WHERE handle = ?`).run(row.handle);
        this.db.prepare(`DELETE FROM ctx_buffers WHERE handle = ?`).run(row.handle);
      }
    } else {
      this.memBuffers.set(handle, {
        handle,
        sourceTool,
        contentType,
        originalBytes,
        summaryBytes,
        compressionRatioPct,
        chunkCount: chunks.length,
        secretsRedactedCount: redactedCount,
        contentSha256,
        createdAt: nowIso,
        summary,
      });
      this.memChunks = this.memChunks.filter((c) => c.handle !== handle);
      chunks.forEach((ch, idx) => {
        this.memChunks.push({
          handle,
          sourceTool,
          chunkIndex: idx,
          heading: ch.heading,
          body: ch.body,
        });
      });
    }

    return {
      sandboxed: true,
      handle,
      sourceTool,
      contentType,
      originalBytes,
      summaryBytes,
      estimatedTokensRaw: estimateTokens(sanitized),
      estimatedTokensSummary: estimateTokens(summary),
      compressionRatioPct,
      chunkCount: chunks.length,
      secretsRedactedCount: redactedCount,
      summary,
      contentSha256,
      createdAt: nowIso,
      engine: this.engine,
    };
  }

  search(query: string, opts: { handle?: string; limit?: number } = {}): ContextSearchHit[] {
    const ftsQuery = sanitizeFtsQuery(query);
    if (!ftsQuery) return [];
    const limit = Math.max(1, Math.min(20, opts.limit ?? 5));
    const handle = opts.handle?.trim() || '';

    if (this.db) {
      const sql = handle
        ? `SELECT handle, source_tool, chunk_index, heading,
                  snippet(ctx_chunks_fts, 4, '[', ']', '...', 24) AS snippet,
                  bm25(ctx_chunks_fts) AS rank_score
           FROM ctx_chunks_fts
           WHERE ctx_chunks_fts MATCH ? AND handle = ?
           ORDER BY rank_score ASC
           LIMIT ?`
        : `SELECT handle, source_tool, chunk_index, heading,
                  snippet(ctx_chunks_fts, 4, '[', ']', '...', 24) AS snippet,
                  bm25(ctx_chunks_fts) AS rank_score
           FROM ctx_chunks_fts
           WHERE ctx_chunks_fts MATCH ?
           ORDER BY rank_score ASC
           LIMIT ?`;

      const rows = (
        handle
          ? this.db.prepare(sql).all(ftsQuery, handle, limit)
          : this.db.prepare(sql).all(ftsQuery, limit)
      ) as Array<{
        handle: string;
        source_tool: string;
        chunk_index: number;
        heading: string;
        snippet: string;
        rank_score: number;
      }>;

      return rows.map((r) => ({
        handle: String(r.handle),
        sourceTool: String(r.source_tool),
        chunkIndex: Number(r.chunk_index),
        heading: String(r.heading),
        snippet: String(r.snippet),
        bm25Score: Number(Number(r.rank_score).toFixed(4)),
      }));
    }

    const terms = String(query || '')
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    return this.memChunks
      .filter((c) => (!handle || c.handle === handle))
      .map((c) => {
        const hay = `${c.heading}\n${c.body}`.toLowerCase();
        const hits = terms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
        return { c, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, limit)
      .map((x) => ({
        handle: x.c.handle,
        sourceTool: x.c.sourceTool,
        chunkIndex: x.c.chunkIndex,
        heading: x.c.heading,
        snippet: x.c.body.slice(0, 220),
        bm25Score: -x.hits,
      }));
  }

  getStats(limitBuffers = 20): ContextSandboxStats {
    if (this.db) {
      const agg = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt,
                  COALESCE(SUM(chunk_count), 0) AS chunks,
                  COALESCE(SUM(original_bytes), 0) AS raw_bytes,
                  COALESCE(SUM(summary_bytes), 0) AS sum_bytes
           FROM ctx_buffers`,
        )
        .get() as { cnt: number; chunks: number; raw_bytes: number; sum_bytes: number };

      const rows = this.db
        .prepare(
          `SELECT handle, source_tool, content_type, original_bytes, summary_bytes,
                  compression_ratio_pct, chunk_count, secrets_redacted_count,
                  content_sha256, created_at, summary
           FROM ctx_buffers
           ORDER BY updated_epoch_ms DESC
           LIMIT ?`,
        )
        .all(limitBuffers) as Array<{
        handle: string;
        source_tool: string;
        content_type: string;
        original_bytes: number;
        summary_bytes: number;
        compression_ratio_pct: number;
        chunk_count: number;
        secrets_redacted_count: number;
        content_sha256: string;
        created_at: string;
        summary: string;
      }>;

      const rawBytes = Number(agg.raw_bytes || 0);
      const sumBytes = Number(agg.sum_bytes || 0);
      const savedTokens = Math.max(0, Math.floor((rawBytes - sumBytes) / 4));
      const avgPct =
        rawBytes > 0 ? Number((((rawBytes - sumBytes) / rawBytes) * 100).toFixed(2)) : 0;

      return {
        engine: this.engine,
        thresholdBytes: this.defaultThresholdBytes,
        totalBuffers: Number(agg.cnt || 0),
        totalChunks: Number(agg.chunks || 0),
        totalRawBytes: rawBytes,
        totalSummaryBytes: sumBytes,
        totalTokensSaved: savedTokens,
        averageCompressionPct: avgPct,
        buffers: rows.map((r) => ({
          handle: r.handle,
          sourceTool: r.source_tool,
          contentType: r.content_type,
          originalBytes: Number(r.original_bytes),
          summaryBytes: Number(r.summary_bytes),
          compressionRatioPct: Number(r.compression_ratio_pct),
          chunkCount: Number(r.chunk_count),
          secretsRedactedCount: Number(r.secrets_redacted_count),
          contentSha256: r.content_sha256,
          createdAt: r.created_at,
          summary: r.summary,
        })),
      };
    }

    const buffers = Array.from(this.memBuffers.values()).slice(0, limitBuffers);
    const rawBytes = buffers.reduce((a, b) => a + b.originalBytes, 0);
    const sumBytes = buffers.reduce((a, b) => a + b.summaryBytes, 0);
    return {
      engine: this.engine,
      thresholdBytes: this.defaultThresholdBytes,
      totalBuffers: this.memBuffers.size,
      totalChunks: this.memChunks.length,
      totalRawBytes: rawBytes,
      totalSummaryBytes: sumBytes,
      totalTokensSaved: Math.max(0, Math.floor((rawBytes - sumBytes) / 4)),
      averageCompressionPct: rawBytes > 0 ? Number((((rawBytes - sumBytes) / rawBytes) * 100).toFixed(2)) : 0,
      buffers,
    };
  }

  close(): void {
    try {
      this.db?.close();
    } catch {
      // ignore close errors
    }
    this.db = null;
  }
}
