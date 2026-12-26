/** datetime-local 用的本地时间 */
export function localValue(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const isoValue = (local: string) => (local ? new Date(local).toISOString() : null);

/** 截止时间：改完离开输入框就保存 */
export function Deadline({
  value,
  busy,
  onSave,
}: {
  value: string | null;
  busy: boolean;
  onSave: (value: string | null) => void;
}) {
  return (
    <label className="act-link">
      <span>截止时间（可不填）</span>
      <input
        key={value ?? ""}
        type="datetime-local"
        disabled={busy}
        defaultValue={localValue(value)}
        onBlur={(event) => {
          if (event.target.value !== localValue(value)) onSave(isoValue(event.target.value));
        }}
      />
    </label>
  );
}
