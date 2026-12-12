import type { Metadata } from "next";
import { MyHomePage } from "@/components/flow/me-page";
import "../me.css";

export const metadata: Metadata = { title: "个人主页 · 交集" };

export default function MePage() {
  return <MyHomePage />;
}
