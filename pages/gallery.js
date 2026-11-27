import { useState, useEffect } from 'react';
import Head from 'next/head';
import Link from 'next/link';

const PAGE_SIZE = 24;

export default function Gallery() {
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    async function load() {
      try {
        // No 'no-store' — let Vercel / browser cache this for 60s
        const res = await fetch('/api/list-images');
        const data = await res.json();
        let list = data.images || [];
        // Newest first so people see the latest heroes
        list = [...list].reverse();
        setImages(list);
      } catch (e) {
        console.error(e);
      }
      setLoading(false);
    }
    load();
  }, []);

  // Only fetch prompts for the images currently on screen
  const [prompts, setPrompts] = useState({});
  useEffect(() => {
    const visible = images.slice(0, visibleCount);
    visible.forEach(async (img) => {
      if (!img.jsonUrl || prompts[img.pathname]) return;
      try {
        const r = await fetch(img.jsonUrl);
        if (r.ok) {
          const j = await r.json();
          if (j.prompt) setPrompts(prev => ({ ...prev, [img.pathname]: j.prompt }));
        }
      } catch {}
    });
  }, [images, visibleCount]);

  const visibleImages = images.slice(0, visibleCount);

  return (
    <>
      <Head>
        <link href="https://fonts.googleapis.com/css2?family=Bangers&display=swap" rel="stylesheet" />
      </Head>
      <div style={{ background: '#111', minHeight: '100vh', color: '#fff', padding: '24px', fontFamily: 'Arial Black, Arial' }}>
        <h1 style={{ fontFamily: "'Bangers', cursive", fontSize: '42px', letterSpacing: '1.5px', margin: 0 }}>Telecoms Lawyer Gallery</h1>
        <div style={{ marginTop: '8px', color: '#aaa', fontFamily: 'Arial' }}>
          {loading ? 'Loading...' : `${images.length} permanent images — `} 
          <Link href="/" style={{ color: '#5ea8ff' }}>Back to generator</Link>
        </div>

        {loading ? null : images.length === 0 ? (
          <div style={{ marginTop: '40px', color: '#888' }}>No images yet. Generate one!</div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '18px', marginTop: '28px' }}>
              {visibleImages.map((img, i) => (
                <div key={img.pathname || i} style={{ border: '3px solid #fff', borderRadius: '12px', overflow: 'hidden', background: '#222' }}>
                  <img src={img.url} loading="lazy" style={{ width: '100%', display: 'block', aspectRatio: '1/1', objectFit: 'cover' }} />
                  <div style={{ padding: '10px 12px', background: '#ffeb3b', color: '#000', fontFamily: "'Bangers', cursive", fontSize: '18px', letterSpacing: '0.5px', textTransform: 'uppercase', lineHeight: 1.1 }}>
                    {prompts[img.pathname] || img.prompt || 'TELECOMS LAWYER HERO'}
                  </div>
                </div>
              ))}
            </div>
            {visibleCount < images.length && (
              <div style={{ textAlign: 'center', marginTop: '32px' }}>
                <button
                  onClick={() => setVisibleCount(c => c + PAGE_SIZE)}
                  style={{ background: '#ffeb3b', border: 'none', padding: '14px 28px', fontFamily: "'Bangers', cursive", fontSize: '22px', cursor: 'pointer', borderRadius: '8px' }}
                >
                  LOAD MORE HEROES ({images.length - visibleCount} LEFT)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
