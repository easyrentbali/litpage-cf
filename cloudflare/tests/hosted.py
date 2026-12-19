"""Serial authenticated native acceptance; only owned synthetic records are edited."""
from pathlib import Path
import argparse,json,os,subprocess,sys,hashlib,time
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT/'deployment'))
from common import read_env,private_json
from owned_browser_cleanup import close_owned
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--base',required=True);p.add_argument('--source',required=True);p.add_argument('--session',required=True);p.add_argument('--state',type=Path,required=True);p.add_argument('--ai',action='store_true');a=p.parse_args()
assert a.base in ['https://litpage-cf.vonzbern.workers.dev','https://litpage-cf.intra.easyrentbali.com']
fpath=a.state/'hosted-fixture.private.json';f=json.loads(fpath.read_text());
if f.get('cleaned'):raise RuntimeError('Previous fixture was cleaned; explicitly prepare a new operation with prepare-fixture.mjs before this run')
command=['agent-browser','--session',a.session];cases=[];report={'passed':False,'source':a.source,'url':a.base,'cases':cases,'syntheticOnlyWrites':True}

def browser(*args,timeout=60):
 r=subprocess.run(command+list(args),capture_output=True,text=True,timeout=timeout);r.check_returncode();return r.stdout

def evaluate(script,timeout=90):
 r=subprocess.run(command+['eval','--stdin','--json'],input=script,text=True,capture_output=True,timeout=timeout);r.check_returncode();d=json.loads(r.stdout)
 if not d['success']:raise RuntimeError(str(d.get('error')))
 return d['data']['result']

def rpc(name,body):
 return evaluate('(async()=>{const r=await fetch('+json.dumps('/api/rpc/'+name)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify('+json.dumps(body)+')});const d=await r.json();if(!r.ok)throw Error(r.status+" "+JSON.stringify(d));return d})()')

def passed(case):cases.append(case);print(json.dumps({'passed':case}),flush=True)

def login():
 browser('open',a.base);browser('wait','--fn','!!document.querySelector("nav[aria-label=Sidebar],input")');browser('snapshot','-i','-c')
 if evaluate('!!document.querySelector("nav[aria-label=Sidebar]")'):return
 v=read_env(Path.home()/'.env.deployment',deployment=True)
 browser('find','role','textbox','fill',v['LITPAGE_ADMIN_EMAIL'],'--name','Email');browser('find','role','button','click','--name','Continue','--exact')
 browser('wait','input[type=password]');browser('snapshot','-i','-c');browser('fill','input[type=password]',v['LITPAGE_ADMIN_PASSWORD']);browser('find','role','button','click','--name','Continue with a password','--exact');browser('wait','nav[aria-label=Sidebar]')

