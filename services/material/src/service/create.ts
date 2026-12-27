import { createMaterialRuntime, type MaterialDependencies, type MaterialRuntime } from "./runtime";
import { avatarImage, describe, list, read } from "./read";
import { completeUpload, createUpload } from "./upload";
import { fetchLink, submitLink, verifyLink } from "./link";
import { withdraw } from "./records";
import { processMaterial } from "./processing";
import { reviewPhoto } from "./photo-review";

function expose(runtime: MaterialRuntime) {
  return {
    list: list.bind(null, runtime),
    read: read.bind(null, runtime),
    describe: describe.bind(null, runtime),
    avatarImage: avatarImage.bind(null, runtime),
    createUpload: createUpload.bind(null, runtime),
    completeUpload: completeUpload.bind(null, runtime),
    submitLink: submitLink.bind(null, runtime),
    fetchLink: fetchLink.bind(null, runtime),
    verifyLink: verifyLink.bind(null, runtime),
    withdraw: withdraw.bind(null, runtime),
    process: processMaterial.bind(null, runtime),
    reviewPhoto: reviewPhoto.bind(null, runtime),
  };
}

export type MaterialService = ReturnType<typeof createMaterialService>;

export function createMaterialService(deps: MaterialDependencies) {
  return expose(createMaterialRuntime(deps));
}
