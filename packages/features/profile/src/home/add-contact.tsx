import type { ContactAudience, ContactChannel, ContactInput, ContactKind } from "@jiaoji/schema";
import { checkContactValue } from "@jiaoji/schema";
import { useState, type FormEvent } from "react";
import { AUDIENCE_NAME, CONTACT_KIND_NAME, contactsApi } from "@jiaoji/web-kit/lib/me";
import { errorText } from "@jiaoji/api-client";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { TextField } from "@jiaoji/web-kit/components/aui/text-field-clean";
import { Select } from "@jiaoji/web-kit/components/aui/select-clean";

type NewContactProps = {
  audiences: ContactAudience[];
  onAdded: (item: ContactChannel) => void;
  onCancel: () => void;
};
type ContactForm = ReturnType<typeof useNewContact>;

function useContactFields() {
  const [kind, setKind] = useState<ContactKind>("wechat_id");
  const [value, setValue] = useState("");
  const [label, setLabel] = useState("");
  return { kind, setKind, value, setValue, label, setLabel };
}

function useNewContact({ audiences, onAdded, onCancel }: NewContactProps) {
  const fields = useContactFields();
  const { kind, value, label } = fields;
  const [audience, setAudience] = useState<ContactAudience>(
    audiences.includes("connected") ? "connected" : audiences[0]!,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: ContactInput = { kind, value: value.trim(), label: label.trim(), audience };
    const problem = checkContactValue(kind, input.value);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      onAdded(await contactsApi.add(input));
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
    audiences,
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
        value={kind}
        options={(Object.keys(CONTACT_KIND_NAME) as ContactKind[]).map((k) => ({
          value: k,
          label: CONTACT_KIND_NAME[k],
        }))}
        onChange={(v) => setKind(v as ContactKind)}
      />
      <TextField
        label="联系方式"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={kind === "email" ? "name@example.com" : kind === "phone" ? "手机号" : "微信号"}
        maxLength={80}
        autoFocus
      />
      <TextField
        label="备注"
        optional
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
  const { value, audience, setAudience, audiences, error, busy, submit, onCancel } = form;
  return (
    <form className="mp-card mp-form mp-add" onSubmit={submit}>
      <ContactDetails form={form} />
      <Select
        label="谁能看到"
        value={audience}
        options={audiences.map((a) => ({ value: a, label: `${AUDIENCE_NAME[a]}可见` }))}
        onChange={(v) => setAudience(v as ContactAudience)}
      />
      {error && (
        <p role="alert" className="ev-error mp-span">
          {error}
        </p>
      )}
      <div className="mp-add-actions mp-span">
        <Button variant="secondary" onClick={onCancel}>
          取消
        </Button>
        <Button type="submit" loading={busy} disabled={!value.trim()}>
          添加
        </Button>
      </div>
    </form>
  );
}
