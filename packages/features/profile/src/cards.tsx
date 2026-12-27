"use client";
import Link from "next/link";
import "./profile.css";
import type { ProfileDirective } from "./directives";
import type { Actions, Preview } from "./cards/inputs";
import { AskCard } from "./cards/questions";
import { ConfirmCard } from "./cards/confirm";
import { AvatarConfirmationCard } from "./cards/avatar";

function PreviewCard({ args }: { args: Preview }) {
  return (
    <section className="tp-ask" role="group" aria-label="预览">
      <header>
        <b>{args.caption ?? "现在页面上是这样"}</b>
      </header>
      {args.items.length > 0 ? (
        <ul className="pp-confirm">
          {args.items.map((item) => (
            <li key={item.fact}>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pp-hint">点「预览」看整页初稿，也可以在「核对」里直接改。</p>
      )}
    </section>
  );
}

function ContactCard({ reason }: { reason?: string }) {
  return (
    <section className="tp-ask" role="group" aria-label="联系方式">
      <header>
        <b>想让别人联系到你</b>
        <span>你自己填，AI 看不到</span>
      </header>
      {reason && <p className="pp-hint">{reason}</p>}
      <footer>
        <Link href="/me" className="tp-ask-go">
          去填联系方式
        </Link>
      </footer>
    </section>
  );
}

export function ProfileDirectiveView({
  directive,
  round,
  apply,
  answer,
}: { directive: ProfileDirective; round: number; answer?: string } & Actions) {
  switch (directive.tool) {
    case "ui.ask":
      return <AskCard round={round} args={directive.args} apply={apply} answer={answer} />;
    case "ui.confirm_facts":
      return <ConfirmCard args={directive.args} apply={apply} answer={answer} />;
    case "ui.show_preview":
      return <PreviewCard args={directive.args} />;
    case "ui.open_contact_settings":
      return <ContactCard reason={directive.args.reason} />;
    case "ui.confirm_avatar":
      return (
        <AvatarConfirmationCard
          key={directive.directive_id}
          args={directive.args}
          round={round}
          answer={answer}
        />
      );
  }
}
