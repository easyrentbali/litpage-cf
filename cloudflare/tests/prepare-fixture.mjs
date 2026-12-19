// Prepare deterministic-operation synthetic records using the actual upstream builder.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {OpsBuilder} from '../../apps/server/src/content/spec.ts';
const state=process.env.LITPAGE_CF_STATE;if(!state)throw Error('Explicit private state required');
const path=resolve(state,'hosted-fixture.private.json');
if(!existsSync(path)) {
 const selected=JSON.parse(readFileSync(resolve(state,'hosted-selection.private.json'),'utf8'));
 const builder=new OpsBuilder(selected.spaceId,selected.userId),operation=crypto.randomUUID();
 const root=builder.block({type:'page',text:'Cloudflare acceptance '+operation.slice(0,8),children:[
  {type:'text',text:'Synthetic Cloudflare persistence fixture.'},
  {type:'collection_view',db:{name:'Cloudflare acceptance table',schema:{title:{name:'Name',type:'title'},status:{name:'Status',type:'status',options:['Open','Done']}},rows:[{values:{title:'Alpha',status:'Open'}},{values:{title:'Beta',status:'Done'}}],views:[{type:'table',name:'Table'},{type:'list',name:'List'},{type:'board',name:'Board',groupBy:'status'}]}}
 ]},selected.spaceId,'space',{permissions:[{type:'user_permission',user_id:selected.userId,role:'editor'}]});
 const body={transactions:[{id:operation,spaceId:selected.spaceId,operations:builder.ops}]};
 writeFileSync(path,JSON.stringify({...selected,operation,root,ids:builder.ops.map(op=>({table:op.pointer.table,id:op.pointer.id})),body,created:false},null,2),{mode:0o600});
}
console.log('Synthetic fixture operation prepared; no application write performed.');
