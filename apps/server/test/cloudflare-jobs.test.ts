import {it,expect,afterAll} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {nativeScopes} from '../../../cloudflare/runtime.ts';
const directory=mkdtempSync(join(tmpdir(),'litpage-native-jobs-'));
process.env.NC_DATA_DIR=directory;process.env.NC_DB=join(directory,'jobs.db');
const jobs=await import('../src/scheduler.ts');
const database=await import('../src/db.ts');
const scope:any={schedule:()=>{},fileCache:new Map(),after:[]};
afterAll(()=>{database.db.close();rmSync(directory,{recursive:true,force:true});});
it('persists an in-flight native lease before awaiting a job and preserves reschedules',async()=>{
 const key='native:lease';let release!:()=>void;
 const blocked=new Promise<void>(r=>{release=r;});
 jobs.registerJobHandler('native-lease',async()=>{await blocked;jobs.scheduleJob('native-lease',key,Date.now()+900000);});
 jobs.scheduleJob('native-lease',key,1);
 const run=nativeScopes.run(scope,()=>jobs.runDueJobs());
 await new Promise(r=>setImmediate(r));
 const independent=new DatabaseSync(join(directory,'jobs.db'),{readOnly:true});
 const row=independent.prepare('SELECT run_at FROM scheduled_jobs WHERE key=?').get(key) as any;independent.close();
 expect(row.run_at).toBeGreaterThan(Date.now()+200000);
 release();await run;expect(jobs.getJob(key)!.runAt).toBeGreaterThan(Date.now()+800000);
});
it('retries a failed native lease without deleting a newer schedule',async()=>{
 jobs.registerJobHandler('native-error',async()=>{throw Error('synthetic controlled failure');});jobs.scheduleJob('native-error','native:error',1);
 await nativeScopes.run(scope,()=>jobs.runDueJobs());
 expect(jobs.getJob('native:error')!.attempts).toBe(1);expect(jobs.getJob('native:error')!.runAt).toBeGreaterThan(Date.now());
});
