import { expect, it } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import type { RosterMethod } from "@jiaoji/schema";
import { resourceReader } from "../src/manage/resources";
import { rosterMethods } from "../src/roster-data";

type Sample = { methods: RosterMethod[] };
type Result = { data?: Sample; error?: string; loading?: boolean };
type Request = {
  resolve: (data: Sample) => void;
  reject: (error: unknown) => void;
  signal: AbortSignal;
};

function roster() {
  const sent: Request[] = [];
  let current: Result = {};
  const read = (signal: AbortSignal) =>
    new Promise<Sample>((resolve, reject) => sent.push({ resolve, reject, signal }));
  const reader = resourceReader(read, (result) => {
    current = typeof result === "function" ? result(current) : result;
  });
  const methods = (chosen?: RosterMethod[]) => rosterMethods(current.data ?? null, chosen);
  return { ...reader, sent, methods, snapshot: () => current };
}

it("首次 ready 抢在名单之前只排一次补读，服务端核验方式生效，未保存的手动选择优先", async () => {
  const state = roster();
  const first = state.load();
  await state.refresh();
  expect(state.sent).toHaveLength(1);
  state.sent[0]!.resolve({ methods: ["student_code"] });
  await first;
  expect(state.methods()).toEqual(["student_code"]);
  expect(state.sent).toHaveLength(2);
  state.sent[1]!.resolve({ methods: ["email"] });
  await Promise.resolve();
  expect(state.methods(["student"])).toEqual(["student"]);
  expect(state.methods([])).toEqual([]);
  expect(state.methods()).toEqual(["email"]);
});

it("持续报名时完成一批显示一批，每次在途仅追加一次重读", async () => {
  const state = roster();
  void state.load();
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 5; j++) void state.refresh();
    expect(state.sent).toHaveLength(i + 1);
    const methods: RosterMethod[] = i % 2 ? ["student_code"] : ["link"];
    state.sent[i]!.resolve({ methods });
    await Promise.resolve();
    expect(state.methods()).toEqual(methods);
    expect(state.sent).toHaveLength(i + 2);
  }
  state.stop();
  expect(state.sent.at(-1)?.signal.aborted).toBe(true);
});

it("本地保存中止旧读，仍接住排队的异地更新，后到的旧结果不能覆盖", async () => {
  const state = roster();
  const old = state.load();
  await state.refresh();
  state.replace({ methods: ["student_code"] });
  expect(state.methods()).toEqual(["student_code"]);
  expect(state.sent[0]!.signal.aborted).toBe(true);
  expect(state.sent).toHaveLength(2);
  state.sent[1]!.resolve({ methods: ["email"] });
  await Promise.resolve();
  state.sent[0]!.resolve({ methods: ["phone"] });
  await old;
  expect(state.methods()).toEqual(["email"]);
});

it("暂时失败保留名单，补读成功清除读取错误，撤权清空，退出后不再接收迟到结果", async () => {
  const state = roster();
  state.replace({ methods: ["student"] });
  const failed = state.refresh();
  state.sent[0]!.reject(new Error("暂时断开"));
  await failed;
  expect(state.snapshot().error).toBe("暂时断开");
  expect(state.methods()).toEqual(["student"]);
  const recovered = state.refresh();
  state.sent[1]!.resolve({ methods: ["student_code"] });
  await recovered;
  expect(state.snapshot().error).toBeUndefined();
  const revoked = state.refresh();
  state.sent[2]!.reject(new ApiFailure("forbidden", "已撤权"));
  await revoked;
  expect(state.snapshot().data).toBeUndefined();
  const final = state.load();
  state.stop();
  state.sent[3]!.resolve({ methods: ["phone"] });
  await final;
  expect(state.snapshot().data).toBeUndefined();
});
