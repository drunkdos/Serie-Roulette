import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const derive = (password, salt) => scryptAsync(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const usernamePattern = /^[a-zA-Z0-9._-]{1,64}$/;
const credentialPattern = /^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{128}$/;
const cookieName = '__Host-serie-roulette';
const sessionSeconds = 30 * 24 * 60 * 60;
const emptyStore = { shows: [], spins: [], watches: [] };
const statuses = ['planned', 'watching', 'completed'];
const sources = ['tmdb', 'anilist'];
const providers = ['Netflix', 'Prime Video', 'Disney+', 'Apple TV+', 'HBO Max', 'Paramount+', 'Crunchyroll', 'AnimeSaturn', 'Altro'];

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request, maxBytes) {
  if (request.headers['x-serie-roulette'] !== '1' || request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'Richiesta non valida.');
  }
  if (Number(request.headers['content-length']) > maxBytes) {
    throw new RequestError(413, 'File troppo grande.');
  }
  const chunks = [];
  let size = 0;
  // Let the response report the error before the connection is closed.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      request.resume();
      throw new RequestError(413, 'File troppo grande.');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'JSON non valido.');
  }
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string';
const positive = value => Number.isSafeInteger(value) && value > 0;
const date = value => string(value) && Number.isFinite(Date.parse(value));
const optional = (value, validate) => value === undefined || validate(value);
const status = value => statuses.includes(value);
const httpUrl = value => string(value) && URL.canParse(value) && ['http:', 'https:'].includes(new URL(value).protocol);

function validRecords(records, validate) {
  return Array.isArray(records)
    && records.every(record => object(record) && string(record.id) && record.id.length > 0 && validate(record))
    && new Set(records.map(record => record.id)).size === records.length;
}

function validStore(store) {
  return object(store) && validRecords(store.shows, show =>
    string(show.title) && show.title.trim().length > 0 && Number.isFinite(show.weight) && show.weight >= 1 && show.weight <= 10
    && Array.isArray(show.providers) && show.providers.every(provider => providers.includes(provider))
    && optional(show.providerUrls, urls => object(urls) && Object.entries(urls).every(([provider, url]) => providers.includes(provider) && httpUrl(url)))
    && positive(show.season) && positive(show.episode) && status(show.status) && typeof show.inWheel === 'boolean'
    && optional(show.wheelColor, color => string(color) && (color === '' || /^#[0-9a-f]{6}$/i.test(color)))
    && optional(show.posterUrl, httpUrl) && optional(show.posterSource, source => sources.includes(source))
    && optional(show.posterPreference, source => [...sources, 'auto'].includes(source))
    && date(show.createdAt) && date(show.updatedAt))
    && validRecords(store.spins, spin => string(spin.showId) && string(spin.title) && date(spin.at)
      && typeof spin.watched === 'boolean' && optional(spin.season, positive) && optional(spin.episode, positive))
    && validRecords(store.watches, watch => string(watch.showId) && string(watch.title) && date(watch.at)
      && positive(watch.season) && positive(watch.episode) && status(watch.previousStatus) && optional(watch.spinId, string));
}

const fingerprint = value => createHash('sha256').update(value).digest('hex');

function sessionCookie(token, age) {
  return `${cookieName}=${token}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;
}

function sessionToken(request) {
  const match = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`));
  const token = match?.slice(cookieName.length + 1);
  return /^[a-f0-9]{64}$/.test(token ?? '') ? fingerprint(token) : null;
}

export async function makeCredential(username, password) {
  if (!usernamePattern.test(username ?? '')) {
    throw new Error('Usa da 1 a 64 caratteri per il nome utente: lettere, numeri, punti, trattini o underscore.');
  }
  if (password.length < 12 || Buffer.byteLength(password) > 1024 || /[\r\n]/.test(password)) {
    throw new Error('Usa una password di almeno 12 caratteri e al massimo 1024 byte su una sola riga.');
  }
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt);
  return `${username}:scrypt-v1:${salt}:${hash.toString('hex')}`;
}

