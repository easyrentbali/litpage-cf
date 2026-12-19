// Build-time replacement for node:sqlite. Prepared statements resolve the current
// object's storage for every call; no isolate-global database pointer is retained.
import { requiredScope } from './runtime';
export class DatabaseSync {
  constructor(_path: string) {}
  exec(sql: string) {
    const clean = sql.replace(/PRAGMA\s+(journal_mode|synchronous)\s*=\s*\w+\s*;?/gi, '');
    if (clean.trim()) {
      try { requiredScope().storage.sql.exec(clean); }
      catch (error) { if (!(error instanceof Error) || !/duplicate column name|already exists/i.test(error.message)) console.error('Native SQL schema error', clean.replace(/'[^']*'/g, "'?'").slice(0,160)); throw error; }
    }
  }
  prepare(sql: string) {
    const execute = (args: any[]) => requiredScope().storage.sql.exec(sql, ...args.map(x => Buffer.isBuffer(x) ? Uint8Array.from(x).buffer : x));
    return {
      all: (...args: any[]) => execute(args).toArray(),
      get: (...args: any[]) => execute(args).toArray()[0],
      run: (...args: any[]) => { const c = execute(args); c.toArray(); return { changes: requiredScope().storage.sql.exec('SELECT changes() AS n').one().n, lastInsertRowid: requiredScope().storage.sql.exec('SELECT last_insert_rowid() AS id').one().id }; },
      iterate: (...args: any[]) => execute(args)[Symbol.iterator](),
    };
  }
  close() {}
}
