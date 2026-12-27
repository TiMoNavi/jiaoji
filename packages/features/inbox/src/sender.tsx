import { useState } from "react";
import { OpeningMessage } from "@jiaoji/web-kit/contacts";
import { useInvitation } from "./invitation-card";
import type { Mailbox } from "./mailbox";
import type { Row } from "./rows";
import { actionable } from "./rows";

type Props = { row: Row; state: Mailbox };
type EditProps = Props & { cancel: () => void };
function Append({ row, state, cancel }: EditProps) {
  const { marker, view, pending, retry } = useInvitation(row);
  const topics = view?.topics ?? [];
  return (
    <div ref={marker}>
      {retry && (
        <small>
          暂时读不到开场素材。你可以自己写，或
          <button className="mail-link" type="button" disabled={state.busy} onClick={retry}>
            重新读取
          </button>
        </small>
      )}
      {pending ? (
        <p role="status">正在查看 TA 做过的事…</p>
      ) : (
        <OpeningMessage
          key={JSON.stringify(topics)}
          name={row.name}
          topics={topics}
          busy={state.busy}
          onCancel={cancel}
          onSend={(message) => state.decide({ id: row.id, action: "append", message })}
        />
      )}
    </div>
  );
}

function Withdraw({ row, state, cancel }: EditProps) {
  return (
    <>
      <button className="mail-quiet" disabled={state.busy} onClick={cancel}>
        返回
      </button>
      <button
        className="mail-primary"
        disabled={state.busy}
        onClick={() => state.decide({ id: row.id, action: "withdraw" })}
      >
        确认撤回
      </button>
    </>
  );
}

function Options({
  busy,
  canAppend,
  setMode,
}: {
  busy: boolean;
  canAppend: boolean;
  setMode: (mode: "append" | "withdraw") => void;
}) {
  return (
    <>
      <button className="mail-quiet" disabled={busy} onClick={() => setMode("withdraw")}>
        撤回
      </button>
      {canAppend && (
        <button className="mail-primary" disabled={busy} onClick={() => setMode("append")}>
          补一句
        </button>
      )}
    </>
  );
}

export function SenderActions({ row, state }: Props) {
  const [mode, setMode] = useState<"append" | "withdraw">();
  const cancel = () => setMode(undefined);
  const { id } = row;
  const canAppend = actionable(row, { id, action: "append", message: "" });
  if (mode === "append" && canAppend) return <Append row={row} state={state} cancel={cancel} />;
  const withdraw = mode === "withdraw";
  return (
    <footer className="mail-decisions">
      <small>
        {withdraw ? "撤回后，这条请求会从 TA 的收件箱里消失。" : "对方同意后，你会收到通知。"}
      </small>
      {actionable(row, { id, action: "withdraw" }) && (
        <div className="mail-buttons">
          {withdraw ? (
            <Withdraw row={row} state={state} cancel={cancel} />
          ) : (
            <Options busy={state.busy} canAppend={canAppend} setMode={setMode} />
          )}
        </div>
      )}
    </footer>
  );
}
