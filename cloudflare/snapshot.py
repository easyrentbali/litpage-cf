"""Capture an online SQLite backup and private native migration manifest; source stays read-only."""
from pathlib import Path
import sqlite3,json,hashlib,gzip,base64,datetime,os,argparse
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--state',type=Path,required=True);p.add_argument('--source-volume',type=Path,required=True);args=p.parse_args()
state=args.state;state.mkdir(parents=True,exist_ok=True,mode=0o700);db=state/'initial-source.db'
if not db.exists():
 source=sqlite3.connect('file:'+str(args.source_volume/'litpage.db')+'?mode=ro',uri=True);target=sqlite3.connect(db);source.backup(target,pages=512,sleep=.02);target.close();source.close();db.chmod(0o600)
d=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);d.row_factory=sqlite3.Row
identity=hashlib.file_digest(db.open('rb'),'sha256').hexdigest();out=state/'imports'/identity;out.mkdir(parents=True,exist_ok=True,mode=0o700)
q=lambda s:'"'+s.replace('"','""')+'"'
shadow={r[1] for r in d.execute('PRAGMA table_list') if r[2]=='shadow'}
tables=[];schema=[]
for r in d.execute("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid"):
 if r['name'] in shadow:continue
 name=r['name'];cols=[x[1] for x in d.execute('PRAGMA table_info('+q(name)+')')];count=d.execute('SELECT count(*) FROM '+q(name)).fetchone()[0];tables.append({'name':name,'columns':cols,'rows':count});schema.append(r['sql'])
indexes=[r[0] for r in d.execute("SELECT sql FROM sqlite_master WHERE type IN ('index','trigger') AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")]
parts=[];batch=[];size=0;row_count=0
# sqlite_sequence values are automatically restored by explicit autoincrement row IDs;
# retain the source sequence separately for tables whose last row was deleted.
sequences=[dict(x) for x in d.execute('SELECT name,seq FROM sqlite_sequence')]
def flush():
 global batch,size
 if not batch:return
 b=gzip.compress(json.dumps(batch,ensure_ascii=False,separators=(',',':')).encode(),mtime=0);name='part-'+str(len(parts))+'.json.gz';(out/name).write_bytes(b);os.chmod(out/name,0o600);parts.append({'key':'imports/'+identity+'/'+name,'sha256':hashlib.sha256(b).hexdigest(),'rows':len(batch)});batch=[];size=0
for t in tables:
 for r in d.execute('SELECT rowid,* FROM '+q(t['name'])+' ORDER BY rowid'):
  values=[{'blob':base64.b64encode(x).decode()} if isinstance(x,bytes) else x for x in list(r)[1:]];row={'table':t['name'],'rowid':r[0],'values':values};n=len(json.dumps(row,ensure_ascii=False).encode())
  if n>1500000:raise ValueError('Source row exceeds safe native import limit: '+t['name'])
  if size+n>4*1024*1024:flush()
  batch.append(row);size+=n;row_count+=1
flush()
files=[];volume=args.source_volume/'files'
for r in d.execute('SELECT id,size,private FROM files ORDER BY id'):
 p=volume/r['id']
 if not p.is_file():raise ValueError('Missing source file '+r['id'])
 with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
 if p.stat().st_size!=r['size']:raise ValueError('Source size mismatch')
 files.append({'id':r['id'],'size':r['size'],'private':r['private'],'sha256':h})
manifest={'format':1,'sourceSHA256':identity,'snapshotAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'tables':tables,'schema':schema,'indexes':indexes,'sequences':sequences,'parts':parts,'files':files}
p=out/'manifest.private.json';p.write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')));p.chmod(0o600)
(state/'import-path.private.json').write_text(json.dumps({'path':str(out),'sourceSHA256':identity}));(state/'import-path.private.json').chmod(0o600)
print(json.dumps({'tables':len(tables),'rows':row_count,'parts':len(parts),'files':len(files),'fileBytes':sum(x['size'] for x in files),'partBytes':sum((out/Path(x['key']).name).stat().st_size for x in parts),'sourceSHA256':identity}))
