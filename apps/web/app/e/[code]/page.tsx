/** 公开的活动主页：/e/{邀请码}。服务端渲染，分享链接和二维码都指向这里。 */
import type { PublicEvent } from "@jiaoji/schema";
import { headers } from "next/headers";
import { Suspense } from "react";
import { EventHome } from "../../../src/modules/event/event-home";
import "../../../src/modules/event/event.css";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:4000";

export default function EventRoute({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense fallback={<Message title="正在打开活动…" />}>
      <EventContent params={params} />
    </Suspense>
  );
}

async function EventContent({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const request = await headers();
  const response = await fetch(`${API_ORIGIN}/api/invites/${encodeURIComponent(code)}`, {
    headers: { cookie: request.get("cookie") ?? "" },
    cache: "no-store",
  }).catch(() => null);

  if (response?.status === 404) {
    return <Message title="没有找到这场活动" text="邀请码可能输错了，或者主办方换了新码。" />;
  }
  if (!response?.ok) return <Message title="暂时打不开" text="请稍后刷新再试。" />;

  const event = (await response.json()) as PublicEvent;
  const site =
    process.env.SITE_ORIGIN ??
    `${request.get("x-forwarded-proto") ?? "http"}://${request.get("x-forwarded-host") ?? request.get("host")}`;
  const ended = !!event.info.ends_at && Date.parse(event.info.ends_at) < Date.now();

  return <EventHome event={event} url={`${site}/e/${event.code}`} ended={ended} />;
}

function Message({ title, text }: { title: string; text?: string }) {
  return (
    <main className="ev ev-empty">
      <h1 className="text-xl font-bold">{title}</h1>
      {text && <p>{text}</p>}
      <a className="ev-ghost" href="/events">
        去我的活动
      </a>
    </main>
  );
}
