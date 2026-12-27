import { AppError } from "@jiaoji/server";
import { DEFAULT_EXPOSURE, type PersonalLimit } from "../exposure";
import { bounded, DAY, HOUR, keys, readLimit, unavailable, type ExposureRedis } from "./shared";

const store = `
if ARGV[1]=='1' then redis.call('SET',KEYS[1],'1') else redis.call('DEL',KEYS[1]) end
if ARGV[2]=='' then redis.call('DEL',KEYS[2])
else redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]) end
return 1
`;

// 轮换键按场分开，每个 UTC 日用独立集合记下此人参与过的场次，注销时不扫全库。
const clear = `
for i=1,3 do
  for _,key in ipairs(redis.call('SMEMBERS',KEYS[i])) do redis.call('DEL', key) end
end
for i=1,#KEYS do redis.call('DEL', KEYS[i]) end
return 1
`;

function eraseKeys(prefix: string, id: string, at: number) {
  const days = [0, 1, 2].map((offset) => keys(prefix, at - offset * DAY, id, ""));
  const hours = [0, 1, 2].map((offset) => keys(prefix, at - offset * HOUR, id, "").hour);
  return [
    ...days.map((day) => day.index),
    ...days.flatMap((day) => [day.chat, day.discovery, day.personal]),
    ...hours,
    days[0]!.quiet,
  ];
}

export function preferenceMethods(redis: ExposureRedis, prefix: string) {
  async function preferences(id: string, at: number) {
    const { quiet, personal } = keys(prefix, at, id, "");
    const values = await bounded(redis.mGet([quiet, personal]));
    return readLimit(values[0], values[1]);
  }

  async function setPreferences(id: string, limit: PersonalLimit, at: number) {
    const { maxIntrosToday: max, quiet } = limit;
    if (
      typeof quiet !== "boolean" ||
      (max !== undefined && (!Number.isInteger(max) || max < 0 || max > DEFAULT_EXPOSURE.dailyCap))
    )
      throw new AppError("validation_failed", "请设置免打扰，今天的上限只能是 0 到 12");
    const target = keys(prefix, at, id, "");
    const remaining = Math.ceil((DAY - (at % DAY)) / 1000);
    const result = await bounded(
      redis.eval(store, {
        keys: [target.quiet, target.personal],
        arguments: [quiet ? "1" : "0", max === undefined ? "" : String(max), String(remaining)],
      }),
    );
    if (result !== 1) throw unavailable();
    return limit;
  }

  async function erase(id: string, at: number) {
    const value = await bounded(
      redis.eval(clear, { keys: eraseKeys(prefix, id, at), arguments: [] }),
    );
    if (value !== 1) throw unavailable();
  }
  return { preferences, setPreferences, erase };
}
