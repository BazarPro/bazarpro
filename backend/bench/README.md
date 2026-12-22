# Lasttests

k6-Szenarien gegen ein laufendes Backend, so wie die App es benutzt: Abfragen über HTTP,
Live-Updates über `/api/ws`. Wie `src/lib/api/client.ts` lädt eine geänderte Abfrage nach
bis zu 300 ms und höchstens einmal pro Sekunde neu; ändert sich das im Client, hier mit.

| Skript          | Was passiert                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `browse.js`     | Lesekapazität: Besucher laden die öffentliche Eventseite ohne Pause (`VUS`, `DURATION`)                                                                                                                                                                                  |
| `firstvisit.js` | Erstaufruf: `RATE` neue Besucher pro Sekunde laden Seite, Skript und Styles über eine neue Verbindung, wie ein Browser ohne Cache (`DURATION`)                                                                                                                           |
| `bazaar.js`     | Basartag: `CASHIERS` Kassen scannen, verkaufen und stornieren (damit der Artikel verkaufbar bleibt), dazu `VISITORS` Besucher, die die Eventseite `STAY` Sekunden mit Live-Updates offen haben (`DURATION`, `CASH_THINK`), davon der Anteil `SIGNED_IN` (0–1) angemeldet |

**Nie mit den Kassen gegen die Review-Apps oder Produktion:** `prepare.mjs` schaltet die
Mail-Bestätigung ab und macht seine Accounts zu Admins, `bazaar.js` verkauft. Für Messungen
auf dem Produktionsserver gibt es einen eigenen Stack, siehe „Auf dem Produktionsserver“.

## Basartag auf dem Demo-Server

Über GitHub Actions → **Demo-Lasttest** → **Run workflow**. Der Job verwendet das
Environment `demo`, `DEMO_HOST` und `DEMO_SSH_PRIVATE_KEY` des Demo-Deployments.
Der öffentliche SSH-Hostschlüssel ist im Workflow hinterlegt. Bei Serverwechsel
den neuen Schlüssel über einen vertrauenswürdigen Zugang prüfen und aktualisieren.
Der Workflow teilt die Concurrency-Gruppe mit dem Demo-Deployment.

Für einen lokalen Lauf auf Linux braucht man Node 22, die npm-Abhängigkeiten,
Chromium (`npx playwright install chromium`), k6 (getestet mit 1.4.2), OpenSSH,
den bekannten SSH-Hostschlüssel und den Demo-Schlüssel unter
`~/.ssh/bazarpro_demo` oder `DEMO_KEY`. Port 18443 muss lokal und auf dem Server frei sein.

```sh
export DEMO_HOST=$(gh variable get DEMO_HOST)
backend/bench/demo/run.sh
# Größerer Basar mit zusätzlichen Erstaufrufen
ITEMS=5000 VISITORS=50 CASHIERS=5 SELLERS=5 BROWSERS=2 ARRIVALS=2 SECONDS_LOAD=30 \
  backend/bench/demo/run.sh
```

Der Lauf nutzt die auf der Demo installierten Image-Tags und eine eigene
Compose-Umgebung mit Traefik, Frontend, Backend, PostgreSQL und Dateispeicher.
Nur der lokale SSH-Tunnel erreicht den Testport. Die Clients akzeptieren dort
das von Traefik erzeugte Testzertifikat. Die öffentliche Demo bleibt online
und teilt CPU und RAM mit dem Test. Kein Zugriff auf ihre Datenbank, kein
Versand über SMTP und keine Zahlungsanbieter. Der Test verwendet eigene
Konten mit Basarberechtigungen und lässt die Anmeldung unverändert.
Beim Beenden löscht das Skript die Testumgebung samt Volumes und die lokale
Sitzungsdatei. Bei Verbindungsverlust baut ein systemd-Timer den Stack nach
der gewählten Laufzeit plus 15 Minuten ab.

- Standardmäßig 200 Artikel, 10 Besucher (30 % angemeldet), 2 Kassen,
  2 Verkäufer-Tabs, ein Veranstalter und ein Chromium-Tab. Besucher kommen
  über 20 Sekunden hinzu, bleiben je 30 Sekunden und werden nachbesetzt.
  Nach 30 Sekunden Volllast laufen die offenen Sitzungen aus.
- Die Kassen scannen zwei unterschiedliche Artikel je Warenkorb und verkaufen
  dauerhaft. Das Intervall steigt bei langen Läufen mit wenig Bestand.
  Verkäufer lesen Verkäufe und Artikelstatus, der Veranstalter die Verwaltung.
  Mehr Tabs als vorhandene Verkäufer teilen sich Konten. Der große Basar
  übernimmt die Bilder der Seed-Artikel und variiert Titel und Beschreibung.
- Chromium misst die Zeit bis zur ersten sichtbaren Artikelkarte, sucht,
  scrollt, öffnet Details und kehrt zurück. Die Tabs nutzen ein schmales
  Fenster, keine Mobilfunkdrosselung. ARRIVALS ergänzt ab Testbeginn
  Erstaufrufe der Startseite samt JavaScript und CSS pro Sekunde.
- Die Ergebnisse liegen unter `backend/bench/results/<Projekt>/` bzw. im
  CI-Artefakt `demo-load`. Der Bericht enthält p95, Browserfehler, CPU und
  die Anzahl verkaufter Artikel. Die Datenbankprüfung vergleicht den Zuwachs
  mit bestätigten Verkäufen und prüft Doppelbuchungen, Verkaufsstatus sowie
  Kaufbetrag gegen Provision plus Auszahlung.
- Ein Lauf schlägt u. a. ab 0,1 % HTTP-Fehlern, bei WebSocket-Fehlern,
  p95 ab 300 ms beim Scan bzw. 500 ms beim Verkauf oder über 3 s im Browser
  fehl. Ab 2 % HTTP-Fehlern bricht k6 das jeweilige Szenario nach der Anlaufzeit
  ab. Bei Abbruch können Messwerte fehlen. Auch fehlende Verkäufe oder
  Live-Updates machen den Lauf ungültig.

Für #293 erst die Auslastung des Lastrechners und des SSH-Tunnels prüfen.
Ein einzelner Runner mit Tunnel misst keine belastbare Produktionsgrenze.
Die Browserzeit enthält auch warme Aufrufe. Die k6-Metrik `update_refetch`
misst das Nachladen ab Anfragebeginn, nicht die Zeit vom Kauf bis zur Anzeige.

## Ablauf

Voraussetzungen: Docker (k6 läuft als Image `grafana/k6`), Node, ein Release-Build.

```sh
# Eigene Datenbank, z. B. im Dev-Postgres (backend/docker-compose.dev.yml)
docker compose -f backend/docker-compose.dev.yml exec postgres createdb -U bazarpro bench
export DATABASE_URL=postgres://bazarpro:bazarpro@127.0.0.1:55432/bench STORAGE_DIR=/tmp/bench-files

cargo build --release --manifest-path backend/Cargo.toml
backend/target/release/bazarpro-backend import export.zip   # echte Daten (npx convex export …) oder: seed
backend/target/release/bazarpro-backend &                   # lauscht auf :3000

node backend/bench/prepare.mjs     # Kassen- und Besucher-Accounts, Artikel → backend/bench/.data.json
BACKEND_PID=$(pgrep -f release/bazarpro-backend) backend/bench/run.sh bazaar.js tag500 -e VISITORS=500
```

