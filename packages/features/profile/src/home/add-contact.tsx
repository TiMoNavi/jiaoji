import type { ContactAudience, ContactChannel, ContactInput, ContactKind } from "@jiaoji/schema";
import { checkContactValue, CONTACT_TEXT_KINDS } from "@jiaoji/schema";
import type { PreviewAccount } from "../preview-account";
import { useState, type FormEvent } from "react";
import { CONTACT_AUDIENCE_OPTIONS, CONTACT_KIND_NAME, contactsApi } from "@jiaoji/web-kit/lib/me";
import { errorText } from "@jiaoji/api-client";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { TextField } from "@jiaoji/web-kit/components/aui/text-field-clean";
import { Select } from "@jiaoji/web-kit/components/aui/select-clean";

type NewContactProps = {
  owner: PreviewAccount;
  initial?: ContactChannel;
  onAdded: (item: ContactChannel) => void;
  onCancel: () => void;
};
type ContactForm = ReturnType<typeof useNewContact>;

function useContactFields(initial?: ContactChannel) {
  const [kind, setKind] = useState<ContactKind>(initial?.kind ?? CONTACT_TEXT_KINDS[0].kind);
  const [value, setValue] = useState(initial?.value ?? "");
  const [label, setLabel] = useState(initial?.label ?? "");
  return { kind, setKind, value, setValue, label, setLabel };
}

export function saveTextContact(owner: PreviewAccount, input: ContactInput, id?: string) {
  return owner.write(AbortSignal.timeout(15_000), (signal) =>
    id ? contactsApi.update(id, input, signal) : contactsApi.add(input, owner.id, signal),
  );
}

function useNewContact({ owner, onAdded, onCancel, initial }: NewContactProps) {
  const fields = useContactFields(initial);
  const { kind, value, label } = fields;
  const [audience, setAudience] = useState<ContactAudience>(initial?.audience ?? "connected");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const input: ContactInput = { kind, value: value.trim(), label: label.trim(), audience };
    const problem = checkContactValue(kind, input.value);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      onAdded(await saveTextContact(owner, input, initial?.id));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return {
    ...fields,
    audience,
    setAudience,
    error,
    busy,
    submit,
    onCancel,
  };
}

function ContactDetails({ form }: { form: ContactForm }) {
  const { kind, setKind, value, setValue, label, setLabel } = form;
  return (
    <>
      <Select
        label="类型"
        disabled={form.busy}
        value={kind}
        options={CONTACT_TEXT_KINDS.map(({ kind, name }) => ({
          value: kind,
          label: name,
        }))}
        onChange={(v) => setKind(v as ContactKind)}
      />
      <TextField
        label="联系方式"
        disabled={form.busy}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={"输入" + CONTACT_KIND_NAME[kind]}
        maxLength={80}
        autoFocus
      />
      <TextField
        label="备注（选填）"
        disabled={form.busy}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder="例如：工作微信"
        maxLength={20}
      />
    </>
  );
}

export function AddContact(props: NewContactProps) {
  const form = useNewContact(props);
  const { value, audience, setAudience, error, busy, submit, onCancel } = form;
  return (
    <form className="mp-card mp-form mp-add" onSubmit={submit}>
      <ContactDetails form={form} />
      <Select
        label="谁能看到"
        disabled={busy}
        value={audience}
        options={CONTACT_AUDIENCE_OPTIONS}
        onChange={(v) => setAudience(v as ContactAudience)}
      />
      {audience === "public" && (
        <label className="mp-confirm mp-span" key={JSON.stringify([form.kind, value, form.label])}>
          <input type="checkbox" required disabled={busy} />
          我同意已登录且有权查看主页的人都能看到这条联系方式和备注，无需先成为好友。
        </label>
      )}
      {error && (
        <p role="alert" className="ev-error mp-span">
          {error}
        </p>
      )}
      <div className="mp-add-actions mp-span">
        <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
          取消
        </Button>
        <Button type="submit" loading={busy} disabled={!value.trim()}>
          {props.initial ? "保存修改" : "添加"}
        </Button>
      </div>
    </form>
  );
}
