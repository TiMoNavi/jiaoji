import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckinScan } from "@/src/modules/event/checkin-scan";
import "@/src/modules/event/event.css";
import "@/src/modules/event/app.css";
import "@/src/modules/event/activity.css";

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
