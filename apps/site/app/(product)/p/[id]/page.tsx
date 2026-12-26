import { Suspense } from "react";
import { PublicProfileView } from "@jiaoji/feature-profile/public-profile";

/** 分享链接打开的主页：/p/{主页地址}。路径参数要在 Suspense 里读 */
export default function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={null}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PublicProfileView key={id} id={id} />;
}
