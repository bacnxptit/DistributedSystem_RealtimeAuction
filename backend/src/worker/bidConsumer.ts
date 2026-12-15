import { Consumer, Kafka } from 'kafkajs';
import { pool } from '../config/db';
import { config } from '../config/env';
import { createConsumer } from '../config/kafka';
import { BidEventPayload } from '../types';

export interface BidConsumerHandle {
  stop: () => Promise<void>;
}

async function persistBidEvent(event: BidEventPayload): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Idempotent insert: duplicate deliveries with same bidId are safely ignored
    const insertRes = await client.query<{ id: string }>(
      `INSERT INTO bids (id, auction_id, user_id, amount, handled_by_node, created_at)
       VALUES ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0))
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [
        event.bidId,
        event.auctionId,
        event.userId,
        event.amount,
        event.handledByNode,
        event.timestamp,
      ]
    );

    const insertedNewBid = insertRes.rowCount === 1;

    await client.query(
      `UPDATE auctions
       SET
         current_price = GREATEST(current_price, $2),
         highest_bidder_id = CASE
           WHEN $2 > current_price OR highest_bidder_id IS NULL THEN $3
           ELSE highest_bidder_id
         END,
         end_time = GREATEST(end_time, to_timestamp($4 / 1000.0)),
         bid_count = bid_count + $5
       WHERE id = $1`,
      [
        event.auctionId,
        event.amount,
        event.userId,
        event.endTime,
        insertedNewBid ? 1 : 0,
      ]
    );

    await client.query('COMMIT');
    return insertedNewBid;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function startBidConsumer(
  kafka: Kafka
): Promise<BidConsumerHandle> {
  const consumer: Consumer = createConsumer(kafka);

  for (let attempt = 1; attempt <= 20; attempt++) {
    try {
      await consumer.connect();
      await consumer.subscribe({
        topic: config.kafkaTopicBids,
        fromBeginning: true,
      });
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[${config.workerName}] Kafka consumer connect attempt ${attempt}/20 failed: ${msg}`
      );
      if (attempt === 20) throw err;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  console.log(
    `[${config.workerName}] Kafka consumer subscribed to '${config.kafkaTopicBids}' (group=${config.kafkaConsumerGroup})`
  );

  await consumer.run({
    autoCommit: false,
    eachMessage: async ({ topic, partition, message }) => {
      if (!message.value) {
        await consumer.commitOffsets([
          {
            topic,
            partition,
            offset: (BigInt(message.offset) + 1n).toString(),
          },
        ]);
        return;
      }

      let event: BidEventPayload;
      try {
        event = JSON.parse(message.value.toString('utf8')) as BidEventPayload;
      } catch (parseErr) {
        console.error(
          `[${config.workerName}] Skipping malformed JSON at ${topic}[${partition}]@${message.offset}:`,
          parseErr
        );
        await consumer.commitOffsets([
          {
            topic,
            partition,
            offset: (BigInt(message.offset) + 1n).toString(),
          },
        ]);
        return;
      }

      const inserted = await persistBidEvent(event);

      // Commit Kafka offset ONLY after PostgreSQL transaction commits
      await consumer.commitOffsets([
        {
          topic,
          partition,
          offset: (BigInt(message.offset) + 1n).toString(),
        },
      ]);

      console.log(
        `[${config.workerName}] Persisted bid ${event.bidId} (auction=${event.auctionId}, amount=${event.amount}, user=${event.userId}, node=${event.handledByNode}, partition=${partition}, new=${inserted})`
      );
    },
  });

  return {
    stop: async () => {
      await consumer.disconnect();
      console.log(`[${config.workerName}] Kafka consumer disconnected`);
    },
  };
}
