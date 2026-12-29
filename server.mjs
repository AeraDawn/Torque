import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const APP_VERSION = '1.1.27';
const HTML_PATH = new URL('./index.html', import.meta.url);
const MUSICBRAINZ_BASE = 'https://musicbrainz.org/ws/2/';
const MUSICBRAINZ_USER_AGENT = `Torque/${APP_VERSION} (https://github.com/AeraDawn/Torque)`;
const startedAt = Date.now();
const diagnosticLogs = [];
const musicBrainzCache = new Map();
const MUSICBRAINZ_CACHE_MAX = 400;
const MUSICBRAINZ_SEARCH_TTL = 30 * 60 * 1000;
const MUSICBRAINZ_ENTITY_TTL = 6 * 60 * 60 * 1000;
let musicBrainzQueue = Promise.resolve();
let musicBrainzNextAllowedAt = 0;
let musicBrainzRequestCount = 0;
let musicBrainzCacheHits = 0;
let musicBrainzSearchCooldownUntil = 0;

function logEvent(level, message, details = {}) {
  const entry = { time: new Date().toISOString(), level, message: String(message).slice(0, 500), appVersion: APP_VERSION, source: 'SERVER', details };
  diagnosticLogs.push(entry);
  if (diagnosticLogs.length > 250) diagnosticLogs.shift();
  const method = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log';
  console[method]('[torque]', entry.message, details);
}
function sendJson(res, status, body, extra = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra
  });
  res.end(payload);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function trimCache() {
  if (musicBrainzCache.size <= MUSICBRAINZ_CACHE_MAX) return;
  const excess = musicBrainzCache.size - MUSICBRAINZ_CACHE_MAX;
  for (const key of [...musicBrainzCache.keys()].slice(0, excess)) musicBrainzCache.delete(key);
}
function retryAfterMilliseconds(response) {
  const header = response.headers.get('retry-after');
  if (!header) return 0;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && header.trim() !== '') return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}
