import { isDeepStrictEqual } from "node:util";
import { send, publish, join, draft } from "./registration-client.mjs";
import { section, verify } from "./onsite-client.mjs";
import { ordinaryNeeds, forumNeeds, noNeeds } from "./profile-needs-notes.mjs";
import {
  root,
  first,
  firstName,
  nextName,
  interest,
  nextInterest,
  offer,
  prepareReader,
  begin,
  rejectedPhotos,
  firstPublication,
  revise,
  confirm,
  publishPage,
} from "./profile-needs-steps.mjs";

function eventPage(context, event) {
  return context.path + "/page?event_id=" + event.id;
}

function person(context, event, target = context.author) {
  return "/api/match/people/" + target.id + "?event_id=" + event.id;
}

function preview(view, event) {
  return (
    root + "/preview?view=" + view + "&version=published" + (event ? "&event_id=" + event.id : "")
  );
}

async function setup(actors) {
  const { host, author, reader } = actors;
  const room = await publish(await draft(host, "纸舟工坊", "open"));
  await join(room, author, "active");
  await join(room, reader, "active");
  await send(author, room.path + "/activities");
  const account = await send(author, "/api/me");
  verify(
    account.handle && !account.share_path && !account.profile_published_at,
    "新账号不应已有发布页",
  );
  const path = "/api/profiles/" + account.handle;
  await prepareReader(reader);
  return { ...actors, room, path, handle: account.handle };
}

async function unavailable(context) {
  const { author, reader, room, guest, path } = context;
  await send(reader, eventPage(context, room), "GET", 404);
  await send(reader, person(context, room), "GET", 404);
  await send(author, person(context, room, reader), "GET", 404);
  await send(guest, path + "/page", "GET", 404);
  const home = await send(author, "/api/me");
  verify(
    home.public_page === false && home.share_path === null && home.profile_published_at === null,
    "未发布却有分享入口",
  );
  noNeeds(home, await send(author, first));
}

async function publication(context, event, publication, latest = false) {
  const { reader, author } = context;
  const page = await send(reader, eventPage(context, event));
  const shown = await send(author, preview("event", event));
  const own = await send(author, preview("owner"));
  noNeeds(page, shown, own);
  verify(
    page.viewer === "event" && isDeepStrictEqual(shown.profile, page.profile),
    "同场预览和实际主页不一致",
  );
  for (const view of [page, own]) {
    const item = view.profile;
    verify(
      item.meta.publishedNo === publication.result.pub_no &&
        item.owner.displayName === (latest ? nextName : firstName),
      "跨场或续写改变了已发布版本",
    );
    const texts = item.facts.map((fact) => fact.text);
    verify(
      texts.includes(offer.text) &&
        texts.includes(latest ? nextInterest : interest) &&
        !texts.includes(latest ? interest : nextInterest),
      "主页缺少已确认内容或展示了其他版本",
    );
  }
}

async function memberOnly(context, original) {
  const { author, room, guest, path, outsider } = context;
  await publication(context, room, original);
  await send(guest, path, "GET", 404);
  await send(guest, path + "/page", "GET", 404);
  await send(outsider, path + "/page", "GET", 404);
  await send(author, preview("anyone"), "GET", 404);
  const home = await send(author, "/api/me");
  verify(
    home.profile_published_at && home.public_page === false && home.share_path === null,
    "仅同场版的主页状态错误",
  );
  noNeeds(home);
}

async function nextEvent(context, original, prior) {
  const { host, author, reader, outsider } = context;
  const activity = await draft(host, "纸舟论坛", "open");
  await send(host, activity.path, "PATCH", 200, { kind: "forum" });
  const forum = await publish(activity);
  await send(author, preview("event", forum), "GET", 403);
  await join(forum, author, "active");
  const reused = await send(author, first);
  verify(
    reused.state === "published" &&
      reused.display_name === firstName &&
      reused.interest?.confirmed &&
      reused.offer?.confirmed,
    "加入另一场时需要重做画像",
  );
  await send(reader, eventPage(context, forum), "GET", 404);
  await send(outsider, person(context, forum), "GET", 404);
  await join(forum, reader, "active");
  await publication(context, forum, original);
  await forumNeeds(context, forum, prior);
  return forum;
}

const settings = "/api/account/consents";

async function ownSettings(actor) {
  const result = await send(actor, settings);
  verify(actor.id && result?.owner_id === actor.id, "推荐设置不属于当前账号");
  return result;
}

