import type { Metadata } from "next";
import { Suspense } from "react";
import { ManageEvent } from "../../../../src/modules/event/manage";

export const metadata: Metadata = { title: "管理活动 · 交集" };

export default function ManagePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p role="status">正在加载…</p>}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ManageEvent key={id} id={id} />;
}
