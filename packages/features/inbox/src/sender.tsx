import { useState } from "react";
import { OpeningMessage } from "@jiaoji/web-kit/contacts";
import type { Mailbox } from "./mailbox";
import type { Row } from "./rows";
import { actionable } from "./rows";

type Props = { row: Row; state: Mailbox };
type EditProps = Props & { cancel: () => void };
function Append({ row, state, cancel }: EditProps) {
  return (
    <OpeningMessage
      name={row.name}
      supplement
      busy={state.busy}
      onCancel={cancel}
      onSend={(message) =>
        state.decide({ id: row.id, action: "append", message, original: row.item?.message })
      }
    />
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
        {withdraw ? "撤回后，这条申请会从 TA 的收件箱里消失。" : "对方同意后，你会收到通知。"}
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
