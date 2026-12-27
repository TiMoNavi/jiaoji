import { useEffect, useRef, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { ProfilePaper } from "@jiaoji/web-kit/profile/profile-paper";
import { InterviewMaterials } from "./interview-materials";
import { InterviewNeed } from "./interview-need";
import { InterviewPhotos } from "./interview-photos";
import { InterviewPreview } from "./interview-preview";
import { InterviewQuestion } from "./interview-question";
import { InterviewReview } from "./interview-review";
import { InterviewWelcome, leaveInterview } from "./interview-welcome";
import type { Interview } from "./use-interview";
import "./interview-studio.css";

type Props = { interview: Interview };

function GoBack({ interview: { step, busy } }: Props) {
  return step.index > 1 ? (
    <button type="button" onClick={step.back} disabled={busy}>
      <ChevronLeft aria-hidden size={17} /> 返回
    </button>
  ) : (
    <span>做画像</span>
  );
}

function Progress({ interview }: Props) {
  const { step, busy } = interview;
  const { index, total, current } = step;
  return (
    <div className="iv-bar">
      <GoBack interview={interview} />
      <div
        className="iv-progress"
        role="progressbar"
        aria-label="制作画像"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={index}
      >
        {Array.from({ length: total }, (_, i) => (
          <i key={i} data-done={i < index || undefined} />
        ))}
      </div>
      <span>
        {index} / {total}
      </span>
      {current !== "welcome" && (
        <button
          type="button"
          className="iv-later"
          disabled={busy}
          onClick={() => leaveInterview(interview)}
        >
          稍后继续
        </button>
      )}
    </div>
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
  if (!step.page || !draft.view)
    return (
      <p className="iv-alert" role="status">
        正在恢复个人草稿…
      </p>
    );
}

function StepBody({ interview }: Props) {
  const { step, draft } = interview;
  switch (step.current) {
    case "welcome":
      return <InterviewWelcome interview={interview} />;
    case "sources":
      return <InterviewMaterials interview={interview} page={step.page!} />;
    case "need":
      return <InterviewNeed interview={interview} />;
    case "photos":
      return <InterviewPhotos interview={interview} profile={draft.view!.profile} />;
    case "review":
      return <InterviewReview interview={interview} />;
    case "preview":
      return <InterviewPreview interview={interview} />;
    case "chat":
      return null;
    default:
      return <InterviewQuestion interview={interview} question={step.current} />;
  }
}

export function InterviewStudio({ interview, children }: Props & { children: ReactNode }) {
  const { current } = interview.step;
  const error = errorState(interview);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error || !region.current || current === "chat") return;
    region.current.scrollTop = 0;
    const heading = region.current.querySelector("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [current, !!error]);
  return (
    <section className="iv-studio" aria-label="制作画像" data-interview-step={current}>
      {error ?? (
        <>
          <Progress interview={interview} />
          {current === "chat" ? (
            <div className="iv-thread">{children}</div>
          ) : (
            <div className="iv-scroll" ref={region} key={current}>
              <StepBody interview={interview} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function InterviewSidebar({ interview }: Props) {
  const { view } = interview.draft;
  const profile = view?.profile;
  return (
    <aside className="iv-sidebar" aria-label="本人草稿">
      <header>
        <strong>我的画像草稿</strong>
        <p>只有你能看。核对后，发布时再决定展示范围。</p>
      </header>
      {profile?.facts.length ? (
        <ProfilePaper profile={profile} />
      ) : (
        <div>
          <img src="/avatars/default-rect.png" alt="" width={86} height={114} />
          <h2>{interview.step.page?.display_name || interview.mine.name}</h2>
          <p>说说你最近做的事，或写下一项兴趣，草稿就会出现在这里。</p>
        </div>
      )}
    </aside>
  );
}
