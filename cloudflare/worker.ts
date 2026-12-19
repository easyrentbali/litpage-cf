/// <reference types="@cloudflare/workers-types" />
import { DurableObject } from 'cloudflare:workers';
import { mkdirSync } from 'node:fs';
import { nativeScopes, installFileStaging, publishNativeFiles, fixtureCreationMatches, type NativeScope } from './runtime';
interface Env {
  INSTALLATION: DurableObjectNamespace<LitpageInstallation>;
  UPLOADS: R2Bucket; ASSETS: Fetcher;
  APP_ENV_JSON: string; CONTROL_TOKEN: string; SOURCE: string; ENABLE_JOBS: string;
}
const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
async function hash(data: ArrayBuffer | Uint8Array | string) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))].map(x => x.toString(16).padStart(2, '0')).join('');
}
function authorized(r: Request, env: Env) { return !!env.CONTROL_TOKEN && r.headers.get('Authorization') === 'Bearer ' + env.CONTROL_TOKEN; }
export class LitpageInstallation extends DurableObject<Env> {
  private ready?: Promise<any>;
  private activation = crypto.randomUUID();
  private drain?: Promise<void>;
  private sockets=new Map<WebSocket,Record<string,Function>>();
  private scope(): NativeScope {
    const after: Promise<unknown>[] = [];
    return {storage:this.ctx.storage,bucket:this.env.UPLOADS,fileCache:new Map(),after,schedule:()=>{
      const p = this.ctx.storage.getAlarm().then(old => old === null || old > Date.now() + 1000 ? this.ctx.storage.setAlarm(Date.now()+1000) : undefined);
      after.push(p); this.ctx.waitUntil(p);
    }};
  }
  private async app() {
    if (!await this.ctx.storage.get('active')) throw Error('Data migration is not activated');
    if (!this.ready) this.ready = (async () => {
      const settings = JSON.parse(this.env.APP_ENV_JSON || '{}');
      for (const [k,v] of Object.entries(settings)) {
        if ((!k.startsWith('NC_')&&!['OPENAI_API_KEY','OPENAI_BASE_URL','ANTHROPIC_API_KEY','ANTHROPIC_BASE_URL'].includes(k)) || typeof v !== 'string') throw Error('Invalid app configuration');
        process.env[k] = v;
      }
      process.env.NODE_ENV='production';process.env.NC_DATA_DIR='/tmp/litpage';process.env.NC_DB='/tmp/litpage/native.db';
      process.env.NC_SCHEDULER='0';process.env.NC_TRUST_PROXY='0';
      mkdirSync('/tmp/litpage/files',{recursive:true});
      installFileStaging(this.ctx.storage.sql);
      this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS _litpage_cf_file_deletes(id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS _litpage_cf_ws_sessions(id TEXT PRIMARY KEY,subscription TEXT,presence TEXT)');
      return import('../apps/server/src/app');
    })().catch(e=>{this.ready=undefined;throw e;});
    return this.ready;
  }
  override async fetch(request: Request): Promise<Response> {
    return nativeScopes.run(this.scope(), async () => {
      const started=performance.now();
      try {
        const path=new URL(request.url).pathname;
        if (path.startsWith('/__control/')) return await this.control(request);
        if (!await this.ctx.storage.get('active')) return Response.json({message:'Litpage data migration in progress'},{status:503});
        const {app, originAllowed}=await this.app();
        if (path==='/ws') {
          if (request.headers.get('Upgrade')?.toLowerCase()!=='websocket') return new Response('Upgrade required',{status:426});
          if (!originAllowed(request.headers.get('Origin')??undefined,new URL(request.url).host)) return new Response('Forbidden',{status:403});
          const {parseCookies,userForToken}=await import('../apps/server/src/auth');
          const userId=userForToken(parseCookies(request.headers.get('Cookie')??undefined).lit_session);
          if (!userId) return new Response('Unauthorized',{status:401});
          const pair=new WebSocketPair(), client=pair[0], server=pair[1];
          const id=crypto.randomUUID(),token=parseCookies(request.headers.get('Cookie')??undefined).lit_session;
          this.ctx.acceptWebSocket(server);
          server.serializeAttachment({id,userId,token,url:request.url});
          await this.connectSockets();
          return new Response(null,{status:101,webSocket:client});
        }
        if (path==='/__native/status') {
          const {parseCookies,userForToken}=await import('../apps/server/src/auth');
          if (!userForToken(parseCookies(request.headers.get('Cookie')??undefined).lit_session)) return new Response('Unauthorized',{status:401});
          return Response.json({source:this.env.SOURCE,activation:this.activation,storage:'durable-sqlite',containers:false});
        }
        const response=await app.fetch(request as any);
        response.headers.append('Server-Timing','litpage-app;dur='+Math.round(performance.now()-started));
        nativeScopes.getStore()!.schedule();
        return response as Response;
      } catch(error) {
        console.error('Litpage native request failed',error instanceof Error?error.stack:String(error));
        return Response.json({message:'Request failed',errorId:crypto.randomUUID()},{status:500});
      }
    });
  }
  private async connectSockets() {
    const {realtime}=await import('../apps/server/src/realtime');
    const {userForToken}=await import('../apps/server/src/auth');
    for(const socket of this.ctx.getWebSockets()) {
      if(this.sockets.has(socket)) continue;
      const saved=socket.deserializeAttachment() as any;
      if(!saved||userForToken(saved.token)!==saved.userId) {socket.close(1008,'Session expired');continue;}
      const handlers:Record<string,Function>={};
      const shim={get readyState(){return socket.readyState;},send:(data:string)=>{if(userForToken(saved.token)===saved.userId)socket.send(data);else socket.close(1008,'Session expired');},close:()=>socket.close(1000,'Session ended'),on:(name:string,fn:Function)=>{handlers[name]=fn;}};
      realtime.onConnection(shim as any,saved.userId,{url:saved.url} as any);this.sockets.set(socket,handlers);
      const state=this.ctx.storage.sql.exec('SELECT subscription,presence FROM _litpage_cf_ws_sessions WHERE id=?',saved.id).toArray()[0];
      if(state?.subscription) handlers.message?.(state.subscription);
      if(state?.presence) handlers.message?.(state.presence);
    }
  }
  override async webSocketMessage(socket:WebSocket,message:string|ArrayBuffer) {
    return nativeScopes.run(this.scope(),async()=>{
      await this.app();await this.connectSockets();
      const saved=socket.deserializeAttachment() as any;
      const {userForToken}=await import('../apps/server/src/auth');
      if(!saved||userForToken(saved.token)!==saved.userId) {socket.close(1008,'Session expired');return;}
      if(typeof message!=='string'||message.length>64*1024) {socket.close(1009,'Message too large');return;}
      let parsed:any;try{parsed=JSON.parse(message);}catch{return;}
      this.sockets.get(socket)?.message?.(message);
      if(parsed.type==='subscribe'||parsed.type==='presence') {
        const column=parsed.type==='subscribe'?'subscription':'presence';
        this.ctx.storage.sql.exec(`INSERT INTO _litpage_cf_ws_sessions(id,${column}) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET ${column}=excluded.${column}`,saved.id,message);
      }
    });
  }
  override async webSocketClose(socket:WebSocket,_code:number,_reason:string,_wasClean:boolean) {
    return nativeScopes.run(this.scope(),async()=>{
      await this.app();await this.connectSockets();this.sockets.get(socket)?.close?.();this.sockets.delete(socket);
      const saved=socket.deserializeAttachment() as any;if(saved)this.ctx.storage.sql.exec('DELETE FROM _litpage_cf_ws_sessions WHERE id=?',saved.id);
      try{socket.close();}catch{}
    });
  }
  override async webSocketError(socket:WebSocket,_error:unknown) {return this.webSocketClose(socket,1011,'Socket error',false);}
  private async control(request: Request): Promise<Response> {
    if (!authorized(request,this.env)) return new Response('Unauthorized',{status:401});
    const path=new URL(request.url).pathname.slice('/__control/'.length),sql=this.ctx.storage.sql;
    if (path==='status') {
      let files:any={pending:null,deletes:null,chunks:null};
      try{files={pending:sql.exec('SELECT COUNT(*) AS n FROM _litpage_cf_file_pending').one().n,deletes:sql.exec('SELECT COUNT(*) AS n FROM _litpage_cf_file_deletes').one().n,chunks:sql.exec('SELECT COUNT(*) AS n FROM _litpage_cf_file_chunks').one().n};}catch{}
      return Response.json({source:this.env.SOURCE,active:!!await this.ctx.storage.get('active'),manifest:await this.ctx.storage.get('manifestHash'),parts:await this.ctx.storage.get('importParts'),activation:this.activation,files,jobsEnabled:this.env.ENABLE_JOBS==='1',nextAlarm:await this.ctx.storage.getAlarm()});
    }
    if(path==='fixture-cleanup'&&request.method==='POST') {
      const body=await request.json() as any;
      const {root,operation,records,files}=body;
      if(!Array.isArray(records)||records.length>100||!Array.isArray(files)||files.length>20||!/^[-a-f0-9]{36}$/.test(operation)) return new Response('Invalid fixture scope',{status:400});
      if(await this.ctx.storage.get('fixture-cleaned:'+operation))return Response.json({replayed:true});
      await this.app();
      const head=sql.exec("SELECT data FROM records WHERE tbl='block' AND id=?",root).toArray()[0];
      if(!head||!sql.exec('SELECT id FROM applied_tx WHERE id=?',operation).toArray().length)throw Error('Fixture identity missing');
      const page=JSON.parse(String(head.data)),created=page.created_time,owner=page.created_by_id;
      const title=JSON.stringify(page.properties?.title??[]);
      if(!title.includes('Cloudflare acceptance '+operation.slice(0,8)))throw Error('Fixture title guard failed');
      const ids=new Set(records.map((x:any)=>x.id));if(!ids.has(root))throw Error('Fixture root missing');
      for(const item of records) {
        if(!['block','collection','collection_view'].includes(item.table)||typeof item.id!=='string')throw Error('Unexpected fixture record');
        const row=sql.exec('SELECT data FROM records WHERE tbl=? AND id=?',item.table,item.id).toArray()[0];
        if(!row)continue;
        const value=JSON.parse(String(row.data));
        if(!fixtureCreationMatches(item.table,value,created,owner,operation)||(item.id!==root&&!ids.has(value.parent_id)))throw Error('Fixture ownership mismatch');
      }
      for(const id of files) {
        const row=sql.exec('SELECT user_id,created_time,name FROM files WHERE id=?',id).toArray()[0];
        if(row&&(row.user_id!==owner||Number(row.created_time)<created||(!String(row.name).includes('Cloudflare')&&!String(row.name).startsWith('cf-native-'))))throw Error('Fixture file ownership mismatch');
      }
      const {deleteNativeFile}=await import('./runtime');
      await this.ctx.storage.transaction(async txn=>{
        for(const item of records){sql.exec('DELETE FROM records WHERE tbl=? AND id=?',item.table,item.id);if(item.table==='block')sql.exec('DELETE FROM search_index WHERE block_id=?',item.id);}
        for(const id of files){deleteNativeFile(id);sql.exec('DELETE FROM files WHERE id=?',id);sql.exec('DELETE FROM scheduled_jobs WHERE key=?','export-expire:'+id);}
        await txn.put('fixture-cleaned:'+operation,true);
      });
      return Response.json({removedRecords:records.length,removedFiles:files.length});
    }
    if(path==='restart'&&request.method==='POST') {this.ctx.abort('Authorized recovery qualification');return new Response('Restarting');}
    if(path==='flush'&&request.method==='POST') {await this.flush();return Response.json({flushed:true});}
    if (path==='verify'&&request.method==='POST') {
      const {table,cursor=0,limit=500}=await request.json() as any;
      const manifest:any=await this.ctx.storage.get('manifest');const info=manifest?.tables.find((t:any)=>t.name===table);
      if(!info||!Number.isSafeInteger(cursor)||limit!==500) return new Response('Invalid verification scope',{status:400});
      const expressions=info.columns.map((c:string)=>`quote(${quote(c)})`);
      const rows=sql.exec(`SELECT CAST(rowid AS TEXT) AS _row,${expressions.map((e:string,i:number)=>e+' AS '+quote('c'+i)).join(',')} FROM ${quote(table)} WHERE rowid>? ORDER BY rowid LIMIT 500`,cursor).toArray();
      const bytes=rows.map((r:any)=>JSON.stringify([r._row,...info.columns.map((_:string,i:number)=>r['c'+i])])+'\n').join('');
      return Response.json({table,rows:rows.length,last:rows.length?Number(rows.at(-1)!._row):cursor,sha256:await hash(bytes)});
    }
    if(await this.ctx.storage.get('active')) return new Response('Import is sealed',{status:409});
    if(path==='begin'&&request.method==='POST') {
      const manifest=await request.json() as any,identity=await hash(JSON.stringify(manifest));
      const old=await this.ctx.storage.get('manifestHash');
      if(old) return old===identity?Response.json({replayed:true,identity}):new Response('Import identity occupied',{status:409});
      if(manifest.format!==1||!Array.isArray(manifest.tables)||manifest.tables.length>100||manifest.parts.length>1000) return new Response('Invalid manifest',{status:400});
      await this.ctx.storage.transaction(async txn=>{
        for(const ddl of manifest.schema) sql.exec(ddl);
        await txn.put({manifest,manifestHash:identity,importParts:0});
      });
      return Response.json({identity});
    }
    if(path==='part'&&request.method==='POST') {
      const {index}=await request.json() as any;const manifest:any=await this.ctx.storage.get('manifest');
      if(!manifest||!Number.isInteger(index)||!manifest.parts[index]) return new Response('Invalid part',{status:400});
      const part=manifest.parts[index],done=await this.ctx.storage.get('part:'+index);
      if(done) return Response.json({replayed:true,index});
      const object=await this.env.UPLOADS.get(part.key);if(!object) throw Error('Import object missing');
      const zipped=await object.arrayBuffer();if(await hash(zipped)!==part.sha256) throw Error('Import part hash mismatch');
      const bytes=await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if(bytes.byteLength>8*1024*1024) throw Error('Import part memory bound exceeded');
      const rows=JSON.parse(new TextDecoder().decode(bytes));
      await this.ctx.storage.transaction(async txn=>{
        for(const row of rows) {
          const t=manifest.tables.find((t:any)=>t.name===row.table);if(!t) throw Error('Unknown import table');
          const values=row.values.map((v:any)=>v&&typeof v==='object'&&v.blob?Uint8Array.from(atob(v.blob),(c:string)=>c.charCodeAt(0)).buffer:v);
          sql.exec(`INSERT INTO ${quote(t.name)}(rowid,${t.columns.map(quote).join(',')}) VALUES(${Array(values.length+1).fill('?').join(',')})`,row.rowid,...values);
        }
        await txn.put('part:'+index,true);
        await txn.put('importParts',Number(await txn.get('importParts')??0)+1);
      });
      return Response.json({index,rows:rows.length,count:await this.ctx.storage.get('importParts')});
    }
    if(path==='activate'&&request.method==='POST') {
      const manifest:any=await this.ctx.storage.get('manifest');
      if(!manifest||await this.ctx.storage.get('importParts')!==manifest.parts.length) throw Error('Import parts incomplete');
      for(const t of manifest.tables) {
        const count=sql.exec(`SELECT COUNT(*) AS n FROM ${quote(t.name)}`).one().n;
        if(count!==t.rows) throw Error('Import count mismatch: '+t.name);
      }
      this.ctx.storage.transactionSync(()=>{for(const ddl of manifest.indexes) sql.exec(ddl);
        for(const seq of manifest.sequences??[]) { sql.exec('DELETE FROM sqlite_sequence WHERE name=?',seq.name);sql.exec('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)',seq.name,seq.seq); }
      });
      if(sql.exec('PRAGMA foreign_key_check').toArray().length) throw Error('Foreign key violations');
      await this.ctx.storage.put('active',true);
      await this.app();
      await this.ctx.storage.setAlarm(Date.now()+1000);
      return Response.json({active:true,source:this.env.SOURCE});
    }
    return new Response('Not found',{status:404});
  }
  private async flush() {
    return this.drain??=(async()=>{await this.app();await publishNativeFiles();})().finally(()=>{this.drain=undefined;});
  }
  override async alarm() {
    return nativeScopes.run(this.scope(),async()=>{
      try {
        if(!await this.ctx.storage.get('active')) return;
        await this.flush();
        if(this.env.ENABLE_JOBS==='1') {
          const {runDueJobs}=await import('../apps/server/src/scheduler');await runDueJobs();
        }
      } catch(error) {console.error('Native alarm failure',error instanceof Error?error.stack:String(error));}
      finally {if(await this.ctx.storage.get('active')) await this.ctx.storage.setAlarm(Date.now()+30000);}
    });
  }
}
export default {
  async fetch(request:Request,env:Env):Promise<Response> {
    const path=new URL(request.url).pathname;
    if(path.startsWith('/__control/object/')) {
      if(!authorized(request,env))return new Response('Unauthorized',{status:401});
      const key=decodeURIComponent(path.slice('/__control/object/'.length));
      if(!/^(files\/[a-f0-9-]{36}|imports\/[a-f0-9]{64}\/part-\d+\.json\.gz)$/.test(key))return new Response('Invalid object key',{status:400});
      const action=new URL(request.url).searchParams.get('action');
      if(action==='multipart-start'&&request.method==='POST') {
        const sha256=request.headers.get('x-content-sha256')??'';
        if(!/^[a-f0-9]{64}$/.test(sha256))return new Response('Hash required',{status:400});
        const upload=await env.UPLOADS.createMultipartUpload(key,{customMetadata:{sha256}});
        return Response.json({uploadId:upload.uploadId});
      }
      if(action==='multipart-part'&&request.method==='PUT') {
        const u=new URL(request.url),id=u.searchParams.get('uploadId')??'',n=Number(u.searchParams.get('part'));
        if(!id||!Number.isSafeInteger(n)||n<1||n>1000)return new Response('Invalid part',{status:400});
        const part=await env.UPLOADS.resumeMultipartUpload(key,id).uploadPart(n,request.body!);
        return Response.json(part);
      }
      if(action==='multipart-complete'&&request.method==='POST') {
        const body=await request.json() as any;const object=await env.UPLOADS.resumeMultipartUpload(key,body.uploadId).complete(body.parts);
        return Response.json({size:object.size,etag:object.etag});
      }
      if(request.method==='GET') {
        const object=await env.UPLOADS.get(key);if(!object)return new Response('Not found',{status:404});
        return new Response(object.body,{headers:{'Content-Length':String(object.size),'x-content-sha256':object.customMetadata?.sha256??'','Cache-Control':'no-store'}});
      }
      if(request.method==='HEAD') {
        const head=await env.UPLOADS.head(key);return new Response(null,{status:head?200:404,headers:head?{'x-content-sha256':head.customMetadata?.sha256??'','content-length':String(head.size)}:{}});
      }
      if(request.method==='PUT') {
        const old=await env.UPLOADS.head(key),expected=request.headers.get('x-content-sha256')??'';
        if(!/^[a-f0-9]{64}$/.test(expected))return new Response('Hash required',{status:400});
        if(old)return old.customMetadata?.sha256===expected?Response.json({replayed:true}):new Response('Object identity occupied',{status:409});
        await env.UPLOADS.put(key,request.body,{sha256:expected,customMetadata:{sha256:expected}});
        return Response.json({uploaded:true});
      }
      return new Response('Method not allowed',{status:405});
    }
    const dynamic=path.startsWith('/api/')||path.startsWith('/files/')||path.startsWith('/v1/')||path==='/ws'||path.startsWith('/__control/')||path.startsWith('/__native/');
    if(!dynamic) {
      const response=await env.ASSETS.fetch(request);const headers=new Headers(response.headers);
      headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','strict-origin-when-cross-origin');
      headers.set('Content-Security-Policy',path.startsWith('/public/')&&new URL(request.url).searchParams.get('embed')==='1'?"object-src 'none'; frame-ancestors *":"object-src 'none'; frame-ancestors 'self'");
      return new Response(response.body,{status:response.status,headers});
    }
    const headers=new Headers(request.headers);headers.set('x-litpage-client-ip',request.headers.get('cf-connecting-ip')??'');headers.set('x-forwarded-proto','https');
    return env.INSTALLATION.getByName('installation-v1',{locationHint:'apac'}).fetch(new Request(request,{headers}));
  }
};
