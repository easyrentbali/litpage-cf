import { describe, it, expect } from 'vitest';
import { DatabaseSync as NodeDb } from 'node:sqlite';
import { DatabaseSync } from '../../../cloudflare/sqlite.ts';
import { nativeScopes, installFileStaging, stageNativeFile, readNativeFile, publishNativeFiles, cacheNativeFile, type NativeScope } from '../../../cloudflare/runtime.ts';
function fixture() {
 const db=new NodeDb(':memory:');
 const sql={exec(query:string,...args:any[]) {
   if (!args.length && query.split(';').filter(x=>x.trim()).length>1) {db.exec(query);return {toArray:()=>[],one:()=>null,rowsWritten:0};}
   const statement=db.prepare(query);const rows=statement.all(...args.map(x=>x instanceof ArrayBuffer?Buffer.from(x):x));
   return {toArray:()=>rows,one:()=>{if(rows.length!==1)throw Error('Expected one');return rows[0];},rowsWritten:Number((db.prepare('SELECT changes() AS n').get() as any).n),[Symbol.iterator]:()=>rows[Symbol.iterator]()};
 }};
 let depth=0;const storage={sql,transactionSync<T>(fn:()=>T):T {const name='s'+depth++;db.exec('SAVEPOINT '+name);try{const x=fn();db.exec('RELEASE '+name);depth--;return x;}catch(e){db.exec('ROLLBACK TO '+name);db.exec('RELEASE '+name);depth--;throw e;}}};
 const objects=new Map<string,Buffer>();let fail=false;
 const bucket={async put(key:string,body:ReadableStream){if(fail)throw Error('R2 offline');objects.set(key,Buffer.from(await new Response(body).arrayBuffer()));},async head(key:string){return objects.has(key)?{size:objects.get(key)!.length}:null;},async get(key:string){return objects.has(key)?{body:new Response(Uint8Array.from(objects.get(key)!)).body}:null;},async delete(key:string){objects.delete(key);}};
 const scope:NativeScope={storage,bucket,fileCache:new Map(),after:[],schedule:()=>{}};nativeScopes.run(scope,()=>{installFileStaging(sql);sql.exec('CREATE TABLE _cf_file_deletes(id TEXT PRIMARY KEY)');});
 return {db,scope,objects,offline:(v:boolean)=>{fail=v;},run:<T>(fn:()=>T)=>nativeScopes.run(scope,fn)};
}
describe('native durable persistence',()=>{
 it('prepared statements resolve the current object and preserve direct changes/row ids',()=>{
  const a=fixture(),b=fixture(),driver=new DatabaseSync('/ignored'),stmt=driver.prepare('INSERT INTO x(value) VALUES(?)');
  for(const f of [a,b])f.run(()=>driver.exec('CREATE TABLE x(id INTEGER PRIMARY KEY,value TEXT)'));
  a.run(()=>expect(stmt.run('a')).toEqual({changes:1,lastInsertRowid:1}));b.run(()=>stmt.run('b'));
  a.run(()=>expect(driver.prepare('SELECT value FROM x').get()).toEqual({value:'a'}));b.run(()=>expect(driver.prepare('SELECT value FROM x').get()).toEqual({value:'b'}));
 });
 it('rolls back every chunk when the transaction fails',()=>{
  const f=fixture();f.run(()=>{expect(()=>f.scope.storage.transactionSync(()=>{stageNativeFile('f',Buffer.alloc(700000,3));throw Error('rollback');})).toThrow('rollback');expect(f.scope.storage.sql.exec('SELECT * FROM _cf_file_chunks').toArray()).toHaveLength(0);});
 });
 it('retains acknowledged file bytes through R2 outages and publishes after a fresh scope',async()=>{
  const f=fixture(),bytes=Buffer.alloc(700000,7);f.run(()=>stageNativeFile('f',bytes));f.offline(true);
  await expect(f.run(()=>publishNativeFiles())).rejects.toThrow('R2 offline');
  f.scope.fileCache.clear();f.run(()=>expect(readNativeFile('f')?.equals(bytes)).toBe(true));f.offline(false);
  await f.run(()=>publishNativeFiles());expect(f.objects.get('files/f')?.equals(bytes)).toBe(true);
  f.run(()=>expect(f.scope.storage.sql.exec('SELECT * FROM _cf_file_pending').toArray()).toHaveLength(0));
  await f.run(()=>cacheNativeFile('f',bytes.length));f.run(()=>expect(readNativeFile('f')?.equals(bytes)).toBe(true));
 });
 it('bounds file processing before allocating a large attachment',async()=>{
  const f=fixture();await expect(f.run(()=>cacheNativeFile('huge',218231373))).rejects.toThrow('memory limit');
 });
 it('rejects synchronous unhydrated R2 reads instead of silently losing export attachments',()=>{
  const f=fixture();f.run(()=>expect(()=>readNativeFile('remote')).toThrow('hydrate'));
 });
});
