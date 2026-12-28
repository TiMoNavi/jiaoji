import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, ChevronRight, X } from "lucide-react";
import { canIntroduce, loadAuthorized, type Source, type Authorized } from "./person-access";
import { IntroductionNote, SubmitIntroduction, useIntroduction } from "./introduction";
import { api } from "@jiaoji/api-client";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { PaperDialog, ProfileOverlay } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { ProfilePaper, usePublishedProfile } from "@jiaoji/web-kit/profile/profile-paper";
import { Identity, aboutText, type Page, type PeopleActions } from "./person-summary";
import { Explanation } from "./comparison";
import { EventContext, usePeerExchange } from "./person-event";
import "./people.css";

export type DialogProps = Source & {
  // 单张发现卡失效时也要让外层收起对应推荐。
  onUnavailable?: (error: unknown) => void;
  returnLabel?: string;
  actionSlot?: ReactNode;
  focus?: string;
  introDraft?: { draft_id: string; note: string };
  savedDraft?: { draft_id: string; note: string };
  onClose: () => void;
  actions: Pick<PeopleActions, "introduce">;
};
type DialogState = ReturnType<typeof usePersonDialog>;

function useSelfProfile() {
  const [myHandle, setMyHandle] = useState<string | null>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const ownProfile = usePublishedProfile(myHandle);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    api<{ handle: string | null }>("/me", "GET", undefined, signal).then(
      (home) => {
        if (!controller.signal.aborted) setMyHandle(home.handle);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
  }, [attempt]);
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  return { myHandle, ownProfile, failed, retry };
}

function useDetail({ person, eventId, load, onUnavailable }: DialogProps) {
  const [response, setResponse] = useState<Authorized | null>();
  const [attempt, retry] = useState(0);
  const { id, recommendation_id } = person;
  useEffect(() => {
    setResponse(undefined);
    return reviewVisible({
      read: (signal) =>
        loadAuthorized(
          { eventId, person: { id, recommendation_id }, load },
          AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        ),
      accept(result) {
        setResponse(result);
        return true;
      },
      conceal: () => setResponse(undefined),
      fail(error) {
        setResponse(null);
        onUnavailable?.(error);
      },
    });
  }, [eventId, id, recommendation_id, load, attempt, onUnavailable]);
  function reload() {
    setResponse(undefined);
    retry((n) => n + 1);
  }
  return { response, reload };
}

function usePersonDialog(props: DialogProps) {
  const { response, reload } = useDetail(props);
  const [preview, setExpanded] = useState<Page | "peer">();
  const form = useIntroduction(props, props.introDraft?.note);
  const detail = ["expired", "recheck"].includes(form.state.status) ? null : response;
  const expanded = preview === "peer" ? detail?.page : preview;
  const viewingPeer = !props.introDraft || preview === "peer";
  const exchange = usePeerExchange(props.eventId, viewingPeer ? detail?.brief.id : undefined);
  return { props, detail, expanded, setExpanded, form, reload, exchange };
}

function IntroProfiles({ dialog, detail }: { dialog: DialogState; detail: Authorized }) {
  const { myHandle, ownProfile, failed, retry } = useSelfProfile();
  const mine = ownProfile.page.status === "ready" ? ownProfile.page.profile : undefined;
  return (
    <div className="pp-intro-profiles">
      {mine ? (
        ponUnavailable("我的画像", mine, dialog.setExpanded)
      ) : (
        <div className="pp-block">
          我的画像
          {failed || ownProfile.page.status === "error" ? (
            <>
              暂时打不开。{" "}
              <button type="button" className="pp-btn" onClick={failed ? retry : ownProfile.retry}>
                重试
              </button>
            </>
          ) : myHandle === undefined || ownProfile.page.status === "loading" ? (
            "正在读取…"
          ) : (
            "暂时无法预览"
          )}
        </div>
      )}
      {ponUnavailable("对方的画像", detail.page, () => dialog.setExpanded("peer"))}
    </div>
  );
}

