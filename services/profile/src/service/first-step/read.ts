import { AppError } from "@jiaoji/server";
import { ProfileFirstStep, ResourceKind } from "@jiaoji/schema";
import { metaOf, sourceOf, type FactRow } from "../../model";
import { prefetchLens } from "../lens";
import { openDraft } from "../open-draft";
import { profileHome } from "../home";
import { confirmSelection } from "../event";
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
  const { db } = runtime;
  const [prefetched, sources] = await Promise.all([
    prefetchLens(runtime, userId),
    listSources(runtime, userId),
  ]);
  const { user } = prefetched;
  if (user?.status !== "active") throw new AppError("not_found", "账号不可用，请重新登录");
  const result = await db.transaction(async (tx) => {
    const transaction = tx as unknown as typeof db;
    const { session, draft } = await openDraft(runtime, transaction, userId, prefetched);
    const step = session.firstStep;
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
  await confirmSelection(runtime, prefetched);
  return result;
}
