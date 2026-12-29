import page from "../index.html";
import { createApiProxy } from "./api-proxy.js";
import { createLiveProxy } from "./live-proxy.js";

const log = (line) => console.log(line);
const proxyApi = createApiProxy(undefined, { onLog: log });
const liveProxy = createLiveProxy({ onLog: log });

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 3000,
  routes: {
    "/": page,
    "/api/live": liveProxy.handleUpgrade,
    "/api": proxyApi,
    "/api/*": proxyApi,
  },
  websocket: liveProxy.websocket,
  development: { hmr: true, console: true },
});

console.log(`Canvas prototype: ${server.url}`);
console.log("API requests use the staging tunnel at http://127.0.0.1:4300.");
console.log("Live updates use the staging tunnel at ws://127.0.0.1:4300/api/live.");
console.log("Open this address in your browser. Keep this terminal running; Ctrl+C stops the server.");