async function consent(actor, granted) {
  const { owner_id, policy_versions } = await ownSettings(actor);
  const body = { owner_id, granted, policy_version: policy_versions.match };
  await send(actor, settings + "/match", "PATCH", 204, body);
  const { consents } = await ownSettings(actor);
  const recorded = consents.find(
    (row) => row.purpose === "match" && row.policyVersion === body.policy_version,
  );
  verify(recorded && (recorded.revokedAt === null) === granted, "推荐授权状态未更新");
}

async function changedAccount({ author, reader }, original) {
  const previous = await ownSettings(author);
  verify(reader.id && reader.id !== author.id, "换号样例需要两个不同的账号");
  // 相同发布编号也要先检查身份，不能返回原账号的旧回执。
  await send(author, root + "/publish", "POST", 409, { ...original.body, owner_id: reader.id });
  await send(author, settings + "/match", "PATCH", 409, {
    owner_id: reader.id,
    granted: true,
    policy_version: previous.policy_versions.match,
  });
  verify(isDeepStrictEqual(await ownSettings(author), previous), "错误账号改变了推荐授权");
}

async function accessibleCard(context, event) {
  const { reader, author } = context;
  const detail = await send(reader, person(context, event));
  noNeeds(detail);
  verify(
    detail.brief.id === author.id && detail.page.owner.handle === context.handle,
    "推荐卡未指向本人完整主页",
  );
  verify(
    detail.page.facts.some((row) => row.text === offer.text) &&
      detail.facts.every((row) => row.text !== offer.text),
    "仅供本人构建画像的事实被引用，或被错误移出同场主页",
  );
}

async function changeConsent(context, original) {
  const { author, reader, room } = context;
  await consent(author, true);
  await consent(reader, true);
  await accessibleCard(context, room);
  await consent(reader, false);
  await accessibleCard(context, room);
  await consent(reader, true);
  await consent(author, false);
  await changedAccount(context, original);
  await send(reader, person(context, room), "GET", 404);
  await publication(context, room, original);
}

async function shared(context, latest, photo) {
  const { author, guest, path, handle, outsider, room } = context;
  const home = await send(author, "/api/me");
  const summary = await send(guest, path);
  const page = await send(guest, path + "/page");
  const shown = await send(author, preview("anyone"));
  noNeeds(home, summary, page, shown, latest.result.public_profile);
  verify(
    home.public_page &&
      home.share_path === "/p/" + handle &&
      summary.public_page &&
      summary.handle === handle &&
      summary.contacts?.length === 0,
    "分享入口、公开摘要或联系信息不符",
  );
  verify(
    page.viewer === "anyone" &&
      isDeepStrictEqual(shown.profile, page.profile) &&
      isDeepStrictEqual(page.profile, latest.result.public_profile),
    "公开主页、预览和发布返回的公开版不一致",
  );
  verify(
    page.profile.owner.displayName === nextName &&
      page.profile.facts.some((row) => row.text === nextInterest),
    "分享页未展示新版名字和兴趣",
  );
  verify(
    !JSON.stringify([page, summary]).includes(offer.text) &&
      !page.profile.layout.blocks.some((block) => block.type === "contact"),
    "外链泄露同场供给或联系方式",
  );
  await send(guest, eventPage(context, room), "GET", 404);
  await send(outsider, eventPage(context, room), "GET", 404);
  await send(context.observer, eventPage(context, room), "GET", 404);
  await send(guest, path + "/media/" + photo, "GET", 404);
}

async function republish(context, forum, original, photo) {
  const { author, reader, room } = context;
  const changed = await revise(author);
  await publication(context, room, original);
  const draft = await confirm(author, [changed.interest]);
  const newest = await publishPage(author, draft, true);
  verify(newest.result.pub_no === original.result.pub_no + 1, "新版没有按顺序发布");
  await send(author, root + "/publish", "POST", 409, original.body);
  await publication(context, room, newest, true);
  await publication(context, forum, newest, true);
  await shared(context, newest, photo);
  await send(reader, person(context, forum), "GET", 404);
  await consent(author, true);
  await accessibleCard(context, forum);
  return newest;
}

