import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const APP_VERSION = '1.1.45';
const HTML_PATH = new URL('./index.html', import.meta.url);
const APPLE_SEARCH_BASE = 'https://itunes.apple.com/';
const startedAt = Date.now();
const diagnosticLogs = [];
const appleCache = new Map();
const APPLE_CACHE_MAX = 300;
const APPLE_SEARCH_TTL = 30 * 60 * 1000;
const APPLE_ENTITY_TTL = 6 * 60 * 60 * 1000;
let appleRequestCount = 0;
let appleCacheHits = 0;
function logEvent(level, message, details = {}) {
  const entry = { time: new Date().toISOString(), level, message: String(message).slice(0, 500), appVersion: APP_VERSION, source: 'SERVER', details };
  diagnosticLogs.push(entry);
  if (diagnosticLogs.length > 250) diagnosticLogs.shift();
  const method = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log';
  console[method]('[torque]', entry.message, details);
}
function sendJson(res, status, body, extra = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
  res.end(payload);
}
function trimCache() { while (appleCache.size > APPLE_CACHE_MAX) appleCache.delete(appleCache.keys().next().value); }
async function appleJson(path, params = {}, ttl = APPLE_ENTITY_TTL) {
  const url = APPLE_SEARCH_BASE + path + '?' + new URLSearchParams(params);
  const cached = appleCache.get(url);
  if (cached && cached.expiresAt > Date.now()) { appleCacheHits++; return cached.value || cached.promise; }
  const promise = (async () => {
    appleRequestCount++;
    const started = Date.now();
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
      if (!response.ok) { const error = new Error('Apple Search API returned HTTP ' + response.status); error.status = response.status; throw error; }
      const payload = await response.json();
      if (!payload || !Array.isArray(payload.results)) throw new Error('Apple Search API returned an unexpected response.');
      appleCache.set(url, { value: payload, expiresAt: Date.now() + ttl }); trimCache();
      logEvent('info', 'Apple catalog request completed.', { endpoint: path, durationMs: Date.now() - started, resultCount: Number(payload.resultCount) || 0 });
      return payload;
    } catch (error) {
      appleCache.delete(url);
      logEvent('warn', 'Apple catalog request failed.', { endpoint: path, durationMs: Date.now() - started, status: error.status || null, error: error.message || String(error) });
      throw error;
    }
  })();
  appleCache.set(url, { promise, expiresAt: Date.now() + ttl });
  try { return await promise; } catch (error) { appleCache.delete(url); throw error; }
}
function artwork(item, size = '600x600bb') {
  const url = item?.artworkUrl100 || item?.artworkUrl60 || '';
  return url ? url.replace(/\d+x\d+bb/, size) : '';
}
function normalizeAlbum(item) {
  if (!item?.collectionId) return null;
  return { id: String(item.collectionId), kind: 'album', title: item.collectionName || 'Untitled album', artist: item.artistName || 'Unknown artist', year: String(item.releaseDate || '').slice(0, 4), type: item.collectionType || 'Album', art: artwork(item), storeUrl: item.collectionViewUrl || '', artistId: item.artistId ? String(item.artistId) : '' };
}
function normalizeArtist(item) {
  if (!item?.artistId) return null;
  return { id: String(item.artistId), kind: 'artist', title: item.artistName || 'Unknown artist', artist: item.primaryGenreName || 'Artist', type: item.primaryGenreName || '', area: '', country: '', disambiguation: '', art: '', storeUrl: item.artistLinkUrl || '' };
}

