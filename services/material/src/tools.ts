/** material.* 工具的实现。只依赖材料服务本身，网关和内部接口都经这里调用。 */
import {
  materialDescribePhoto,
  materialFetchLink,
  materialList,
  materialRead,
} from "@jiaoji/schema";
import type { z } from "zod";
import { AppError } from "@jiaoji/server";
import { redactMaterial } from "./files";
import type { MaterialOwner, MaterialService } from "./service";

export function validated<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError("validation_failed", "材料请求的格式无效");
  return result.data;
}

export function createMaterialTools(service: MaterialService) {
  return {
    "material.list": async (owner: MaterialOwner, raw: unknown) => {
      validated(materialList.input, raw);
      return materialList.output.parse({ items: await service.list(owner, true) });
    },
    "material.read": async (owner: MaterialOwner, raw: unknown) => {
      const { id, range } = validated(materialRead.input, raw);
      return materialRead.output.parse(await service.read(owner, id, range));
    },
    "material.fetch_link": async (owner: MaterialOwner, raw: unknown) => {
      const { url, purpose } = validated(materialFetchLink.input, raw);
      return materialFetchLink.output.parse(await service.fetchLink(owner, url, purpose));
    },
    "material.describe_photo": async (owner: MaterialOwner, raw: unknown) => {
      const { id } = validated(materialDescribePhoto.input, raw);
      const photo = await service.describe(owner, id);
      return materialDescribePhoto.output.parse({
        ...photo,
        caption: redactMaterial(photo.caption ?? ""),
        alt: redactMaterial(photo.alt ?? ""),
      });
    },
  };
}
