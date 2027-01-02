import type { MyHome } from "@jiaoji/schema";
import Link from "next/link";
import { useShareFeedback, type ShareFeedback, type Scope } from "../sharing-feedback";
import { SharingPanel } from "../sharing-panel";
import { homeRelease } from "../publication";
import { chatLink } from "./events";

export function useHomeFeedback(home: MyHome, scope: Scope) {
  const source = homeRelease(home);
  return useShareFeedback(scope, source);
}

export function AccessPanel({ home, feedback }: { home: MyHome; feedback: ShareFeedback }) {
  const published = !!home.profile_published_at;
  const release = homeRelease(home);
  return (
    <SharingPanel feedback={feedback}>
      <section>
        <h3>{!published ? "还没有发布" : release ? "已向未登录访客开放" : "未向未登录访客开放"}</h3>
        {release && <p>公开地址 · {home.share_path}</p>}
        <p>
          各场活动沿用同一份说明书。每次发布都需重新勾选是否公开。未勾选时，发布后旧链接也会关闭。
        </p>
        <Link href={chatLink(feedback.scope, true)}>核对草稿与公开设置</Link>
        <small>推荐授权和联系方式可单独修改。别人已保存的图片无法收回。</small>
      </section>
    </SharingPanel>
  );
}
