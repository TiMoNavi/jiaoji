import { useRef, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { ReviewFacts } from "@jiaoji/feature-profile/panel";
import { draftPath, type DraftView } from "@jiaoji/feature-profile/use-draft";
import { reviewable } from "@/lib/interview-plan";
import { InterviewLead, Proceed, Talk } from "./interview-lead";
import { SavedNeeds } from "./interview-need";
import { DisplayName } from "./interview-welcome";
import type { Interview } from "./use-interview";

type Props = { interview: Interview };

function useConfirmVisible(interview: Interview) {
  const { eventId, step, draft } = interview;
  const { submitting: busy, setSubmitting: setBusy } = interview;
  const pending = reviewable(draft.view!).filter((fact) => fact.status === "draft");
  const [error, fail] = useState("");
  const lock = useRef(false);
  async function preview() {
    if (lock.current) return;
    if (!pending.length) return step.next();
    lock.current = true;
    setBusy(true);
    fail("");
    try {
      const facts = pending.map((fact) => fact.id);
      const next = await api<DraftView>(
        draftPath("facts/confirm", eventId),
        "POST",
        { facts },
        AbortSignal.timeout(15000),
      );
      draft.apply(next);
      if (
        !facts.every((id) =>
          next.profile.facts.some((fact) => fact.id === id && fact.status === "confirmed"),
        )
      )
        throw new Error("草稿有变化，请再核对一下。");
      step.next();
    } catch (reason) {
      fail(errorText(reason));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { count: pending.length, busy, error, preview };
}

function Introduction({ interview }: Props) {
  const { step, draft } = interview;
  const rows = reviewable(draft.view!);
  const hasIntro = rows.some((row) => row.block === "cover" || row.block === "interests");
  if (hasIntro) return null;
  return (
    <div className="iv-summary iv-saved">
      <p>写一句介绍或一项兴趣，确认后就能发布。</p>
      <div className="iv-picks">
        <button type="button" onClick={() => step.open("headline")}>
          补一句介绍
        </button>
        <button type="button" onClick={() => step.open("interest")}>
          只写一项兴趣
        </button>
      </div>
    </div>
  );
}

function Additions({ interview }: Props) {
  const { step, draft } = interview;
  const rows = reviewable(draft.view!);
  const has = (block: string) => rows.some((row) => row.block === block);
  return (
    <div className="iv-alternatives">
      <button type="button" onClick={() => step.open("sources")}>
        核对资料
      </button>
      <button type="button" onClick={() => step.open("photos")}>
        选照片
      </button>
      {!step.page?.made && (
        <button type="button" onClick={() => step.open("made")}>
          补充经历
        </button>
      )}
      {!step.page?.part && (
        <button type="button" onClick={() => step.open("part")}>
          补充分工
        </button>
      )}
      {!has("offers") && (
        <button type="button" onClick={() => step.open("offer")}>
          能帮什么
        </button>
      )}
      {!has("cover") && has("interests") && (
        <button type="button" onClick={() => step.open("headline")}>
          补一句介绍
        </button>
      )}
      <Talk interview={interview} />
    </div>
  );
}

export function InterviewReview({ interview }: Props) {
  const { draft, step } = interview;
  const [editing, edit] = useState(false);
  const { count, busy, preview, error } = useConfirmVisible(interview);
  const view = draft.view!;
  return (
    <section className="iv-sheet iv-step iv-review" inert={busy || undefined}>
      <InterviewLead title="先核对一遍内容">
        不对的直接改，发布以后也能改。只会发布已确认的内容。
      </InterviewLead>
      <DisplayName interview={interview} onEdit={edit} />
      <Introduction interview={interview} />
      {!!reviewable(view).length && <ReviewFacts view={view} apply={draft.apply} />}
      <SavedNeeds interview={interview} />
      <Additions interview={interview} />
      <div className="iv-actions">
        {error && (
          <p role="alert">
            {error}{" "}
            <button type="button" onClick={() => void draft.refresh()}>
              重新读取
            </button>
          </p>
        )}
        {count > 50 ? (
          <p>待确认内容较多，请先逐项核对。</p>
        ) : (
          <Proceed onClick={preview} disabled={busy || interview.busy || editing}>
            {busy ? "正在确认…" : count ? `都对，确认 ${count} 项再预览` : "都对，看看效果"}
          </Proceed>
        )}
        {count > 0 && (
          <button type="button" onClick={step.next} disabled={busy || editing}>
            只看已确认的内容
          </button>
        )}
      </div>
    </section>
  );
}
