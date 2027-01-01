import { CloudState } from "@jiaoji/web-kit/sky";
import { useEffect, useId, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import type { EventMember, RegistrationSubmissions } from "@jiaoji/schema";
import { AnswerSheet } from "./fields";
import { loadForm, loadMembers, readResponses } from "./data";

type Props = { eventId: string; member?: EventMember };
type ReadProps = Props & { version: number };
type ResponseList = RegistrationSubmissions & { names: Map<string, string> };

async function load({ eventId, member, version }: ReadProps): Promise<ResponseList> {
  const data = await readResponses(eventId, version, member?.user_id);
  const members = member ? [member] : data.items.length ? (await loadMembers(eventId)).items : [];
  return {
    ...data,
    names: new Map(members.map((person) => [person.user_id, person.display_name])),
  };
}

function ResponseContent({ data, individual }: { data: ResponseList; individual: boolean }) {
  const { form, items, names } = data;
  if (!form || !items.length)
    return (
      <CloudState compact>这一版还没有{individual ? "这位参加者的" : ""}已提交答卷。</CloudState>
    );
  if (individual) return <AnswerSheet form={form} answers={items[0].answers} />;
  return (
    <>
      <p>已提交 {items.length} 份。仅供本场管理者核对报名情况。</p>
      {items.map(({ user_id, answers }, i) => (
        <details key={user_id}>
          <summary>
            {i + 1}. {names.get(user_id) || "已离场或未加入"}
          </summary>
          <AnswerSheet form={form} answers={answers} />
        </details>
      ))}
    </>
  );
}

function useEntries({ eventId, member, version }: ReadProps) {
  const [data, setData] = useState<ResponseList>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    load({ eventId, member, version }).then(
      (result) => {
        if (current) setData(result);
      },
      (failure) => {
        if (current) setError(errorText(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [eventId, member, version, refresh]);
  return {
    data,
    error,
    retry: () => {
      setError("");
      setRefresh(refresh + 1);
    },
  };
}
function Entries(props: ReadProps) {
  const { member } = props;
  const { data, error, retry } = useEntries(props);
  if (error)
    return (
      <CloudState compact role="alert">
        <p className="ev-error">{error}</p>
        <button type="button" className="en-link" onClick={retry}>
          重新读取答卷
        </button>
      </CloudState>
    );
  return data ? (
    <ResponseContent data={data} individual={!!member} />
  ) : (
    <CloudState compact role="status">
      正在读取答卷…
    </CloudState>
  );
}

function useVersions(props: Props) {
  const [latest, setLatest] = useState<number>();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    loadForm(props.eventId).then(
      ({ form }) => {
        if (!current) return;
        setLatest(form?.version ?? 0);
        setVersion(form?.version ?? 0);
      },
      (failure) => {
        if (current) setError(errorText(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [props.eventId]);
  return { latest, version, error, setVersion };
}
function VersionNavigation({
  version,
  latest,
  setVersion,
}: {
  version: number;
  latest: number;
  setVersion: (version: number) => void;
}) {
  return (
    <div className="en-toolbar">
      <button
        type="button"
        className="en-link"
        disabled={version <= 1}
        onClick={() => setVersion(version - 1)}
      >
        上一版
      </button>
      <strong>
        第 {version} 版 / 共 {latest} 版
      </strong>
      <button
        type="button"
        className="en-link"
        disabled={version >= latest}
        onClick={() => setVersion(version + 1)}
      >
        下一版
      </button>
    </div>
  );
}

function ResponseVersions(props: Props) {
  const { latest, version, error, setVersion } = useVersions(props);
  if (error)
    return (
      <CloudState compact role="alert">
        <p className="ev-error">{error} 请关闭后重试。</p>
      </CloudState>
    );
  if (latest === undefined)
    return (
      <CloudState compact role="status">
        正在读取版本…
      </CloudState>
    );
  if (!latest) return <CloudState compact>本场还没有设置报名题。</CloudState>;
  return (
    <>
      <VersionNavigation version={version} latest={latest} setVersion={setVersion} />
      <Entries key={version} version={version} {...props} />
    </>
  );
}

function useDialog() {
  const [open, setOpen] = useState(false);
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const closeHidden = () => {
      if (document.hidden) dialog.current?.close();
    };
    document.addEventListener("visibilitychange", closeHidden);
    return () => document.removeEventListener("visibilitychange", closeHidden);
  }, [open]);
  return { open, setOpen, title, dialog };
}
export function ReviewAnswers(props: Props) {
  const { member } = props;
  const { open, setOpen, title, dialog } = useDialog();
  return (
    <>
      <button
        type="button"
        className={member ? "ap-pill" : "ev-ghost"}
        aria-label={member ? "查看" + member.display_name + "的答卷" : "查看答卷"}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        {member ? "答卷" : "查看答卷"}
      </button>
      <dialog
        className="ev-dialog en-dialog en-review"
        ref={dialog}
        aria-labelledby={title}
        onClose={() => setOpen(false)}
      >
        <div className="en-stack">
          <h3 id={title}>{member ? member.display_name + "的答卷" : "报名答卷"}</h3>
          {open && <ResponseVersions {...props} />}
          <button type="button" className="ev-ghost" onClick={() => dialog.current?.close()}>
            关闭
          </button>
        </div>
      </dialog>
    </>
  );
}
