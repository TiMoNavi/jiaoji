/** 报名题只走 /roster/form。草稿、已交答案、预填建议和入场是四件事。 */
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { changeMember, check, draft, join, member, publish, send } from "./registration-client.mjs";

const question = { required: true, active: true };
const questions = [
  { ...question, id: "badge", kind: "short_text", label: "胸牌称呼", prefill_field: "name" },
  {
    ...question,
    id: "session",
    kind: "single_choice",
    label: "选择工坊",
    options: [
      { id: "fold", label: "折页" },
      { id: "bind", label: "装订" },
    ],
  },
  {
    ...question,
    id: "materials",
    kind: "multiple_choice",
    label: "需要的材料",
    options: [
      { id: "ink", label: "油墨" },
      { id: "paper", label: "纸张" },
    ],
  },
];
const additional = { ...question, id: "tool", kind: "short_text", label: "要借的工具" };
const expanded = [...questions, additional];

export function answers(name = "纸艺来宾") {
  return [
    { question_id: "badge", value: name },
    { question_id: "session", value: "fold" },
    { question_id: "materials", value: ["paper", "ink"] },
  ];
}

const formPath = (event) => event.path + "/roster/form";
const draftPath = (event) => formPath(event) + "/mine/draft";
export const submittedPath = (event) => formPath(event) + "/answers";

export async function configure(event, version = 0, items = questions, enabled = true) {
  const { form } = await send(event.host, formPath(event), "PUT", 200, {
    version,
    enabled,
    questions: items,
  });
  check(form.event_id === event.id && form.version === version + 1, "报名表版本或所属活动不符");
  check(form.enabled === enabled && isDeepStrictEqual(form.questions, items), "报名题保存不完整");
}

export function mine(event, person, version) {
  const history = version ? "?version=" + version : "";
  return send(person, formPath(event) + "/mine" + history, "GET", 200, undefined, event.code);
}

export function submit(event, person, input, status = 200) {
  return send(person, formPath(event) + "/mine/submit", "POST", status, input, event.code);
}

function response(version = 1, entries = answers()) {
  return { version, answers: entries, submission_id: randomUUID() };
}

export async function confirmSuggestion(event, person, name) {
  const view = await mine(event, person);
  const suggested = [{ question_id: "badge", value: name }];
  check(view.enabled && !view.complete && !view.sheet, "核验不应自动交卷");
  check(isDeepStrictEqual(view.prefill, suggested), "只应给本人所选字段的预填建议");
  const request = response(view.form.version, answers(name));
  await submit(event, person, request, 422);
  const receipt = await submit(event, person, { ...request, confirm_prefill: true });
  check(receipt.replayed === false, "未确认的预填不应算作已提交");
}

async function verifyDraft(event, person) {
  await send(person, formPath(event) + "/mine", "GET", 404);
  const input = { version: 1, answers: answers().slice(0, 1) };
  const saved = await send(person, draftPath(event), "PUT", 200, input, event.code);
  check(saved.status === "draft", "草稿未保存");
  const [name, session, materials] = answers();
  for (const invalid of [
    [name, materials],
    [{ ...name, value: "折页\n工坊" }, session, materials],
    [name, { ...session, value: "unknown" }, materials],
    [name, session, { ...materials, value: ["paper", "paper"] }],
  ])
    await submit(event, person, response(1, invalid), 422);
  const current = await mine(event, person);
  check(!current.complete && current.sheet?.status === "draft", "无效提交覆盖了草稿");
  check(isDeepStrictEqual(current.sheet.answers, input.answers), "重试时没有读回原草稿");
  const { items } = await send(event.host, submittedPath(event));
  check(!items.length, "管理者看到了草稿");
  await join(event, person, 409);
  await member(event, person, null);
}

