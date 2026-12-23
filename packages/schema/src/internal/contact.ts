/** 联系方式（contact）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { ContactAudience, Uuid } from "../common";
import { ContactInput, ContactKind } from "../me";
import { Done, method } from "./common";

const Visible = z.object({ kind: ContactKind, label: z.string(), value: z.string() });

const Stored = Visible.extend({ id: Uuid, audience: ContactAudience });

const QrKind = z.enum(["wechat", "social"]);

export const CONTACT_INTERNAL = {
  connected: method(z.object({ a: Uuid, b: Uuid }), z.object({ connected: z.boolean() })),
  list: method(z.object({ user_id: Uuid }), z.object({ items: z.array(Stored) })),
  add: method(z.object({ user_id: Uuid, input: ContactInput }), z.object({ id: Uuid })),
  update: method(
    z.object({ user_id: Uuid, id: Uuid, input: ContactInput }),
    z.object({ found: z.boolean() }),
  ),
  remove: method(z.object({ user_id: Uuid, id: Uuid }), Done),
  /** 访问者按受众看得到的联系方式；看别人的会留访问记录 */
  visibleTo: method(
    z.object({ viewer_id: Uuid.nullable(), owner_id: Uuid, same_event: z.boolean() }),
    z.object({ items: z.array(Visible) }),
  ),
  qrStatus: method(
    z.object({ user_id: Uuid }),
    z.object({ wechat: z.boolean(), social: z.boolean() }),
  ),
  saveQr: method(z.object({ user_id: Uuid, kind: QrKind, base64: z.string() }), Done),
  removeQr: method(z.object({ user_id: Uuid, kind: QrKind }), Done),
};
