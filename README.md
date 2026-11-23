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

## Installazione su NixOS

Il repository è un flake: espone il pacchetto `serie-roulette` e il modulo
NixOS `nixosModules.default`. Aggiungi l'input al flake della tua configurazione:

```nix
inputs = {
  nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  serie-roulette = {
    url = "github:drunkdos/Serie-Roulette";
    inputs.nixpkgs.follows = "nixpkgs";
  };
};
```

Importa il modulo nell'host e abilita il servizio. Questo esempio lascia
l'applicazione accessibile solo in locale, sulla porta `3000`:

```nix
{ inputs, ... }:

{
  imports = [ inputs.serie-roulette.nixosModules.default ];

  services.serieRoulette = {
    enable = true;
    port = 3000;
    host = "127.0.0.1";
    environmentFile = "/run/secrets/serie-roulette.env";
  };
}
```

Applica la configurazione con:

```bash
sudo nixos-rebuild switch --flake .#nome-host
```

Il modulo crea e abilita `serie-roulette.service`. Per controllarlo:

```bash
systemctl status serie-roulette
journalctl -u serie-roulette -f
```

### Opzioni del servizio

| Opzione | Predefinito | Uso |
| --- | --- | --- |
| `enable` | `false` | Abilita il servizio systemd. |
| `package` | Pacchetto del flake | Permette di sostituire il pacchetto eseguito. |
| `host` | `"127.0.0.1"` | Indirizzo su cui il server HTTP ascolta. |
| `port` | `3000` | Porta TCP del server HTTP. |
| `openFirewall` | `false` | Apre `port` nel firewall NixOS. |
| `environmentFile` | `null` | File systemd con variabili segrete. |
| `environment` | `{ }` | Variabili non segrete aggiuntive. |

Per esporre direttamente il servizio in LAN, usa `host = "0.0.0.0"` e
`openFirewall = true`. Per un sito pubblico è preferibile mantenere il binding
locale e usare un reverse proxy.

### Poster TMDB e segreti

Il browser richiede i poster a `/api/posters`; il token TMDB viene letto solo
dal servizio e non arriva mai al browser. Conserva il file fuori dal repository
e dal Nix store. Con `sops-nix` o `agenix`, usa il percorso generato in
`/run/secrets/`; in alternativa crea manualmente
`/run/secrets/serie-roulette.env` con permessi stretti:

```ini
TMDB_ACCESS_TOKEN=il_tuo_api_read_access_token
```

Puoi usare anche `TMDB_API_KEY`. Senza una di queste variabili, l'app continua
a funzionare e prova AniList come sorgente per i poster.

### Reverse proxy Caddy

Per pubblicare l'app tramite Caddy, aggiungi alla stessa configurazione NixOS:

```nix
services.caddy = {
  enable = true;
  virtualHosts."serie.example.org".extraConfig = ''
    reverse_proxy 127.0.0.1:3000

    header {
      X-Content-Type-Options nosniff
      X-Frame-Options DENY
      Referrer-Policy strict-origin-when-cross-origin
    }
  '';
};
```

Con un dominio pubblico che risolve verso il server, Caddy gestisce
automaticamente HTTPS. L'endpoint poster applica un limite di 30 richieste al
minuto per IP e una cache in memoria di un'ora. Aggiungi nell'app
l'attribuzione richiesta da TMDB prima della pubblicazione.

## Limiti noti dell'MVP

- I dati sono locali al browser/dispositivo: non esiste ancora sincronizzazione tra amici o accesso tramite link condiviso.
- Il backup JSON consente di trasferire la libreria manualmente.
- I poster vengono recuperati automaticamente da AniList o TMDB; non vengono invece ancora importati altri metadati (trama, numero episodi, ecc.).
- Il passaggio alla stagione successiva va corretto manualmente: il numero di episodi per stagione non è noto all'app.
- L'avanzamento dell'episodio presume che il prossimo episodio sia quello successivo in ordine numerico. Speciali, episodi saltati e stagioni antologiche richiedono modifica manuale.

## Dati

La versione MVP usa `localStorage` per ridurre le dipendenze e mantenere semplice il primo rilascio. Per una futura versione multiutente, migrare la persistenza su Supabase (database, autenticazione e realtime) e introdurre regole di conflitto per gli aggiornamenti concorrenti.

Nota: lo stato `Completata` è manuale e non rimuove da solo una serie dalla ruota. Per escluderla, disattivare `In ruota` nella relativa scheda.
