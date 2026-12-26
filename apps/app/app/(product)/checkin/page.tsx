import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckinScan } from "@jiaoji/feature-activities/checkin-scan";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";
import "@jiaoji/feature-activities/activity.css";

export const metadata: Metadata = { title: "签到 · 交集" };

export default function CheckinPage() {
  return (
    <main className="ev">
      <Suspense fallback={<p role="status">正在加载…</p>}>
        <CheckinScan />
      </Suspense>
    </main>
  );
}