async function musicBrainzFetch(url) {
  const task = musicBrainzQueue.then(async () => {
    const started = Date.now(), path = new URL(url).pathname, maxAttempts = 3;
    const isTextSearch = path.endsWith('/release-group/') || path.endsWith('/artist/') || path.endsWith('/recording/');
    if(isTextSearch&&Date.now()<musicBrainzSearchCooldownUntil){const error=new Error('MusicBrainz search is cooling down after upstream rate limiting.');error.status=503;error.rateLimitZone='cooldown';logEvent('warn','Skipping MusicBrainz text search during the upstream cooldown.',{path,cooldownMs:musicBrainzSearchCooldownUntil-Date.now()});throw error;}
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const delay = Math.max(0, musicBrainzNextAllowedAt - Date.now());
      if (delay) await wait(delay);
      musicBrainzNextAllowedAt = Date.now() + 1100;
      musicBrainzRequestCount++;
      let response;
      try {
        response = await fetch(url, { headers: { 'Accept': 'application/json', 'User-Agent': MUSICBRAINZ_USER_AGENT }, signal: AbortSignal.timeout(15000) });
      } catch (cause) {
        if (attempt < maxAttempts - 1) {
          const retryInMs = Math.min(10000, 1500 * (2 ** attempt));
          logEvent('warn', 'MusicBrainz network request failed; retrying with backoff.', { path, attempt: attempt + 1, maxAttempts, retryInMs, error: cause?.message || String(cause) });
          await wait(retryInMs); continue;
        }
        const error = new Error('MusicBrainz network request failed: ' + (cause?.message || String(cause)));
        error.cause = cause;
        logEvent('warn', 'MusicBrainz network request exhausted retries.', { path, durationMs: Date.now() - started, attempts: attempt + 1, error: cause?.message || String(cause) });
        throw error;
      }
      if (response.ok) {
        const payload = await response.json();
        logEvent('info', 'MusicBrainz request completed.', { path, durationMs: Date.now() - started, attempts: attempt + 1, resultCount: Number(payload.count) || undefined });
        return payload;
      }
      const status = response.status;
      if ((status === 503 || status === 429) && attempt < maxAttempts - 1) {
        const retryAfterMs = retryAfterMilliseconds(response);
        const retryInMs = Math.min(30000, Math.max(1100, retryAfterMs || 1100));
        logEvent('warn', 'MusicBrainz is temporarily rate-limited or busy; retrying.', { status, path, attempt: attempt + 1, maxAttempts, retryAfter: response.headers.get('retry-after') || null, rateLimitZone: response.headers.get('x-ratelimit-zone') || null, retryInMs });
        await wait(retryInMs); continue;
      }
      const rateLimitZone=response.headers.get('x-ratelimit-zone')||null;
      const error = new Error('MusicBrainz returned HTTP ' + status); error.status = status; error.rateLimitZone=rateLimitZone;
      if(isTextSearch&&(status===503||status===429)&&['search','global'].includes(rateLimitZone)){musicBrainzSearchCooldownUntil=Date.now()+20000;logEvent('warn','MusicBrainz text search paused briefly after repeated upstream throttling.',{path,rateLimitZone,cooldownMs:20000});}
      logEvent(status === 503 || status === 429 ? 'warn' : 'error', 'MusicBrainz request failed.', { status, path, durationMs: Date.now() - started, attempts: attempt + 1, rateLimitZone, retryAfter: response.headers.get('retry-after') || null });
      throw error;
    }
    throw new Error('MusicBrainz request failed after temporary retries.');
  });
  musicBrainzQueue = task.catch(() => {});
  return task;
}
async function musicBrainzJson(path, params = {}, ttl = MUSICBRAINZ_ENTITY_TTL) {
  const query = new URLSearchParams({ fmt: 'json', ...params });
  const url = MUSICBRAINZ_BASE + path.replace(/^\/+/, '') + '?' + query;
  const cached = musicBrainzCache.get(url);
  if (cached && cached.expiresAt > Date.now()) { musicBrainzCacheHits++; return cached.value; }
  try {
    const value = await musicBrainzFetch(url);
    musicBrainzCache.set(url, { value, expiresAt: Date.now() + ttl });
    trimCache(); return value;
  } catch (error) {
    if (cached?.value) {
      musicBrainzCacheHits++;
      logEvent('warn', 'MusicBrainz is unavailable; serving an expired cached response.', { path: new URL(url).pathname, status: error.status || null, cachedAgeMs: Math.max(0, Date.now() - (cached.expiresAt - ttl)) });
      return cached.value;
    }
    throw error;
  }
}
function artistCredit(credit) {
  if (!Array.isArray(credit)) return '';
  return credit.map(part => typeof part === 'string' ? part : String(part?.name || part?.artist?.name || '') + String(part?.joinphrase || '')).join('').trim();
}
function coverArt(id) { return id ? 'https://coverartarchive.org/release-group/' + encodeURIComponent(id) + '/front-250' : ''; }
function normalizeAlbum(group) {
  if (!group?.id) return null;
  return { id: group.id, kind: 'album', title: group.title || 'Untitled release', artist: artistCredit(group['artist-credit']), year: group['first-release-date'] || '', type: group['primary-type'] || '', art: coverArt(group.id), score: Number(group.score) || 0 };
}
function normalizeArtist(artist) {
  if (!artist?.id) return null;
  return { id: artist.id, kind: 'artist', title: artist.name || 'Unknown artist', artist: artist.disambiguation || artist.type || 'Artist', type: artist.type || '', area: artist['begin-area']?.name || artist.area?.name || '', country: artist.country || '', disambiguation: artist.disambiguation || '', score: Number(artist.score) || 0, art: '' };
}
function normalizeRecording(recording) {
  if (!recording?.id) return null;
  return { id: recording.id, title: recording.title || 'Untitled recording', artist: artistCredit(recording['artist-credit']), ms: Number(recording.length) || 0, score: Number(recording.score) || 0, art: '' };
}
function validMbid(value) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value || ''); }
async function searchMusic(query) {
  const params = { query, dismax: 'true', limit: '15' };
  const errors = [], results = { groups: null, artists: null, recordings: null };
  if(Date.now()<musicBrainzSearchCooldownUntil){
    errors.push('albums','artists','songs');
    logEvent('warn','MusicBrainz text search skipped because its upstream cooldown is active.',{query,cooldownMs:musicBrainzSearchCooldownUntil-Date.now()});
    return {albums:[],artists:[],recordings:[],errors};
  }
  const endpoints=[['albums','groups','release-group/','release-groups'],['artists','artists','artist/','artists'],['songs','recordings','recording/','recordings']];
  for(const [errorName,key,path] of endpoints){
    try{results[key]=await musicBrainzJson(path,params,MUSICBRAINZ_SEARCH_TTL)}
    catch(error){
      errors.push(errorName);
      if(error.rateLimitZone==='search'||error.rateLimitZone==='global'||error.rateLimitZone==='cooldown'||Date.now()<musicBrainzSearchCooldownUntil){
        const index=endpoints.findIndex(item=>item[0]===errorName);
        for(const [remainingName] of endpoints.slice(index+1))errors.push(remainingName);
        break;
      }
    }
  }
  const groups=results.groups?.['release-groups']||[],artists=results.artists?.artists||[],recordings=results.recordings?.recordings||[];
  if(errors.length)logEvent('warn','MusicBrainz search returned partial results.',{query,unavailable:errors,searchCooldownMs:Math.max(0,musicBrainzSearchCooldownUntil-Date.now())});
  return {albums:groups.map(normalizeAlbum).filter(Boolean),artists:artists.map(normalizeArtist).filter(Boolean),recordings:recordings.map(normalizeRecording).filter(Boolean),errors};
}
async function getAlbum(mbid) {
  const group = await musicBrainzJson('release-group/' + mbid, { inc: 'releases' });
  const releases = Array.isArray(group.releases) ? group.releases : [];
  const release = releases.find(item => String(item.status || '').toLowerCase() === 'official') || releases[0];
  if (!release?.id) return { id: group.id, title: group.title || 'Unknown album', artist: artistCredit(group['artist-credit']), year: group['first-release-date'] || '', art: coverArt(group.id), tracks: [] };
  const releaseData = await musicBrainzJson('release/' + release.id, { inc: 'recordings' });
  const tracks = (releaseData.media || []).flatMap(medium => (medium.tracks || []).map(track => {
    const recording = track.recording || {};
    return { id: recording.id || track.id || '', title: recording.title || track.title || 'Untitled track', artist: artistCredit(recording['artist-credit']) || artistCredit(track['artist-credit']) || artistCredit(group['artist-credit']), ms: Number(recording.length || track.length) || 0, art: coverArt(group.id) };
  })).filter(track => track.id);
  return { id: group.id, title: group.title || releaseData.title || 'Unknown album', artist: artistCredit(group['artist-credit']) || artistCredit(releaseData['artist-credit']), year: group['first-release-date'] || releaseData.date || '', art: coverArt(group.id), tracks };
}
async function getArtist(mbid) {
  const artist = await musicBrainzJson('artist/' + mbid, { inc: 'release-groups+recordings' });
  return {
    id: artist.id, title: artist.name || 'Unknown artist', type: artist.type || '',
    area: artist['begin-area']?.name || artist.area?.name || '', country: artist.country || '',
    disambiguation: artist.disambiguation || '',
    albums: (artist['release-groups'] || []).map(normalizeAlbum).filter(Boolean),
    recordings: (artist.recordings || []).map(normalizeRecording).filter(Boolean)
  };
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || HOST + ':' + PORT));
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, provider: 'MusicBrainz metadata + Invidious search/playback', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
    }
    if (req.method === 'GET' && url.pathname === '/api/diagnostics') {
      return sendJson(res, 200, {
        ok: true, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        provider: 'MusicBrainz metadata + Invidious search/playback',
        musicBrainz: { requests: musicBrainzRequestCount, cacheHits: musicBrainzCacheHits, cacheEntries: musicBrainzCache.size, nextRequestInMs: Math.max(0, musicBrainzNextAllowedAt - Date.now()), searchCooldownMs: Math.max(0, musicBrainzSearchCooldownUntil - Date.now()) },
        logs: diagnosticLogs.slice(-150)
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/music/search') {
      const query = (url.searchParams.get('q') || '').trim();
      if (!query) return sendJson(res, 200, { albums: [], artists: [], recordings: [], errors: [] });
      if (query.length > 160) return sendJson(res, 400, { error: 'Search query is too long.' });
      return sendJson(res, 200, await searchMusic(query), { 'cache-control': 'public, max-age=30' });
    }
    const albumMatch = url.pathname.match(/^\/api\/music\/album\/([0-9a-f-]{36})$/i);
    if (req.method === 'GET' && albumMatch) {
      if (!validMbid(albumMatch[1])) return sendJson(res, 400, { error: 'Invalid MusicBrainz album ID.' });
      return sendJson(res, 200, await getAlbum(albumMatch[1]), { 'cache-control': 'public, max-age=300' });
    }
    const artistMatch = url.pathname.match(/^\/api\/music\/artist\/([0-9a-f-]{36})$/i);
    if (req.method === 'GET' && artistMatch) {
      if (!validMbid(artistMatch[1])) return sendJson(res, 400, { error: 'Invalid MusicBrainz artist ID.' });
      return sendJson(res, 200, await getArtist(artistMatch[1]), { 'cache-control': 'public, max-age=300' });
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = await readFile(HTML_PATH);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': Buffer.byteLength(html), 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff' });
      res.end(html);
      return;
    }
    return sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    logEvent('error', 'Request failed.', { path: req.url?.split('?')[0], status: error?.status || null, error: error?.message || String(error) });
    if (!res.headersSent) sendJson(res, error?.status === 503 || error?.status === 429 ? error.status : 502, { error: error?.message || 'Music metadata request failed.' });
    else res.destroy();
  }
});
server.listen(PORT, HOST, () => {
  console.log(`Torque v${APP_VERSION} is running at http://${HOST}:${PORT}`);
  console.log('Metadata: MusicBrainz. Video discovery and audio playback: Invidious.');
});
