import { useContext, useState } from "react";
import { ChatContext } from "@jiaoji/web-kit/components/flow/chat-context";
import { Audience } from "@jiaoji/schema";
import { errorText } from "@jiaoji/api-client";
import type { AvatarConfirmation } from "./inputs";
import { InterviewDraft, InterviewEvent } from "./evidence";
import { audiences, photoTargets, selectPhoto } from "./photos";

type AvatarProps = {
  args: AvatarConfirmation;
  round: number;
  answer?: string;
};

function useAvatarConfirmation({ args, round }: AvatarProps) {
  const { send, turn, waiting } = useContext(ChatContext);
  const profile = useContext(InterviewDraft);
  const eventId = useContext(InterviewEvent);
  const [audience, setAudience] = useState<Audience>("owner");
  const [others, setOthers] = useState(false);
  const [state, setState] = useState<"open" | "saving" | "done" | "declined">("open");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<"loading" | "ready" | "failed">("loading");
  const live = state === "open" && !waiting && turn === round;
  async function choose(usePhoto: boolean) {
    if (!live || (usePhoto && preview !== "ready")) return;
    if (!usePhoto) {
      setState("declined");
      send("我先不换头像。", []);
      return;
    }
    setState("saving");
    setError("");
    try {
      const slot = profile && photoTargets(profile).find((row) => row.purpose === "avatar");
      if (!slot) throw new Error("请先加载画像草稿再选头像。");
      await selectPhoto(
        slot,
        { audience, others, materialId: args.material_id, caption: "" },
        eventId,
      );
      window.dispatchEvent(new Event("jiaoji-avatar"));
      setState("done");
      send("我已在确认卡上更换了头像，请继续访谈。", []);
    } catch (failure) {
      setError(errorText(failure));
      setState("open");
    }
  }
  const consent = { audience, setAudience, others, setOthers };
  return { state, turn, error, preview, setPreview, live, choose, consent };
}

function AvatarConsent({
  args,
  confirmation,
}: {
  args: AvatarConfirmation;
  confirmation: ReturnType<typeof useAvatarConfirmation>;
}) {
  const { audience, setAudience, others, setOthers } = confirmation.consent;
  return (
    <fieldset className="iv-fields" disabled={!confirmation.live}>
      <label>
        说明书头像可见范围
        <select value={audience} onChange={(e) => setAudience(Audience.parse(e.target.value))}>
          {Object.entries(audiences).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {args.face_count > 1 && (
        <label className="iv-choice">
          <input type="checkbox" checked={others} onChange={(e) => setOthers(e.target.checked)} />
          我已征得照片中其他人的同意
        </label>
      )}
    </fieldset>
  );
}

function AvatarPreview({
  args,
  confirmation,
}: {
  args: AvatarConfirmation;
  confirmation: ReturnType<typeof useAvatarConfirmation>;
}) {
  const { preview, setPreview } = confirmation;
  return (
    <>
      <header>
        <b>要用这张照片做说明书头像吗？</b>
        <span>确认后保存在草稿里</span>
      </header>
      <img
        src={`/api/me/avatar/material/${args.material_id}?conversation_id=${args.conversation_id}`}
        onLoad={() => setPreview("ready")}
        onError={() => setPreview("failed")}
        alt={args.description ?? args.filename}
        width={160}
        height={160}
        style={{ width: 160, height: 160, objectFit: "cover", borderRadius: "50%" }}
      />
      <p>
        {args.filename}
        {args.description ? ` · ${args.description}` : ""}
      </p>
      {args.face_count > 1 && <p>照片里检测到多个人，请确认这是你要使用的照片。</p>}
      {preview === "failed" && <p role="alert">照片预览加载失败，请重新选择照片。</p>}
    </>
  );
}

export function AvatarConfirmationCard(props: AvatarProps) {
  const confirmation = useAvatarConfirmation(props);
  const { args, round, answer } = props;
  const { state, turn, preview, live, choose, error } = confirmation;
  if (state === "done" || answer === "我已在确认卡上更换了头像，请继续访谈。")
    return <p className="tp-ask-done">头像已更换</p>;
  if (state === "declined" || answer === "我先不换头像。")
    return <p className="tp-ask-done">保留了原头像</p>;
  if (turn > round || answer) return <p className="tp-ask-done">这次头像确认已结束</p>;
  return (
    <section className="tp-ask" role="group" aria-label="更换头像确认">
      <AvatarPreview args={args} confirmation={confirmation} />
      <AvatarConsent args={args} confirmation={confirmation} />
      <footer>
        <button
          type="button"
          className="tp-ask-go"
          disabled={
            !live || preview !== "ready" || (args.face_count > 1 && !confirmation.consent.others)
          }
          onClick={() => void choose(true)}
        >
          设为头像
        </button>
        <button type="button" disabled={!live} onClick={() => void choose(false)}>
          先不换
        </button>
        {error && <span role="alert">{error}</span>}
      </footer>
    </section>
  );
}
