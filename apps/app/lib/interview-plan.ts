import type { ProfileFirstStep, ResourceKind, SaveProfileFirstStep } from "@jiaoji/schema";
import type { DraftView } from "@jiaoji/feature-profile/use-draft";

const order = [
  "welcome",
  "sources",
  "made",
  "part",
  "offer",
  "need",
  "photos",
  "review",
  "preview",
] as const;
export type Question = "made" | "part" | "offer" | "interest" | "headline";
export type Stage = (typeof order)[number] | Question | "chat";
const stages = new Set<string>([...order, "interest", "headline", "chat"]);
const isStep = (value: string): value is Stage => stages.has(value);

export function restoreSteps(
  current: string | null,
  history: string | null,
  direct: boolean,
): Stage[] {
  if (direct) return ["welcome", "review"];
  if (!current || !isStep(current) || current === "welcome") return ["welcome"];
  const saved = history?.split(",").filter(isStep) ?? [];
  if (saved[0] === "welcome" && saved.at(-1) === current && saved.length === new Set(saved).size)
    return saved;
  return ["welcome", current];
}

export function openStep(steps: Stage[], stage: Stage) {
  if (steps.at(-1) === "review" && !["welcome", "review", "preview"].includes(stage))
    return [...steps.filter((item) => item !== stage), stage];
  const index = steps.indexOf(stage);
  return index < 0 ? [...steps, stage] : steps.slice(0, index + 1);
}

export function reviewable(view: DraftView) {
  return view.profile.facts.filter(
    (fact) => !["gallery", "seeking", "contact"].includes(fact.block),
  );
}

export function profileGaps(page: ProfileFirstStep, view: DraftView, askNeed: boolean) {
  const facts = reviewable(view);
  const prior = facts.filter((row) => !view.registration?.[row.id]);
  const work = prior.filter((row) => ["projects", "featured", "experience"].includes(row.block));
  const published = !!view.published_no;
  const answered = (block: string) => prior.some((row) => row.block === block);
  const photos = !!view.profile.owner.avatar || view.profile.facts.some((row) => row.data.image);
  return {
    welcome: true,
    sources:
      !published &&
      (page.material_ids === null ||
        page.next === "quick_fill" ||
        (!prior.length && !page.made && !page.part && !page.offer && !page.interest)) &&
      !page.material_ids?.length,
    made: !published && !page.made && !work.some((row) => row.id !== page.part?.id),
    part:
      !published && !page.part && !work.some((row) => row.data.position || row.data.contribution),
    offer: !published && !page.offer && !answered("offers"),
    need: askNeed,
    photos: !published && !photos,
    review: true,
    preview: true,
  };
}

export function nextSteps(steps: Stage[], gaps: ReturnType<typeof profileGaps>): Stage[] {
  const current = steps.at(-1)!;
  if (current === "preview") return [];
  if (current === "review") return ["preview"];
  if (steps.includes("review") || current === "headline") return ["review", "preview"];
  const after = current === "interest" || current === "chat" ? "offer" : current;
  return order.slice(order.indexOf(after) + 1).filter((step) => gaps[step]);
}

export function answerChange(
  page: ProfileFirstStep,
  key: Question | "display_name",
  value: string,
  category?: ResourceKind,
): SaveProfileFirstStep {
  const text = value.trim();
  if (!text) throw new Error("写好后再保存，也可以先跳过。");
  const answer =
    key === "offer" ? { offer: { text, ...(category ? { category } : {}) } } : { [key]: text };
  return {
    draft_version: page.draft_version,
    ...(page.material_ids === null ? { material_ids: [] } : {}),
    ...answer,
  };
}
