// pages/api/queue-status.js
import { Redis } from "@upstash/redis";

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

export default async function handler(req, res) {
  // Don't use IP or queue list - both phones on same WiFi share an IP
  // and old entries never got deleted, so position went 9, 10, 11...
  // Just check: is a slot free?
  const active = (await redis.get('active_jobs')) || 0;
  const MAX_CONCURRENT = 1;

  if (active < MAX_CONCURRENT) {
    return res.status(200).json({ ready: true, position: 0 });
  }

  // Someone is generating - you're next in line
  return res.status(200).json({ ready: false, position: 1 });
}
