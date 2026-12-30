import assert from "node:assert/strict";
import { inspectKey } from "./validate.mjs";

// 宿主仅提供这一组原子值。没有可遍历的对象路径、姓名字段、任意地址或可执行表达式。
const hosts = {
  event: {
    fields: "title subtitle organizer_name description date time place floor code details",
    list: "keywords",
    layout: "columns",
    address: "invite",
  },
  team: {
    fields: "event_title name idea progress recruiting headcount vacancies deadline",
    list: "gaps",
    layout: "people",
    address: "target",
  },
  project: {
    fields: "event_title title tagline progress summary headcount exhibit location",
    list: "gaps",
    layout: "people",
    address: "target",
  },
};

function shape(value, keys, where) {
  assert(value && typeof value === "object" && !Array.isArray(value), where + " 需要对象");
  const allowed = keys.split(" ");
  for (const key of Object.keys(value)) assert(allowed.includes(key), where + " 不支持字段 " + key);
}

function label(value, max) {
  assert(
    typeof value === "string" &&
      value.trim() &&
      value.length <= max &&
      !/[<>@]|https?:|\d{7}/iu.test(value.normalize("NFKC")),
    "海报说明文字无效",
  );
}

function list(value, min, max) {
  assert(Array.isArray(value) && value.length >= min && value.length <= max, "海报列表项数不正确");
  return value;
}

const primitives = {
  path: "d",
  circle: "cx cy r",
  ellipse: "cx cy rx ry",
  rect: "x y width height rx ry",
};
const style =
  "shape fill stroke strokeWidth fillOpacity strokeOpacity strokeDasharray strokeLinecap transform";

function inspectAttribute(key, value) {
  if (key === "shape") return;
  if (key === "d")
    return assert(
      typeof value === "string" &&
        value.length <= 1000 &&
        /^[Mm][MmLlAaVvHhSsQqZzCcTtEe0-9.+,\s-]*$/.test(value),
      "海报路径无效",
    );
  if (key === "fill" || key === "stroke")
    return assert(
      typeof value === "string" &&
        /^(?:none|orb|peach|aqua|#[a-f\d]{3}(?:[a-f\d]{3})?)$/i.test(value),
      "海报颜色无效",
    );
  if (key === "strokeLinecap")
    return assert(["round", "square", "butt"].includes(value), "海报线端无效");
  if (key === "strokeDasharray")
    return assert(typeof value === "string" && /^[0-9. ,]{1,40}$/.test(value), "海报虚线无效");
  if (key === "transform")
    return assert(
      typeof value === "string" && /^rotate\([-\d. ,]{1,40}\)$/.test(value),
      "仅支持旋转插画",
    );
  const between = (min, max) => Number.isFinite(value) && value >= min && value <= max;
  if (key.endsWith("Opacity")) return assert(between(0, 1), "海报透明度无效");
  assert(between(-720, 720), "海报坐标无效");
}

function inspectArt(item) {
  assert(
    item && typeof item.shape === "string" && Object.hasOwn(primitives, item.shape),
    "海报图元不支持",
  );
  const keys = primitives[item.shape];
  shape(item, keys + " " + style, "海报插画");
  for (const key of keys.split(" "))
    if (item.shape !== "rect" || !["rx", "ry"].includes(key))
      assert(Object.hasOwn(item, key), "海报图元缺少 " + key);
  for (const [key, value] of Object.entries(item)) inspectAttribute(key, value);
}

function inspectInfo(info, host, field) {
  assert(info?.layout === host.layout, "海报信息排列不匹配");
  if (info.layout === "people") {
    shape(info, "layout heading", "海报成员栏");
    field(info.heading);
    return;
  }
  shape(info, "layout columns", "海报信息栏");
  for (const col of list(info.columns, 2, 2)) {
    shape(col, "label main sub", "海报信息栏");
    label(col.label, 10);
    field(col.main);
    field(col.sub);
  }
}

export function inspectPoster(item) {
  shape(item, "id host name badge fields info ticket art", "海报");
  inspectKey(item.id);
  assert(typeof item.host === "string" && Object.hasOwn(hosts, item.host), "未知海报宿主");
  const host = hosts[item.host];
  const field = (key) => assert(host.fields.split(" ").includes(key), "海报字段不在授权范围");
  label(item.name, 24);
  label(item.badge, 6);
  const { fields, info, ticket, art } = item;
  shape(fields, "organizer title subtitle tags body", "海报字段");
  for (const key of [fields.organizer, fields.title, fields.subtitle, ...list(fields.body, 1, 3)])
    field(key);
  assert(fields.tags === host.list, "海报标签来源不匹配");
  inspectInfo(info, host, field);
  shape(ticket, "destination scan meta large size spacing", "海报票根");
  assert(ticket.destination === host.address, "海报二维码只能指向当前宿主");
  label(ticket.scan, 12);
  field(ticket.meta);
  field(ticket.large);
  assert(
    Number.isFinite(ticket.size) && ticket.size >= 16 && ticket.size <= 27,
    "海报票根字号无效",
  );
  assert(
    Number.isFinite(ticket.spacing) && ticket.spacing >= 0 && ticket.spacing <= 3,
    "海报票根字距无效",
  );
  for (const entry of list(art, 1, 32)) inspectArt(entry);
}
