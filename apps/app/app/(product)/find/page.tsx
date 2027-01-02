import { Suspense } from "react";
import { FindChat, FindLanding } from "@/components/flow/find-chat";

import "./direction.css";

export default function FindPage() {
  return (
    <Suspense fallback={<FindLanding />}>
      <FindChat />
    </Suspense>
  );
}
