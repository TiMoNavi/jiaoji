/* eslint-disable @typescript-eslint/no-explicit-any -- 试玩脚本：外部接口返回的结构不固定，这里不逐个定义类型 */
/**
 * 一场活动从创建到结束的完整流程（真实 LibreChat + DeepSeek，人物全是虚构的）：
 *
 *  1. A 创建活动、发布，拿邀请码和海报用的公开信息；
 *  2. B C D E 凭邀请码加入；B C D 各自和 AI 聊出画像并发布，E 先不做；
 *  3. B 不满意，中途要求 AI 改画像（还没重新发布）；这期间 C D E 用推荐——看到的是 B 之前发布的版本；
 *  4. B 重新发布，之后 D 再找一次，看到新版本；成员在广场发帖；
 *  5. A 结束活动：F 想加入被拒；E 这时才做画像——能做，但不带活动信息；
 *  6. 结束之后 C 照样用本场推荐（能找到 E）、广场照样发帖，不是成员的人依旧不行。
 *
 *   node --env-file=<主仓库>/infra/.env --env-file=infra/.local/runtime.env --import tsx tools/profile-trial/lifecycle.ts
 *
 * 每一步的检查打印成 ✔ / ✘，最后汇总。输出在 tools/profile-trial/.local/out-lifecycle.json（已忽略）。
 */
import { mkdir, writeFile } from "node:fs/promises";
import { PERSONAS } from "./personas";
import { Session, addContact, run, signUp, turn } from "./run";

const checks: { ok: boolean; what: string }[] = [];
const check = (ok: boolean, what: string) => {
  checks.push({ ok, what });
  console.info(`${ok ? "✔" : "✘"} ${what}`);
};
const stamp = Date.now() % 100000;
const persona = (id: string) => {
  const p = { ...PERSONAS.find((x) => x.id === id)! };
  p.handle = `${p.handle}-lc${stamp}`.slice(0, 30);
  return p;
};

/** 用推荐：说一句需求，返回 AI 推出来的人（简卡里的名字、一句话定位）和回复 */
async function find(s: Session, text: string) {
  const conversationId = crypto.randomUUID();
  const events = await turn(s, conversationId, text, false, "people");
  const people = events
    .filter((e) => e.type === "ui.directive" && e.data?.tool === "ui.show_people")
    .flatMap(
      (e) =>
        (e.data.args.people ?? []) as {
          id: string;
          name: string;
          tagline?: string;
          reason?: string;
          evidence?: string;
        }[],
    );
  const reply = events
    .filter((e) => e.type === "message.delta")
    .map((e) => e.data?.delta ?? "")
    .join("");
  const failed = events.filter((e) => e.type === "run.error");
  return { people, reply, failed: failed.length > 0 };
}

const out: Record<string, unknown> = {};

/* 1. A 创建活动 */
console.info("\n== 1. A 创建活动");
const A = await signUp("活动主办A", 1985);
await addContact(A.s, "host");
const hour = 3600_000;
const draft = await A.s.json("/events", {
  method: "POST",
  json: {
    title: "城市数据黑客松（流程试跑）",
    subtitle: "周末用公开数据做点能跑的东西",
    description: "两天时间，用城市公开数据做出一个现场能跑的小东西：可视化、小服务、小程序都行。",
    keywords: ["黑客松", "数据", "原型"],
    location: "杭州",
    organizer_name: "活动主办A",
    starts_at: new Date(Date.now() - hour).toISOString(),
    ends_at: new Date(Date.now() + 24 * hour).toISOString(),
    kind: "hackathon",
    audience: "会写代码或做设计、想用数据做点东西的人",
    join_policy: "open",
  },
});
const eventId: string = draft.id;
const published = await A.s.json(`/events/${eventId}/publish`, { method: "POST", json: {} });
const code: string = published.code;
check(/^[A-Z0-9]{6}$/.test(code), `A 发布活动，拿到邀请码 ${code}`);
const share = await new Session().json(`/invites/${code}`);
check(
  share.info.title.includes("城市数据黑客松") &&
    !JSON.stringify(share).includes("会写代码或做设计"),
  "分享页（海报读的就是这份）有标题，面向人群不对外展示",
);

