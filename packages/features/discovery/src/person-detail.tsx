import { useEffect, useState } from "react";
import { ArrowRight, ChevronRight, X } from "lucide-react";
import type { PersonBrief, PersonDetail } from "@jiaoji/schema";
import { api, sendIntroductionRequest } from "@jiaoji/api-client";
import { PaperDialog, ProfileOverlay } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { ProfilePaper, usePublishedProfile } from "@jiaoji/web-kit/profile/profile-paper";
import { Identity, aboutText, type Page, type PeopleActions } from "./person-summary";
import { Explanation } from "./comparison";
import "./people.css";

export type DialogProps = {
  eventId?: string;
  returnLabel?: string;
  person: PersonBrief;
  focus?: string;
  /** 起草好的介绍（用户确认后才发出，发送由 24 实现） */
  introDraft?: { draft_id: string; note: string };
  load: (id: string, recommendationId?: string) => Promise<PersonDetail>;
  onClose: () => void;
  actions: Pick<PeopleActions, "introduce">;
};
type DetailState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; detail: PersonDetail };
type DialogState = ReturnType<typeof usePersonDialog>;
type Introduction = ReturnType<typeof useIntroduction>;

function useSelfProfile(introducing: boolean) {
  const [myHandle, setMyHandle] = useState<string | null>();
  const ownProfile = usePublishedProfile(myHandle);
  const [homeError, setHomeError] = useState(false);

  useEffect(() => {
    if (!introducing) return;
    let alive = true;
    void api<{ handle: string | null }>("/me").then(
      (home) => alive && setMyHandle(home.handle),
      () => alive && setHomeError(true),
    );
    return () => {
      alive = false;
    };
  }, [introducing]);
  return { myHandle, ownProfile, homeError };
}

function useIntroduction(id: string, introDraft: DialogProps["introDraft"]) {
  const [introNote, setIntroNote] = useState(introDraft?.note ?? "");
  const [sendState, setSendState] = useState<"idle" | "confirm" | "sending" | "sent" | "error">(
    "idle",
  );
  const [sendError, setSendError] = useState("");
  const self = useSelfProfile(!!introDraft);
  useEffect(() => {
    setIntroNote(introDraft?.note ?? "");
    setSendState("idle");
    setSendError("");
  }, [id, introDraft?.draft_id, introDraft?.note]);
  return { introNote, setIntroNote, sendState, setSendState, sendError, setSendError, self };
}

function sendAction(person: PersonBrief, form: Introduction) {
  const { sendState, setSendState, introNote, setSendError } = form;
  return async function sendIntroduction() {
    if (sendState === "sending" || sendState === "sent") return;
    if (sendState === "idle" || sendState === "error") {
      setSendError("");
      setSendState("confirm");
      return;
    }
    setSendState("sending");
    setSendError("");
    try {
      await sendIntroductionRequest(person.id, introNote);
      setSendState("sent");
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "发送失败，请稍后重试");
      setSendState("error");
    }
  };
}

function useDetail(id: string, load: DialogProps["load"], setState: (state: DetailState) => void) {
  useEffect(() => {
    if (!id) return;
    let alive = true;
    setState({ status: "loading" });
    load(id).then(
      (detail) => alive && setState({ status: "ok", detail }),
      (error: unknown) =>
        alive &&
        setState({ status: "error", message: error instanceof Error ? error.message : "打不开" }),
    );
    return () => {
      alive = false;
    };
  }, [id, load]);
}

function factBlocks(detail: PersonDetail | undefined, focus?: string) {
  const groups = new Map<string, PersonDetail["facts"]>();
  for (const fact of detail?.facts ?? []) {
    groups.set(fact.block, [...(groups.get(fact.block) ?? []), fact]);
  }
  return [...groups].map(([block, facts]) => (
    <section key={block} className="pp-block">
      <strong>{block}</strong>
      <ul className="pp-facts">
        {facts.map((f) => (
          <li key={f.id} data-focus={f.id === focus ? "" : undefined}>
            {f.text}
          </li>
        ))}
      </ul>
    </section>
  ));
}

function usePersonDialog(props: DialogProps) {
  const { person, introDraft, load, focus } = props;
  const [expanded, setExpanded] = useState<Page>();
  const [state, setState] = useState<DetailState>({ status: "loading" });
  const introduction = useIntroduction(person.id, introDraft);
  useDetail(person.id, load, setState);
  const detail = state.status === "ok" ? state.detail : undefined;
  const fallback = factBlocks(detail, focus);
  return { props, expanded, setExpanded, state, detail, fallback, introduction };
}

function IntroProfiles({ dialog, detail }: { dialog: DialogState; detail: PersonDetail }) {
  const { ownProfile, myHandle, homeError } = dialog.introduction.self;
  const {
    fallback,
    setExpanded,
    props: { person },
  } = dialog;
  const mine = ownProfile.page.status === "ready" ? ownProfile.page.profile : undefined;
  const preview = (title: string, profile: Page) => previewCard(title, profile, setExpanded);
  return (
    <div className="pp-intro-profiles">
      {mine ? (
        preview("我的画像", mine)
      ) : (
        <div className="pp-block">
          我的画像
          {homeError ? (
            "读取失败"
          ) : ownProfile.page.status === "error" ? (
            <button onClick={ownProfile.retry}>重试</button>
          ) : myHandle === undefined || ownProfile.page.status === "loading" ? (
            "加载中…"
          ) : (
            "暂未发布"
          )}
        </div>
      )}
      {detail.page ? (
        preview("对方的画像", detail.page)
      ) : (
        <div className="pp-block">
          {person.name}
          {fallback}
        </div>
      )}
    </div>
  );
}

