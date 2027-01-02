import { useContext, useState } from "react";
import { ChatContext } from "@jiaoji/web-kit/components/flow/chat-context";
import { notifyAvatarChanged } from "@jiaoji/web-kit/lib/me";
import { api, errorText } from "@jiaoji/api-client";
import type { AvatarConfirmation } from "./inputs";

type AvatarProps = {
  args: AvatarConfirmation;
  round: number;
  answer?: string;
};

function useAvatarConfirmation({ args, round }: AvatarProps) {
  const { send, turn, waiting } = useContext(ChatContext);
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
      const home = await api<{ avatar_version: number | null }>("/me/avatar/material", "POST", {
        material_id: args.material_id,
        conversation_id: args.conversation_id,
      });
      notifyAvatarChanged(home);
      setState("done");
      send("我已在确认卡上更换了头像，请继续访谈。", []);
    } catch (failure) {
      setError(errorText(failure));
      setState("open");
    }
  }
  return { state, turn, error, preview, setPreview, live, choose };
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
        <b>要把这张照片设为你的头像吗？</b>
        <span>只有点击确认后才会替换</span>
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
      <footer>
        <button
          type="button"
          className="tp-ask-go"
          disabled={!live || preview !== "ready"}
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
