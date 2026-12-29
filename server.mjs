import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';

const PORT = Number(process.env.PORT || 8787);

const BROWSER_UA = process.env.TORQUE_UPSTREAM_UA ||
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const BROWSER_HEADERS = {
  'user-agent': BROWSER_UA,
  'accept-language': 'en-US,en;q=0.9',
  'sec-ch-ua': '"Google Chrome";v="143", "Chromium";v="143", "Not A(Brand)";v="24"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Linux"'
};
function browserLikeHeaders(extra = {}) {
  return { ...BROWSER_HEADERS, ...extra };
}
const HOST = process.env.HOST || '0.0.0.0';
const HTML_PATH = new URL('./index.html', import.meta.url);
const DEFAULT_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi-libre.kavin.rocks',
  'https://pipedapi.nosebs.ru',
  'https://pipedapi.leptons.xyz',
  'https://piped-api.privacy.com.de',
  'https://pipedapi.adminforge.de',
  'https://api.piped.yt',
  'https://pipedapi.drgns.space',
  'https://piapi.ggtyler.dev',
  'https://pipedapi.owo.si',
  'https://pipedapi.ducks.party',
  'https://piped-api.codespace.cz',
  'https://pipedapi.reallyaweso.me',
  'https://api.piped.private.coffee',
  'https://pipedapi.darkness.services',
  'https://pipedapi.orangenet.cc'
];
const INSTANCE_DIRECTORY = 'https://piped-instances.kavin.rocks/';
const configuredInstances = (process.env.PIPED_API_URL || '')
  .split(',').map(x => x.trim()).filter(Boolean).map(x => x.replace(/\/$/, ''));
let instanceCache = [...new Set([...configuredInstances, ...DEFAULT_INSTANCES])];
let instanceCacheUntil = 0;
let instanceRefreshPromise = null;
const startedAt = Date.now();
const diagnosticLogs = [];
const searchCache = new Map();
const resolveCache = new Map();
const RESOLVE_CACHE_TTL = 5 * 60 * 1000;
const RESOLVE_CACHE_MAX = 100;
const SEARCH_CACHE_TTL = 10 * 60 * 1000;
const SEARCH_CACHE_MAX = 100;
function logEvent(level, message, details = {}) {
  const entry = { time: new Date().toISOString(), level, message: String(message).slice(0, 500), details };
  diagnosticLogs.push(entry);
  if (diagnosticLogs.length > 250) diagnosticLogs.shift();
  const method = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log';
  console[method]('[torque]', entry.message, details);
}

