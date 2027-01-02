import { ArrowRight } from "lucide-react";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import type { ReactNode } from "react";
import type { Interview } from "./use-interview";

type Lead = { lead?: string; title: ReactNode; children?: ReactNode };

export function InterviewLead({ lead, title, children }: Lead) {
  return (
    <header className="iv-lead">
      <div aria-hidden>
        <Cloud />
      </div>
      {lead && <p className="iv-eyebrow">{lead}</p>}
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  );
}

type Action = { children: ReactNode; disabled?: boolean; onClick?: () => void };
export function Proceed({ children, disabled, onClick }: Action) {
  return (
    <button
      className="tp-primary iv-proceed"
      type={onClick ? "button" : "submit"}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
      <ArrowRight size={17} aria-hidden />
    </button>
  );
}

export function Talk({ interview }: { interview: Interview }) {
  const resume = !!interview.thread.entries.length;
  return (
    <button type="button" disabled={interview.busy} onClick={() => interview.step.open("chat")}>
      {resume ? "继续上次访谈" : "让小云来访谈"}
    </button>
  );
}

export function Choices({
  items,
  value,
  change,
}: {
  items: string[];
  value: string;
  change: (item: string) => void;
}) {
  return (
    <div className="iv-picks">
      {items.map((text) => (
        <button type="button" key={text} aria-pressed={text === value} onClick={() => change(text)}>
          {text}
        </button>
      ))}
    </div>
  );
}