function previewCard(title: string, profile: Page, setExpanded: (profile: Page) => void) {
  return (
    <button
      type="button"
      className="pp-preview"
      onClick={() => setExpanded(profile)}
      aria-label={`查看${title}`}
    >
      <Identity name={profile.owner.displayName} profile={profile} angle={title} />
      <span>{aboutText(profile) || "还没有填写关于我"}</span>
      <small>
        完整画像 <ChevronRight size={14} />
      </small>
    </button>
  );
}

function IntroNote({ dialog }: { dialog: DialogState }) {
  const { introNote, setIntroNote, sendState, sendError } = dialog.introduction;
  const { person } = dialog.props;
  return (
    <>
      <label className="pp-note-label">
        介绍语 <span>{introNote.length} / 500</span>
        <textarea
          className="pp-draft"
          rows={3}
          maxLength={500}
          placeholder={`跟${person.name}打个招呼吧`}
          value={introNote}
          disabled={sendState === "sending" || sendState === "sent" || sendState === "confirm"}
          onChange={(e) => setIntroNote(e.target.value)}
        />
      </label>
      {sendState === "confirm" ? (
        <p role="status" className="pp-confirm-note">
          确认后会把这段留言发给 {person.name}。
        </p>
      ) : sendState === "sent" ? (
        <p role="status">介绍请求已发送。对方同意后就可以交换联系方式。</p>
      ) : (
        <p className="pp-small">对方同意后，双方才能看到彼此授权的联系方式。</p>
      )}
      {sendError && (
        <p role="alert" className="pp-error">
          {sendError}
        </p>
      )}
    </>
  );
}

function DetailContent({ dialog }: { dialog: DialogState }) {
  const { state, detail, fallback } = dialog;
  const { introDraft } = dialog.props;
  const brief = detail?.brief;
  return (
    <>
      {state.status === "loading" && (
        <p className="paper-state" role="status">
          正在打开…
        </p>
      )}
      {state.status === "error" && (
        <p className="paper-state pp-error" role="alert">
          {state.message}
        </p>
      )}
      {detail &&
        brief &&
        (introDraft ? (
          <div className="pp-compose">
            <IntroProfiles dialog={dialog} detail={detail} />
            <IntroNote dialog={dialog} />
          </div>
        ) : (
          <>
            {detail.page ? (
              <ProfilePaper profile={detail.page} />
            ) : (
              <div className="pp-compose">{fallback}</div>
            )}
            <Explanation detail={detail} />
          </>
        ))}
    </>
  );
}

function primaryAction(dialog: DialogState) {
  const { introDraft, actions, person } = dialog.props;
  const { sendState, introNote } = dialog.introduction;
  const introduce = actions.introduce;
  if (!introduce) return null;
  const sendIntroduction = sendAction(person, dialog.introduction);
  return introDraft ? (
    <button
      type="button"
      className="pp-btn pp-btn-primary"
      disabled={sendState === "sending" || sendState === "sent" || !introNote.trim()}
      onClick={sendIntroduction}
    >
      {sendState === "sending"
        ? "正在发送…"
        : sendState === "sent"
          ? "已发送"
          : sendState === "confirm"
            ? "确认发送"
            : "检查留言并继续"}
    </button>
  ) : (
    <button type="button" className="pp-btn pp-btn-primary" onClick={() => introduce(person)}>
      想认识 TA <ArrowRight />
    </button>
  );
}

function DialogActions({ dialog }: { dialog: DialogState }) {
  const { sendState, setSendState } = dialog.introduction;
  const { onClose } = dialog.props;
  return (
    <footer className="paper-actions">
      {sendState === "confirm" ? (
        <button type="button" className="pp-btn" onClick={() => setSendState("idle")}>
          返回修改
        </button>
      ) : (
        <button type="button" className="pp-btn" onClick={onClose}>
          {dialog.props.returnLabel ?? "回到对话"}
        </button>
      )}
      {dialog.detail && primaryAction(dialog)}
    </footer>
  );
}

/** 详情优先展示发布的画像，逐条对照折叠在文末 */
export function PersonDetailDialog(input: DialogProps) {
  const props = input.actions.introduce ? input : { ...input, introDraft: undefined };
  const { introDraft, person, onClose } = props;
  const dialog = usePersonDialog(props);
  const { expanded, setExpanded } = dialog;
  return (
    <>
      <PaperDialog
        className={introDraft ? "pp intro-sheet" : "pp paper-drawer"}
        label={introDraft ? `向${person.name}发送介绍请求` : `${person.name}的资料`}
        onClose={onClose}
      >
        <header className="paper-bar">
          <strong>{introDraft ? "发送介绍请求" : person.name + "的画像"}</strong>
          <button type="button" aria-label="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="paper-scroll" key={introDraft?.draft_id ?? "detail"}>
          <DetailContent dialog={dialog} />
        </div>
        <DialogActions dialog={dialog} />
      </PaperDialog>
      {expanded && (
        <ProfileOverlay
          name={expanded.owner.displayName}
          published={expanded}
          onClose={() => setExpanded(undefined)}
        />
      )}
    </>
  );
}