`run.sh` legt k6-Export und Log unter `backend/bench/results/` ab und gibt Latenzen aus,
mit `BACKEND_PID` auch die CPU-Zeit des Backends. Für vergleichbare Zahlen das Backend so
starten wie in Produktion (`DATABASE_MAX_CONNECTIONS` 10) und Postgres direkt ansprechen
statt über den Docker-Portproxy (`docker inspect` → IP des Containers): der Proxy allein
kostet unter Last mehr als ein CPU-Kern.

`prepare.mjs` schaltet `is_e2e_auth_skip_email` ein und macht die Kassen-Accounts zu
Admins (dürfen an jeder Kasse verkaufen). Nur auf einer eigenen Datenbank benutzen.
Angemeldete Besucher (`SIGNED_IN`) nutzen `VISITOR_ACCOUNTS` (200) Accounts ohne Rolle
an der Veranstaltung, wie Käufer. Ihre Latenzen stehen getrennt als `*_signed_in`.

### Daten

Nach einem Import ist die Veranstaltung meist vorbei: Artikel zurückgegeben, Verkäufer
ausbezahlt. Für einen Basartag (auch nach abgebrochenen Läufen, die zwischen Verkauf und
Storno endeten):

```sql
UPDATE event_products SET status = 'available';
UPDATE event_sellers SET payout_received = false;
```

## Messung vom 21.10.2026

Produktionsexport vom 30.04.2026 (1 Veranstaltung, 120 Artikel, 82 Nutzer, 211 Bilder),
alles auf einem Rechner mit 16 Kernen inklusive k6. Die Zahlen taugen zum Vergleichen,
nicht als Kapazität des Produktionsservers. Convex: self-hosted wie in Produktion
(SQLite), angesprochen über seinen Sync-WebSocket wie vom Convex-Client.

Lesen (`browse.js`, 50 Besucher ohne Pause):

|                      | Requests/s | Median | CPU Backend + Postgres |
| -------------------- | ---------: | -----: | ---------------------: |
| Convex               |      3 477 |   7 ms |              4,0 Kerne |
| Rust vorher          |      2 139 |  20 ms |              7,1 Kerne |
| Rust mit Cache, gzip |      5 637 | 1,3 ms |              0,6 Kerne |

Kasse (`bazaar.js`, 20 Kassen, keine Besucher): Verkauf Median / p95 bei Convex
154 / 614 ms, Rust 9–10 / 36–47 ms.

Basartag (`bazaar.js`, 20 Kassen, Besucher bleiben 30 s), Laden der Eventseite
Median / p95:

| Besucher | Convex         | Rust vorher  | Rust mit Cache, gzip |
| -------: | -------------- | ------------ | -------------------- |
|      200 | 414 / 2 926 ms | 652 / 968 ms | 45 / 583 ms          |
|      500 | 1,5 / 6,4 s    | 2,0 / 2,8 s  | 0,26 / 1,6 s         |
|     1000 | 2,2 / 6,8 s ¹  | 6,6 / 8,3 s  | 1,2 / 2,6 s          |

Ab etwa 500 Besuchern bremst k6 selbst: Bei 1000 brauchte es 11 von 16 Kernen, das
Backend einen. Für mehr Last k6 auf einem zweiten Rechner laufen lassen.

¹ Convex lehnte 1 694 Abfragen ab („Too many concurrent requests“) und beendete sich mit
Dockers Standardlimit von 1024 offenen Dateien ganz. Das Rust-Backend nimmt mit diesem
Limit ab rund 1000 Besuchern keine Verbindungen mehr an; daher `ulimits.nofile` im Compose.

Mit Cache rechnet Postgres im Basartag 16 statt 270 CPU-Sekunden. Pro Live-Update gehen
mit gzip rund 36 statt 77 KB über die Leitung.

### Live-Updates gebündelt, Antworten vorkomprimiert

Nachmessung am selben Tag: Der Client lädt bei Änderungen anderer höchstens einmal pro
Sekunde und Abfrage, gecachte Antworten werden einmal komprimiert. Basartag mit 20 Kassen,
zwei Läufe je Stand (Spannen):

|                         | 200 Besucher vorher | nachher      | 500 Besucher vorher | nachher      |
| ----------------------- | ------------------- | ------------ | ------------------- | ------------ |
| Eventseite Median / p95 | 43–290 / ~1 400 ms  | 5 / 13–25 ms | 539 / 2 409 ms      | 7 / 1 186 ms |
| Übertragen (2 Minuten)  | 0,9–1,2 GB          | 0,27 GB      | 1,35 GB             | 0,64 GB      |
| Backend-CPU             | 0,75–1,2 Kerne      | 0,15–0,22    | 1,0 Kerne           | 0,48 Kerne   |

## Messung vom 31.10.2026: angemeldete Besucher (#228)

Demo-Daten (`seed`, Veranstaltung mit 75 Artikeln), Postgres 17 mit Standardkonfiguration,
`DATABASE_MAX_CONNECTIONS` 10, k6 auf demselben Rechner (12 Kerne, nicht exklusiv).
Basartag mit 20 Kassen, Besucher bleiben 30 s. Eventseite Median / p95, angemeldete
Besucher getrennt:

| Besucher, angemeldet | vorher anonym | vorher angemeldet | nachher anonym | nachher angemeldet |
| -------------------- | ------------- | ----------------- | -------------- | ------------------ |
| 500, 100 %           | –             | 13 / 61 ms        | –              | 9 / 26 ms          |
| 1000, 0 %            | 6 / 107 ms    | –                 | 6 / 95 ms      | –                  |
| 1000, 50 %           | 10 / 408 ms   | 33 / 1 706 ms     | 6 / 121 ms     | 10 / 183 ms        |
| 1000, 100 %          | –             | –                 | –              | 14 / 364 ms        |

Vorher lief jede Abfrage eines angemeldeten Besuchers gegen Postgres. Bei 1000 Besuchern,
davon die Hälfte angemeldet, war nicht die CPU knapp (Backend 1,1, Postgres 0,5 Kerne),
sondern der Pool: Auch der Verkauf an der Kasse brauchte im Median 495 statt 28 ms.
Nachher bekommen Angemeldete ohne Rolle an der Veranstaltung die Antworten der Besucher
(`registry.share`), der Verkauf liegt bei 35 ms (Median) / 111 ms (p95). Was bleibt, ist pro
Anfrage die Session und die Rollenprüfung sowie `users.viewer`; bei 1000 Angemeldeten
Verkauf 63 / 153 ms.

## Auf dem Produktionsserver

