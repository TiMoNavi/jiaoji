import assert from "node:assert/strict";
import { enter, journal, review } from "./profile/common.mjs";
import { interview, portrait, reopenInterview } from "./profile/interview.mjs";
import { alreadyPublished, publishDraft } from "./profile/publication.mjs";
import { completeDraft, headline, manual } from "./profile/writing.mjs";

// 访谈和选图分别可能触发付费，在本机由主代理单独调度。其他步骤不点起草按钮。
export { interview, portrait, reopenInterview };

export async function publishMaker(c) {
  if (journal(c).makerPublished) return;
  assert(journal(c).portrait, "先完成林禾的选图或保留审核提示");
  const page = await review(c);
  if (await alreadyPublished(c, "maker", page)) return;
  await completeDraft(c, page);
  await publishDraft(c, "maker", page);
}

async function write(c, role) {
  if (journal(c)[role + "Published"]) return;
  const page = await enter(c, role);
  if (await alreadyPublished(c, role, page)) return;
  await manual(c, role, page);
  await headline(c, role, page);
  await publishDraft(c, role, page);
}

export async function writePeers(c) {
  for (const role of ["partner", "later", "visitor"]) await write(c, role);
}

export async function compose(c) {
  await interview(c);
  await portrait(c);
  await publishMaker(c);
  await writePeers(c);
}
