import type { ActivityView, ExternalKind, RecordConfig } from "@jiaoji/schema";
import { base } from "../cards/progress";
import type { CardSnapshot } from "../cards/snapshot";
import type { ActivityModule } from "../framework";
import makeRecords from "../records";
import { home } from "../records/public";
import { checkEdit, definition, type WindowBlock, type WindowState } from "./access";
import { windowActions } from "./actions";
import { windowApproved, windowConfig } from "./policy";
import { windowView } from "./read";

function progress(block: WindowBlock, view: ActivityView, snapshot: CardSnapshot) {
  if (
    view.kind === block.kind &&
    view.open &&
    !snapshot.ended &&
    windowApproved(block.kind, { ...view.config, window_approval: view.data.window }, block.version)
  )
    return home(block, view, snapshot);
  return { ...base(view, "closed", []), kind: block.kind };
}

/** 平台只装配内置记录引擎，不导入窗口程序、附件、报表、助手工具或其他板块资源。 */
export default function makeExternal(
  kind: ExternalKind,
): ActivityModule<RecordConfig, WindowState> {
  const block = definition(kind);
  const records = makeRecords(kind);
  return {
    kind,
    title: block.title,
    version: block.version,
    needs: {},
    provides: [],
    setupConfig: windowConfig,
    config: windowConfig.refine((config) =>
      config.window_approval
        ? windowApproved(kind, config, block.version)
        : config.notify === undefined,
    ),
    defaultConfig: records.defaultConfig,
    initialState: records.initialState,
    copySettings: records.copySettings,
    forget: records.forget,
    checkChange: records.checkChange,
    validate(config) {
      // 旧授权可能已经失效。关闭原实例时仍须允许移除过期的授权和通知选项。
      const { window_approval: _approval, notify: _notify, ...settings } = config;
      records.validate!(settings, {});
    },
    onEdit: (edit) => checkEdit(kind, edit),
    actions: windowActions(block),
    view: (context) => windowView(block, context),
    progress: (view, snapshot) => progress(block, view, snapshot),
  };
}