async function getInstances() {
  if (configuredInstances.length) return instanceCache;
  if (Date.now() < instanceCacheUntil) return instanceCache;
  if (instanceRefreshPromise) return instanceRefreshPromise;
  instanceRefreshPromise = (async () => {
    let discovered = [];
    try {
      const response = await fetch(INSTANCE_DIRECTORY, {
        headers: browserLikeHeaders({ accept: 'application/json, text/plain, */*' }),
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new Error('instance directory HTTP ' + response.status);
      const directory = await response.json();
      discovered = (Array.isArray(directory) ? directory : [])
        .filter(item => item && typeof item.api_url === 'string')
        .filter(item => {
          try {
            const parsed = new URL(item.api_url);
            return parsed.protocol === 'https:' &&
              !parsed.username && !parsed.password &&
              (Number(item.uptime_7d) >= 50 || Number(item.uptime_24h) >= 50);
          } catch { return false; }
        })
        .sort((a, b) =>
          (Number(b.uptime_7d) || 0) - (Number(a.uptime_7d) || 0) ||
          Number(b.cdn) - Number(a.cdn)
        )
        .map(item => item.api_url.replace(/\/$/, ''));
      if (discovered.length) {
        instanceCache = [...new Set([...configuredInstances, ...discovered])];
        logEvent('info', 'Loaded monitored Piped instances.', { count: discovered.length, source: 'instance monitor' });
      }
    } catch (directoryError) {
      logEvent('warn', 'Live Piped instance directory unavailable; trying official published list.', {
        error: directoryError?.message || String(directoryError)
      });
      try {
        const response = await fetch('https://raw.githubusercontent.com/TeamPiped/documentation/main/content/docs/public-instances/index.md', {
          headers: browserLikeHeaders({ accept: 'text/plain, */*' }),
          signal: AbortSignal.timeout(5000)
        });
        if (!response.ok) throw new Error('official instance list HTTP ' + response.status);
        const markdown = await response.text();
        discovered = markdown.split(/\r?\n/)
          .map(line => {
            const columns = line.split('|').map(value => value.trim());
            return columns.length >= 3 ? columns[2] : '';
          })
          .filter(value => /^https:\/\//i.test(value))
          .map(value => {
            try {
              const parsed = new URL(value);
              return parsed.protocol === 'https:' && !parsed.username && !parsed.password
                ? parsed.origin : '';
            } catch { return ''; }
          })
          .filter(Boolean);
        if (discovered.length) {
          instanceCache = [...new Set([...configuredInstances, ...discovered, ...DEFAULT_INSTANCES])];
          logEvent('info', 'Loaded Piped instances from official documentation.', {
            count: discovered.length, source: 'TeamPiped documentation'
          });
        } else {
          throw new Error('official instance list contained no valid API URLs');
        }
      } catch (fallbackError) {
        logEvent('warn', 'Official Piped instance list also unavailable; retaining expanded fallback list.', {
          error: fallbackError?.message || String(fallbackError)
        });
        instanceCache = [...new Set([...configuredInstances, ...DEFAULT_INSTANCES])];
      }
    }
    instanceCacheUntil = Date.now() + 30 * 60 * 1000;
    return instanceCache;
  })();
  try { return await instanceRefreshPromise; }
  finally { instanceRefreshPromise = null; }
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
function videoIdFromUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value, 'https://www.youtube.com');
    return url.searchParams.get('v') || url.pathname.split('/').filter(Boolean).at(-1) || '';
  } catch { return ''; }
}
function normalizeSearchItem(item, kind) {
  const id = videoIdFromUrl(item.url) || item.id || '';
  const entityId = item.url || item.id || '';
  if (kind === 'song' || kind === 'video') {
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    return {
      kind, id, title: item.title || 'Untitled',
      artist: item.uploaderName || item.uploader || 'YouTube',
      art: item.thumbnail || item.thumbnailUrl || '',
      ms: Math.max(0, Number(item.duration) || 0) * 1000
    };
  }
  return {
    kind, id: entityId, title: item.name || item.title || 'Untitled',
    artist: item.description || item.uploaderName || '',
    art: item.thumbnail || item.thumbnailUrl || '',
    year: item.videos ? String(item.videos) + ' videos' : ''
  };
}
async function pipedRequest(path, options = {}) {
  // Sequential failover avoids firing requests at every public instance for one search.
  const candidates = (await getInstances()).slice(0, 8);
  const failures = [];
  for (const base of candidates) {
    try {
      const response = await fetch(base + path, {
        ...options,
        headers: browserLikeHeaders({
          accept: 'application/json, text/plain, */*',
          'sec-fetch-dest': 'empty',
          'sec-fetch-mode': 'cors',
          'sec-fetch-site': 'cross-site',
          ...(options.headers || {})
        }),
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) {
        failures.push(base + ': HTTP ' + response.status);
        continue;
      }
      return { response, instance: base };
    } catch (error) {
      failures.push(base + ': ' + (error?.message || 'network error'));
    }
  }
  logEvent('error', 'All Piped API instances failed.', { path, failures });
  throw new Error('No reachable Piped API instance. ' + failures.join(' | '));
}
async function pipedJson(path) {
  const { response, instance } = await pipedRequest(path);
  const data = await response.json();
  if (data?.error || data?.message && !Array.isArray(data)) {
    if (data.error) throw new Error(data.message || data.error);
  }
  return { data, instance };
}
async function resolveAudio(videoId) {
  const cached = resolveCache.get(videoId);
  if (cached && cached.expires > Date.now()) return cached.value;
  if (cached) resolveCache.delete(videoId);
  const { data, instance } = await pipedJson('/streams/' + encodeURIComponent(videoId));
  if (data?.error) throw new Error(data.message || data.error);
  const streams = Array.isArray(data.audioStreams) ? data.audioStreams : [];
  const playable = streams.filter(s => s?.url && !s.videoOnly && /^audio\//i.test(s.mimeType || ''));
  // Prefer M4A/AAC: it has the broadest native support across mobile browsers.
  // Only fall back to other audio codecs when the instance has no MP4 audio.
  playable.sort((a, b) => {
    const rank = stream => /audio\/mp4/i.test(stream.mimeType || '') || /m4a/i.test(stream.format || '') || /mp4a/i.test(stream.codec || '') ? 1 : 0;
    return rank(b) - rank(a) || (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
  });
  const stream = playable[0] || streams.find(s => s?.url && !s.videoOnly);
  if (!stream) throw new Error('Piped did not return a playable audio stream for this video.');
  const result = {
    mediaUrl: stream.url,
    mimeType: stream.mimeType || 'audio/mp4',
    bitrate: stream.bitrate || null,
    title: data.title || '',
    uploader: data.uploader || '',
    thumbnail: data.thumbnailUrl || '',
    instance
  };
  resolveCache.set(videoId, { value: result, expires: Date.now() + RESOLVE_CACHE_TTL });
  if (resolveCache.size > RESOLVE_CACHE_MAX) resolveCache.delete(resolveCache.keys().next().value);
  return result;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || HOST + ':' + PORT}`);
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, provider: 'Piped', instances: await getInstances(), discovery: 'TeamPiped public instance directory' });
    }
    if (req.method === 'GET' && url.pathname === '/api/diagnostics') {
      return sendJson(res, 200, {
        ok: true, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        provider: 'Piped', instanceCount: instanceCache.length,
        instances: instanceCache, logs: diagnosticLogs.slice(-150)
      });
    }
    const searchMatch = req.method === 'GET' && url.pathname === '/api/search';
    if (searchMatch) {
      const query = (url.searchParams.get('q') || '').trim();
      const type = url.searchParams.get('type') || 'song';
      const filters = {
        song: 'music_songs', video: 'videos',
        album: 'music_albums', artist: 'music_artists'
      };
      if (!query) return sendJson(res, 200, { items: [] });
      if (query.length > 200) return sendJson(res, 400, { error: 'Search query is too long.' });
      if (!filters[type]) return sendJson(res, 400, { error: 'Unsupported search type.' });
      const cacheKey = type + ':' + query.toLocaleLowerCase();
      const cached = searchCache.get(cacheKey);
      if (cached && cached.expires > Date.now()) {
        return sendJson(res, 200, cached.payload, { 'cache-control': 'public, max-age=60, stale-while-revalidate=300' });
      }
      const path = '/search?' + new URLSearchParams({ q: query, filter: filters[type] });
      const { data } = await pipedJson(path);
      const items = (Array.isArray(data.items) ? data.items : [])
        .map(item => normalizeSearchItem(item, type))
        .filter(Boolean);
      const payload = { items: items.slice(0, 30) };
      searchCache.set(cacheKey, { payload, expires: Date.now() + SEARCH_CACHE_TTL });
      if (searchCache.size > SEARCH_CACHE_MAX) {
        const oldest = searchCache.keys().next().value;
        searchCache.delete(oldest);
      }
      return sendJson(res, 200, payload, { 'cache-control': 'public, max-age=60, stale-while-revalidate=300' });
    }

    const resolveMatch = url.pathname.match(/^\/api\/resolve\/([A-Za-z0-9_-]{11})$/);
    if (req.method === 'GET' && resolveMatch) {
      const resolved = await resolveAudio(resolveMatch[1]);
      return sendJson(res, 200, {
        ok: true, mimeType: resolved.mimeType, bitrate: resolved.bitrate,
        title: resolved.title, uploader: resolved.uploader, art: resolved.thumbnail
      });
    }

    const diagnoseMatch = url.pathname.match(/^\/api\/diagnose\/([A-Za-z0-9_-]{11})$/);
    if (req.method === 'GET' && diagnoseMatch) {
      const resolved = await resolveAudio(diagnoseMatch[1]);
      const probe = await fetch(resolved.mediaUrl, {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept': 'audio/ogg,audio/*;q=0.9,video/*;q=0.8,*/*;q=0.7',
          'Accept-Language': 'en-US,en;q=0.9',
          'sec-ch-ua': BROWSER_HEADERS['sec-ch-ua'],
          'sec-ch-ua-mobile': '?0',
          'sec-ch-ua-platform': '"Linux"',
          'Accept-Encoding': 'identity',
          'Range': 'bytes=0-1',
          'Referer': 'https://www.youtube.com/',
          'Origin': 'https://www.youtube.com'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(20000)
      });
      const result = {
        ok: probe.ok || probe.status === 206,
        stage: 'upstream-audio',
        status: probe.status,
        mimeType: probe.headers.get('content-type') || resolved.mimeType,
        format: resolved.mimeType,
        bitrate: resolved.bitrate,
        instance: resolved.instance
      };
      await probe.body?.cancel().catch(() => {});
      return sendJson(res, result.ok ? 200 : 502, result);
    }

    const audioMatch = url.pathname.match(/^\/api\/audio\/([A-Za-z0-9_-]{11})$/);
    if (req.method === 'GET' && audioMatch) {
      const resolved = await resolveAudio(audioMatch[1]);
      const headers = {
        'User-Agent': BROWSER_UA,
        'Accept': 'audio/ogg,audio/*;q=0.9,video/*;q=0.8,*/*;q=0.7',
        'Accept-Language': 'en-US,en;q=0.9',
        'sec-ch-ua': BROWSER_HEADERS['sec-ch-ua'],
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Linux"',
        'Accept-Encoding': 'identity',
        'Referer': 'https://www.youtube.com/',
        'Origin': 'https://www.youtube.com'
      };
      if (req.headers.range) headers.Range = req.headers.range;
      const upstream = await fetch(resolved.mediaUrl, {
        headers, redirect: 'follow', signal: AbortSignal.timeout(45000)
      });
      if (!upstream.ok && upstream.status !== 206) {
        const detail = 'Audio host returned HTTP ' + upstream.status + '.';
        logEvent('error', detail, { instance: resolved.instance, mimeType: resolved.mimeType, videoId: audioMatch[1] });
        return sendJson(res, 502, { error: detail, stage: 'upstream-audio', status: upstream.status });
      }
      const responseHeaders = {
        'content-type': upstream.headers.get('content-type') || resolved.mimeType,
        'accept-ranges': upstream.headers.get('accept-ranges') || 'bytes',
        'cache-control': 'private, max-age=0, no-transform',
        'access-control-allow-origin': '*',
        'x-torque-audio-format': resolved.mimeType,
        'x-torque-piped-instance': resolved.instance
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

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = await readFile(HTML_PATH);
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-length': Buffer.byteLength(html),
        'cache-control': 'public, max-age=300'
      });
      res.end(html);
      return;
    }
    sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    logEvent('error', 'Request failed.', { path: req.url?.split('?')[0], error: error?.message || String(error) });
    if (!res.headersSent) sendJson(res, 502, { error: error?.message || 'Piped request failed.' });
    else res.destroy();
  }
});
server.listen(PORT, HOST, () => {
  console.log(`Torque is running at http://${HOST}:${PORT}`);
  console.log('Search and audio playback are provided through Piped.');
});
