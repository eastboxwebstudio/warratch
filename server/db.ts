import fs from 'fs';
import path from 'path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';

export type BindValue = string | number | null | Uint8Array;

export class LocalD1Database {
  private db: Database;
  private filePath: string | null;
  private inTransaction = false;

  constructor(db: Database, filePath: string | null) {
    this.db = db;
    this.filePath = filePath;
    this.db.run('PRAGMA foreign_keys = ON;');
  }

  static async open(options?: { filePath?: string | null; seedDevData?: boolean }): Promise<LocalD1Database> {
    const SQL = await initSqlJs();
    const targetPath = options?.filePath === undefined ? process.env.LOCAL_DB_PATH || './.local/warrathmc.sqlite' : options.filePath;
    const resolved = targetPath ? path.resolve(targetPath) : null;

    let db: Database;
    if (resolved && fs.existsSync(resolved)) {
      const buffer = fs.readFileSync(resolved);
      db = new SQL.Database(buffer);
    } else {
      db = new SQL.Database();
    }

    const instance = new LocalD1Database(db, resolved);
    instance.applyMigrations();

    if (options?.seedDevData) {
      const productCount = instance.get<{ count: number }>('SELECT COUNT(*) as count FROM products');
      if (!productCount || productCount.count === 0) {
        instance.applySeed();
      }
    }

    instance.persist();
    return instance;
  }

  private applyMigrations(): void {
    const migrationsDir = path.resolve('migrations');
    if (!fs.existsSync(migrationsDir)) return;
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
      this.db.exec(sql);
    }
  }

  private applySeed(): void {
    const seedPath = path.resolve('scripts/seed/dev_seed.sql');
    if (!fs.existsSync(seedPath)) return;
    const sql = fs.readFileSync(seedPath, 'utf-8');
    this.db.exec(sql);
  }

  private persist(): void {
    if (!this.filePath || this.inTransaction) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = this.db.export();
    fs.writeFileSync(this.filePath, Buffer.from(data));
  }

  all<T = Record<string, unknown>>(sql: string, params: BindValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params as SqlValue[]);
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  get<T = Record<string, unknown>>(sql: string, params: BindValue[] = []): T | null {
    const rows = this.all<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  run(sql: string, params: BindValue[] = []): { lastInsertRowid: number; changes: number } {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params as SqlValue[]);
      stmt.step();
    } finally {
      stmt.free();
    }
    const changesRes = this.get<{ changes: number }>('SELECT changes() as changes');
    const idRes = this.get<{ id: number }>('SELECT last_insert_rowid() as id');
    this.persist();
    return {
      lastInsertRowid: Number(idRes?.id ?? 0),
      changes: Number(changesRes?.changes ?? 0),
    };
  }

  transaction<T>(fn: () => T): T {
    if (this.inTransaction) {
      return fn();
    }
    this.inTransaction = true;
    this.db.run('BEGIN IMMEDIATE TRANSACTION;');
    try {
      const result = fn();
      this.db.run('COMMIT;');
      this.inTransaction = false;
      this.persist();
      return result;
    } catch (err) {
      try {
        this.db.run('ROLLBACK;');
      } catch {
        // Ignore rollback errors if connection already rolled back
      }
      this.inTransaction = false;
      throw err;
    }
  }

  close(): void {
    this.persist();
    this.db.close();
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
}
