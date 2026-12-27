import { cache, Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { PublicProfileView } from "@jiaoji/feature-profile/public-profile";
import { loadPreview, previewMetadata, publicOrigin } from "@/lib/profile-preview";

type Props = { params: Promise<{ id: string }> };
// 只在同一次响应中复用，下一次打开时重新核对发布和访问权限。
const preview = cache(loadPreview);
export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const origin = publicOrigin(await headers(), process.env.SITE_ORIGIN);
  return previewMetadata(await preview(id), origin);
}

export default function ProfilePage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <p className="paper-state" role="status">
          正在加载画像…
        </p>
      }
    >
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  await connection();
  const { id } = await params;
  const release = await preview(id);
  return <PublicProfileView key={id} id={id} initial={release?.profile ?? null} />;
}
