"use client";

import "./options.css";

export type ShareChoices = { contacts: boolean; qr: boolean };
export const defaultShareChoices: ShareChoices = { contacts: true, qr: true };

export type ChoiceProps = {
  choices: ShareChoices;
  onChange: (choices: ShareChoices) => void;
  disabled?: boolean;
};
const fields = [
  ["contacts", "联系方式"],
  ["qr", "主页二维码"],
] as const;

export function ShareOptions({ choices, onChange, disabled }: ChoiceProps) {
  return (
    <div className="image-options">
      {fields.map(([field, title]) => (
        <div key={field} role="group" aria-label={title}>
          <span>{title}</span>
          {[true, false].map((on) => (
            <button
              type="button"
              disabled={disabled}
              aria-pressed={choices[field] === on}
              key={String(on)}
              onClick={() => {
                if (choices[field] !== on) onChange({ ...choices, [field]: on });
              }}
            >
              {on ? "带上" : "去掉"}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export function ChoiceNote({
  choices,
  publicPage = true,
}: {
  choices: ShareChoices;
  publicPage?: boolean;
}) {
  return (
    <div className="image-privacy">
      <p>
        {choices.contacts
          ? "拿到图片的人都能看到图中的微信号、手机号和邮箱，包括仅好友可见的条目。“只有我”的条目和联系二维码不会带上。"
          : "不带联系方式。"}
      </p>
      {!publicPage && <p>先选择向访客开放主页，发布后才能制作分享长图。</p>}
      {choices.qr && <p>扫码只打开公开主页，不显示联系方式。</p>}
      <p>不带本场想找的人。图片发出后无法收回。</p>
    </div>
  );
}