const artistImageCache = new Map();
const ARTIST_IMAGE_TTL = 6 * 60 * 60 * 1000;
// Only accept a page whose title is the artist's name, preferring music-qualified pages,
// so an unrelated top search hit is never shown as the artist's photo.
function pickArtistPage(pages, key) {
  const plain = text => String(text).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/^the\s+/, '').trim();
  const rank = page => {
    const [, base, qualifier] = String(page.title).match(/^(.*?)(?:\s*\(([^)]*)\))?$/);
    if (plain(base) !== plain(key)) return 0;
    if (!qualifier) return 1;
    return /band|singer|musician|rapper|group|duo|dj|producer|composer/i.test(qualifier) ? 2 : 0;
  };
  return pages.filter(page => rank(page) && page.thumbnail).sort((a, b) => rank(b) - rank(a) || a.index - b.index)[0];
}
async function getArtistArtwork(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return '';
  const cached = artistImageCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value || (cached.promise ? cached.promise : '');
  const promise = (async () => {
    try {
      const params = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: name, gsrnamespace: '0', gsrlimit: '10', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '600', format: 'json' });
      const response = await fetch('https://en.wikipedia.org/w/api.php?' + params, { headers: { 'user-agent': 'Torque/' + APP_VERSION + ' (artist artwork lookup)' }, signal: AbortSignal.timeout(4500) });
      if (!response.ok) throw new Error('Wikipedia image lookup HTTP ' + response.status);
      const payload = await response.json();
      const page = pickArtistPage(Object.values(payload.query?.pages || {}), key);
      return page?.thumbnail?.source || '';
    } catch (error) {
      logEvent('warn', 'Artist artwork lookup failed; using the built-in placeholder.', { artist: name, error: error.message || String(error) });
      artistImageCache.delete(key);
      return null;
    }
  })();
  artistImageCache.set(key, { promise, expiresAt: Date.now() + ARTIST_IMAGE_TTL });
  while (artistImageCache.size > APPLE_CACHE_MAX) artistImageCache.delete(artistImageCache.keys().next().value);
  const value = await promise;
  // Failures (null) are not cached, so a later visit can retry.
  if (value !== null) artistImageCache.set(key, { value, expiresAt: Date.now() + ARTIST_IMAGE_TTL });
  return value || '';
}
function normalizeTrack(item) {
  if (!item?.trackId || !item?.trackName) return null;
  return { id: String(item.trackId), title: item.trackName, artist: item.artistName || 'Unknown artist', ms: Number(item.trackTimeMillis) || 0, art: artwork(item), album: item.collectionName || '', albumId: item.collectionId ? String(item.collectionId) : '', artistId: item.artistId ? String(item.artistId) : '', storeUrl: item.trackViewUrl || '' };
}
function uniqueById(items) { const seen = new Set(); return items.filter(item => item && !seen.has(item.id) && seen.add(item.id)); }
async function searchApple(query) {
  const common = { term: query, country: 'US', limit: '30' };
  const requests = [['albums', { ...common, entity: 'album' }], ['artists', { ...common, entity: 'musicArtist' }], ['songs', { ...common, entity: 'song' }]];
  const settled = await Promise.allSettled(requests.map(([, params]) => appleJson('search', params, APPLE_SEARCH_TTL)));
  const result = { albums: [], artists: [], recordings: [], errors: [] };
  settled.forEach((entry, index) => {
    const name = requests[index][0];
    if (entry.status === 'rejected') { result.errors.push(name); return; }
    const items = entry.value.results || [];
    if (name === 'albums') result.albums = uniqueById(items.map(normalizeAlbum)).slice(0, 30);
    if (name === 'artists') result.artists = uniqueById(items.map(normalizeArtist)).slice(0, 30);
    if (name === 'songs') result.recordings = uniqueById(items.map(normalizeTrack)).slice(0, 30);
  });
  if (result.errors.length) logEvent('warn', 'Apple catalog search returned partial results.', { query, unavailable: result.errors });
  return result;
}
function notFound(message) { const error = new Error(message); error.status = 404; return error; }
async function getAlbum(id) {
  const payload = await appleJson('lookup', { id, entity: 'song', country: 'US', limit: '200' });
  const album = payload.results.find(item => item.wrapperType === 'collection') || payload.results[0] || {};
  if (!payload.results.length) throw notFound('Album not found in the Apple catalog.');
  const tracks = payload.results.filter(item => item.wrapperType === 'track').map(normalizeTrack).filter(Boolean);
  return { id, title: album.collectionName || album.trackName || 'Unknown album', artist: album.artistName || tracks[0]?.artist || 'Unknown artist', year: String(album.releaseDate || '').slice(0, 4), art: artwork(album), storeUrl: album.collectionViewUrl || '', tracks };
}
async function getArtist(id) {
  const payload = await appleJson('lookup', { id, entity: 'song', country: 'US', limit: '50' });
  const artist = payload.results.find(item => item.wrapperType === 'artist') || payload.results[0] || {};
  if (!payload.results.length) throw notFound('Artist not found in the Apple catalog.');
  const recordings = uniqueById(payload.results.filter(item => item.wrapperType === 'track').map(normalizeTrack)).slice(0, 30);
  const albums = uniqueById(recordings.map(track => {
    const item = payload.results.find(result => String(result.collectionId || '') === track.albumId);
    return item ? normalizeAlbum(item) : (track.albumId ? { id: track.albumId, kind: 'album', title: track.album, artist: track.artist, art: track.art, year: '', storeUrl: '' } : null);
  })).slice(0, 30);
  const title = artist.artistName || artist.name || 'Unknown artist';
  const art = await getArtistArtwork(title);
  return { id, title, type: artist.primaryGenreName || '', area: '', country: '', disambiguation: '', art, storeUrl: artist.artistLinkUrl || '', albums, recordings };
}
// Last.fm scrobbling. The shared secret stays here; the browser only holds the user's session key.
const LASTFM_KEY = process.env.LASTFM_API_KEY || '';
const LASTFM_SECRET = process.env.LASTFM_API_SECRET || '';
async function lastfm(method, params) {
  const signed = { ...params, method, api_key: LASTFM_KEY };
  const base = Object.keys(signed).sort().map(name => name + signed[name]).join('');
  const body = new URLSearchParams({ ...signed, api_sig: createHash('md5').update(base + LASTFM_SECRET, 'utf8').digest('hex'), format: 'json' });
  const response = await fetch('https://ws.audioscrobbler.com/2.0/', { method: 'POST', body, headers: { 'user-agent': 'Torque/' + APP_VERSION }, signal: AbortSignal.timeout(10000) });
  const data = await response.json();
  if (data.error) throw Object.assign(new Error(data.message || 'Last.fm error ' + data.error), { code: data.error });
  return data;
}
async function readJsonBody(req) {
  // Requiring JSON forces a CORS preflight, so other sites cannot post here.
  if (!String(req.headers['content-type']).startsWith('application/json')) throw new Error('Expected JSON.');
  let text = '';
  for await (const chunk of req) { text += chunk; if (text.length > 4096) throw new Error('Request too large.'); }
  return JSON.parse(text);
}
async function handleLastfm(req, res, action) {
  if (req.method === 'GET' && action === 'config') return sendJson(res, 200, { enabled: Boolean(LASTFM_KEY && LASTFM_SECRET), apiKey: LASTFM_SECRET ? LASTFM_KEY : '' });
  if (req.method !== 'POST' || !LASTFM_KEY || !LASTFM_SECRET) return sendJson(res, 404, { error: 'Last.fm is not configured.' });
  try {
    const input = await readJsonBody(req);
    const text = name => String(input[name] || '').slice(0, 400);
    if (action === 'session') {
      const { session } = await lastfm('auth.getSession', { token: text('token') });
      return sendJson(res, 200, { name: session.name, key: session.key });
    }
    const params = { sk: text('sk'), artist: text('artist'), track: text('track') };
    if (Number(input.duration) > 0) params.duration = String(Math.round(input.duration));
    if (action === 'scrobble') params.timestamp = String(Math.floor(Number(input.timestamp)));
    await lastfm(action === 'scrobble' ? 'track.scrobble' : 'track.updateNowPlaying', params);
    return sendJson(res, 200, { ok: true });
  } catch (error) {
    logEvent('warn', 'Last.fm request failed.', { action, code: error.code || null, error: error.message });
    // 11, 16 and 29 are temporary; no code means the network or Last.fm itself failed.
    return sendJson(res, 502, { error: error.message, code: error.code || null, retry: !error.code || [11, 16, 29].includes(error.code) });
  }
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || HOST + ':' + PORT));
    if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ok: true, provider: 'Apple Search API catalog + Invidious audio discovery/playback', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
    if (req.method === 'GET' && url.pathname === '/api/diagnostics') return sendJson(res, 200, { ok: true, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000), provider: 'Apple Search API catalog + Invidious audio discovery/playback', appleCatalog: { requests: appleRequestCount, cacheHits: appleCacheHits, cacheEntries: appleCache.size }, logs: diagnosticLogs.slice(-150) });
    const lastfmMatch = url.pathname.match(/^\/api\/lastfm\/(config|session|nowplaying|scrobble)$/);
    if (lastfmMatch) return await handleLastfm(req, res, lastfmMatch[1]);
    if (req.method === 'GET' && url.pathname === '/api/music/search') {
      const query = (url.searchParams.get('q') || '').trim();
      if (!query) return sendJson(res, 200, { albums: [], artists: [], recordings: [], errors: [] });
      if (query.length > 160) return sendJson(res, 400, { error: 'Search query is too long.' });
      const result = await searchApple(query);
      // Do not let the browser hold on to an outage or a partial result.
      return sendJson(res, 200, result, result.errors.length ? {} : { 'cache-control': 'public, max-age=60' });
    }
    const albumMatch = url.pathname.match(/^\/api\/music\/album\/(\d{1,20})$/);
    if (req.method === 'GET' && albumMatch) return sendJson(res, 200, await getAlbum(albumMatch[1]), { 'cache-control': 'public, max-age=300' });
    const artistMatch = url.pathname.match(/^\/api\/music\/artist\/(\d{1,20})$/);
    if (req.method === 'GET' && artistMatch) return sendJson(res, 200, await getArtist(artistMatch[1]), { 'cache-control': 'public, max-age=300' });
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = await readFile(HTML_PATH);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': Buffer.byteLength(html), 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff' });
      res.end(html); return;
    }
    return sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    logEvent('error', 'Request failed.', { path: req.url?.split('?')[0], status: error?.status || null, error: error?.message || String(error) });
    if (!res.headersSent) sendJson(res, [404, 429, 503].includes(error?.status) ? error.status : 502, { error: error?.message || 'Apple catalog request failed.' });
    else res.destroy();
  }
});
server.listen(PORT, HOST, () => {
  console.log(`Torque v${APP_VERSION} is running at http://${HOST}:${PORT}`);
  console.log('Catalog: Apple Search API. Video discovery and audio playback: Invidious.');
});
