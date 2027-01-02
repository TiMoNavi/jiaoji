import { useRef, useState } from "react";
import { OpeningMessage, type Relationship } from "@jiaoji/web-kit/contacts";
import {
  asPeer,
  prepareMessage,
  submitIntroduction,
  type Attempt,
  type Receipt,
  type Source,
} from "../person-access";
import { usePanelAccess } from "./access";
import { Accept, RequestDialog, Waiting } from "./exchange";
import { acceptRequest, appendRequest } from "./requests";

type Props = {
  source: Source;
  appendId?: string;
  finish: (receipt?: Receipt) => void;
  close: () => void;
  onExpired?: () => void;
};

function useCompose({ source, appendId, finish, onExpired }: Props) {
  const [incoming, setIncoming] = useState<string>();
  const access = usePanelAccess(
    source,
    incoming ? "accept" : appendId ? "append" : "compose",
    onExpired,
  );
  const attempt = useRef<Attempt | undefined>(undefined);
  const [value, edit] = useState<string>();
  function received(result: Receipt) {
    if (result.status !== "incoming") return finish(result);
    setIncoming(result.id);
    access.retry();
  }
  function send(note: string) {
    if (appendId)
      return access.post(
        (signal) => appendRequest(source, appendId, note, signal),
        () => finish(),
      );
    return access.post((signal) => {
      attempt.current = prepareMessage(note, attempt.current);
      return submitIntroduction(source, attempt.current, signal);
    }, received);
  }
  function accept(id: string) {
    return access.post(
      (signal) => acceptRequest(source, id, signal),
      () =>
        finish({
          id,
          status: "accepted",
          already_sent: true,
          text: "你们已是好友。",
          href: "/inbox?tab=contacts&grant_id=" + id,
        }),
    );
  }
  return { access, incoming, draft: { value, edit }, send, accept };
}

type Composer = ReturnType<typeof useCompose>;
type ExistingProps = { close: () => void; relation: Relationship; form: Composer };
function Existing({ relation, close, form }: ExistingProps) {
  if (relation.kind === "incoming" && (!form.incoming || form.incoming === relation.id))
    return (
      <section className="jr-waiting">
        <h2>TA 想认识你</h2>
        <p className="jj-received-note">{relation.message}</p>
        <Accept busy={form.access.busy} error="" accept={() => form.accept(relation.id)} />
        <button type="button" className="jr-back" onClick={close}>
          关闭
        </button>
      </section>
    );
  const tab =
    relation.kind === "friend"
      ? "contacts"
      : relation.kind === "elsewhere"
        ? relation.tab
        : "outgoing";
  const label =
    tab === "contacts"
      ? "你们已是好友。"
      : tab === "incoming"
        ? "TA 发来了申请。"
        : "已有申请，请先核对。";
  const id = relation.kind === "none" ? form.incoming : relation.id;
  return (
    <section className="jr-waiting">
      <p role="status">{relation.kind === "none" ? "这条申请已有变化。" : label}</p>
      <a href={id ? "/inbox?grant_id=" + id : "/inbox"}>查看收件箱</a>
      <button type="button" className="jr-back" onClick={close}>
        关闭
      </button>
    </section>
  );
}

export function canEdit(relation: Relationship, appendId?: string, incoming?: string) {
  if (incoming) return false;
  if (!appendId) return relation.kind === "none";
  return relation.kind === "outgoing" && relation.id === appendId && !relation.supplemented;
}

function Editor({ form, props }: { form: Composer; props: Props }) {
  const { source, appendId, close } = props;
  const { access, draft, incoming, send } = form;
  const { state } = access;
  if (state.phase !== "ready") return null;
  if (!canEdit(state.relation, appendId, incoming))
    return <Existing form={form} relation={state.relation} close={close} />;
  return (
    <OpeningMessage
      key={JSON.stringify([state.version, state.topics])}
      source={asPeer(source)}
      name={state.name}
      draft={draft}
      busy={access.busy}
      supplement={!!appendId}
      onSend={send}
      onCancel={close}
    />
  );
}

export function ComposeWindow(props: Props) {
  const form = useCompose(props);
  const { access } = form;
  const title = props.appendId ? "补一句" : "好友申请";
  return (
    <RequestDialog busy={access.busy} label={title} onClose={props.close}>
      {access.state.phase === "ready" ? (
        <Editor form={form} props={props} />
      ) : (
        <Waiting title={title} access={access} close={props.close} />
      )}
    </RequestDialog>
  );
}
