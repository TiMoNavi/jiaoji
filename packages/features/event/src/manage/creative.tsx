import { useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import type { OwnedEvent } from "@jiaoji/schema";
import { Poster } from "../poster";
import { PosterBackground, usePosterBackground } from "../poster-background";
import { Suggestion } from "../create-event/suggestion";
import { useEventEditor } from "../create-event/editor";
import type { Workspace } from "../manage";
import { Sheet } from "./ui";

async function continueEventChat(event: OwnedEvent) {
  const signal = AbortSignal.timeout(15000);
  const [chat, account] = await Promise.all([
    api<{ id: string }>("/events/" + event.id + "/conversation", "POST", undefined, signal),
    api<{ id: string }>("/account/me", "GET", undefined, signal),
  ]);
  localStorage.setItem(
    "jiaoji-event-chat-target",
    JSON.stringify({
      eventId: event.id,
      conversationId: chat.id,
      ask: "我想继续修改这场已发布的活动，请先读取当前活动内容。",
    }),
  );
  localStorage.setItem(
    "jiaoji-agent:event:" + account.id,
    JSON.stringify({ conversationId: chat.id, entries: [], round: 0 }),
  );
  window.location.assign("/organizer/new/chat");
}

export function ContinueEditing({ event }: { event: OwnedEvent }) {
  const [error, show] = useState("");
  const [busy, waiting] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ap-link"
        disabled={busy}
        onClick={() => {
          waiting(true);
          void continueEventChat(event).catch((reason) => {
            show(errorText(reason));
            waiting(false);
          });
        }}
      >
        {busy ? "正在打开…" : "AI 对话修改"}
      </button>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </>
  );
}

export function PosterEditor({ event, onChange, route }: Workspace) {
  const background = usePosterBackground();
  const [busy, wait] = useState(false);
  const url = event.code ? window.location.origin + "/e/" + event.code : null;
  async function save() {
    wait(true);
    try {
      onChange(await background.save(event));
      route.close();
    } catch {
      // 上传组件保留选中的图片，并在原处展示失败原因和重试按钮。
      wait(false);
    }
  }
  return (
    <Sheet title="海报背景" close={() => route.close()} busy={busy}>
      <div className="org-print">
        <Poster
          id="background"
          eventId={event.id}
          posterId={event.settings.poster_id}
          info={event.info}
          code={event.code}
          preview={background.preview}
          url={url}
        />
      </div>
      <PosterBackground
        background={background}
        hasImage={!!event.settings.poster_id}
        disabled={busy}
        onSave={() => void save()}
      />
    </Sheet>
  );
}

export function DraftProposal({ event, onChange, route, roster }: Workspace) {
  const editor = useEventEditor({
    event,
    roster,
    onSaved(saved) {
      onChange(saved);
      route.close();
    },
  });
  const { form, busy, message } = editor;
  return (
    <Sheet title="AI 起草介绍" close={() => route.close()} busy={busy}>
      <Suggestion editor={editor} creating={false} />
      {editor.owner && (
        <>
          <div className="org-note">
            <b>{form.title}</b>
            <p>{form.subtitle}</p>
            <p>{form.description}</p>
            <p>关键词 · {form.keywords || "未填"}</p>
            <p>面向人群 · {form.audience || "未填"}</p>
          </div>
          <button
            type="button"
            className="host-primary"
            disabled={busy}
            onClick={() => void editor.save()}
          >
            确认保存文案
          </button>
        </>
      )}
      {message.failed && (
        <p role="alert" className="ev-error">
          {message.text}
        </p>
      )}
    </Sheet>
  );
}
