import type { MyHome } from "@jiaoji/schema";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  accountChanged,
  notifyAvatarChanged,
  squareJpeg,
  uploadAvatar,
} from "@jiaoji/web-kit/lib/me";
import { saveIdentity } from "./identity-change";
import { api, errorText } from "@jiaoji/api-client";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { TextField } from "@jiaoji/web-kit/components/aui/text-field-clean";
import { Face } from "@jiaoji/web-kit/components/flow/shell";

type DialogProps = {
  open: boolean;
  home: MyHome;
  onClose: () => void;
  onChange: (home: MyHome) => void;
};
type IdentityEditor = ReturnType<typeof useIdentityEditor>;

function useIdentityEditor({ open, home, onClose, onChange }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(home.display_name);
  const [handle, setHandle] = useState(home.handle ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setName(home.display_name);
      setHandle(home.handle ?? "");
      setError("");
      el.showModal();
    }
    if (!open && el.open) el.close();
    // 只在开关变化时同步，输入中途不覆盖
  }, [open]);
  return {
    home,
    onClose,
    onChange,
    dialog,
    picker,
    name,
    setName,
    handle,
    setHandle,
    busy,
    setBusy,
    error,
    setError,
  };
}

function avatarActions({ picker, setBusy, setError, onChange }: IdentityEditor) {
  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      onChange(await uploadAvatar(await squareJpeg(file)));
      accountChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }
  async function removeAvatar() {
    setBusy(true);
    setError("");
    try {
      const updated = await api<MyHome>(
        "/me/avatar",
        "DELETE",
        undefined,
        AbortSignal.timeout(15_000),
      );
      onChange(updated);
      notifyAvatarChanged(updated);
      accountChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { choose, removeAvatar };
}

function saveChanges({
  home,
  name,
  handle,
  onChange,
  onClose,
  busy,
  setBusy,
  setError,
}: IdentityEditor) {
  return async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await saveIdentity(home, name, handle, (updated) => {
        onChange(updated);
        accountChanged();
      });
      onClose();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };
}

function AvatarPicker({ editor }: { editor: IdentityEditor }) {
  const { home, picker, busy } = editor;
  const { choose, removeAvatar } = avatarActions(editor);
  return (
    <div className="mp-dialog-avatar">
      <span className="mp-avatar-img">
        <Face name={home.display_name} handle={home.handle} size={84} />
      </span>
      <div>
        <Button
          variant="secondary"
          onClick={() => picker.current?.click()}
          loading={busy}
          disabled={busy}
        >
          更换头像
        </Button>
        {home.has_avatar && (
          <Button variant="ghost" onClick={removeAvatar} disabled={busy}>
            移除
          </Button>
        )}
        <small>支持 JPG、PNG、WebP，会自动裁成正方形</small>
      </div>
      <input
        ref={picker}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => void choose(e.target.files?.[0])}
      />
    </div>
  );
}

function IdentityFields({ editor }: { editor: IdentityEditor }) {
  const { name, setName, handle, setHandle, error, busy } = editor;
  return (
    <>
      <TextField
        label="昵称"
        disabled={busy}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={16}
        counter
        required
      />
      <TextField
        label="主页地址"
        disabled={busy}
        prefix={<bdi dir="ltr">/p/</bdi>}
        value={handle}
        onChange={(e) => setHandle(e.target.value.toLowerCase())}
        maxLength={24}
        hint="3 到 24 位小写字母、数字或减号。30 天内只能改一次，旧地址保留跳转 90 天。"
      />
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </>
  );
}

function IdentityHeader({ editor }: { editor: IdentityEditor }) {
  const { busy, onClose } = editor;
  return (
    <header>
      <h3 id="mp-identity-title">编辑资料</h3>
      <button type="button" className="mp-x" disabled={busy} onClick={onClose} aria-label="关闭">
        ✕
      </button>
    </header>
  );
}

export function IdentityDialog(props: DialogProps) {
  const editor = useIdentityEditor(props);
  const { dialog, onClose, name, busy } = editor;
  const save = saveChanges(editor);
  return (
    <dialog
      ref={dialog}
      className="mp-dialog ui-as"
      aria-labelledby="mp-identity-title"
      onClose={onClose}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClick={(e) => !busy && e.target === dialog.current && onClose()}
    >
      <form onSubmit={save}>
        <IdentityHeader editor={editor} />
        <AvatarPicker editor={editor} />
        <IdentityFields editor={editor} />
        <footer>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button type="submit" loading={busy} disabled={busy || !name.trim()}>
            保存
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
