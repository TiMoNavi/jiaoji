import { useRef, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";

const names = { wechat: "微信二维码", social: "社交媒体二维码" };
type Kind = keyof typeof names;
type Status = Record<Kind, boolean>;
type Codes = ReturnType<typeof useCodes>;
const endpoint = "/me/contact-qrs";

function useCodes() {
  const [status, setStatus] = useState<Status>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function change(kind?: Kind, file?: File) {
    if (pending) return;
    setNotice("");
    if (
      file &&
      (!file.size ||
        file.size > 1024 ** 2 ||
        !["image/jpeg", "image/webp", "image/png"].includes(file.type))
    )
      return setError("请选择 1 MB 以内的 JPG、PNG 或 WebP 二维码图片。");
    if (kind && !file && !window.confirm("确定删除" + names[kind] + "吗？")) return;
    setError("");
    setPending(true);
    try {
      const signal = AbortSignal.timeout(15_000);
      if (kind && status) {
        await api(endpoint + "/" + kind, file ? "PUT" : "DELETE", file, signal);
        setStatus({ ...status, [kind]: !!file });
        setNotice(names[kind] + (file ? "已保存" : "已删除"));
      } else {
        setStatus(await api<Status>(endpoint, "GET", undefined, signal));
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPending(false);
    }
  }
  return { status, pending, error, notice, change };
}

function FileInput({
  kind,
  codes,
  picker,
}: {
  kind: Kind;
  codes: Codes;
  picker: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <input
      type="file"
      hidden
      ref={picker}
      aria-label={names[kind]}
      accept="image/jpeg,image/png,image/webp"
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void codes.change(kind, file);
      }}
    />
  );
}
function CodeRow({ kind, codes }: { kind: Kind; codes: Codes }) {
  const uploaded = codes.status?.[kind];
  const picker = useRef<HTMLInputElement>(null);
  return (
    <div className="mp-row">
      <span className="mp-label">
        <b>{names[kind]}</b>
        <small>{uploaded ? "已保存" : "未上传"}</small>
      </span>
      <span className="mp-control">
        <FileInput kind={kind} codes={codes} picker={picker} />
        <Button
          size="sm"
          variant="secondary"
          disabled={codes.pending}
          onClick={() => picker.current?.click()}
        >
          {uploaded ? "替换" : "上传"}
        </Button>
        {uploaded && (
          <Button
            size="sm"
            variant="ghost"
            disabled={codes.pending}
            onClick={() => void codes.change(kind)}
          >
            删除
          </Button>
        )}
      </span>
    </div>
  );
}

export function ContactQrs() {
  const codes = useCodes();
  return (
    <details
      className="mp-card mp-codes"
      onToggle={(event) => {
        if (event.currentTarget.open && !codes.status) void codes.change();
      }}
    >
      <summary>管理联系二维码</summary>
      <p className="mp-foot">
        只在这里管理，不会放进个人说明书、分享图或交给 AI。支持 1 MB 以内的 JPG、PNG 或 WebP。
      </p>
      {codes.status && (
        <>
          <CodeRow kind="wechat" codes={codes} />
          <CodeRow kind="social" codes={codes} />
        </>
      )}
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
    </details>
  );
}
