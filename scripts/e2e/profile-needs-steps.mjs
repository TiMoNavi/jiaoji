import { createHash, randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { verify } from "./onsite-client.mjs";
import { send } from "./registration-client.mjs";
import { noNeeds } from "./profile-needs-notes.mjs";

export const root = "/api/me/profile";
export const first = root + "/first-step";
export const firstName = "小桨";
export const nextName = "月桨";
export const interest = "沿着河堤画纸船";
export const nextInterest = "记录河堤的鸟鸣";
export const offer = { text: "能帮忙调纸舟的配色", category: "skill" };

async function save(actor, previous, patch, expected = 200) {
  return send(actor, first, "PUT", expected, { draft_version: previous.draft_version, ...patch });
}

export async function confirm(actor, entries) {
  const facts = entries.map((entry) => entry.id);
  const draft = await send(actor, root + "/facts/confirm", "POST", 200, { facts });
  noNeeds(draft);
  const result = await send(actor, first);
  verify(
    entries.every((entry) =>
      [result.interest, result.offer].some((row) => row?.id === entry.id && row.confirmed),
    ),
    "确认后重开草稿，确认状态没有保存",
  );
  return result;
}

async function ownDraft(actor) {
  const current = await send(actor, root + "/draft");
  verify(actor.id && current?.owner_id === actor.id, "草稿不属于当前账号");
  noNeeds(current);
  return current;
}

export async function publishPage(actor, draft, publicPage, expected = 200) {
  if (Object.hasOwn(draft, "owner_id")) verify(draft.owner_id === actor.id, "待发布草稿账号不符");
  const current = await ownDraft(actor);
  verify(
    Number.isSafeInteger(current.draft_version) && current.draft_version === draft.draft_version,
    "发布前草稿版本已变化",
  );
  const body = {
    owner_id: current.owner_id,
    draft_version: draft.draft_version,
    request_id: randomUUID(),
    public_page: publicPage,
  };
  const result = await send(actor, root + "/publish", "POST", expected, body);
  noNeeds(result);
  if (expected === 200) {
    verify(result?.owner_id === actor.id, "发布结果不属于当前账号");
    verify(
      result.public_page === publicPage &&
        result.pub_no > 0 &&
        Boolean(result.public_profile) === publicPage,
      "发布版本或外链范围错误",
    );
    const replay = await send(actor, root + "/publish", "POST", 200, body);
    verify(replay?.owner_id === actor.id, "发布重试结果不属于当前账号");
    verify(
      replay.pub_no === result.pub_no && replay.published_at === result.published_at,
      "重试发布生成了新版本",
    );
    noNeeds(replay);
  }
  return { body, result };
}

export async function prepareReader(reader) {
  const start = await send(reader, first);
  const draft = await save(reader, start, { material_ids: [], interest: "周末撑船看水鸟" });
  verify(
    draft.offer === null && draft.next === "interview" && !draft.interest.confirmed,
    "只填兴趣不能续写，或未确认就进入发布态",
  );
  const confirmed = await confirm(reader, [draft.interest]);
  await publishPage(reader, confirmed, false);
}

async function resume({ author, guest }) {
  const start = await send(author, first);
  verify(
    start.material_ids === null &&
      start.state === "empty" &&
      start.next === "materials" &&
      /简历.*作品.*链接/.test(start.prompt),
    "首次打开没有先邀请交资料",
  );
  await send(guest, first, "GET", 401);
  await save(author, start, { offer }, 422);
  await save(author, start, { material_ids: [], need: "只留在活动里" }, 422);
  const skipped = await save(author, start, { material_ids: [], display_name: firstName });
  verify(
    skipped.state === "draft" &&
      skipped.next === "quick_fill" &&
      skipped.material_ids?.length === 0,
    "略过资料后没有进入快填草稿",
  );
  await save(author, start, { interest }, 409);
  const resumed = await send(author, first);
  verify(
    isDeepStrictEqual(resumed, skipped) &&
      resumed.display_name === firstName &&
      resumed.offer === null,
    "中断或旧版本重试改写了草稿",
  );
  return resumed;
}

export async function begin({ author, guest }) {
  const resumed = await resume({ author, guest });
  const ready = await save(author, resumed, { offer, interest });
  verify(
    ready.next === "interview" &&
      ready.state === "draft" &&
      ready.offer?.text === offer.text &&
      ready.offer.category === offer.category &&
      ready.interest?.text === interest,
    "快填供给或兴趣未保存",
  );
  verify(
    ready.interest.confirmed === false && ready.offer.confirmed === false,
    "未确认资料被自动确认",
  );
  await publishPage(author, ready, true, 422);
  noNeeds(ready);
  await ownDraft(author);
  return ready;
}

// 本地联调没有对象存储和审核器。只登记待传记录，不使用签发地址，也不模拟通过审核。
async function pendingPhoto(actor) {
  const bytes = randomBytes(32);
  const { material } = await send(actor, "/api/materials/uploads", "POST", 201, {
    kind: "photo",
    title: "待传的纸舟.png",
    mime: "image/png",
    size_bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });
  verify(material?.id && material.status === "uploaded", "没有取得待处理照片编号");
  return material.id;
}

export async function rejectedPhotos({ author, reader, guest }, before, publicPath) {
  const own = await pendingPhoto(author);
  const other = await pendingPhoto(reader);
  const path = root + "/photos";
  await save(author, before, { material_ids: [own] }, 422);
  await send(author, path, "POST", 409, { purpose: "avatar", material_id: own });
  await send(author, path, "POST", 404, { purpose: "gallery", material_id: other });
  await send(author, path, "POST", 422, {
    purpose: "project",
    material_id: own,
    fact_id: before.interest.id,
  });
  await send(author, root + "/media/" + own, "GET", 404);
  await send(guest, root + "/media/" + own, "GET", 401);
  await send(reader, publicPath + "/media/" + own, "GET", 404);
  const again = await send(author, first);
  verify(
    again.draft_version === before.draft_version &&
      isDeepStrictEqual(again.interest, before.interest) &&
      isDeepStrictEqual(again.offer, before.offer) &&
      again.display_name === before.display_name,
    "照片处理失败后覆盖了现有草稿",
  );
  verify(
    !again.materials.some((item) => item.id === own || item.id === other),
    "未处理照片混入资料候选",
  );
  return own;
}

export async function firstPublication(author, draft) {
  const url = root + "/facts/" + draft.offer.id;
  const edited = await send(author, url, "PATCH", 200, { audience: "event", aiUse: ["build"] });
  noNeeds(edited);
  const confirmed = await confirm(author, [draft.interest, draft.offer]);
  const publication = await publishPage(author, confirmed, false);
  verify(publication.result.public_profile === null, "未开外链时生成了公开下载版");
  return publication;
}

export async function revise(author) {
  const old = await send(author, first);
  const changed = await save(author, old, { display_name: nextName, interest: nextInterest });
  verify(
    changed.state === "published" &&
      changed.interest.id === old.interest.id &&
      !changed.interest.confirmed &&
      changed.offer.confirmed,
    "续写没有保留旧版或没有重新请求确认",
  );
  const preview = await send(author, root + "/preview?view=owner&version=draft");
  noNeeds(changed, preview);
  await ownDraft(author);
  verify(
    preview.profile.owner.displayName === nextName &&
      preview.profile.facts.some((row) => row.text === nextInterest),
    "本人无法预览正在编辑的新稿",
  );
  return changed;
}
