import { api } from "@jiaoji/api-client";
import { draftPath } from "../draft-path";
import type { Audience, ProfileFact, AiUse } from "@jiaoji/schema";
import type { DraftView } from "../use-draft";

export const labels: Record<string, string> = {
  headline: "一句话介绍",
  motto: "座右铭",
  greeting: "问候",
  intro: "自我介绍",
  title: "标题",
  note: "简述",
  name: "名称",
  period: "时间",
  location: "地点",
  resources: "可以提供的帮助",
  description: "详细说明",
  position: "我的角色",
  label: "项目名",
  value: "内容",
  text: "正文",
  lead: "导语",
  caption: "照片说明",
  href: "链接",
  markdown: "正文",
  tags: "标签",
  paragraphs: "段落",
  stack: "技术栈",
  topics: "话题",
};

export const options: Record<string, Record<string, string>> = {
  contribution: {
    individual: "独立完成",
    lead: "主导",
    core: "核心成员",
    member: "参与",
    contributor: "部分贡献",
  },
  stage: { idea: "想法", prototype: "原型", beta: "试用", launched: "已上线", archived: "已归档" },
};

export function initialFields(fact: ProfileFact) {
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(fact.data)) {
    if (!Object.hasOwn(labels, key) && !Object.hasOwn(options, key)) continue;
    if (typeof value === "string") fields[key] = value;
    else if (Array.isArray(value) && value.every((x) => typeof x === "string"))
      fields[key] = value.join("\n");
  }
  if (fact.block === "experience" || fact.block === "projects") fields.contribution ??= "";
  if (fact.block === "featured" || fact.block === "projects") fields.stage ??= "";
  if (fact.block === "featured") fields.position ??= "";
  if (!Object.values(fields).includes(fact.text)) fields.summary = fact.text;
  return fields;
}

export type EntryEdits = { fields: Record<string, string>; audience: Audience; aiUse: AiUse[] };

export function factPatch(fact: ProfileFact, edit: EntryEdits) {
  const original = initialFields(fact);
  const data: Record<string, unknown> = {};
  let text = edit.fields.summary?.trim();
  for (const [key, value] of Object.entries(edit.fields)) {
    if (key === "summary" || !Object.hasOwn(original, key) || original[key] === value) continue;
    const before = fact.data[key];
    if (original[key] === fact.text && text === undefined) text = value.trim();
    data[key] = Array.isArray(before)
      ? value
          .split("\n")
          .map((part) => part.trim())
          .filter(Boolean)
      : value.trim();
  }
  if (text === "") throw new Error("请先填写内容，或返回后移除这条。");
  const changed = Object.keys(data).length > 0 || (!!text && text !== fact.text);
  const { audience, aiUse } = edit;
  return { audience, aiUse, ...(changed ? { text: text ?? fact.text, data } : {}) };
}

export async function decideFact(id: string, keep: boolean, eventId?: string) {
  const path = draftPath(keep ? "facts/confirm" : "facts/reject", eventId);
  return api<DraftView>(path, "POST", { facts: [id] }, AbortSignal.timeout(15000));
}

export async function saveFact(fact: ProfileFact, edit: EntryEdits, eventId?: string) {
  return api<DraftView>(
    draftPath("facts/" + encodeURIComponent(fact.id), eventId),
    "PATCH",
    factPatch(fact, edit),
    AbortSignal.timeout(15000),
  );
}
