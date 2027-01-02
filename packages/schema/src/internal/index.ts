/** 服务之间的内部接口，一个服务一个文件。新增服务就加一个文件并在这里导出。 */
export { method, query, type InternalApi, type InternalContract } from "./common";
export * from "./identity";
export * from "./event";
export * from "./activity";
export * from "./file";
export * from "./roster";
export * from "./notify";
export * from "./onboarding";
export * from "./profile";
export * from "./contact";
export * from "./introduction";
export * from "./match";
export * from "./material";
export * from "./agent";
export * from "./assistant";
export * from "./tool";
export * from "./signup";
