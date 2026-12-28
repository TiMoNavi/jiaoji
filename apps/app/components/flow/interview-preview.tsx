import { useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { ProfileViews, PublicPageConsent } from "@jiaoji/feature-profile/panel";
import type { Interview } from "./use-interview";
import { Proceed } from "./interview-lead";

function Publication({ interview }: { interview: Interview }) {
  const { publisher, step, draft } = interview;
  const [error, fail] = useState("");
  const { submitting: posting, setSubmitting: setPosting } = interview;
  const publish = async () => {
    setPosting(true);
    fail("");
    try {
      interview.published(await publisher.publish());
    } catch (reason) {
      fail(errorText(reason));
    } finally {
      setPosting(false);
    }
  };
  return (
    <footer className="iv-post">
      <PublicPageConsent publisher={publisher} />
      {publisher.missingIntro && (
        <p>
          请先确认一句话介绍或一项兴趣。
          <button type="button" onClick={() => step.open("review")}>
            返回核对
          </button>
        </p>
      )}
      {!!draft.view?.pending.length && <p>尚未确认的 {draft.view.pending.length} 项不会发布。</p>}
      {error && <p role="alert">{error}</p>}
      <Proceed
        onClick={publish}
        disabled={posting || interview.busy || publisher.busy || publisher.missingIntro}
      >
        {posting ? "正在发布…" : "确认并发布"}
      </Proceed>
    </footer>
  );
}

export function InterviewPreview({ interview }: { interview: Interview }) {
  const { eventId, draft, step, publisher, shareChoices, setShareChoices } = interview;
  return (
    <section className="iv-preview" aria-label="预览与发布">
      <h1>别人会看到什么</h1>
      <ProfileViews
        view={draft.view!}
        eventId={eventId}
        page={step.page}
        publicPage={publisher.publicPage}
        confirmedSummaries={publisher.summaries.confirmed}
        shareChoices={shareChoices}
        onShareChoicesChange={setShareChoices}
      />
      <Publication interview={interview} />
    </section>
  );
}