Was der Server trägt, zeigt nur eine Messung über denselben Weg wie die Produktion (Proxy,
Traefik, TLS). `remote/` enthält dafür einen Stack mit eigener Datenbank und Demo-Daten
unter `lasttest.<domain>` (der Wildcard-Eintrag im DNS deckt ihn ab) und Skripte, die
während eines Laufs auf dem Server messen. Die Last bremst die Produktion: nur außerhalb
von Veranstaltungen, und danach wieder abbauen.

```sh
ssh bazarpro mkdir -p /root/lasttest
scp backend/bench/remote/{docker-compose.yml,measure.sh,probe.sh,big-event.sql} bazarpro:/root/lasttest/
ssh bazarpro 'cd /root/lasttest && docker compose -p lasttest up -d'
# Für ein großes Event (2025 statt 75 Artikel):
ssh bazarpro 'cd /root/lasttest && docker exec -i lasttest-postgres-1 psql -U bazarpro -v ON_ERROR_STOP=1 < big-event.sql && docker restart lasttest-backend-1'

DATABASE_URL=remote BACKEND_BIN=backend/bench/remote/cli.sh \
  BASE=https://lasttest.bazarpro.de/api node backend/bench/prepare.mjs
backend/bench/remote/run.sh bazaar.js tag1000 -e VISITORS=1000     # k6 lokal installiert

ssh bazarpro 'cd /root/lasttest && docker compose -p lasttest down -v'
```

`run.sh` gibt neben den Latenzen aus: CPU-Zeit je Container, CPU und RAM des Servers,
Sockets, offene Dateien von Traefik, Conntrack, TCP-Zähler und drei Sonden vom Server aus
(Backend direkt, über Traefik ohne den Proxy, Produktion über den Proxy). Die Sonden
trennen, welche Schicht bremst, und hängen nicht am Netz des Lastrechners.

## Messung vom 16.11.2026: Produktionsserver, v2.5.1 (#227, #229)

Server Kiros (2 vCPUs, 4 GB), daneben Produktion, vier Review-Apps und Plausible. k6 auf
einem Rechner mit 12 Kernen hinter einem Privatanschluss, 25 ms entfernt. Basartag mit
20 Kassen, Besucher bleiben 30 s.

| Lauf                       | Eventseite Median / p95 (k6) | Server-CPU Mittel | Traefik / Backend / Postgres (Kerne) | Produktion vom Server aus, Mittel / Max |
| -------------------------- | ---------------------------- | ----------------- | ------------------------------------ | --------------------------------------- |
| Leerlauf                   | –                            | –                 | –                                    | 23 / 29 ms                              |
| 75 Artikel, 1000 Besucher  | 1,3 / 13,5 s                 | 72 %              | 0,48 / 0,27 / 0,07                   | 89 / 856 ms                             |
| 75 Artikel, 2000 Besucher  | 2,3 / 51 s                   | 74 %              | 0,58 / 0,32 / 0,06                   | nicht gemessen                          |
| 2025 Artikel, 200 Besucher | 1,3 / 4,0 s                  | 69 %              | 0,21 / 0,39 / 0,16                   | 36 / 168 ms                             |
| 2025 Artikel, 500 Besucher | 4,9 / 11,7 s                 | 64 %              | 0,26 / 0,31 / 0,10                   | 35 / 391 ms                             |

- **Die Latenzen von k6 sind ab 1000 Besuchern die des Lastrechners.** Bei 1000 Besuchern
  antwortete das Backend dem Server direkt in 7 ms, über Traefik in 95 ms; k6 maß im
  Median 304 ms pro Abfrage und sah die Produktion mit bis zu 9 s, vom Server aus waren es
  höchstens 0,86 s und kein Fehler. Bei 2000 Besuchern stieg der Durchsatz nicht mehr
  (572 statt 535 Requests/s). Für diese Größen braucht es Lastrechner in einem
  Rechenzentrum, am besten mehrere.
- **Kein Limit von Kernel oder Dateien**, wie am 30.10.: höchstens 5952 offene Dateien bei
  Traefik, 14 460 Conntrack-Einträge, keine `ListenOverflows`.
- **Traefik kostet am meisten.** Reines Lesen gegen die Produktion (`browse.js`, 200
  Besucher): 2841 Requests/s bei 94 % Server-CPU, davon Traefik 1,04 Kerne, das Backend
  0,21. Pro Request 0,37 ms CPU in Traefik und 0,07 ms im Backend.
