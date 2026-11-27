import Replicate from "replicate";
import { Redis } from "@upstash/redis";

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

// How many people can generate AT THE SAME TIME
const MAX_CONCURRENT = 5;

const REFERENCE_IMAGE_URL = "https://hxs9xoachdqkxjdj.public.blob.vercel-storage.com/gallery/helping-a-neighbour-jump-start-their-car-in-a-car-park-with-code-powers-1795774230741-QNx9ur6QI5hKMokutlRA1NdcGpo3JE.webp";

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
    return res.status(202).json({
      queued: true,
      position: 1,
      message: `You are 1 in the queue to be a telecoms law superhero`
    });
  }

  await redis.incr('active_jobs');

  const replicate = new Replicate({
    auth: process.env.REPLICATE_API_TOKEN,
  });

  try {
    // STYLE-LOCKED PROMPT MATCHED TO YOUR REFERENCE IMAGE
    const stylePrompt = `Keep the exact same character from the reference image: same completely bald head, same CLEAN SHAVEN FACE, NO beard, NO moustache, NO stubble, same thick black rectangular glasses, same face, same art style, same Santa Claus outfit with brown superhero cape and yellow TL shield logo, same vintage American comic book style, thick bold black ink outlines, flat vibrant cel-shaded colors, Ben-Day dot halftone texture. Ignore the car park and jump leads in the reference image, only keep the character. Now show him doing this new scene`;

    // --- RETRY ON 429: Replicate throttles when credit is low ---
    let prediction = null;
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        prediction = await replicate.predictions.create({
          model: "black-forest-labs/flux-kontext-pro",
          input: {
            image: REFERENCE_IMAGE_URL,
            prompt: `${stylePrompt}, SCENE: Telecoms Lawyer superhero ${cleanScenario}, full body heroic action, dynamic heroic pose, detailed comic background, dramatic action scene, comic book illustration, hand-drawn, no photorealism, no 3d render, clean shaven`,
            aspect_ratio: "1:1",
            output_format: "webp",
            output_quality: 80,
          }
        });
        break; // success, exit loop
      } catch (err) {
        lastError = err;
        const isRateLimit = err.message && err.message.includes("429");
        if (isRateLimit && attempt < 3) {
          // Wait 3s before retrying
          const waitMs = 3000;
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
      return res.status(202).json({
        queued: true,
        position: 1,
        message: `You are 1 in the queue to be a telecoms law superhero`
      });
    }
    res.status(500).json({ error: e.message });
  }
}