async function submitTwice(event, person) {
  const request = response();
  const [name, session, materials] = request.answers;
  const reordered = [session, { ...materials, value: ["ink", "paper"] }, name];
  const receipts = await Promise.all([
    submit(event, person, request),
    submit(event, person, { ...request, answers: reordered }),
  ]);
  check(
    receipts.filter((row) => row.replayed === false).length === 1 &&
      receipts.filter((row) => row.replayed === true).length === 1,
    "同号并发提交应只写入一次",
  );
  await submit(event, person, { ...request, answers: answers("新称呼") }, 409);
  const current = await mine(event, person);
  check(current.complete && current.sheet?.status === "submitted", "本人答卷状态有误");
  const { items } = await send(event.host, submittedPath(event));
  check(items.length === 1 && items[0].user_id === person.id, "同一版出现了重复答卷");
  const expected = [name, session, { ...materials, value: ["ink", "paper"] }];
  check(isDeepStrictEqual(items[0].answers, expected), "多选未归一化或答卷值不符");
  await join(event, person, "active");
}

export async function ordinary({ host, member: person, phone, email }) {
  const initial = await draft(host, "本人作答", "open");
  await configure(initial);
  const event = await publish(initial);
  await verifyDraft(event, person);
  await submitTwice(event, person);
  for (const other of [phone, email]) {
    const own = await mine(event, other);
    check(!own.complete && !own.sheet, "他人的答卷影响了本人");
    await submit(event, other, response());
    await join(event, other, "active");
  }
  return event;
}

async function staleVersion(event, person) {
  const change = { version: 1, enabled: true, questions };
  const save = { version: 1, answers: answers() };
  const edit = await send(event.host, formPath(event), "PUT", 409, change);
  const draft = await send(person, draftPath(event), "PUT", 409, save, event.code);
  const submission = await submit(event, person, response(), 409);
  for (const result of [edit, draft, submission]) {
    check(
      result.error.code === "version_conflict" && result.error.details?.current_version === 2,
      "旧版本未明确提示刷新到当前报名表",
    );
  }
}

async function verifyPending(event, first, second) {
  await join(event, first, 409);
  for (const actor of [first, second]) {
    await submit(event, actor, response());
    await join(event, actor, "pending");
  }
  await configure(event, 1, expanded);
  await staleVersion(event, first);
  await changeMember(event, first, "approve", 409);
  const latest = response(2, [...answers(), { question_id: "tool", value: "压线板" }]);
  await submit(event, second, latest);
  await send(event.host, event.path, "PATCH", 200, { join_policy: "open" });
  await member(event, first, "pending");
  await member(event, second, "active");
  const view = await mine(event, first, 1);
  check(!view.complete && view.sheet?.status === "submitted", "旧答卷不能满足新增必答题");
  await submit(event, first, { ...latest, submission_id: randomUUID() });
  await changeMember(event, first, "approve");
  await member(event, first, "active");
}

async function checkCopy(event) {
  const copy = await send(
    event.host,
    event.path + "/duplicate?request_id=" + randomUUID(),
    "POST",
    201,
  );
  check(copy.status === "draft" && copy.id !== event.id, "复制应生成独立草稿");
  const target = { path: "/api/events/" + copy.id };
  const { form, items } = await send(event.host, submittedPath(target));
  check(form?.version === 1 && form.enabled && form.event_id === copy.id, "复制首版报名题失败");
  check(
    isDeepStrictEqual(form.questions, questions) && !items.length,
    "复制不应带走停用题或原答卷",
  );
}

async function disable(event, first, other) {
  await configure(event, 2, [...questions, { ...additional, active: false }]);
  const current = await mine(event, first);
  check(
    current.complete && isDeepStrictEqual(current.form.questions, questions),
    "停用题仍挡住旧答卷",
  );
  const historical = await send(event.host, submittedPath(event) + "?version=2");
  check(
    historical.items.length === 2 && historical.form.questions.at(-1).active,
    "新版改写了旧版答卷",
  );
  await checkCopy(event);
  await configure(event, 3, questions, false);
  const disabled = await mine(event, other);
  check(isDeepStrictEqual(disabled, { enabled: false, complete: true }), "关闭报名题后仍返回答卷");
  await join(event, other, "active");
}

export async function approval({ host, phone, email, member: other }, previous) {
  const initial = await draft(host, "审批复核", "approval");
  await configure(initial);
  const event = await publish(initial);
  await send(phone, formPath(event) + "/mine", "GET", 404, undefined, previous.code);
  await verifyPending(event, phone, email);
  await disable(event, phone, other);
}
