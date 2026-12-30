import type { ReactElement } from "react";
import { PosterDialog as Dialog, invitationSource, type PosterProps } from "@jiaoji/web-kit/poster";

type Props = {
  title: string;
  label?: string;
  className?: string;
  children: ReactElement<PosterProps>;
};

// 邀请页也由服务端渲染，跨入客户端弹窗前只保留允许画上海报的字段。
export function PosterDialog({ children, ...props }: Props) {
  return <Dialog {...props} source={invitationSource(children.props)} />;
}
