import type * as Schema from "@jiaoji/schema";
import { createHash, randomUUID } from "node:crypto";
import {
  RecordConfig,
  type BlockDescription,
  type BlockKey,
  type RecordData,
  type WindowApproval,
} from "@jiaoji/schema";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import makeExternal from "../src/external";
import type { WindowContext, WindowState } from "../src/external/access";
import { windowApproved } from "../src/external/policy";
import { commitScope } from "../src/records/scope";
import { acceptsUpdates, openingNotice } from "../src/update-notice";
import {
  allowlist,
  approval,
  block,
  config,
  entry,
  kind,
  unavailable,
  values,
} from "./external-fixture";

// 在共享声明边界替换测试用说明，不触碰实际目录或执行任何窗口代码。
const fixture = vi.hoisted(() => ({
  description: undefined as BlockDescription | undefined,
  digest: "",
}));

vi.mock("@jiaoji/schema", async (original) => {
  const schema = await original<typeof Schema>();
  return {
    ...schema,
    blockDefinition(key: BlockKey) {
      return fixture.description?.kind === key ? fixture.description : schema.blockDefinition(key);
    },
    findBlock(key: string) {
      return fixture.description?.kind === key ? fixture.description : schema.findBlock(key);
    },
    windowDigest(key: string) {
      return fixture.description?.kind === key ? fixture.digest : schema.windowDigest(key);
    },
  };
});

beforeEach(() => {
  vi.stubEnv(allowlist, entry);
});
afterEach(() => {
  vi.unstubAllEnvs();
  fixture.description = undefined;
});

function select(description: BlockDescription) {
  fixture.description = description;
  const digest = createHash("sha256").update(JSON.stringify(description)).digest("hex");
  fixture.digest = digest;
  vi.stubEnv(allowlist, `${kind}@${description.version}:${digest}`);
  return { version: description.version, digest };
}

function context(window_approval: WindowApproval = approval, filled = false): WindowContext {
  const userId = randomUUID();
  const activityId = randomUUID();
  const admission = randomUUID();
  const state: WindowState = filled
    ? {
        rows: [{ id: randomUUID(), author: userId, admission, values }],
        sealed: true,
        origin: { activityId, ...window_approval },
      }
    : { rows: [], sealed: false };
  const now = new Date("2037-03-20T03:00:00Z");
  return {
    activityId,
    kindVersion: block.version,
    version: 1,
    open: true,
    config: { window_approval },
    actor: { userId, role: "member", participant: true, onsite: false },
    admissions: new Map([[userId, admission]]),
    now,
    state,
    members: async () => new Map([[userId, "member"]]),
    names: async () => new Map(),
    upstream: {},
    verifyInstance: async () => ({ now, state }),
  };
}

it("只接受窗口固定设置，通用配置不能混入授权项", () => {
  expect(RecordConfig.safeParse(config).success).toBe(false);
  const module = makeExternal(kind);
  expect(module.config.safeParse(config).success).toBe(true);
  expect(module.queries).toBeUndefined();
  expect(module.report).toBeUndefined();
  expect(module.assistantData).toBeUndefined();
  expect(module.attachments).toBeUndefined();
  expect(module.needs).toEqual({});
  expect(module.provides).toEqual([]);
  for (const input of [
    { version: block.version + 1, digest: approval.digest },
    { ...approval, digest: "0".repeat(64) },
    { ...approval, permissions: ["records.read"] },
    { ...approval, kind },
    { ...approval, digest: "*" },
  ])
    expect(module.config.safeParse({ window_approval: input }).success).toBe(false);
  for (const addition of [
    { questions: [] },
    { options: ["红", "蓝"] },
    { image: "stored" },
    { body: "随笔" },
    { capacity: 1 },
    { notify: true },
    { source: "other" },
    { script: "text" },
    { links: {} },
  ])
    expect(module.config.safeParse({ ...config, ...addition }).success).toBe(false);
});

it("平台只接受本种类本版完整指纹，拒绝通配、旧版和近似项", () => {
  expect(windowApproved(kind, config, block.version + 1)).toBe(false);
  expect(windowApproved(kind, config)).toBe(false);
  expect(windowApproved("article", config, block.version)).toBe(false);
  for (const list of [
    undefined,
    "",
    "*",
    kind + "@*",
    kind + "@" + block.version + ":*",
    entry + "1",
    "other_" + entry,
    entry.toUpperCase(),
  ]) {
    vi.stubEnv(allowlist, list);
    expect(windowApproved(kind, config, block.version)).toBe(false);
  }
  vi.stubEnv(allowlist, " other@1:*, " + entry + " ,");
  expect(windowApproved(kind, config, block.version)).toBe(true);
});

