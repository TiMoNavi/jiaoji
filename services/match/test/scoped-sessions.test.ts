import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { emptySession } from "../src/service/sessions";
import { check, keys, legacy, redis, sample, store } from "./fixtures/scoped-sessions";

check("没有本场绑定的旧会话不再载入，首次写入后不同实例能继续读改写", async () => {
  const first = store(),
    other = store();
  const { key, record, dataKey } = sample();
  const old = await legacy(key);
  const state = await first.get(key);
  expect(state).toEqual(emptySession());
  const initial = record();
  Object.assign(state, initial);
  await first.set(key, state);
  const loaded = await other.get(key);
  expect(loaded).toEqual(initial);
  loaded.hints.push("想找能帮忙安排展位的人");
  await other.set(key, loaded);
  loaded.hints.push("想认识做木工的人");
  await other.set(key, loaded);
  expect(await first.get(key)).toEqual(loaded);
  expect(await redis.ttl(old)).toBeGreaterThan(0);
  expect(await redis.pttl(dataKey)).toBeLessThanOrEqual(86_400_000);
  for (const name of await keys()) expect(await redis.pttl(name), name).toBeGreaterThan(0);
});

check("场次与时段版本必须明确，已绑定的会话不能搬到别的活动", async () => {
  const { key, record } = sample();
  const sessions = store();
  await expect(sessions.set(key, emptySession())).rejects.toThrow("活动");
  await expect(sessions.set(key, { ...record(), phaseVersion: undefined })).rejects.toThrow("活动");
  const a = record();
  await sessions.set(key, a);
  const current = await sessions.get(key);
  current.eventId = randomUUID();
  await expect(sessions.set(key, current)).rejects.toThrow("会话");
  expect(await sessions.get(key)).toEqual(a);
});

check("其他人即使知道对话编号也不能读，跨键保存同一对象被拒", async () => {
  const { key, record } = sample();
  const other = randomUUID() + ":" + key.split(":")[1];
  const sessions = store();
  await sessions.set(key, record());
  const loaded = await sessions.get(key);
  expect(await sessions.get(other)).toEqual(emptySession());
  await expect(sessions.set(other, loaded)).rejects.toThrow("会话");
  expect(await sessions.get(other)).toEqual(emptySession());
});

check("一次并发写只能确认一次，迟到的反馈不覆盖后来的状态", async () => {
  const { key, record } = sample();
  const first = store(),
    second = store();
  await first.set(key, record());
  const earlier = await first.get(key),
    later = await second.get(key);
  earlier.hints.push("过期候选");
  later.hints.push("有效候选");
  await second.set(key, later);
  await expect(first.set(key, earlier)).rejects.toThrow("会话");
  expect(await first.get(key)).toEqual(later);
});

check("资料来源与联系方式不写入简卡的会话缓存，旧的自述后门不恢复", async () => {
  const { key, record, target, dataKey } = sample();
  const sessions = store();
  const hidden = "虚构个人介绍，不能进缓存";
  const entry = record();
  Object.assign(entry, {
    asker: { userId: randomUUID(), eventId: entry.eventId, facts: [], forbidden: hidden },
    drafts: [{ id: randomUUID(), person: target, note: "联系 paper-fold@example.invalid" }],
    briefs: {
      [target]: {
        angle: "同好",
        reason: "你们都喜欢折纸",
        private_note: hidden,
        contact: hidden,
        page: { title: hidden },
      },
    },
    private_need: hidden,
  });
  await sessions.set(key, entry);
  const loaded = await sessions.get(key);
  const raw = await redis.hget(dataKey, "data");
  expect(raw).toContain("同好");
  expect(raw).not.toContain(hidden);
  expect(raw).not.toContain("paper-fold@example.invalid");
  expect(loaded.asker).toBeUndefined();
  expect(loaded.briefs[target]).toEqual({ angle: "同好", reason: "你们都喜欢折纸" });
});

check("连续写入不能将已有会话续期超过首次写入起 24 小时", async () => {
  const { key, record, dataKey } = sample();
  const sessions = store();
  await sessions.set(key, record());
  await redis.pexpire(dataKey, 5000);
  const state = await sessions.get(key);
  await sessions.set(key, state);
  const remaining = await redis.pttl(dataKey);
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThanOrEqual(5000);
});

check("键格式不合法时不访问其他命名空间", async () => {
  const sessions = store();
  const { key, viewer, record } = sample();
  for (const invalid of ["*", viewer + ":", key + ":third", key + "*", viewer + ":bad"]) {
    await expect(sessions.get(invalid)).rejects.toThrow("会话");
    await expect(sessions.set(invalid, record())).rejects.toThrow("会话");
  }
  await expect(sessions.eraseUser("*")).rejects.toThrow();
  await expect(sessions.eraseEvent("*")).rejects.toThrow();
  expect(await keys()).toHaveLength(0);
});
check("已建立的空对话也不能更换时段、入场编号、本人发布版或授权", async () => {
  const { key, record } = sample();
  const sessions = store();
  const original = { ...record(), seen: [], viewerConsentRevision: randomUUID() };
  await sessions.set(key, original);
  for (const change of [
    { phaseId: "team" },
    { phaseVersion: 4 },
    { admissionId: randomUUID() },
    { viewerPublication: 5 },
    { viewerConsentRevision: randomUUID() },
    { viewerConsentRevision: undefined },
  ]) {
    const stale = await sessions.get(key);
    Object.assign(stale, change);
    await expect(sessions.set(key, stale)).rejects.toThrow("会话");
    expect(await sessions.get(key)).toEqual(original);
  }
});

check("语境按推荐编号保留，旧对话证据复查不携带联系方式", async () => {
  const { key, record } = sample();
  const sessions = store();
  const recommendationId = randomUUID();
  const revision = new Date().toISOString();
  const questions = { [recommendationId]: "找懂造纸的同伴，联系 paper-fold@example.invalid" };
  await sessions.set(key, {
    ...record(),
    viewerConsentRevision: revision,
    recommendationIntents: questions,
  });
  const restored = await sessions.get(key);
  expect(restored.viewerConsentRevision).toBe(revision);
  expect(restored.recommendationIntents?.[recommendationId]).toContain("找懂造纸的同伴");
  expect(restored.recommendationIntents?.[recommendationId]).not.toContain("example.invalid");
});

check("时段编号与授权版本保留原值，相同数字写到对话正文会被遮蔽", async () => {
  const { key, record } = sample();
  const sessions = store();
  const digits = "19000000000";
  const phaseId = "phase_" + digits;
  const viewerConsentRevision = "rev_" + digits;
  await sessions.set(key, { ...record(), phaseId, viewerConsentRevision, hints: [digits] });
  const state = await sessions.get(key);
  expect(state.phaseId).toBe(phaseId);
  expect(state.viewerConsentRevision).toBe(viewerConsentRevision);
  expect(state.hints.join()).not.toContain(digits);
  await sessions.set(key, state);
});
