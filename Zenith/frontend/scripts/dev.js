import page from "../index.html";
import { createApiProxy } from "./api-proxy.js";

const proxyApi = createApiProxy(undefined, { onLog: (line) => console.log(line) });

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 3000,
  routes: {
    "/": page,
    "/api": proxyApi,
    "/api/*": proxyApi,
  },
  development: { hmr: true, console: true },
});

console.log(`Canvas prototype: ${server.url}`);
console.log("API requests use the staging tunnel at http://127.0.0.1:4300.");
console.log("Open this address in your browser. Keep this terminal running; Ctrl+C stops the server.");
