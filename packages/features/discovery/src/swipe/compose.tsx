import { useRef, useState } from "react";
import { OpeningMessage } from "@jiaoji/web-kit/contacts";
import { prepareMessage, type Attempt, type Receipt } from "../person-access";
import { usePanelAccess } from "./access";
import { RequestDialog, Waiting } from "./exchange";
import { appendRequest, sendRequest, swipeSource } from "./requests";
import type { Panel } from "./result";

type Props = {
  event: string;
  panel: Panel;
  finish: (receipt?: Receipt) => void;
  close: () => void;
  onExpired: () => void;
  grace: { pending?: object; flush: () => void; undo: () => boolean };
};

function useCompose({ event, panel, finish, grace, onExpired }: Props) {
  const { person } = panel;
  const source = swipeSource(event, person);
  const access = usePanelAccess(source, panel.mode, onExpired);
  const attempt = useRef<Attempt | undefined>(undefined);
  const [value, edit] = useState<string>();
  function review(note: string) {
    edit(note);
    access.confirm(true);
  }
  function send() {
    if (!value || access.state.phase !== "ready" || !access.state.confirmed) return;
    grace.flush();
    if (panel.mode === "append")
      return access.post(
        (signal) => appendRequest(source, panel.id, value, signal),
        () => finish(),
      );
    return access.post((signal) => {
      attempt.current = prepareMessage(value, attempt.current);
      return sendRequest(event, person, attempt.current, signal);
    }, finish);
  }
  return { access, draft: { value, edit }, review, send };
}

type Composer = ReturnType<typeof useCompose>;
function Editor({ form, close }: { form: Composer; close: () => void }) {
  const { access, draft, send, review } = form;
  const { state } = access;
  if (state.phase !== "ready") return null;
  if (!state.confirmed)
    return (
      <OpeningMessage
        key={JSON.stringify(state.topics)}
        name={state.name}
        topics={state.topics}
        draft={draft}
        busy={false}
        onSend={review}
        onCancel={close}
      />
    );
  return (
    <section className="jr-waiting">
      <h2>把这句话发给{state.name}？</h2>
      <p className="jr-note">{draft.value}</p>
      <button type="button" className="jr-accept" onClick={send}>
        确认发送
      </button>
      <button type="button" className="jr-back" onClick={() => access.confirm(false)}>
        返回修改
      </button>
    </section>
  );
}

export function ComposeWindow(props: Props) {
  const { panel, close, grace } = props;
  const form = useCompose(props);
  const { access } = form;
  const undo = () => {
    if (grace.undo()) close();
  };
  const title = panel.mode === "append" ? "补一句" : "发送介绍请求";
  return (
    <RequestDialog busy={access.busy} label={title} onClose={close}>
      {grace.pending && (
        <button type="button" className="jr-cancel-previous" onClick={undo}>
          撤回上一条请求
        </button>
      )}
      {access.state.phase === "ready" ? (
        <Editor form={form} close={close} />
      ) : (
        <Waiting title={title} access={access} close={close} />
      )}
    </RequestDialog>
  );
}
