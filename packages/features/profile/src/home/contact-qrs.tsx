import { useEffect, useEffectEvent, useRef, useState } from "react";
import type {
  ContactCodeAudience,
  ContactCodeKind,
  ContactCodeSetting,
  ContactCodeSettings,
} from "@jiaoji/schema";
import {
  api,
  changeContactCodeAudience,
  contactCodeUploadPath,
  errorText,
  readContactCodeSettings,
} from "@jiaoji/api-client";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { Select } from "@jiaoji/web-kit/components/aui/select-clean";
import { notifyContactChange } from "@jiaoji/web-kit/contacts";

const names = { wechat: "微信二维码", social: "社交媒体二维码" };
const options = [
  { value: "connected", label: "好友可见" },
  { value: "event", label: "同场可见" },
  { value: "owner", label: "只有自己" },
];
type Change =
  | { kind: ContactCodeKind; file?: File }
  | { item: ContactCodeSetting; audience: ContactCodeAudience };
type Codes = ReturnType<typeof useCodes>;
type Row = { kind: ContactCodeKind; codes: Codes; item?: ContactCodeSetting };

export async function saveCode(user: string, input: Change, signal: AbortSignal) {
  if ("item" in input) {
    const { item, audience } = input;
    return changeContactCodeAudience(user, item, audience, signal);
  }
  const { kind, file } = input;
  if (
    file &&
    (!file.size ||
      file.size > 1024 ** 2 ||
      !["image/jpeg", "image/webp", "image/png"].includes(file.type))
  )
    throw new Error("请选择 1 MB 以内的 JPG、PNG 或 WebP 二维码图片。");
  const before = await readContactCodeSettings(signal);
  signal.throwIfAborted();
  if (before.user_id !== user) throw new Error("账号已变化，请重新打开联系方式。");
  if (file) await api(contactCodeUploadPath(kind), "PUT", file, signal);
  else await api("/me/contact-qrs/" + kind, "DELETE", undefined, signal);
  signal.throwIfAborted();
  const after = await readContactCodeSettings(signal);
  if (after.user_id !== user) throw new Error("账号已变化，请重新打开联系方式。");
  const saved = after.items.find((row) => row.kind === kind);
  if (file ? saved?.audience !== "connected" || saved.legacy : !!saved)
    throw new Error("二维码有变化，请重新核对。");
  return after;
}

function message(input?: Change) {
  if (!input) return "";
  if ("item" in input)
    return (
      names[input.item.kind] + "已改为" + options.find((o) => o.value === input.audience)?.label
    );
  return names[input.kind] + (input.file ? "已保存，好友可见" : "已删除");
}

function confirmChange(input?: Change) {
  if (!input || !("kind" in input) || input.file) return true;
  return window.confirm("确定删除" + names[input.kind] + "吗？");
}

function useCodes(user: string) {
  const [status, setStatus] = useState<ContactCodeSettings>();
  const [pending, wait] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const active = useRef<AbortController | null>(null);
  async function change(input?: Change) {
    if (active.current || !confirmChange(input)) return;
    const request = (active.current = new AbortController());
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
    wait(true);
    setError("");
    setNotice("");
    try {
      const latest = await (input
        ? saveCode(user, input, signal)
        : readContactCodeSettings(signal));
      signal.throwIfAborted();
      if (latest.user_id !== user) throw new Error("账号已变化，请重新打开联系方式。");
      if (input) notifyContactChange();
      setStatus(latest);
      setNotice(message(input));
    } catch (failure) {
      if (request.signal.aborted) return;
      setStatus(undefined);
      setError(errorText(failure));
    } finally {
      if (active.current === request) active.current = null;
      if (!request.signal.aborted) wait(false);
    }
  }
  useCodeLoader(change, active, user);
  return { status, pending, error, notice, change };
}

function useCodeLoader(
  change: CodesChange,
  active: React.RefObject<AbortController | null>,
  user: string,
) {
  const load = useEffectEvent(() => void change());
  useEffect(() => {
    load();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [user, active]);
}

type CodesChange = (input?: Change) => Promise<void>;

function CodeAudience({ item, codes, kind }: Row) {
  if (!item) return null;
  if (item.legacy)
    return (
      <Button
        size="sm"
        variant="secondary"
        disabled={codes.pending}
        onClick={() => void codes.change({ item, audience: "connected" })}
      >
        让好友看到
      </Button>
    );
  return (
    <Select
      className="mp-select"
      aria-label={"谁能看到" + names[kind]}
      size="sm"
      value={item.audience}
      disabled={codes.pending}
      options={options}
      onChange={(value) => {
        if (item.audience !== value)
          void codes.change({ item, audience: value as ContactCodeAudience });
      }}
    />
  );
}

function Upload({ kind, codes, item }: Row) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        type="file"
        hidden
        ref={picker}
        aria-label={names[kind]}
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void codes.change({ kind, file });
        }}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={codes.pending}
        aria-label={(item ? "替换" : "上传") + names[kind]}
        onClick={() => picker.current?.click()}
      >
        {item ? "替换" : "上传"}
      </Button>
      {item && (
        <Button
          size="sm"
          variant="ghost"
          disabled={codes.pending}
          aria-label={"删除" + names[kind]}
          onClick={() => void codes.change({ kind })}
        >
          删除
        </Button>
      )}
    </>
  );
}

function CodeRow(props: Row) {
  const { kind, item } = props;
  return (
    <div className="mp-row">
      <span className="mp-label">
        <b>{names[kind]}</b>
        <small>
          {item?.legacy ? "以前上传的这张图还是只有自己能看。" : item ? "已上传" : "未上传"}
        </small>
      </span>
      <span className="mp-control">
        <CodeAudience {...props} />
        <Upload {...props} />
      </span>
    </div>
  );
}

export function ContactQrs({ userId }: { userId: string }) {
  const codes = useCodes(userId);
  return (
    <section className="mp-card mp-codes mp-contacts" aria-label="二维码">
      <h3>二维码</h3>
      <p className="mp-foot">
        新上传和替换的二维码默认好友可见。支持 1 MB 以内的 JPG、PNG 或 WebP。
      </p>
      {codes.status &&
        (["wechat", "social"] as const).map((kind) => (
          <CodeRow
            key={kind}
            kind={kind}
            codes={codes}
            item={codes.status?.items.find((row) => row.kind === kind)}
          />
        ))}
      {codes.pending && (
        <p role="status" className="mp-foot">
          正在处理二维码…
        </p>
      )}
      {codes.notice && (
        <p role="status" className="mp-note-ok">
          {codes.notice}
        </p>
      )}
      {codes.error && (
        <p role="alert" className="ev-error">
          {codes.error}
          <Button size="sm" variant="secondary" onClick={() => void codes.change()}>
            重新读取
          </Button>
        </p>
      )}
    </section>
  );
}
