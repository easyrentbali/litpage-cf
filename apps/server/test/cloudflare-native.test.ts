import { describe, it, expect } from 'vitest';
import { DatabaseSync as NodeDb } from 'node:sqlite';
import { DatabaseSync } from '../../../cloudflare/sqlite.ts';
import { nativeScopes, installFileStaging, stageNativeFile, readNativeFile, publishNativeFiles, cacheNativeFile, deleteNativeFile, nativeFileBody, portableFileUrls, fixtureCreationMatches, type NativeScope } from '../../../cloudflare/runtime.ts';
function fixture() {
 const db=new NodeDb(':memory:');
 const sql={exec(query:string,...args:any[]) {
   if (!args.length && query.split(';').filter(x=>x.trim()).length>1) {db.exec(query);return {toArray:()=>[],one:()=>null,rowsWritten:0};}
   const statement=db.prepare(query);const rows=statement.all(...args.map(x=>x instanceof ArrayBuffer?Buffer.from(x):x));
   return {toArray:()=>rows,one:()=>{if(rows.length!==1)throw Error('Expected one');return rows[0];},rowsWritten:Number((db.prepare('SELECT changes() AS n').get() as any).n),[Symbol.iterator]:()=>rows[Symbol.iterator]()};
 }};
 let depth=0;const storage={sql,transactionSync<T>(fn:()=>T):T {const name='s'+depth++;db.exec('SAVEPOINT '+name);try{const x=fn();db.exec('RELEASE '+name);depth--;return x;}catch(e){db.exec('ROLLBACK TO '+name);db.exec('RELEASE '+name);depth--;throw e;}}};
 const objects=new Map<string,Buffer>(),metadata=new Map<string,any>();let fail=false,lost=false,puts=0;
 const bucket={async put(key:string,body:ReadableStream,options:any){puts++;if(fail)throw Error('R2 offline');objects.set(key,Buffer.from(await new Response(body).arrayBuffer()));metadata.set(key,options.customMetadata);if(lost){lost=false;throw Error('R2 response lost');}},async head(key:string){return objects.has(key)?{size:objects.get(key)!.length,customMetadata:metadata.get(key)}:null;},async get(key:string){return objects.has(key)?{body:new Response(Uint8Array.from(objects.get(key)!)).body}:null;},async delete(key:string){objects.delete(key);}};
 const scope:NativeScope={storage,bucket,fileCache:new Map(),after:[],schedule:()=>{}};nativeScopes.run(scope,()=>{installFileStaging(sql);sql.exec('CREATE TABLE _litpage_cf_file_deletes(id TEXT PRIMARY KEY)');});
 return {db,scope,objects,offline:(v:boolean)=>{fail=v;},loseResponse:()=>{lost=true;},puts:()=>puts,run:<T>(fn:()=>T)=>nativeScopes.run(scope,fn)};
}
describe('native durable persistence',()=>{
 it('prepared statements resolve the current object and preserve direct changes/row ids',()=>{
  const a=fixture(),b=fixture(),driver=new DatabaseSync('/ignored'),stmt=driver.prepare('INSERT INTO x(value) VALUES(?)');
  for(const f of [a,b])f.run(()=>driver.exec('CREATE TABLE x(id INTEGER PRIMARY KEY,value TEXT)'));
  a.run(()=>expect(stmt.run('a')).toEqual({changes:1,lastInsertRowid:1}));b.run(()=>stmt.run('b'));
  a.run(()=>expect(driver.prepare('SELECT value FROM x').get()).toEqual({value:'a'}));b.run(()=>expect(driver.prepare('SELECT value FROM x').get()).toEqual({value:'b'}));
 });
 it('rolls back every chunk when the transaction fails',()=>{
  const f=fixture();f.run(()=>{expect(()=>f.scope.storage.transactionSync(()=>{stageNativeFile('f',Buffer.alloc(700000,3));throw Error('rollback');})).toThrow('rollback');expect(f.scope.storage.sql.exec('SELECT * FROM _litpage_cf_file_chunks').toArray()).toHaveLength(0);});
 });
 it('retains acknowledged file bytes through R2 outages and publishes after a fresh scope',async()=>{
  const f=fixture(),bytes=Buffer.alloc(700000,7);f.run(()=>stageNativeFile('f',bytes));f.offline(true);
  await expect(f.run(()=>publishNativeFiles())).rejects.toThrow('R2 offline');
  f.scope.fileCache.clear();f.run(()=>expect(readNativeFile('f')?.equals(bytes)).toBe(true));f.offline(false);
  await f.run(()=>publishNativeFiles());expect(f.objects.get('files/f')?.equals(bytes)).toBe(true);
  f.run(()=>expect(f.scope.storage.sql.exec('SELECT * FROM _litpage_cf_file_pending').toArray()).toHaveLength(0));
  await f.run(()=>cacheNativeFile('f',bytes.length));f.run(()=>expect(readNativeFile('f')?.equals(bytes)).toBe(true));
 });
 it('bounds file processing before allocating a large attachment',async()=>{
  const f=fixture();await expect(f.run(()=>cacheNativeFile('huge',218231373))).rejects.toThrow('memory limit');
 });
 it('rejects synchronous unhydrated R2 reads instead of silently losing export attachments',()=>{
  const f=fixture();f.run(()=>expect(()=>readNativeFile('remote')).toThrow('hydrate'));
 });
});

