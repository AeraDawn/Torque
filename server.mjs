import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Innertube, UniversalCache, YTNodes } from 'youtubei.js';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const HTML_PATH = new URL('./index.html', import.meta.url);
const youtube = await Innertube.create({
  cache: new UniversalCache(true, './.cache/youtubei.js')
});

function sendJson(res, status, body, extra = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...extra
  });
  res.end(payload);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);

    if (req.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/search') {
      const query = (url.searchParams.get('q') || '').trim();
      if (!query) return sendJson(res, 200, { items: [] });
      if (query.length > 200) return sendJson(res, 400, { error: 'Search query is too long.' });

      // InnerTune-style discovery: search YouTube Music and return song rows.
      // Playback remains in YouTube's supported embedded player.
      const result = await youtube.music.search(query, { type: 'song' });
      const rows = result.contents_memo?.getType(YTNodes.MusicResponsiveListItem) || [];
      const items = rows
        .filter(song => song.id)
        .slice(0, 25)
        .map(song => ({
          id: song.id,
          title: song.title?.toString() || 'Untitled',
          author: song.artists?.map(artist => artist.name).filter(Boolean).join(', ') || 'YouTube Music',
          art: song.thumbnails?.at(-1)?.url || song.thumbnails?.[0]?.url || '',
          ms: (song.duration?.seconds || 0) * 1000
        }));

      return sendJson(res, 200, { items });
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = await readFile(HTML_PATH);
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-length': html.length,
        'cache-control': 'no-store'
      });
      res.end(html);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    console.error('[server] Request failed:', error);
    if (!res.headersSent) sendJson(res, 500, { error: error?.message || 'Unexpected server error.' });
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Torque is running at http://${HOST}:${PORT}`);
  console.log('Browser library data is stored locally on each device.');
  console.log('Search uses YouTube Music; playback uses the official YouTube embedded player.');
});
