"use client";

import dynamic from "next/dynamic";

// 只有接口确认已入场才渲染该组件。访客不下载工作台。
export const MemberWorkspace = dynamic(() =>
  import("@jiaoji/web-kit/components/flow/workspace-page").then((module) => module.WorkspacePage),
);

export const MemberEntrance = dynamic(() =>
  import("./participant").then((module) => module.Participant),
);
