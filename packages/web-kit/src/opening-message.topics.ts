"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ApiFailure, draftApplication, readApplicationTopics } from "@jiaoji/api-client";
import {
  ApplicationSource,
  isDraftSource,
  type ApplicationDraft,
  type ApplicationTopic,
  type ApplicationTopics,
} from "@jiaoji/schema";
import type { EventPeer } from "./contacts";
import { hideContacts } from "./components/flow/store";
import { reviewVisible } from "./lib/visible-review";

export type DraftProps = {
  source?: EventPeer;
  busy: boolean;
  supplement?: boolean;
  draft?: { value?: string; edit: (value: string) => void };
};

export function applicationReference(source?: EventPeer) {
  return ApplicationSource.safeParse({
    event_id: source?.eventId,
    target_id: source?.targetId,
    recommendation_id: source?.recommendationId,
    origin: source?.origin,
  }).data;
}

export function containsContact(value: string) {
  return hideContacts(value) !== value || /［.+?已隐藏］/u.test(value);
}

function safe(text: string) {
  return !containsContact(text) && isDraftSource(text);
}

export async function availableTopics(source: EventPeer, signal: AbortSignal) {
  const reference = applicationReference(source);
  if (!reference) throw new Error("请重新打开申请");
  const topics = await readApplicationTopics(reference, signal);
  for (const item of topics.items)
    if (!item.mine || !item.theirs || ![item.label, item.mine, item.theirs].every(safe))
      throw new Error("这条话题暂不可用");
  return topics;
}

type Selection = { item: ApplicationTopic; revision: string };
type Finish = (draft?: ApplicationDraft, changed?: boolean) => void;

function matches(value: ApplicationDraft, selection?: Selection) {
  if (![value.message, value.mine, value.theirs, value.need ?? value.mine].every(safe))
    return false;
  if (!selection) return true;
  const { item } = selection;
  if (item.kind === "mine") return item.mine === value.need && item.theirs === value.theirs;
  if (item.kind === "theirs") return item.mine === value.mine && item.theirs === value.need;
  return !value.need && item.mine === value.mine && item.theirs === value.theirs;
}

// 每次编辑、切换话题、换人或离开都废弃之前的回应，即使底层没有中止网络请求。
export function draftRequests() {
  let current: AbortController | undefined;
  function cancel() {
    current?.abort();
    current = undefined;
  }
  async function start(source: EventPeer, variant: number, finish: Finish, selection?: Selection) {
    cancel();
    const ref = applicationReference(source);
    if (!ref || (ref.origin && !selection)) return;
    const controller = (current = new AbortController());
    await Promise.resolve();
    if (controller.signal.aborted) return;
    const choice = selection && { topic: selection.item.kind, revision: selection.revision };
    try {
      const value = await draftApplication({ ...ref, variant, ...choice }, controller.signal);
      if (!controller.signal.aborted) finish(matches(value, selection) ? value : undefined);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiFailure && error.code === "conflict") finish(undefined, true);
      else finish();
    } finally {
      if (current === controller) current = undefined;
    }
  }
  return { start, cancel };
}

type Saved = Selection & { draft: ApplicationDraft };
// 复核画像会重挂编辑框。同一申请的上层 useState setter 保持不变，关闭再开才会换。
// 这里只记这个编辑会话是否已读过话题，不保存正文、人物或活动编号。
const reviewedEditors = new WeakSet<(value: string) => void>();
export type DraftStatus =
  | "checking"
  | "choose"
  | "loading"
  | "edited"
  | "changed"
  | "failed"
  | "unavailable"
  | ApplicationDraft;

function automaticChoice(topics: ApplicationTopics) {
  if (topics.automatic !== "mine") return;
  const item = topics.items.find(({ kind }) => kind === "mine");
  if (item) return { item, revision: topics.revision };
}

