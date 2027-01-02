/** 从本地临时网关录两人的真实交互，只保存无联系方式的手机画面。 */
import { outputFolder, viewports } from "../capture.mjs";
import { withContactPair, approvedDraft } from "../revision-4/contact-pair.mjs";
import { film } from "./pair-film.mjs";

const folder = await outputFolder(process.argv[2]);
try {
  const approved = await approvedDraft(process.argv[3]);
  await withContactPair(
    viewports.find(({ width }) => width === 390),
    (host, actor, other) => film(host, actor, other, folder, approved),
  );
} catch (error) {
  // 不打印浏览器参数、登录回跳链接或响应正文。
  const site = error.stack?.match(
    /(?:pair-[a-z]+|contact-[a-z]+|draft-probe|dual|sandbox|movie)\.mjs:\d+:\d+/,
  )?.[0];
  const status = error.message?.match(/应返回 \d+，收到 (?:\d+|无状态)/u)?.[0];
  console.error("本机双账号录制未完成", error.name, site ?? "", status ?? "");
  process.exitCode = 1;
}
