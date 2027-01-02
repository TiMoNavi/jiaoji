"use client";

import { useEffect, useMemo, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { InterviewEvent } from "./cards/evidence";
import { ReviewFacts } from "./cards/review";
import { carryRegistration, registrationSections } from "./registration";
import type { DraftView } from "./use-draft";

type Props = {
  eventId?: string;
  view: DraftView;
  apply: (next: DraftView) => void;
  onCount?: (count: number) => void;
  onLoading?: (busy: boolean) => void;
};

function useRegistration({ eventId, view, apply }: Props) {
  const [attempt, setAttempt] = useState(0);
  const { owner_id, draft_version } = view;
  const current = view.event?.id;
  const scope = useMemo(
    () => ({ owner_id, current, eventId, attempt }),
    [owner_id, current, eventId, attempt],
  );
  const [result, setResult] = useState<{ scope: typeof scope; error?: string }>();
  const ready = result?.scope === scope;
  const active = !!owner_id && !!eventId && current === eventId;
  useEffect(() => {
    if (!active || !eventId || ready) return;
    const owner = new AbortController();
    const snapshot = { owner_id, draft_version, event: { id: eventId } };
    void carryRegistration(snapshot, eventId, owner.signal).then(
      (next) => {
        if (owner.signal.aborted) return;
        setResult({ scope });
        if (next && next.draft_version > draft_version) apply(next);
      },
      (error) => {
        if (!owner.signal.aborted) setResult({ scope, error: errorText(error) });
      },
    );
    return () => owner.abort();
  }, [active, ready, scope, owner_id, eventId, draft_version, apply]);
  return {
    loading: active && !ready,
    error: ready ? result.error : undefined,
    retry: () => setAttempt((previous) => previous + 1),
  };
}

export function RegistrationReview(props: Props) {
  const { view, onCount, onLoading, eventId, apply } = props;
  const { loading, error, retry } = useRegistration(props);
  const sections = registrationSections(view);
  const count = sections.length;
  useEffect(() => {
    onLoading?.(loading);
  }, [loading, onLoading]);
  useEffect(() => {
    onCount?.(count);
  }, [count, onCount]);
  if (loading) return <p role="status">正在核对报名时填过的内容…</p>;
  if (!count && !error) return null;
  return (
    <section aria-label="之前填过的报名内容">
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={retry}>
            重新带入
          </button>
        </p>
      )}
      {count > 0 && (
        <p>
          你之前填过。这里的修改只影响画像，不会改动已交的报名表。核对并发布后，推荐才能使用你允许的内容。
        </p>
      )}
      <InterviewEvent.Provider value={eventId}>
        {sections.map(({ label, facts }) => (
          <div key={label}>
            <h3>{label}</h3>
            <ReviewFacts view={{ ...view, profile: { ...view.profile, facts } }} apply={apply} />
          </div>
        ))}
      </InterviewEvent.Provider>
    </section>
  );
}
