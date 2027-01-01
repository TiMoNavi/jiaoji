import type { Metadata } from "next";
import { MyHomePage } from "@jiaoji/feature-profile/me-page";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";
import "../me.css";
import "../me-account.css";
import "./cover.css";

export const metadata: Metadata = { title: "个人主页 · 交集" };

export default function MePage() {
  return <MyHomePage />;
}
