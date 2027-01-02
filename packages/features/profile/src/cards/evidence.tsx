import { createContext, useContext, type ReactNode } from "react";
import type { ProfileFirstStep, ProfileData } from "@jiaoji/schema";

const Evidence = createContext<ProfileFirstStep | null>(null);
export const InterviewDraft = createContext<ProfileData | undefined>(undefined);
export const InterviewEvent = createContext<string | undefined>(undefined);
export function InterviewEvidence({
  page,
  profile,
  eventId,
  children,
}: {
  page: ProfileFirstStep | null;
  profile?: ProfileData;
  eventId?: string;
  children: ReactNode;
}) {
  return (
    <Evidence.Provider value={page}>
      <InterviewEvent.Provider value={eventId}>
        <InterviewDraft.Provider value={profile}>{children}</InterviewDraft.Provider>
      </InterviewEvent.Provider>
    </Evidence.Provider>
  );
}

type Proof = ProfileFirstStep["evidence"][number];

export function originLabel(item: Proof) {
  if (item.registration) return "报名时填的";
  if (item.origin === "inferred") return "AI 推断";
  if (item.origin === "picked") return "你选的答案";
  if (item.origin === "material" || item.source.kind === "file" || item.source.kind === "link")
    return item.source.kind === "link" ? "本人提供的链接" : "本人提供的资料";
  if (item.origin === "said" || item.source.kind === "interview") return "访谈原话";
  return "本人填写";
}

export function FactSource({ id, quote }: { id: string; quote?: string }) {
  const page = useContext(Evidence);
  const item = page?.evidence.find((row) => row.id === id);
  const label = item ? originLabel(item) : "待核对出处";
  const excerpt = item?.quote || quote;
  return (
    <small className="pp-source">
      {label}
      {item?.edited ? " · 你已修改" : ""}
      {excerpt && <q>{excerpt}</q>}
    </small>
  );
}
