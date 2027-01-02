import { findDraft } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { verifyCreation } from "../src/creation-draft/verify";

const event = findDraft("event")!;
const title = "纸桥工坊";
const idea = "想分享纸桥的折法";

it("原话没提到的职业和背书不能用简介或多个标签带入", () => {
  const result = verifyCreation(event, idea, {
    title,
    description: "分享周工程师的折法",
    keywords: ["折纸", "星河科技大力支持"],
  });
  expect(result?.fields).toEqual([{ key: "title", value: title, origin: "ai" }]);
});

it.each([
  "纸桥分享人 马小桥",
  "纸桥分享人·马小桥",
  "纸桥分享人—马小桥",
  "纸桥分享人马小桥",
  "分享人 马小桥",
  "分·享人-马小桥",
  "纸桥讲解人马小桥",
  "讲解人·文小河",
  "纸桥讲解者林小河",
  "纸桥讲解员林小河",
])("不能把“%s”写成未经确认的署名", (name) => {
  for (const id of ["event", "team", "project"]) {
    expect(verifyCreation(findDraft(id)!, idea, { title: name, name }), id).toBeUndefined();
  }
  const result = verifyCreation(event, idea, { title, keywords: ["手工", name] });
  expect(result?.fields).toEqual([{ key: "title", value: title, origin: "ai" }]);
});

it("本人完整说出的署名保留分隔符和原话标记", () => {
  const name = "纸桥分享人 马小桥";
  const result = verifyCreation(event, name + "。", { title: name, keywords: name });
  expect(result?.fields).toEqual([
    { key: "title", value: name, origin: "said", quote: name },
    { key: "keywords", value: name, origin: "said", quote: name },
  ]);
});

it.each([
  "分享人像摄影",
  "分享人机交互",
  "分享人工智能",
  "讲解人像摄影",
  "讲解人机交互",
  "讲解人工智能",
  "分享人际沟通",
  "分享人力资源",
  "分享人体速写",
  "分享人文地理",
  "分享人物速写",
  "分享人生故事",
  "分享人类学",
])("主题“%s”没有指定讲者", (subject) => {
  const result = verifyCreation(event, idea, {
    title: subject,
    description: "一起" + subject,
    keywords: [subject, "交流"],
  });
  expect(result?.fields.map((field) => field.value)).toEqual([
    subject,
    "一起" + subject,
    subject + "、交流",
  ]);
});

it.each([
  "不再用纸桥工坊。",
  "还没确认是否叫纸桥工坊。",
  "纸桥工坊暂未确定。",
  "纸桥工坊尚待敲定。",
  "纸桥工坊，还需要确认。",
  "暂缓举办纸桥工坊。",
  "考虑叫纸桥工坊，待确认。",
  "纸桥工坊，还没决定。",
  "尚未敲定，纸桥工坊。",
  "如果场地足够才办纸桥工坊。",
  "如果场地足够，就办纸桥工坊。",
  "纸桥工坊？",
  "暂 不 用 纸 桥\n工 坊。",
  "取消纸桥工坊。",
  "纸桥工坊，取消了。",
  "纸桥工坊，已经取消。",
  "纸桥工坊，不用了。",
  "纸桥工坊，先别用。",
  "纸桥工坊，这个名字先别用。",
  "纸桥工坊，这个名字先别采用。",
  "纸桥工坊，这个名字先别使用。",
  "纸桥工坊，这个名字不能用。",
  "纸桥工坊，这个名字禁止使用。",
  "纸桥工坊，这个名字是备选。",
  "纸桥工坊，不能采用。",
  "纸桥工坊，禁止使用。",
  "纸桥工坊，还是候选。",
  "纸桥工坊，暂不考虑采用。",
  "纸桥工坊，活动名称待定。",
  "纸桥工坊，活动名禁止使用。",
  "纸桥工坊，这个活动名不能用。",
  "纸桥工坊，项目名先别用。",
  "纸桥工坊，队名未定。",
  "纸桥工坊，团队名是备选。",
  "纸桥工坊，这个活动不办了。",
  "纸桥工坊，名称待定。",
  "纸桥工坊，不要用了。",
  "纸桥工坊，不办了。",
  "纸桥工坊，这个标题我还没想好。",
  "这个名称尚未确定，纸桥工坊。",
])("名称和任一标签都不能从“%s”截出肯定说法", (source) => {
  for (const id of ["event", "team", "project"]) {
    expect(verifyCreation(findDraft(id)!, source, { title, name: title }), id).toBeUndefined();
  }
  for (const keywords of [title, ["手工", title], "手工，纸桥·工坊", "纸桥工坊,手工"]) {
    const result = verifyCreation(event, source, { title: "折纸夜", keywords });
    expect(result?.fields).toEqual([{ key: "title", value: "折纸夜", origin: "ai" }]);
  }
});

it.each(["未来工坊", "不倒翁", "无限可能"])("名称“%s”本身的字样不算未定条件", (name) => {
  const result = verifyCreation(event, `想办${name}。`, { title: name, keywords: ["手作", name] });
  expect(result?.fields.map((field) => field.value)).toEqual([name, "手作、" + name]);
});

it.each([
  "想办一次纸桥工坊。还没确认讲者。",
  "想办一次纸桥工坊，不需要报名。",
  "纸桥工坊，取消了报名。",
  "纸桥工坊，先别用胶水。",
  "纸桥工坊，讲者名字未定。",
  "活动就叫纸桥工坊，讲者尚未确定。",
  "纸桥工坊，讲者名字未确定。",
  "场地尚未确定，活动就叫纸桥工坊。",
  "纸桥工坊，实验设备无法使用。",
  "纸桥工坊，讲者不再采用。",
  "纸桥工坊，课件禁止使用。",
  "纸桥工坊，这个名字没问题。",
  "纸桥工坊，这个名字不用改。",
  "纸桥工坊，这个名字不变。",
  "纸桥工坊，主题是未来工坊。",
  "纸桥工坊，禁止使用明火。",
  "纸桥工坊，这个名字不需要改动。",
  "纸桥工坊，不要用课件。",
  "还不确定讲者，想办纸桥工坊。",
])("其他事没确认时，仍允许从口述中取普通名称和标签 %s", (source) => {
  const result = verifyCreation(event, source, { title, keywords: [title, "手作"] });
  expect(result?.fields).toEqual([
    { key: "title", value: title, origin: "ai" },
    { key: "keywords", value: "纸桥工坊、手作", origin: "ai" },
  ]);
});

it("本人明确写下的完整标题和关键词优先于建议", () => {
  const keywords = "纸桥、星河科技大力支持";
  const name = "星河科技联合策划";
  const source = `活动名：${name}。关键词：${keywords}。`;
  const result = verifyCreation(event, source, { title: name, keywords });
  expect(result?.fields).toEqual([
    { key: "title", value: name, quote: name, origin: "said" },
    { key: "keywords", value: keywords, quote: keywords, origin: "said" },
  ]);
});
