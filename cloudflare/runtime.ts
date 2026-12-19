import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
export interface NativeScope {
  storage: any;
  bucket: any;
  fileCache: Map<string, Buffer>;
  missingFiles?: Set<string>;
  schedule: () => void;
  after: Promise<unknown>[];
}
export const nativeScopes = new AsyncLocalStorage<NativeScope>();
export function nativeScope() { return nativeScopes.getStore(); }
export function requiredScope() { const s = nativeScope(); if (!s) throw Error('Native storage context missing'); return s; }
const CHUNK = 256 * 1024;
export function installFileStaging(sql: any) {
  sql.exec('CREATE TABLE IF NOT EXISTS _litpage_cf_file_chunks(id TEXT NOT NULL,n INTEGER NOT NULL,data BLOB NOT NULL,PRIMARY KEY(id,n)); CREATE TABLE IF NOT EXISTS _litpage_cf_file_pending(id TEXT PRIMARY KEY,bytes INTEGER NOT NULL,sha256 TEXT); CREATE TABLE IF NOT EXISTS _litpage_cf_file_readers(id TEXT NOT NULL,reader TEXT PRIMARY KEY,expires INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS _litpage_cf_file_readers_id ON _litpage_cf_file_readers(id,expires);');
  if(!sql.exec('PRAGMA table_info(_litpage_cf_file_pending)').toArray().some((c:any)=>c.name==='sha256')) sql.exec('ALTER TABLE _litpage_cf_file_pending ADD COLUMN sha256 TEXT');
}
export function stageNativeFile(id: string, data: Buffer) {
  const s = requiredScope();
  if (data.length > 50 * 1024 * 1024) throw Error('File exceeds the native 50 MiB upload limit');
  s.storage.transactionSync(() => {
    for (let n = 0; n * CHUNK < data.length; n++) s.storage.sql.exec('INSERT INTO _litpage_cf_file_chunks VALUES(?,?,?)', id, n, Uint8Array.from(data.subarray(n * CHUNK, (n + 1) * CHUNK)).buffer);
    s.storage.sql.exec('INSERT INTO _litpage_cf_file_pending(id,bytes,sha256) VALUES(?,?,?)', id, data.length, createHash('sha256').update(data).digest('hex'));
  });
  s.schedule();
}
export async function nativeFileBody(id: string): Promise<any | null> {
  const s = requiredScope();
  const pending = s.storage.sql.exec('SELECT bytes FROM _litpage_cf_file_pending WHERE id=?', id).toArray()[0];
  if (pending) {
    const storage = s.storage, reader=crypto.randomUUID();
    storage.sql.exec('INSERT INTO _litpage_cf_file_readers VALUES(?,?,?)',id,reader,Date.now()+300000);
    const finish=()=>{storage.sql.exec('DELETE FROM _litpage_cf_file_readers WHERE reader=?',reader);collectNativeChunks(storage.sql);};
    let n = 0;
    const stream = new ReadableStream({ pull(controller) {
      storage.sql.exec('UPDATE _litpage_cf_file_readers SET expires=? WHERE reader=?',Date.now()+300000,reader);
      const chunk = storage.sql.exec('SELECT data FROM _litpage_cf_file_chunks WHERE id=? AND n=?', id, n++).toArray()[0];
      if (chunk) controller.enqueue(new Uint8Array(chunk.data)); else {finish();controller.close();}
    },cancel(){finish();} });
    const Fixed = (globalThis as any).FixedLengthStream;
    if (!Fixed) return stream;
    const fixed = new Fixed(pending.bytes);
    const piping = stream.pipeTo(fixed.writable);s.after.push(piping);
    return fixed.readable;
  }
  return (await s.bucket.get('files/' + id))?.body ?? null;
}
export async function cacheNativeFile(id: string, size: number) {
  const s = requiredScope();
  if (s.fileCache.has(id)) return;
  const used = [...s.fileCache.values()].reduce((n, x) => n + x.length, 0);
  if (size > 32 * 1024 * 1024 || used + size > 40 * 1024 * 1024) throw Error('This operation exceeds the native file processing memory limit; download the file or split the import/export');
  const body = await nativeFileBody(id);
  if (!body) throw Error('Stored file content missing');
  const bytes = Buffer.from(await new Response(body).arrayBuffer());
  if (bytes.length !== size) throw Error('Stored file size mismatch');
  s.fileCache.set(id, bytes);
}
export function readNativeFile(id: string): Buffer | null {
  const s = requiredScope(), hit = s.fileCache.get(id);
  if (hit) return hit;
  const pending = s.storage.sql.exec('SELECT bytes FROM _litpage_cf_file_pending WHERE id=?', id).toArray()[0];
  if (pending) {
    if (pending.bytes > 32 * 1024 * 1024) throw Error('File exceeds processing memory limit');
    return Buffer.concat(s.storage.sql.exec('SELECT data FROM _litpage_cf_file_chunks WHERE id=? ORDER BY n', id).toArray().map((x: any) => Buffer.from(x.data)));
  }
  if (s.missingFiles) { s.missingFiles.add(id); return null; }
  throw Error('Native file consumer must hydrate bytes before synchronous processing');
}
export function deleteNativeFile(id: string) {
  const s = requiredScope();
  s.storage.transactionSync(() => {
    s.storage.sql.exec('DELETE FROM _litpage_cf_file_chunks WHERE id=?', id);
    s.storage.sql.exec('DELETE FROM _litpage_cf_file_pending WHERE id=?', id);
    s.storage.sql.exec('INSERT OR IGNORE INTO _litpage_cf_file_deletes(id) VALUES(?)', id);
  });
  s.schedule();
}
export function collectNativeChunks(sql:any) {
  sql.exec('DELETE FROM _litpage_cf_file_readers WHERE expires<?',Date.now());
  sql.exec('DELETE FROM _litpage_cf_file_chunks WHERE id NOT IN (SELECT id FROM _litpage_cf_file_pending) AND id NOT IN (SELECT id FROM _litpage_cf_file_readers)');
}
export async function publishNativeFiles() {
  const s = requiredScope();
  collectNativeChunks(s.storage.sql);
  const files = s.storage.sql.exec('SELECT id,bytes,sha256 FROM _litpage_cf_file_pending LIMIT 4').toArray();
  for (const f of files) {
    let expected=f.sha256;
    if(!expected){const h=createHash('sha256');for(const row of s.storage.sql.exec('SELECT data FROM _litpage_cf_file_chunks WHERE id=? ORDER BY n',f.id))h.update(Buffer.from(row.data));expected=h.digest('hex');}
    let head=await s.bucket.head('files/'+f.id);
    if(head) {
      if(head.size!==f.bytes)throw Error('Occupied R2 file has a different size');
      if(head.customMetadata?.sha256!==expected) {
        const existing=await s.bucket.get('files/'+f.id);if(!existing)throw Error('Uncertain R2 readback');
        const h=createHash('sha256'),reader=existing.body.getReader();
        while(true){const next=await reader.read();if(next.done)break;h.update(next.value);}
        if(h.digest('hex')!==expected)throw Error('Occupied R2 file hash mismatch');
      }
    } else {
      const body=await nativeFileBody(f.id);
      await s.bucket.put('files/'+f.id,body,{sha256:expected,customMetadata:{size:String(f.bytes),sha256:expected}});
      head=await s.bucket.head('files/'+f.id);
      if(!head||head.size!==f.bytes||head.customMetadata?.sha256!==expected)throw Error('R2 file publication readback mismatch');
    }
    s.storage.transactionSync(() => {
      s.storage.sql.exec('DELETE FROM _litpage_cf_file_pending WHERE id=?', f.id);
      collectNativeChunks(s.storage.sql);
    });
  }
  for (const f of s.storage.sql.exec('SELECT id FROM _litpage_cf_file_deletes LIMIT 16').toArray()) {
    await s.bucket.delete('files/' + f.id); s.storage.sql.exec('DELETE FROM _litpage_cf_file_deletes WHERE id=?', f.id);
  }
}