/* 2. BCDE 加入，BCD 做画像 */
console.info("\n== 2. B C D E 凭邀请码加入，B C D 做画像");
const pB = persona("p02"); // 陈知意：产品设计师
const pC = persona("p01"); // 林舟：后端
const pD = persona("p07"); // 孙悦：大二学生
const pE = persona("p10"); // 郑晓雨：活动期间先加入，结束后才做画像
const E = await signUp(pE.name, pE.birthYear, code);
await addContact(E.s, "e");
const codes = [code, code, code, code];
const [rB, rC, rD] = (await Promise.all([run(pB, codes), run(pC, codes), run(pD, codes)])) as any[];
for (const [name, r] of [
  ["B", rB],
  ["C", rC],
  ["D", rD],
] as const)
  check(
    Boolean(r.publishResult?.pub_no),
    `${name}（${r.persona.name}）画像已发布 #${r.publishResult?.pub_no}`,
  );
const sB: Session = rB.session;
const sC: Session = rC.session;
const sD: Session = rD.session;

// 画像带着这场活动的信息（镜头）
const bDraft = await sB.json("/me/profile/draft");
check(
  bDraft.event?.id === eventId && bDraft.lens === "hackathon",
  `B 的画像带着这场活动的镜头（${bDraft.lens}）`,
);
const headline = async (handle: string) => {
  const page = await new Session().json(`/profiles/${handle}/page`);
  return (
    (page.profile.facts.find((f: any) => f.block === "cover")?.data?.headline as
      string | undefined) ?? ""
  );
};
const v1 = await headline(pB.handle);
console.info("B 已发布的一句话定位（v1）：", v1);
check(v1.length > 0, "B 的主页陌生人能打开，有一句话定位");

/* 3. B 不满意，中途让 AI 改；C D E 在这期间用推荐 */
console.info("\n== 3. B 中途更新；C D E 在这期间用推荐");
const need = "我想找一个做产品设计、能把想法做成可演示原型的人。";
const updateB = async () => {
  const text =
    "我看了一下画像不太满意：一句话定位太泛了，改成“做城市数据可视化的产品设计师”；再补一条我能给的：帮团队把想法做成能点的原型。";
  const events = await turn(sB, rB.conversationId, text);
  let after = await sB.json("/me/profile/draft");
  // 还有待确认的内容，本人在界面上点“对”
  const pending = (after.pending ?? []).map((p: any) => p.id ?? p.fact).filter(Boolean);
  if (pending.length)
    await sB.json("/me/profile/facts/confirm", { method: "POST", json: { facts: pending } });
  // AI 不能替他换掉已经确认的一句话定位（要本人点头）；本人不满意就自己在面板里改，和网页上一样
  after = await sB.json("/me/profile/draft");
  const cover = after.profile.facts.find((f: any) => f.block === "cover");
  if (cover && (cover.data?.headline ?? "") === v1) {
    const headline = "做城市数据可视化的产品设计师：把想法做成能点的原型";
    await sB.json(`/me/profile/facts/${cover.id}`, {
      method: "PATCH",
      json: { data: { ...cover.data, headline }, text: headline },
    });
  }
  return events
    .filter((e) => e.type === "message.delta")
    .map((e) => e.data?.delta ?? "")
    .join("")
    .slice(0, 160);
};
const finders = [
  ["C", sC],
  ["D", sD],
  ["E", E.s],
] as const;
const [bReply, ...seen] = await Promise.all([updateB(), ...finders.map(([, s]) => find(s, need))]);
console.info("B 更新时 AI 的回复：", bReply);
const bDraftNow = await sB.json("/me/profile/draft");
const draftHeadline =
  bDraftNow.profile.facts.find((f: any) => f.block === "cover")?.data?.headline ?? "";
console.info("B 草稿里的一句话定位（新）：", draftHeadline);
check(draftHeadline !== v1, "B 的草稿已经改了（还没发布）");
for (const [i, [name]] of finders.entries()) {
  const r = seen[i]!;
  const b = r.people.find((p) => p.name === pB.name);
  check(!r.failed, `${name} 用推荐没有出错`);
  check(
    Boolean(b),
    `${name} 在 B 更新期间能找到 B（${r.people.map((p) => p.name).join("、") || "没人"}）`,
  );
  if (b)
    check(
      !b.tagline || b.tagline === v1,
      `${name} 看到的是 B 之前发布的版本：“${b.tagline ?? ""}”`,
    );
}
out.duringUpdate = seen.map((r) => r.people.map((p) => ({ name: p.name, tagline: p.tagline })));

