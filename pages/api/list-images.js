import { list } from "@vercel/blob";

export default async function handler(req, res) {
  // Cache for 60 seconds on Vercel's edge, serve stale for 30s while revalidating
  // 5000 visitors in 1 minute = 1 Blob list call, not 5000
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=30');

  try {
    const { blobs } = await list({ limit: 1000, prefix: "gallery/" });

    const images = blobs
      .filter(b => b.pathname.endsWith(".webp"))
      .map(b => {
        const base = b.pathname.replace(".webp", "");
        const jsonFile = blobs.find(x => x.pathname === `${base}.json`);

        let prompt = base.replace("gallery/", "").replace(/-\d+$/, "").replace(/-/g, " ");

        return {
          url: b.url,
          pathname: b.pathname,
          jsonPathname: jsonFile ? jsonFile.pathname : null,
          jsonUrl: jsonFile ? jsonFile.url : null,
          uploadedAt: b.uploadedAt,
          prompt: prompt
        };
      })
      .sort((a,b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));

    return res.status(200).json({ images });

  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: e.message });
  }
}
