import Replicate from "replicate";
import { put } from "@vercel/blob";
import { Redis } from "@upstash/redis";

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

// Free a slot only once per prediction id - so polling doesn't free it 10 times
async function freeSlotOnce(id) {
  const wasAlreadyFreed = await redis.sadd('freed_ids', id);
  // sadd returns 1 if it was new, 0 if already there
  if (wasAlreadyFreed === 1) {
    await redis.decr('active_jobs');
    await redis.lpop('queue');
  }
}

export default async function handler(req, res) {
  const { id, scenario } = req.query;

  if (!id) {
    return res.status(400).json({ error: "Missing prediction id" });
  }

  if (!process.env.REPLICATE_API_TOKEN) {
    return res.status(500).json({ error: "REPLICATE_API_TOKEN missing" });
  }

  const replicate = new Replicate({
    auth: process.env.REPLICATE_API_TOKEN,
  });

  try {
    const prediction = await replicate.predictions.get(id);

    // --- QUEUE: Free slot when finished (failed / canceled) ---
    if (prediction.status === "failed" || prediction.status === "canceled") {
      await freeSlotOnce(id);
      return res.status(200).json(prediction);
    }

    if (prediction.status === "succeeded") {
      let outputUrl = prediction.output?.[0] || prediction.output;
      
      if (!outputUrl) {
        return res.status(200).json(prediction);
      }

      // If it's already our permanent blob URL, return as-is
      if (outputUrl.includes("blob.vercel-storage.com") || outputUrl.includes("public.blob.vercel-storage")) {
        await freeSlotOnce(id);
        return res.status(200).json({
          ...prediction,
          output: outputUrl,
        });
      }

      // Download from Replicate (temporary 1-hour URL)
      const imageRes = await fetch(outputUrl);
      if (!imageRes.ok) throw new Error("Failed to download image from Replicate");
      
      const imageBuffer = await imageRes.arrayBuffer();

      // --- NEW: Make filename from the scenario prompt ---
      const rawPrompt = scenario ? decodeURIComponent(scenario) : "telecoms-lawyer";
      const safePrompt = rawPrompt.replace(/[^a-zA-Z0-9- ]/g, "").slice(0, 80).replace(/\s+/g, "-").toLowerCase() || "telecoms-lawyer";
      const timestamp = Date.now();

      // Upload image permanently WITH PROMPT IN NAME
      const filename = `gallery/${safePrompt}-${timestamp}.webp`;
      const blob = await put(filename, imageBuffer, {
        access: "public",
        contentType: "image/webp",
      });

      // Also save a JSON sidecar with full prompt for perfect gallery display
      const jsonFilename = `gallery/${safePrompt}-${timestamp}.json`;
      await put(jsonFilename, JSON.stringify({ 
        prompt: rawPrompt, 
        url: blob.url, 
        id,
        createdAt: new Date().toISOString() 
      }), {
        access: "public",
        contentType: "application/json",
      });

      // --- QUEUE: Free slot now that this image is done ---
      await freeSlotOnce(id);

      // Return permanent URL + prompt
      return res.status(200).json({
        status: "succeeded",
        output: blob.url,
        output_permanent: blob.url,
        prompt: rawPrompt,
      });
    }

    return res.status(200).json(prediction);

  } catch (e) {
    console.error("status error", e);
    return res.status(500).json({ error: e.message });
  }
}
