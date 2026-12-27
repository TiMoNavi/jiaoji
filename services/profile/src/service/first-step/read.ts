import { AppError } from "@jiaoji/server";
import { ProfileFirstStep, ResourceKind } from "@jiaoji/schema";
import { metaOf, sourceOf, type FactRow } from "../../model";
import { ensureSession, loadDraft } from "../draft";
import { profileHome } from "../home";
import type { ProfileRuntime } from "../runtime";
import type { Draft } from "../types";
import { guidance } from "./guide";
import { listSources } from "./sources";

function chosen(draft: Draft, id: string | undefined, block: "offers" | "interests" | "projects") {
  const row = id ? draft.rows.get(id) : undefined;
  if (!row || row.blockType !== block) return null;
  const category = ResourceKind.safeParse((row.data as { category?: unknown })?.category);
  return {
    id: row.id,
    text: row.text,
    confirmed: row.status === "confirmed",
    ...(block === "offers" && category.success ? { category: category.data } : {}),
  };
}

function proof(row: FactRow) {
  const meta = metaOf(row);
  const original = meta.original;
  return {
    id: row.id,
    source: original?.source ?? sourceOf(row),
    origin: original?.origin ?? meta.origin,
    quote: original?.quote ?? meta.quote,
    registration: meta.registration?.field,
    edited: Boolean(original || meta.registration?.edited),
    confirmed: row.status === "confirmed",
  };
}

export async function readFirstStep(
  runtime: ProfileRuntime,
  userId: string,
): Promise<ProfileFirstStep> {
  const { db, identity } = runtime;
  const [user, sources] = await Promise.all([identity.card(userId), listSources(runtime, userId)]);
  if (user?.status !== "active") throw new AppError("not_found", "账号不可用，请重新登录");
  return db.transaction(async (tx) => {
    const transaction = tx as unknown as typeof db;
    const session = await ensureSession(transaction, userId, true);
    const step = session.firstStep;
    const draft = await loadDraft(transaction, userId, runtime.selection);
    const { state } = await profileHome(transaction, userId);
    const facts = [...draft.rows.values()].filter(
      (row) => row.blockType !== "gallery" && row.blockType !== "contact",
    );
    return ProfileFirstStep.parse({
      ...guidance(step, draft, state === "published", runtime.selection?.event?.profile.lens.lens),
      ...sources,
      state,
      draft_version: draft.rev,
      display_name: step?.displayName ?? user.displayName,
      material_ids: step?.materialIds ?? null,
      offer: chosen(draft, step?.offerId, "offers"),
      interest: chosen(draft, step?.interestId, "interests"),
      made: chosen(draft, step?.madeId, "projects"),
      part: chosen(draft, step?.partId, "projects"),
      evidence: facts.map(proof),
    });
  });
}
