// pages/api/queue-status.js
import { Redis } from "@upstash/redis";

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

export default async function handler(req, res) {
  const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.headers['x-real-ip'] || 'unknown';
  
  const queue = await redis.lrange('queue', 0, -1);
  
  // Find your position by IP
  let myIndex = -1;
  for (let i = 0; i < queue.length; i++) {
    try {
      const item = JSON.parse(queue[i]);
      if (item.ip === clientIp || item.ip === req.headers['x-forwarded-for']) {
        myIndex = i;
        break;
      }
    } catch {}
  }

  // If you're not in the queue anymore, you're ready - frontend should call /api/generate again
  if (myIndex === -1) {
    return res.status(200).json({ ready: true, position: 0 });
  }

  return res.status(200).json({ ready: false, position: myIndex + 1 });
}
