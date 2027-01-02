import type { CSSProperties } from "react";
import type { ProfileData, TemplateId } from "@jiaoji/schema";
import { UNNAMED_OWNER, defaultMediaUrl, type ContactChannel, type RenderContext } from "./context";
import { buildPageModel } from "./model";
import { CardTemplate } from "./templates/card";
import { AmberPage } from "./amber/page";
import type { LiveContact } from "./amber/types";
import { toAmberData, type AmberOptions } from "./amber/adapter";

export interface ProfilePageProps {
  /** 已按访问者裁剪的 profileData（裁剪由 packages/policy 的 filterProfile 完成） */
  profile: ProfileData;
  /** 覆盖版式里的模板，用于模板切换预览 */
  template?: TemplateId;
  mediaUrl?: (mediaId: string) => string;
  /** 已按访问者权限筛过的联系渠道（来自联系方式服务）；不传 = 看不到任何渠道 */
  channels?: ContactChannel[];
  liveContact?: LiveContact;
  /** 当前读者在这一场获准查看的需要，随详情一起清除。 */
  eventNeeds?: readonly string[];
  chrome?: boolean;
  /** 整页（固定的顶栏和目录栏，给公开主页用）还是嵌进别的页面里的一块；默认 page */
  rootId?: string;
  mode?: "page" | "embedded";
  /** 选哪个模块、放什么内容的规则（词块个数、默认标题……），见 amber/adapter.ts */
  options?: Partial<AmberOptions>;
}

/** 还没实现的模板（bento、academic……）先用 manual 渲染，不让页面空掉 */
const IMPLEMENTED = new Set<TemplateId>(["manual", "card"]);

export function ProfilePage(props: ProfilePageProps) {
  const { profile, template, mediaUrl, channels, eventNeeds, chrome, rootId, mode, options } =
    props;
  const model = buildPageModel(profile);
  const ctx: RenderContext = {
    owner: profile.owner,
    mediaUrl: mediaUrl ?? defaultMediaUrl,
    ownerView: model.ownerView,
    unnamed: profile.owner.displayName === UNNAMED_OWNER,
    channels: channels ?? [],
  };
  const wanted = template ?? profile.layout.template;
  const use: TemplateId = IMPLEMENTED.has(wanted) ? wanted : "manual";
  if (use === "manual") {
    // 个人说明书（manual）：Amber 模板和积木原型的原样移植，见 amber/
    const data = toAmberData(
      profile,
      { ...ctx, eventNeeds, liveContact: props.liveContact },
      options,
      model,
    );
    return (
      <AmberPage
        rootId={rootId}
        data={data}
        mode={mode}
        chrome={chrome}
        cloudMin={options?.cloudMin}
        order={options?.order}
      />
    );
  }
  const style = { "--jp-accent": profile.layout.theme.accent } as CSSProperties;
  return (
    <div className={`jp-page jp-t-${use}`} style={style} data-template={use}>
      <CardTemplate model={model} ctx={ctx} />
    </div>
  );
}
