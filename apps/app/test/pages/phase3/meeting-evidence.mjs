import assert from "node:assert/strict";
import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  DiscoveryFeed,
  PersonDetail,
  ProfileData,
  ProfileFirstStep,
  UiDirective,
  Uuid,
} from "@jiaoji/schema";
import { eventId } from "../fixtures.mjs";
import { accountFor } from "./profiles.mjs";

const project = fileURLToPath(new URL("../../../../../", import.meta.url));
const names = [
  "interview-a-start",
  "portrait-checked-full",
  "people-b-setup",
  "people-b-validated",
];

export async function readSource(directory, name) {
  const file = await realpath(join(directory, name + ".json")).catch(() => null);
  assert(
    file && dirname(file) === directory,
    "缺少本次录制所用的 " + name + "，或文件在指定目录之外",
  );
  const source = await stat(file);
  assert(source.isFile() && source.size > 0 && source.size < 512 * 1024);
  const data = await readFile(file, "utf8")
    .then((text) => JSON.parse(text.replace(/^\uFEFF/, "")))
    .catch(() => null);
  assert(data && typeof data === "object", "指定材料无法读取");
  return data;
}

// 先去掉完整的内部编号，避免把纯数字 UUID 的片段连成手机号。普通年份和时间戳可保留。
const identifier = /(?<![a-f\d])[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}(?![a-f\d])/giu;
const mobile = /(?<!\d)(?:(?:\+|00)?86[ .-]*)?1[ .-]*[3-9](?:[ .-]*\d){9}(?!\d)/u;
const messenger =
  /(?:微\s*信|[vw]信|wechat|weixin|\b(?:vx|wx|qq)|扣扣)\s*(?:号(?:码)?|账号|id)?\s*[是为]?\s*[:=]?\s*@?[a-z\d][\w-]{4,}|wxid_[\w-]+/iu;
const contactField =
  /"(?:wechat|weixin|wx|vx|qq|mobile|phone|email)"\s*:\s*"[^"]+"|"kind"\s*:\s*"(?:wechat|qq|phone|email)"/iu;

export function assertDisplayable(value) {
  const text = JSON.stringify(value)
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "");
  const plain = text.replace(identifier, "UUID").replace(/\\[nrt]/gu, " ");
  assert(
    !mobile.test(plain) && !messenger.test(plain) && !contactField.test(text),
    "录制内容含未获许可的联系方式",
  );
  const local = /[a-z]:\\|127\.0\.0\.1|localhost|https?:\/\/|[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]+/i;
  assert(!local.test(text), "录制材料中包含本机路径、邮箱或外部地址");
  assert(
    !/sk-[a-z0-9]{8,}|bearer\s+[\w.-]+|(?:api[_-]?key|password)"\s*:/i.test(text),
    "录制材料含未获许可的字段",
  );
}

function checkedStep(start, end, owner) {
  const { checked } = end;
  const { firstNow: first, finalStep } = end;
  for (const step of [first, finalStep]) {
    assert(
      ProfileFirstStep.safeParse(step).success && step.draft_version === checked.draft_version,
    );
    assert(step.display_name === owner.display_name);
    assert(isDeepStrictEqual(step.material_ids, start.filled.material_ids), "核对材料与访谈不一致");
    const proofs = new Set(step.evidence.filter((item) => item.confirmed).map((item) => item.id));
    assert(checked.profile.facts.every((item) => proofs.has(item.id)));
  }
  assert(first.state === "draft" && finalStep.state === "published");
  return { first, finalStep };
}

function verifyPublisher(start, end) {
  const owner = accountFor("rich", false);
  assert(
    start.person.id === start.userId && start.userId === owner.id && start.eventId === eventId,
  );
  assert(start.person.handle === owner.handle && start.person.displayName === owner.display_name);
  const { checked, final, posted, ownerPage, publicPage } = end;
  assert(checked.event.id === eventId && final.event.id === eventId);
  assert(
    !checked.published_no &&
      !checked.pending.length &&
      checked.draft_version === final.draft_version,
  );
  assert(posted.public_page && posted.pub_no > 0 && final.published_no === posted.pub_no);
  assert(ownerPage.viewer === "owner" && publicPage.viewer === "anyone");
  assert(ownerPage.profile.meta.publishedNo === posted.pub_no);
  for (const page of [
    checked.profile,
    final.profile,
    posted.public_profile,
    ownerPage.profile,
    publicPage.profile,
  ]) {
    assert(ProfileData.safeParse(page).success && page.owner.handle === owner.handle);
    assert(page.owner.displayName === owner.display_name);
    assert(!page.owner.avatar && page.layout.template === "manual");
  }
  const { first, finalStep } = checkedStep(start, end, owner);
  assertDisplayable([first, finalStep, checked, final, posted, ownerPage, publicPage]);
  return { owner, first, finalStep, checked, final, posted, ownerPage, publicPage };
}

