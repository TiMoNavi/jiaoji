import { Welcome } from "@jiaoji/web-kit/product/welcome";
import type { Metadata } from "next";
import { MyEventList } from "@jiaoji/feature-event/my-events";

export const metadata: Metadata = { title: "我的活动 · 交集" };

export default function EventsPage() {
  return (
    <>
      <Welcome />
      <MyEventList />
    </>
  );
}
