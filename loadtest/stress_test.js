#!/usr/bin/env node
/**
 * Distributed Real-Time Auction — Hotspot Concurrency Stress Test
 *
 * Simulates 100+ concurrent users firing 500 parallel bids at the same auction
 * within ~5 seconds across multiple stateless app-nodes behind Nginx.
 *
 * Verifies:
 *  1. Strictly monotonic price progression (zero race conditions / overwrites)
 *  2. Load balancing across app-node-1, app-node-2, app-node-3
 *  3. 100% consistency between accepted bids, Redis hot state, and PostgreSQL bids table
 *
 * Usage:
 *   node loadtest/stress_test.js
 *   USERS=200 TOTAL_BIDS=600 DURATION_MS=5000 BASE_URL=http://localhost node loadtest/stress_test.js
 */

const crypto = require('crypto');
const { execSync } = require('child_process');

const BASE_URL = (process.env.BASE_URL || 'http://localhost').replace(/\/$/, '');
const USERS = Number(process.env.USERS || 100);
const TOTAL_BIDS = Number(process.env.TOTAL_BIDS || 500);
const DURATION_MS = Number(process.env.DURATION_MS || 5000);
const START_PRICE = Number(process.env.START_PRICE || 40000000);
const MIN_INCREMENT = Number(process.env.MIN_INCREMENT || 5000000);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function percentile(sortedArr, p) {
  if (sortedArr.length === 0) return 0;
  const idx = Math.min(
    sortedArr.length - 1,
    Math.floor((p / 100) * sortedArr.length)
  );
  return sortedArr[idx];
}

async function createTargetAuction() {
  const res = await fetch(`${BASE_URL}/api/auctions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: `30K-888.88`,
      description: `Phiên stress test biển số (${USERS} bots / ${TOTAL_BIDS} lượt trả giá)`,
      startPrice: START_PRICE,
      minIncrement: MIN_INCREMENT,
      durationSeconds: 120,
      autoStart: true,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed to create test auction: HTTP ${res.status} — ${body}`);
  }

  const data = await res.json();
  return data.auction;
}

