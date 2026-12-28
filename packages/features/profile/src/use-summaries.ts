"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { requestSummaries, sourcesForReview, type Suggestion, type SummaryTarget } from "./summary";
import { usePreviewOwner } from "./preview-owner";
import type { DraftView } from "./use-draft";

type Source = { target: SummaryTarget; originals: ReturnType<typeof sourcesForReview> };
type Review = { source: Source; loading: boolean; items: Suggestion[]; error?: string };

function useReview(source: Source) {
  const owner = usePreviewOwner();
  const [review, set] = useState<Review>();
  const controller = useRef<AbortController | null>(null);
  function stop() {
    controller.current?.abort();
    controller.current = null;
  }
  useEffect(() => stop, [source]);
  const reset = () => {
    stop();
    set(undefined);
  };
  async function write() {
    if (
      !owner ||
      owner.id !== source.target.accountId ||
      controller.current ||
      !source.originals.length
    )
      return;
    const request = new AbortController();
    controller.current = request;
    set({ source, items: [], loading: true });
    try {
      const items = await owner.write(request.signal, (signal) =>
        requestSummaries(source.target, source.originals, signal),
      );
      if (!request.signal.aborted) set({ source, items, loading: false });
    } catch (reason) {
      if (!request.signal.aborted)
        set({ source, items: [], loading: false, error: errorText(reason) });
    } finally {
      if (controller.current === request) controller.current = null;
    }
  }
  return { current: review?.source === source ? review : undefined, set, write, reset };
}

export function useSummaries(draft: DraftView | null, target: SummaryTarget) {
  const source = useMemo(
    () => ({ target, originals: sourcesForReview(draft, target) }),
    [draft, target],
  );
  const { current, set, write, reset } = useReview(source);
  const confirmed = useMemo(
    () => current?.items.filter((choice) => choice.chosen).map(({ item }) => item) ?? [],
    [current],
  );
  function choose(id: string, chosen: boolean) {
    set((review) => {
      if (!review || review.source !== source || review.loading) return review;
      const items = review.items.map((entry) =>
        entry.item.fact_id === id ? { ...entry, chosen } : entry,
      );
      return { ...review, items };
    });
  }
  return { count: source.originals.length, current, confirmed, write, reset, choose };
}
