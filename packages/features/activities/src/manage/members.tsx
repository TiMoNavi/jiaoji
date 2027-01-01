import { CloudState } from "@jiaoji/web-kit/sky";
import type { Person } from "@jiaoji/schema";
import { useState, type ReactNode } from "react";
import { searchPeople } from "./routes";

type MemberListProps<T extends Person> = {
  people: T[];
  render: (person: T) => ReactNode;
  loading?: boolean;
  empty?: string;
  checkin?: boolean;
  retry: () => void;
};

export function MemberList<T extends Person>(props: MemberListProps<T>) {
  const { people, render, loading, empty, retry } = props;
  const [term, setTerm] = useState("");
  const visible = searchPeople(people, term);
  return (
    <div className="ec-stack">
      <div className="ec-filter">
        <label>
          {props.checkin ? "按名字或核对号查找" : "按名字查找"}
          <input
            type="search"
            value={term}
            placeholder={props.checkin ? "输入名字或核对号" : "输入成员名字"}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        <button type="button" className="ev-ghost" disabled={loading} onClick={retry}>
          刷新名单
        </button>
      </div>
      {loading ? (
        <CloudState compact pose="find" role="status">
          正在核实名单…
        </CloudState>
      ) : !visible.length ? (
        <CloudState compact pose="find" role="status">
          {term ? "没有符合的成员，请换个关键词。" : (empty ?? "还没有可操作的成员。")}
        </CloudState>
      ) : (
        <ul className="act-rows ec-people">
          {visible.map((person) => (
            <li key={person.user_id}>{render(person)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ListError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <CloudState compact className="ec-note" role="alert">
      {message}{" "}
      <button type="button" className="ap-link" onClick={retry}>
        重新核对名单
      </button>
    </CloudState>
  );
}
