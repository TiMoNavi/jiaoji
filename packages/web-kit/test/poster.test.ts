import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EMPTY_EVENT_INFO } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { Poster, PosterGraphic } from "../src/poster/poster";
import { invitationSource, type PosterProps } from "../src/poster/invitation";
import {
  descriptionFor,
  posterChoices,
  posterModel,
  posterText,
  type PosterSource,
} from "../src/poster/model";
import { verifyPoster } from "../src/poster/poster-dialog";

const target = "https://paper.invalid/e/FOLD23?activity=1&target=2&poster=1#board";
const sample: PosterSource = {
  host: "project",
  values: {
    title: "纸艺互动墙",
    event_title: "周末工坊",
    tagline: "翻起每一片纸",
    summary: "演示折纸模型",
    progress: "已做样机",
    headcount: "创作成员 · 2 人",
    exhibit: "查看作品",
  },
  lists: { gaps: ["纸艺"] },
  credits: [{ name: "林未", work: "画图" }],
  total: 2,
  links: { target },
};

it("活动邀请保留题头、两列信息、票根和未发布提示，背景图仍走原邀请码", () => {
  const info = {
    ...EMPTY_EVENT_INFO,
    title: "纸鸢工坊",
    organizer_name: "河畔",
    location: "二楼",
    capacity: 200,
  };
  const draw = (code: string | null) =>
    renderToStaticMarkup(
      createElement(Poster, {
        id: "test",
        info,
        code,
        url: code ? "https://paper.invalid/e/" + code : null,
        posterId: code ? "background" : undefined,
      }),
    );
  expect(draw(null)).toContain("发布后生成");
  for (const invite of ["QQ2345", "VX2345", "WX2345"])
    expect(draw(invite)).toContain(">" + invite + "</text>");
  const published = draw("FOLD23");
  for (const field of [
    "纸鸢工坊",
    "活动邀请",
    "扫码报名参加",
    "邀请码",
    "限 200 人",
    "二楼",
    "/api/invites/FOLD23/poster/background",
    'viewBox="0 0 360 640"',
  ])
    expect(published).toContain(field);
  expect(published).not.toContain("发布后生成");
});

it("名单海报隐藏普通名额，切回公开或审核时和原版 SVG 完全相同", () => {
  const props: PosterProps = {
    id: "ticket",
    info: { ...EMPTY_EVENT_INFO, title: "竹林纸桥", capacity: 2, fee: "免费" },
    code: "MAP234",
    url: "https://paper.invalid/e/MAP234",
  };
  const draw = (joinPolicy?: PosterProps["joinPolicy"]) =>
    renderToStaticMarkup(createElement(Poster, { ...props, joinPolicy }));
  const original = draw();
  expect(original).toContain("邀请码 · 限 2 人 · 免费");
  expect(draw("roster")).not.toContain("限 2 人");
  expect(invitationSource({ ...props, joinPolicy: "roster" }).values.details).toBe("邀请码 · 免费");
  expect(props.info.capacity).toBe(2);
  expect(draw("open")).toBe(original);
  expect(draw("approval")).toBe(original);
});

it("同一绘制器只印授权成员，隐去联系方式和文字里的外链", () => {
  const source = {
    ...sample,
    credits: [...sample.credits!, { name: "vx:abc567", work: "不应显示" }],
    lists: { gaps: ["绘图", "微信号：paper876", "http://example.invalid"] },
  };
  const output = renderToStaticMarkup(createElement(PosterGraphic, { id: "sheet", source }));
  expect(output).toContain("项目展示");
  expect(output).toContain("画图");
  expect(output).toContain("其他成员");
  expect(output).toContain("已做样机 · 演示折纸模型");
  expect(output).toContain("林未");
  expect(output).toContain('href="/avatars/default-circle.png"');
  expect(output.match(/<image/g)).toHaveLength(1);
  expect(output).not.toMatch(/abc567|不应显示|paper876|example.invalid|>林<\/text>/);
  for (const value of [
    "微信号：p a p er",
    "WX:paper876",
    "QQ号：12345678",
    "手机号：12345678",
    "联系方式：paper876",
    "13 800 00 0000",
    "Ａ＠Ｂ．ｃｏｍ",
    "a\nb @foo.invalid",
    "[CONTACT_PHONE_1]",
  ])
    expect(posterText(value)).toBe("");
});

it("邀请海报明确区分时间待定、手动推进和北京时区的具体时间", () => {
  const sampleTime = {
    ...EMPTY_EVENT_INFO,
    starts_at: "2027-02-11T04:30:00Z",
    ends_at: "2027-02-11T07:00:00Z",
  };
  const render = (flags = {}) =>
    renderToStaticMarkup(
      createElement(Poster, {
        id: "invitation",
        info: { ...sampleTime, ...flags },
        code: "MAP234",
        url: null,
      }),
    );
  expect(render()).toContain("2月11日");
  expect(render()).toContain("2027 · 12:30 – 15:00");
  expect(render({ time_pending: true })).toContain("时间待定");
  expect(render({ time_pending: true })).not.toMatch(/手动|2月11日/);
  expect(render({ untimed: true })).toContain("不设时间");
  expect(render({ untimed: true })).toContain("由主办方手动推进");
  expect(render({ untimed: true })).not.toMatch(/时间待定|2月11日/);
});

it("新说明可复用现有宿主的字段和插画，不能越过宿主取材", () => {
  const original = descriptionFor(sample.host);
  const variant = {
    ...original,
    id: "illustration",
    fields: { ...original.fields, subtitle: "summary" },
  };
  expect(posterModel(sample, variant)).toMatchObject({ subtitle: "演示折纸模型", url: target });
  expect(posterChoices(sample.host)[0]!.id).toBe(sample.host);
  expect(() => descriptionFor(sample.host, "event")).toThrow();
  expect(() => posterModel(sample, descriptionFor("event"))).toThrow();
});

it("成图和下载前再取一次，内容、本人意愿和对象变化或身份失效都不能交付旧图", async () => {
  const task = new AbortController();
  const verify = (latest: PosterSource) =>
    verifyPoster({ source: sample, read: async () => latest }, task.signal);
  await expect(verify(structuredClone(sample))).resolves.toBeUndefined();
  for (const latest of [
    { ...sample, credits: [] },
    { ...sample, revision: "同名但已换人" },
    { ...sample, values: { title: "已改名" } },
    { ...sample, links: { target: target + "x" } },
  ])
    await expect(verify(latest)).rejects.toThrow("重新生成");
  const denied = async () => {
    throw Error("请重新登录");
  };
  await expect(verifyPoster({ source: sample, read: denied }, task.signal)).rejects.toThrow(
    "请重新登录",
  );
  task.abort();
  await expect(verify(sample)).rejects.toThrow();
});
