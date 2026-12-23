/** 服务之间的内部接口，一个服务一个文件。新增服务就加一个文件并在这里导出。 */
export type { InternalApi, InternalContract } from "./common";
export * from "./identity";
export * from "./event";
export * from "./profile";
export * from "./match";
export * from "./contact";
export * from "./material";
export * from "./agent";
export * from "./tool";
