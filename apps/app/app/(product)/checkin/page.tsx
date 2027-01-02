import { CloudState } from "@jiaoji/web-kit/sky";
import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckinScan } from "@jiaoji/feature-activities/checkin-scan";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";
import "@jiaoji/feature-activities/activity.css";

export const metadata: Metadata = {
  title: "签到 · 交集",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function CheckinPage() {
  return (
    <main className="ev ec-scan-page sky-surface">
      <Suspense fallback={<CloudState role="status">正在加载…</CloudState>}>
        <CheckinScan />
      </Suspense>
    </main>
  );
}
