import type { Metadata } from "next";
import { LoginRedirect } from "@/components/flow/login-redirect";

export const metadata: Metadata = { title: "登录 · 交集" };

export default function LoginPage() {
  return <LoginRedirect />;
}
