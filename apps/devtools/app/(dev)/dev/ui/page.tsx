import type { Metadata } from "next";
import { Showcase } from "./showcase";
import "@jiaoji/motion/styles.css";
import "./showcase.css";

export const metadata: Metadata = { title: "设计系统 · 交集" };

export default function DesignSystemPage() {
  return <Showcase />;
}
