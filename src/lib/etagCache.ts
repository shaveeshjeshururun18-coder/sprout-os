import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface GithubCacheRecord {
  expiresAt: number;
  etag?: string;
  data: unknown;
  rateLimit: {
    limit: number | null;
    remaining: number | null;
    resetAt: string | null;
    authenticated: boolean;
    cached?: boolean;
    etag304?: boolean;
  };
}

export class SqliteEtagCache {
  private db: DatabaseSync | null = null;
  private getStmt: ReturnType<DatabaseSync['prepare']> | null = null;
  private upsertStmt: ReturnType<DatabaseSync['prepare']> | null = null;
  private pruneStmt: ReturnType<DatabaseSync['prepare']> | null = null;
  private jsonFallbackPath: string;
  private memFallback = new Map<string, GithubCacheRecord>();

  constructor(dbPath: string, legacyJsonPath?: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.jsonFallbackPath = legacyJsonPath || path.join(path.dirname(dbPath), 'cache.json');

    try {
      this.db = new DatabaseSync(dbPath);
      this.db.exec(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS github_etag_cache (
          cache_key TEXT PRIMARY KEY,
          expires_at INTEGER NOT NULL,
          etag TEXT,
          payload_json TEXT NOT NULL,
          rate_limit_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);

      this.getStmt = this.db.prepare(
        `SELECT expires_at, etag, payload_json, rate_limit_json FROM github_etag_cache WHERE cache_key = ?`,
      );
      this.upsertStmt = this.db.prepare(`
        INSERT INTO github_etag_cache (cache_key, expires_at, etag, payload_json, rate_limit_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          expires_at = excluded.expires_at,
          etag = excluded.etag,
          payload_json = excluded.payload_json,
          rate_limit_json = excluded.rate_limit_json,
          updated_at = excluded.updated_at
      `);
      this.pruneStmt = this.db.prepare(`
        DELETE FROM github_etag_cache
        WHERE cache_key NOT IN (
          SELECT cache_key FROM github_etag_cache ORDER BY updated_at DESC LIMIT 200
        )
      `);

      if (legacyJsonPath && fs.existsSync(legacyJsonPath)) {
        try {
          const countRow = this.db.prepare(`SELECT COUNT(*) AS cnt FROM github_etag_cache`).get() as {
            cnt: number;
          };
          if (countRow.cnt === 0) {
            const raw = fs.readFileSync(legacyJsonPath, 'utf8').replace(/^\uFEFF/, '');
            const parsed = JSON.parse(raw) as Record<string, GithubCacheRecord>;
            for (const [k, v] of Object.entries(parsed)) {
              if (v && typeof v === 'object' && 'data' in v) {
                this.set(k, v);
              }
            }
          }
        } catch {
          // Non-fatal legacy migration
        }
      }
    } catch {
      this.db = null;
      if (fs.existsSync(this.jsonFallbackPath)) {
        try {
          const raw = fs.readFileSync(this.jsonFallbackPath, 'utf8').replace(/^\uFEFF/, '');
          const parsed = JSON.parse(raw) as Record<string, GithubCacheRecord>;
          this.memFallback = new Map(Object.entries(parsed));
        } catch {
          this.memFallback = new Map();
        }
      }
    }
  }

  public get(key: string): GithubCacheRecord | undefined {
    if (!this.db || !this.getStmt) {
      return this.memFallback.get(key);
    }
    const row = this.getStmt.get(key) as
      | {
          expires_at: number;
          etag: string | null;
          payload_json: string;
          rate_limit_json: string;
        }
      | undefined;
    if (!row) return undefined;
    try {
      return {
        expiresAt: Number(row.expires_at),
        etag: row.etag || undefined,
        data: JSON.parse(row.payload_json),
        rateLimit: JSON.parse(row.rate_limit_json),
      };
    } catch {
      return undefined;
    }
  }

  public set(key: string, record: GithubCacheRecord): void {
    if (!this.db || !this.upsertStmt || !this.pruneStmt) {
      this.memFallback.set(key, record);
      const entries = [...this.memFallback.entries()].slice(-160);
      const tmp = `${this.jsonFallbackPath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`, 'utf8');
      fs.renameSync(tmp, this.jsonFallbackPath);
      return;
    }
    this.upsertStmt.run(
      key,
      Math.trunc(record.expiresAt),
      record.etag ?? null,
      JSON.stringify(record.data),
      JSON.stringify(record.rateLimit),
      Date.now(),
    );
    this.pruneStmt.run();
  }

  public getUrlCache<T>(url: string, nowMs = Date.now()): T | null {
    const rec = this.get(`urlcache:${url}`);
    if (!rec || rec.expiresAt <= nowMs) return null;
    return rec.data as T;
  }

  public setUrlCache(url: string, data: unknown, ttlMs = 24 * 60 * 60 * 1000, nowMs = Date.now()): void {
    this.set(`urlcache:${url}`, {
      expiresAt: nowMs + ttlMs,
      data,
      rateLimit: {
        limit: null,
        remaining: null,
        resetAt: null,
        authenticated: false,
        cached: true,
      },
    });
  }

  public stats(): { entries: number; backend: 'sqlite' | 'json' } {
    if (!this.db) {
      return { entries: this.memFallback.size, backend: 'json' };
    }
    const row = this.db.prepare(`SELECT COUNT(*) AS cnt FROM github_etag_cache`).get() as {
      cnt: number;
    };
    return { entries: Number(row?.cnt ?? 0), backend: 'sqlite' };
  }

  public close(): void {
    this.db?.close();
  }
}
