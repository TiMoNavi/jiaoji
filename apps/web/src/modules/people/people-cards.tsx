"use client";

/**
 * 对话里的找人界面（任务 43）：人物简卡、详情面板、选择题。
 * 都是展示组件：数据来自 SSE 的 ui.directive（见 packages/schema 的 UiDirective），
 * 用户的点击通过回调交给工作台壳——选择题和“想认识”作为下一条用户消息回到对话里。
 * 联系方式不在任何数据里，这里也没有展示联系方式的位置。
 */
import { useEffect, useId, useState } from "react";
import { ArrowRight, MessageCircle, Quote, UserRound } from "lucide-react";
import type { PersonBrief, PersonDetail } from "@jiaoji/schema";
import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  cn,
} from "@jiaoji/ui";

const FIT_LABEL = { direct: "对口", partial: "比较接近", weak: "最接近" } as const;
const LEVEL_MARK = ["✗", "△", "○", "✓"] as const;
const LEVEL_TEXT = ["没写到", "只沾边或自述", "写了内容", "具体、可核对"] as const;
const IMPORTANCE_TEXT = { must: "必须", important: "重要", nice: "加分" } as const;

export interface PeopleActions {
  /** 在对话里说一句话（选择题的答案、“我想认识第 N 位”等），作为下一条用户消息发出 */
  say: (text: string) => void;
  /** 打开某个人的详情 */
  open: (person: PersonBrief) => void;
}

function Initial({ name }: { name: string }) {
  return (
    <Avatar>
      <AvatarFallback>{[...name][0] ?? <UserRound aria-hidden />}</AvatarFallback>
    </Avatar>
  );
}

