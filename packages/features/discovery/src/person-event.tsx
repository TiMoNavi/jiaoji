import type { ReactNode } from "react";
import type { Relationship } from "@jiaoji/web-kit/contacts";
import type { Source } from "./person-access";
import { Accept, useAcceptance } from "./swipe/exchange";
import "./person-event.css";

type Context = {
  source: Source;
  relation: Relationship;
  accepted: (id: string) => void;
  refresh: () => void;
  children?: ReactNode;
};

function Receive({ source, id, accepted, refresh }: Omit<Context, "relation"> & { id: string }) {
  const consent = useAcceptance({ source, id, accepted: () => accepted(id), refresh });
  return <Accept {...consent} />;
}

export function EventActions(props: Context) {
  const { relation } = props;
  switch (relation.kind) {
    case "incoming":
      return <Receive key={relation.id} {...props} id={relation.id} />;
    case "outgoing":
      return (
        <a className="pp-btn" href={"/inbox?tab=outgoing&grant_id=" + relation.id}>
          查看发出的申请
        </a>
      );
    case "elsewhere":
      return (
        <a className="pp-btn" href={"/inbox?tab=" + relation.tab + "&grant_id=" + relation.id}>
          {relation.tab === "contacts" ? "查看好友" : "在收件箱查看申请"}
        </a>
      );
    case "none":
      return props.children;
    default:
      return null;
  }
}
