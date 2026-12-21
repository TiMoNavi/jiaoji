import type { ProfileData } from "@jiaoji/schema";
import { UNNAMED_OWNER, defaultMediaUrl, type ContactChannel, type RenderContext } from "./context";
import { buildPageModel } from "./model";
import { toAmberData, type AmberOptions } from "./amber/adapter";
import { AmberPage } from "./amber/page";

/**
 * 只渲染 profileData 里的栏目（不带顶栏、目录），用于“积木总览”和编辑器里的单块预览。
 * 同一页里放多份预览时，给每份传不同的 rootId。
 */
export function SectionPreview({
  profile,
  mediaUrl,
  channels,
  options,
  rootId,
}: {
  profile: ProfileData;
  mediaUrl?: (mediaId: string) => string;
  channels?: ContactChannel[];
  options?: Partial<AmberOptions>;
  rootId?: string;
}) {
  const model = buildPageModel(profile);
  const ctx: RenderContext = {
    owner: profile.owner,
    mediaUrl: mediaUrl ?? defaultMediaUrl,
    ownerView: model.ownerView,
    unnamed: profile.owner.displayName === UNNAMED_OWNER,
    channels: channels ?? [],
  };
  const data = toAmberData(profile, ctx, options, model);
  return (
    <AmberPage
      data={data}
      mode="embedded"
      chrome={false}
      rootId={rootId}
      cloudMin={options?.cloudMin}
      order={options?.order}
    />
  );
}
