import { associations, invalidate, queue } from "./queue";

// 一个 worker 派发一次场次，match 可以连续认领同场里不同的查看者。
// 持租期间下一实例仍可接手同场其他人，到期无人应答时可重新认领。
export const claim =
  queue +
  invalidate +
  `
local e = redis.call('ZRANGE', ready, 0, 0)[1]
if not e then return nil end
local jobs = name('jobs', e)
local function first()
  return redis.call('ZRANGEBYSCORE', jobs, '-inf', now, 'LIMIT', 0, 1)[1]
end
local v = first()
if v == '*' then
  redis.call('ZREM', jobs, v)
  local info = name('attendance', e)
  local high = redis.call('HGET', info, 'high') or '0'
  redis.call('HSET', info, 'baseline', high, 'next', now + 300000)
  ttl(info)
  refresh(e)
  v = first()
end
if not v or not activeViewer(e, v) then
  if v then drop(e, v) end
  plan(e)
  return {}
end
local leases = name('leases', e)
redis.call('HSET', leases, v, ARGV[2])
redis.call('PEXPIRE', leases, active)
redis.call('ZADD', jobs, now + 15000, v)
plan(e)
return {e, v, redis.call('GET', epoch) or ''}
`;

const finish =
  queue +
  `
local e, v, token = ARGV[2], ARGV[3], ARGV[4]
local leases = name('leases', e)
local jobs = name('jobs', e)
local attempts = name('attempts', e)
if redis.call('HGET', leases, v) ~= token then return 0 end
if tonumber(redis.call('ZSCORE', jobs, v) or 0) <= now then return 0 end
redis.call('HDEL', leases, v)
if not activeViewer(e, v) then
  drop(e, v)
  plan(e)
  return 0
end
`;

export const save =
  finish +
  associations +
  `
redis.call('HDEL', attempts, v)
if (redis.call('GET', epoch) or '') ~= ARGV[5] then
  redis.call('ZADD', jobs, now, v)
  plan(e)
  return 0
end
if ARGV[6] == '' then
  drop(e, v)
else
  redis.call('ZREM', jobs, v)
  for n = 7, #ARGV do remember(e, ARGV[n]) end
  local expires = tonumber(redis.call('ZSCORE', name('viewers', e), v))
  redis.call('SET', value(e, v), ARGV[6], 'PX', math.min(600000, expires - now))
end
plan(e)
return 1
`;

export const retry =
  finish +
  `
local attempt = redis.call('HINCRBY', attempts, v, 1)
redis.call('PEXPIRE', attempts, active)
local backoff = math.min(60000, 1000 * 2 ^ math.min(6, attempt - 1))
redis.call('ZADD', jobs, now + backoff, v)
plan(e)
return 1
`;
