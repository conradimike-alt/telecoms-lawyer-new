import Replicate from "replicate";
import { Redis } from "@upstash/redis";

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

// How many people can generate AT THE SAME TIME
// Set to 1 while Replicate credit is under $5 (Replicate only allows burst of 1)
// Top up to $20 on replicate.com > Billing to raise this back to 5 later
const MAX_CONCURRENT = 1;

const BLOCKED_WORDS = [
  // sexual / NSFW
  "sex", "porn", "nude", "naked", "nsfw", "xxx", "erotic", "fetish",
  "penis", "vagina", "boobs", "tits", "ass", "anal",
  // bestiality / animal abuse - what you saw
  "bestiality", "zoophilia", "dog sex", "having sex with a dog", "fucking a dog", "fucking dog",
  // hate / extreme violence / self-harm - keep it heroic
  "kill", "murder", "suicide", "rape", "nazi", "hitler",
  // just block "dog" + sexual context is covered above, but block obvious trolling
  "fuck", "shit", "cunt"
];

function isBlocked(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  return BLOCKED_WORDS.some(w => lower.includes(w));
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { scenario } = req.body || {};
  const cleanScenario = (scenario || "").toString().trim();

  if (!cleanScenario) {
    return res.status(400).json({ error: "Please enter a scenario" });
  }

  if (cleanScenario.length > 200) {
    return res.status(400).json({ error: "Scenario too long (200 chars max)" });
  }

  // BLOCK INAPPROPRIATE PROMPTS
  if (isBlocked(cleanScenario)) {
    return res.status(400).json({ 
      error: "That scenario isn't allowed for this event. Try something heroic like 'saving a cat from a tree' or 'stopping a runaway train'!" 
    });
  }

  if (!process.env.REPLICATE_API_TOKEN) {
    return res.status(500).json({ error: "REPLICATE_API_TOKEN is missing in Vercel" });
  }

  // --- QUEUE CHECK ADDED HERE - AFTER blocked check, BEFORE Replicate ---
  const active = (await redis.get('active_jobs')) || 0;

  if (active >= MAX_CONCURRENT) {
    const position = await redis.rpush('queue', JSON.stringify({ 
      scenario: cleanScenario, 
      ip: req.headers['x-forwarded-for'] || 'unknown', 
      createdAt: Date.now() 
    }));
    return res.status(202).json({
      queued: true,
      position: position,
      message: `You are ${position} in the queue to be a telecoms law superhero`
    });
  }

  await redis.incr('active_jobs');

  const replicate = new Replicate({
    auth: process.env.REPLICATE_API_TOKEN,
  });

  try {
    // STYLE-LOCKED PROMPT MATCHED TO YOUR 6-PANEL CARTOON
    const stylePrompt = `Vintage American comic book panel, exact same character and art style as reference, thick bold black ink outlines, flat vibrant cel-shaded colors, Ben-Day dot halftone texture, caricature of SAME bald telecoms lawyer man: completely bald head, CLEAN SHAVEN FACE MANDATORY, BEARDLESS, smooth baby-face skin, completely beardless, clean shaven, thick black rectangular glasses, wearing santa claus outfit, brown superhero cape with yellow TL shield logo, aged mid 30s, young beardless superhero, expressive face, dynamic heroic action pose, detailed comic background, dramatic action scene, comic book illustration, hand-drawn, no photorealism, no 3d render, clean shaven`

    // --- RETRY ON 429: Replicate throttles when credit < $5 ---
    let prediction = null;
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        prediction = await replicate.predictions.create({
          model: "black-forest-labs/flux-dev",
          input: {
            prompt: `${stylePrompt}, SCENE: Telecoms Lawyer superhero ${cleanScenario}, full body heroic action`,
            go_fast: true,
            guidance: 3,
            num_outputs: 1,
            aspect_ratio: "1:1",
            output_format: "webp",
            output_quality: 80,
            num_inference_steps: 20
          }
        });
        break; // success, exit loop
      } catch (err) {
        lastError = err;
        const isRateLimit = err.message && err.message.includes("429");
        if (isRateLimit && attempt < 3) {
          // Wait 10s, then 12s, then 15s before retrying
          const waitMs = 10000 + (attempt * 2000);
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
        throw err;
      }
    }

    if (!prediction) throw lastError;

    res.status(201).json({ id: prediction.id });
  } catch (e) {
    // If Replicate fails, free the slot so queue doesn't get stuck
    await redis.decr('active_jobs');
    // If it's still a 429 after retries, send user back to queue instead of ugly error
    if (e.message && e.message.includes("429")) {
      const position = await redis.rpush('queue', JSON.stringify({ 
        scenario: cleanScenario, 
        ip: req.headers['x-forwarded-for'] || 'unknown', 
        createdAt: Date.now() 
      }));
      return res.status(202).json({
        queued: true,
        position: position,
        message: `You are ${position} in the queue to be a telecoms law superhero`
      });
    }
    res.status(500).json({ error: e.message });
  }
}