- **Ein großes Event trägt ein Fünftel der Besucher (#229).** Die Liste von 2025 Artikeln
  ist 1,26 MB JSON, 136 KB mit gzip (die Kopien der Demo-Artikel komprimieren besser als
  echte). Neu berechnet braucht sie 70–86 ms, und das nach jedem Verkauf. 200 Besucher
  luden in zwei Minuten 774 MB und lasteten den Server so aus wie 1000 beim kleinen Event;
  bei 500 kam k6 mit dem Entpacken nicht mehr nach (912 MB). Ein Telefon lüde jede Sekunde
  136 KB und läse 1,26 MB JSON.

### Erstaufruf: Skripte einmal komprimiert

`firstvisit.js`: Das Hauptskript ist 1,76 MB groß. Der Web-Server komprimierte es für jede
Anfrage neu, 75 ms CPU pro Erstaufruf. Jetzt hält er von den Dateien unter `/assets/` je
eine Kopie mit Brotli und gzip im Speicher (453 statt 518 KB für das Hauptskript).

| Neue Besucher pro Sekunde | vorher: Antwort Median / p95, CPU Web-Server | nachher           |
| ------------------------- | -------------------------------------------- | ----------------- |
| 20                        | 1,3 / 10,1 s, 1,13 Kerne (Server bei 98 %)   | 73 / 120 ms, 0,16 |
| 50                        | 4,4 / 30,7 s, 1,15 Kerne (schafft ~16/s)     | 83 / 130 ms, 0,34 |

## Demo-Messung am 21.12.2026 mit v2.7.1

Zwei vCPUs und 1,9 GiB RAM, öffentliche Demo parallel aktiv. 5.000 Artikel,
50 Besucher, fünf Kassen, fünf Verkäufer-Tabs, eine Veranstalteransicht und
zwei Chromium-Tabs. Über 30 Sekunden Volllast zusätzlich zwei Erstaufrufe
pro Sekunde ab Beginn der Rampe. Ein Lastrechner über den SSH-Tunnel.

Der Scan dauerte im p95 237 ms, der Verkauf 150 ms, das Nachladen nach
Live-Updates 569 ms. Chromium zeigte die erste Artikelkarte im p95 nach
978 ms (22 Aufrufe). Keine HTTP-, WebSocket- oder Browserfehler. Alle 70
bestätigten Artikel waren gebucht, ohne Abweichung in den geprüften Summen.
Die Server-CPU lag über den Lauf einschließlich Anlauf und Auslaufen im
Mittel bei 32,5 %. Der kurze Lauf validiert den Testablauf. Er beantwortet
die Kapazitätsfrage aus #293 noch nicht.

### Stufenlauf vom 21.12.2026 auf demselben Demo-Server

Gleiches Profil wie oben, pro Stufe ein neuer Stack mit 20 s Anlauf und
30 s Soll-Volllast. Alle Zeiten in ms (p95). Die Browserzeiten berücksichtigen
nur erreichte Artikelkarten, die letzte Spalte zählt bestätigte Artikel.

| Besucher | Scan | Verkauf | Nachladen | Chromium | Browser-Timeouts | Artikel |
| -------: | ---: | ------: | --------: | -------: | ---------------: | ------: |
|       50 |  237 |     150 |       569 |      978 |                0 |      70 |
|      100 |  357 |     330 |       935 |     1669 |                0 |      68 |
|      200 |  547 |    1317 |      2199 |     2794 |                0 |      64 |
|      500 | 4581 |    4002 |      6791 |     7379 |                0 |      52 |
|     1000 | 8748 |   10276 |     39166 |     4515 |                4 |      36 |

Bei 1000 Besuchern erreichten nur vier Aufrufe die erste Artikelkarte.
Vier weitere Versuche liefen in das 12-s-Timeout. Die niedrigere Browserzeit
gegenüber 500 Besuchern ist daher kein Hinweis auf eine Verbesserung.
Bei 200, 500 und 1000 übersprang k6 jeweils 2, 9 bzw. 18 geplante Erstaufrufe.
Die Zahl virtueller Besucher beschreibt die Lastvorgabe. Bei langen Ladezeiten
hat nur ein Teil bereits die WebSocket-Verbindung geöffnet. In allen Läufen
stimmten die neuen Buchungen mit der Zahl bestätigter Artikel überein.

Der erste 500er-Lauf hatte drei WebSocket-Fehler und vier fehlgeschlagene
HTTP-Anfragen beim Erstaufruf. Für die Wiederholung (oben) und 1000 wurde
das weiche Dateilimit von sshd nur für die dedizierte Testverbindung von 1024
auf 8192 gesetzt. Bei 1000 waren zeitweise 1544 Deskriptoren geöffnet. Ab
500 lief k6 mit GOMEMLIMIT=8GiB. Die Server-CPU erreichte ab 200 kurzzeitig
99 %. Der einzelne SSH-Tunnel und der Lastrechner beeinflussen die Zeiten.
Für eine Produktionsprognose bleibt die verteilte Messung aus #293 offen.

### Nachmessung am 21.12.2026 mit #229, #281 und #291

Gleiches Stufenprofil, je ein Lauf. Im isolierten Compose-Projekt liefen der
lokale Release-Build des Backends und der Vite-Build aus dem Arbeitsverzeichnis
auf Basis von cc34da32 als schreibgeschützte Mounts über den Images von v2.7.1.
Die öffentliche Demo behielt ihre Version. Ab 500 Besuchern galt für k6
GOMEMLIMIT=8GiB und für den SSH-Prozess des Tunnels ein weiches Limit von
8192 Deskriptoren. Das Demo-Skript hebt dieses Sitzungslimit ab 400 Besuchern an.

Alle Zeiten in ms (p95). MB sind die von k6 im Basartag empfangenen Daten
ohne den getrennten Erstaufruf-Test und Chromium. Die Gesamtmenge hängt auch
von der Zahl abgeschlossener Besuche und Verkäufe ab.

| Besucher | Scan | Verkauf | Nachladen | Chromium | MB vorher → jetzt | Volle Listen | Verkaufsstände |
| -------: | ---: | ------: | --------: | -------: | ----------------: | -----------: | -------------: |
|       50 |  278 |     166 |       383 |     1340 |          402 → 58 |           99 |           1059 |
|      100 |  341 |     109 |       498 |     1459 |          899 → 99 |          198 |           2163 |
|      200 |  321 |     141 |       675 |     1003 |        1603 → 180 |          397 |           4287 |
|      500 | 1158 |    1185 |      1356 |     2876 |        1594 → 380 |          888 |           9150 |
|     1000 | 2485 |    4904 |      5100 |     6791 |         857 → 613 |         1496 |           7534 |

Bei jeder Besuchersitzung wurde die Liste einmal übertragen. Bei unveränderter
Katalogversion erhält der Client die Positionen aller verkauften Artikel.
Dadurch kann er auch nach verpassten Aktualisierungen Stornos erkennen.
Die Messung des Nachladens beginnt erst beim HTTP-Aufruf. Die Bündelung im
WebSocket (250 ms) und die Wartezeit des Clients kommen für die Anzeige hinzu.
Der Server baut die Liste bei einem Cache-Miss weiterhin auf.

Alle 326 bestätigten Artikel wurden verbucht. Keine HTTP-, WebSocket- oder
Browserfehler. Nur 50 Besucher erfüllten alle Grenzwerte. Bei 100 und 200
verfehlte der Scan das Ziel von 300 ms. Bei 500 und 1000 war die CPU zeitweise
zu 99,8 % ausgelastet. Bei 1000 verpasste k6 sechs Erstaufrufe und Chromium
erreichte 14 Artikelansichten ohne Timeout. Die alte Browsermessung bei 1000
enthielt nur vier erfolgreiche Aufrufe. Die Werte taugen daher dort nicht für
einen direkten Vergleich. Der gemeinsame Lauf isoliert den Effekt der einzelnen
Änderungen nicht.

### Traefik-Profil und Verbindungspool (#294), 21.12.2026

Auf dem Demo-Server mit zwei vCPUs liefen isolierte Lesetests mit
`browse.js`, 200 Artikeln und v2.7.1. Je Lauf 23 Sekunden, davon 20 Sekunden
CPU-Profil über pprof. Dazu war die Debug-API von Traefik v3.6.11 nur für den
jeweiligen Test im Netzwerk-Namensraum des Proxy-Containers an
`127.0.0.1:8080` gebunden. Der produktive Proxy braucht diese API nicht.
Gemessen wurden die Differenzen von `TcpActiveOpens` im selben Namensraum
und der Prozess-CPU aus `/proc/<pid>/stat` (100 Ticks pro Sekunde).

| Leser | Max. freie Verbindungen je Host | Anfragen | Neue TCP-Verbindungen | Anfragen/s | p95 HTTP | Proxy-CPU je Anfrage |
| ----: | ------------------------------: | -------: | --------------------: | ---------: | -------: | -------------------: |
|   200 |                             200 |   19.665 |                   194 |        824 |   493 ms |              1,09 ms |
|   500 |                             200 |   14.840 |                 2.411 |        608 | 1.630 ms |              1,19 ms |
|   500 |                             512 |   18.445 |                   412 |        751 | 1.220 ms |              1,10 ms |

Traefik verwendete Verbindungen schon vorher wieder. Bei 500 Lesern
hielt es am Ende 200 bzw. 416 Backend-Verbindungen offen. Mit 512 waren
im Test auch Versionsprüfung und Dashboard aus. Die Messung erfasst die
Änderungen gemeinsam. Im Profil mit 500 Lesern entfielen in beiden Läufen
rund 19 % auf `compress/flate.(*decompressor).huffmanBlock` (kumulativ).
Der Lesetest setzt im Gegensatz zum Besucher-Szenario keinen expliziten
gzip-Header. Der Anteil ist deshalb nicht direkt auf Browser übertragbar.
Die einmaligen Messungen ersetzen keinen Vergleich mit vier vCPUs.

### Nachmessung mit #283 und #294 am 21.12.2026

Wie in der vorigen Reihe, zusätzlich mit dem geänderten Query-Cache und
Traefik-Konfiguration für 512 freie Verbindungen pro Host. Die Debug-API war
für die Basartage aus. Die VM hatte unverändert zwei vCPUs. Bei der
Cache-Berechnung werden bis zu 256 unterschiedliche Änderungen vorgemerkt.
Wenn die gelesenen Themen feststehen, bleibt die Antwort nur bei unbetroffenen
Daten erhalten. Bei Überlauf wird der Eintrag vorsorglich entfernt.

Zeiten in ms (p95), erster Lauf je Stufe. Die Spalte „Ausfälle“ zählt geplante
Erstaufrufe, die k6 nicht rechtzeitig starten konnte.

| Besucher | Scan | Verkauf | Nachladen | Chromium | Ausfälle | Gebuchte Artikel |
| -------: | ---: | ------: | --------: | -------: | -------: | ---------------: |
|       50 |  213 |     163 |       466 |      968 |        0 |               70 |
|      100 |  355 |     377 |       399 |     1468 |        0 |               68 |
|      200 |  416 |     276 |       538 |      993 |        0 |               68 |
|      500 |  588 |    1449 |      1305 |     2318 |        1 |               62 |
|     1000 | 6006 |    1785 |      6334 |    10031 |        8 |               50 |

Alle 318 bestätigten Artikel wurden gebucht. Keine HTTP-, WebSocket- oder
Browserfehler im Basartag. Nur der erste Lauf mit 50 Besuchern bestand
alle Grenzwerte. Bei 500 und 1000 Besuchern erreichte die CPU in einzelnen
Messintervallen über 99 %. Der höhere Durchsatz im reinen
Lesetest lässt keine allgemeine Beschleunigung der Kassen ableiten.
Der Basartag verwendet einen Basar. Der Test für #283 prüft Änderungen
an fremden und eigenen Themen separat mit zwei parallelen Anfragen.

Die Wiederholung mit 100 Besuchern erreichte 295 ms beim Scan, 130 ms
beim Verkauf und 1062 ms im Browser. Alle 68 Artikel waren korrekt verbucht
und alle Grenzwerte eingehalten. Die Streuung der beiden kurzen Läufe ist
groß. Aus der einzelnen Messung pro Stufe lässt sich keine verlässliche
Produktionsgrenze ableiten.

### Katalog und Kasse unter Last (#381, #382)

Bei einem Verkauf oder Storno bleibt die Reihenfolge der öffentlichen Artikel
erhalten. Der Server liest die aktuell verkauften Zuordnungen und bildet sie
auf die Positionen der sichtbaren Artikel ab. Eine Aktualisierung enthält
immer den gesamten Verkaufsstand. Für neue Besucher oder eine abweichende
Version entsteht die vollständige komprimierte Antwort beim ersten Bedarf.
Änderungen an Inhalten und Zugriff, das Entfernen aus anderen Basaren,
ein Verbindungsverlust zum Listener und der Ablauf der Cache-Frist von zehn
Sekunden verwerfen auch die Basis. Die Rollenprüfung bleibt pro Anfrage
erhalten. Das Veranstaltungsende wird auch bei einem Cache-Treffer geprüft.

Der Demo-Stack setzt `BENCH_TIMING=1`. Das Backend liefert damit je Anfrage
über `Server-Timing` ausschließlich Zeiten und Zähler. k6 speichert Aggregate.
Die lokale Sonde fragt alle zwei Sekunden über HTTPS auf dem Demo-Host
`events.get` ab. Sie erfasst die Erreichbarkeit über denselben Proxy ohne
SSH-Tunnel. Die Serverzeiten für die Kasse stammen direkt aus dem jeweiligen
Scan oder Verkauf. Das Skript misst die CPU-Zeit des Backend-Containers über
`cpu.stat` zwischen Start und Ende der Lastgeneratoren.

Am 21.12.2026 liefen pro Stufe zwei Durchgänge mit je 5.000 Artikeln,
fünf Kassen, fünf Verkäufer-Tabs, einer Orga, 30 % angemeldeten Besuchern,
zwei Chromium-Tabs und zwei neuen Seitenaufrufen je Sekunde. Nach 20 s
Anstieg folgten 30 s Volllast und der Auslauf. Auf der Demo liefen getrennte
Container mit eigener Datenbank und lokalen Release-Binaries, vorher mit
dem Verhalten von `a7a4905e` plus Messung. Die folgenden Zeiten sind p95
in Millisekunden. A und B stehen für einzelne Läufe.

**Katalog und Besucher**

„Aufbau“ zählt vollständige Berechnungen mit Fingerabdruck, die k6 beim
Abruf des Besucherkatalogs beobachtet hat. Ein anderer Client kann den
Cache zuerst füllen. Die Zähler sind deshalb Untergrenzen. Die Bezugsgröße
ist die Zahl gebuchter Artikel, ein Warenkorb umfasst bis zu zwei Artikel.
„gzip“ zählt vollständige Komprimierungen, CPU-s die Backend-Prozessorzeit
in Sekunden. Nachladen ist nach anonymen und angemeldeten Besuchern
getrennt. Ausfälle sind verpasste Starts beim Erstaufruf.

| Lauf           | Artikel | Aufbau | je Artikel | gzip | CPU‑s | Nachladen | angemeldet | Chromium | Ausfälle |
| -------------- | ------: | -----: | ---------: | ---: | ----: | --------: | ---------: | -------: | -------: |
| 200 vorher A   |      70 |     29 |      0.414 |   29 | 10.98 |       550 |        638 |     1975 |        0 |
| 200 vorher B   |      70 |     32 |      0.457 |   32 | 12.01 |       433 |        437 |      951 |        0 |
| 200 nachher A  |      70 |      4 |      0.057 |   26 |  9.77 |       545 |        648 |     1247 |        0 |
| 200 nachher B  |      68 |      5 |      0.074 |   24 |   8.7 |       430 |        516 |     1463 |        0 |
| 500 vorher A   |      64 |     26 |      0.406 |   26 | 15.71 |      1003 |       1307 |     2814 |        0 |
| 500 vorher B   |      60 |     28 |      0.467 |   28 | 16.32 |      1095 |       1347 |     4719 |        1 |
| 500 nachher A  |      66 |      3 |      0.045 |   27 |  13.8 |       764 |       1173 |     1481 |        0 |
| 500 nachher B  |      64 |      4 |      0.062 |   26 | 13.21 |       652 |        855 |     1780 |        0 |
| 1000 nachher A |      52 |      5 |      0.096 |   26 | 16.36 |      2177 |       2601 |     4452 |        7 |
| 1000 nachher B |      52 |      4 |      0.077 |   22 | 15.87 |      2572 |       2864 |     5267 |        6 |

**Zeit an der Kasse**

Auf Scan und Verkauf folgen jeweils die gesamte gemessene Serverzeit,
Wartezeit auf Verbindungen einschließlich Anmeldung, Zeit in SQLx-Aufrufen
und die übrige HTTP-Dauer außerhalb des Handlers. k6 misst diese Differenz
pro Anfrage. Darin stecken unter anderem Proxy, Transport und Wartezeiten
vor dem Handler. Die p95 der Spalten gehören oft zu verschiedenen Anfragen
und lassen sich deshalb nicht addieren. SQLx misst auch das Warten auf die
Antwort und die Wiederaufnahme des Tasks. Vorher wurden die gemeinsamen
SQL-Makros erfasst, nachher zusätzlich direkte SQLx-Aufrufe etwa für Rollen
und Artikelzuordnungen. Die SQL-Spalte ist deshalb nur innerhalb derselben
Version vergleichbar. Auf dem Rechner des Lastgenerators liefen zeitweise
auch lokale Builds und Tests. Das kann die Streuung erhöhen. Die Wartezeit auf die Mutationsfreigabe lag gerundet
im p95 bei 0 ms. Es gab keine Konfliktwiederholungen. Scans sind Lesezugriffe
ohne Mutationsfreigabe oder Wiederholung.

| Lauf           | Scan | Server | Pool | SQL | Rest | Verkauf | Server | Pool | SQL | Rest | Sonde |
| -------------- | ---: | -----: | ---: | --: | ---: | ------: | -----: | ---: | --: | ---: | ----: |
| 200 vorher A   |  230 |    133 |   19 |  51 |   61 |     222 |    178 |   18 |  68 |   81 |   155 |
| 200 vorher B   |  291 |    154 |   51 |  48 |   97 |     177 |    110 |    9 |  60 |   61 |   162 |
| 200 nachher A  |  487 |    355 |  118 | 270 |  228 |     432 |    319 |   14 | 253 |  185 |   134 |
| 200 nachher B  |  451 |    287 |   49 | 225 |  282 |     199 |    146 |    7 | 127 |   73 |    64 |
| 500 vorher A   |  631 |    287 |  260 |  53 |  500 |     794 |    553 |  315 | 153 |  418 |   508 |
| 500 vorher B   |  803 |    338 |  303 | 150 |  628 |    2089 |   1084 |  390 | 342 | 1254 |   348 |
| 500 nachher A  |  577 |    277 |  119 | 231 |  474 |    1068 |    565 |   73 | 459 |  495 |   533 |
| 500 nachher B  |  641 |    146 |   40 | 121 |  580 |     498 |    301 |   19 | 255 |  409 |   533 |
| 1000 nachher A | 1779 |    340 |   41 | 269 | 1733 |    2561 |    464 |   29 | 297 | 2342 |  1444 |
| 1000 nachher B | 1862 |    309 |   67 | 226 | 1812 |    1881 |    418 |   16 | 374 | 1800 |  2393 |

**Kosten des Katalogs**

SQL und Fingerabdruck beziehen sich auf vollständige Berechnungen. JSON und
gzip werden bei Bedarf auch getrennt davon ausgeführt. Vorher wurde bei
jeder beobachteten Berechnung komprimiert. Bei wenigen Berechnungen liegt
der p95 nahe dem Maximum.

| Lauf           | SQL | Fingerabdruck | JSON | gzip |
| -------------- | --: | ------------: | ---: | ---: |
| 200 vorher A   | 297 |            85 |   15 |   78 |
| 200 vorher B   | 325 |            95 |   28 |  190 |
| 200 nachher A  | 346 |            71 |   17 |  396 |
| 200 nachher B  | 301 |            94 |   22 |   91 |
| 500 vorher A   | 762 |           155 |   56 |  243 |
| 500 vorher B   | 651 |           267 |   58 |  226 |
| 500 nachher A  | 746 |           167 |   50 |  356 |
| 500 nachher B  | 225 |            63 |   25 |  215 |
| 1000 nachher A | 561 |           188 |   72 |  251 |
| 1000 nachher B | 397 |           168 |   42 |  261 |

**Einordnung**

- Beim ersten Vergleich mit 500 Besuchern zeigte sich eine lange Warteschlange
  am Datenbankpool. Die parallelen Sitzungs- und Berechtigungsprüfungen der
  Besucherseite dürfen nun zusammen höchstens die Hälfte der konfigurierten
  Poolgröße belegen. Die Poolwartezeit beim Verkauf sank bei 500 Besuchern
  von 315–390 auf 19–73 ms. Neue Besucher benötigen weiterhin eine vollständige
  Antwort. Die Zahl der Komprimierungen blieb deshalb bei 500 Besuchern fast gleich.
- Bei 200 Besuchern stieg der Scan von 230–291 auf 451–487 ms. Der Verkauf
  blieb in beiden Läufen im p95 unter 500 ms. Bei 500 Besuchern war das anonyme Nachladen
  schneller, der Verkauf blieb nur einmal unter 500 ms. Kein neuer Lauf
  erreichte das Scan-Ziel von unter 300 ms. Die beiden Änderungen wurden
  gemeinsam geprüft. Ihr jeweiliger Anteil lässt sich daraus nicht ableiten.
- Bei 1.000 Besuchern wurde nur der neue Stand geprüft. Die lange HTTP-Zeit
  außerhalb des Handlers und die ebenfalls langsame lokale Sonde sprechen
  für einen weiteren Test mit getrennten Lastgeneratoren und eigenem
  Verbindungsweg für die Kasse (#293). Zwei kurze Läufe auf zwei vCPUs
  ergeben keine verlässliche Produktionsgrenze.
- In den zehn ausgewerteten Läufen stimmten alle 636 bestätigten Artikel
  mit den zusätzlichen Buchungen überein. Keine doppelten Käufe, Abweichungen
  bei Status oder Betragsaufteilung, HTTP- oder WebSocket-Fehler im Basartag
  und keine Browserfehler. Verpasste Erstaufrufe und Zeitüberschreitungen
  der Zielwerte sind separat ausgewiesen.

### Verteilter Demo-Lasttest (#293)

Der manuelle GitHub-Actions-Workflow **Verteilter Demo-Lasttest** braucht
vier gleichzeitig verfügbare Linux-Runner. Er verwendet dieselbe Demo-Konfiguration
wie der einzelne Lasttest und belegt dieselbe Concurrency-Gruppe. Alle vier Jobs
gemeinsam starten, auch bei einer Wiederholung. Die Kennung aus Run-ID und
Versuch verhindert, dass ein neuer Lauf alte Ergebnisse übernimmt.

- Rechner 0 richtet den isolierten Stack ein. Fünf Kassen, fünf Verkäufer,
  eine Orga und zwei Chromium-Tabs laufen über seine eigene SSH-Verbindung.
  Nur dieser Rechner schreibt Verkäufe. Die Prüfung vergleicht bestätigte
  Artikel mit dem Buchungszuwachs und kontrolliert Status und Betragsaufteilung.
- Rechner 1 bis 3 starten jeweils einen eigenen k6-Prozess mit separatem
  SSH-Tunnel zum lokalen HTTPS-Port des Teststacks. Sie erhalten Basar-ID
  und synthetische Besuchersitzungen. Die Verteilung der Besucher beträgt
  334/333/333, 500/500/500 und 667/667/666. 30 % der Besuche sind angemeldet.
- Vor der ersten Stufe laufen getrennte Erstaufruftests über jeweils 30 s
  mit insgesamt 50 und 100 Starts/s. Danach folgen pro Artikelzahl drei
  Basartage mit 20 s Anstieg, 30 s Volllast und Auslauf. Jeder Basartag
  startet mit einer eigenen Datenbank. Die Besucher starten nach gemeinsamer
  Freigabe. Die Initialisierung von k6 kann den Start geringfügig verschieben.
- Im Artefakt `demo-grid` liegen die Einzelberichte, k6-Aggregate und
  Prozessmessungen. Die Einzelwerte pro Rechner bleiben getrennt. Der
  Durchschnitt dreier p95 wäre kein p95 für alle Anfragen. Die CPU-Angabe
  pro k6-Prozess entspricht der verbrauchten CPU-Zeit geteilt durch die
  Laufzeit, 100 % entspricht einem Kern.
- Verfehlte Zeitziele oder ausgefallene Starts markieren den Workflow
  am Ende als fehlgeschlagen. Unvollständige Messungen, Buchungsfehler
  oder eine HTTP-Fehlerquote ab 2 % auf einem Besucherrechner brechen die
  Serie ab. Bei vorzeitigem Abbruch gibt es Wartefristen für die anderen
  Rechner und einen unabhängigen Aufräumtimer für die Container.

**Messung am 21.12.2026**

[Erster Durchlauf](https://github.com/BazarPro/bazarpro/actions/runs/50812235901)
mit vier GitHub-gehosteten Ubuntu-24.04-Runnern und k6 1.4.2. Der Teststack
verwendete die Demo-Images v2.7.1 mit eingebundenem Frontend und Backend
des PR-Stands `20d26023`. Der reguläre Workflow verwendet die auf der Demo
installierten Images. Die Ergebnisse beziehen sich auf die Demo mit zwei
vCPUs und rund 1,86 GiB RAM. Alle drei Besucherrechner erreichten ihre
vorgesehene VU-Zahl. Das ist die Lastvorgabe, keine Zählung gleichzeitig
offener WebSockets. Die Messung enthält SSH- und Netzwerklatenz.

Zeiten in ms (p95). Bei Seite und Nachladen steht die Spanne der drei
Rechner für anonyme Besucher. Die Kasse misst Ende zu Ende. Die letzte
Spalte vergleicht bestätigte Artikel mit zusätzlichen Datenbankbuchungen.

| Artikel | Besucher |       Seite |   Nachladen | Scan | Verkauf | Chromium | WS-Fehler | Bestätigt / gebucht |
| ------: | -------: | ----------: | ----------: | ---: | ------: | -------: | --------: | ------------------: |
|      75 |     1000 |   4369–4790 |   1399–1420 | 1261 |    1373 |     3425 |         0 |             40 / 40 |
|      75 |     1500 |  9472–10502 |   2624–2806 | 1825 |    2286 |     5407 |         0 |             40 / 40 |
|      75 |     2000 | 26481–27652 | 12004–12479 | 3393 |    5869 |    12469 |         0 |             30 / 30 |
|    2025 |     1000 |   6179–6699 |   2599–2672 | 2401 |    1589 |     7859 |         0 |             52 / 52 |
|    2025 |     1500 |  9214–11268 |   2657–3178 | 2888 |    2240 |     3958 |         0 |             50 / 50 |
|    2025 |     2000 | 21523–29642 | 13376–16420 | 7772 |   11604 |    11523 |        54 |             36 / 40 |

Die Erstaufrufe laden die HTML-Seite mit Skripten und Styles über neue
Verbindungen. Bei 50/s wurden 1502 Aufrufe abgeschlossen, kein Start fiel
aus (p95 599–638 ms). Bei 100/s waren es 2873 Aufrufe und 129 verpasste
Starts (p95 2952–4492 ms). Die gesendeten Anfragen beider Stufen hatten
keine HTTP-Fehler.

Die Besucherprozesse beanspruchten im Basartag durchschnittlich je 21–44 %
eines Kerns. Die Server-CPU erreichte in allen Stufen kurzzeitig mindestens
99,7 %. Bei 2025 Artikeln sank die Zahl der Besucher-HTTP-Anfragen von
34247 bei 1500 Besuchern auf 19409 bei 2000. Gleichzeitig stieg die
Serverzeit des Verkaufs im p95 von 331 auf 4550 ms. Auch die lokale Sonde
erreichte bei der höchsten Last ihr Fünf-Sekunden-Timeout. Die nächste
Messung sollte bei gleicher Last die Ressourcen von Proxy und Backend
getrennt variieren (#294). Die Belastungsgrenze der Produktion bleibt offen.

Keine doppelten Käufe oder Fehler bei Verkaufsstatus und Betragsaufteilung.
Bei der höchsten Last endete die Kassenmessung nach 80 s mit zwei noch
aktiven virtuellen Nutzern. Vier Buchungen blieben im Zähler der bestätigten
Artikel unberücksichtigt. Kassen haben deshalb jetzt bis zu 210 s Zeit,
einen bereits begonnenen Warenkorb abzuschließen. Die Zeit für neue
Warenkörbe bleibt unverändert.

Die [Wiederholung mit verlängertem Auslauf](https://github.com/BazarPro/bazarpro/actions/runs/50815467435)
bei 2025 Artikeln und 2000 Besuchern ergab 46 bestätigte Artikel und 46
neue Buchungen, keine WebSocket-Fehler, Scan 6496 ms und Verkauf 7970 ms
im p95. Die Kasseniteration lief diesmal bereits innerhalb der früheren
Frist aus. Eine unterbrochene Bestätigung im ersten Lauf bleibt daher eine
plausible Erklärung, ist aber nicht bewiesen. Beide Workflows verfehlten
die Latenzziele. Alle sieben Messungen hatten null Browserfehler.

### CPU und RAM getrennt vergleichen (#294)

Im Workflow **Verteilter Demo-Lasttest** das Profil `hardware` wählen. Es
läuft auf vier Ubuntu-24.04-Runnern. Drei erzeugen die Besucherlast. Auf
dem vierten laufen der Teststack, die fünf Kassen, die Orga, fünf
Verkäufer-Tabs und zwei Chromium-Tabs. Die öffentliche Demo bleibt bestehen.
Sie vermittelt die Besucher über drei getrennte, nur an Loopback gebundene
SSH-Rückleitungen. Kassen und Browser greifen lokal per HTTPS auf Traefik
zu. Ihre Laufzeiten sind deshalb nur innerhalb dieses Vergleichs sinnvoll
vergleichbar. Auf dem Demo-Host werden keine Servergrößen geändert.

Der Workflow prüft vier verfügbare CPUs, Docker mit systemd und cgroup v2.
Pro Lauf haben PostgreSQL, Backend, Frontend, Seed und Traefik eine gemeinsame
systemd-Slice. Der Workflow begrenzt die CPU-Menge und den gesamten RAM,
deaktiviert Swap für die Slice und prüft nach dem Start die Prozesszuordnung.
Kassen, Browser und SSH laufen außerhalb der Slice, teilen aber die VM mit
den Diensten. Das ist ein Ressourcenvergleich auf einem Runner und kein
Wechsel zwischen unterschiedlichen AWS-Instanztypen.

Jedes Profil läuft bei 2025 Artikeln mit 1000 und 2000 Besuchern. Gleiche
Stufen wie im verteilten Test, ohne die separaten Erstaufrufe. Das Artefakt
`demo-grid` enthält pro Lauf die effektiven Grenzen (`limits`), Zeitstempel,
CPU-Zähler von Slice und Proxy, Speichermaximum und OOM-Zähler (`hardware`).
Die CPU-Zeit umfasst auch den Auslauf bis zur letzten Besuchermessung.
Das Speichermaximum umfasst die Vorbereitung der Testdaten. Ein OOM-Kill
macht die Messung ungültig. Die CPU des Hosts umfasst auch Browser und
Lastgenerator. Die Weiterleitung wird separat erfasst (`relay.log`).

**Verteilter Vergleich vom 21.12.2026**

[Messlauf mit sechs Stufen](https://github.com/BazarPro/bazarpro/actions/runs/50818764561)
mit dem Stand aus #293 (`20d26023`, Backend und Frontend in den Demo-Images
v2.7.1 ersetzt). Ein Durchgang je Kombination. Laufzeiten sind p95 in ms,
Nachladen zeigt die Spanne über die drei Besucher-Runner. Die CPU-Zeiten
sind in Sekunden angegeben.

| Besucher | vCPU | GiB | Scan  | Verkauf | Chromium | Nachladen    | Stack-CPU | davon Traefik | Peak MiB | Artikel | HTTP-Fehler Besucher |
| -------- | ---- | --- | ----- | ------- | -------- | ------------ | --------- | ------------- | -------- | ------- | -------------------- |
| 1000     | 2    | 2   | 118.4 | 166.4   | 506      | 454–529      | 43.9      | 20.1          | 970      | 70      | 0/45708              |
| 1000     | 4    | 2   | 59.9  | 98.8    | 371      | 507.3–551    | 46.1      | 21.3          | 924      | 72      | 0/44140              |
| 1000     | 4    | 4   | 71.1  | 69.4    | 439      | 453–519      | 50.4      | 22.6          | 980      | 70      | 0/50035              |
| 2000     | 2    | 2   | 532.2 | 627.7   | 1429     | 1125–1195.8  | 79.6      | 39.0          | 1634     | 70      | 3/86633              |
| 2000     | 4    | 2   | 458.2 | 750.2   | 1506     | 975.8–1035.4 | 90.0      | 43.0          | 1637     | 70      | 17/90946             |
| 2000     | 4    | 4   | 482.8 | 597.2   | 1575     | 1213–1305.6  | 92.4      | 47.6          | 1692     | 66      | 0/83552              |

Bei 1000 Besuchern erfüllten alle Profile beide Kassenziele (Scan unter
300 ms, Verkauf unter 500 ms). Bei 2000 verfehlten alle beide Ziele.
Der Koordinator meldete den Gesamtlauf als fehlgeschlagen. Die ursprüngliche
Auswertung wertete zusätzlich leere k6-Checks der Besucher als Fehler.
Die korrigierte Auswertung derselben Rohdaten markiert nur die drei
Stufen mit 2000 Besuchern als zu langsam. Die Datenbank
bestätigte alle 418 Artikel. Keine Browser- oder WebSocket-Fehler und keine
OOM-Kills. Traefik beanspruchte rund 45–52 % der CPU-Zeit des Stacks.

Bei 2000 Besuchern erreichte der Demo-Host in beiden 2-GiB-Läufen zeitweise
100 % CPU. Die separat aufgezeichneten Stichproben der Weiterleitung waren
im ersten und letzten Lauf unvollständig. Das Artefakt enthält `relay.log`
erst ab dem nächsten Lauf. Die Weiterleitung kann den Besucherdurchsatz
begrenzen. Vier vCPUs verkürzten die Kassenzeiten bei 1000 Besuchern.
Ein zusätzlicher Vorteil von 4 GiB ist bei maximal 1692 MiB nicht eindeutig
erkennbar. Vor einer Entscheidung für 2000 Besucher den Vergleich auf der
Ziel-VM mit direkt angebundenen Lastgeneratoren wiederholen.

**Direkter Lesetest ohne SSH**

Am 21.12.2026 auf einem Ryzen 5 3600 mit Linux, PostgreSQL 15, Traefik
3.6.11 und Backend `20d26023` im Release-Modus. Der lokale Test verwendete
den größten Basar aus `seed` mit 75 Artikeln. Nur der API-Pfad lief über
Traefik. Das Profil verwendete 512 freie Verbindungen pro Host.
`taskset` begrenzte Traefik, Backend und PostgreSQL gemeinsam auf CPUs
0,6 bzw. 0,1,6,7 (ein bzw. zwei physische Kerne mit SMT). k6 lief auf
2–5 und 8–11. Je Modus vier Läufe in der Reihenfolge 2/4/4/2 mit
Neustart der Dienste und zwei Sekunden Aufwärmen mit 30 Lesern.

```bash
k6 run -e VUS=200 -e DURATION=20s -e READ_CAPACITY=1 browse.js
```

Wie bei `browse.js` vorher BASE und Testdaten einrichten. Bei selbstsigniertem
Zertifikat im isolierten Test zusätzlich `--insecure-skip-tls-verify` verwenden.
`READ_CAPACITY=1` verwirft den Antwortkörper in k6 nach dem Transfer.
Der Standardlauf parst die Antwort wie bisher als JSON.
Beide Varianten übertrugen rund 21,4 kB pro Anfrage. Alle acht Läufe
hatten null HTTP-Fehler. Die Prozess-CPU pro Anfrage ergibt sich aus
der Differenz von Benutzer- und Systemzeit in `/proc/<pid>/stat` geteilt
durch die Zahl der HTTP-Anfragen.

| JSON in k6 | Logische CPUs | Anfragen/s | HTTP p95 (ms) | Traefik ms/Anfrage | Backend ms/Anfrage |
| ---------- | ------------: | ---------: | ------------: | -----------------: | -----------------: |
| ja         |             2 |  3624–3696 |   166,8–170,5 |        0,415–0,421 |        0,085–0,086 |
| ja         |             4 |  3668–3699 |   163,5–169,4 |        0,489–0,492 |              0,091 |
| nein       |             2 |  4021–4024 |     71,4–71,9 |              0,412 |        0,081–0,082 |
| nein       |             4 |  8031–8037 |     46,5–46,7 |        0,418–0,419 |        0,072–0,073 |

Mit JSON-Verarbeitung beanspruchte k6 zeitweise mehr als sieben logische
CPUs. Ohne diesen Aufwand verdoppelte sich die Leserate fast. Traefik
verbrauchte pro Anfrage rund fünfmal so viel CPU wie das Backend. Die
frühere pprof-Messung und der Vergleich der Verbindungspools stehen oben.
