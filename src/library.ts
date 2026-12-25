import { useCallback, useEffect, useRef, useState } from 'react';

export type Provider = 'Netflix' | 'Prime Video' | 'Disney+' | 'Apple TV+' | 'HBO Max' | 'Paramount+' | 'Crunchyroll' | 'AnimeSaturn' | 'Altro';
export type Status = 'planned' | 'watching' | 'completed';
export type PosterSource = 'auto' | 'tmdb' | 'anilist';
export type ProviderUrls = Partial<Record<Provider, string>>;
export type Show = { id: string; title: string; weight: number; providers: Provider[]; providerUrls?: ProviderUrls; season: number; episode: number; status: Status; inWheel: boolean; wheelColor?: string; posterUrl?: string; posterSource?: Exclude<PosterSource, 'auto'>; posterPreference?: PosterSource; createdAt: string; updatedAt: string };
export type Spin = { id: string; showId: string; title: string; at: string; watched: boolean; season?: number; episode?: number };
export type Watch = { id: string; showId: string; title: string; season: number; episode: number; previousStatus: Status; at: string; spinId?: string };
export type Store = { shows: Show[]; spins: Spin[]; watches: Watch[] };

type Snapshot = { revision: number; store: Store };
type Connection = 'loading' | 'login' | 'offline' | 'ready';
const KEY = 'serie-roulette-v1';
const emptyStore: Store = { shows: [], spins: [], watches: [] };
const shared = document.querySelector('meta[name="serie-roulette-shared"]') !== null;
const offlineMessage = 'Il server non è raggiungibile. Riprova tra poco.';

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function apiError(response: Response) {
  const data = await response.json().catch(() => null);
  return new ApiError(response.status, data?.error ?? offlineMessage);
}

function request(path: string, method: string, body: unknown) {
  return fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Serie-Roulette': '1' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

function loadLocal(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyStore;
    const saved = JSON.parse(raw) as Partial<Store>;
    return { shows: saved.shows ?? [], spins: saved.spins ?? [], watches: saved.watches ?? [] };
  } catch {
    return emptyStore;
  }
}

export function requireUnchanged(expected: Show, current?: Show): asserts current is Show {
  if (!current || JSON.stringify(expected) !== JSON.stringify(current)) {
    throw new Error('La serie è cambiata nel frattempo. Riapri i dettagli per vedere le modifiche.');
  }
}

export function useLibrary(notify: (message: string) => void) {
  const [store, setStore] = useState(shared ? () => emptyStore : loadLocal);
  const localStore = useRef(store);
  const snapshot = useRef<Snapshot | null>(null);
  const reading = useRef(false);
  const writing = useRef(false);
  const [saving, setSaving] = useState(false);
  const [connection, setConnection] = useState<Connection>(shared ? 'loading' : 'ready');
  const [disconnected, setDisconnected] = useState(false);

  const updateSnapshot = useCallback((data: Snapshot) => {
    snapshot.current = data;
    setStore(data.store);
    setDisconnected(false);
    setConnection('ready');
  }, []);

  const requireLogin = useCallback(() => {
    snapshot.current = null;
    setStore(emptyStore);
    setConnection('login');
  }, []);

  const refresh = useCallback(async () => {
    if (reading.current || writing.current) return;
    reading.current = true;
    const previous = snapshot.current;
    try {
      const response = await fetch('/api/library', {
        headers: previous ? { 'If-None-Match': `"${previous.revision}"` } : {},
        signal: AbortSignal.timeout(8_000),
      });
      if (response.status === 304) {
        setDisconnected(false);
        return;
      }
      if (!response.ok) throw await apiError(response);
      const data = await response.json() as Snapshot;
      if (snapshot.current === previous && !writing.current) updateSnapshot(data);
    } catch (error) {
      if (snapshot.current !== previous || writing.current) return;
      if (error instanceof ApiError && error.status === 401) requireLogin();
      else if (previous) setDisconnected(true);
      else setConnection('offline');
    } finally {
      reading.current = false;
    }
  }, [requireLogin, updateSnapshot]);

  useEffect(() => {
    if (!shared || connection === 'login') return;
    void refresh();
    const timer = window.setInterval(refresh, 5_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [connection, refresh]);

  async function login(username: string, password: string) {
    try {
      const response = await request('/api/session', 'POST', { username, password });
      if (!response.ok) throw await apiError(response);
      setConnection('loading');
    } catch (error) {
      return error instanceof ApiError ? error.message : offlineMessage;
    }
  }

  async function logout() {
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    try {
      const response = await request('/api/session', 'DELETE', {});
      if (!response.ok) throw await apiError(response);
      requireLogin();
    } catch {
      notify('Impossibile uscire. Riprova tra poco.');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  async function save(update: (current: Store) => Store, retry = true) {
    if (writing.current || (shared && !snapshot.current)) return null;
    writing.current = true;
    setSaving(true);
    try {
      if (!shared) {
        const updated = update(localStore.current);
        localStorage.setItem(KEY, JSON.stringify(updated));
        localStore.current = updated;
        setStore(updated);
        return updated;
      }

      let current = snapshot.current!;
      for (let attempt = 0; attempt < 4; attempt++) {
        const updated = update(current.store);
        let response: Response;
        try {
          response = await request('/api/library', 'PUT', { revision: current.revision, store: updated });
        } catch {
          setDisconnected(true);
          throw new Error('Salvataggio da verificare. Controlla la libreria prima di riprovare.');
        }
        if (!response.ok && response.status !== 409) throw await apiError(response);
        current = await response.json() as Snapshot;
        updateSnapshot(current);
        if (response.ok) return current.store;
        if (!retry) throw new Error('La libreria è cambiata. Verifica le modifiche prima di importare il backup.');
      }
      throw new Error('Sono in corso altre modifiche. Riprova tra poco.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) requireLogin();
      notify(error instanceof Error ? error.message : 'Impossibile salvare la modifica.');
      return null;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return { store, shared, connection, disconnected, saving, refresh, login, logout, save };
}
