import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
let base = await readFile(new URL("librechat.yaml", root), "utf8");
const authority = process.env.JIAOJI_MCP_AUTHORITY ?? "host.docker.internal:4000";
if (!/^[a-z\d.-]+:[1-9]\d{0,4}$/i.test(authority)) throw new Error("无效的 MCP 主机和端口");
if (process.env.JIAOJI_INCLUDE_STDIO_MCP !== "1") {
  base = base.replace(
    /\n\x20{2}jiaoji:\n\x20{4}type: stdio\n\x20{4}command: node\n\x20{4}args: \["\/app\/jiaoji\/mcp\.mjs"\]\n\x20{4}timeout: 15000\n/u,
    "\n",
  );
}
const config = base
  .replace("interface:\n", "interface:\n  remoteAgents:\n    use: true\n    create: true\n")
  .replace(
    "mcpServers:\n",
    `mcpSettings:
  allowedAddresses: ["${authority}"]

mcpServers:
  jiaoji-runtime:
    type: streamable-http
    url: "http://${authority}/mcp/test"
    headers:
      Authorization: "Bearer \${MCP_SERVICE_KEY}"
    requestHeaders:
      X-Run-Id: "{{LIBRECHAT_BODY_PARENTMESSAGEID}}"
    timeout: 15000
  jiaoji-event:
    type: streamable-http
    url: "http://${authority}/mcp/event"
    headers:
      Authorization: "Bearer \${MCP_SERVICE_KEY}"
    requestHeaders:
      X-Run-Id: "{{LIBRECHAT_BODY_PARENTMESSAGEID}}"
    timeout: 15000
  jiaoji-activity:
    type: streamable-http
    url: "http://${authority}/mcp/activity"
    headers:
      Authorization: "Bearer \${MCP_SERVICE_KEY}"
    requestHeaders:
      X-Run-Id: "{{LIBRECHAT_BODY_PARENTMESSAGEID}}"
    timeout: 15000
  jiaoji-match:
    type: streamable-http
    url: "http://${authority}/mcp/match"
    headers:
      Authorization: "Bearer \${MCP_SERVICE_KEY}"
    requestHeaders:
      X-Run-Id: "{{LIBRECHAT_BODY_PARENTMESSAGEID}}"
    timeout: 120000
  jiaoji-profile:
    type: streamable-http
    url: "http://${authority}/mcp/profile"
    headers:
      Authorization: "Bearer \${MCP_SERVICE_KEY}"
    requestHeaders:
      X-Run-Id: "{{LIBRECHAT_BODY_PARENTMESSAGEID}}"
    timeout: 20000
  jiaoji-material:
    type: streamable-http
    url: "http://${authority}/mcp/material"
    headers:
      Authorization: "Bearer \${MCP_SERVICE_KEY}"
    requestHeaders:
      X-Run-Id: "{{LIBRECHAT_BODY_PARENTMESSAGEID}}"
    timeout: 60000
  jiaoji-ui:
    type: streamable-http
    url: "http://${authority}/mcp/ui"
    headers:
      Authorization: "Bearer \${MCP_SERVICE_KEY}"
    requestHeaders:
      X-Run-Id: "{{LIBRECHAT_BODY_PARENTMESSAGEID}}"
    timeout: 15000
`,
  );
await mkdir(new URL(".local/", root), { recursive: true });
await writeFile(new URL(".local/runtime.yaml", root), config);