function ponUnavailable(title: string, profile: Page, setExpanded: (profile: Page) => void) {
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

function Unavailable({ dialog }: { dialog: DialogState }) {
  const { form, reload } = dialog;
  const { state } = form;
  if (state.status === "expired")
    return (
      <div className="paper-state pp-error" role="alert">
        {state.message}
      </div>
    );
  const failed = state.status === "recheck";
  function retry() {
    if (failed) form.edit(form.note);
    reload();
  }
  return (
    <div className={failed ? "pp-recheck" : "paper-state pp-error"} role="alert">
      {failed ? <p>{state.message}</p> : "暂时打不开这份主页，请重试或返回本场查看其他推荐。 "}
      <button type="button" className={failed ? "pp-btn pp-btn-primary" : "pp-btn"} onClick={retry}>
        {failed ? "重新核对" : "重试"}
      </button>
    </div>
  );
}

function DetailContent({ dialog }: { dialog: DialogState }) {
  const { detail, props, form } = dialog;
  if (detail === undefined)
    return (
      <p className="paper-state" role="status">
        正在核对本场主页…
      </p>
    );
  if (!detail) return <Unavailable dialog={dialog} />;
  if (props.introDraft)
    return (
      <div className="pp-compose">
        <IntroProfiles dialog={dialog} detail={detail} />
        <IntroductionNote name={detail.brief.name} form={form} />
      </div>
    );
  return (
    <>
      <EventContext detail={detail} exchange={dialog.exchange} />
      <ProfilePaper profile={detail.page} />
      <Explanation detail={detail} />
    </>
  );
}

function primaryAction({ props, form, exchange }: DialogState) {
  const { introDraft, actions, person } = props;
  if (!introDraft && exchange.grant) return null;
  if (!introDraft && props.actionSlot !== undefined) return props.actionSlot;
  const introduce = actions.introduce;
  if (!introduce || !canIntroduce(props)) return null;
  return introDraft ? (
    <SubmitIntroduction form={form} />
  ) : (
    <button
      type="button"
      className="pp-btn pp-btn-primary"
      onClick={() => introduce(person, props.savedDraft)}
    >
      {props.savedDraft ? "检查介绍草稿" : "想认识 TA"} <ArrowRight />
    </button>
  );
}

function DialogActions({ dialog }: { dialog: DialogState }) {
  const { form, props, detail } = dialog;
  return (
    <footer className="paper-actions">
      {detail && form.state.status === "confirm" ? (
        <button type="button" className="pp-btn" onClick={() => form.edit(form.note)}>
          返回修改
        </button>
      ) : (
        <button type="button" className="pp-btn" onClick={props.onClose}>
          {props.returnLabel ?? "回到对话"}
        </button>
      )}
      {detail && primaryAction(dialog)}
    </footer>
  );
}

function DetailSheet(props: DialogProps) {
  const { introDraft, onClose } = props;
  const dialog = usePersonDialog(props);
  const { detail, expanded, setExpanded } = dialog;
  const title = introDraft ? "发送介绍请求" : detail ? detail.brief.name + "的画像" : "个人主页";
  return (
    <>
      <PaperDialog
        className={introDraft ? "pp intro-sheet" : "pp paper-drawer"}
        label={title}
        onClose={onClose}
      >
        <header className="paper-bar">
          <strong>{title}</strong>
          <button type="button" aria-label="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="paper-scroll">
          <DetailContent dialog={dialog} />
        </div>
        <DialogActions dialog={dialog} />
      </PaperDialog>
      {detail && expanded && (
        <ProfileOverlay
          name={expanded.owner.displayName}
          published={expanded}
          onClose={() => setExpanded(undefined)}
        >
          {expanded === detail.page && <EventContext detail={detail} exchange={dialog.exchange} />}
        </ProfileOverlay>
      )}
    </>
  );
}

export function PersonDetailDialog(input: DialogProps) {
  const props =
    input.actions.introduce && canIntroduce(input) ? input : { ...input, introDraft: undefined };
  const key = [
    props.eventId,
    props.person.id,
    props.person.recommendation_id,
    props.introDraft?.draft_id,
  ].join(":");
  return <DetailSheet key={key} {...props} />;
}
