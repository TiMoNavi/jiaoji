import { fetchInvite } from "@jiaoji/api-client";
/** 公开的活动主页：/e/{邀请码}。服务端渲染，分享链接和二维码都指向这里。 */
import type { PublicEvent } from "@jiaoji/schema";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { EventHome } from "./home";
import { MemberEntrance, MemberWorkspace as WorkspacePage } from "./member";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";
import "@jiaoji/feature-activities/activity.css";
import "@jiaoji/feature-event/people.css";
import "@jiaoji/feature-event/plaza.css";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:4000";

/** 标签页和分享预览里显示活动名（不带登录信息，只读公开字段） */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const response = await fetchInvite(API_ORIGIN, code);
  if (!response?.ok) return { title: "活动 · 交集" };
  const event = (await response.json()) as PublicEvent;
  if (event.status === "cancelled") return { title: `${event.info.title} · 活动已取消 · 交集` };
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
  const response = await fetchInvite(API_ORIGIN, code, request.get("cookie") ?? "");

  if (response?.status === 404) {
    return <Message title="没有找到这场活动" text="邀请码可能输错了，或者主办方换了新码。" />;
  }
  if (!response?.ok) return <Message title="暂时打不开" text="请稍后刷新再试。" />;

  const event = (await response.json()) as PublicEvent;
  const site =
    process.env.SITE_ORIGIN ??
    `${request.get("x-forwarded-proto") ?? "http"}://${request.get("x-forwarded-host") ?? request.get("host")}`;
  const ended = !!event.info.ends_at && Date.parse(event.info.ends_at) <= Date.now();

  const url = `${site}/e/${event.code}`;
  if (event.status === "cancelled") return <EventHome event={event} url={url} ended />;
  const viewer = event.viewer;
  if (viewer?.event_id && viewer.state === "active") {
    return <MemberEntrance event={event} eventId={viewer.event_id} url={url} />;
  }
  // 只负责管理、未报名的主办方不读取参加者数据。
  if (viewer?.role === "organizer") {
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
