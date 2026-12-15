-- Atomic bid placement (no auto-extension; auction runs straight to endTime)
-- KEYS[1]: auction:{auctionId}
-- KEYS[2]: auctions:expiring
-- ARGV[1]: auctionId
-- ARGV[2]: userId
-- ARGV[3]: amount
-- ARGV[4]: currentTimeMs

local auctionKey = KEYS[1]
local expiringKey = KEYS[2]

local auctionId = ARGV[1]
local userId = ARGV[2]
local amount = tonumber(ARGV[3])
local currentTimeMs = tonumber(ARGV[4])

if redis.call('EXISTS', auctionKey) == 0 then
    return { 'ERR', 'AUCTION_NOT_FOUND' }
end

local fields = redis.call(
    'HMGET',
    auctionKey,
    'status',
    'currentPrice',
    'minIncrement',
    'highestBidderId',
    'endTime',
    'bidCount',
    'version'
)

local status = fields[1]
local currentPrice = tonumber(fields[2]) or 0
local minIncrement = tonumber(fields[3]) or 1
local highestBidderId = fields[4] or ''
local endTime = tonumber(fields[5]) or 0
local bidCount = tonumber(fields[6]) or 0
local version = tonumber(fields[7]) or 0

if status == 'PENDING' then
    return { 'ERR', 'AUCTION_NOT_STARTED', tostring(currentPrice), tostring(minIncrement), highestBidderId, tostring(endTime) }
end

if status ~= 'ACTIVE' or endTime <= 0 or currentTimeMs >= endTime then
    return { 'ERR', 'AUCTION_ENDED', tostring(currentPrice), tostring(minIncrement), highestBidderId, tostring(endTime) }
end

local minRequired = currentPrice + minIncrement
if (not amount) or (amount + 1e-9 < minRequired) then
    return { 'ERR', 'BID_TOO_LOW', tostring(currentPrice), tostring(minIncrement), highestBidderId, tostring(endTime) }
end

-- A user may bid multiple times (including raising their own leading bid).
-- The only rule is amount >= currentPrice + minIncrement, enforced above.

local newBidCount = bidCount + 1
local newVersion = version + 1
local extended = 0

-- Auction runs straight to its scheduled endTime without extending on late bids.

redis.call(
    'HSET',
    auctionKey,
    'currentPrice', tostring(amount),
    'highestBidderId', userId,
    'bidCount', tostring(newBidCount),
    'version', tostring(newVersion),
    'endTime', tostring(endTime)
)

return {
    'OK',
    tostring(amount),
    userId,
    tostring(newBidCount),
    tostring(newVersion),
    tostring(endTime),
    tostring(extended)
}
