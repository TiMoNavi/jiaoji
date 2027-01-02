/** 使用与对话进程相同的本地授权函数，避免为联调再开一个内部写入口。 */
import { tsImport } from "tsx/esm/api";
import { serviceAddresses } from "../service-hosts.mjs";
import { ports, logins, tokens } from "./config.mjs";

export async function queryAssistant(method, input) {
  const { createDialogueServices } = await tsImport(
    "../../services/agent/src/compose.ts",
    import.meta.url,
  );
  const { createDb } = await tsImport("../../packages/db/src/index.ts", import.meta.url);
  const urls = serviceAddresses("agent", ports);
  const { client, db } = createDb(logins.agent.url);
  try {
    const { assistant } = createDialogueServices({
      db,
      eventUrl: urls.EVENT_SERVICE_URL,
      profileUrl: urls.PROFILE_SERVICE_URL,
      matchUrl: urls.MATCH_SERVICE_URL,
      toolUrls: urls.TOOL_SERVICE_URLS.split(","),
      token: "agent." + tokens.agent,
    });
    return await assistant.api[method](input);
  } finally {
    await client.end({ timeout: 3 });
  }
}