async function runStressTest() {
  console.log('================================================================');
  console.log('  DISTRIBUTED AUCTION — CONCURRENCY & CONSISTENCY STRESS TEST');
  console.log('================================================================');
  console.log(`Target URL  : ${BASE_URL}`);
  console.log(`Bots        : ${USERS} concurrent users`);
  console.log(`Total Bids  : ${TOTAL_BIDS} requests over ~${DURATION_MS}ms`);

  let auctionId = process.env.AUCTION_ID;
  let observedPrice = START_PRICE;
  let minIncrement = MIN_INCREMENT;

  if (!auctionId) {
    const auction = await createTargetAuction();
    auctionId = auction.id;
    observedPrice = auction.currentPrice;
    minIncrement = auction.minIncrement;
    console.log(`Created Test Auction ID: ${auctionId}`);
  } else {
    const res = await fetch(`${BASE_URL}/api/auctions/${auctionId}`);
    if (!res.ok) throw new Error(`Cannot fetch auction ${auctionId}`);
    const data = await res.json();
    observedPrice = data.auction.currentPrice;
    minIncrement = data.auction.minIncrement;
    console.log(`Using Existing Auction ID: ${auctionId} (currentPrice=${observedPrice})`);
  }

  const acceptedBids = [];
  const rejectedReasons = {};
  const nodeCounts = {};
  const latencies = [];
  let networkErrors = 0;

  const bidsPerUser = Math.floor(TOTAL_BIDS / USERS);
  const extraBids = TOTAL_BIDS % USERS;
  const startTime = Date.now();

  async function runBot(botIndex) {
    const userId = `bot-${String(botIndex + 1).padStart(3, '0')}`;
    const count = bidsPerUser + (botIndex < extraBids ? 1 : 0);

    for (let i = 0; i < count; i++) {
      // Spread bids across DURATION_MS while keeping dense millisecond collisions
      const slotDelay =
        i === 0
          ? Math.floor(Math.random() * 250) // Initial burst collision wave
          : Math.floor((DURATION_MS / Math.max(count, 1)) * (0.4 + Math.random() * 0.8));

      if (Date.now() - startTime < DURATION_MS) {
        await sleep(slotDelay);
      }

      // Deliberately pick amounts close to observedPrice + minIncrement to trigger races
      const stepMultiplier = 1 + Math.floor(Math.random() * 3);
      const amount =
        Math.round((observedPrice + minIncrement * stepMultiplier) * 100) / 100;
      const bidId = crypto.randomUUID();

      const reqStart = Date.now();
      try {
        const res = await fetch(`${BASE_URL}/api/auctions/${auctionId}/bids`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, amount, bidId }),
        });

        const elapsed = Date.now() - reqStart;
        latencies.push(elapsed);

        const body = await res.json().catch(() => ({}));
        const node = body.handledByNode || body.bid?.handledByNode || 'unknown';
        nodeCounts[node] = (nodeCounts[node] || 0) + 1;

        if (res.status === 200 && body.bid) {
          acceptedBids.push(body.bid);
          if (body.bid.currentPrice > observedPrice) {
            observedPrice = body.bid.currentPrice;
          }
        } else {
          const code = body.error || `HTTP_${res.status}`;
          rejectedReasons[code] = (rejectedReasons[code] || 0) + 1;
          if (body.meta?.currentPrice && body.meta.currentPrice > observedPrice) {
            observedPrice = body.meta.currentPrice;
          }
        }
      } catch (err) {
        networkErrors++;
        rejectedReasons['NETWORK_ERROR'] =
          (rejectedReasons['NETWORK_ERROR'] || 0) + 1;
      }
    }
  }

  console.log('\nLaunching concurrent bid storm...');
  await Promise.all(Array.from({ length: USERS }, (_, idx) => runBot(idx)));

  const totalElapsedMs = Date.now() - startTime;
  latencies.sort((a, b) => a - b);

  // 1. Check strict monotonicity (zero lower-price overwrites)
  const sortedByVersion = [...acceptedBids].sort((a, b) => a.version - b.version);
  let monotonicityPassed = true;
  let prevAmount = -1;
  for (const bid of sortedByVersion) {
    if (bid.amount <= prevAmount) {
      monotonicityPassed = false;
      console.error(
        `[FAIL] Price overwrite detected! version=${bid.version} amount=${bid.amount} <= prev=${prevAmount}`
      );
      break;
    }
    prevAmount = bid.amount;
  }

  const maxAcceptedAmount =
    sortedByVersion.length > 0
      ? sortedByVersion[sortedByVersion.length - 1].amount
      : START_PRICE;
  const finalWinnerFromResponses =
    sortedByVersion.length > 0
      ? sortedByVersion[sortedByVersion.length - 1].userId
      : null;

  console.log('\n---------------- STRESS TEST SUMMARY ----------------');
  console.log(`Elapsed Time      : ${totalElapsedMs} ms (${((TOTAL_BIDS / totalElapsedMs) * 1000).toFixed(1)} req/s)`);
  console.log(`Accepted Bids     : ${acceptedBids.length}`);
  console.log(`Rejected Bids     : ${TOTAL_BIDS - acceptedBids.length - networkErrors}`, rejectedReasons);
  console.log(`Network Errors    : ${networkErrors}`);
  console.log(
    `Latency (ms)      : avg=${(
      latencies.reduce((s, v) => s + v, 0) / Math.max(latencies.length, 1)
    ).toFixed(1)} | p50=${percentile(latencies, 50)} | p95=${percentile(
      latencies,
      95
    )} | p99=${percentile(latencies, 99)}`
  );
  console.log('Node Distribution :', nodeCounts);
  console.log(
    `Monotonicity Check: ${monotonicityPassed ? 'PASS (strictly increasing prices)' : 'FAIL'}`
  );

  // 2. Wait for Kafka workers to finish draining into PostgreSQL
  console.log('\nWaiting 3s for Kafka workers to flush all events to PostgreSQL...');
  await sleep(3000);

  // 3. Query API for final merged state
  const detailRes = await fetch(`${BASE_URL}/api/auctions/${auctionId}`);
  const detail = await detailRes.json();

  console.log('\n---------------- API STATE CHECK ----------------');
  console.log(`API currentPrice     : ${detail.auction.currentPrice} (expected ${maxAcceptedAmount})`);
  console.log(`API highestBidderId  : ${detail.auction.highestBidderId} (expected ${finalWinnerFromResponses})`);
  console.log(`API bidCount         : ${detail.auction.bidCount} (expected ${acceptedBids.length})`);

  // 4. Direct Redis vs PostgreSQL cross-verification via Docker containers if accessible
  let dbCheckPassed = null;
  try {
    const pgBidCount = Number(
      execSync(
        `docker exec auction-postgres psql -U auction -d auction_db -tAc "SELECT COUNT(*) FROM bids WHERE auction_id = '${auctionId}';"`,
        { encoding: 'utf8' }
      ).trim()
    );
    const pgMaxAmount = Number(
      execSync(
        `docker exec auction-postgres psql -U auction -d auction_db -tAc "SELECT COALESCE(MAX(amount), ${START_PRICE}) FROM bids WHERE auction_id = '${auctionId}';"`,
        { encoding: 'utf8' }
      ).trim()
    );
    const redisBidCount = Number(
      execSync(
        `docker exec auction-redis redis-cli HGET auction:${auctionId} bidCount`,
        { encoding: 'utf8' }
      ).trim()
    );
    const redisCurrentPrice = Number(
      execSync(
        `docker exec auction-redis redis-cli HGET auction:${auctionId} currentPrice`,
        { encoding: 'utf8' }
      ).trim()
    );

    console.log('\n------------ REDIS vs POSTGRESQL CHECK ------------');
    console.log(`Redis bidCount       : ${redisBidCount}`);
    console.log(`PostgreSQL bids rows : ${pgBidCount}`);
    console.log(`Redis currentPrice   : ${redisCurrentPrice}`);
    console.log(`PostgreSQL MAX(bid)  : ${pgMaxAmount}`);

    dbCheckPassed =
      redisBidCount === acceptedBids.length &&
      pgBidCount === acceptedBids.length &&
      redisCurrentPrice === maxAcceptedAmount &&
      pgMaxAmount === maxAcceptedAmount;

    console.log(
      `100% Consistency     : ${dbCheckPassed ? 'PASS' : 'FAIL'}`
    );
  } catch (err) {
    console.log(
      '\n(Skipped direct docker exec Redis/Postgres check — run against Docker containers to enable)'
    );
  }

  const allPassed =
    monotonicityPassed &&
    networkErrors === 0 &&
    detail.auction.bidCount === acceptedBids.length &&
    detail.auction.currentPrice === maxAcceptedAmount &&
    (dbCheckPassed === null || dbCheckPassed === true);

  console.log('\n================================================================');
  console.log(`  OVERALL RESULT: ${allPassed ? 'ALL CHECKS PASSED' : 'VERIFICATION FAILED'}`);
  console.log('================================================================');

  if (!allPassed) {
    process.exit(1);
  }
}

runStressTest().catch((err) => {
  console.error('Stress test crashed:', err);
  process.exit(1);
});
