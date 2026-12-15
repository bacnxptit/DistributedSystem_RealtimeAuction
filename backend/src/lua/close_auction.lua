-- Atomic auction closing script executed by the worker holding the distributed lock
-- KEYS[1]: auction:{auctionId}
-- KEYS[2]: auctions:expiring
-- ARGV[1]: auctionId
-- ARGV[2]: currentTimeMs

local auctionKey = KEYS[1]
local expiringKey = KEYS[2]
local auctionId = ARGV[1]
local currentTimeMs = tonumber(ARGV[2])

if redis.call('EXISTS', auctionKey) == 0 then
    redis.call('ZREM', expiringKey, auctionId)
    return { 'NOT_FOUND' }
end

local fields = redis.call(
    'HMGET',
    auctionKey,
    'status',
    'endTime',
    'currentPrice',
    'highestBidderId',
    'bidCount'
)

local status = fields[1]
local endTime = tonumber(fields[2]) or 0
local currentPrice = fields[3] or '0'
local highestBidderId = fields[4] or ''
local bidCount = fields[5] or '0'

if status ~= 'ACTIVE' then
    redis.call('ZREM', expiringKey, auctionId)
    return { 'ALREADY_CLOSED', highestBidderId, currentPrice, bidCount, tostring(endTime) }
end

-- Guard against anti-sniping race: an atomic bid may have extended endTime after ZRANGEBYSCORE
if endTime > currentTimeMs then
    redis.call('ZADD', expiringKey, endTime, auctionId)
    return { 'NOT_EXPIRED', tostring(endTime) }
end

redis.call('HSET', auctionKey, 'status', 'CLOSED')
redis.call('ZREM', expiringKey, auctionId)

return { 'OK', highestBidderId, currentPrice, bidCount, tostring(endTime) }
