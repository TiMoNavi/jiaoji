import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./product.css";
import "./cards.css";
import "./polish.css";
import "../sky/sky.css";
import "../sky/sidebar.css";

const body = localFont({
  src: "../fonts/inter-latin.woff2",
  variable: "--font-body",
  weight: "400 700",
  display: "swap",
});
const display = localFont({
  src: "../fonts/bricolage-grotesque-latin.woff2",
  variable: "--font-display",
  weight: "500 700",
  display: "swap",
});

export const metadata: Metadata = {
  title: "交集｜办好线下活动，认识对的人",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className={`${body.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
