// 用短期版本标记拦住刚注销或清场前发起、尚未落库的写入。
// 标记不含会话正文，也不保留明文用户编号；它与会话的最长寿命相同。
const common = `
local base = KEYS[1]
local day = 86400000
local sequence = base .. 'sequence'
local function fence(kind, subject)
  return base .. 'fence:' .. redis.sha1hex(kind .. ':' .. subject)
end
local function index(kind, subject)
  return base .. kind .. ':' .. subject
end
local function unlink(id, event, people)
  if event then redis.call('ZREM', index('event', event), id) end
  for _, user in ipairs(people) do
    redis.call('ZREM', index('user', user), id)
  end
end
local function subjects(key)
  local meta = redis.call('HMGET', key, 'event', 'people')
  return meta[1], cjson.decode(meta[2] or '[]')
end
`;

export const load =
  common +
  `
local key = base .. 'data:' .. ARGV[1]
local row = redis.call('HMGET', key, 'version', 'data', 'event')
return {row[1] or '', row[2] or '', row[3] or '', redis.call('GET', sequence) or '0'}
`;

const validate = `
local id, before, current = ARGV[1], ARGV[2], ARGV[3]
local event, people, data = ARGV[4], cjson.decode(ARGV[5]), ARGV[6]
local key = base .. 'data:' .. id
if (redis.call('HGET', key, 'version') or '') ~= before then return 0 end
local previous, users = subjects(key)
if previous and previous ~= event then return 0 end
local function erased(kind, subject)
  return tonumber(redis.call('GET', fence(kind, subject)) or 0) > tonumber(ARGV[7])
end
if erased('event', event) then return 0 end
for _, user in ipairs(people) do
  if erased('user', user) then return 0 end
end
`;

// 每次替换同时移除旧索引并登记新索引，不因连续写入延长正文的首写期限。
export const save =
  common +
  validate +
  `
local left = redis.call('PTTL', key)
if left == 0 then return 0 end
if left < 0 or left > day then left = day end
local instant = redis.call('TIME')
local now = tonumber(instant[1]) * 1000 + math.floor(tonumber(instant[2]) / 1000)
local function link(kind, subject)
  local idx = index(kind, subject)
  redis.call('ZREMRANGEBYSCORE', idx, '-inf', now)
  redis.call('ZADD', idx, now + left, id)
  if redis.call('PTTL', idx) < left then redis.call('PEXPIRE', idx, left) end
end
unlink(id, previous, users)
redis.call('HSET', key, 'event', event, 'people', ARGV[5], 'data', data, 'version', current)
redis.call('PEXPIRE', key, left)
link('event', event)
for _, user in ipairs(people) do link('user', user) end
return 1
`;

export const mark =
  common +
  `
local next = redis.call('INCR', sequence)
redis.call('PEXPIRE', sequence, day + 60000)
redis.call('SET', fence(ARGV[1], ARGV[2]), next, 'PX', day)
return next
`;

// 过期的索引可能指向已更新或已消失的会话。删之前用当前记录复查一遍。
// 每批只处理有限的会话；中断后，新一批从剩余索引开头继续。
export const sweep =
  common +
  `
local kind, subject = ARGV[1], ARGV[2]
local idx = index(kind, subject)
local function belongs(event, people)
  if kind == 'event' then return event == subject end
  for _, user in ipairs(people) do
    if user == subject then return true end
  end
  return false
end
for _, id in ipairs(redis.call('ZRANGE', idx, 0, 15)) do
  local key = base .. 'data:' .. id
  local event, people = subjects(key)
  if belongs(event, people) then
    unlink(id, event, people)
    redis.call('DEL', key)
  end
  redis.call('ZREM', idx, id)
end
return redis.call('ZCARD', idx)
`;