export async function openSharedLibrary(stateDirectory, usersFile, json) {
  const { DatabaseSync } = await import('node:sqlite');
  const users = new Map();
  for (const line of (await readFile(usersFile, 'utf8')).split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
    const colon = line.indexOf(':');
    const username = line.slice(0, colon);
    const credential = line.slice(colon + 1);
    if (!usernamePattern.test(username) || !credentialPattern.test(credential) || users.has(username)) {
      throw new Error('Il file degli utenti contiene una credenziale non valida o duplicata.');
    }
    users.set(username, { credential, version: fingerprint(credential) });
  }
  if (users.size === 0) throw new Error('Il file degli utenti è vuoto.');

  const db = new DatabaseSync(join(stateDirectory, 'serie-roulette.sqlite'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS library (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL,
      store TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      version TEXT NOT NULL,
      expires INTEGER NOT NULL
    );
  `);
  db.prepare('INSERT OR IGNORE INTO library VALUES (1, 0, ?)').run(JSON.stringify(emptyStore));
  const getLibrary = db.prepare('SELECT revision, store FROM library WHERE id = 1');
  const updateLibrary = db.prepare('UPDATE library SET revision = revision + 1, store = ? WHERE id = 1 AND revision = ?');
  const getSession = db.prepare('SELECT username, version FROM sessions WHERE token = ? AND expires > ?');
  const addSession = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token = ?');
  const deleteExpired = db.prepare('DELETE FROM sessions WHERE expires <= ?');
  const loginAttempts = new Map();
  let loginWindow = 0;
  let activeLogins = 0;
  const fallbackCredential = [...users.values()][0].credential;

  function allowLogin(request) {
    const now = Date.now();
    if (now >= loginWindow + 60_000) {
      loginAttempts.clear();
      loginWindow = now;
    }
    // Caddy is the only public entry point and appends the peer to X-Forwarded-For.
    const address = request.headers['x-forwarded-for']?.split(',').pop()?.trim() || request.socket.remoteAddress;
    const attempts = loginAttempts.get(address) ?? 0;
    if (attempts >= 8 || activeLogins >= 4 || (attempts === 0 && loginAttempts.size >= 1000)) return false;
    loginAttempts.set(address, attempts + 1);
    return true;
  }

  function librarySnapshot() {
    const { revision, store } = getLibrary.get();
    return { revision, store: JSON.parse(store) };
  }

  return async function handleShared(request, response, path) {
    try {
      const now = Math.floor(Date.now() / 1000);
      if (path === '/api/session' && request.method === 'POST') {
        const credentials = await readJson(request, 4096);
        if (!object(credentials) || !string(credentials.username) || !string(credentials.password) || Buffer.byteLength(credentials.password) > 1024) {
          throw new RequestError(400, 'Credenziali non valide.');
        }
        if (!allowLogin(request)) throw new RequestError(429, 'Troppi tentativi. Riprova tra un minuto.');
        const user = users.get(credentials.username);
        const [, salt, hash] = (user?.credential ?? fallbackCredential).split(':');
        activeLogins++;
        try {
          const supplied = await derive(credentials.password, salt);
          if (!timingSafeEqual(supplied, Buffer.from(hash, 'hex')) || !user) {
            throw new RequestError(401, 'Nome utente o password errati.');
          }
        } finally {
          activeLogins--;
        }

        const previousToken = sessionToken(request);
        if (previousToken) deleteSession.run(previousToken);
        const token = randomBytes(32).toString('hex');
        deleteExpired.run(now);
        addSession.run(fingerprint(token), credentials.username, user.version, now + sessionSeconds);
        response.setHeader('Set-Cookie', sessionCookie(token, sessionSeconds));
        return json(response, 200, { username: credentials.username });
      }

      const token = sessionToken(request);
      if (path === '/api/session' && request.method === 'DELETE') {
        await readJson(request, 128);
        if (token) deleteSession.run(token);
        response.setHeader('Set-Cookie', sessionCookie('', 0));
        return json(response, 200, {});
      }

      const session = token && getSession.get(token, now);
      if (!session || users.get(session.username)?.version !== session.version) {
        throw new RequestError(401, 'Accedi per aprire la libreria.');
      }
      if (path === '/api/library' && request.method === 'GET') {
        const snapshot = librarySnapshot();
        const etag = `"${snapshot.revision}"`;
        response.setHeader('ETag', etag);
        if (request.headers['if-none-match'] === etag) {
          response.writeHead(304, { 'Cache-Control': 'no-store' });
          return response.end();
        }
        return json(response, 200, snapshot);
      }
      if (path === '/api/library' && request.method === 'PUT') {
        const data = await readJson(request, 8 * 1024 * 1024);
        if (!object(data) || !Number.isSafeInteger(data.revision) || data.revision < 0 || !validStore(data.store)) {
          throw new RequestError(400, 'I dati della libreria non sono validi.');
        }
        if (getSession.get(token, Math.floor(Date.now() / 1000))?.version !== session.version) {
          throw new RequestError(401, 'La sessione è scaduta. Accedi di nuovo.');
        }
        const { shows, spins, watches } = data.store;
        const result = updateLibrary.run(JSON.stringify({ shows, spins, watches }), data.revision);
        return json(response, result.changes === 1 ? 200 : 409, librarySnapshot());
      }
      if (path !== '/api/posters') throw new RequestError(405, 'Metodo non consentito.');
      return false;
    } catch (error) {
      if (error instanceof RequestError) return json(response, error.status, { error: error.message });
      console.error('Errore nella libreria condivisa:', error);
      return json(response, 500, { error: 'Il server non è riuscito a completare la richiesta.' });
    }
  };
}