async function tighten(context, latest) {
  const { author, reader, guest, path, room } = context;
  const { interest: entry } = await send(author, first);
  const url = root + "/facts/" + entry.id;
  await send(author, url, "PATCH", 200, { audience: "owner", aiUse: ["build"] });
  await send(author, url, "PATCH", 200, {
    audience: "public",
    aiUse: ["match_rank", "match_cite"],
  });
  const replay = await send(author, root + "/publish", "POST", 200, latest.body);
  verify(replay?.owner_id === author.id, "旧发布回执不属于当前账号");
  const visit = await send(guest, path + "/page");
  const seen = await send(author, preview("anyone"));
  const event = await send(reader, eventPage(context, room));
  noNeeds(visit, seen, event, replay);
  verify(replay.pub_no === latest.result.pub_no, "旧请求产生了新发布版");
  const pages = [replay.public_profile, visit.profile, seen.profile, event.profile];
  verify(
    pages.every(
      (page) => page && Array.isArray(page.facts) && !JSON.stringify(page).includes(nextInterest),
    ),
    "本人重新发布前暴露已收紧的事实",
  );
  verify(
    event.profile.facts.some((row) => row.text === offer.text),
    "收紧一项权限影响了其他已授权内容",
  );
}

async function withdraw(context, forum, latest) {
  const { author, guest, path, reader } = context;
  const home = await send(author, root, "DELETE");
  verify(
    home.public_page === false && home.share_path === null && home.profile_published_at === null,
    "撤回后仍有分享入口",
  );
  await send(author, root + "/publish", "POST", 409, latest.body);
  await send(guest, path + "/page", "GET", 404);
  await send(guest, path, "GET", 404);
  await send(reader, eventPage(context, forum), "GET", 404);
  await send(reader, person(context, forum), "GET", 404);
  await send(author, preview("owner"), "GET", 404);
  const preserved = await send(author, first);
  verify(
    preserved.state === "draft" && preserved.interest?.text === nextInterest,
    "撤回后本人不能续写",
  );
  noNeeds(home, preserved);
  await unavailable(context);
}

async function scenario(actors, check) {
  const context = await check("画像建场和兴趣快填", () => setup(actors));
  const { author, path, room } = context;
  await check("未发布画像权限", () => unavailable(context));
  const prior = await check("普通活动的本场需要", () => ordinaryNeeds(context, room));
  const saved = await check("略过材料、续写和未确认拦截", () => begin(context));
  await check("快填后仍为草稿", () => unavailable(context));
  const photo = await check("未处理及越权照片", () => rejectedPhotos(context, saved, path));
  const original = await check("同场发布", () => firstPublication(author, saved));
  await check("仅同场查看", () => memberOnly(context, original));
  await check("推荐开关和旧卡", () => changeConsent(context, original));
  const forum = await check("论坛默认需要、跨场复用和隔离", () =>
    nextEvent(context, original, prior),
  );
  const latest = await check("续写、重新发布和公开分享", () =>
    republish(context, forum, original, photo),
  );
  await check("收紧再放宽不恢复旧授权", () => tighten(context, latest));
  await check("撤回发布和旧请求失效", () => withdraw(context, forum, latest));
}

export async function runProfileNeeds(actors, budgetMs = 120_000) {
  let timer;
  let current = "准备账号";
  let closed = false;
  function check(label, work) {
    current = label;
    return section(label, work);
  }
  function limited(actor) {
    return {
      ...actor,
      request(path, options) {
        verify(!closed, "画像检查已结束");
        return actor.request(path, options);
      },
    };
  }
  const members = Object.fromEntries(
    Object.entries(actors).map(([name, actor]) => [name, limited(actor)]),
  );
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("画像和需要检查耗时超限，停在" + current)), budgetMs);
  });
  try {
    await Promise.race([scenario(members, check), deadline]);
  } finally {
    closed = true;
    clearTimeout(timer);
  }
}

// 延迟加载会读取本机编排参数的模块，离线测试无需环境文件、数据库或网络。
export async function verifyProfileNeeds(alice, bob) {
  const { register, requestUrl, step } = await import("./http.mjs");
  const { gateway } = await import("./config.mjs");
  const actors = await section("画像专用虚构账号", async () => ({
    host: await register("profile-host", "纸舟主办人"),
    author: await register("profile-author", "纸舟画友"),
    reader: await register("profile-reader", "纸舟同行者"),
    outsider: alice,
    observer: bob,
    guest: {
      request: async (path, { method }) => {
        verify(method === "GET" && path.startsWith("/api/"), "匿名读者仅可读取本站接口");
        const response = await requestUrl(gateway + path, { redirect: "manual" });
        const json = response.headers.get("content-type")?.includes("json");
        return {
          status: response.status,
          data: json ? await response.json() : await response.text(),
        };
      },
    },
  }));
  await runProfileNeeds(actors);
  step("画像快填、跨场复用、本场需要、分享和撤回，以及未处理照片拦截");
}
