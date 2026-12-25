import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSharedLibrary } from './shared.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const dist = join(root, 'dist');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const tmdbToken = process.env.TMDB_ACCESS_TOKEN;
const tmdbApiKey = process.env.TMDB_API_KEY;
const cache = new Map();
const requests = new Map();
const mime = { '.css':'text/css; charset=utf-8', '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp' };

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' });
  response.end(JSON.stringify(body));
}

const stateDirectory = process.env.STATE_DIRECTORY;
const usersFile = process.env.SERIE_ROULETTE_USERS_FILE || (process.env.CREDENTIALS_DIRECTORY && join(process.env.CREDENTIALS_DIRECTORY, 'serie-roulette-users'));
if (Boolean(stateDirectory) !== Boolean(usersFile)) {
  throw new Error('La libreria condivisa richiede sia la directory di stato sia il file degli utenti.');
}
const shared = usersFile && await openSharedLibrary(stateDirectory, usersFile, json);
const indexPath = join(dist, 'index.html');
const sharedIndex = shared && (await readFile(indexPath, 'utf8')).replace('</head>', '<meta name="serie-roulette-shared"></head>');

function allowRequest(ip) {
  const now = Date.now();
  const windowStart = now - 60_000;
  const hits = (requests.get(ip) ?? []).filter(time => time > windowStart);
  if (hits.length >= 30) return false;
  hits.push(now); requests.set(ip, hits); return true;
}

async function tmdbPoster(title) {
  if (!tmdbToken && !tmdbApiKey) return null;
  const endpoint = new URL('https://api.themoviedb.org/3/search/tv');
  endpoint.search = new URLSearchParams({ query:title, language:'it-IT', include_adult:'false' }).toString();
  if (tmdbApiKey) endpoint.searchParams.set('api_key', tmdbApiKey);
  const response = await fetch(endpoint, { headers: tmdbToken ? { Authorization:`Bearer ${tmdbToken}` } : {}, signal:AbortSignal.timeout(7_000) });
  if (!response.ok) return null;
  const data = await response.json();
  const path = data.results?.[0]?.poster_path;
  return path ? { url:`https://image.tmdb.org/t/p/w500${path}`, source:'tmdb' } : null;
}

async function aniListPoster(title) {
  const response = await fetch('https://graphql.anilist.co', { method:'POST', headers:{ 'Content-Type':'application/json', Accept:'application/json' }, signal:AbortSignal.timeout(7_000), body:JSON.stringify({ query:'query ($search: String!) { Media(search: $search, type: ANIME) { coverImage { extraLarge large medium } } }', variables:{ search:title } }) });
  if (!response.ok) return null;
  const data = await response.json();
  const image = data.data?.Media?.coverImage;
  const url = image?.extraLarge ?? image?.large ?? image?.medium;
  return url ? { url, source:'anilist' } : null;
}

async function poster(title, source) {
  const getters = source === 'tmdb' ? [tmdbPoster] : source === 'anilist' ? [aniListPoster] : [tmdbPoster, aniListPoster];
  for (const get of getters) { try { const found = await get(title); if (found) return found; } catch { /* Fallback source. */ } }
  return null;
}

const server = createServer(async (request, response) => {
  let url;
  try {
    url = new URL(request.url ?? '/', 'http://localhost');
  } catch {
    return json(response, 400, { error: 'URL non valido.' });
  }
  const ip = request.socket.remoteAddress ?? 'unknown';
  if (['/api/library', '/api/session', '/api/posters'].includes(url.pathname) && shared) {
    if (await shared(request, response, url.pathname) !== false) return;
  } else if (['/api/library', '/api/session'].includes(url.pathname)) {
    return json(response, 404, { error: 'Libreria condivisa disabilitata.' });
  }
  if (request.method === 'GET' && url.pathname === '/api/posters') {
    if (!allowRequest(ip)) return json(response, 429, { error:'Troppe richieste. Riprova tra un minuto.' });
    const title = (url.searchParams.get('title') ?? '').trim();
    const source = url.searchParams.get('source') ?? 'auto';
    if (!title || title.length > 160 || !['auto', 'tmdb', 'anilist'].includes(source)) return json(response, 400, { error:'Parametri non validi.' });
    const key = `${source}:${title.toLocaleLowerCase('it-IT')}`;
    const saved = cache.get(key);
    if (saved && saved.expires > Date.now()) return json(response, 200, { poster:saved.poster });
    const found = await poster(title, source);
    cache.set(key, { poster:found, expires:Date.now() + 3_600_000 });
    return json(response, 200, { poster:found });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return json(response, 405, { error:'Metodo non consentito.' });
  const requested = url.pathname === '/' ? '/index.html' : url.pathname;
  const path = normalize(join(dist, requested));
  const file = path.startsWith(`${dist}/`) ? path : join(dist, 'index.html');
  const target = existsSync(file) && (await stat(file)).isFile() ? file : indexPath;
  if (target === indexPath && sharedIndex) {
    response.writeHead(200, { 'Content-Type': mime['.html'], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return response.end(request.method === 'HEAD' ? undefined : sharedIndex);
  }
  response.writeHead(200, { 'Content-Type':mime[extname(target)] ?? 'application/octet-stream', 'X-Content-Type-Options':'nosniff' });
  if (request.method === 'HEAD') return response.end();
  createReadStream(target).pipe(response);
});

server.listen(port, host, () => console.log(`Serie Roulette in ascolto su http://${host}:${port}`));
