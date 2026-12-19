"""Authenticated, checkpointed native import. All runtime data remains private.

Use --state with prepared import-path.private.json and worker-secrets.private.json,
--base for the dedicated Workers URL and --source-files for the existing volume.
No source changes, server start, container deployment or DNS operation is performed.
"""
from pathlib import Path
import argparse,json,urllib.request,urllib.error,hashlib,concurrent.futures,threading,base64,time
class Migration:
 def __init__(self,state,base,source):
  from urllib.parse import urlsplit
  u=urlsplit(base)
  if u.scheme!='https' or u.hostname not in ['litpage-cf.vonzbern.workers.dev','litpage-cf.intra.easyrentbali.com'] or u.username or u.password:raise ValueError('Dedicated Litpage HTTPS host required')
  self.state=state;self.base=base.rstrip('/');self.source=source
  self.secret=json.loads((state/'worker-secrets.private.json').read_text())['CONTROL_TOKEN']
  info=json.loads((state/'import-path.private.json').read_text());self.directory=Path(info['path']);self.manifest=json.loads((self.directory/'manifest.private.json').read_text());self.lock=threading.Lock()
 def request(self,path,method='GET',data=None,headers=None,timeout=120):
  h={'Authorization':'Bearer '+self.secret,'User-Agent':'Mozilla/5.0 LitpageMigration/0.1',**(headers or {})}
  if isinstance(data,(dict,list)):data=json.dumps(data,separators=(',',':'),ensure_ascii=False).encode();h['Content-Type']='application/json'
  request=urllib.request.Request(self.base+path,method=method,data=data,headers=h)
  try:
   with urllib.request.urlopen(request,timeout=timeout) as r:
    raw=r.read();return r.status,dict(r.headers),json.loads(raw) if raw and r.headers.get_content_type()=='application/json' else raw
  except urllib.error.HTTPError as e:
   raw=e.read();raise RuntimeError(f'HTTP {e.code} {method} {path[:100]}: '+raw.decode(errors='replace')[:350]) from None
 def object_path(self,key):
  from urllib.parse import quote
  return '/__control/object/'+quote(key,safe='')
 def head(self,key):
  try:return self.request(self.object_path(key),'HEAD')
  except RuntimeError as e:
   if 'HTTP 404 ' in str(e):return None
   raise
 def put(self,key,data,sha):
  old=self.head(key)
  if old:
   headers={k.lower():v for k,v in old[1].items()}
   if headers.get('x-content-sha256')!=sha or int(headers.get('content-length','-1'))!=len(data):raise ValueError('Existing object does not match operation '+key)
   return
  self.request(self.object_path(key),'PUT',data,{'x-content-sha256':sha,'Content-Length':str(len(data))})
 def upload_file(self,item):
  key='files/'+item['id'];p=self.source/item['id'];old=self.head(key)
  if old:
   h={k.lower():v for k,v in old[1].items()}
   if h.get('x-content-sha256')!=item['sha256'] or int(h.get('content-length','-1'))!=item['size']:raise ValueError('Occupied file mismatch')
   return item['id']
  if p.stat().st_size!=item['size']:raise ValueError('Source file changed')
  if item['size']<=24*1024*1024:
   data=p.read_bytes()
   if hashlib.sha256(data).hexdigest()!=item['sha256']:raise ValueError('Source hash changed')
   self.put(key,data,item['sha256'])
  else:
   checkpoint=self.state/('multipart-'+item['id']+'.private.json')
   if checkpoint.exists():op=json.loads(checkpoint.read_text())
   else:
    op={'uploadId':self.request(self.object_path(key)+'?action=multipart-start','POST',b'',{'x-content-sha256':item['sha256']})[2]['uploadId'],'parts':[]};checkpoint.write_text(json.dumps(op));checkpoint.chmod(0o600)
   from urllib.parse import urlencode
   total=hashlib.sha256()
   with p.open('rb') as f:
    part=1
    while data:=f.read(24*1024*1024):
     total.update(data)
     if part>len(op['parts']):
      url=self.object_path(key)+'?'+urlencode({'action':'multipart-part','uploadId':op['uploadId'],'part':part})
      result=self.request(url,'PUT',data,{'Content-Length':str(len(data))})[2]
      if result['etag'].strip('"')!=hashlib.md5(data).hexdigest():raise ValueError('R2 multipart part checksum mismatch')
      op['parts'].append(result);checkpoint.write_text(json.dumps(op))
     part+=1
   if total.hexdigest()!=item['sha256']:raise ValueError('Source file changed during upload')
   # Persist upload identity and completed parts; an uncertain completion resumes via exact HEAD.
   self.request(self.object_path(key)+'?action=multipart-complete','POST',op)
  return item['id']
 def upload(self):
  for part in self.manifest['parts']:
   data=(self.directory/Path(part['key']).name).read_bytes()
   if hashlib.sha256(data).hexdigest()!=part['sha256']:raise ValueError('Import part changed')
   self.put(part['key'],data,part['sha256'])
  print(json.dumps({'stage':'parts-uploaded','parts':len(self.manifest['parts'])}),flush=True)
  # Distinct immutable objects only; no shared checkpoint/file writes.
  with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
   for n,done in enumerate(pool.map(self.upload_file,self.manifest['files']),1):
    if n%25==0:print(json.dumps({'stage':'files-uploaded','done':n,'total':len(self.manifest['files'])}),flush=True)
  print(json.dumps({'stage':'all-objects-uploaded','files':len(self.manifest['files'])}),flush=True)
 def apply(self):
  print(self.request('/__control/begin','POST',self.manifest)[2],flush=True)
  for i in range(len(self.manifest['parts'])):
   # Never blindly retry; a resumed command performs exact part-marker readback.
   print(self.request('/__control/part','POST',{'index':i})[2],flush=True)
 def verify_files(self):
  def verify(item):
   req=urllib.request.Request(self.base+self.object_path('files/'+item['id']),headers={'Authorization':'Bearer '+self.secret,'User-Agent':'Mozilla/5.0 LitpageMigration/0.1'})
   h=hashlib.sha256();size=0
   with urllib.request.urlopen(req,timeout=120) as r:
    while b:=r.read(1024*1024):h.update(b);size+=len(b)
   if size!=item['size'] or h.hexdigest()!=item['sha256']:raise ValueError('Independent remote bytes mismatch '+item['id'])
   return item['id']
  with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
   for n,_ in enumerate(pool.map(verify,self.manifest['files']),1):
    if n%50==0:print(json.dumps({'stage':'file-bytes-verified','done':n,'total':len(self.manifest['files'])}),flush=True)
  return {'files':len(self.manifest['files']),'bytes':sum(x['size'] for x in self.manifest['files']),'allHashesMatch':True}
 def verify_tables(self,db):
  import sqlite3
  source=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);q=lambda s:'"'+s.replace('"','""')+'"';checks=[]
  for t in self.manifest['tables']:
   cursor=0;count=0
   expr=','.join('quote('+q(c)+')' for c in t['columns'])
   while True:
    rows=source.execute('SELECT CAST(rowid AS TEXT),'+expr+' FROM '+q(t['name'])+' WHERE rowid>? ORDER BY rowid LIMIT 500',(cursor,)).fetchall()
    payload=''.join(json.dumps(list(r),ensure_ascii=False,separators=(',',':'))+'\n' for r in rows).encode();expected=hashlib.sha256(payload).hexdigest()
    actual=self.request('/__control/verify','POST',{'table':t['name'],'cursor':cursor,'limit':500})[2]
    if actual['rows']!=len(rows) or actual['sha256']!=expected:raise ValueError('Exact table bytes mismatch '+t['name']+' after '+str(cursor))
    count+=len(rows)
    if len(rows)<500:break
    cursor=int(rows[-1][0])
   if count!=t['rows']:raise ValueError('Table count mismatch')
   checks.append({'table':t['name'],'rows':count,'allHashesMatch':True});print(json.dumps(checks[-1]),flush=True)
  return checks
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--state',type=Path,required=True);p.add_argument('--base',required=True);p.add_argument('--source-files',type=Path,required=True);p.add_argument('action',choices=['upload','apply','activate','status','verify-files','verify-tables']);p.add_argument('--snapshot',type=Path)
 a=p.parse_args();m=Migration(a.state,a.base,a.source_files)
 if a.action=='upload':m.upload()
 elif a.action=='apply':m.apply()
 elif a.action=='activate':print(m.request('/__control/activate','POST',{})[2])
 elif a.action=='status':print(m.request('/__control/status')[2])
 elif a.action=='verify-files':
  result=m.verify_files();(a.state/'files-reconciled.json').write_text(json.dumps(result));print(result)
 elif a.action=='verify-tables':
  result=m.verify_tables(a.snapshot);(a.state/'tables-reconciled.json').write_text(json.dumps(result));print('All tables reconciled')
