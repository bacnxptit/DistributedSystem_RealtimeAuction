export const config = {
  port: Number(process.env.PORT || 3000),
  nodeName: process.env.NODE_NAME || 'app-node-local',
  workerName: process.env.WORKER_NAME || 'worker-local',
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgres://auction:auction_password@localhost:5432/auction_db',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  kafkaBrokers: (process.env.KAFKA_BROKERS || 'localhost:9092')
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean),
  kafkaTopicBids: process.env.KAFKA_TOPIC_BIDS || 'bid-events',
  kafkaConsumerGroup: process.env.KAFKA_CONSUMER_GROUP || 'auction-persisters',
  kafkaBidPartitions: Number(process.env.KAFKA_BID_PARTITIONS || 3),
};