/** Make migrated managed-file links portable without rewriting canonical records. */
export function portableFileUrls<T>(value: T): T {
  const origins=(process.env.NC_MIGRATED_FILE_ORIGINS??'').split(',').map((s:string)=>s.trim()).filter(Boolean);
  if(!nativeScope()||!origins.length)return value;
  const walk=(x:any):any=>{
    if(typeof x==='string') {
      const origin=origins.find((o:string)=>x.startsWith(o+'/files/'));
      if(!origin)return x;
      const relative=x.slice(origin.length);
      return /^\/files\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(?:\/|$)/i.test(relative)?relative:x;
    }
    if(Array.isArray(x)){const out=x.map(walk);return out.some((v,i)=>v!==x[i])?out:x;}
    if(x&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype){
      const out=Object.fromEntries(Object.entries(x).map(([k,v])=>[k,walk(v)]));
      return Object.keys(x).some(k=>out[k]!==x[k])?out:x;
    }
    return x;
  };
  return walk(value);
}

/** Upstream collection/view creation omits timestamps; its server transaction ID
 * is the immutable provenance check for those records, alongside owner/lineage. */
export function fixtureCreationMatches(table:string,record:any,created:number,owner:string,operation:string) {
  if(record.created_by_id!==owner)return false;
  if(record.created_time===created)return true;
  return ['collection','collection_view'].includes(table)&&record.created_time===undefined&&Array.isArray(record.applied_tx_ids)&&record.applied_tx_ids.includes(operation);
}
