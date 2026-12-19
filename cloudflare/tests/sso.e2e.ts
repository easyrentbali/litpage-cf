import {test} from '@e2e-dev/web';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
for(const role of ['member','admin','external','service']) test('Litpage Authentik '+role+' boundary',async()=>{
 const source=process.env.LITPAGE_CF_SOURCE!;assert.match(source,/^[a-f0-9]{40}$/);
 const out=execFileSync('python3',[fileURLToPath(new URL('./sso_hosted.py',import.meta.url)),'--source',source,'--role',role,'--session','litpage-sso-'+role+'-20261220'],{encoding:'utf8',timeout:180000});
 const receipt=JSON.parse(out.trim().split('\n').at(-1)!);assert.equal(receipt.passed,true);assert.equal(receipt.source,source);
});
