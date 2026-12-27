import type { MyHome } from "@jiaoji/schema";
import { useLogout } from "@jiaoji/web-kit/lib/session";
import { Button } from "@jiaoji/web-kit/components/aui/button-clean";
import { Face } from "@jiaoji/web-kit/components/flow/shell";

const PROVIDER_NAME: Record<string, string> = {
  phone: "手机号",
  email: "邮箱",
  wechat_mp: "微信",
  wechat_open: "微信",
  github: "GitHub",
  logto: "账号密码",
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" });

type AccountProps = { home: MyHome; onEdit: () => void; onManage: () => void };

function AvatarRow({ home, onEdit }: Pick<AccountProps, "home" | "onEdit">) {
  return (
    <div className="mp-row">
      <span className="mp-label">
        <b>头像</b>
        <small>JPG、PNG 或 WebP</small>
      </span>
      <span className="mp-control">
        <span className="mp-mini">
          <Face name={home.display_name} handle={home.handle} size={36} />
        </span>
        <Button size="sm" variant="secondary" onClick={onEdit}>
          更换
        </Button>
      </span>
    </div>
  );
}

function ProfileSettings({ home, onEdit }: AccountProps) {
  return (
    <section className="mp-card">
      <AvatarRow home={home} onEdit={onEdit} />
      <div className="mp-row">
        <span className="mp-label">
          <b>昵称</b>
        </span>
        <span className="mp-control">
          <span className="mp-value">{home.display_name}</span>
          <Button size="sm" variant="secondary" onClick={onEdit}>
            修改
          </Button>
        </span>
      </div>
      <div className="mp-row">
        <span className="mp-label">
          <b>主页地址</b>
          <small>30 天内只能改一次</small>
        </span>
        <span className="mp-control">
          <span className="mp-value">
            {home.public_page && home.profile_published_at && home.share_path
              ? home.share_path
              : "未公开"}
          </span>
          <Button size="sm" variant="secondary" onClick={onEdit}>
            修改
          </Button>
        </span>
      </div>
    </section>
  );
}

function LoginDetails({ home }: Pick<AccountProps, "home">) {
  return (
    <section className="mp-card">
      <div className="mp-row">
        <span className="mp-label">
          <b>登录方式</b>
        </span>
        <span className="mp-value">
          {home.providers.length
            ? home.providers.map((p) => PROVIDER_NAME[p] ?? p).join("、")
            : "—"}
        </span>
      </div>
      <div className="mp-row">
        <span className="mp-label">
          <b>加入时间</b>
        </span>
        <span className="mp-value">{day(home.created_at)}</span>
      </div>
    </section>
  );
}

export function AccountTab(props: AccountProps) {
  const { pending, leave } = useLogout();
  return (
    <section className="mp-page">
      <header className="mp-head">
        <h2>账号设置</h2>
        <p>手机号、微信等登录凭证只用来确认是你本人，不会显示在任何页面上。</p>
      </header>
      <ProfileSettings {...props} />
      <section className="mp-card">
        <div className="mp-row">
          <span className="mp-label">
            <b>公开与分享</b>
            <small>每次发布单独选择访客能否打开，分享反馈选填。</small>
          </span>
          <Button size="sm" variant="secondary" onClick={props.onManage}>
            管理
          </Button>
        </div>
      </section>
      <header className="mp-head">
        <h2>登录与身份</h2>
      </header>
      <LoginDetails home={props.home} />
      <section className="mp-card mp-alone">
        <div className="mp-row">
          <span className="mp-label">
            <b>退出登录</b>
            <small>退出后需要重新登录才能看到你的活动和画像</small>
          </span>
          <Button size="sm" variant="destructive" disabled={pending} onClick={leave}>
            {pending ? "正在退出…" : "退出登录"}
          </Button>
        </div>
      </section>
    </section>
  );
}
