import type {E2EConfig} from 'e2e';
import {web} from '@e2e-dev/web';
const endpoint=new URL(process.env.LITPAGE_CF_CDP!);const base=new URL(process.env.LITPAGE_CF_BASE!);
if(endpoint.protocol!=='http:'||endpoint.hostname!=='127.0.0.1'||!endpoint.port)throw Error('Owned agent-browser CDP endpoint required');
if(base.protocol!=='https:'||!['litpage-cf.intra.easyrentbali.com','litpage-cf.vonzbern.workers.dev'].includes(base.hostname))throw Error('Dedicated native host required');
export default {tests:['native.e2e.ts'],output:'.e2e/litpage-cf',workers:1,retries:0,cache:'off',timeout:520000,targets:[{name:'litpage-cf',engine:web({connect:{cdpEndpoint:()=>endpoint.origin}}),app:{url:base.origin,environment:'staging'}}]} satisfies E2EConfig;