try:
 login();actual=evaluate("fetch('/__native/status',{cache:'no-store'}).then(r=>r.json())");assert actual['source']==a.source and actual['containers']is False,actual;passed('existing password login and exact native source')
 if not f.get('created'):
  rpc('applyChanges',f['body']);f['created']=True;private_json(fpath,f)
 original=rpc('fetchRecords',{'requests':[{'pointer':{'table':'block','id':f['referenceRecord']}}]});text=json.dumps(original);assert f['referenceFile'] in text and 'https://litpage-trial.easyrentbali.com/files/'not in text;passed('original record and migrated managed-file link')
 access=evaluate('(async()=>{const url='+json.dumps('/files/'+f['referenceFile']+'/original')+';const ok=await fetch(url,{cache:"no-store"});const denied=await fetch(url,{credentials:"omit",cache:"no-store"});return {ok:ok.status,denied:denied.status,bytes:(await ok.arrayBuffer()).byteLength}})()');assert access['ok']==200 and access['denied']in[401,403,404] and access['bytes']>0,access;passed('original private attachment and anonymous denial')
 url=a.base+'/'+f['domain']+'/'+f['root'].replace('-','');started=time.monotonic();browser('open',url);browser('wait','--text','Cloudflare acceptance table');report['observedNavigationToVisibleMs']=round((time.monotonic()-started)*1000);browser('snapshot','-i','-c')
 browser('click','.nc-title-leaf');browser('press','Home');browser('type','.nc-title-leaf','Native verified ');browser('press','Tab');browser('click','.nc-leaf');browser('press','Home');browser('type','.nc-leaf','Native saved ');browser('press','Tab')
 browser('reload');browser('wait','--text','Native saved');assert evaluate('document.querySelector(".nc-title-leaf").innerText.includes("Native verified")');passed('document title and body UI edits survive reload')
 # A genuine status menu change, followed by server readback and refreshed rendering.
 browser('snapshot','-i','-c');browser('find','first','.nc-status-pill','click');browser('wait','[role=listbox]');browser('snapshot','-i','-c');browser('find','role','option','click','--name','Open','--exact');browser('reload');browser('wait','--text','Cloudflare acceptance table');assert evaluate('[...document.querySelectorAll(".nc-status-pill")].some(e=>e.textContent.includes("Open"))');passed('database status UI edit survives reload')
 for view in ['List','Board','Table']:
  browser('snapshot','-i','-c');browser('find','role','tab','click','--name',view,'--exact');browser('wait','--text','Alpha');assert evaluate('document.body.innerText.includes("Beta")')
 passed('Table List and Board views render preserved rows')
 search=rpc('searchWorkspace',{'spaceId':f['spaceId'],'query':'Cloudflare acceptance'});assert f['root'] in json.dumps(search);passed('native full-text search finds the edited synthetic document')
 browser('snapshot','-i','-c');browser('find','first','[role="button"][aria-label="Open in side preview"]','click');browser('wait','.nc-side-peek');assert evaluate('!!document.querySelector(".nc-side-peek")');browser('press','Escape');passed('record side preview opens')
 sockets=evaluate('(async()=>{window.__nativeSocketMessages=[];const s=window.__nativeSocket=new WebSocket(location.origin.replace(/^http/,"ws")+"/ws?clientId=native-acceptance");return await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error("WebSocket readiness timeout")),15000);s.onmessage=e=>{const m=JSON.parse(e.data);window.__nativeSocketMessages.push(m.type);if(m.type==="hello"){s.send(JSON.stringify({type:"subscribe",spaceIds:['+json.dumps(f['spaceId'])+']}));s.send(JSON.stringify({type:"presence",pageId:'+json.dumps(f['root'])+',data:{synthetic:true}}));}if(m.type==="presence"){clearTimeout(t);resolve({hello:window.__nativeSocketMessages.includes("hello"),presence:true})}};s.onerror=()=>reject(Error("WebSocket failed"));})})()');assert sockets['hello']and sockets['presence'];passed('authenticated native WebSocket subscription and presence')
 uploads=f.setdefault('uploadsBySource',{});slot=uploads.setdefault(a.source,{})
 if not slot.get('upload'):
  if slot.get('uploadReserved'):raise RuntimeError('Upload response previously uncertain; inspect exact file operation before further admission')
  slot['uploadReserved']=True;private_json(fpath,f)
  upload=evaluate('(async()=>{const data=new Uint8Array(2*1024*1024).fill(7);const r=await fetch("/api/upload?name=cf-native-acceptance.bin&spaceId='+f['spaceId']+'",{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:data});const d=await r.json();if(!r.ok)throw Error(JSON.stringify(d));return d})()');slot['upload']=upload;private_json(fpath,f)
 # Check exact operation readback after the intentional object restart; never replay it.
 sys.path.insert(0,str(ROOT/'cloudflare'));from migrate import Migration
 maintenance=Migration(a.state,a.base,Path('/unused'))
 before=maintenance.request('/__control/status')[2]
 try:maintenance.request('/__control/restart','POST',{'operation':a.source+'-recovery'})
 except RuntimeError as e:
  if 'HTTP 500 'not in str(e) and 'HTTP 503 'not in str(e):raise
 after=maintenance.request('/__control/status')[2]
 assert after['activation']!=before['activation'],'Restart operation must be reconciled before any retry'
 report['restart']={'activationChanged':True,'pendingFilesBefore':before['files']['pending']}
 browser('reload');browser('wait','--text','Native saved');assert evaluate('fetch("/__native/status",{cache:"no-store"}).then(r=>r.status)')==200
 passed('object restart preserves session and acknowledged page edits')
 filecheck=evaluate('(async()=>{const r=await fetch('+json.dumps(slot['upload']['url'])+',{cache:"no-store"});const b=await r.arrayBuffer();const h=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",b))).map(x=>x.toString(16).padStart(2,"0")).join("");return {status:r.status,size:b.byteLength,hash:h}})()');assert filecheck=={'status':200,'size':2*1024*1024,'hash':hashlib.sha256(bytes([7])*(2*1024*1024)).hexdigest()},filecheck;passed('2 MiB upload and independent normal-route hash readback')
 exports=f.setdefault('exportsBySource',{})
 if not exports.get(a.source):
  exports[a.source]=rpc('startPageExport',{'blockId':f['root'],'format':'markdown','includeSubpages':False,'includeFiles':False});private_json(fpath,f)
 exporturl=exports[a.source].get('url')or exports[a.source].get('exportURL');assert exporturl
 private=evaluate('(async()=>{const url='+json.dumps(exporturl)+';return {owner:(await fetch(url,{cache:"no-store"})).status,anonymous:(await fetch(url,{credentials:"omit",cache:"no-store"})).status}})()');assert private['owner']==200 and private['anonymous']in[401,403,404];passed('new private export remains owner-only')
 if a.ai:
  receipt=a.state/('ai-'+a.source+'.private.json')
  if receipt.exists():
   ai=json.loads(receipt.read_text());assert ai.get('passed'),'Prior AI admission needs exact-operation readback'
  else:
   private_json(receipt,{'reserved':True,'source':a.source,'syntheticOnly':True})
   ai=evaluate('(async()=>{const r=await fetch("/api/ai/stream",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:"writer",spaceId:'+json.dumps(f['spaceId'])+',skill:"custom",prompt:"Reply in English with exactly LITPAGE_CF_NATIVE_OK. Do not add anything else.",selection:"Synthetic deployment check only."})});const t=await r.text();return {status:r.status,matched:t.includes("LITPAGE_CF_NATIVE_OK"),ended:t.includes("complete"),bytes:t.length}})()',timeout=180);assert ai['status']==200 and ai['matched'],ai;private_json(receipt,{'passed':True,'source':a.source,'syntheticOnly':True,'result':ai})
  passed('English AI response using synthetic input only')
 denials=evaluate('(async()=>{const out={};for(const path of ["/__native/status","/__control/status","/__control/flush","/__control/restart"]){const r=await fetch(path,{credentials:"omit",method:path.endsWith("flush")||path.endsWith("restart")?"POST":"GET"});out[path]=r.status;}return out})()');assert all(s==401 for s in denials.values()),denials;passed('anonymous diagnostics and maintenance controls denied')
 # Hide unrelated sidebar content in the sanitized evidence image.
 browser('press','Escape');browser('snapshot','-i','-c');evaluate('document.querySelector("nav[aria-label=Sidebar]").style.visibility="hidden"');browser('screenshot',str(a.state/('hosted-'+a.source+'.png')));evaluate('document.querySelector("nav[aria-label=Sidebar]").style.visibility=""')
 evaluate('window.__nativeSocket?.close()');report['passed']=True;private_json(a.state/('acceptance-'+a.source+'.json'),report);print(json.dumps(report),flush=True)
except Exception:
 try:private_json(a.state/'hosted-failure.private.json',{'snapshot':browser('snapshot','-i','-c')})
 except Exception:pass
 raise
finally:private_json(a.state/'hosted-browser-cleanup.json',close_owned(a.session))
