/**
 * 页面选用规则的检查器。
 *
 * 为什么有它：原型（prototypes/profile-module-selection.md）把“AI 拼页面”的规则写成了八条文字，
 * 靠模型自觉遵守；有几条互相打架（“无法判断是否重复就交给用户选择”没说怎么判断），
 * 有几条和已定的决定冲突（页面上的“这场想认识”，见 D22：想找谁交给找人模块）。
 * 这里把能机器判断的规则写成代码：给一份已经按访问者裁剪过的 profileData，返回逐条违规，
 * 每条带规则编号、涉及的积木和事实，以及“建议保留哪一条”。服务端写入前、编辑器、实验台预览都能用同一个函数。
 *
 * 检查的是“这位访问者实际会看到的页面”（buildPageModel 之后），不是存储里的全部事实：
 * 草稿、撤回、被裁剪掉的事实不算重复。
 *
 * 不在这里检查的（交给别处）：事实本身合不合格（schema）、一个积木最多几条（schema 的 maxFacts）、
 * 受众和 AI 用途（policy）、事实的出处与 quote（画像服务）。
 */
import type { ProfileData } from "@jiaoji/schema";
import { buildPageModel, type PageModel, type Section } from "./model";
import { checkDuplicateText, checkDuplicateMedia } from "./composition/duplicates";
import {
  resolveComposition,
  type CompositionConfig,
  type CompositionIssue,
  type CompositionOptions,
  type ReportIssue,
} from "./composition/settings";
export { normalize, similar } from "./composition/duplicates";
export {
  DEFAULT_COMPOSITION,
  MAX_SECTIONS,
  resolveComposition,
  type CompositionConfig,
  type CompositionIssue,
  type CompositionOptions,
  type RuleId,
} from "./composition/settings";

function checkStructure(sections: Section[], config: CompositionConfig, report: ReportIssue) {
  const repeatable = new Set(config.repeatable);
  // 1. cover 必须存在
  if (!sections.some((s) => s.node.type === "cover")) {
    report({
      rule: "cover-required",
      severity: "error",
      message: "页面没有封面（cover）",
      blockIds: [],
      factIds: [],
    });
  }

  // 2. 同一个语义槽位只放一份
  const byType = new Map<string, Section[]>();
  for (const s of sections) byType.set(s.node.type, [...(byType.get(s.node.type) ?? []), s]);
  for (const [type, list] of byType) {
    if (list.length > 1 && !repeatable.has(type)) {
      report({
        rule: "slot-once",
        severity: "error",
        message: `“${list[0]!.title}”（${type}）在一页里出现了 ${list.length} 次，同一个槽位只放一份`,
        blockIds: list.map((s) => s.node.id),
        factIds: list.flatMap((s) => s.facts.map((f) => f.id)),
      });
    }
  }
}

function checkFactReuse(sections: Section[], report: ReportIssue) {
  // 3. 同一条事实只在一个地方展示
  const shown = new Map<string, Section[]>();
  for (const s of sections)
    for (const f of s.facts) shown.set(f.id, [...(shown.get(f.id) ?? []), s]);
  for (const [id, list] of shown) {
    if (list.length > 1) {
      report({
        rule: "fact-once",
        severity: "error",
        message: `同一条事实（${id}）出现在 ${list.length} 个栏目里`,
        blockIds: list.map((s) => s.node.id),
        factIds: [id],
        keep: id,
      });
    }
  }
}

function checkStats(sections: Section[], report: ReportIssue) {
  // 6. 数字必须写口径
  for (const s of sections) {
    if (s.node.type !== "stats") continue;
    const bad = s.facts.filter((f) => !(f.data as { basis?: string }).basis);
    if (bad.length) {
      report({
        rule: "stat-basis",
        severity: "error",
        message: `${bad.length} 个数字没有写口径（时间范围、统计范围），口径不明的数字不写`,
        blockIds: [s.node.id],
        factIds: bad.map((f) => f.id),
      });
    }
  }
}

function checkLength(sections: Section[], config: CompositionConfig, report: ReportIssue) {
  const wordBlocks = new Set(config.wordBlocks);
  // 7. 词块：不足 3 个词会退成标签行（页面不会坏，但提示一下）
  for (const s of sections) {
    const cloudy = wordBlocks.has(s.node.type);
    if (cloudy && s.facts.length < config.cloudMin) {
      report({
        rule: "cloud-size",
        severity: "warn",
        message: `“${s.title}”只有 ${s.facts.length} 个词，不足 ${config.cloudMin} 个，页面上会显示成一行标签而不是词块`,
        blockIds: [s.node.id],
        factIds: s.facts.map((f) => f.id),
      });
    }
  }

  // 8. 页面长度
  if (sections.length > config.maxSections) {
    report({
      rule: "page-length",
      severity: "warn",
      message: `页面有 ${sections.length} 个栏目（超过 ${config.maxSections}），建议收一收：把最想让人看的放前面，其余隐藏`,
      blockIds: sections.slice(config.maxSections).map((s) => s.node.id),
      factIds: [],
    });
  }
}

export function checkComposition(
  profile: ProfileData,
  model: PageModel = buildPageModel(profile),
  options: CompositionOptions = {},
): CompositionIssue[] {
  const config = resolveComposition(options);
  const issues: CompositionIssue[] = [];
  const report: ReportIssue = (issue) => {
    const rule = config.rules[issue.rule];
    if (rule?.enabled === false) return;
    issues.push(rule?.severity ? { ...issue, severity: rule.severity } : issue);
  };
  const { sections } = model;
  checkStructure(sections, config, report);
  checkFactReuse(sections, report);
  const entries = sections.flatMap((section) => section.facts.map((fact) => ({ section, fact })));
  checkDuplicateText(entries, config, report);
  checkDuplicateMedia(entries, report);
  checkStats(sections, report);
  checkLength(sections, config, report);
  return issues;
}
