import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { VERSION, service } from "../../../packages/protocol/src/wire.js";
import { Client } from "../../gateway/src/client.js";
import { addKnowledge, instructions } from "./knowledge.js";
import { addTools } from "./tools.js";

const bridge = new Client();
const handle = serveStdio(() => {
  const server = new McpServer(
    { name: service, version: VERSION },
    { instructions },
  );
  addTools(server, bridge);
  addKnowledge(server, bridge);
  return server;
});
process.stdin.once("end", () => bridge.close());
for (const event of ["SIGTERM", "SIGINT"] as const)
  process.once(event, () => {
    bridge.close();
    void handle.close();
  });
