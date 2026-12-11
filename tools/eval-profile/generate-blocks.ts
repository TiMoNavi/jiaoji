import { readFile, writeFile } from "node:fs/promises";
import { listBlocks, blockFieldRoles } from "../../packages/schema/src/index";

const target = new URL("../../skills/jiaoji-profile-builder/references/blocks.md", import.meta.url);
const sections = [
  "# 积木字典",
  "由共享积木注册表生成。刷新命令见 [评测说明](../../../tools/eval-profile/README.md)。",
  ...listBlocks().map(({ type, label, summary, variants, cardinality }) => {
    const fields = blockFieldRoles(type).map(({ path, role }) => `- \`${path}\` · \`${role}\``);
    return [
      `## ${label} · \`${type}\``,
      summary,
      variants?.length ? "版式 " + variants.map((variant) => `\`${variant}\``).join("、") : "",
      fields.length ? fields.join("\n") : "",
      cardinality === "none" ? "本积木由界面设置，无事实数据。" : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }),
  "示例中先写明作品归属、阶段和本人贡献，再填写能给。没有确认的团队结果或数字保持空缺。见 [工具调用示例](../examples/propose.md)。",
];
const output = sections.join("\n\n") + "\n";
if (process.argv.includes("--check")) {
  const actual = (await readFile(target, "utf8")).replaceAll("\r\n", "\n");
  if (actual !== output) throw new Error("积木字典与共享注册表不一致");
} else {
  await writeFile(target, output);
}
