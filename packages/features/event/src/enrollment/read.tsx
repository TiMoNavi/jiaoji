import { CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import { useEffect, useState, type ReactNode } from "react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { RegistrationMine } from "@jiaoji/schema";
import { fromInvite, loadMine, type Participant } from "./data";
import { startFromInvite } from "../invite-route";
import { AnswerSheet } from "./fields";

type Source = { eventId: string; code?: string } | { eventId?: string; code: string };

type Loaded = { participant: Participant; mine: RegistrationMine };
export type EnabledMine = Extract<RegistrationMine, { enabled: true }>;

type MineProps = Source & { version?: number; children: (loaded: Loaded) => ReactNode };

async function read(source: Source, version?: number) {
  const participant = source.eventId
    ? { eventId: source.eventId, code: source.code }
    : await fromInvite(source.code!);
  return { participant, mine: await loadMine(participant, version) };
}

function useMine({ code, eventId, version }: MineProps) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    const source = eventId ? { eventId, code } : { code: code! };
    read(source, version).then(
      (result) => {
        if (current) setLoaded(result);
      },
      (error) => {
        if (!current) return;
        if (code && error instanceof ApiFailure && error.code === "unauthorized")
          return startFromInvite(code);
        setFailure(errorText(error));
      },
    );
    return () => {
      current = false;
    };
  }, [code, eventId, version, retry]);
  return {
    loaded,
    failure,
    retry: () => {
      setFailure("");
      setRetry(retry + 1);
    },
  };
}
export function Mine(props: MineProps) {
  const { loaded, failure, retry } = useMine(props);
  if (failure)
    return (
      <div className="en-stack">
        <CloudState compact role="alert" pose="find" className="ev-error">
          {failure}
        </CloudState>
        <button type="button" className="en-link" onClick={retry}>
          重新读取报名表
        </button>
      </div>
    );
  if (!loaded)
    return (
      <CloudState compact role="status">
        正在读取报名表…
      </CloudState>
    );
  return props.children(loaded);
}

function Previous({ participant, version }: { participant: Participant; version: number }) {
  return (
    <Mine {...participant} version={version}>
      {({ mine }) =>
        mine.enabled && mine.sheet?.status === "submitted" ? (
          <AnswerSheet form={mine.form} answers={mine.sheet.answers} />
        ) : (
          <CloudState compact>这版没有可查看的答卷。</CloudState>
        )
      }
    </Mine>
  );
}

export function MyHistory({ participant, mine }: { participant: Participant; mine: EnabledMine }) {
  const [version, setVersion] = useState<number>();
  const versions = mine.submitted_versions.filter((v) => v !== mine.form.version);
  if (!versions.length) return null;
  return (
    <>
      <label>
        过往答卷
        <select
          value={version ?? ""}
          onChange={(e) => setVersion(Number(e.target.value) || undefined)}
        >
          <option value="">选择提交版本</option>
          {versions.map((v) => (
            <option key={v} value={v}>
              第 {v} 版
            </option>
          ))}
        </select>
      </label>
      {version && <Previous key={version} participant={participant} version={version} />}
    </>
  );
}

export function MyAnswers({
  participant,
  mine,
  onFill,
  busy,
}: {
  participant: Participant;
  mine: RegistrationMine;
  onFill?: () => void;
  busy?: boolean;
}) {
  if (!mine.enabled)
    return <CloudState className="en-no-questions">本场没有开放报名题。</CloudState>;
  return (
    <div className="en-stack">
      <p className="en-sheet-heading">
        <PropIcon name="form" />第 {mine.form.version} 版 ·{" "}
        {mine.sheet?.status === "submitted"
          ? "已提交"
          : mine.sheet
            ? "草稿，只有你能看到"
            : "尚未填写"}
      </p>
      {mine.sheet && <AnswerSheet form={mine.form} answers={mine.sheet.answers} />}
      {onFill && mine.sheet?.status !== "submitted" && mine.form.questions.length > 0 && (
        <button type="button" className="ev-primary" disabled={busy} onClick={onFill}>
          {mine.sheet ? "继续填写" : "补填报名题"}
        </button>
      )}
      <MyHistory participant={participant} mine={mine} />
    </div>
  );
}
