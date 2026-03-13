import { spawn } from "node:child_process";

const p = spawn("node", ["src/server.js"], { stdio: ["pipe", "pipe", "inherit"] });

const init = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "smoke", version: "0.1.0" }
  }
};

const listTools = {
  jsonrpc: "2.0",
  id: 2,
  method: "tools/list",
  params: {}
};

p.stdin.write(JSON.stringify(init) + "\n");
setTimeout(() => p.stdin.write(JSON.stringify(listTools) + "\n"), 200);
setTimeout(() => {
  p.kill("SIGTERM");
  console.log("smoke done");
}, 1200);

p.stdout.on("data", (d) => process.stdout.write(d.toString()));
