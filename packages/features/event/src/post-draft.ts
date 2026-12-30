import { useEffect, useRef, useState } from "react";
import {
  POST_BODY_MAX,
  Uuid,
  originalSource,
  originalWidgetId,
  type PostKind,
} from "@jiaoji/schema";
import { plazaRequest } from "./plaza-api";
import type { EditorProps } from "./post-editor-state";

export function draftKey(eventId: string, userId: string, instanceId?: string) {
  if (!Uuid.safeParse(userId).success || !Uuid.safeParse(eventId).success) return null;
  if (instanceId !== undefined && !Uuid.safeParse(instanceId).success) return null;
  const original = `jiaoji:event-draft:${eventId}:${userId}`;
  return !instanceId || instanceId === originalWidgetId(originalSource("posting"))
    ? original
    : original + ":" + instanceId;
}

export function parseDraft(
  raw: string | null,
  organizer: boolean,
): { body: string; kind: PostKind } | null {
  if (!raw) return null;
  try {
    const value: { body?: unknown; kind?: unknown } = JSON.parse(raw);
    if (typeof value?.body !== "string" || !value.body.trim() || value.body.length > POST_BODY_MAX)
      return null;
    if (value.kind !== "post" && !(organizer && value.kind === "announcement")) return null;
    return { body: value.body, kind: value.kind };
  } catch {
    return null;
  }
}

async function draftOwner(eventId: string, signal: AbortSignal, instanceId?: string) {
  const account = await plazaRequest<{ id: string }>("/account/me", "GET", undefined, signal);
  return draftKey(eventId, account.id, instanceId);
}

export function writeDraft(key: string, body: string, kind: PostKind) {
  try {
    if (body.trim()) window.localStorage.setItem(key, JSON.stringify({ body, kind }));
    else window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

type Restore = (body: string, kind: PostKind) => void;

function useDraftOwner({ eventId, instanceId, organizer, post }: EditorProps, restore: Restore) {
  const [key, setKey] = useState<string | null | undefined>(post ? null : undefined);
  useEffect(() => {
    if (post) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]);
    // 旧版只按活动保存，无法证明是本人的文字，因此不读取旧键。
    draftOwner(eventId, signal, instanceId)
      .then((key) => {
        if (controller.signal.aborted) return;
        const draft = key && parseDraft(window.localStorage.getItem(key), organizer);
        if (draft) restore(draft.body, draft.kind);
        setKey(key);
      })
      .catch(() => {
        if (!controller.signal.aborted) setKey(null);
      });
    return () => controller.abort();
  }, [eventId, instanceId, organizer, post]);
  return key;
}

export function usePostDraft(props: EditorProps) {
  const [body, changeBody] = useState(props.post?.body ?? "");
  const [kind, changeKind] = useState<PostKind>(props.post?.kind ?? props.kind ?? "post");
  const dirty = useRef(false);
  const [restored, setRestored] = useState(false);
  const [failed, setFailed] = useState(false);
  const key = useDraftOwner(props, (body, kind) => {
    changeBody(body);
    changeKind(kind);
    setRestored(true);
  });
  useEffect(() => {
    if (key && dirty.current) setFailed(!writeDraft(key, body, kind));
  }, [key, body, kind]);
  const draftUnavailable = !props.post && (key === null || failed);
  return {
    body,
    setBody: (body: string) => {
      dirty.current = true;
      setRestored(false);
      changeBody(body);
    },
    kind,
    setKind: (kind: PostKind) => {
      dirty.current = true;
      changeKind(kind);
    },
    key,
    restored,
    loading: key === undefined,
    draftUnavailable,
  };
}
