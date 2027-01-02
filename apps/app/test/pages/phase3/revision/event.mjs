import { randomUUID } from "node:crypto";
import { draft, join, publish, send } from "../../../../../../scripts/e2e/registration-client.mjs";
import { configure } from "../../../../../../scripts/e2e/registration-forms.mjs";
import { proof } from "../../../../../../scripts/e2e/discovery-checks.mjs";
import { first, publishPage } from "../../../../../../scripts/e2e/profile-needs-steps.mjs";
import { check } from "../../invitation-live-api.mjs";

export { send, proof };
const question = (id, label, target) => ({
  id,
  label,
  target,
  kind: "short_text",
  active: true,
  required: true,
});

export function questions(next = false) {
  return [
    question(next ? "job" : "role", "现在的身份", "role"),
    question(next ? "tools" : "skills", "会什么", "skills"),
    next
      ? question("laptop", "带电脑吗", "organizer")
      : question("size", "领取的衣服尺码", "organizer"),
  ];
}

export async function room(host, title, form) {
  const plan = await draft(host, title, "open");
  await send(host, plan.path, "PATCH", 200, {
    kind: "hackathon",
    starts_at: new Date(Date.now() - 600_000).toISOString(),
  });
  if (form) await configure(plan, 0, form);
  return publish(plan);
}

export function needAddress(event) {
  return "/api/match/events/" + event.id + "/needs";
}

export const helperProfile = {
  headline: "把室内定位用在校园和老街导览里",
  made: "在巷口做了一张室内导航图",
  part: "对照实测轨迹校准室内定位漂移",
  offer: { category: "skill", text: proof.help },
  interest: "排球训练",
};

async function publishHelper(person) {
  const page = await send(person, first);
  const updated = await send(person, first, "PUT", 200, {
    draft_version: page.draft_version,
    material_ids: [],
    ...helperProfile,
  });
  const entries = ["made", "part", "interest", "offer"].map((key) => updated[key]);
  check(entries.every(Boolean), "没有带回已提交的事实");
  const draft = await send(person, "/api/me/profile/draft");
  const facts = draft.profile.facts
    .filter((row) => row.status !== "confirmed")
    .map((row) => row.id);
  check(facts.length >= 4, "虚构人物的待核对经历没有保留");
  await send(person, "/api/me/profile/facts/confirm", "POST", 200, { facts });
  await publishPage(person, await send(person, first), false);
}

export async function pairRoom(host, seeker, helper, visibility = "members") {
  const event = await room(host, "巷口导航");
  await join(event, seeker, "active");
  await join(event, helper, "active");
  await publishHelper(helper);
  for (const [person, text] of [
    [seeker, proof.need],
    [helper, proof.privateNeed],
  ]) {
    const need = await send(person, needAddress(event), "POST", 200, {
      text,
      request_id: randomUUID(),
      visibility: person === seeker ? visibility : "members",
    });
    if (person === seeker) check(need.visibility === visibility, "需要的授权范围有误");
  }
  return event;
}
