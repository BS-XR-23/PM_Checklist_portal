// Runs the in-browser model off the page's main thread, so the page stays
// usable while it loads and writes. Started by use-web-llm.tsx, only when a PM runs an AI draft.
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => handler.onmessage(msg);
