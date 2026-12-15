import { Kafka, logLevel, Partitioners, Producer, Consumer } from 'kafkajs';
import { config } from './env';

export function createKafkaClient(clientId: string): Kafka {
  return new Kafka({
    clientId,
    brokers: config.kafkaBrokers,
    logLevel: logLevel.WARN,
    retry: {
      initialRetryTime: 300,
      retries: 15,
    },
  });
}

export async function ensureKafkaTopic(
  kafka: Kafka,
  maxRetries = 30,
  delayMs = 2000
): Promise<void> {
  const admin = kafka.admin();
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await admin.connect();
      const existingTopics = await admin.listTopics();
      if (!existingTopics.includes(config.kafkaTopicBids)) {
        const created = await admin.createTopics({
          waitForLeaders: true,
          topics: [
            {
              topic: config.kafkaTopicBids,
              numPartitions: config.kafkaBidPartitions,
              replicationFactor: 1,
            },
          ],
        });
        console.log(
          `[Kafka] Topic '${config.kafkaTopicBids}' created=${created} (partitions=${config.kafkaBidPartitions})`
        );
      } else {
        console.log(`[Kafka] Topic '${config.kafkaTopicBids}' already exists`);
      }
      await admin.disconnect();
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[Kafka] Admin attempt ${attempt}/${maxRetries} failed: ${message}`);
      try {
        await admin.disconnect();
      } catch {
        // ignore disconnect errors during retry
      }
      if (attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export async function createConnectedProducer(
  kafka: Kafka,
  maxRetries = 20,
  delayMs = 1500
): Promise<Producer> {
  const producer = kafka.producer({
    allowAutoTopicCreation: false,
    createPartitioner: Partitioners.DefaultPartitioner,
    idempotent: true,
  });

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await producer.connect();
      console.log('[Kafka] Producer connected');
      return producer;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[Kafka] Producer connect attempt ${attempt}/${maxRetries} failed: ${message}`);
      if (attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw new Error('Failed to connect Kafka producer');
}

export function createConsumer(kafka: Kafka): Consumer {
  return kafka.consumer({
    groupId: config.kafkaConsumerGroup,
    sessionTimeout: 15000,
    heartbeatInterval: 3000,
  });
}
