import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ProfilePage, SAMPLE_CHANNELS } from "@jiaoji/blocks";
import type { TemplateId } from "@jiaoji/schema";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import { SAMPLES, TEMPLATES, VIEWS, viewOf } from "../../../samples";

export const metadata: Metadata = { title: "画像页面预览 · 交集（开发）" };

export function generateStaticParams() {
  return Object.keys(SAMPLES).flatMap((mock) =>
    VIEWS.flatMap((view) => TEMPLATES.map((template) => ({ mock, view, template }))),
  );
}

type Params = Promise<{ mock: string; view: string; template: string }>;

/** 路径参数要在 Suspense 里读（cacheComponents）；整页带客户端组件，需要正常挂载 */
export default function ProfilePreview({ params }: { params: Params }) {
  return (
    <Suspense fallback={null}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Params }) {
  const { mock, view, template } = await params;
  if (!VIEWS.includes(view as never) || !TEMPLATES.includes(template as TemplateId)) notFound();
  const profile = viewOf(mock, view);
  if (!profile) notFound();
  return (
    <ProfilePage
      profile={profile}
      template={template as TemplateId}
      mediaUrl={(id) => `/mock-media/media/${id}`}
      // 联系渠道：开发预览里只有本人和“已联系”视图能看到（真实环境由联系方式服务按权限给）
      channels={view === "owner" || view === "connected" ? SAMPLE_CHANNELS : []}
    />
  );
}
