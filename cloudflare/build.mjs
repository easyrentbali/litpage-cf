import { build } from 'esbuild';
import { resolve } from 'node:path';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const directory=resolve('apps/server/src/api/modules');
const files=readdirSync(directory).filter(f=>f.endsWith('.ts')&&!f.endsWith('.test.ts')).sort();
writeFileSync('cloudflare/module-inventory.json',JSON.stringify({modules:files.map(name=>({name,sha256:createHash('sha256').update(readFileSync(resolve(directory,name))).digest('hex')})),rule:'Same sorted module discovery as upstream api/extra.ts, resolved at build time; no runtime filesystem dependency.'},null,2)+'\n');
await build({entryPoints:['cloudflare/worker.ts'],outfile:'cloudflare/dist/worker.js',bundle:true,format:'esm',platform:'node',target:'es2023',sourcemap:'external',sourcesContent:false,external:['node:*','cloudflare:workers'],plugins:[{name:'native-platform',setup(b){
 b.onResolve({filter:/^node:sqlite$/},()=>({path:resolve('cloudflare/sqlite.ts')}));
 b.onResolve({filter:/^ws$/},()=>({path:resolve('cloudflare/ws.ts')}));
 b.onLoad({filter:/apps\/server\/src\/api\/extra\.ts$/},()=>({loader:'ts',resolveDir:resolve('apps/server/src/api'),contents:'export const extraHandlers: Record<string, any> = {};\n'+files.map(f=>'Object.assign(extraHandlers,(await import('+JSON.stringify('./modules/'+f)+')).handlers??{});').join('\n')}));
}}],define:{'import.meta.dirname':'"/tmp/litpage"'},logLevel:'info'});
console.log('Bundled all '+files.length+' upstream RPC modules in their original sorted order.');