it("纯只读窗口也绑定当前实例与入场，但没有动作、历史条目或动态字段", async () => {
  const certificate = select({
    ...block,
    external: { ...block.external!, permissions: ["event.phase", "theme"] },
    collection: { cardinality: "none", visibility: "self", fields: [] },
    actions: {},
  });
  const module = makeExternal(kind);
  const current = context(certificate);
  expect(module.actions).toEqual({});
  const user = current.actor.userId;
  expect(await module.view(current)).toEqual({
    mine: [],
    content: { questions: [] },
    window: certificate,
    can_submit: false,
    can_withdraw: false,
    commit_scope: commitScope(current.activityId, user, current.admissions.get(user)!),
  });
  expect(await module.view(context())).toEqual(unavailable);
  expect(await module.view(context(certificate, true))).toMatchObject({ mine: [] });
});

it("只写未授权回读时主站仅保留本人撤回标识，即便声明成员可见也不给其他记录", async () => {
  const certificate = select({
    ...block,
    external: { ...block.external!, permissions: ["records.write"] },
    collection: { ...block.collection!, visibility: "members" },
  });
  const module = makeExternal(kind);
  const current = context(certificate, true);
  const own = current.state.rows[0]!;
  const other = {
    id: randomUUID(),
    author: randomUUID(),
    admission: randomUUID(),
    values: { note: "下次一起做个纸风车" },
  };
  current.state.rows.push(other);
  current.admissions = new Map([...current.admissions, [other.author, other.admission]]);
  const result = (await module.view(current)) as RecordData;
  expect(result.mine).toStrictEqual([{ id: own.id, mine: true, values: {} }]);
  expect(result.can_withdraw).toBe(true);
  expect(result.items).toBeUndefined();
  const output = JSON.stringify(result);
  for (const text of [values.note, other.values.note, other.id, other.author, other.admission])
    expect(output).not.toContain(text);
});

it("等待复核期间撤回后不返回旧快照，平台中途关闭或核对失败只停此窗口", async () => {
  const module = makeExternal(kind);
  const initial = context(approval, true);
  expect(await module.view(initial)).toMatchObject({ mine: [{ values }] });
  const state = { ...initial.state, rows: [] };
  const { now } = initial;
  initial.verifyInstance = async () => ({ state, now });
  expect(await module.view(initial)).toMatchObject({ mine: [], can_submit: true });
  initial.verifyInstance = async () => {
    throw new Error("入场已变化");
  };
  expect(await module.view(initial)).toEqual(unavailable);
  initial.verifyInstance = async () => {
    vi.stubEnv(allowlist, "");
    return { state, now };
  };
  expect(await module.view(initial)).toEqual(unavailable);
});

it("未核准的视图不请求记录，其他实例的记录和损坏数据不能作为当前值", async () => {
  const module = makeExternal(kind);
  const current = context(approval, true);
  const verifyInstance = vi.fn(current.verifyInstance!);
  for (const mismatch of [
    { activityId: randomUUID() },
    { kindVersion: block.version + 1 },
    { open: false },
    { config: {} },
    { admissions: new Map() },
    { actor: { ...current.actor, purpose: "assistant" as const } },
  ])
    expect(await module.view({ ...current, ...mismatch, verifyInstance })).toEqual(unavailable);
  expect(verifyInstance).not.toHaveBeenCalled();
  expect(await module.view({ ...current, verifyInstance: undefined })).toEqual(unavailable);
  current.state.rows[0]!.values = { note: "demo@example.invalid" };
  expect(await module.view(current)).toEqual(unavailable);
});

it("通知只由主办方开放时发起，重验平台名单、权限和完整指纹", () => {
  const now = new Date();
  const members = new Map([[randomUUID(), "member"]]);
  const candidate = {
    kind,
    kindVersion: block.version,
    open: true,
    config: { ...config, notify: true },
  };
  expect(acceptsUpdates(candidate, now)).toBe(false);
  const certificate = select({
    ...block,
    notifications: ["activity_update"],
    external: {
      ...block.external!,
      permissions: [...block.external!.permissions, "notify.request"],
    },
  });
  expect(acceptsUpdates(candidate, now)).toBe(false);
  const next = { ...candidate, config: { notify: true, window_approval: certificate } };
  expect(acceptsUpdates(next, now)).toBe(true);
  expect(acceptsUpdates({ ...next, config: { ...next.config, notify: false } }, now)).toBe(false);
  expect(openingNotice({ open: true }, next, members, now)).toBeUndefined();
  expect(openingNotice({ open: false }, next, members, now)).toEqual({
    kind: "activity_update",
    recipients: [...members.keys()],
  });
  vi.stubEnv(allowlist, "");
  expect(acceptsUpdates(next, now)).toBe(false);
  expect(openingNotice({ open: false }, next, members, now)).toBeUndefined();
});
