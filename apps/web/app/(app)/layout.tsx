import type { ReactNode } from "react";
import { Header } from "../../src/modules/event/shell";
import "../../src/modules/event/event.css";
import "../../src/modules/event/app.css";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="ev ap">
      <Header />
      <main className="ap-main">{children}</main>
    </div>
  );
}