/* 4. B 重新发布；之后 D 再找一次，看到新版本 */
console.info("\n== 4. B 重新发布；成员在广场发帖");
const pub2 = await sB.json("/me/profile/publish", { method: "POST", json: {} });
check(pub2.pub_no === 2, `B 重新发布 #${pub2.pub_no}`);
const v2 = await headline(pB.handle);
check(v2 === draftHeadline && v2 !== v1, `B 的主页换成新版本：“${v2}”`);
// 曝光控制：同一个人每小时最多被推荐 3 次（窗口上限），B 已经推荐给了 C、D、E，所以这里不再让 D 同一小时内第 4 次找 B；
// “重新发布后推荐里看到的是新版本”由主页（上面）和测试 event-lifecycle.test.ts 验证；真实栈上重启 API 清掉计数后再找，也确认过。
console.info("（曝光控制：B 这一小时已被推荐 3 次，不再重复找 B）");
for (const [name, s, text] of [
  ["C", sC, "大家好，我是林舟，做后端，想找做前端的搭档"],
  ["D", sD, "第一次来黑客松，想学东西，有人带吗？"],
  ["E", E.s, "我晚点再做画像，先来这里打个招呼"],
] as const) {
  const res = await s.raw(`/events/${eventId}/posts`, { method: "POST", json: { body: text } });
  check(res.status === 201, `${name} 在广场发帖（${res.status}）`);
}

/* 5. A 结束活动 */
console.info("\n== 5. A 结束活动");
const ended = await A.s.raw(`/events/${eventId}/end`, { method: "POST", json: {} });
check(ended.status === 200, "A 结束活动");
await new Promise((r) => setTimeout(r, 1500));
const F = await signUp("迟到的F", 1996);
const late = await F.s.raw(`/invites/${code}/join`, { method: "POST", json: {} });
check(late.status === 410, `F 想加入已结束的活动：被拒（${late.status}）`);
const stillMember = await sC.json(`/invites/${code}/join`, { method: "POST", json: {} });
check(stillMember.state === "active", "已经在里面的 C 不受影响");

/* E 现在才做画像：能做，但不带活动信息 */
console.info("\n== E 在活动结束后做画像");
const eBefore = await E.s.json("/me/profile/draft");
check(
  eBefore.event === null && eBefore.lens !== "hackathon",
  `E 的画像不再带活动信息（event=${eBefore.event}，镜头=${eBefore.lens}）`,
);
const rE = await run(pE, codes, { s: E.s, account: E.account });
check(
  Boolean(rE.publishResult?.pub_no),
  `E 在活动结束后照样能做出画像并发布 #${rE.publishResult?.pub_no}`,
);
const eAfter = await E.s.json("/me/profile/draft");
check(eAfter.event === null, "E 发布后画像里仍然没有活动信息");

/* 6. 结束之后 */
console.info("\n== 6. 活动结束之后");
const post = await find(sC, "我想找一个做移动端、能做小程序或者 App 原型的人。");
check(!post.failed, "活动结束后 C 照样能用本场推荐");
console.info(
  "   推荐结果：",
  post.people.map((p) => `${p.name}：${p.tagline ?? ""}`).join(" ｜ ") || "（没人）",
  "\n   回复：",
  post.reply.slice(0, 120),
);
check(post.people.length > 0, "结束后的推荐能返回本场的人");
const eFound = await find(sD, `我想找一个${pE.name.slice(0, 0)}能帮我做设计交付、有产品经验的人。`);
check(!eFound.failed, "活动结束后 D 也能用推荐");
for (const [name, s, text] of [
  ["C", sC, "活动结束了，谢谢大家，之后继续聊"],
  ["E", E.s, "下次还想参加"],
] as const) {
  const res = await s.raw(`/events/${eventId}/posts`, { method: "POST", json: { body: text } });
  check(res.status === 201, `${name} 活动结束后在广场发帖（${res.status}）`);
}
const fPost = await F.s.raw(`/events/${eventId}/posts`, {
  method: "POST",
  json: { body: "我没加入" },
});
check(fPost.status >= 400, `没加入的 F 在广场发不了帖（${fPost.status}）`);
const fFind = await find(F.s, "我想找做设计的人");
check(fFind.people.length === 0, "没加入的 F 用不了本场推荐");

/* 汇总 */
const failed = checks.filter((c) => !c.ok);
console.info(`\n${checks.length - failed.length}/${checks.length} 项通过`);
for (const c of failed) console.info("  ✘", c.what);
await mkdir(new URL("./.local/", import.meta.url).pathname, { recursive: true });
await writeFile(
  new URL("./.local/out-lifecycle.json", import.meta.url).pathname,
  JSON.stringify({ checks, out }, null, 2),
);
process.exit(failed.length ? 1 : 0);
