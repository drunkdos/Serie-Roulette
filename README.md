# Serie Roulette — MVP 0.1

Web app React + TypeScript per scegliere casualmente una serie TV con probabilità ponderata e tenere traccia degli episodi guardati.

## Funzionalità incluse

- Libreria con inserimento, modifica ed eliminazione delle serie.
- Peso da 1 a 10 e sorteggio ponderato.
- Ruota SVG con segmenti proporzionali ai pesi e animazione.
- Conferma esplicita dopo l'estrazione: solo allora il prossimo episodio avanza.
- Stagione ed episodio modificabili manualmente.
- Provider multipli per serie.
- Stati: da iniziare, in visione, completata (stato completato manuale).
- Inclusione/esclusione manuale dalla ruota.
- Importazione multipla da testo, una serie per riga: `Titolo | peso | provider1, provider2`.
- Storico di estrazioni ed episodi confermati; annullamento dell'ultima conferma.
- Backup e ripristino JSON.
- Persistenza locale nel browser.

## Avvio

Richiede Node.js 20.19+ o 22.12+.

```bash
npm install
npm run dev
```

Apri l'indirizzo locale mostrato da Vite.

Per generare la build di produzione:

```bash
npm run build
npm run preview
```

## NixOS (flake)

Il repository espone un pacchetto e un modulo NixOS, entrambi senza dipendenze
da GitHub oltre a `nixpkgs`. Nel flake della propria configurazione NixOS è
sufficiente aggiungere questo input locale (adatta il percorso):

```nix
inputs.serie-roulette.url = "path:/home/drunk/serie-roulette-mvp";
```

Poi importa il modulo nella configurazione dell'host:

```nix
modules = [
  inputs.serie-roulette.nixosModules.default
  ./configuration.nix
];
```

E abilita il servizio. Per impostazione predefinita ascolta solo su
`127.0.0.1:3000`, quindi è adatto a un reverse proxy locale:

```nix
services.serieRoulette = {
  enable = true;
  port = 3000;
  host = "127.0.0.1";
  environmentFile = "/run/secrets/serie-roulette.env";
};
```

Per esporlo direttamente nella rete locale, imposta `host = "0.0.0.0"` e
`openFirewall = true`. Le opzioni disponibili sono `enable`, `package`, `host`,
`port`, `openFirewall`, `environmentFile` ed `environment`.

Il file segreto deve rimanere fuori dal repository e dal Nix store; con
`sops-nix` o `agenix` usare il percorso generato sotto `/run/secrets/`:

```ini
TMDB_ACCESS_TOKEN=il_tuo_api_read_access_token
```


## Poster automatici e pubblicazione con Caddy

La ricerca dei poster passa dal server Node in `server.mjs`: il browser chiama solo `/api/posters` e non riceve mai la chiave TMDB. Copia `server.env.example` in un file non tracciato, per esempio `/etc/serie-roulette.env`, e imposta il token:

```bash
TMDB_ACCESS_TOKEN=il_tuo_api_read_access_token
PORT=3000
```

Costruisci e avvia l'app:

```bash
npm run build
set -a; . /etc/serie-roulette.env; set +a
npm start
```

Configura Caddy sullo stesso host affinché inoltri le richieste all'app (sostituisci il dominio):

```caddyfile
serie.tuo-dominio.no-ip.org {
    reverse_proxy 127.0.0.1:3000

    header {
        X-Content-Type-Options nosniff
        X-Frame-Options DENY
        Referrer-Policy strict-origin-when-cross-origin
    }
}
```

Per mantenerla attiva al riavvio, copia `deploy/serie-roulette.service` in `/etc/systemd/system/`, adattando se necessario il percorso `/opt/serie-roulette`, quindi esegui:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now serie-roulette
```

Il processo Node ascolta solo su `127.0.0.1`, quindi non è esposto direttamente a Internet. L'endpoint poster applica limiti basilari di 30 richieste/minuto per IP e una cache in memoria di un'ora. Aggiungi nell'app l'attribuzione richiesta da TMDB prima della pubblicazione.

## Limiti noti dell'MVP

- I dati sono locali al browser/dispositivo: non esiste ancora sincronizzazione tra amici o accesso tramite link condiviso.
- Il backup JSON consente di trasferire la libreria manualmente.
- I poster vengono recuperati automaticamente da AniList o TMDB; non vengono invece ancora importati altri metadati (trama, numero episodi, ecc.).
- Il passaggio alla stagione successiva va corretto manualmente: il numero di episodi per stagione non è noto all'app.
- L'avanzamento dell'episodio presume che il prossimo episodio sia quello successivo in ordine numerico. Speciali, episodi saltati e stagioni antologiche richiedono modifica manuale.

## Dati

La versione MVP usa `localStorage` per ridurre le dipendenze e mantenere semplice il primo rilascio. Per una futura versione multiutente, migrare la persistenza su Supabase (database, autenticazione e realtime) e introdurre regole di conflitto per gli aggiornamenti concorrenti.

Nota: lo stato `Completata` è manuale e non rimuove da solo una serie dalla ruota. Per escluderla, disattivare `In ruota` nella relativa scheda.
