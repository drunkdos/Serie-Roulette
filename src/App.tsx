import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CircleHelp, Clapperboard, Clock3, Download, ExternalLink, Film, History, List, LoaderCircle, LogOut, Plus, RotateCcw, Search, Settings2, Shuffle, Trash2, Upload, X } from 'lucide-react';
import Login from './Login';
import { requireUnchanged, useLibrary, type PosterSource, type Provider, type ProviderUrls, type Show, type Spin, type Status, type Store, type Watch } from './library';

type Poster = { url: string; source: Exclude<PosterSource, 'auto'> };

const SPIN_DURATION_MS = 9_200;
const wheelSoundUrl = new URL('../effect.mp3', import.meta.url).href;
const wheelColors = ['#6e55d9','#dd6b50','#2f9b91','#cf9a46','#5478ba','#b95f9d','#568fbd','#739f45','#d66f35'];
const providers: Provider[] = ['Netflix', 'Prime Video', 'Disney+', 'Apple TV+', 'HBO Max', 'Paramount+', 'Crunchyroll', 'AnimeSaturn', 'Altro'];
const providerClass: Record<Provider, string> = { 'Netflix':'netflix', 'Prime Video':'prime', 'Disney+':'disney', 'Apple TV+':'apple', 'HBO Max':'hbo', 'Paramount+':'paramount', 'Crunchyroll':'crunchy', 'AnimeSaturn':'animesaturn', 'Altro':'other' };
const providerMark: Record<Provider, string> = { 'Netflix':'N', 'Prime Video':'›', 'Disney+':'D+', 'Apple TV+':'tv', 'HBO Max':'HBO', 'Paramount+':'P+', 'Crunchyroll':'◉', 'AnimeSaturn':'AS', 'Altro':'+' };
function ProviderBadge({ provider }: { provider: Provider }) { return <span className={`provider-chip ${providerClass[provider]}`}><b className="provider-mark">{providerMark[provider]}</b>{provider}</span>; }
const uid = () => crypto.randomUUID();
const dateLabel = (iso: string) => new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
async function findPoster(title: string, preference: PosterSource): Promise<Poster | null> {
  try {
    const endpoint = new URL('/api/posters', window.location.origin);
    endpoint.searchParams.set('title', title);
    endpoint.searchParams.set('source', preference);
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return null;
    const data = await response.json() as { poster?: Poster | null };
    return data.poster ?? null;
  } catch { return null; }
}

