// The Workers entry point owns upgrades. Node's attach() is never invoked here.
export class WebSocketServer { constructor(_options: any) { throw Error('Use native Workers WebSocket upgrade'); } }
export type WebSocket = any;
