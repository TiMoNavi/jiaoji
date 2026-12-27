import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Search } from "lucide-react";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { CONTACT_KIND_NAME } from "@jiaoji/web-kit/lib/me";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import type { Authorized } from "./person-access";
import { readPeerGrant } from "./peer-grant";
import "./person-event.css";

type Channels = NonNullable<Awaited<ReturnType<typeof readPeerGrant>>>["channels"];
type Checked = { grant?: string; channels?: Channels; expanded?: boolean; error?: boolean };
type Exchange = ReturnType<typeof usePeerExchange>;

// 首次只保留关系。本人展开后再次核对，授权收回或页面进入后台即清空。
export function usePeerExchange(eventId?: string, peerId?: string) {
  const [checked, setChecked] = useState<Checked>();
  const selected = useRef<string | undefined>(undefined);
  const [attempt, refresh] = useState(0);
  useEffect(() => {
    const hide = () => {
      selected.current = undefined;
      setChecked(undefined);
    };
    if (!eventId || !peerId) return hide();
    return reviewVisible({
      read: (signal) => readPeerGrant(eventId, peerId, signal),
      accept(result) {
        const grant = result?.id;
        const expanded = !!grant && selected.current === grant;
        if (!expanded) selected.current = undefined;
        setChecked({ grant, expanded, channels: expanded ? result?.channels : undefined });
        return true;
      },
      conceal: hide,
      fail() {
        selected.current = undefined;
        setChecked({ error: true });
      },
    });
  }, [eventId, peerId, attempt]);
  function toggle() {
    selected.current = checked?.expanded ? undefined : checked?.grant;
    setChecked({ grant: checked?.grant, expanded: !!selected.current });
    if (selected.current) refresh((value) => value + 1);
  }
  return { ...checked, toggle, retry: () => refresh((value) => value + 1) };
}

function SharedChannels({ channels }: { channels?: Channels }) {
  if (!channels) return <p role="status">正在核对双方的授权…</p>;
  if (!channels.length) return <p>对方暂未设置可交换的联系方式。</p>;
  return (
    <dl className="pp-shared-channels">
      {channels.map((channel, index) => (
        <div key={index}>
          <dt>{channel.label || CONTACT_KIND_NAME[channel.kind]}</dt>
          <dd>{channel.value}</dd>
          <dd>
            <CopyButton value={channel.value} className="pp-btn" />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ExchangePanel({ exchange }: { exchange: Exchange }) {
  if (exchange.error)
    return (
      <p role="alert">
        暂时无法核对双方的联系方式授权。
        <button type="button" className="pp-btn" onClick={exchange.retry}>
          重试
        </button>
      </p>
    );
  if (!exchange.grant) return null;
  return (
    <div>
      <button
        type="button"
        className="pp-grant-toggle"
        aria-expanded={exchange.expanded}
        onClick={exchange.toggle}
      >
        <CheckCircle2 size={17} aria-hidden />
        已交换 · {exchange.expanded ? "收起" : "查看"}联系方式
        <ChevronDown size={17} aria-hidden />
      </button>
      {exchange.expanded && <SharedChannels channels={exchange.channels} />}
    </div>
  );
}

export function EventContext({ detail, exchange }: { detail: Authorized; exchange: Exchange }) {
  const needs = detail.card?.needs ?? [];
  if (!needs.length && !exchange.grant && !exchange.error) return null;
  return (
    <section className="pp-person-event" aria-label="本场交流">
      {needs.length > 0 && (
        <div>
          <strong>
            <Search size={16} aria-hidden />
            这场想找
          </strong>
          {needs.map((text, index) => (
            <p key={index}>{text}</p>
          ))}
        </div>
      )}
      <ExchangePanel exchange={exchange} />
    </section>
  );
}