function verifyPerson(detail) {
  assert(PersonDetail.safeParse(detail).success, "推荐详情未通过校验");
  const { brief, page } = detail;
  assert(page.meta.view === "event" && page.meta.publishedNo > 0);
  assert(brief.handle === "qiaomu" && brief.name === "乔木", "请选择本次虚构的另一位参加者");
  assert(page.owner.handle === brief.handle && page.owner.displayName === brief.name);
  assert(page.layout.template === "manual" && !page.owner.avatar);
  assert(Uuid.safeParse(brief.recommendation_id).success);
  assert(
    page.facts.every((f) => f.role !== "seek" && f.block !== "contact" && f.block !== "seeking"),
  );
  assert(!page.layout.blocks.some((b) => b.type === "contact" || b.type === "seeking"));
  return detail;
}

function verifyQuestion(setup, record) {
  const { query, reply, actions, choice, detail } = record;
  assert(query === setup.query && typeof query === "string" && query.trim().length > 0);
  assert(typeof reply === "string" && reply.trim().length > 0, "缺少真实答复，不能补写对话");
  assert(actions.length === 1 && actions[0].tool === "ui.show_people");
  assert(choice.tool === "ui.ask_choice");
  for (const action of [...actions, choice]) assert(UiDirective.safeParse(action).success);
  const { people } = actions[0].args;
  const { brief } = verifyPerson(detail);
  assert(people.length === 1 && people[0].id === brief.id && people[0].name === brief.name);
  assert(
    people[0].recommendation_id === brief.recommendation_id && people[0].reason === brief.reason,
  );
  return { query, reply, actions, choice, detail };
}

function verifyResult(feed, details, peer) {
  assert(
    DiscoveryFeed.safeParse(feed).success &&
      feed.event_id === eventId &&
      !feed.ended &&
      !feed.paused,
  );
  const people = feed.items.filter((row) => row.kind === "person");
  assert.equal(people.length, 1);
  const { person } = people[0];
  const detail = verifyPerson(
    details.find((item) => item.brief.recommendation_id === person.recommendation_id),
  );
  assert(person.id === detail.brief.id && person.id === peer.brief.id);
  assert(person.display_name === detail.brief.name && person.reason === detail.brief.reason);
  assert(isDeepStrictEqual(detail.page, peer.page), "发现、队伍和对话必须打开同一发布版");
  return detail;
}

function verifySearch(setup, record, owner) {
  const { feed, team, group, need } = setup;
  assert(setup.owner.userId === owner.id && setup.owner.eventId === eventId);
  assert(setup.owner.turn === 1 && Uuid.safeParse(setup.owner.conversationId).success);
  assert(group.kind === "team" && group.remaining > 0 && group.gaps.length === 1);
  assert(!need.hasPrivate && need.rank.length === 1);
  assert(isDeepStrictEqual(need.rank, need.cite), "用于排序的需要与获准引用的需要不一致");
  const chat = verifyQuestion(setup, record);
  const cards = [feed, team].map((list) => verifyResult(list, setup.details, chat.detail));
  const details = new Map(
    [...cards, chat.detail].map((item) => [item.brief.recommendation_id, item]),
  );
  assert.equal(details.size, 3, "三条来源应使用各自的推荐号");
  assertDisplayable([chat, feed, team, group, need, ...cards]);
  return { feed, team, group, need, chat, details, peer: chat.detail.brief };
}

// 只读取核准的两组虚构访谈与找人证据。答复、卡片和追问取自同一轮，无默认文案。
export async function readEvidence(input) {
  assert(input, "请指定仓库外的真实模型录制材料目录");
  const directory = await realpath(input).catch(() => null);
  assert(directory, "未找到本次录制材料");
  const part = relative(await realpath(project), directory);
  assert(isAbsolute(part) || part.startsWith(".." + sep), "材料不能放在仓库内");
  const [start, end, setup, record] = await Promise.all(
    names.map((name) => readSource(directory, name)),
  );
  const publisher = verifyPublisher(start, end);
  return { ...publisher, ...verifySearch(setup, record, publisher.owner) };
}

function message(event, data) {
  return "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n";
}

export function savedTurn(chat, id) {
  return {
    contentType: "text/event-stream",
    body: [
      ...chat.actions.map((action) => message("ui.directive", action)),
      message("message.delta", { message_id: id, delta: chat.reply }),
      message("ui.directive", chat.choice),
      message("message.done", { message_id: id, finish_reason: "stop" }),
    ].join(""),
  };
}
