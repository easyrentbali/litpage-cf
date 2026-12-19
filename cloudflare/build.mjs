import { build } from 'esbuild';
import { resolve } from 'node:path';
await build({entryPoints:['cloudflare/worker.ts'],outfile:'cloudflare/dist/worker.js',bundle:true,format:'esm',platform:'node',target:'es2023',sourcemap:'external',sourcesContent:false,external:['node:*','cloudflare:workers'],plugins:[{name:'native-platform',setup(b){
 b.onResolve({filter:/^node:sqlite$/},()=>({path:resolve('cloudflare/sqlite.ts')}));
 b.onResolve({filter:/^ws$/},()=>({path:resolve('cloudflare/ws.ts')}));
}}],define:{'import.meta.dirname':'"/tmp/litpage"'},logLevel:'info'});
