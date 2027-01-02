import type { Metadata } from "next";
import { PeoplePreview } from "./preview";

export const metadata: Metadata = { title: "找人对话预览 · 交集" };

export default function PeoplePreviewPage() {
  return <PeoplePreview />;
}
