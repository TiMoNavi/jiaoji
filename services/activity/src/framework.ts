/** 板块用各自的 block.json 说明，由目录生成注册索引。服务只运行仓库内受信任的实现。 */
import type { Row, Snapshot } from "./service/types";
import type { RecordRow } from "./moderation/records";
import type { ActivityIntegration } from "./integration";
import type {
  ActivityKind,
  ActivityCard,
  ActivityResource,
  EventRole,
  DirectNotificationKind,
  NotificationTarget,
  ReportSection,
  ReportTable,
} from "@jiaoji/schema";
import type { z } from "zod";
import type { CardInput } from "./cards/snapshot";

export interface ModuleContext<Config, State> {
  activityId: string;
  /** 主办方改设置时递增，旧版测试和仅供上游投影的上下文可缺省。 */
  readonly version?: number;
  readonly kindVersion?: number;
  /** 视图交付前复核场次、入场和实例，返回同一设置版本下的最新记录。不得在写入事务内调用。 */
  verifyInstance?: () => Promise<{ state: State; now: Date } | undefined>;
  open: boolean;
  /** 已连接但手动关闭或未到开放时间的上游仍用于查询历史。 */
  closedSources?: ReadonlySet<string>;
  /** 从报名服务取本次入场标识，旧记录可能没有。 */
  admissions: ReadonlyMap<string, string>;
  config: Config;
  state: State;
  /**
   * role 是对外身份：能管理活动的人是 organizer。participant 是作为成员参加（管理员同时也参加）；
   * onsite 是能做现场补签和任务确认的人。
   */
  actor: {
    userId: string;
    role: EventRole;
    participant: boolean;
    onsite: boolean;
    purpose?: "assistant";
  };
  now: Date;
  /** 本场已入场的人（含主办方） */
  members: () => Promise<Map<string, EventRole>>;
  /** 仅算公开视图时按需复验活动的名单范围，不在写入锁内调用。 */
  canViewMembers?: () => Promise<boolean>;
  /** 昵称；查不到的人（已注销）不在结果里 */
  names: (ids: string[]) => Promise<Map<string, string>>;
  /** 仅供海报在同一批昵称中核对有效账号。地址仍需由匿名读者复核公开权限。 */
  posterIdentity?: (userId: string) => { avatarUrl: string | null } | undefined;
  /** 接入的上游提供的东西，按接口名；没接就没有 */
  upstream: Partial<Resources>;
}

export interface TeamResource {
  id: string;
  name: string;
  leader: string;
  members: string[];
  /** 入队时生成，离队清除。仅供下游绑定队伍授权，不在外部视图暴露。 */
  membership?: Record<string, string>;
}

/** 模块之间能传递的内容。上游只给这些，下游读不到上游的状态 */
export interface Resources {
  /** 分场签到只读开关、环节编号和对应版本，不传收藏者或讲者资料 */
  sessions: { open: boolean; versions: ReadonlyMap<string, number> };
  teams: TeamResource[];
  entries: EntryResource[];
  /** 已签到的人 */
  attendees: string[];
  /** 每个人完成了几项任务 */
  completions: { user_id: string; done: number }[];
}

export interface EntryResource {
  /** 公布成绩时保留来源，以便队名撤下后清除快照中的署名。 */
  team_id?: string | null;
  id: string;
  title: string;
  summary: string;
  /** 队伍项目的队名；个人项目为空，名字按 owner 查 */
  team_name: string | null;
  owner: string;
  members: string[];
}

export type ActionNotice = Pick<NotificationTarget, "target_id" | "version"> & {
  kind: Exclude<DirectNotificationKind, "activity_update">;
  recipient_id: string;
};

export interface ModuleAction<Config, State> {
  input: z.ZodType;
  roles: EventRole[];
  /** 工作人员也能做 */
  onsite?: boolean;
  /** 活动结束后默认仅管理者补录，true 留给所有获准角色，false 全部停止 */
  afterEnd?: boolean;
  /** 核对板块截止和上游状态，重放同一请求也须通过。 */
  checkAvailability?: (
    context: ModuleContext<Config, State>,
    input: never,
    replaying: boolean,
  ) => void;
  /** 同一个动作也能由管理者处置他人内容时，按锁内最新目标复核是否例外。 */
  mayModerate?: (
    context: ModuleContext<Config, State>,
    input: never,
    replaying: boolean,
  ) => boolean;
  /** 仅供退出已撤下内容。仍须有效活动，锁定板块后复验，仅本人可退出。 */
  mayExitAfterClosure?: (state: State, userId: string, input: unknown) => boolean;
  /** 本人撤回授权或分工不受截止时间限制，仍在锁内核对本人、入场与所属对象。 */
  mayWithdraw?: (input: unknown) => boolean;
  /** 同一个请求号重试时同时校验本次入场和原始输入，不放宽时间、身份或开放检查。 */
  bindReceipt?: boolean;
  /** 操作对象来自报名名单时，在锁外查名单权限，锁内按当前来源复验。 */
  requiresMemberList?: (config: Config) => boolean;
  /** 手动关闭后默认留给获准的现场人员和管理者 */
  whenClosed?: "nobody" | "managers";
  /** 返回新状态；没有变化时原样返回传入的 state */
  apply: (context: ModuleContext<Config, State>, input: never) => State | Promise<State>;
  /** 仅在状态变化时调用。通知请求和动作一起提交，不在事务中请求其他服务。 */
  notification?: (
    context: ModuleContext<Config, State>,
    next: State,
    input: never,
  ) => ActionNotice | null;
}