it('durably queues deletion and removes published bytes on the next successful alarm',async()=>{
 const f=fixture();f.run(()=>stageNativeFile('deleted',Buffer.from('private bytes')));await f.run(()=>publishNativeFiles());
 f.run(()=>deleteNativeFile('deleted'));expect(f.objects.has('files/deleted')).toBe(true);
 await f.run(()=>publishNativeFiles());expect(f.objects.has('files/deleted')).toBe(false);
});
it('detects corrupt or missing remote file content before a parser sees it',async()=>{
 const f=fixture();f.objects.set('files/corrupt',Buffer.from('wrong'));
 await expect(f.run(()=>cacheNativeFile('corrupt',99))).rejects.toThrow('size mismatch');
 await expect(f.run(()=>cacheNativeFile('missing',2))).rejects.toThrow('content missing');
 f.run(()=>{f.scope.missingFiles=new Set();expect(readNativeFile('missing')).toBeNull();expect(f.scope.missingFiles.has('missing')).toBe(true);});
});
it('supports all/iteration/blob bindings and refuses SQL without an owning object',()=>{
 const f=fixture(),driver=new DatabaseSync('/unused');expect(()=>driver.prepare('SELECT 1').get()).toThrow('context missing');
 f.run(()=>{driver.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');driver.exec('CREATE TABLE blobs(b BLOB)');driver.prepare('INSERT INTO blobs VALUES(?)').run(Buffer.from('x'));expect(driver.prepare('SELECT * FROM blobs').all()).toHaveLength(1);expect([...driver.prepare('SELECT * FROM blobs').iterate()]).toHaveLength(1);driver.close();});
});

it('serves migrated file links on the new host without changing stored records or unrelated links',()=>{
 const f=fixture(),previous=process.env.NC_MIGRATED_FILE_ORIGINS;process.env.NC_MIGRATED_FILE_ORIGINS='https://old.example';
 const file='/files/12345678-1234-1234-1234-123456789abc/test.png';
 const input={nested:[{source:'https://old.example'+file}],external:'https://other.example'+file,lookalike:'https://old.example.evil'+file,page:'https://old.example/page',invalid:'https://old.example/files/not-an-id/x',empty:{},scalar:42,nullable:null};
 try{const out=f.run(()=>portableFileUrls(input));expect(out.nested[0].source).toBe(file);expect(input.nested[0].source).toContain('https://old.example');expect(out.external).toBe(input.external);expect(out.lookalike).toBe(input.lookalike);expect(out.page).toBe(input.page);expect(out.invalid).toBe(input.invalid);expect(out.empty).toBe(input.empty);expect(out.scalar).toBe(42);expect(out.nullable).toBeNull();expect(portableFileUrls(input)).toBe(input);}finally{if(previous===undefined)delete process.env.NC_MIGRATED_FILE_ORIGINS;else process.env.NC_MIGRATED_FILE_ORIGINS=previous;}
});

it('preserves upstream schema guard exceptions while reporting unexpected SQL failures',()=>{
 const f=fixture(),driver=new DatabaseSync('/unused');
 f.run(()=>{driver.exec('CREATE TABLE guarded(value TEXT)');expect(()=>driver.exec('ALTER TABLE guarded ADD COLUMN value TEXT')).toThrow(/duplicate column/);expect(()=>driver.exec('INVALID SCHEMA SQL')).toThrow();});
});

it('does not truncate an active staged download when publication finishes concurrently',async()=>{
 const f=fixture(),bytes=Buffer.alloc(900000,9);f.run(()=>stageNativeFile('concurrent',bytes));
 const stream=await f.run(()=>nativeFileBody('concurrent')),reader=stream.getReader();const chunks:Uint8Array[]=[];
 const first=await reader.read();chunks.push(first.value);await f.run(()=>publishNativeFiles());
 while(true){const next=await reader.read();if(next.done)break;chunks.push(next.value);}
 expect(Buffer.concat(chunks).equals(bytes)).toBe(true);f.run(()=>expect(f.scope.storage.sql.exec('SELECT * FROM _litpage_cf_file_chunks').toArray()).toHaveLength(0));
});

it('reconciles a lost R2 response by exact object readback without replaying the upload',async()=>{
 const f=fixture();f.run(()=>stageNativeFile('lost',Buffer.from('acknowledged bytes')));f.loseResponse();
 await expect(f.run(()=>publishNativeFiles())).rejects.toThrow('response lost');expect(f.puts()).toBe(1);
 await f.run(()=>publishNativeFiles());expect(f.puts()).toBe(1);f.run(()=>expect(f.scope.storage.sql.exec('SELECT * FROM _litpage_cf_file_pending').toArray()).toHaveLength(0));
});
it('validates legacy R2 objects by streamed bytes and refuses an occupied mismatched identity',async()=>{
 const legacy=fixture();legacy.run(()=>stageNativeFile('legacy',Buffer.from('safe')));legacy.objects.set('files/legacy',Buffer.from('safe'));
 await legacy.run(()=>publishNativeFiles());expect(legacy.puts()).toBe(0);
 const wrong=fixture();wrong.run(()=>stageNativeFile('occupied',Buffer.from('safe')));wrong.objects.set('files/occupied',Buffer.from('evil'));
 await expect(wrong.run(()=>publishNativeFiles())).rejects.toThrow('hash mismatch');expect(wrong.puts()).toBe(0);
 const size=fixture();size.run(()=>stageNativeFile('size',Buffer.from('safe')));size.objects.set('files/size',Buffer.from('different size'));
 await expect(size.run(()=>publishNativeFiles())).rejects.toThrow('different size');expect(size.puts()).toBe(0);
});
it('upgrades pending metadata without discarding an older acknowledged file',async()=>{
 const f=fixture();f.run(()=>{stageNativeFile('upgrade',Buffer.from('preserved'));f.scope.storage.sql.exec('ALTER TABLE _litpage_cf_file_pending DROP COLUMN sha256');installFileStaging(f.scope.storage.sql);});
 await f.run(()=>publishNativeFiles());expect(f.objects.get('files/upgrade')!.toString()).toBe('preserved');
});
it('publishes and reads an empty file without inventing a chunk',async()=>{
 const f=fixture();f.run(()=>stageNativeFile('empty',Buffer.alloc(0)));await f.run(()=>publishNativeFiles());expect(f.objects.get('files/empty')!.length).toBe(0);await f.run(()=>cacheNativeFile('empty',0));
});

it('accepts timestamp-free collection/view fixtures only with exact creation-transaction provenance',()=>{
 expect(fixtureCreationMatches('collection',{created_by_id:'owner',applied_tx_ids:['operation']},123,'owner','operation')).toBe(true);
 expect(fixtureCreationMatches('collection_view',{created_by_id:'owner',applied_tx_ids:['operation']},123,'owner','operation')).toBe(true);
 for(const record of [{created_by_id:'owner',applied_tx_ids:['other']},{created_by_id:'other',applied_tx_ids:['operation']},{created_by_id:'owner',created_time:999,applied_tx_ids:['operation']}])expect(fixtureCreationMatches('collection',record,123,'owner','operation')).toBe(false);
 expect(fixtureCreationMatches('block',{created_by_id:'owner',applied_tx_ids:['operation']},123,'owner','operation')).toBe(false);
 expect(fixtureCreationMatches('block',{created_by_id:'owner',created_time:123},123,'owner','operation')).toBe(true);
});
