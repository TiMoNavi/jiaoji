/** 从本地临时网关录两人的真实交互，只保存无联系方式的手机画面。 */
import { readFile } from "node:fs/promises";
import { outputFolder } from "../capture.mjs";
import { withPair } from "./pair-stage.mjs";
import { checkReplay, film } from "./pair-film.mjs";

const folder = await outputFolder(process.argv[2]);
try {
  const approved = checkReplay(JSON.parse(await readFile(process.argv[3], "utf8")));
  await withPair(390, (host, actor, other) => film(host, actor, other, folder, approved));
} catch (error) {
  // 不打印浏览器参数、登录回跳链接或响应正文。
  const site = error.stack?.match(/(?:pair-[a-z]+|dual|sandbox|movie)\.mjs:\d+:\d+/)?.[0];
  const status = error.message?.match(/应返回 \d+，收到 (?:\d+|无状态)/u)?.[0];
  console.error("本机双账号录制未完成", error.name, site ?? "", status ?? "");
  process.exitCode = 1;
}
