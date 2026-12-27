import { useEffect, useRef, useState } from "react";
import { OpeningMessage, openingTopics } from "@jiaoji/web-kit/contacts";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { loadAuthorized, prepareMessage, type Attempt, type Receipt } from "../person-access";
import { useSubmit, RequestDialog } from "./exchange";
import { appendRequest, sendRequest, swipeSource } from "./requests";
import type { Panel } from "./result";

type Props = {
  event: string;
  panel: Panel;
  finish: (receipt?: Receipt) => void;
  close: () => void;
  grace: { pending?: { display_name: string }; flush: () => void; undo: () => boolean };
};

function useTopics({ event, panel: { person } }: Props) {
  const [attempt, retry] = useState(0);
  const [topics, set] = useState<string[] | null>();
  useEffect(() => {
    set(undefined);
    return reviewVisible({
      read: (signal) => loadAuthorized(swipeSource(event, person), signal),
      accept(detail) {
        set(openingTopics(detail));
        return true;
      },
      fail: () => set(null),
      conceal: () => set(undefined),
    });
  }, [event, person, attempt]);
  return { topics, retry: () => retry((value) => value + 1) };
}

function useCompose({ event, panel, finish, grace }: Props) {
  const { busy, error, submit } = useSubmit();
  const attempt = useRef<Attempt | undefined>(undefined);
  function send(note: string) {
    const { person } = panel;
    grace.flush();
    if (panel.mode === "append") {
      const source = swipeSource(event, person);
      return submit(
        (signal) => appendRequest(source, panel.id, note, signal),
        () => finish(),
      );
    }
    return submit((signal) => {
      attempt.current = prepareMessage(note, attempt.current);
      return sendRequest(event, person, attempt.current, signal);
    }, finish);
  }
  return { busy, error, onSend: send };
}

function Loading({
  retry,
  failed,
  close,
}: {
  retry: () => void;
  failed: boolean;
  close: () => void;
}) {
  return (
    <div className="jr-waiting">
      {failed ? (
        <>
          <p role="alert">暂时无法核对这份画像，请重试或回到本场查看其他人。</p>
          <button type="button" className="jr-accept" onClick={retry}>
            重试
          </button>
        </>
      ) : (
        <p role="status">正在核对本场资料…</p>
      )}
      <button type="button" className="jr-back" onClick={close}>
        先不发
      </button>
    </div>
  );
}

export function ComposeWindow(props: Props) {
  const { topics, retry } = useTopics(props);
  const { panel, close, grace } = props;
  const undo = () => {
    if (grace.undo()) close();
  };
  const form = useCompose(props);
  const name = panel.person.display_name;
  return (
    <RequestDialog busy={form.busy} label={"想和" + name + "聊什么？"} onClose={close}>
      {grace.pending && (
        <button type="button" className="jr-cancel-previous" onClick={undo}>
          撤回发给{grace.pending.display_name}的请求
        </button>
      )}
      {topics ? (
        <OpeningMessage
          key={JSON.stringify(topics)}
          name={name}
          topics={topics}
          onCancel={close}
          {...form}
        />
      ) : (
        <Loading failed={topics === null} close={close} retry={retry} />
      )}
    </RequestDialog>
  );
}
