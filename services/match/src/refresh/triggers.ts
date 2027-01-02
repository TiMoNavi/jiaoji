import { associations, invalidate, queue } from "./queue";

export const watch =
  queue +
  associations +
  `
local e, v = ARGV[2], ARGV[3]
local viewers = name('viewers', e)
for _, stale in ipairs(redis.call('ZRANGEBYSCORE', viewers, '-inf', now)) do
  drop(e, stale)
end
if not activeViewer(e, v) then drop(e, v) end
redis.call('ZADD', viewers, now + active, v)
redis.call('PEXPIRE', viewers, active)
remember(e, v)
local cached = redis.call('GET', value(e, v))
if not cached then
  redis.call('ZADD', name('jobs', e), 'NX', now, v)
  plan(e)
end
return cached
`;

export const changed =
  queue +
  invalidate +
  `
local e, change = ARGV[2], ARGV[3]
if change ~= '' then
  local seen = name('seen', e)
  redis.call('ZREMRANGEBYSCORE', seen, '-inf', now)
  if redis.call('ZADD', seen, 'NX', now + storage, change) == 0 then return 0 end
  ttl(seen)
end
refresh(e)
return 1
`;

export const linkedEvents =
  queue +
  `
return redis.call('ZRANGEBYSCORE', name('events', ARGV[2]), '(' .. now, '+inf')
`;

// 单独的 * 队列项避免仍在途的上个批次完成时抵消下一批。
// 以本场实际到场高点为准，避免撤销再补签反复触发。
export const attendance =
  queue +
  `
local e, count = ARGV[2], tonumber(ARGV[3])
local info = name('attendance', e)
local high = tonumber(redis.call('HGET', info, 'high') or 0)
if count <= high then return 0 end
redis.call('HSET', info, 'high', count)
ttl(info)
local baseline = tonumber(redis.call('HGET', info, 'baseline') or 0)
if count - baseline < 10 then return 0 end
local at = tonumber(redis.call('HGET', info, 'next') or 0)
local added = redis.call('ZADD', name('jobs', e), 'NX', math.max(at, now), '*')
plan(e)
return added
`;

export const eraseEvent =
  queue +
  `
local e = ARGV[2]
for _, u in ipairs(redis.call('ZRANGE', name('people', e), 0, -1)) do
  redis.call('DEL', value(e, u))
  redis.call('ZREM', name('events', u), e)
end
for _, v in ipairs(redis.call('ZRANGE', name('viewers', e), 0, -1)) do
  redis.call('DEL', value(e, v))
end
for _, kind in ipairs({'people','viewers','jobs','leases','attempts','attendance','seen'}) do
  redis.call('DEL', name(kind, e))
end
redis.call('ZREM', ready, e)
redis.call('ZREM', due, e)
return 1
`;

// 首次入选但尚未写入缓存时，反向索引里还没有这个人。
// 换一个不含身份的代号，让这次删除以前领取的计算重新核实。
export const eraseUser =
  queue +
  invalidate +
  `
local u = ARGV[2]
redis.call('SET', epoch, ARGV[3], 'PX', 60000)
for _, e in ipairs(redis.call('ZRANGE', name('events', u), 0, -1)) do
  drop(e, u)
  redis.call('ZREM', name('people', e), u)
  refresh(e)
end
redis.call('DEL', name('events', u))
return 1
`;
