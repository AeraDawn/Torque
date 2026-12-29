import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { Innertube, UniversalCache, YTNodes } from 'youtubei.js';
import { Platform } from 'youtubei.js/web';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const HTML_PATH = new URL('./index.html', import.meta.url);
// youtubei.js needs a JS interpreter to run the player response's URL
// deciphering functions. This is the documented Node-compatible shim.
Platform.shim.eval = async (data) => new Function(data.output)();

const youtube = await Innertube.create({
  cookie: process.env.YOUTUBE_COOKIE || undefined,
  cache: new UniversalCache(true, './.cache/youtubei.js')
});

function textOf(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (typeof value.text === 'string') return value.text;
  if (Array.isArray(value.runs)) return value.runs.map(run => run.text || '').join('');
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join(', ');
  const rendered = value.toString?.();
  return rendered && rendered !== '[object Object]' ? rendered : '';
}
function itemTitle(item) {
  return textOf(item?.title) ||
    textOf(item?.flex_columns?.[0]?.title) ||
    textOf(item?.title?.runs) ||
    textOf(item?.accessibility?.accessibility_data?.label) ||
    textOf(item?.name) || 'Untitled';
}
function itemSubtitle(item) {
  return textOf(item?.subtitle) ||
    textOf(item?.flex_columns?.[1]?.title) ||
    textOf(item?.subtitle?.runs) ||
    textOf(item?.author?.name) || '';
}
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

    const audioMatch = url.pathname.match(/^\/api\/audio\/([A-Za-z0-9_-]{11})$/);
    if (req.method === 'GET' && audioMatch) {
      const info = await youtube.music.getInfo(audioMatch[1]);
      let format;
      try {
        format = info.chooseFormat({ type: 'audio', quality: 'best', format: 'mp4', codec: 'mp4a' });
      } catch {
        format = info.chooseFormat({ type: 'audio', quality: 'best', format: 'any' });
      }
      if (!format) return sendJson(res, 502, { error: 'No compatible audio format was returned.' });
      // youtubei.js formats need their signature/cipher parameters deciphered
      // against the session player before a usable media URL is available.
      const mediaUrl = await format.decipher(youtube.session.player);
      if (!mediaUrl) return sendJson(res, 502, { error: 'The selected audio format could not be deciphered.' });
      const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
      };
      if (req.headers.range) headers.Range = req.headers.range;
      const upstream = await fetch(mediaUrl, { headers });
      if (!upstream.ok && upstream.status !== 206) {
        return sendJson(res, 502, { error: 'The audio source could not be opened.' });
      }
      const responseHeaders = {
        'content-type': format.mime_type?.split(';')[0] || 'audio/mp4',
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
        'access-control-allow-origin': '*'
      };
      for (const name of ['content-length', 'content-range']) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders[name] = value;
      }
      res.writeHead(upstream.status, responseHeaders);
      if (!upstream.body) return res.end();
      Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/search') {
      const query = (url.searchParams.get('q') || '').trim();
      const type = url.searchParams.get('type') || 'song';
      if (!query) return sendJson(res, 200, { items: [] });
      if (query.length > 200) return sendJson(res, 400, { error: 'Search query is too long.' });
      if (!['song', 'album', 'artist'].includes(type)) return sendJson(res, 400, { error: 'Unsupported search type.' });
      const result = await youtube.music.search(query, { type });
      const list = shelf => shelf?.contents ? Array.from(shelf.contents) : [];
      const thumb = node => node?.thumbnails?.at?.(-1)?.url || node?.thumbnails?.[0]?.url || node?.thumbnail?.at?.(-1)?.url || node?.thumbnail?.[0]?.url || '';
      const items = type === 'song'
        ? (result.contents_memo?.getType(YTNodes.MusicResponsiveListItem) || []).map(song => ({
            kind: 'song', id: song.id, title: song.title?.toString() || 'Untitled',
            artist: song.artists?.map(item => item.name).filter(Boolean).join(', ') || 'YouTube Music',
            art: thumb(song), ms: (song.duration?.seconds || 0) * 1000
          })).filter(item => item.id)
        : list(type === 'album' ? result.albums : result.artists).map(item => ({
            kind: type,
            id: item.endpoint?.payload?.browseId || item.navigation_endpoint?.payload?.browseId || item.id || '',
            title: itemTitle(item),
            artist: item.artists?.map(person => person.name).filter(Boolean).join(', ') || item.author?.name || itemSubtitle(item),
            art: thumb(item), year: item.year || ''
          })).filter(item => item.id);
      return sendJson(res, 200, { items: items.slice(0, 30) });
    }

    const artistMatch = url.pathname.match(/^\/api\/artist\/([A-Za-z0-9_-]+)$/);
    if (req.method === 'GET' && artistMatch) {
      const artist = await youtube.music.getArtist(artistMatch[1]);
      const tracks = [];
      const albums = [];
      for (const section of artist.sections || []) {
        for (const node of Array.from(section.contents || [])) {
          if (node.type === 'MusicResponsiveListItem' && node.id) tracks.push({
            kind: 'song', id: node.id, title: itemTitle(node),
            artist: node.artists?.map(person => person.name).filter(Boolean).join(', ') || itemSubtitle(node) || artist.name || 'Artist',
            art: node.thumbnails?.at?.(-1)?.url || node.thumbnails?.[0]?.url || '',
            ms: (node.duration?.seconds || 0) * 1000
          });
          if (node.type === 'MusicTwoRowItem') {
            const id = node.endpoint?.payload?.browseId || node.id;
            if (id && /album/i.test(node.item_type || '')) albums.push({
              kind: 'album', id, title: itemTitle(node),
              artist: artist.name || itemSubtitle(node), art: node.thumbnail?.at?.(-1)?.url || node.thumbnail?.[0]?.url || ''
            });
          }
        }
      }
      const header = artist.header;
      return sendJson(res, 200, {
        title: artist.name || header?.title?.toString?.() || 'Artist',
        description: artist.description?.toString?.() || '',
        art: header?.thumbnail?.at?.(-1)?.url || header?.thumbnail?.[0]?.url || artist.thumbnail?.at?.(-1)?.url || artist.thumbnail?.[0]?.url || '',
        tracks: tracks.slice(0, 30), albums: albums.slice(0, 30)
      });
    }

    const albumMatch = url.pathname.match(/^\/api\/album\/([A-Za-z0-9_-]+)$/);
    if (req.method === 'GET' && albumMatch) {
      const album = await youtube.music.getAlbum(albumMatch[1]);
      const trackNodes = [
        ...(album.tracks?.contents ? Array.from(album.tracks.contents) : []),
        ...(album.contents?.getType?.(YTNodes.MusicResponsiveListItem) || [])
      ];
      const tracks = trackNodes.filter(node => node.id).map(node => ({
        kind: 'song', id: node.id, title: node.title?.toString() || 'Untitled',
        artist: node.artists?.map(person => person.name).filter(Boolean).join(', ') || album.artist?.name || 'YouTube Music',
        art: node.thumbnails?.at?.(-1)?.url || node.thumbnails?.[0]?.url || album.thumbnail?.at?.(-1)?.url || '',
        ms: (node.duration?.seconds || 0) * 1000
      }));
      return sendJson(res, 200, {
        title: album.title?.toString?.() || String(album.title || 'Album'),
        artist: album.artist?.name || album.artists?.map(person => person.name).join(', ') || '',
        art: album.thumbnail?.at?.(-1)?.url || album.thumbnail?.[0]?.url || '',
        year: album.year || '', tracks: tracks.slice(0, 100)
      });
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
  console.log('Search uses YouTube Music; playback is served to the browser audio element.');
  console.log(`YouTube session: ${process.env.YOUTUBE_COOKIE ? 'authenticated cookie configured' : 'anonymous'}.`);
});
