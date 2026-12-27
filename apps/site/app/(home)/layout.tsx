import type { Metadata } from "next";
import localFont from "next/font/local";
import { Providers } from "@/components/providers";
import "./globals.css";
import "./hero-field.css";
import "./people-flow.css";
import "./responsive.css";
import "./refinements.css";
import "./presentation.css";
import "./navigation.css";

// Exact Google font binaries from the original Signalry preview cache.
const body = localFont({
  src: "../../../../packages/web-kit/src/fonts/inter-latin.woff2",
  variable: "--font-body",
  weight: "400 700",
  display: "swap",
});
const display = localFont({
  src: "../../../../packages/web-kit/src/fonts/bricolage-grotesque-latin.woff2",
  variable: "--font-display",
  weight: "500 700",
  display: "swap",
});

export const metadata: Metadata = {
  title: "交集｜办好线下活动，认识对的人",
  description:
    "交集帮主办方安排 100–300 人的线下活动，管理报名、日程、签到、组队和比赛。参与者可以请 AI 整理个人主页，确认发布后，查看同场推荐和互补理由。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className={`${body.variable} ${display.variable} antialiased`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