export function PersonBriefCard({
  person,
  index,
  actions,
}: {
  person: PersonBrief;
  index?: number;
  actions: PeopleActions;
}) {
  const label = index === undefined ? person.name : `第 ${index + 1} 位 ${person.name}`;
  return (
    <Card size="sm" className="transition-shadow motion-reduce:transition-none hover:shadow-md">
      <CardContent>
        <div className="flex items-start gap-3">
          <Initial name={person.name} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="font-heading text-base font-medium">
                {index !== undefined && (
                  <span className="mr-1.5 text-muted-foreground">{index + 1}</span>
                )}
                {person.name}
              </h3>
              {person.angle && <Badge variant="secondary">{person.angle}</Badge>}
              {person.fit && person.fit !== "direct" && (
                <Badge variant="outline">{FIT_LABEL[person.fit]}</Badge>
              )}
            </div>
            {person.tagline && (
              <p className="mt-0.5 text-sm text-muted-foreground">{person.tagline}</p>
            )}
          </div>
        </div>
        {person.reason && <p className="text-sm leading-relaxed">{person.reason}</p>}
        {person.evidence && (
          <blockquote className="flex gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
            <Quote aria-hidden className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span>
              <span className="sr-only">TA 自己写的：</span>
              {person.evidence}
            </span>
          </blockquote>
        )}
        {person.note && <p className="text-xs text-muted-foreground">{person.note}</p>}
        {person.opener && (
          <p className="flex gap-2 text-sm text-primary">
            <MessageCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="sr-only">可以这样开场：</span>
              {person.opener}
            </span>
          </p>
        )}
        {person.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="标签">
            {person.tags.map((tag) => (
              <li key={tag}>
                <Badge variant="ghost">{tag}</Badge>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            size="sm"
            variant="outline"
            aria-label={`看${label}的详情`}
            onClick={() => actions.open(person)}
          >
            看详情
          </Button>
          <Button
            size="sm"
            aria-label={`我想认识${label}`}
            onClick={() =>
              actions.say(`我想认识${index === undefined ? person.name : `第 ${index + 1} 位`}`)
            }
          >
            想认识 TA <ArrowRight data-icon="inline-end" aria-hidden />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function PeopleStrip({
  title,
  people,
  actions,
}: {
  title?: string;
  people: readonly PersonBrief[];
  actions: PeopleActions;
}) {
  return (
    <section aria-label={title ?? "推荐的人"} className="flex flex-col gap-3">
      {title && <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>}
      <ol className="grid gap-3 md:grid-cols-2">
        {people.map((person, index) => (
          <li key={person.id}>
            <PersonBriefCard person={person} index={index} actions={actions} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 选择题：点一个选项就作为用户的话发回对话；允许“其他”时可以自己写 */
export function ChoiceCard({
  question,
  options,
  multi = false,
  allowOther = true,
  answered,
  onSubmit,
}: {
  question: string;
  options: readonly { id?: string; label: string; description?: string }[];
  multi?: boolean;
  allowOther?: boolean;
  /** 已经答过：只读展示，避免重复提交 */
  answered?: string;
  onSubmit: (text: string) => void;
}) {
  const groupId = useId();
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const done = answered !== undefined;
  const submit = (labels: string[]) => {
    const text = labels.join("、").trim();
    if (text) onSubmit(text);
  };
  return (
    <fieldset
      disabled={done}
      className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
    >
      <legend id={groupId} className="px-1 text-sm font-medium">
        {question}
      </legend>
      <div
        role={multi ? "group" : "radiogroup"}
        aria-labelledby={groupId}
        className="flex flex-wrap gap-2"
      >
        {options.map((option) => {
          const on = picked.includes(option.label) || answered === option.label;
          return (
            <Button
              key={option.id ?? option.label}
              type="button"
              variant={on ? "default" : "outline"}
              role={multi ? "checkbox" : "radio"}
              aria-checked={on}
              title={option.description}
              className="min-h-11"
              onClick={() =>
                multi
                  ? setPicked((now) =>
                      now.includes(option.label)
                        ? now.filter((l) => l !== option.label)
                        : [...now, option.label],
                    )
                  : submit([option.label])
              }
            >
              {option.label}
            </Button>
          );
        })}
      </div>
      {allowOther && !done && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit([...picked, other]);
            setOther("");
          }}
        >
          <Input
            value={other}
            onChange={(event) => setOther(event.target.value)}
            placeholder="其他，自己写…"
            aria-label="其他答案"
          />
          {(multi || other.trim()) && (
            <Button type="submit" disabled={picked.length === 0 && !other.trim()}>
              确定
            </Button>
          )}
        </form>
      )}
      {done && !options.some((o) => o.label === answered) && (
        <p className="text-sm text-muted-foreground">你的回答：{answered}</p>
      )}
    </fieldset>
  );
}

/** 详情：TA 自己写的资料（按栏目分组）+ 这次的逐条对照；在对话中间以对话框打开 */
export function PersonDetailDialog({
  person,
  focus,
  introDraft,
  load,
  onClose,
  actions,
}: {
  person: PersonBrief | undefined;
  focus?: string;
  /** 起草好的介绍（用户确认后才发出，发送由 24 实现） */
  introDraft?: { draft_id: string; note: string };
  load: (id: string) => Promise<PersonDetail>;
  onClose: () => void;
  actions: Pick<PeopleActions, "say">;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ok"; detail: PersonDetail }
  >({ status: "loading" });
  const id = person?.id;
  useEffect(() => {
    if (!id) return;
    let alive = true;
    setState({ status: "loading" });
    load(id).then(
      (detail) => alive && setState({ status: "ok", detail }),
      (error: unknown) =>
        alive &&
        setState({ status: "error", message: error instanceof Error ? error.message : "打不开" }),
    );
    return () => {
      alive = false;
    };
  }, [id, load]);

  const detail = state.status === "ok" ? state.detail : undefined;
  const groups = new Map<string, PersonDetail["facts"]>();
  for (const fact of detail?.facts ?? []) {
    groups.set(fact.block, [...(groups.get(fact.block) ?? []), fact]);
  }
  return (
    <Dialog open={person !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        {person && (
          <>
            <div className="flex items-start gap-3 pr-10">
              <Initial name={person.name} />
              <div>
                <DialogTitle>{person.name}</DialogTitle>
                <DialogDescription>{person.tagline || "TA 自己写的资料"}</DialogDescription>
              </div>
            </div>
            {state.status === "loading" && (
              <p role="status" className="text-muted-foreground">
                正在打开…
              </p>
            )}
            {state.status === "error" && (
              <p role="alert" className="text-destructive">
                {state.message}
              </p>
            )}
            {detail?.coverage && detail.coverage.length > 0 && (
              <section aria-label="对照你的要求" className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">对照你要的几点</h3>
                <ul className="flex flex-col gap-2">
                  {detail.coverage.map((item) => (
                    <li key={item.text} className="rounded-lg bg-muted px-3 py-2 text-sm">
                      <p>
                        <span aria-hidden className="mr-1.5 font-mono text-primary">
                          {LEVEL_MARK[item.level]}
                        </span>
                        <span className="sr-only">{LEVEL_TEXT[item.level]}：</span>
                        {item.text}
                        <span className="ml-1.5 text-xs text-muted-foreground">
                          {IMPORTANCE_TEXT[item.importance]}
                        </span>
                      </p>
                      {item.quote && <p className="mt-1 text-muted-foreground">「{item.quote}」</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {[...groups].map(([block, facts]) => (
              <section key={block} aria-label={block} className="flex flex-col gap-1.5">
                <h3 className="text-sm font-medium text-muted-foreground">{block}</h3>
                <ul className="flex flex-col gap-1.5">
                  {facts.map((fact) => (
                    <li
                      key={fact.id}
                      className={cn(
                        "rounded-lg px-3 py-2 text-sm",
                        fact.id === focus ? "bg-lime/40 ring-1 ring-lime" : "bg-muted",
                      )}
                    >
                      {fact.text}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {introDraft && (
              <section aria-label="介绍草稿" className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">介绍草稿</h3>
                <p className="rounded-lg bg-secondary px-3 py-2 text-sm">{introDraft.note}</p>
                <p className="text-xs text-muted-foreground">
                  这只是草稿。点“发送介绍请求”才会发出，对方本人确认后你们才能说上话。
                </p>
              </section>
            )}
            <div className="flex flex-wrap gap-2">
              {introDraft ? (
                <Button disabled title="发送由介绍请求功能提供（任务 24）">
                  发送介绍请求
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    actions.say(`我想认识${person.name}`);
                    onClose();
                  }}
                >
                  想认识 TA
                </Button>
              )}
              <Button variant="outline" onClick={onClose}>
                回到对话
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
