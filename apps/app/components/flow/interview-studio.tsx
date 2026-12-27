import { type ReactNode } from "react";
import { Eye } from "lucide-react";
import { ReviewFacts } from "@jiaoji/feature-profile/panel";
import { stages, type Stage } from "@/lib/interview-first";
import { InterviewQuick } from "./interview-quick";
import { InterviewMaterials } from "./interview-materials";
import { InterviewPhotos } from "./interview-photos";
import type { Interview } from "./use-interview";
import "./interview-studio.css";

const labels: Record<Stage, string> = {
  quick: "快填",
  sources: "材料",
  chat: "访谈",
  photos: "照片",
  review: "核对",
};

function StageLinks({ interview }: { interview: Interview }) {
  const { step, setViewing, draft } = interview;
  const first =
    !step.page?.material_ids && !interview.thread.entries.length && step.page?.next !== "interview";
  return (
    <nav className="iv-nav" aria-label="制作画像">
      {stages.map((key) => (
        <button
          type="button"
          key={key}
          aria-current={step.current === key ? "step" : undefined}
          disabled={step.saving || (first && key === "chat")}
          onClick={() => step.open(key)}
        >
          {labels[key]}
        </button>
      ))}
      <button type="button" disabled={!draft.view} onClick={() => setViewing(true)}>
        <Eye size={16} aria-hidden />
        预览
      </button>
    </nav>
  );
}

function Review({ interview }: { interview: Interview }) {
  const { draft, setViewing, step } = interview;
  const view = draft.view!;
  const pending = view.pending.length;
  return (
    <section className="iv-sheet">
      <header>
        <h1>发布前，逐条看一遍</h1>
        <p>
          {pending ? `还有 ${pending} 条待确认，暂时不会发布。` : "只会发布已确认的内容。"}
          改过的文字由你做主，AI 不会改回去。
        </p>
      </header>
      {interview.publisher.missingIntro && (
        <p>
          确认一句话介绍或一项兴趣后就可以发布。
          <button type="button" onClick={() => step.open("quick")}>
            去快填补介绍或兴趣
          </button>
        </p>
      )}
      <ReviewFacts view={view} apply={draft.apply} />
      <div className="iv-inline">
        <button
          type="button"
          onClick={() => step.open(step.page?.next === "materials" ? "quick" : "chat")}
        >
          {step.page?.next === "materials" ? "去快填" : "回到访谈"}
        </button>
        <button type="button" className="tp-primary" onClick={() => setViewing(true)}>
          预览并发布
        </button>
      </div>
    </section>
  );
}

function errorState({ draft, step }: Interview) {
  if (draft.failed)
    return (
      <p className="iv-alert" role="alert">
        未能读取个人草稿。
        <button type="button" onClick={() => void draft.refresh()}>
          重新加载画像
        </button>
      </p>
    );
  if (step.error)
    return (
      <p className="iv-alert" role="alert">
        {step.error}{" "}
        <button type="button" onClick={step.retry}>
          重新读取资料
        </button>
      </p>
    );
  if (!step.current || !draft.view)
    return (
      <p className="iv-alert" role="status">
        正在恢复个人草稿…
      </p>
    );
}

function StageBody({ interview }: { interview: Interview }) {
  const { step, draft } = interview;
  const { page, current } = step;
  if (!draft.view || !current) return null;
  return (
    <>
      {page && (
        <div hidden={current !== "quick"}>
          <InterviewQuick interview={interview} page={page} />
        </div>
      )}
      {page && current === "sources" && <InterviewMaterials interview={interview} page={page} />}
      {current === "photos" && (
        <InterviewPhotos interview={interview} profile={draft.view.profile} />
      )}
      {current === "review" && <Review interview={interview} />}
    </>
  );
}

export function InterviewStudio({
  interview,
  children,
}: {
  interview: Interview;
  children: ReactNode;
}) {
  const { step } = interview;
  return (
    <div className="iv-studio">
      <StageLinks interview={interview} />
      {errorState(interview)}
      <div className="iv-scroll" hidden={step.current === "chat"}>
        <StageBody interview={interview} />
      </div>
      <div className="iv-thread" hidden={step.current !== "chat"}>
        {children}
      </div>
    </div>
  );
}
