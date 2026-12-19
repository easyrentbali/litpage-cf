"""Serial real Authentik SSO acceptance. Only named synthetic users are created/deleted."""
from pathlib import Path
import argparse,json,os,sys,subprocess,time,hashlib
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT/'deployment'));sys.path.insert(0,str(Path(__file__).parent))
from common import private_json
from owned_browser_cleanup import close_owned
p=argparse.ArgumentParser();p.add_argument('--source',required=True);p.add_argument('--role',choices=['member','admin','external','service'],required=True);p.add_argument('--session',required=True);a=p.parse_args()
state=Path.home()/'.local/state/litpage-cf';base='https://litpage-cf.intra.easyrentbali.com';u=json.loads((state/'cf-sso-fixtures.private.json').read_text())['users'][a.role];selection=json.loads((state/'hosted-selection.private.json').read_text());cases=[];cmd=['agent-browser','--session',a.session]
def browser(*args,timeout=60):
 r=subprocess.run(cmd+list(args),capture_output=True,text=True,timeout=timeout)
 if r.returncode:raise RuntimeError('Browser command failed: '+args[0]+'; private credential values withheld')
 return r.stdout

def evaluate(code):
 r=subprocess.run(cmd+['eval','--stdin','--json'],input=code,capture_output=True,text=True,timeout=90);r.check_returncode();d=json.loads(r.stdout)
 if not d['success']:raise RuntimeError('Browser evaluation failed')
 return d['data']['result']
def rpc(name,body):return evaluate('(async()=>{const r=await fetch('+json.dumps('/api/rpc/'+name)+',{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify('+json.dumps(body)+')});return {status:r.status,data:await r.json()}})()')
def passed(name):cases.append(name);print(json.dumps({'passed':name}),flush=True)
try:
 browser('open',base+'/api/auth/login');browser('wait','input[name=uidField]') if False else None
 browser('wait','--text','Sign in to Easy Rent');browser('snapshot','-i','-c')
 browser('find','role','textbox','fill',u['username'],'--name','Email or Username','--exact');browser('find','role','button','click','--name','Log in','--exact')
 browser('wait','input[type=password]');browser('snapshot','-i','-c');browser('find','role','textbox','fill',u['password'],'--name','Password','--exact');browser('find','role','button','click','--name','Continue','--exact')
 if a.role in ['external','service']:
  browser('wait','--text','Permission denied');passed(a.role+' denied by actual Authentik application policy')
 else:
  browser('wait','nav[aria-label=Sidebar]');browser('snapshot','-i','-c');passed(a.role+' real authorization-code PKCE login')
  actual=evaluate('fetch("/__native/status").then(r=>r.json())');assert actual['source']==a.source and actual['containers'] is False
  account=rpc('loadAccountData',{})['data']['recordMap'];uid=next(iter(account['user_root']));sp=account['space'][selection['spaceId']]['value']['value'];role=next(x['role']for x in sp['permissions']if x.get('user_id')==uid)
  assert role==('membership_admin'if a.role=='admin'else'editor'),role;passed('existing workspace and '+role+' role')
  private=rpc('fetchRecords',{'requests':[{'pointer':{'table':'block','id':'b324263e-5e0d-8310-b2bc-01f96bf428a2'}}]})
  assert 'EASYRENT'not in json.dumps(private['data']);file=evaluate('fetch('+json.dumps('/files/'+selection['referenceFile']+'/original')+').then(r=>r.status)');assert file in [401,403,404];passed('owner-private EasyRent records and file remain inaccessible')
  if a.role=='member':
   denied=rpc('getWorkspaceSettings',{'spaceId':selection['spaceId']});assert denied['status'] in [403,404],denied;passed('editor administration denied')
  linked=evaluate('fetch("/api/auth/status").then(r=>r.json())');assert linked['linked'];passed('SSO identity link persists')
  # These are our exact synthetic accounts, with no owned workspace or business records.
  deletion=rpc('deleteAccount',{'email':u['username']+'@example.test','confirmWorkspaceIds':[]});assert deletion['status']==200 and deletion['data']['deletedWorkspaces']==0,deletion;passed('exact synthetic app account cleanup preserves existing workspace')
 report={'passed':True,'source':a.source,'role':a.role,'cases':cases,'url':base};private_json(state/('sso-'+a.role+'-acceptance.json'),report);print(json.dumps(report),flush=True)
finally:
 private_json(state/('sso-'+a.role+'-browser-cleanup.json'),close_owned(a.session))