function useText({ draft }: DraftProps) {
  const [local, setLocal] = useState("");
  const manual = useRef(draft?.value !== undefined);
  const saved = useRef<Saved | undefined>(undefined);
  const update = draft?.edit ?? setLocal;
  const editor = useRef(update);
  const [status, setStatus] = useState<DraftStatus>("checking");
  const [queue] = useState(draftRequests);
  function edit(note: string) {
    queue.cancel();
    manual.current = true;
    saved.current = undefined;
    setStatus("edited");
    update(note);
  }
  // 上层草稿只存手写。换版重挂的编辑框不能把未经编辑的起草结果误当作本人填写。
  const value = typeof status === "string" ? (draft?.value ?? local) : status.message;
  return { value, manual, saved, status, setStatus, queue, edit, editor };
}

function useChoice(props: DraftProps, text: ReturnType<typeof useText>) {
  const [selected, select] = useState<Selection>();
  const [invalid, invalidate] = useState(false);
  const variant = useRef(0);
  function write(choice: Selection, repeat = false) {
    if (props.busy || !props.source || document.hidden) return;
    if (!repeat) variant.current = 0;
    text.saved.current = undefined;
    select(choice);
    text.setStatus("loading");
    void text.queue.start(
      props.source,
      variant.current++ % 101,
      (draft, changed) => {
        if (document.hidden) return;
        if (!draft) {
          text.setStatus(changed ? "unavailable" : "failed");
          if (changed) {
            select(undefined);
            invalidate(true);
          }
          return;
        }
        text.saved.current = { ...choice, draft };
        text.setStatus(draft);
      },
      choice,
    );
  }
  const suggest = () => selected && write(selected, true);
  return { selected, select, invalid, write, suggest };
}

type Review = {
  ready: (topics: ApplicationTopics) => void;
  hide: () => void;
  fail: () => void;
  changed: () => void;
};

function topicReview(source: EventPeer, review: Review) {
  let pending: ((result?: ApplicationTopics) => void) | undefined;
  function settle(result?: ApplicationTopics) {
    pending?.(result);
    pending = undefined;
  }
  function watch(initialDelay = 0) {
    return reviewVisible({
      initialDelay,
      read: (signal) => availableTopics(source, signal),
      accept(fresh) {
        review.ready(fresh);
        settle(fresh);
        return true;
      },
      fail() {
        review.fail();
        settle();
      },
      conceal() {
        review.hide();
        settle();
      },
    });
  }
  let end = watch(25);
  function stop() {
    end();
    settle();
  }
  function refresh() {
    stop();
    return new Promise<ApplicationTopics | undefined>((resolve) => {
      pending = resolve;
      end = watch();
    });
  }
  return { stop, refresh };
}

function observeTopics(source: EventPeer, review: Review) {
  const watch = topicReview(source, review);
  const changed = () => {
    stop();
    review.changed();
  };
  const storage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith("jiaoji-account")) changed();
  };
  const focus = () => {
    if (!document.hidden) void watch.refresh();
  };
  window.addEventListener("focus", focus);
  window.addEventListener("jiaoji-account", changed);
  window.addEventListener("storage", storage);
  function stop() {
    watch.stop();
    window.removeEventListener("focus", focus);
    window.removeEventListener("jiaoji-account", changed);
    window.removeEventListener("storage", storage);
  }
  return { stop, refresh: watch.refresh };
}

function useTopicResult(text: ReturnType<typeof useText>, choice: ReturnType<typeof useChoice>) {
  const [topics, setTopics] = useState<ApplicationTopics>();
  const revision = useRef<string | undefined>(undefined);
  const visible = useRef(false);
  const ready = useEffectEvent((fresh: ApplicationTopics) => {
    const previous = revision.current;
    if (visible.current && previous === fresh.revision) return;
    const automatic = reviewedEditors.has(text.editor.current) ? undefined : automaticChoice(fresh);
    reviewedEditors.add(text.editor.current);
    visible.current = true;
    revision.current = fresh.revision;
    setTopics(fresh);
    if (previous && previous !== fresh.revision) {
      text.queue.cancel();
      choice.select(undefined);
      text.saved.current = undefined;
      return text.setStatus("changed");
    }
    const saved = text.saved.current;
    if (saved && saved.revision === fresh.revision) {
      choice.select(saved);
      return text.setStatus(saved.draft);
    }
    if (text.manual.current) return text.setStatus("edited");
    if (automatic) choice.write(automatic);
    else text.setStatus("choose");
  });
  return { topics, setTopics, ready, visible };
}