function weightedPick(shows: Show[]) {
  const total = shows.reduce((sum, show) => sum + show.weight, 0);
  let cursor = Math.random() * total;
  for (const show of shows) { cursor -= show.weight; if (cursor < 0) return show; }
  return shows[shows.length - 1];
}
function episodeUrl(show: Show, provider: Provider) {
  const raw = show.providerUrls?.[provider]?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (provider === 'AnimeSaturn') {
      const basePath = url.pathname.replace(/\/ep-\d+\/?$/, '').replace(/\/+$/, '');
      url.pathname = `${basePath}/ep-${show.episode}`;
      url.search = '';
      url.hash = '';
    }
    return url.href;
  } catch { return null; }
}
function App() {
  const [notice, setNotice] = useState('');
  const { store, shared, connection, disconnected, saving, refresh, login, logout, save } = useLibrary(setNotice);
  const [tab, setTab] = useState<'wheel'|'library'|'history'>('wheel');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Show | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [spinResult, setSpinResult] = useState<{ show: Show; spinId: string } | null>(null);
  const [spinShows, setSpinShows] = useState<Show[] | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [filter, setFilter] = useState<'all'|'planned'|'watching'|'completed'>('all');
  const [form, setForm] = useState({ title:'', weight:3, providers:[] as Provider[], providerUrls:{} as ProviderUrls, season:1, episode:1, status:'planned' as Status, inWheel:true, wheelColor:'', posterSource:'auto' as PosterSource });
  const fileRef = useRef<HTMLInputElement>(null);
  const spinAudioRef = useRef<HTMLAudioElement>(null);
  const spinTimer = useRef<number | undefined>(undefined);

  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 5000); return () => window.clearTimeout(timer); }, [notice]);

  useEffect(() => {
    if (connection !== 'login') return;
    window.clearTimeout(spinTimer.current);
    setSpinShows(null);
    setSpinResult(null);
    setFormOpen(false);
    setBulkOpen(false);
  }, [connection]);
  useEffect(() => () => window.clearTimeout(spinTimer.current), []);

  const wheelShows = useMemo(() => store.shows.filter(s => s.inWheel), [store.shows]);
  const eligible = spinShows ?? wheelShows;
  const spinning = spinShows !== null;
  const result = spinResult?.show;
  const busy = preparing || saving || spinning;
  const filteredShows = useMemo(() => store.shows.filter(s => (filter === 'all' || s.status === filter) && s.title.toLowerCase().includes(query.toLowerCase())), [store.shows, filter, query]);
  const totalWeight = eligible.reduce((n, s) => n + s.weight, 0);
  const watchedCount = store.watches.length;
  const resultLinks = result ? result.providers.flatMap(provider => {
    const href = episodeUrl(result, provider);
    return href ? [{ provider, href }] : [];
  }) : [];


  function resetForm(show?: Show) {
    setEditing(show ?? null);
    setForm(show ? { title:show.title, weight:show.weight, providers:show.providers, providerUrls:show.providerUrls ?? {}, season:show.season, episode:show.episode, status:show.status, inWheel:show.inWheel, wheelColor:show.wheelColor ?? '', posterSource:show.posterPreference ?? show.posterSource ?? 'auto' } : { title:'', weight:3, providers:[], providerUrls:{}, season:1, episode:1, status:'planned', inWheel:true, wheelColor:'', posterSource:'auto' });
    setFormOpen(true);
  }
  async function saveShow(e: React.FormEvent) {
    e.preventDefault(); const title = form.title.trim(); if (!title || busy) return;
    const now = new Date().toISOString();
    const { posterSource, providerUrls, ...showForm } = form;
    const savedProviderUrls = Object.fromEntries(form.providers.flatMap(provider => {
      const url = providerUrls[provider]?.trim();
      return url ? [[provider, url]] : [];
    })) as ProviderUrls;
    const invalidProviderUrl = Object.values(savedProviderUrls).some(value => {
      try { const url = new URL(value); return !['http:', 'https:'].includes(url.protocol); } catch { return true; }
    });
    if (invalidProviderUrl) { setNotice('Inserisci un URL valido che inizi con http:// o https://.'); return; }
    setPreparing(true);
    try {
      const shouldFetchPoster = !editing || editing.title !== title || editing.posterPreference !== posterSource || !editing.posterUrl;
      const poster = shouldFetchPoster ? await findPoster(title, posterSource) : null;
      const changes = {
        ...showForm, providerUrls:savedProviderUrls, title, posterPreference:posterSource,
        ...(poster ? { posterUrl:poster.url, posterSource:poster.source } : {}),
        weight:Math.min(10, Math.max(1, Number(form.weight) || 1)),
        season:Math.max(1, Math.trunc(form.season) || 1),
        episode:Math.max(1, Math.trunc(form.episode) || 1),
        updatedAt:now,
      };
      const id = editing?.id ?? uid();
      const saved = await save(current => {
        if (!editing) {
          return { ...current, shows:[{ id, createdAt:now, ...changes }, ...current.shows] };
        }
        requireUnchanged(editing, current.shows.find(show => show.id === id));
        return { ...current, shows:current.shows.map(show => show.id === id ? { ...show, ...changes } : show) };
      });
      if (saved) {
        setFormOpen(false);
        setNotice(editing ? 'Serie aggiornata.' : 'Serie aggiunta alla libreria.');
      }
    } finally {
      setPreparing(false);
    }
  }
  function removeShow(show: Show) {
    if (!confirm('Eliminare questa serie e i suoi riferimenti dallo storico?')) return;
    void save(current => {
      requireUnchanged(show, current.shows.find(item => item.id === show.id));
      return {
        shows:current.shows.filter(item => item.id !== show.id),
        spins:current.spins.filter(item => item.showId !== show.id),
        watches:current.watches.filter(item => item.showId !== show.id),
      };
    });
  }
  function toggleWheel(show: Show, inWheel: boolean) {
    const updatedAt = new Date().toISOString();
    void save(current => {
      requireUnchanged(show, current.shows.find(item => item.id === show.id));
      return { ...current, shows:current.shows.map(item => item.id === show.id ? { ...item, inWheel, updatedAt } : item) };
    });
  }
  function spin() {
    if (busy || !eligible.length) return;
    const picked = weightedPick(eligible);
    const before = eligible.slice(0, eligible.findIndex(s => s.id === picked.id)).reduce((n, s) => n + s.weight, 0);
    const centerAngle = -90 + (before + picked.weight / 2) / totalWeight * 360;
    const current = rotation % 360;
    const alignment = ((-centerAngle - current) % 360 + 360) % 360;
    const target = rotation + 360 * (5 + Math.floor(Math.random()*3)) + alignment;
    const audio = spinAudioRef.current;
    if (audio) { audio.pause(); audio.currentTime=0; audio.volume=.55; void audio.play().catch(()=>{}); }
    setSpinShows(eligible);
    setRotation(target);
    spinTimer.current = window.setTimeout(async () => {
      const record: Spin = { id:uid(), showId:picked.id, title:picked.title, at:new Date().toISOString(), watched:false };
      const saved = await save(current => {
        const show = current.shows.find(item => item.id === picked.id);
        if (!show) throw new Error('La serie estratta è stata rimossa dalla libreria.');
        return { ...current, spins:[{ ...record, title:show.title }, ...current.spins] };
      });
      const show = saved?.shows.find(item => item.id === picked.id);
      if (show) setSpinResult({ show, spinId:record.id });
      setSpinShows(null);
    }, SPIN_DURATION_MS);
  }
  async function confirmWatched() {
    if (!spinResult) return;
    const { show, spinId } = spinResult;
    const at = new Date().toISOString();
    const watched: Watch = { id:uid(), spinId, showId:show.id, title:show.title, season:show.season, episode:show.episode, previousStatus:show.status, at };
    const next: Show = { ...show, episode:show.episode + 1, status:show.status === 'planned' ? 'watching' : show.status, updatedAt:at };
    const saved = await save(current => {
      requireUnchanged(show, current.shows.find(item => item.id === show.id));
      const spin = current.spins.find(item => item.id === spinId);
      if (!spin || spin.watched) throw new Error('L’estrazione è stata modificata. Avvia una nuova estrazione.');
      return {
        shows:current.shows.map(item => item.id === show.id ? next : item),
        watches:[watched, ...current.watches],
        spins:current.spins.map(item => item.id === spinId ? { ...item, watched:true, season:show.season, episode:show.episode } : item),
      };
    });
    if (saved) {
      setSpinResult(null);
      setNotice(`Visione registrata · ${show.title} · S${String(show.season).padStart(2,'0')} E${String(show.episode).padStart(2,'0')}`);
    }
  }
  function cancelResult() { setSpinResult(null); setNotice('Estrazione registrata, episodio non confermato.'); }
  async function addBulk() {
    if (busy) return;
    const rows = bulkText.split(/\r?\n/).map(x=>x.trim()).filter(Boolean); const now = new Date().toISOString();
    setPreparing(true);
    try {
      const additions = (await Promise.all(rows.map(async line => { const [title, weightRaw, providerRaw] = line.split('|').map(x=>x.trim()); const selected = (providerRaw ?? '').split(/[+,]/).map(v=>providers.find(x=>x.toLowerCase()===v.trim().toLowerCase())).filter((v): v is Provider=>Boolean(v)); const poster = title ? await findPoster(title, 'auto') : null; return { id:uid(), title, weight:Math.min(10,Math.max(1,Number(weightRaw)||3)), providers:[...new Set(selected)], season:1, episode:1, status:'planned' as Status, inWheel:true, posterPreference:'auto' as PosterSource, ...(poster ? { posterUrl:poster.url, posterSource:poster.source } : {}), createdAt:now, updatedAt:now }; }))).filter(x=>x.title);
      if (await save(current => ({ ...current, shows:[...additions, ...current.shows] }))) {
        setBulkOpen(false);
        setBulkText('');
        setNotice(`${additions.length} serie importate.`);
      }
    } finally {
      setPreparing(false);
    }
  }
  function exportData() {
    const blob = new Blob([JSON.stringify({ version:1, exportedAt:new Date().toISOString(), ...store },null,2)], {type:'application/json'}); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='serie-roulette-backup.json'; a.click(); URL.revokeObjectURL(url);
  }
  async function importData(file?: File) {
    if (!file || busy) return;
    if (fileRef.current) fileRef.current.value = '';
    let imported: Store;
    try {
      const parsed = JSON.parse(await file.text());
      if (!Array.isArray(parsed.shows)) throw new Error('Formato non valido');
      imported = { shows:parsed.shows, spins:Array.isArray(parsed.spins) ? parsed.spins : [], watches:Array.isArray(parsed.watches) ? parsed.watches : [] };
    } catch {
      setNotice('File non valido: impossibile importare il backup.');
      return;
    }
    if (!confirm('Importare il backup? Le serie e lo storico attuali verranno sostituiti.')) return;
    const saved = await save(current => {
      if (current !== store) throw new Error('La libreria è cambiata. Verifica le modifiche prima di importare il backup.');
      return imported;
    }, false);
    if (saved) setNotice('Backup importato.');
  }
  async function undoLastWatch() {
    const last = store.watches[0];
    if (!last || !confirm(`Annullare la conferma di ${last.title} · S${last.season} E${last.episode}?`)) return;
    const updatedAt = new Date().toISOString();
    const saved = await save(current => {
      if (current.watches[0]?.id !== last.id) throw new Error('Lo storico è cambiato. Controlla l’ultima conferma.');
      const show = current.shows.find(item => item.id === last.showId);
      const confirmedStatus = last.previousStatus === 'planned' ? 'watching' : last.previousStatus;
      if (show && (show.season !== last.season || show.episode !== last.episode + 1 || show.status !== confirmedStatus)) {
        throw new Error('Il progresso della serie è stato modificato dopo la conferma.');
      }
      const spinId = last.spinId ?? current.spins.find(item => item.showId === last.showId && item.watched
        && item.season === last.season && item.episode === last.episode)?.id;
      return {
        shows:current.shows.map(item => item.id === last.showId ? { ...item, episode:last.episode, status:last.previousStatus, updatedAt } : item),
        watches:current.watches.slice(1),
        spins:current.spins.map(item => item.id === spinId ? { ...item, watched:false } : item),
      };
    });
    if (saved) setNotice('Ultima conferma annullata.');
  }

  if (connection === 'login') return <Login login={login}/>;
  if (connection !== 'ready') return <main className="login-page"><section className="modal">
    <h1>Libreria condivisa</h1>
    <p role="status">{connection === 'offline' ? 'Impossibile raggiungere il server.' : 'Caricamento in corso…'}</p>
    {connection === 'offline' && <button className="primary-button" onClick={refresh}>Riprova</button>}
  </section></main>;

  return <div className="app-shell">
    <audio ref={spinAudioRef} src={wheelSoundUrl} preload="auto"/>
    <input ref={fileRef} type="file" accept="application/json" hidden onChange={e=>importData(e.target.files?.[0])}/>
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Clapperboard size={21}/></div><div><strong>serie<span>roulette</span></strong><small>Preparatevi a scorreggiare.</small></div></div>
      <div className="side-label">WORKSPACE</div>
      <nav>
        <button className={tab==='wheel'?'nav-item active':'nav-item'} onClick={()=>setTab('wheel')}><Shuffle size={17}/> Randomizer <span className="nav-dot"/></button>
        <button className={tab==='library'?'nav-item active':'nav-item'} onClick={()=>setTab('library')}><List size={17}/> Libreria <span className="nav-count">{store.shows.length}</span></button>
        <button className={tab==='history'?'nav-item active':'nav-item'} onClick={()=>setTab('history')}><History size={17}/> Storico</button>
      </nav>
      <div className="sidebar-bottom"><div className="local-card"><div className="local-status"><span/> {shared ? 'LIBRERIA CONDIVISA' : 'SALVATAGGIO LOCALE'}</div><p>{shared ? 'I dati sono salvati sul server.' : 'I dati restano in questo browser.'}</p><button onClick={exportData}><Download size={14}/> Esporta backup</button><button disabled={busy} onClick={()=>fileRef.current?.click()}><Upload size={14}/> Importa backup</button></div><div className="version">SERIE ROULETTE <span>v0.1 MVP</span></div></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div className="breadcrumb">IL VOSTRO SPAZIO <span>/</span> {tab==='wheel'?'RANDOMIZER':tab==='library'?'LIBRERIA':'STORICO'}</div><div className="top-actions"><div className="avatar-stack"><span>A</span><span>+</span></div><span className="friends-label">WATCH PARTY</span><button className="icon-button" title="Esporta backup" aria-label="Esporta backup" onClick={exportData}><Download size={17}/></button><button className="icon-button mobile-import" title="Importa backup" aria-label="Importa backup" disabled={busy} onClick={()=>fileRef.current?.click()}><Upload size={17}/></button>{shared && <button className="icon-button" title="Esci" aria-label="Esci" disabled={busy} onClick={logout}><LogOut size={17}/></button>}</div></header>
      {disconnected && <div className="connection-warning" role="status">Connessione interrotta. I dati mostrati potrebbero non essere aggiornati.</div>}
      {tab==='wheel' && <section className="page wheel-page">
        <div className="wheel-layout">
          <div className="wheel-panel"><div className="wheel-caption"><span><span className="live-dot"/> RUOTA DELLA FORTUNA</span><span className="weight-caption">PESI ATTIVI: {totalWeight}</span></div>
            <div className="spin-action"><button className="spin-button" onClick={spin} disabled={busy || !eligible.length}><span>{spinning?<LoaderCircle className="spin-icon" size={19}/>:<Shuffle size={19}/>}</span>{spinning?'LA RUOTA GIRA…':'GIRA LA RUOTA'}</button><small>{eligible.length} {eligible.length===1?'SERIE DISPONIBILE':'SERIE DISPONIBILI'} · ESTRAZIONE PONDERATA</small></div>
            <div className="wheel-stage"><div className="wheel-pointer"/><div className={'wheel-disc '+(spinning?'spinning':'')} style={{transform:`rotate(${rotation}deg)`}}>{eligible.length ? <svg viewBox="0 0 400 400" className="wheel-svg">{(() => { let a=-90; return eligible.map((s,i)=>{ const sweep=s.weight/totalWeight*360; const start=a; a+=sweep; const rad=(v:number)=>v*Math.PI/180; const x1=200+190*Math.cos(rad(start)),y1=200+190*Math.sin(rad(start)),x2=200+190*Math.cos(rad(a)),y2=200+190*Math.sin(rad(a)); const large=sweep>180?1:0; const mid=start+sweep/2; const slicePath=`M 200 200 L ${x1} ${y1} A 190 190 0 ${large} 1 ${x2} ${y2} Z`; const label=s.title.length>22?s.title.slice(0,20)+'…':s.title; const fontSize=Math.max(7,Math.min(10.5,sweep*1.4)); return <g key={s.id}><path d={slicePath} fill={s.wheelColor || wheelColors[i%wheelColors.length]} stroke="#171621" strokeWidth="2"/><text x="328" y="200" transform={`rotate(${mid} 200 200)`} textAnchor="middle" dominantBaseline="middle" fill="white" fontSize={fontSize} fontWeight="700">{label}</text></g>; }); })()}</svg> : <div className="empty-wheel"><Film size={34}/><span>La ruota è vuota</span><small>Aggiungi qualche serie per iniziare</small></div>}</div><div className="wheel-hub"><span>LET'S</span><strong>WATCH</strong><small>✦ TOGETHER ✦</small></div></div>
          </div>
          <div className="side-panel"><div className="panel-head"><div><div className="eyebrow">IN GARA</div><h2>Le candidate <span>{eligible.length}</span></h2></div><button className="text-button" onClick={()=>setTab('library')}>Vedi tutte <span>→</span></button></div>
            {eligible.length ? <div className="candidate-list">{eligible.slice(0,10).map((s,i)=><div className="candidate" key={s.id}><div className="candidate-mark" style={{background:s.wheelColor || wheelColors[i%wheelColors.length]}}>{s.title.slice(0,1).toUpperCase()}</div><div className="candidate-info"><strong>{s.title}</strong><small>{s.providers.length?s.providers.join(' · '):'Provider non specificato'}</small></div><div className="candidate-weight"><strong>{s.weight}</strong><small>PESO</small></div></div>)}</div> : <div className="empty-list"><Film size={22}/><strong>Nessuna candidata</strong><span>Aggiungi una serie o riattivala nella libreria.</span></div>}
            <div className="quick-stats"><div><strong>{store.shows.length}</strong><span>SERIE TOTALI</span></div><div><strong>{watchedCount}</strong><span>EPISODI CONFERMATI</span></div></div>
          </div>
        </div>
        <div className="bottom-note"><CircleHelp size={15}/> L'estrazione non aggiorna il progresso: sarete voi a confermare se avete guardato l'episodio.</div>
      </section>}
      {tab==='library' && <section className="page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> IL VOSTRO CATALOGO</div><h1>La vostra <em>libreria</em></h1><p>Serie, piattaforme e progressi: tutto in un unico posto.</p></div><div className="heading-actions"><button className="secondary-button" disabled={busy} onClick={()=>setBulkOpen(true)}><Upload size={16}/> Importa elenco</button><button className="primary-button" disabled={busy} onClick={()=>resetForm()}><Plus size={17}/> Aggiungi serie</button></div></div>
        <div className="library-toolbar"><div className="search-box"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cerca una serie..."/></div><div className="filter-tabs">{(['all','planned','watching','completed'] as const).map(f=><button key={f} className={filter===f?'selected':''} onClick={()=>setFilter(f)}>{f==='all'?'Tutte':f==='planned'?'Da iniziare':f==='watching'?'In visione':'Completate'}</button>)}</div></div>
        {filteredShows.length ? <div className="show-grid">{filteredShows.map(s=><article className="show-card" key={s.id}><div className="show-card-top"><div className="show-cover">{s.posterUrl && <img src={s.posterUrl} alt={`Poster di ${s.title}`} onError={e=>{e.currentTarget.style.display='none'}}/>}<div className="show-cover-fallback"><span>{s.title.slice(0,1).toUpperCase()}</span><small>{s.title.split(' ').slice(0,2).join(' ').toUpperCase()}</small></div></div><div className="show-card-menu"><button className="icon-button" title="Modifica" disabled={busy} onClick={()=>resetForm(s)}><Settings2 size={16}/></button><button className="icon-button danger" title="Elimina" disabled={busy} onClick={()=>removeShow(s)}><Trash2 size={16}/></button></div></div><div className="show-card-body"><div className="show-title-row"><h3>{s.title}</h3><span className={'status-badge '+s.status}>{s.status==='planned'?'DA INIZIARE':s.status==='watching'?'IN VISIONE':'COMPLETATA'}</span></div><div className="provider-row">{s.providers.length?s.providers.map(p=><ProviderBadge provider={p} key={p}/>):<span className="muted">Nessun provider</span>}</div><div className="progress-row"><div><span>PROGRESSO</span><strong>S{String(s.season).padStart(2,'0')} <b>E{String(s.episode).padStart(2,'0')}</b></strong></div><div className="weight-pill">PESO <b>{s.weight}</b></div></div><div className="card-footer"><button className="small-action" disabled={busy} onClick={()=>resetForm(s)}>Modifica dettagli</button><label className="wheel-toggle"><input type="checkbox" checked={s.inWheel} disabled={busy} onChange={e=>toggleWheel(s, e.target.checked)}/> In ruota</label></div></div></article>)}</div> : <div className="empty-library"><Film size={35}/><h3>La libreria è ancora vuota</h3><p>Aggiungi la prima serie oppure importa un elenco già pronto.</p><button className="primary-button" disabled={busy} onClick={()=>resetForm()}><Plus size={16}/> Aggiungi serie</button></div>}
      </section>}
      {tab==='history' && <section className="page"><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> MEMORIA DELLE WATCH NIGHT</div><h1>Lo <em>storico</em></h1><p>Estrazioni e episodi che avete confermato di aver guardato.</p></div><button className="secondary-button" onClick={undoLastWatch} disabled={busy || !store.watches.length}><RotateCcw size={16}/> Annulla ultima conferma</button></div>
        <div className="history-stats"><div><span>EPISODI CONFERMATI</span><strong>{store.watches.length}</strong></div><div><span>ESTRAZIONI TOTALI</span><strong>{store.spins.length}</strong></div><div><span>NON CONFERMATE</span><strong>{store.spins.filter(s=>!s.watched).length}</strong></div></div>
        <div className="history-columns"><div className="history-section"><div className="section-title"><h2><Check size={17}/> Episodi guardati</h2><span>{store.watches.length}</span></div>{store.watches.length?store.watches.map(w=><div className="history-row" key={w.id}><div className="history-icon watched"><Check size={16}/></div><div className="history-info"><strong>{w.title}</strong><small>Stagione {w.season} · Episodio {w.episode}</small></div><time>{dateLabel(w.at)}</time></div>):<div className="history-empty">Non avete ancora confermato episodi.</div>}</div>
          <div className="history-section"><div className="section-title"><h2><Shuffle size={17}/> Estrazioni</h2><span>{store.spins.length}</span></div>{store.spins.length?store.spins.map(w=><div className="history-row" key={w.id}><div className={'history-icon '+(w.watched?'watched':'pending')}>{w.watched?<Check size={16}/>:<Clock3 size={16}/>}</div><div className="history-info"><strong>{w.title}</strong><small>{w.watched?`Confermata · S${w.season} E${w.episode}`:'Estratta · non confermata'}</small></div><time>{dateLabel(w.at)}</time></div>):<div className="history-empty">Nessuna estrazione effettuata.</div>}</div></div>
      </section>}
      <footer className="page-footer"><span>FATTO PER LE VOSTRE WATCH NIGHT</span><span>UN EPISODIO ALLA VOLTA <b>✦</b> · <a href="https://www.youtube.com/watch?v=cQeUxDg-dE0" target="_blank" rel="noreferrer">SFX Brand Name Audio</a></span></footer>
    </main>

    {formOpen && (
      <div className="modal-backdrop" onMouseDown={event=>{if(!busy && event.target===event.currentTarget)setFormOpen(false)}}>
        <form className="modal provider-links-modal" onSubmit={saveShow}>
          <div className="modal-heading"><div><div className="eyebrow">LIBRERIA</div><h2>{editing ? 'Modifica serie' : 'Aggiungi una serie'}</h2></div><button type="button" className="icon-button" disabled={busy} onClick={()=>setFormOpen(false)}><X size={19}/></button></div>
          <label className="field-label">NOME SERIE<input autoFocus required value={form.title} onChange={event=>setForm(current=>({...current,title:event.target.value}))} placeholder="Es. Breaking Bad"/></label>
          <div className="field-grid">
            <label className="field-label">PESO <span className="field-hint">1–10</span><input type="number" min="1" max="10" value={form.weight} onChange={event=>setForm(current=>({...current,weight:Number(event.target.value)}))}/></label>
            <label className="field-label">STATO<select value={form.status} onChange={event=>setForm(current=>({...current,status:event.target.value as Status}))}><option value="planned">Da iniziare</option><option value="watching">In visione</option><option value="completed">Completata</option></select></label>
          </div>
          <div className="field-label">COLORE SPICCHIO <span className="field-hint">Se non scegli un colore, verrà assegnato automaticamente.</span>
            <div className="wheel-color-field">
              <input className="wheel-color-input" type="color" value={form.wheelColor || '#6e55d9'} onChange={event=>setForm(current=>({...current,wheelColor:event.target.value}))} aria-label="Scegli un colore personalizzato"/>
              <span>{form.wheelColor ? form.wheelColor.toUpperCase() : 'Automatico'}</span>
              {form.wheelColor && <button type="button" className="text-button" onClick={()=>setForm(current=>({...current,wheelColor:''}))}>Ripristina automatico</button>}
            </div>
          </div>
          <label className="field-label">CATALOGO POSTER <span className="field-hint">Anime usa AniList; le serie TV usano TMDB.</span><select value={form.posterSource} onChange={event=>setForm(current=>({...current,posterSource:event.target.value as PosterSource}))}><option value="auto">Automatico (prima TMDB, poi AniList)</option><option value="anilist">Anime — AniList</option><option value="tmdb">Serie TV — TMDB</option></select></label>
          <div className="field-label">PROVIDER <span className="field-hint">Puoi selezionarne più di uno</span></div>
          <div className="provider-select">{providers.map(provider=><label key={provider} className={form.providers.includes(provider)?'provider-option checked':'provider-option'}><input type="checkbox" checked={form.providers.includes(provider)} onChange={event=>setForm(current=>({...current,providers:event.target.checked?[...current.providers,provider]:current.providers.filter(item=>item!==provider)}))}/><span className={'provider-dot '+providerClass[provider]}/>{provider}</label>)}</div>
          {form.providers.length > 0 && <div className="provider-link-fields">
            <div className="field-label">LINK DELLA SERIE <span className="field-hint">Opzionali: verranno mostrati dopo l’estrazione.</span></div>
            {form.providers.map(provider=><label className="field-label" key={provider}>{provider}{provider==='AnimeSaturn' && <span className="field-hint">Inserisci il link base: verrà completato automaticamente con <code>/ep-{form.episode}</code>.</span>}<input type="url" value={form.providerUrls[provider] ?? ''} onChange={event=>setForm(current=>({...current,providerUrls:{...current.providerUrls,[provider]:event.target.value}}))} placeholder={provider==='AnimeSaturn'?'https://www.animesaturn.tv/.../nome-serie':'https://www.provider.example/serie'}/></label>)}
          </div>}
          <div className="field-label">PROGRESSO ATTUALE</div>
          <div className="field-grid"><label className="field-label">STAGIONE<input type="number" min="1" value={form.season} onChange={event=>setForm(current=>({...current,season:Number(event.target.value)}))}/></label><label className="field-label">PROSSIMO EPISODIO<input type="number" min="1" value={form.episode} onChange={event=>setForm(current=>({...current,episode:Number(event.target.value)}))}/></label></div>
          <label className="check-field"><input type="checkbox" checked={form.inWheel} onChange={event=>setForm(current=>({...current,inWheel:event.target.checked}))}/> Includi questa serie nella ruota</label>
          <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={()=>setFormOpen(false)}>Annulla</button><button className="primary-button" type="submit" disabled={busy}><Check size={16}/> {busy ? 'Salvataggio…' : editing ? 'Salva modifiche' : 'Aggiungi alla libreria'}</button></div>
        </form>
      </div>
    )}
    {bulkOpen && <div className="modal-backdrop" onMouseDown={e=>{if(!busy && e.target===e.currentTarget)setBulkOpen(false)}}><div className="modal"><div className="modal-heading"><div><div className="eyebrow">IMPORTAZIONE RAPIDA</div><h2>Incolla il vostro elenco</h2></div><button className="icon-button" disabled={busy} onClick={()=>setBulkOpen(false)}><X size={19}/></button></div><p className="modal-copy">Una serie per riga. Formato facoltativo: <code>Nome | peso | provider</code></p><textarea className="bulk-textarea" rows={7} value={bulkText} onChange={e=>setBulkText(e.target.value)} placeholder={'Breaking Bad | 5 | Netflix\nDark | 3 | Netflix\nThe Office | 2 | Prime Video\nArcane'}/><div className="import-tip">Se ometti peso o provider, useremo peso 3 e nessun provider. I provider devono corrispondere ai nomi disponibili.</div><div className="modal-actions"><button className="secondary-button" disabled={busy} onClick={()=>setBulkOpen(false)}>Annulla</button><button className="primary-button" onClick={addBulk} disabled={busy || !bulkText.trim()}><Upload size={16}/> Importa serie</button></div></div></div>}
    {result && <div className="modal-backdrop result-backdrop"><div className="result-modal"><button className="result-close icon-button" disabled={busy} onClick={cancelResult}><X size={19}/></button><div className="result-confetti">✦ &nbsp; ✧ &nbsp; ✦</div><div className="eyebrow">LA RUOTA HA DECISO</div><h2>È il momento di…</h2><div className="winner-name">{result.title}</div><div className="winner-providers">{result.providers.length?result.providers.map(p=><ProviderBadge provider={p} key={p}/>):<span className="muted">Provider non specificato</span>}</div><div className="next-episode"><span>PROSSIMO EPISODIO</span><strong>S{String(result.season).padStart(2,'0')} <b>E{String(result.episode).padStart(2,'0')}</b></strong></div>{result.providers.length > 0 && <div className="episode-links">{resultLinks.map(({ provider, href })=><button key={provider} className="secondary-button" onClick={()=>window.open(href, '_blank', 'noopener,noreferrer')}><ExternalLink size={15}/> Guarda su {provider}</button>)}{!resultLinks.length && <span className="muted">Aggiungi il link del provider modificando questa serie nella libreria.</span>}</div>}<p className="result-question">Guardate questo episodio adesso?</p><div className="result-actions"><button className="secondary-button" disabled={busy} onClick={cancelResult}>Non questa volta</button><button className="primary-button" disabled={busy} onClick={confirmWatched}><Check size={17}/> Sì, l'abbiamo guardato</button></div><small className="result-footnote">Il progresso avanza solo dopo la vostra conferma.</small></div></div>}
    {notice && <div className="toast" role="status"><Check size={16}/>{notice}</div>}
  </div>;
}
export default App;
