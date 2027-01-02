import { Suspense } from "react";
import { FindChat } from "@/components/flow/find-chat";

export default function FindPage() {
  return (
    <Suspense fallback={null}>
      <FindChat />
    </Suspense>
  );
}