function useReviewState(text: ReturnType<typeof useText>, choice: ReturnType<typeof useChoice>) {
  const { topics, setTopics, ready, visible } = useTopicResult(text, choice);
  const [expired, expire] = useState(false);
  const hide = useEffectEvent(() => {
    reviewedEditors.add(text.editor.current);
    visible.current = false;
    text.queue.cancel();
    setTopics(undefined);
    choice.select(undefined);
    text.setStatus("checking");
  });
  const changed = useEffectEvent(() => {
    hide();
    text.manual.current = false;
    text.saved.current = undefined;
    expire(true);
  });
  const fail = useEffectEvent(() => {
    hide();
    text.saved.current = undefined;
    text.setStatus("unavailable");
  });
  return { topics, expired, ready, hide, changed, fail };
}

type Observation = ReturnType<typeof observeTopics>;

function useBeforeSend(text: ReturnType<typeof useText>, observing: { current?: Observation }) {
  const [checking, setChecking] = useState(false);
  const pending = useRef(false);
  async function verify() {
    const saved = text.saved.current;
    // 复核刚刚撤下自动稿时，旧按钮可能还没完成重绘，不能把旧值重新解释成手写。
    if (!saved) return typeof text.status === "string" && text.manual.current;
    if (saved.draft !== text.status || saved.draft.message !== text.value) return false;
    if (document.hidden || pending.current || !observing.current) return false;
    pending.current = true;
    setChecking(true);
    try {
      const fresh = await observing.current.refresh();
      return !document.hidden && saved === text.saved.current && fresh?.revision === saved.revision;
    } finally {
      pending.current = false;
      setChecking(false);
    }
  }
  return { checking, verify };
}

function useTopicWatch(
  props: DraftProps,
  text: ReturnType<typeof useText>,
  choice: ReturnType<typeof useChoice>,
) {
  const { topics, expired, ready, hide, changed, fail } = useReviewState(text, choice);
  const { source, busy, supplement } = props;
  const enabled = !!applicationReference(source) && !supplement;
  const { queue } = text;
  const observing = useRef<Observation | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !source || busy || expired || choice.invalid) return;
    const watch = observeTopics(source, { ready, hide, changed, fail });
    observing.current = watch;
    return () => {
      queue.cancel();
      watch.stop();
      observing.current = undefined;
    };
  }, [
    enabled,
    source?.eventId,
    source?.targetId,
    source?.recommendationId,
    source?.origin,
    busy,
    expired,
    choice.invalid,
    queue,
  ]);
  const available = text.status !== "unavailable" && !expired && !choice.invalid;
  function cancel() {
    queue.cancel();
    observing.current?.stop();
    observing.current = undefined;
  }
  return { topics, available, expired, enabled, cancel, observing };
}

export function useDraft(props: DraftProps) {
  const text = useText(props);
  const choice = useChoice(props, text);
  const { topics, available, expired, enabled, cancel, observing } = useTopicWatch(
    props,
    text,
    choice,
  );
  return {
    ...useBeforeSend(text, observing),
    value: text.value,
    edit: text.edit,
    status: text.status,
    cancel,
    enabled,
    expired,
    topics: available ? topics : undefined,
    pick: (item: ApplicationTopic) =>
      available && topics && choice.write({ item, revision: topics.revision }),
    selected: available ? choice.selected?.item.kind : undefined,
    suggest: choice.suggest,
  };
}
