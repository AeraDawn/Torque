import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { Innertube, UniversalCache } from 'youtubei.js';
import { Platform } from 'youtubei.js/web';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const HTML_PATH = new URL('./index.html', import.meta.url);
const streamCache = new Map();

// YouTube.js needs an interpreter to execute the official player's
// signature-deciphering code before audio stream URLs can be used.
Platform.shim.eval = async (data) => new Function(data.output)();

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

async function audioFormat(videoId) {
  const cached = streamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) return cached;

  // Use YouTube.js's supported streaming helper. It selects an audio-only
  // format and resolves its signed URL using the current player decipherer.
  const format = await youtube.getStreamingData(videoId, {
    type: 'audio',
    quality: 'best'
  });

  if (!format?.url || !/^https:\/\//i.test(format.url)) {
    throw new Error('YouTube did not return a playable audio stream URL.');
  }

  const result = {
    url: format.url,
    mimeType: format.mime_type || 'audio/webm',
    expiresAt: Date.now() + 60_000
  };
  streamCache.set(videoId, result);
  return result;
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

      const result = await youtube.search(query, { type: 'video' });
      const items = (result.results || [])
        .filter(video => video.type === 'Video' && video.video_id)
        .slice(0, 25)
        .map(video => ({
          id: video.video_id,
          title: video.title?.toString() || 'Untitled',
          author: video.author?.name || video.author?.toString() || 'YouTube',
          art: video.best_thumbnail?.url || video.thumbnails?.at(-1)?.url || video.thumbnails?.[0]?.url || '',
          ms: (video.duration?.seconds || 0) * 1000
        }));

      return sendJson(res, 200, { items });
    }

    const match = url.pathname.match(/^\/api\/audio\/([A-Za-z0-9_-]{11})$/);
    if (req.method === 'GET' && match) {
      const videoId = match[1];

      let selected;
      try {
        selected = await audioFormat(videoId);
      } catch (error) {
        console.error(`[audio:${videoId}] Stream resolution failed:`, error);
        return sendJson(res, 502, {
          error: `Could not resolve audio for this YouTube video: ${error?.message || 'unknown error'}`
        });
      }

      const headers = {};
      if (req.headers.range) headers.Range = req.headers.range;

      let upstream;
      try {
        upstream = await fetch(selected.url, { headers });
      } catch (error) {
        streamCache.delete(videoId);
        console.error(`[audio:${videoId}] Upstream request failed:`, error);
        return sendJson(res, 502, { error: 'Could not connect to the YouTube audio stream. Try again.' });
      }

      if (!(upstream.ok || upstream.status === 206) || !upstream.body) {
        streamCache.delete(videoId);
        console.error(`[audio:${videoId}] YouTube returned HTTP ${upstream.status}`);
        return sendJson(res, 502, {
          error: `YouTube rejected the audio stream request (HTTP ${upstream.status}). Try the track again.`
        });
      }

      const outHeaders = {
        'content-type': upstream.headers.get('content-type') || selected.mimeType,
        'cache-control': 'no-store',
        'accept-ranges': upstream.headers.get('accept-ranges') || 'bytes'
      };
      for (const name of ['content-length', 'content-range']) {
        const value = upstream.headers.get(name);
        if (value) outHeaders[name] = value;
      }

      res.writeHead(upstream.status, outHeaders);
      Readable.fromWeb(upstream.body).on('error', error => {
        console.error(`[audio:${videoId}] Stream piping failed:`, error);
        res.destroy();
      }).pipe(res);
      return;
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
});