interface Settings<Config> {
  open: boolean;
  links: Record<string, string>;
  config: Config;
}

export interface ActivityEdit<Config, State> {
  readonly activityId?: string;
  readonly kindVersion?: number;
  state: State;
  before: Settings<Config>;
  after: Settings<Config>;
  version: number;
  members: ReadonlyMap<string, EventRole>;
}

/** 只给具备对应操作权限的现场人员返回可选对象。 */
export interface OnsiteQuery<Config, State> {
  targetsOf: string;
  /** 需要同名消歧时，按本次入场号生成短号，不向现场人员提供入场号原值。 */
  references?: (admissions: ReadonlyMap<string, string>) => ReadonlyMap<string, string>;
  includeSelf: boolean;
  checkAvailability: (context: ModuleContext<Config, State>) => void;
}

export interface ActivityModule<Config, State> extends ActivityIntegration {
  kind: ActivityKind;
  version: number;
  title: string;
  provides: ActivityResource[];
  /** 可以接入的上游：名字到资源类型。都是选接 */
  needs: Record<string, ActivityResource>;
  config: z.ZodType<Config>;
  /** 保存时还要核对动态授权。读已有设置时仅检查持久配置，授权仍由板块实时复核。 */
  setupConfig?: z.ZodType<Config>;
  defaultConfig: () => Config;
  initialState: () => State;
  /** 入场、退出和配置修改后，以当前入场重新核对人员身份。 */
  currentRow?: (row: Row, admissions: ReadonlyMap<string, string>) => Row;
  bindState?: (state: State, config: Config, admissions: ReadonlyMap<string, string>) => State;
  /** 删除上游和改接来源共用的兼容处理，在场次写入锁内进行。 */
  detach?: (row: Row, source: Row, snapshot: Snapshot) => Pick<Row, "config" | "links" | "state">;
  prepareResources?: (source: Row, snapshot: Snapshot, upstream: Partial<Resources>) => void;
  reportable?: (
    row: Row,
    kind: RecordRow["targetKind"],
    id: string,
    members: Snapshot["members"],
  ) => boolean;
  redact?: (row: Row, report: RecordRow, rows: Row[]) => boolean;
  /** 检查配置和接入的上游对不对得上 */
  validate?: (config: Config, upstream: Record<string, { kind: string; config: unknown }>) => void;
  actions: Record<string, ModuleAction<Config, State>>;
  /** 按访问者裁剪后能看到什么 */
  view: (context: ModuleContext<Config, State>) => unknown;
  /** 发现页的卡片。仅由开启且已复验本人资格的板块提供。 */
  cards?: (input: CardInput) => ActivityCard[];
  /** 给下游的内容 */
  provide?: {
    [Name in keyof Resources]?: (context: ModuleContext<Config, State>) => Promise<Resources[Name]>;
  };
  /** 改配置会让已有数据对不上时，抛出说明原因的错误 */
  checkChange?: (
    state: State,
    before: Config,
    after: Config,
    members: { roles: ReadonlyMap<string, EventRole>; admissions: ReadonlyMap<string, string> },
  ) => void;
  /** 列表只带管理摘要，大图等按单个实例另查。 */
  manageSettings?: (config: Config) => Config;
  /** 仅在已有实例的版本核对和行锁内还原管理摘要占位，结果仍须通过完整配置校验。 */
  mergeSettings?: (previous: Config, input: unknown) => unknown;
  /** 账号注销时删掉配置里的这个人（例如评委名单） */
  forgetConfig?: (config: Config, userId: string) => Config;
  /** 接线验证后按新配置同步板块状态，同一次编辑最多发一轮通知 */
  onEdit?: (edit: ActivityEdit<Config, State>) => {
    state: State;
    notification?: {
      kind: Exclude<DirectNotificationKind, "activity_update">;
      recipients: string[];
    };
  };
  /** 已经有数据、换上游会对不上时返回 true */
  linksLocked?: (state: State) => boolean;
  /** 只读查询（例如签到码） */
  queries?: Record<
    string,
    | OnsiteQuery<Config, State>
    | {
        roles: EventRole[];
        onsite?: boolean;
        /** 关闭板块或活动结束后不再提供本查询 */
        liveOnly?: boolean;
        /** 按请求中单个 v 核对配置版本，交付前再核对身份与板块状态。 */
        versioned?: boolean;
        run: (context: ModuleContext<Config, State>) => unknown;
      }
  >;
  /** 主办方看的总数，和可以导出的一张表 */
  report?: (context: ModuleContext<Config, State>) => Promise<{
    metrics: ReportSection["metrics"];
    table?: Omit<ReportTable, "name">;
  }>;
  /** 账号注销时删掉这个人的数据 */
  forget: (state: State, userId: string) => State;
  /** 里面的项目能挂附件的板块实现它。slot 不存在返回 null */
  attachments?: (
    context: ModuleContext<Config, State>,
    slot: string,
    present: ReadonlyMap<string, EventRole>,
    writing?: boolean,
  ) => {
    writable: boolean;
    mayModerate: boolean;
    team_name: string | null;
    deadline: string | null;
  } | null;
}

/** 注册表里不关心各模块具体的类型 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyModule = ActivityModule<any, any>;
