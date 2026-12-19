import {test} from '@e2e-dev/web';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('native Litpage: login, preserved data/files, editor, database views, live updates, upload/export and AI',async()=>{
 const source=process.env.LITPAGE_CF_SOURCE!;assert.match(source,/^[a-f0-9]{40}$/);
 const result=execFileSync('python3',[fileURLToPath(new URL('./hosted.py',import.meta.url)),'--source',source,'--base',process.env.LITPAGE_CF_BASE!,'--state',process.env.LITPAGE_CF_STATE!,'--session',process.env.LITPAGE_CF_UI_SESSION!,'--ai'],{encoding:'utf8',timeout:480000});
 const receipt=JSON.parse(result.trim().split('\n').at(-1)!);assert.equal(receipt.passed,true);assert.equal(receipt.source,source);assert.equal(receipt.cases.length,14);
});
