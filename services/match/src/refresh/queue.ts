// 活动是 worker 看得到的最小任务单元。每场内部用同一个有序集合表示
// 「待计算」和「计算中」，后者的分值是租约到期时间。读写均不续租旧任务。
export const queue = `
local base = KEYS[1] .. ':'
local now = tonumber(ARGV[1])
local due = base .. 'due'
local ready = base .. 'ready'
local epoch = base .. 'epoch'
local storage = 7200000
local active = 1800000
local function name(kind, id) return base .. kind .. ':' .. id end
local function value(e, v) return name('value', e) .. ':' .. v end
local function ttl(key) redis.call('PEXPIRE', key, storage) end

local function plan(e)
  local jobs = name('jobs', e)
  local head = redis.call('ZRANGE', jobs, 0, 0, 'WITHSCORES')
  if not head[2] then
    redis.call('ZREM', due, e)
    redis.call('ZREM', ready, e)
    return
  end
  redis.call('PEXPIRE', jobs, active)
  if tonumber(head[2]) <= now and redis.call('ZSCORE', ready, e) then
    redis.call('ZADD', ready, now, e)
    ttl(ready)
  else
    redis.call('ZREM', ready, e)
    redis.call('ZADD', due, head[2], e)
    redis.call('ZREMRANGEBYSCORE', due, '-inf', now - storage)
    ttl(due)
  end
end

local function activeViewer(e, v)
  return tonumber(redis.call('ZSCORE', name('viewers', e), v) or 0) > now
end

local function drop(e, v)
  redis.call('ZREM', name('viewers', e), v)
  redis.call('ZREM', name('jobs', e), v)
  redis.call('HDEL', name('leases', e), v)
  redis.call('HDEL', name('attempts', e), v)
  redis.call('DEL', value(e, v))
end
`;

// 同时索引已作为候选出现的人。注销及收窄权限时，即使本人从未刷过卡，
// 仍能主动找到并清理其他人的缓存。索引活得比缓存和查看者登记更久。
export const associations = `
local function remember(e, u)
  local people = name('people', e)
  local events = name('events', u)
  redis.call('ZADD', people, now + 3600000, u)
  redis.call('ZADD', events, now + 3600000, e)
  redis.call('ZREMRANGEBYSCORE', people, '-inf', now)
  redis.call('ZREMRANGEBYSCORE', events, '-inf', now)
  redis.call('PEXPIRE', people, 3600000)
  redis.call('PEXPIRE', events, 3600000)
end
`;

export const invalidate = `
local function refresh(e)
  local viewers = redis.call('ZRANGE', name('viewers', e), 0, -1)
  redis.call('DEL', name('leases', e), name('attempts', e))
  for _, v in ipairs(viewers) do
    if activeViewer(e, v) then
      redis.call('DEL', value(e, v))
      redis.call('ZADD', name('jobs', e), now, v)
    else
      drop(e, v)
    end
  end
  plan(e)
end
`;
