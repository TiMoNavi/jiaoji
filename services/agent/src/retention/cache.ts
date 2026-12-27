import type { Redis } from "ioredis";
import { delegationKey, replayKeys, retiredKey, turnLock } from "../replay";

export type Retire = (ids: string[], runs: string[]) => Promise<void>;

// 与追加事件、保存工具委派用同一把回合锁。短暂保留空标记，避免旧编号立即重建。
const removeScript = `
local count=tonumber(ARGV[1])
for index=1,count do
  local base=(index-1)*4
  redis.call('DEL',KEYS[base+1],KEYS[base+2],KEYS[base+3])
  redis.call('SET',KEYS[base+4],'1','EX',600)
end
for index=count*4+1,#KEYS do redis.call('DEL',KEYS[index]) end
return count
`;

export function retireCache(redis: Redis): Retire {
  return async (ids, runs) => {
    const keys = ids.flatMap((id) => [...replayKeys(id), turnLock(id), retiredKey(id)]);
    for (const run of runs) keys.push(delegationKey(run));
    const removed = await redis.eval(removeScript, keys.length, ...keys, String(ids.length));
    if (removed !== ids.length) throw new Error("清理对话缓存未完成");
  };
}
