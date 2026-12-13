import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { MEDIA_SAMPLES, ProfilePage } from "@jiaoji/blocks";
import { ProfileData } from "@jiaoji/schema";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";

export const metadata: Metadata = { title: "照片情况样例 · 交集（开发）" };

export function generateStaticParams() {
  return Object.keys(MEDIA_SAMPLES).map((sample) => ({ sample }));
}

export default function MediaSample({ params }: { params: Promise<{ sample: string }> }) {
  return (
    <Suspense fallback={null}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ sample: string }> }) {
  const { sample } = await params;
  const s = MEDIA_SAMPLES[sample];
  if (!s) notFound();
  return <ProfilePage profile={ProfileData.parse(s.data)} template="manual" />;
}
