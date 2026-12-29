import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { Innertube, UniversalCache, YTNodes } from 'youtubei.js';
import { Platform } from 'youtubei.js/web';

Platform.shim.eval = async (data) => new Function(data.output)();

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const HTML_PATH = new URL('./index.html', import.meta.url);
const youtube = await Innertube.create({
  cache: new UniversalCache(true, './.cache/youtubei.js')
});

function thumbnailUrl(value) {
  const list = Array.isArray(value)
    ? value
    : Array.isArray(value?.contents)
      ? value.contents
      : Array.isArray(value?.thumbnails)
        ? value.thumbnails
        : [];
  return list.at(-1)?.url || list[0]?.url || value?.url || '';
}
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
const resolvedAudioCache = new Map();
async function resolveAudio(videoId) {
  const cached = resolvedAudioCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const info = await youtube.music.getInfo(videoId);
  const playability = info.playability_status;
  if (playability?.status && playability.status !== 'OK') {
    const reason = playability.reason || playability.messages?.join(' ') || playability.status;
    throw new Error(`YouTube playback unavailable: ${reason} (${playability.status})`);
  }

  let format;
  try {
    format = info.chooseFormat({ type: 'audio', quality: 'best', format: 'mp4', codec: 'mp4a' });
  } catch {
    format = info.chooseFormat({ type: 'audio', quality: 'best' });
  }
  if (!format) {
    format = info.chooseFormat({ type: 'audio', quality: 'best' });
  }
  if (!format) throw new Error('YouTube returned no compatible audio format.');

  const mediaUrl = await format.decipher(youtube.session.player);
  if (!mediaUrl) throw new Error('The selected audio format could not be deciphered.');

  const value = {
    mediaUrl,
    mimeType: format.mime_type?.split(';')[0] || 'audio/mp4',
    bitrate: format.bitrate || null
  };
  resolvedAudioCache.set(videoId, { value, expiresAt: Date.now() + 4 * 60 * 1000 });
  return value;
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

    const resolveMatch = url.pathname.match(/^\/api\/resolve\/([A-Za-z0-9_-]{11})$/);
    if (req.method === 'GET' && resolveMatch) {
      const resolved = await resolveAudio(resolveMatch[1]);
      return sendJson(res, 200, {
        ok: true,
        mimeType: resolved.mimeType,
        bitrate: resolved.bitrate
      });
    }

    const audioMatch = url.pathname.match(/^\/api\/audio\/([A-Za-z0-9_-]{11})$/);
    if (req.method === 'GET' && audioMatch) {
      const resolved = await resolveAudio(audioMatch[1]);
      const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
      };
      if (req.headers.range) headers.Range = req.headers.range;

      const upstream = await fetch(resolved.mediaUrl, { headers });
      if (!upstream.ok && upstream.status !== 206) {
        throw new Error(`Audio source returned HTTP ${upstream.status}.`);
      }

      const responseHeaders = {
        'content-type': resolved.mimeType,
        'accept-ranges': 'bytes',
        'cache-control': 'no-store'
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
      if (!['song', 'album', 'artist', 'video'].includes(type)) return sendJson(res, 400, { error: 'Unsupported search type.' });
      if (type === 'video') {
        const result = await youtube.search(query, { type: 'video' });
        const shelf = result.videos?.contents || result.contents_memo?.getType(YTNodes.Video) || [];
        const items = Array.from(shelf).map(video => ({
          kind: 'video',
          id: video.id || video.video_id || '',
          title: textOf(video.title) || itemTitle(video),
          artist: textOf(video.author?.name) || textOf(video.owner?.name) || itemSubtitle(video) || 'YouTube',
          art: thumbnailUrl(video.thumbnails) || thumbnailUrl(video.thumbnail),
          ms: (video.duration?.seconds || video.duration?.total_seconds || 0) * 1000
        })).filter(item => /^[A-Za-z0-9_-]{11}$/.test(item.id));
        return sendJson(res, 200, { items: items.slice(0, 30) });
      }
      const result = await youtube.music.search(query, { type });
      const list = shelf => shelf?.contents ? Array.from(shelf.contents) : [];
      const thumb = node => thumbnailUrl(node?.thumbnails) || thumbnailUrl(node?.thumbnail);
      const songNodes = result.songs?.contents ? Array.from(result.songs.contents) : [];
      const items = type === 'song'
        ? songNodes.map(song => ({
            kind: 'song',
            id: song.id || song.navigation_endpoint?.payload?.videoId || '',
            title: itemTitle(song),
            artist: song.artists?.map(person => person.name).filter(Boolean).join(', ') || itemSubtitle(song) || 'YouTube Music',
            art: thumb(song),
            ms: (song.duration?.seconds || song.duration?.total_seconds || 0) * 1000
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
            art: thumbnailUrl(node.thumbnails) || thumbnailUrl(node.thumbnail),
            ms: (node.duration?.seconds || 0) * 1000
          });
          if (node.type === 'MusicTwoRowItem') {
            const id = node.endpoint?.payload?.browseId || node.id;
            if (id && /album/i.test(node.item_type || '')) albums.push({
              kind: 'album', id, title: itemTitle(node),
              artist: artist.name || itemSubtitle(node), art: thumbnailUrl(node.thumbnail) || thumbnailUrl(node.thumbnails)
            });
          }
        }
      }
      const header = artist.header;
      return sendJson(res, 200, {
        title: artist.name || header?.title?.toString?.() || 'Artist',
        description: artist.description?.toString?.() || '',
        art: thumbnailUrl(header?.thumbnails) || thumbnailUrl(header?.thumbnail) || thumbnailUrl(artist.thumbnail),
        tracks: tracks.slice(0, 30), albums: albums.slice(0, 30)
      });
    }

    const albumMatch = url.pathname.match(/^\/api\/album\/([A-Za-z0-9_-]+)$/);
    if (req.method === 'GET' && albumMatch) {
      const album = await youtube.music.getAlbum(albumMatch[1]);
      const header = album.header || {};
      const trackNodes = Array.from(album.contents || []);
      const albumArt =
        thumbnailUrl(header.thumbnails) ||
        thumbnailUrl(header.thumbnail) ||
        '';
      const tracks = trackNodes.filter(node => node.id).map(node => ({
        kind: 'song',
        id: node.id,
        title: itemTitle(node),
        artist: node.artists?.map(person => person.name).filter(Boolean).join(', ') ||
          node.author?.name || header.author?.name || itemSubtitle(node) || 'YouTube Music',
        art: node.thumbnails?.at?.(-1)?.url || node.thumbnails?.[0]?.url || albumArt,
        ms: (node.duration?.seconds || 0) * 1000
      }));
      return sendJson(res, 200, {
        title: textOf(header.title) || itemTitle(header) || 'Album',
        artist: header.author?.name || textOf(header.subtitle) || '',
        art: albumArt,
        year: header.year || '',
        tracks
      });
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = await readFile(HTML_PATH);
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-length': Buffer.byteLength(html),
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
});
