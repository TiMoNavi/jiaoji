/** 每人依次为小时、对话日计数、发现日计数、免打扰、本人上限、本场轮换、当天轮换键集合。
 * 先检查整批并排序，再只给真正返回的人记账，避免多实例同时越过本人上限。
 */
export const claimScript = `
local discover=ARGV[1]=='discover'
local max=tonumber(ARGV[2])
local hourly=tonumber(ARGV[3])
local daily=tonumber(ARGV[4])
local eligible={}

local function count(key)
  local raw=redis.call('GET',key)
  if not raw then return 0 end
  if not string.match(raw,'^%d+$') then error('bad count') end
  return tonumber(raw)
end

local function candidate(k,index)
  local quiet=redis.call('GET',KEYS[k+3])
  if quiet and quiet~='1' then error('bad preference') end
  if quiet then return end
  local chat=count(KEYS[k+1])
  local limit=redis.call('GET',KEYS[k+4])
  if limit then
    if not string.match(limit,'^%d+$') or tonumber(limit)>12 then error('bad limit') end
    if chat+count(KEYS[k+2])>=tonumber(limit) then return end
  end
  if not discover and (chat>=daily or count(KEYS[k])>=hourly) then return end
  local seen=discover and count(KEYS[k+5]) or 0
  table.insert(eligible,{k=k,index=index,seen=seen,tier=tonumber(ARGV[5+2*index]),score=tonumber(ARGV[6+2*index])})
end

local function increment(key,seconds)
  redis.call('INCR',key)
  redis.call('EXPIRE',key,seconds)
end

for k=1,#KEYS,7 do candidate(k,(k-1)/7) end
table.sort(eligible,function(a,b)
  if a.tier~=b.tier then return a.tier>b.tier end
  if a.score~=b.score then return a.score>b.score end
  if a.seen~=b.seen then return a.seen<b.seen end
  return a.index<b.index
end)
local accepted={}
for i=1,math.min(max,#eligible) do
  local entry=eligible[i]
  local k=entry.k
  if discover then
    increment(KEYS[k+2],172800)
    increment(KEYS[k+5],172800)
    redis.call('SADD',KEYS[k+6],KEYS[k+5])
    redis.call('EXPIRE',KEYS[k+6],172800)
  else
    increment(KEYS[k],7200)
    increment(KEYS[k+1],172800)
  end
  table.insert(accepted,entry.index)
end
return accepted
`;
