import { Suspense } from "react";
import { FindChat } from "@/components/flow/find-chat";

import "./direction.css";

export default function FindPage() {
  return (
    <Suspense fallback={<p role="status">正在核对本场权限…</p>}>
      <FindChat />
    </Suspense>
  );
}
