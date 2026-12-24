/** 公开的活动主页：/e/{邀请码}。服务端渲染，分享链接和二维码都指向这里。 */
import type { PublicEvent } from "@jiaoji/schema";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { EventHome } from "@/src/modules/event/event-home";
import { WorkspacePage } from "@/components/flow/workspace-page";
import "@/src/modules/event/event.css";
import "@/src/modules/event/app.css";
import "@/src/modules/event/activity.css";
import "@/src/modules/event/people.css";
import "@/src/modules/event/plaza.css";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:4000";

/** 标签页和分享预览里显示活动名（不带登录信息，只读公开字段） */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const response = await fetch(`${API_ORIGIN}/api/invites/${encodeURIComponent(code)}`, {
    cache: "no-store",
  }).catch(() => null);
  if (!response?.ok) return { title: "活动 · 交集" };
  const event = (await response.json()) as PublicEvent;
  return { title: `${event.info.title} · 交集`, description: event.info.subtitle || undefined };
}

export default function EventRoute({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense fallback={<EventLoading />}>
      <EventContent params={params} />
    </Suspense>
  );
}

function EventLoading() {
  return (
    <main className="ev ev-loading" aria-label="正在加载活动" aria-busy="true">
      <div className="ev-loading-poster" />
      <section className="ev-loading-content">
        <div className="ev-loading-line ev-loading-short" />
        <div className="ev-loading-line ev-loading-title" />
        <div className="ev-loading-facts">
          <div />
          <div />
        </div>
        <div className="ev-loading-line" />
        <div className="ev-loading-line" />
        <p role="status">正在加载活动信息…</p>
      </section>
    </main>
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

  const url = `${site}/e/${event.code}`;
  // 已经入场的成员和主办方：放进工作台壳，有侧栏和去找人、完善画像的入口；访客仍是独立的公开页
  const viewer = event.viewer;
  if (viewer && (viewer.role === "organizer" || viewer.state === "active")) {
    return (
      <WorkspacePage>
        <EventHome event={event} url={url} ended={ended} embedded />
      </WorkspacePage>
    );
  }
  return <EventHome event={event} url={url} ended={ended} />;
}

function Message({ title, text }: { title: string; text?: string }) {
  return (
    <main className="ev ev-empty">
      <h1 className="ev-empty-title">{title}</h1>
      {text && <p>{text}</p>}
      <a className="ev-ghost" href="/events">
        去我的活动
      </a>
    </main>
  );
}
