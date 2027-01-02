import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckinScreen } from "@jiaoji/feature-activities/checkin-screen";
import "@jiaoji/feature-activities/activity.css";

export const metadata: Metadata = {
  title: "签到大屏 · 交集",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = Promise<{ id: string; activity: string }>;

export default function CheckinScreenPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<p role="status">正在加载…</p>}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Params }) {
  const { id, activity } = await params;
  return <CheckinScreen eventId={id} activityId={activity} />;
}
