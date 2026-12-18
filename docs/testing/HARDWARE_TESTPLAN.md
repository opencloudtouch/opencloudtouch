# Hardware-Testplan: alle lokalen Prüfungen am echten Lautsprecher

Dieses Dokument fasst **alle** Hardware-Tests von OpenCloudTouch (OCT) an einer Stelle zusammen: die
Cypress-Specs in `apps/frontend/tests/hardware/`, die Playwright-Specs in
`apps/frontend/tests/hardware-pw/`, die Hilfsskripte in `apps/backend/scripts/hw_*.py` und die
Messung `scripts/state-sync-latency.mjs`. Für jeden Test steht hier, wozu er da ist, was vorher
erfüllt sein muss, was er tut und was herauskommen muss.

Hardware-Tests laufen **nie in der CI**, sondern nur lokal gegen einen **Test-OCT** und
**Test-Lautsprecher**. Ohne ihre Umgebungsvariablen überspringen sie sich selbst. Ein
übersprungener Test zählt nicht als bestanden.

Die Schritt-für-Schritt-Anleitung für Menschen ohne Automatik bleibt
[REDESIGN_RETEST_GUIDE.md](REDESIGN_RETEST_GUIDE.md). Jeder Eintrag hier nennt den passenden
Nachtest-Fall (T-Nummer). Die Ergebnisse eines Laufs tragen Sie zusätzlich in Abschnitt 7 jener
Anleitung ein.

> **Quelle der Wahrheit ist der Code der Specs.** Dieser Plan beschreibt den Stand des Branches,
> auf dem er liegt. Ändert sich ein Spec, muss sein Eintrag hier mitgeändert werden. Wo README,
> Nachtest-Anleitung und Code sich widersprechen, folgt dieser Plan dem Code; die gefundenen
> Widersprüche stehen in [Anhang A](#anhang-a-bekannte-widersprüche).

## Inhalt

- [0. Überblick: Reihenfolge und Prioritäten](#0-überblick-reihenfolge-und-prioritäten)
- [1. Ausrüstung und Netz](#1-ausrüstung-und-netz)
- [2. Umgebungsvariablen](#2-umgebungsvariablen)
- [3. Preset-Belegung](#3-preset-belegung)
- [4. Regeln für jeden Lauf](#4-regeln-für-jeden-lauf)
- [Phase 1 bis Phase 8](#phase-1-schnelltest-ohne-veränderung-am-lautsprecher)
- [9. Abschluss: Ausgangszustand prüfen](#9-abschluss-ausgangszustand-prüfen)
- [10. Ergebnisprotokoll](#10-ergebnisprotokoll)
- [Anhang A: Bekannte Widersprüche](#anhang-a-bekannte-widersprüche)

## 0. Überblick: Reihenfolge und Prioritäten

Die Tests sind in **acht Phasen** gruppiert. Die Reihenfolge der Phasen ist zwingend, weil spätere
Phasen den Zustand brauchen, den frühere herstellen: Zuerst wird nur gelesen, dann gesichert, dann
gekoppelt, dann im gekoppelten Zustand geprüft, und zum Schluss wird alles zurückgebaut. Innerhalb
einer Phase steht das Wichtigste vorn.

**Prioritäten**

| Priorität | Bedeutung | Wann laufen lassen |
|---|---|---|
| **P1** | Kernfunktion oder Sicherheit des Lautsprechers. Ein Fehler hier betrifft jeden Nutzer oder kann einen Lautsprecher in einem falschen Zustand zurücklassen. | Vor jedem Release und nach jeder Änderung in diesem Bereich. |
| **P2** | Wichtige Funktion, die nicht jeder Nutzer braucht, oder ein Randfall einer Kernfunktion. | Wenn sich der Bereich geändert hat, und vor größeren Releases. |
| **P3** | Messung, Diagnosehilfe oder seltener Randfall. | Bei Bedarf, z. B. bei Verdacht auf Leistungsprobleme. |

**Kurzlauf:** Wenn die Zeit knapp ist, laufen alle **P1**-Einträge in der angegebenen Reihenfolge.
Die Hilfsschritte H-10, H-14, H-45 und H-46 sind dabei nicht optional, sobald ein späterer Test
sie voraussetzt.

| Nr. | Phase | Test | Priorität | Risiko | Dauer |
|---|---|---|---|---|---|
| [H-01](#h-01--jede-seite-nennt-sich-im-browser-tab--p1) | 1 | Jede Seite nennt sich im Browser-Tab | P1 | Gering | ca. 1 Minute |
| [H-02](#h-02--firmware-verzeichnis-zeigt-nie-auf-bose-downloads--p1) | 1 | Firmware-Verzeichnis zeigt nie auf Bose-Downloads | P1 | Gering | ca. 10 Sekunden |
| [H-03](#h-03--hinweis-bei-unterbrochener-verbindung-und-offline-mit-wiederverbindung--p2) | 1 | Hinweis bei unterbrochener Verbindung und offline, mit Wiederverbindung | P2 | Gering | ca. 1 Minute |
| [H-04](#h-04--diagnose-gerät-prüfen-und-bericht-ohne-persönliche-daten--p2) | 1 | Diagnose „Gerät prüfen“ und Bericht ohne persönliche Daten | P2 | Gering | ca. 30 Sekunden |
| [H-05](#h-05--quellentasten-passen-zur-quellenliste-des-lautsprechers--p2) | 1 | Quellentasten passen zur Quellenliste des Lautsprechers | P2 | Gering | ca. 30 Sekunden |
| [H-06](#h-06--preset-plätze-erscheinen-beim-laden-nicht-fälschlich-leer--p2) | 1 | Preset-Plätze erscheinen beim Laden nicht fälschlich leer | P2 | Gering | ca. 20 Sekunden |
| [H-07](#h-07--mdns-suche-findet-das-testgerät--p3) | 1 | mDNS-Suche findet das Testgerät | P3 | Gering | ca. 5 Sekunden |
| [H-08](#h-08--lautsprecher-finden-nachfrage-an-bekannter-adresse-netzwerksuche-ankündigung--p2) | 1 | Lautsprecher finden: Nachfrage an bekannter Adresse, Netzwerksuche, Ankündigung | P2 | Mittel | ca. 2 Minuten |
| [H-09](#h-09--ausgeblendeter-medienserver-bleibt-nach-dem-neuladen-ausgeblendet--p3) | 1 | Ausgeblendeter Medienserver bleibt nach dem Neuladen ausgeblendet | P3 | Gering | ca. 30 Sekunden plus Medienserver-Suche |
| [H-10](#h-10--hilfsschritt-sicherung-jedes-beteiligten-lautsprechers--p1) | 2 | Hilfsschritt: Sicherung jedes beteiligten Lautsprechers | P1 | Gering | ca. 1 Minute pro Lautsprecher |
| [H-11](#h-11--nicht-eingerichteter-lautsprecher-fehlermeldung-verweist-auf-den-einrichtungsassistenten--p2) | 2 | Nicht eingerichteter Lautsprecher: Fehlermeldung verweist auf den Einrichtungsassistenten | P2 | Gering | ca. 1-2 Minuten |
| [H-12](#h-12--saubere-wiederherstellung-entfernt-die-umleitung-und-bestätigt-erst-nach-dem-neustart--p1) | 2 | Saubere Wiederherstellung entfernt die Umleitung und bestätigt erst nach dem Neustart | P1 | Hoch | ca. 6-12 Minuten |
| [H-13](#h-13--sicherung-auf-dem-oct-server-anlegen-phase-1--p1) | 2 | Sicherung auf dem OCT-Server anlegen (Phase 1) | P1 | Gering | unter 1 Minute |
| [H-14](#h-14--einrichtungsassistent-koppelt-testgerät-und-zweitgerät-mit-oct--p1) | 3 | Einrichtungsassistent koppelt Testgerät und Zweitgerät mit OCT | P1 | Hoch | ca. 3-6 Minuten je Lautsprecher |
| [H-15](#h-15--assistent-schritt-8-lautsprecher-im-gemeinsamen-haushaltskonto--p1) | 3 | Assistent-Schritt 8: Lautsprecher im gemeinsamen Haushaltskonto | P1 | Mittel | ca. 3-6 Minuten mit Neustart, unter 1 Minute ohne |
| [H-16](#h-16--lautsprecher-ohne-sprache-wacht-nicht-mehr-im-einrichtungsmodus-auf--p2) | 3 | Lautsprecher ohne Sprache wacht nicht mehr im Einrichtungsmodus auf | P2 | Mittel | ca. 1-3 Minuten |
| [H-17](#h-17--lautsprecher-nimmt-octs-cloud-antworten-an-marge-kompatibilität--p1) | 3 | Lautsprecher nimmt OCTs Cloud-Antworten an (Marge-Kompatibilität) | P1 | Gering | ca. 10-40 Sekunden |
| [H-18](#h-18--marge-token-erkennt-den-lautsprecher-nach-neustarts-neukopplung-und-falscher-ip--p2) | 3 | Marge-Token erkennt den Lautsprecher nach Neustarts, Neukopplung und falscher IP | P2 | Hoch | ca. 8-15 Minuten |
| [H-19](#h-19--oct-behält-seine-presets-wenn-der-lautsprecher-einen-fremden-server-benutzt--p2) | 3 | OCT behält seine Presets, wenn der Lautsprecher einen fremden Server benutzt | P2 | Hoch | ca. 6-12 Minuten |
| [H-20](#h-20--preset-bild-übersteht-einen-neustart-des-lautsprechers--p2) | 3 | Preset-Bild übersteht einen Neustart des Lautsprechers | P2 | Mittel | ca. 4-5 Minuten |
| [H-21](#h-21--preset-start-zeigt-nur-startet-und-dann-läuft--p1) | 4 | Preset-Start zeigt nur „Startet…“ und dann „Läuft“ | P1 | Gering | ca. 1 min je Lauf |
| [H-22](#h-22--lautstärke-nach-dem-start-aus-dem-standby-ehrliche-antwort-auf-eine-taste--p1) | 4 | Lautstärke nach dem Start aus dem Standby; ehrliche Antwort auf eine Taste | P1 | Gering | ca. 20–45 s |
| [H-23](#h-23--play-taste-im-standby-startet-das-zuletzt-gespielte--p2) | 4 | Play-Taste im Standby startet das zuletzt Gespielte | P2 | Gering | ca. 30–90 s |
| [H-24](#h-24--zuletzt-gespielt-neuester-eintrag-oben-nichts-doppelt--p2) | 4 | Zuletzt gespielt: neuester Eintrag oben, nichts doppelt | P2 | Gering | ca. 1–2,5 min |
| [H-25](#h-25--jede-preset-art-startet-und-wird-stimmig-angezeigt--p1) | 4 | Jede Preset-Art startet und wird stimmig angezeigt | P1 | Gering | ca. 2–6 min |
| [H-26](#h-26--durchsuchen-spielt-sofort-ohne-presets-zu-ändern--p1) | 4 | „Durchsuchen“ spielt sofort, ohne Presets zu ändern | P1 | Gering | ca. 2–5 min |
| [H-27](#h-27--dlna-ordner-und--titel-als-preset-speichern--p1) | 4 | DLNA-Ordner und -Titel als Preset speichern | P1 | Gering | ca. 2–4 min |
| [H-28](#h-28--am-lautsprecher-umbenanntes-preset-behält-seinen-namen--p2) | 4 | Am Lautsprecher umbenanntes Preset behält seinen Namen | P2 | Gering | ca. 15–40 s |
| [H-29](#h-29--radiosender-zeigt-titel-und-interpret-preset-zeile-läuft--p2) | 4 | Radiosender zeigt Titel und Interpret; Preset-Zeile „Läuft“ | P2 | Mittel | ca. 1–3 min |
| [H-30](#h-30--bearbeiten-eines-radio-presets-füllt-den-reiter-stream-url-vor--p3) | 4 | Bearbeiten eines Radio-Presets füllt den Reiter „Stream-URL“ vor | P3 | Mittel | ca. 1–2 min |
| [H-31](#h-31--zwei-offene-seiten-folgen-dem-lautsprecher-einaus-knopf-wie-die-gerätetaste--p1) | 5 | Zwei offene Seiten folgen dem Lautsprecher; Ein/Aus-Knopf wie die Gerätetaste | P1 | Gering | ca. 1–2 min |
| [H-32](#h-32--gerät-geht-beim-neustart-offline-und-kommt-ohne-neuladen-zurück--p1) | 5 | Gerät geht beim Neustart offline und kommt ohne Neuladen zurück | P1 | Mittel | ca. 2–4 min |
| [H-33](#h-33--offene-seite-folgt-nach-einem-oct-neustart-wieder-den-änderungen--p1) | 5 | Offene Seite folgt nach einem OCT-Neustart wieder den Änderungen | P1 | Hoch | ca. 1–2 min |
| [H-34](#h-34--am-lautsprecher-geändertes-preset-erscheint-nach-einem-oct-ausfall--p2) | 5 | Am Lautsprecher geändertes Preset erscheint nach einem OCT-Ausfall | P2 | Hoch | ca. 1–3 min |
| [H-35](#h-35--langsamer-browser-live-kanal-wird-beendet-stand-wird-neu-geholt--p3) | 5 | Langsamer Browser: Live-Kanal wird beendet, Stand wird neu geholt | P3 | Gering | einige Minuten |
| [H-36](#h-36--messung-wie-schnell-zeigt-ein-zweiter-browser-eine-änderung--p3) | 5 | Messung: Wie schnell zeigt ein zweiter Browser eine Änderung? | P3 | Gering | ca. 10–20 min mit Standardwerten |
| [H-37](#h-37--wecker-weckt-den-lautsprecher-auf-seinem-preset--p1) | 6 | Wecker weckt den Lautsprecher auf seinem Preset | P1 | Mittel | ca. 4 min |
| [H-38](#h-38--ein-timer-schaltet-ein-und-behält-die-standby-lautstärke--p2) | 6 | Ein-Timer schaltet ein und behält die Standby-Lautstärke | P2 | Gering | ca. 1,5–2 min |
| [H-39](#h-39--sleep-timer-ausblenden-kein-aufwecken-ganze-zone-aus--p1) | 6 | Sleep-Timer: Ausblenden, kein Aufwecken, ganze Zone aus | P1 | Mittel | ca. 6–7 min |
| [H-40](#h-40--sleep-timer-läuft-nach-einem-neustart-von-oct-weiter--p2) | 6 | Sleep-Timer läuft nach einem Neustart von OCT weiter | P2 | Hoch | ca. 3–4 min |
| [H-41](#h-41--zone-die-außerhalb-von-oct-geändert-wird-verschwindet-sofort-aus-oct--p2) | 7 | Zone, die außerhalb von OCT geändert wird, verschwindet sofort aus OCT | P2 | Gering | ca. 3 min |
| [H-42](#h-42--medienserver-auf-einem-lautsprecher-einrichten-erreicht-den-ganzen-haushalt--p2) | 7 | Medienserver auf einem Lautsprecher einrichten erreicht den ganzen Haushalt | P2 | Gering | ca. 1–3 min |
| [H-43](#h-43--medienserver-entfernen-entfernt-ihn-auf-allen-lautsprechern--p2) | 7 | Medienserver entfernen entfernt ihn auf allen Lautsprechern | P2 | Gering | ca. 1–3 min |
| [H-44](#h-44--stereopaar-spielt-das-für-links-gewählte-auch-wenn-rechts-führt--p1) | 7 | Stereopaar spielt das für links Gewählte, auch wenn rechts führt | P1 | Mittel | ca. 5–8 min |
| [H-45](#h-45--server-sicherung-holt-das-testgerät-auf-den-stand-vor-der-kopplung-zurück-phase-3--p1) | 8 | Server-Sicherung holt das Testgerät auf den Stand vor der Kopplung zurück (Phase 3) | P1 | Hoch | ca. 3–5 min |
| [H-46](#h-46--hilfsschritt-testgerät-erneut-koppeln-neuer-sicherungsordner--p1) | 8 | Hilfsschritt: Testgerät erneut koppeln (neuer Sicherungsordner) | P1 | Hoch | ca. 3–4 min |
| [H-47](#h-47--stereopaar-das-am-lautsprecher-aufgelöst-wird-verschwindet-sofort-aus-oct-stellt-beide-lautsprecher-zurück--p2) | 8 | Stereopaar, das am Lautsprecher aufgelöst wird, verschwindet sofort aus OCT (stellt beide Lautsprecher zurück) | P2 | Hoch | ca. 5–10 min |

## 1. Ausrüstung und Netz

### 1.1 Test-PC

- [ ] Node.js 22 und im Ordner `apps/frontend` einmal `npm ci`.
- [ ] Für die Playwright-Specs ein Chromium, das zur Playwright-Version im Repository passt
      (`npx playwright install chromium` im Ordner `apps/frontend`, falls noch keins installiert ist).
- [ ] Für die Python-Hilfsskripte die Backend-Umgebung von `apps/backend` mit allen Abhängigkeiten
      (die Skripte importieren OCT aus diesem Checkout, z. B. den SSH-Client). Ist der Befehl nicht
      `python`, steht er in `CYPRESS_HW_PYTHON`.
- [ ] SSH-Zugang zu jedem Test-Lautsprecher (Port 22) und HTTP-Zugang zu seiner Schnittstelle
      (Port 8090). SSH ist nur offen, solange ein USB-Stick mit der leeren Datei `remote_services`
      im Lautsprecher steckt oder SSH im Assistenten dauerhaft eingeschaltet wurde (siehe
      `docs/TROUBLESHOOTING.md`).
- [ ] Für H-18 und H-19: ein Befehl, der `docker` auf dem Rechner des Test-OCT ausführt
      (`CYPRESS_HW_DOCKER`, z. B. `ssh <user>@<host> docker`), ohne Passwortabfrage.
- [ ] Für H-33, H-34 und H-40: Befehle, die den Test-OCT neu starten, anhalten und starten
      (`CYPRESS_HW_RESTART_CMD`, `CYPRESS_HW_STOP_CMD`, `CYPRESS_HW_START_CMD`), ebenfalls ohne
      Passwortabfrage.

### 1.2 Test-OCT

- [ ] Der Test-OCT läuft mit **genau dem Stand, der getestet werden soll**, und **nie** ist es ein
      produktiver OCT mit echten Nutzerdaten: Mehrere Tests löschen alle Wecker, Zonen oder
      Stereopaare.
- [ ] Die Oberfläche ist frisch gebaut: `npm run build` in `apps/frontend` schreibt nach
      `.out/dist`, der Test-OCT liefert aber `apps/frontend/dist` aus. Kopieren Sie den neuen Build
      dorthin, sonst testen die Specs eine alte Oberfläche (so geschehen am 2026-12-13).
- [ ] `curl -s <OCT>/health` antwortet mit `"status":"healthy"`.
- [ ] `CYPRESS_OCT_URL` ist immer die **LAN-Adresse** des Test-OCT, nie `localhost`, weil die
      Lautsprecher ihn ab Phase 3 unter dieser Adresse erreichen müssen.
- [ ] **Firewall-Regel erst unmittelbar vor H-14 anlegen.** Läuft der Test-OCT hinter einer
      Firewall (z. B. auf einem Windows-PC), braucht es ab Phase 3 eine vorübergehende Regel: nur
      der TCP-Port des Test-OCT, nur Profil „Privat“, nur die IPs der Test-Lautsprecher. H-11 braucht
      das Gegenteil (der Lautsprecher darf den Test-OCT **nicht** erreichen) und läuft deshalb vorher.
      Nach Abschnitt 9 wird die Regel wieder gelöscht.

### 1.3 Lautsprecher

| Rolle | Wofür | Variable |
|---|---|---|
| **Testgerät** | alle Tests | `CYPRESS_HW_DEVICE_ID`, `OCT_HW_SPEAKER_IP` |
| **Zweitgerät** | Gerätesuche, Schlaf-Timer, Zonen, Stereopaare, Haushalt-Medienserver | `CYPRESS_HW_OTHER_DEVICE_ID` |
| **Drittgerät** (optional) | nur H-41 Test 2 (Wechsel zwischen zwei Zonen) | `CYPRESS_HW_THIRD_DEVICE_ID` |

- [ ] Alle Lautsprecher sind freigegebene Test-Lautsprecher, eingeschaltet, im WLAN, Firmware 27.x,
      und auf der Seite „Geräte“ des Test-OCT zu sehen.
- [ ] Die **Lautstärke** steht vor jedem Test auf **1**. Die Firmware hebt sie beim Aufwachen aus
      dem Standby und nach jedem Neustart selbst an (beobachtet: von 1 auf 10). Die Tests setzen sie
      selbst wieder auf 1; nach einem Abbruch tun Sie das von Hand.
- [ ] Vor jedem Test, der etwas abspielt, ist der Lautsprecher im **Standby** und spielt nichts.

### 1.4 Externe Dienste

- **Internet** für TuneIn und RadioBrowser (H-26, H-29, H-30, H-11). Frühere rote Läufe kamen von
  Ausfällen bei RadioBrowser, nicht von OCT.
- **Zwei DLNA-Medienserver** im LAN:
  - **Server A** ist auf dem Testgerät eingerichtet. Ihn brauchen H-25, H-26 und H-27
    (`CYPRESS_HW_DLNA_SERVER` beim Cypress-Lauf).
  - **Server B** ist auf **keinem** Lautsprecher eingerichtet und wird von keinem Preset benutzt.
    Ihn brauchen H-42 und H-43 (dort steht `CYPRESS_HW_DLNA_SERVER` auf Server B). H-43 entfernt
    den Server danach von allen Lautsprechern. Mit Server A darf das nie passieren.

## 2. Umgebungsvariablen

Exportieren Sie die allgemeinen Variablen einmal pro Terminal. Die Freischalter (z. B.
`CYPRESS_HW_REBOOT=1`) setzen Sie **nur** im Aufruf des Tests, der sie braucht; so läuft nie
versehentlich ein Test, der neu startet oder Dateien schreibt.

```bash
cd apps/frontend
export CYPRESS_OCT_URL=http://<LAN-Adresse des Test-OCT>:<Port>
export CYPRESS_HW_DEVICE_ID=<Geräte-ID des Testgeräts>
export OCT_HW_SPEAKER_IP=<IP des Testgeräts>
export CYPRESS_HW_OTHER_DEVICE_ID=<Geräte-ID des Zweitgeräts>
export CYPRESS_HW_PRESET=1                      # Radio-Platz, siehe Abschnitt 3
export CYPRESS_HW_DLNA_PRESET=5                 # leerer Platz, siehe Abschnitt 3
export CYPRESS_HW_DLNA_SERVER="<Server A, wie im DLNA-Reiter angezeigt>"
export CYPRESS_HW_DLNA_FOLDER="Audio > Alben > <Album>"
export CYPRESS_HW_DLNA_TRACK="Audio > Alben > <anderes Album> > <Titel>"
export CYPRESS_HW_TUNEIN_STATION="<TuneIn-Sender mit Titelanzeige>"
export CYPRESS_HW_RADIOBROWSER_STATION="<RadioBrowser-Sender>"
export CYPRESS_HW_PRESET_KINDS="hls:3,dlna-folder:4"   # Beispiel, siehe Abschnitt 3
export CYPRESS_HW_PYTHON=python                 # Python mit den Backend-Abhängigkeiten (inkl. asyncssh)
export CYPRESS_HW_DOCKER="ssh <user>@<host> docker"   # nur H-18, H-19
export CYPRESS_HW_CONTAINER=opencloudtouch-test # nur H-18, H-19
```

Für das Zweitgerät gibt es keine allgemeine IP-Variable: Wo ein Hilfsskript mit ihm arbeitet, setzt
der Eintrag `OCT_HW_SPEAKER_IP=<IP-Zweitgerät>` nur für diesen Aufruf.

| Variable | Bedeutung |
|---|---|
| `CYPRESS_OCT_URL` | Adresse des Test-OCT im LAN. Liefert Oberfläche und Schnittstelle. |
| `CYPRESS_HW_DEVICE_ID` | Geräte-ID des Testgeräts (Seite „Geräte“ oder `GET /api/devices`). |
| `OCT_HW_SPEAKER_IP` | IP des Lautsprechers, mit dem die Python-Hilfsskripte per SSH arbeiten. Sie haben keinen Standardwert und arbeiten mit keiner anderen Adresse. |
| `CYPRESS_HW_OTHER_DEVICE_ID`, `CYPRESS_HW_THIRD_DEVICE_ID` | Geräte-IDs von Zweit- und Drittgerät. |
| `CYPRESS_HW_PRESET` | Preset-Platz 1-6. Für fast alle Tests ein Platz **mit Radiosender**; nur H-20 braucht einen **leeren** Platz (dort nur im Aufruf auf 6 setzen). |
| `CYPRESS_HW_DLNA_PRESET` | Leerer Platz, den H-27 beschreibt und wieder leert. Darf weder `CYPRESS_HW_PRESET` noch ein Platz aus `CYPRESS_HW_PRESET_KINDS` sein. |
| `CYPRESS_HW_PRESET_KINDS` | Liste `art:platz`, Arten `hls`, `mp3`, `dlna-folder`, `dlna-track`, `unsupported`. |
| `CYPRESS_HW_DLNA_SERVER`, `CYPRESS_HW_DLNA_FOLDER`, `CYPRESS_HW_DLNA_TRACK` | Medienserver und Pfade, wie der DLNA-Reiter sie anzeigt, vom Wurzelordner aus, getrennt durch `>`. Jeder Ordner im Pfad muss unter den ersten 50 Einträgen seines Elternordners stehen. |
| `CYPRESS_HW_TUNEIN_STATION`, `CYPRESS_HW_RADIOBROWSER_STATION` | Suchbegriff und Treffer für je einen Sender. H-26 prüft den Neustart desselben Senders nur, wenn beide denselben Namen tragen. |
| `CYPRESS_HW_REBOOT=1` | Freischalter für alle Tests, die einen Lautsprecher neu starten. |
| `CYPRESS_HW_WIZARD`, `CYPRESS_HW_RESTORE`, `CYPRESS_HW_SERVER_BACKUP`, `CYPRESS_HW_MARGE`, `CYPRESS_HW_ALARM`, `CYPRESS_HW_SLEEP`, `CYPRESS_HW_WAKE`, `CYPRESS_HW_ZONE`, `CYPRESS_HW_STEREO`, `CYPRESS_HW_DISCOVERY`, `CYPRESS_HW_MULTICAST` | Freischalter einzelner Tests; Werte stehen im jeweiligen Eintrag. |
| `CYPRESS_HW_STAY_PAIRED=1` | Der Einrichtungsassistent-Test lässt den Lautsprecher danach mit dem Test-OCT gekoppelt, statt ihn zurückzusetzen. |
| `CYPRESS_HW_BACKUP_DIR`, `CYPRESS_HW_OTHER_BACKUP_DIR` | **Nie global exportieren:** drei Specs benutzen den Namen mit verschiedener Bedeutung (H-12, H-13/H-45, H-14/H-46/H-47), und `wizard-pairing.spec.ts` überschreibt seinen Ordner bei jedem Lauf ohne Rückfrage. Sicherungsordner der Tests. **Ein eigener Ordner pro Lautsprecher und Zweck**, siehe H-14 und H-46. Geben Sie **absolute Pfade** an: Einige Specs reichen den Pfad an `hw_speaker.py` weiter, das in `apps/backend` läuft, sodass ein relativer Pfad dort auf einen anderen Ordner zeigt. |
| `CYPRESS_HW_HOUSEHOLD` | Erwartete ID des gemeinsamen Haushaltskontos von OCT (H-15). |
| `CYPRESS_HW_RESTART_CMD`, `CYPRESS_HW_STOP_CMD`, `CYPRESS_HW_START_CMD` | Shell-Befehle, die den Test-OCT neu starten, anhalten, starten. |
| `CYPRESS_HW_DOCKER`, `CYPRESS_HW_CONTAINER` | Befehlspräfix für `docker` auf dem Rechner des Test-OCT und Name des Containers (Standard `opencloudtouch-test`). |
| `CYPRESS_HW_NATIVE_SLOT` | Optional für H-14: ein Platz mit einem Preset einer Quelle, die OCT nicht nachbildet. |
| `CYPRESS_HW_PYTHON` | Python-Befehl für die Hilfsskripte, Standard `python`. |
| `OCT_URL`, `OCT_HW_DEVICE_ID`, `OCT_HW_SYNCS` | Nur H-35 (Python-Skript, eigene Namen). |
| `CYPRESS_HW_WRITE_DEVICE_IDS`, `CYPRESS_HW_RESET_PRESET` | Nur H-36 (Messung). |
| `OCT_DISCOVERY_INTERFACE` | Optional für H-07: Netzwerkschnittstelle für die mDNS-Suche. |

## 3. Preset-Belegung

Der Lautsprecher hält jeden Inhalt auf **genau einem** Platz. Wird derselbe Sender oder dasselbe
Album auf einem zweiten Platz gespeichert, verschwindet er still vom ersten. Deshalb braucht jeder
Test „seinen“ Platz und eigenen Inhalt. Empfohlene Belegung des Testgeräts vor Phase 4:

| Platz | Inhalt | Benutzt von |
|---|---|---|
| 1 | Radiosender (TuneIn oder Internetradio) | `CYPRESS_HW_PRESET` für alle Radio-Tests. H-29 und H-30 überschreiben ihn mit einem anderen Radiosender; danach ist er weiter ein Radio-Platz. |
| 2 | zweiter Radiosender | H-24 (spielt die ersten zwei gefüllten Plätze) |
| 3, 4 | Inhalte für `CYPRESS_HW_PRESET_KINDS` (z. B. HLS-Sender, DLNA-Album) | H-25 |
| 5 | **leer** | `CYPRESS_HW_DLNA_PRESET` (H-27) |
| 6 | **leer** | H-20 (`CYPRESS_HW_PRESET=6` nur in diesem Aufruf) |

Das DLNA-Album aus `CYPRESS_HW_DLNA_FOLDER` und der Titel aus `CYPRESS_HW_DLNA_TRACK` dürfen auf
keinem Platz liegen, auch nicht als `dlna-folder` in `CYPRESS_HW_PRESET_KINDS`. Die Sender aus
`CYPRESS_HW_TUNEIN_STATION` und `CYPRESS_HW_RADIOBROWSER_STATION` dürfen nicht auf Platz 2 bis 4
liegen, sonst leeren H-29 und H-30 diese Plätze.

Für H-44 (Stereopaar) muss derselbe Platz `CYPRESS_HW_PRESET` auf dem **Zweitgerät leer** sein.

## 4. Regeln für jeden Lauf

1. **Immer nur ein Test gleichzeitig.** Playwright startet Dateien sonst parallel; deshalb steht in
   jedem Aufruf `--workers=1`. Cypress läuft ohnehin nacheinander.
2. **Kein automatischer zweiter Versuch.** Die Konfigurationen setzen `retries: 0`, weil ein zweiter
   Versuch den Lautsprecher noch einmal starten würde. Wiederholen Sie einen Test erst, wenn Sie den
   Ausgangszustand nach dem Abschnitt „Aufräumen und bei Abbruch“ wiederhergestellt haben.
3. **Vor jedem Test:** Lautsprecher im Standby, Lautstärke 1, kein anderer Test läuft, kein anderer
   Browser bedient den Lautsprecher.
4. **Nach einem Fehler:** Phase anhalten, den Abschnitt „Aufräumen und bei Abbruch“ des Eintrags
   abarbeiten, Fehler mit Datum, Ausgabe und `docker logs --since 10m <Container>` festhalten.
5. **Übersprungen ist nicht bestanden.** Prüfen Sie in der Ausgabe, dass der Test wirklich gelaufen
   ist. Meist fehlt ein Freischalter oder der Lautsprecher war nicht im Standby.
6. Berichte und Messdateien landen unter `.out/` im Repository-Wurzelverzeichnis.

## Phase 1: Schnelltest ohne Veränderung am Lautsprecher

Diese Tests lesen nur oder ändern nur Einstellungen in OCT, die sie selbst zurücksetzen. Sie
zeigen in wenigen Minuten, ob der Test-OCT, das Netz und der neue Build grundsätzlich funktionieren.
Schlägt hier etwas fehl, lohnt sich keine spätere Phase.

**Zustand vorher:** Test-OCT läuft mit frischem Build; Testgerät (für H-08 auch Zweitgerät) auf der
Seite „Geräte“ sichtbar; Lautsprecher dürfen gekoppelt sein oder nicht.

### H-01 — Jede Seite nennt sich im Browser-Tab · P1

**Worum es geht.** Jede Seite von OCT soll im Browser-Tab ihren eigenen Namen tragen, zum Beispiel „Wecker – OpenCloudTouch“. Das hilft allen, die viele Tabs offen haben, und ist eine Barrierefreiheits-Anforderung (WCAG 2.4.2): Ein Bildschirmleser, also ein Programm, das Blinden die Seite vorliest, sagt zuerst den Seitentitel an. Ohne eigenen Titel sehen alle Tabs gleich aus, und wer auf einen Bildschirmleser angewiesen ist, weiß nicht, auf welcher Seite er gerade ist. Der Test öffnet jede Seite auf Deutsch und prüft außerdem, dass sich der Titel auch beim Wechsel innerhalb der App (ohne vollständiges Neuladen) ändert.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/page-title.spec.ts` |
| **Nachtest-Fall** | T59 |
| **Lautsprecher** | keiner |
| **Verändert** | nur lesend |
| **Risiko** | gering |
| **Dauer** | ca. 1 Minute (Schätzung; 11 Einzeltests) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`. Ohne diese Variable überspringt sich der Test.
- Spec und Seitentitel kommen mit dem Branch `fix/page-title-per-route`; bis zu dessen Merge gibt es die Datei nur dort. Der Test-OCT liefert diesen Stand aus: frischen Build (`npm run build`, Ausgabe in `.out/dist`) nach `apps/frontend/dist` kopiert, sonst wird eine alte Oberfläche geprüft.
- Die Oberflächensprache wird vom Test selbst auf Deutsch gestellt (`localStorage` `oct-lang` = `de`); Sie müssen nichts umstellen.
- Auf der Startseite `/` gibt es einen Link „Wecker“ (Navigation).

**Aufruf**
```bash
cd apps/frontend
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/page-title.spec.ts
```

**Ablauf**
1. Für jede der zehn Adressen `/`, `/multiroom`, `/alarms`, `/settings`, `/diagnostics`, `/recovery/emergency`, `/recovery/backups`, `/about`, `/licenses`, `/does-not-exist` öffnet der Test die Seite und wartet bis zu 15 s auf den erwarteten Titel.
2. Navigationstest: öffnet `/`, wartet bis zu 15 s auf den Titel der Startseite, klickt den ersten Link „Wecker“ und prüft den neuen Titel.

**Erwartetes Ergebnis**
- `/` → „Geräte – OpenCloudTouch“
- `/multiroom` → „Multi-Room Zonen – OpenCloudTouch“
- `/alarms` → „Wecker – OpenCloudTouch“
- `/settings` → „Einstellungen – OpenCloudTouch“
- `/diagnostics` → „Diagnose – OpenCloudTouch“
- `/recovery/emergency` → „Notfall-Wiederherstellung – OpenCloudTouch“
- `/recovery/backups` → „Sicherungen auf dem OCT-Server – OpenCloudTouch“
- `/about` → „Info – OpenCloudTouch“
- `/licenses` → „Open-Source Lizenzen – OpenCloudTouch“
- `/does-not-exist` → „Seite nicht gefunden – OpenCloudTouch“
- Nach dem Klick auf „Wecker“ auf der Startseite lautet der Titel „Wecker – OpenCloudTouch“.
- Ausgabe: 11 Tests bestanden.

**Aufräumen und bei Abbruch**
- Nichts zu tun: Der Test ändert nichts.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-02 — Firmware-Verzeichnis zeigt nie auf Bose-Downloads · P1

**Worum es geht.** SoundTouch-Lautsprecher fragen regelmäßig bei einem Server nach, welche Firmware-Versionen (Betriebssoftware des Lautsprechers) es gibt und wo man sie herunterlädt. OCT beantwortet diese Frage anstelle der abgeschalteten Bose-Cloud. Stünde in dieser Antwort eine Bose-Downloadadresse, könnte ein Lautsprecher eine ungewollte Firmware laden und installieren, die mit OCT nicht mehr zusammenarbeitet. Der Test prüft, dass jede Downloadadresse in OCTs Antwort auf OCT selbst zeigt.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/firmware-index.cy.ts` |
| **Nachtest-Fall** | T10 |
| **Lautsprecher** | keiner (der Lautsprecher wird nicht angesprochen, es wird keine Update-Prüfung ausgelöst) |
| **Verändert** | nur lesend |
| **Risiko** | gering |
| **Dauer** | ca. 10 Sekunden (Schätzung) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`. Ohne diese Variable überspringt sich der Test.
- Der Test-OCT läuft und ist vom Test-PC erreichbar. Ein frischer Oberflächen-Build ist hier nicht nötig (nur eine Schnittstellenabfrage).
- `CYPRESS_OCT_URL` nennt den Test-OCT in derselben Form (IP oder Name, mit Port), in der OCT seine eigene Adresse in die Antwort schreibt; sonst schlägt die dritte Prüfung fehl (abgeleitet aus dem Code, nicht belegt).

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/firmware-index.cy.ts
```

**Ablauf**
1. Fragt `GET <OCT>/updates/soundtouch` ab (das Firmware-Verzeichnis).
2. Sammelt alle Angaben `HTTPHOST="…"` aus der Antwort.

**Erwartetes Ergebnis**
- Es gibt mindestens einen `HTTPHOST`-Eintrag („releases in the index“).
- Kein `HTTPHOST` enthält `bose.com`.
- Jeder `HTTPHOST` enthält Host und Port aus `CYPRESS_OCT_URL`.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Nichts zu tun.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-03 — Hinweis bei unterbrochener Verbindung und offline, mit Wiederverbindung · P2

**Worum es geht.** Die OCT-Seite hält eine ständig offene „Live-Leitung“ zum OCT-Server (einen Ereignisstrom, über den der Server Änderungen wie Lautstärke, Wiedergabe und Presets sofort meldet). Bricht diese Leitung ab, muss die Seite das sagen, sonst zeigt sie unbemerkt veraltete Zustände an. Der erste Test kappt die Leitung im Browser und prüft, dass ein Hinweis erscheint, nach einer Weile ein Knopf „Jetzt verbinden“ angeboten wird und die Seite sich danach erholt. Der zweite Test schaltet das Netzwerk des Browsers ab und erwartet einen Offline-Hinweis, der von selbst verschwindet, sobald das Netz zurück ist.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/connection-banner.spec.ts` |
| **Nachtest-Fall** | T54, T55 |
| **Lautsprecher** | keiner (der Test spricht keinen Lautsprecher an; abgeleitet: es wird keine Geräte-ID benutzt) |
| **Verändert** | nur lesend (die Sperre und der Offline-Zustand gelten nur im Testbrowser) |
| **Risiko** | gering |
| **Dauer** | ca. 1 Minute (Schätzung) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`. Ohne diese Variable überspringt sich der Test.
- Frischer Build in `apps/frontend/dist`.
- Auf der Startseite `/` ist zu Beginn kein Verbindungshinweis zu sehen (der Test prüft das; ein bereits sichtbarer Hinweis lässt ihn scheitern).

**Aufruf**
```bash
cd apps/frontend
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/connection-banner.spec.ts
```

**Ablauf**
1. Test 1: Der Browser fängt alle Anfragen an `**/api/events/device-stream*` ab und lässt sie vorerst durch.
2. Öffnet `<OCT>/`, prüft: kein Verbindungshinweis (`connection-banner`).
3. Schaltet die Sperre ein (Anfragen an den Ereignisstrom werden abgebrochen) und lädt die Seite neu.
4. Wartet bis zu 15 s auf den Hinweis mit „Verbindung zu OCT unterbrochen“; prüft sofort, dass noch kein Knopf „Jetzt verbinden“ da ist.
5. Wartet bis zu 30 s auf den Knopf „Jetzt verbinden“ (laut Code nach etwa 10 s ohne Verbindung).
6. Hebt die Sperre auf, klickt „Jetzt verbinden“ und wartet bis zu 15 s, bis der Hinweis verschwunden ist.
7. Test 2: Öffnet `<OCT>/`, prüft: kein Hinweis.
8. Schaltet den Browser offline und wartet bis zu 5 s auf einen Hinweis mit „offline“.
9. Schaltet den Browser wieder online und wartet bis zu 10 s, bis der Hinweis verschwunden ist.

**Erwartetes Ergebnis**
- Test 1: Zu Beginn kein Hinweis; danach enthält der Hinweis „Verbindung zu OCT unterbrochen“; anfangs kein Knopf „Jetzt verbinden“; der Knopf erscheint innerhalb von 30 s; nach dem Klick ist der Hinweis innerhalb von 15 s weg.
- Test 2: Innerhalb von 5 s enthält der Hinweis „offline“ (der vollständige Titel im Code lautet „Dieses Gerät ist offline“); innerhalb von 10 s nach dem Wiederverbinden ist er weg.
- Ausgabe: 2 Tests bestanden.

**Aufräumen und bei Abbruch**
- Nichts zu tun: Alles geschieht nur im Testbrowser, der danach geschlossen wird.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-04 — Diagnose „Gerät prüfen“ und Bericht ohne persönliche Daten · P2

**Worum es geht.** Auf der Diagnose-Seite kann man einen Lautsprecher mit einem Klick prüfen: Antwortet er, ist er wirklich das erwartete Gerät, sind Netzwerk und Cloud-Dienste eingerichtet, ist eine Sprache gesetzt. Den exportierten Bericht schicken Nutzer oft weiter, wenn sie Hilfe suchen; er darf deshalb keine privaten Daten wie die IP-Adresse des Lautsprechers, die Kontonummer, die volle Geräte-ID oder den WLAN-Namen enthalten. Ohne diesen Test könnte eine kaputte Prüfung falsche Befunde melden oder ein Support-Bericht persönliche Netzwerkdaten verraten.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/diagnosis.cy.ts` |
| **Nachtest-Fall** | T01, T17, T18, T35, T40 |
| **Lautsprecher** | Testgerät, eingeschaltet oder Standby (der Code verlangt keinen bestimmten Zustand) |
| **Verändert** | nur lesend |
| **Risiko** | gering |
| **Dauer** | ca. 30 Sekunden (Schätzung) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`. Ohne diese Variablen überspringt sich der Test.
- Das Testgerät steht in der Geräteliste des Test-OCT und ist erreichbar.
- Der Test-PC erreicht den Lautsprecher direkt unter `http://<IP>:8090/networkInfo`.
- Frischer Build in `apps/frontend/dist`.
- Der Lautsprecher hat höchstens einen gemeldeten Gerätefehler (sonst stimmt die Anzahl der Befunde nicht).

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/diagnosis.cy.ts
```

**Ablauf**
1. Liest `GET <OCT>/api/devices/<ID>` und merkt sich IP-Adresse und Kontonummer (`marge_account_uuid`).
2. Öffnet `/diagnostics`, wartet bis zu 20 s auf den Diagnoseblock des Geräts und klickt dessen Knopf „Gerät prüfen“.
3. Wartet bis zu 20 s auf die Befundliste und prüft sie.
4. Prüft, dass der Export-Link („Bericht exportieren“) ein `download`-Attribut hat.
5. Lädt den Bericht über `GET <OCT>/api/diagnostics/devices/<ID>/export` und durchsucht ihn.
6. Liest den WLAN-Namen (SSID) über `http://<IP>:8090/networkInfo` und durchsucht den Bericht erneut danach.

**Erwartetes Ergebnis**
- 10 oder 11 Befunde (der elfte nur, wenn der Lautsprecher einen Gerätefehler gemeldet hat).
- Der Netzwerk-Befund ist nicht `network.unknown`, der Dienste-Befund nicht `services.unknown`, der Sprach-Befund nicht `language.unknown`.
- Die Befunde `reachable.ok` und `identity.ok` sind vorhanden.
- Die Befunde sind nach Schwere sortiert: Problem, Warnung, unbekannt, in Ordnung.
- Bericht: wird als Datei angeboten (`content-disposition` enthält `attachment`); enthält weder die IP-Adresse noch die ersten 8 Zeichen der Geräte-ID noch die Kontonummer (falls vorhanden) noch den WLAN-Namen; ist kleiner als 64 KiB.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Nichts zu tun.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-05 — Quellentasten passen zur Quellenliste des Lautsprechers · P2

**Worum es geht.** Die Gerätekarte zeigt Tasten für Quellen wie Presets, Bluetooth und AUX (Kabeleingang). Nicht jedes SoundTouch-Modell hat jede Quelle: Der SoundTouch 300 hat keinen AUX-Eingang, der Portable kein Bluetooth. Eine Taste für eine fehlende Quelle wäre ein Knopf, der stillschweigend nichts tut. Der Test prüft, dass OCT genau die Tasten zeigt, deren Quellen der Lautsprecher selbst meldet.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/source-keys.cy.ts` |
| **Nachtest-Fall** | T02, T20 |
| **Lautsprecher** | Testgerät, eingeschaltet oder Standby |
| **Verändert** | am Lautsprecher nur lesend; OCT gleicht seine Gerätedaten ab (`POST /api/devices/sync`, schreibt in die OCT-Datenbank, abgeleitet) |
| **Risiko** | gering |
| **Dauer** | ca. 30 Sekunden (Schätzung) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`. Ohne diese Variablen überspringt sich der Test.
- Das Testgerät ist in OCT bekannt und erreichbar; der Test-PC erreicht `http://<IP>:8090/sources`.
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/source-keys.cy.ts
```

**Ablauf**
1. Startet den Geräteabgleich von OCT (`POST <OCT>/api/devices/sync`), weil OCT die Quellenliste nur bei Suche oder Abgleich auffrischt.
2. Liest die IP-Adresse aus `GET <OCT>/api/devices/<ID>`.
3. Liest `http://<IP>:8090/sources` und sammelt die Quellennamen (ohne Doppelte).
4. Liest `GET <OCT>/api/devices/<ID>/capabilities`.
5. Öffnet `/?device=<ID>` und wartet bis zu 20 s auf die Presets-Taste.

**Erwartetes Ergebnis**
- Die Quellenliste in OCT (`listed_sources`) ist sortiert gleich der Quellenliste des Lautsprechers.
- Die Presets-Taste (`source-presets`) ist vorhanden.
- Die Bluetooth-Taste (`source-bluetooth`) ist genau dann vorhanden, wenn der Lautsprecher `BLUETOOTH` meldet.
- Die AUX-Taste (`source-aux`) ist genau dann vorhanden, wenn der Lautsprecher `AUX` meldet.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Nichts zu tun.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-06 — Preset-Plätze erscheinen beim Laden nicht fälschlich leer · P2

**Worum es geht.** Beim Öffnen der Geräteseite holt OCT die sechs Lieblingsplätze (Presets) des Lautsprechers. Würde die Seite kurz alle Plätze als „leer“ zeichnen, bevor die Antwort da ist, könnte ein schneller Nutzer auf einen belegten Platz tippen und bekäme den Dialog „hier etwas speichern“, womöglich mit Überschreiben des Senders. Der Test beobachtet die Seite während des Ladens und schlägt fehl, wenn irgendein Platz leer erscheint, bevor das erste echte Preset angezeigt wird.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/preset-load.cy.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | Testgerät, Zustand egal |
| **Verändert** | nur lesend |
| **Risiko** | gering |
| **Dauer** | ca. 20 Sekunden (Schätzung) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`. Ohne diese Variablen überspringt sich der Test.
- Auf dem Lautsprecher ist mindestens ein Preset belegt (laut Rahmenteil-Belegung Platz 1).
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/preset-load.cy.ts
```

**Ablauf**
1. Vor dem Laden der Seite richtet der Test einen Beobachter ein: Solange noch kein belegter Platz (`preset-play-*`) zu sehen ist, notiert er jeden leer gezeichneten Platz (`preset-empty-*`).
2. Öffnet `/?device=<ID>`.
3. Wartet bis zu 20 s auf die Preset-Liste (`preset-list`) und dann bis zu 20 s, bis die Ladeanzeige (`loading-indicator`) verschwunden ist.

**Erwartetes Ergebnis**
- Die Liste „leer vor der Antwort“ ist leer (Länge 0).
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Nichts zu tun.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-07 — mDNS-Suche findet das Testgerät · P3

**Worum es geht.** OCT findet Lautsprecher im Heimnetz auf zwei Wegen: über die ältere SSDP-Suche und über mDNS (die „Bonjour“-artige Namensabfrage, die auch die Bose-App benutzt). Fällt eine Antwort auf einem Weg aus, findet der andere den Lautsprecher trotzdem, sodass Lautsprecher nicht zufällig aus der Gerätesuche verschwinden. Dieses Skript sendet genau die Abfrage, die OCT sendet, und prüft, dass das Testgerät mit der richtigen ID und Adresse antwortet. Es hört nur zu und ändert nichts.

| | |
|---|---|
| **Datei** | `apps/backend/scripts/hw_mdns.py` |
| **Nachtest-Fall** | T44 |
| **Lautsprecher** | Testgerät, eingeschaltet oder Standby |
| **Verändert** | nur lesend |
| **Risiko** | gering |
| **Dauer** | ca. 5 Sekunden (Schätzung; die Abfrage dauert 3 s) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `OCT_HW_SPEAKER_IP`. Ohne diese Variable bricht das Skript mit einem Fehler (`KeyError`) ab; es überspringt sich nicht.
- Python-Umgebung des Backends (das Skript lädt OCTs Suchcode aus diesem Checkout).
- Der Test-PC ist im selben Netz wie die Lautsprecher (Multicast-Nachrichten müssen sie erreichen); `http://<IP>:8090/info` ist erreichbar.
- Ein laufender Test-OCT ist nicht nötig.
- Auf einem PC mit mehreren Netzwerkkarten (Docker, WSL, VPN): optional `OCT_DISCOVERY_INTERFACE` auf die LAN-Adresse bzw. Schnittstelle setzen.

**Aufruf**
```bash
cd apps/backend
# optional auf PCs mit mehreren Netzwerkkarten: OCT_DISCOVERY_INTERFACE=<LAN-Adresse> \
python scripts/hw_mdns.py
```

**Ablauf**
1. Liest `http://<IP>:8090/info` und entnimmt die 12-stellige Geräte-ID (`deviceID`).
2. Sendet OCTs mDNS-Abfrage und sammelt 3 s lang die Antworten.
3. Sucht das Testgerät in den Antworten und vergleicht dessen Adresse mit `OCT_HW_SPEAKER_IP`.

**Erwartetes Ergebnis**
- Ausgabe `speakers answering: <Anzahl>; test speaker <ID>: {…}` und danach `OK`; Rückgabewert 0.
- Fehlerfall: `FAIL: the test speaker is missing or has another address`, Rückgabewert 1.

**Aufräumen und bei Abbruch**
- Nichts zu tun.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-08 — Lautsprecher finden: Nachfrage an bekannter Adresse, Netzwerksuche, Ankündigung · P2

**Worum es geht.** OCT muss die Lautsprecher im Heimnetz finden, und zwar auf drei Wegen: Es fragt jeden schon bekannten Lautsprecher direkt an seiner gespeicherten Adresse, es schickt eine netzweite Suche (Multicast, eine Nachricht, die alle Geräte im Netz empfangen), und es hört auf die „Ich bin da“-Ankündigungen, die Lautsprecher etwa alle 30 s senden. Diese Tests prüfen jeden Weg, damit ein Lautsprecher nach einem Adresswechsel oder auf PCs mit mehreren Netzwerkkarten nicht verloren geht. Die Tests 2 und 3 lassen OCT jeden antwortenden Lautsprecher einlesen; sie dürfen daher nur in einem Netz laufen, in dem ausschließlich freigegebene Testlautsprecher stehen.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/discovery.spec.ts` |
| **Nachtest-Fall** | T32 (Test 1), T33 (Test 2), T34 (Test 3) |
| **Lautsprecher** | zwei: Testgerät und Zweitgerät, beide eingeschaltet oder Standby |
| **Verändert** | Lautsprecher nur lesend. Im Test-OCT: Test 1 nimmt die IP des Zweitgeräts kurz aus der Liste der manuellen IPs (wird zurückgeschrieben) und startet einen Abgleich; Test 3 löscht den Geräteeintrag des Zweitgeräts in OCT und erwartet, dass er von selbst zurückkommt |
| **Risiko** | mittel (Geräteeintrag des Zweitgeräts in OCT wird gelöscht; was dabei sonst verloren geht, ist nicht belegt) |
| **Dauer** | ca. 2 Minuten (Schätzung; Test 1 bis 30 s, Test 3 wartet bis zu 75 s) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_OTHER_DEVICE_ID`. Ohne diese oder ohne `CYPRESS_HW_DISCOVERY=1` überspringt sich die ganze Datei; ohne `CYPRESS_HW_MULTICAST=1` überspringen sich Test 2 und 3.
- Beide Lautsprecher stehen in der Geräteliste des Test-OCT (für das Zweitgerät prüft der Test das) und sind erreichbar.
- Für Test 2 und 3: Im Netz stehen nur freigegebene Lautsprecher. Der OCT-Rechner nimmt eingehende UDP-Pakete der Lautsprecher an (unter Windows eine Firewall-Regel). Auf einem OCT-Rechner mit mehreren Netzwerkkarten ist im Test-OCT `OCT_DISCOVERY_INTERFACE` auf die LAN-Adresse gesetzt, sonst nimmt OCT die Adresse der Standardroute.
- Test 3 verlässt sich darauf, dass das Zweitgerät sich etwa alle 30 s ankündigt.
- Das Zweitgerät ist noch nicht mit diesem OCT gekoppelt (empfohlen, weil Test 3 seinen Geräteeintrag löscht; siehe Notizen).

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_DISCOVERY=1 CYPRESS_HW_MULTICAST=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/discovery.spec.ts
```

**Ablauf**
1. Test 1: Liest `GET /api/devices`, findet das Zweitgerät und merkt sich dessen Zeitpunkt „zuletzt gesehen“ (`last_seen`).
2. Liest die manuellen IPs (`GET /api/settings/manual-ips`) und speichert die Liste ohne die IP des Zweitgeräts.
3. Startet `POST /api/devices/sync` und prüft, dass kein Gerät fehlgeschlagen ist.
4. Liest die Geräteliste erneut und vergleicht `last_seen` des Zweitgeräts.
5. Schreibt die ursprüngliche Liste der manuellen IPs zurück (immer, auch bei Fehler).
6. Test 2: Ruft `GET /api/devices/discover` (Netzwerksuche) und sucht darin die IPs beider Lautsprecher.
7. Test 3: Löscht das Zweitgerät in OCT (`DELETE /api/devices/<ID-Zweitgerät>`) und fragt alle 3 s bis zu 75 s die Geräteliste ab, bis es wieder darin steht. Fehlt es danach noch, startet der Test einen Abgleich.

**Erwartetes Ergebnis**
- Test 1: Zweitgerät in OCT bekannt; Abgleich meldet `failed: 0`; `last_seen` hat sich geändert („probed by unicast at its stored address“).
- Test 2: Beide IP-Adressen stehen im Suchergebnis.
- Test 3: Das Löschen gelingt; das Zweitgerät steht innerhalb von 75 s wieder in der Liste, ohne dass gesucht wurde (von Hand gemessen: 21 s).
- Ausgabe: 3 Tests bestanden (ohne `CYPRESS_HW_MULTICAST=1`: 1 bestanden, 2 übersprungen).

**Aufräumen und bei Abbruch**
- Der Test schreibt die manuellen IPs selbst zurück und startet bei Test 3 notfalls einen Abgleich.
- Abbruch in Test 1: unter „Einstellungen“ die IP des Zweitgeräts wieder als manuelle IP eintragen.
- Abbruch in Test 3: auf „Geräte“ die Suche starten oder `curl -s -X POST "$CYPRESS_OCT_URL/api/devices/sync"`; danach prüfen, dass das Zweitgerät wieder in der Liste steht.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-09 — Ausgeblendeter Medienserver bleibt nach dem Neuladen ausgeblendet · P3

**Worum es geht.** Ein Medienserver (DLNA: ein Gerät im Heimnetz wie ein NAS oder eine FRITZ!Box, das Musikdateien bereitstellt) lässt sich in den OCT-Einstellungen ausblenden, damit er den Quellen-Dialog nicht überfüllt. Der Test prüft, dass der Schalter „im Quellendialog anzeigen“ wirklich auf dem Server gespeichert wird und ein Neuladen der Seite übersteht. Ohne diese Prüfung würde ein Nutzer einen Server ausblenden und ihn beim nächsten Besuch wieder vorfinden.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/dlna-hidden.spec.ts` |
| **Nachtest-Fall** | T48 |
| **Lautsprecher** | keiner; ein Medienserver im Netz |
| **Verändert** | in OCT die Einstellung „ausgeblendet“ des ersten gefundenen Medienservers (am Ende wieder eingeblendet); am Lautsprecher und am Medienserver nichts |
| **Risiko** | gering |
| **Dauer** | ca. 30 Sekunden plus Medienserver-Suche (Schätzung) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`. Ohne diese Variable überspringt sich der Test.
- Mindestens ein Medienserver ist für den Test-OCT auffindbar (`GET /api/dlna/search-settings?discover=true` liefert etwas), sonst überspringt sich der Test („no media server in the network“). Der Test nimmt den ersten Server der Liste.
- Frischer Build in `apps/frontend/dist`.
- Hinweis: War dieser Server vorher absichtlich ausgeblendet, ist er nach dem Test eingeblendet. Notieren Sie vorher unter „Einstellungen“ den Zustand.

**Aufruf**
```bash
cd apps/frontend
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/dlna-hidden.spec.ts
```

**Ablauf**
1. Sucht die Medienserver und merkt sich die Kennung (`server_id`) des ersten.
2. Blendet ihn über die Schnittstelle ein (`PUT /api/dlna/servers/<id>/hidden` mit `hidden: false`).
3. Öffnet `/settings`, findet die Zeile des Servers und dessen Schalter mit dem Namen „<Servername> im Quellendialog anzeigen“; prüft: eingeschaltet.
4. Klickt den Schalter; prüft: ausgeschaltet.
5. Lädt die Seite neu; prüft: weiterhin ausgeschaltet.
6. Zum Schluss blendet der Test den Server wieder ein.

**Erwartetes Ergebnis**
- Der Schalter „… im Quellendialog anzeigen“ ist vor dem Klick an (`aria-checked="true"`), nach dem Klick aus (`aria-checked="false"`) und nach dem Neuladen weiterhin aus.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Der Test blendet den Server am Ende selbst wieder ein.
- Bei Abbruch: unter „Einstellungen“ beim Medienserver den Schalter „… im Quellendialog anzeigen“ wieder einschalten. War der Server vor dem Test ausgeblendet, blenden Sie ihn von Hand wieder aus.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

## Phase 2: Sicherung und Tests vor der Kopplung

Ab hier werden Systemdateien der Lautsprecher geändert. Deshalb steht am Anfang die Sicherung jedes
beteiligten Lautsprechers (H-10); ohne sie beginnt keine weitere Phase. Danach folgen die Tests, die
einen Lautsprecher brauchen, der **noch nicht** mit dem Test-OCT gekoppelt ist.

**Zustand vorher:** Test- und Zweitgerät sind **nicht** mit dem Test-OCT eingerichtet (ihre
Dienstadresse zeigt nicht auf den Test-OCT). Ist das Testgerät schon gekoppelt, stellen Sie es
zuerst aus einer früheren Sicherung wieder her oder überspringen H-11 und H-13 und vermerken das.

### H-10 — Hilfsschritt: Sicherung jedes beteiligten Lautsprechers · P1

**Worum es geht.** Mehrere der folgenden Tests schreiben Konfigurationsdateien direkt auf dem Lautsprecher um (wo er seinen Cloud-Server sucht, seine hosts-Datei, seine Zeitserver) und starten ihn neu. Dieser Schritt kopiert diese Dateien vorher vom Lautsprecher auf den Test-PC, damit ein abgebrochener Test den Lautsprecher nie dauerhaft auf einen Testserver zeigen lässt: Mit derselben Sicherung schreiben Sie die Dateien byte-genau zurück. Das Hilfsskript spricht den Lautsprecher über SSH an (eine entfernte Kommandozeile) und nur über die eine Adresse in `OCT_HW_SPEAKER_IP`; ohne Adresse verweigert es die Arbeit. Dieser Schritt ist Pflicht vor Phase 2, für das Testgerät und für das Zweitgerät, jeweils in einem eigenen Ordner, den kein Test benutzt.

| | |
|---|---|
| **Datei** | `apps/backend/scripts/hw_speaker.py` (Befehl `backup`) |
| **Nachtest-Fall** | keiner (entspricht Kapitel 2 „Sicherung“ und Kapitel 5 „Ausgangszustand wiederherstellen“ der Nachtest-Anleitung) |
| **Lautsprecher** | zwei: Testgerät und Zweitgerät, eingeschaltet oder Standby, per SSH erreichbar |
| **Verändert** | am Lautsprecher nur lesend; legt auf dem Test-PC je Ordner `testgeraet-backup.tar` und `md5-before.txt` an |
| **Risiko** | gering (Sicherung); die Wiederherstellung unten ist hoch (Systemdateien, Neustart) |
| **Dauer** | ca. 1 Minute pro Lautsprecher (Schätzung; Zeitlimit 5 Minuten) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `OCT_HW_SPEAKER_IP` (Testgerät). Für das Zweitgerät setzen Sie die Variable nur für den einen Aufruf auf dessen IP. Ohne Adresse bricht das Skript mit „OCT_HW_SPEAKER_IP is not set: refusing to guess a speaker“ ab.
- Python-Umgebung des Backends mit `asyncssh`.
- SSH auf beiden Lautsprechern erreichbar (Port 22, Benutzer `root`, ohne Passwort); dafür steckt der USB-Stick mit der Datei `remote_services` (abgeleitet aus dem Einrichtungsassistenten, nicht im Skript belegt).
- Zielordner: je Lautsprecher ein neuer Ordner mit Datum, **nicht** `.out/hw-wizard-backup`, `.out/hw-restore-backup`, `.out/hw-server-backup` oder ein Ordner aus H-13/H-14. Das Skript überschreibt eine vorhandene Sicherung im selben Ordner ohne Rückfrage.
- Notieren Sie zusätzlich die Presets beider Lautsprecher (die Datei-Sicherung enthält sie zwar im Archiv, die Wiederherstellung schreibt sie aber nicht zurück).

**Aufruf**
```bash
cd apps/backend
# Testgerät
python scripts/hw_speaker.py backup ../../.out/hw-manual-backup-testgeraet-<datum>
curl -s http://$OCT_HW_SPEAKER_IP:8090/presets > ../../.out/hw-manual-backup-testgeraet-<datum>/presets.xml
# Zweitgerät
OCT_HW_SPEAKER_IP=<IP-Zweitgerät> \
python scripts/hw_speaker.py backup ../../.out/hw-manual-backup-zweitgeraet-<datum>
curl -s http://<IP-Zweitgerät>:8090/presets > ../../.out/hw-manual-backup-zweitgeraet-<datum>/presets.xml
```

**Ablauf**
1. Das Skript packt über SSH `/mnt/nv`, `/etc/hosts` und `/etc/ntpservers.txt` zu einem Archiv und schreibt es als `testgeraet-backup.tar` in den Ordner (auch beim Zweitgerät heißt die Datei so).
2. Es bildet Prüfsummen (md5) von `/etc/hosts`, `/etc/ntpservers.txt`, `/mnt/nv/OverrideSdkPrivateCfg.xml` und `/mnt/nv/BoseApp-Persistence/1/*.xml` und schreibt sie in `md5-before.txt`.
3. Es gibt Größe und SHA-256-Prüfsumme des Archivs aus.
4. Der `curl`-Befehl legt die Presets als `presets.xml` daneben.

**Erwartetes Ergebnis**
- Je Lautsprecher die Ausgabe `<Anzahl> bytes <Prüfsumme>`.
- Im Ordner liegen `testgeraet-backup.tar`, `md5-before.txt` und `presets.xml`.
- Notieren Sie: Sicherung Testgerät am ________ Ordner ____________________; Sicherung Zweitgerät am ________ Ordner ____________________.

**Aufräumen und bei Abbruch**
- Die Sicherung selbst ändert nichts. Bricht sie ab, wiederholen Sie den Aufruf mit demselben Ordner.
- Diese Ordner bis zum Ende aller Tests nicht löschen und nicht für andere Tests verwenden.
- So stellen Sie einen Lautsprecher aus dieser Sicherung wieder her (Beispiel Testgerät; für das Zweitgerät `OCT_HW_SPEAKER_IP=<IP-Zweitgerät>` voranstellen und dessen Ordner nehmen):
  ```bash
  cd apps/backend
  python scripts/hw_speaker.py restore ../../.out/hw-manual-backup-testgeraet-<datum>
  python scripts/hw_speaker.py restore-reboot
  # gut 1-2 Minuten warten, dann:
  curl -s http://$OCT_HW_SPEAKER_IP:8090/info | grep -o "<margeURL>[^<]*"
  curl -s -X PUT "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/volume" -H "Content-Type: application/json" -d '{"level":1}'
  curl -s http://$OCT_HW_SPEAKER_IP:8090/now_playing | grep -o 'source="[^"]*"'
  # nur wenn nicht source="STANDBY":
  curl -s -X POST "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/key?key=POWER&state=both"
  ```
  Erwartet: `restore` gibt je zurückgeschriebener Datei eine Prüfsumme aus (höchstens fünf; für `/etc/hosts`, `/etc/ntpservers.txt` und `OverrideSdkPrivateCfg.xml` gleich den Werten in `md5-before.txt`), danach eine Zeile mit `(ro,` und `clean`. `restore-reboot` gibt `uptime before:` und `step: …` aus. Nach dem Neustart zeigt `margeURL` wieder die Adresse von vor den Tests.
- Die Wiederherstellung schreibt nur die OCT-bezogenen Dateien zurück (`OverrideSdkPrivateCfg.xml`, `…xml.oct-backup`, `hosts_backup`, `/etc/hosts`, `/etc/ntpservers.txt`) und löscht von OCT angelegte Dateien, die in der Sicherung fehlten (z. B. `ntpservers_backup`). Presets und Kontodaten der Firmware werden **nicht** zurückgeschrieben; fehlen Presets, speichern Sie sie anhand von `presets.xml` neu.
- Falls angelegt: die vorübergehende Firewall-Regel für den Test-OCT löschen.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-11 — Nicht eingerichteter Lautsprecher: Fehlermeldung verweist auf den Einrichtungsassistenten · P2

**Worum es geht.** Ein Lautsprecher spielt OCTs Radiosender erst, wenn der Einrichtungsassistent ihn auf OCT umgestellt hat (seine `margeURL`, die Adresse des Cloud-Dienstes, den der Lautsprecher fragt). Versucht jemand auf einem noch nicht eingerichteten Lautsprecher einen Sender zu starten, soll OCT nicht nur „fehlgeschlagen“ melden, sondern den Grund nennen und auf den Assistenten verweisen. Der Test startet einen TuneIn-Sender auf einem solchen Lautsprecher und prüft die Erklärung und den Knopf zum erneuten Versuch.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/play-not-set-up.spec.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | Testgerät, Standby, **nicht** mit diesem Test-OCT eingerichtet |
| **Verändert** | Lautstärke auf 1; versucht einen Sender zu starten (kann den Lautsprecher wecken); keine Konfiguration am Lautsprecher |
| **Risiko** | gering |
| **Dauer** | ca. 1-2 Minuten (Schätzung; Zeitlimit 180 s) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_TUNEIN_STATION` (Sendername, zugleich Suchbegriff und exakter Name im Suchergebnis). Ohne diese Variablen überspringt sich der Test.
- Das Testgerät steht in der Geräteliste des Test-OCT (der Test prüft das).
- Die `margeURL` des Lautsprechers (aus `http://<IP>:8090/info`) zeigt nicht auf Host und Port dieses Test-OCT; sonst überspringt sich der Test. Prüfen: `curl -s http://$OCT_HW_SPEAKER_IP:8090/info | grep -o "<margeURL>[^<]*"`.
- Der Lautsprecher spielt nicht und puffert nicht; sonst überspringt sich der Test.
- Der Lautsprecher darf den Test-OCT **nicht** erreichen (keine Firewall-Regel für den Test-OCT angelegt). Erreicht er ihn, spielt er den Sender trotzdem, und der Test schlägt fehl statt sich zu überspringen (so am 2026-12-09 beobachtet).
- Internetzugang des Test-OCT für die TuneIn-Suche (abgeleitet).
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/play-not-set-up.spec.ts
```

**Ablauf**
1. Liest die IP des Testgeräts aus `GET /api/devices`.
2. Liest `/info` vom Lautsprecher und vergleicht die `margeURL` mit dem Test-OCT; überspringt sich bei Gleichheit. Überspringt sich, wenn `/now_playing` Wiedergabe oder Puffern meldet.
3. Setzt die Lautstärke auf 1 und wartet bis zu 10 s, bis der Lautsprecher 1 meldet.
4. Öffnet `/?device=<ID>`, klickt den ersten Knopf „Durchsuchen“, wählt im Dialog die Quelle „TuneIn“, tippt den Sendernamen ins Suchfeld und klickt den ersten Knopf „<Sender> abspielen“.
5. Wartet bis zu 60 s auf die Fehlermeldung im Dialog und prüft sie.
6. Zum Schluss (immer): schaltet den Lautsprecher in Standby, falls er nicht dort ist, wartet bis zu 20 s auf `STANDBY` und setzt die Lautstärke wieder auf 1.

**Erwartetes Ergebnis**
- Die Meldung im Dialog enthält „Der Lautsprecher konnte das nicht abspielen.“
- Sie enthält „Dieser Lautsprecher ist noch nicht für OpenCloudTouch eingerichtet. Richte ihn zuerst mit dem Einrichtungsassistenten ein.“
- In der Meldung ist ein Knopf „Erneut versuchen“ sichtbar.
- Danach: Lautsprecher in `STANDBY`, Lautstärke 1.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Der Test stellt Standby und Lautstärke 1 selbst her.
- Bei Abbruch:
  ```bash
  curl -s http://$OCT_HW_SPEAKER_IP:8090/now_playing | grep -o 'source="[^"]*"'
  # nur wenn nicht source="STANDBY":
  curl -s -X POST "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/key?key=POWER&state=both"
  curl -s -X POST http://$OCT_HW_SPEAKER_IP:8090/volume -d '<volume>1</volume>'
  ```

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-12 — Saubere Wiederherstellung entfernt die Umleitung und bestätigt erst nach dem Neustart · P1

**Worum es geht.** Wer OCT verlassen oder einen Lautsprecher in einen werksnahen Bose-Zustand zurückbringen will, benutzt den Wiederherstellungs-Assistenten. Er muss jede OCT-Umleitung vom Lautsprecher entfernen, ihn auf dem offiziellen Weg der Firmware neu starten und erst dann Erfolg melden, wenn der Lautsprecher wirklich neu gestartet ist und wieder die Bose-Adresse benutzt. Der Test leitet den Lautsprecher zuerst auf den Test-OCT um, führt dann im Browser die „Saubere Wiederherstellung“ aus und prüft den Lautsprecher danach. Eine falsche Erfolgsmeldung ließe Nutzer glauben, ihr Lautsprecher sei wiederhergestellt, obwohl er es nicht ist. Am Ende stellt der Test den Ausgangszustand aus einer eigenen Sicherung wieder her.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/restore-clean.spec.ts` |
| **Nachtest-Fall** | T21, T22 |
| **Lautsprecher** | Testgerät, Standby (spielt nicht), per SSH erreichbar |
| **Verändert** | schreibt Override-Datei und hosts-Datei (Umleitung auf den Test-OCT), die saubere Wiederherstellung entfernt sie wieder und leert die Presets; zwei Neustarts; danach Dateien aus der Test-Sicherung zurück, Presets neu gespeichert, Lautstärke 1; legt `.out/hw-restore-backup` an (überschreibt ihn) |
| **Risiko** | hoch (Systemdateien, zwei Neustarts, Presets werden geleert und neu geschrieben) |
| **Dauer** | ca. 6-12 Minuten (Schätzung; Zeitlimit 15 Minuten) |

**Voraussetzungen**
- H-10 ist erledigt (Sicherung des Testgeräts mit `presets.xml`).
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `OCT_HW_SPEAKER_IP`, `CYPRESS_HW_PYTHON` (Python mit den Backend-Abhängigkeiten, Standard `python`). Ohne diese oder ohne `CYPRESS_HW_RESTORE=1` und `CYPRESS_HW_REBOOT=1` überspringt sich der Test.
- `OCT_HW_SPEAKER_IP` ist gleich der IP, die der Test-OCT für das Testgerät gespeichert hat (der Test prüft das).
- Der Lautsprecher spielt nicht (bei `PLAY_STATE` überspringt sich der Test).
- SSH ist erreichbar. Der Lautsprecher muss den Test-OCT **nicht** erreichen (keine Firewall-Regel nötig).
- Der Test merkt sich die Presets nur im Speicher. Die Kopie aus H-10 (`presets.xml`) ist Ihre Rückfallebene.
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_RESTORE=1 CYPRESS_HW_REBOOT=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/restore-clean.spec.ts
```

**Ablauf**
1. Liest die IP aus OCT und prüft sie gegen `OCT_HW_SPEAKER_IP`; überspringt sich bei Wiedergabe.
2. Merkt sich die `margeURL` und die Presets des Lautsprechers und erstellt mit `hw_speaker.py backup` eine Sicherung in `.out/hw-restore-backup` (oder `CYPRESS_HW_BACKUP_DIR`, falls gesetzt).
3. Leitet den Lautsprecher über die Assistenten-Schnittstelle auf den Test-OCT um (`POST /api/setup/wizard/modify-config` und `modify-hosts`); beide melden `success: true`.
4. Öffnet `/setup-wizard?deviceId=<ID>`, klickt „Wiederherstellungs-Assistent“, dann „Saubere Wiederherstellung“.
5. Wartet bis zu 180 s auf einen Text mit „erfolgreich abgeschlossen“ (im Code: „Alle Schritte erfolgreich abgeschlossen! Gesamt: …s“) und klickt „Weiter“.
6. Wartet bis zu 300 s auf „Wiederherstellung bestätigt“ und setzt die Lautstärke über OCT auf 1.
7. Prüft den Lautsprecher über `/info`, über SSH und das Protokoll des Assistenten.
8. Zum Schluss (immer): schreibt die Dateien aus der Test-Sicherung zurück (`restore`), startet über `restore-reboot` neu, wartet bis zu 60 s, bis der Lautsprecher verschwindet, und bis zu 300 s, bis er die alte `margeURL` meldet; speichert die gemerkten Presets wieder über `/storePreset`; setzt die Lautstärke auf 1.

**Erwartetes Ergebnis**
- Sichtbar: „Wiederherstellung bestätigt“ (im Code vollständig: „Wiederherstellung bestätigt: Der Lautsprecher ist neu gestartet und nutzt wieder die Bose-Adressen.“).
- Die `margeURL` enthält danach `bose.com`.
- Über SSH: keine Datei `OverrideSdkPrivateCfg.xml` (Zähler `0`), kein `OCT-START` in `/etc/hosts` (Zähler `0`), Systempartition schreibgeschützt (`(ro,`).
- Der Lautsprecher hat 0 Presets.
- Das Protokoll (`/api/wizard/audit-log?…&category=restore_operation`) enthält `reboot:completed`, das letzte Ereignis ist `succeeded`.
- Nach dem Aufräumen: alte `margeURL` zurück, Presets wieder da, Lautstärke 1.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Der Test stellt Dateien, `margeURL`, Presets und Lautstärke selbst wieder her.
- Bricht er im Aufräumen ab:
  ```bash
  cd apps/backend
  python scripts/hw_speaker.py restore ../../.out/hw-restore-backup
  python scripts/hw_speaker.py restore-reboot
  # gut 1-2 Minuten warten
  curl -s http://$OCT_HW_SPEAKER_IP:8090/info | grep -o "<margeURL>[^<]*"
  curl -s http://$OCT_HW_SPEAKER_IP:8090/presets
  curl -s -X POST http://$OCT_HW_SPEAKER_IP:8090/volume -d '<volume>1</volume>'
  ```
  Fehlen Presets, speichern Sie jeden Platz aus `presets.xml` (H-10) zurück: `curl -s -X POST http://$OCT_HW_SPEAKER_IP:8090/storePreset -H "Content-Type: application/xml" -d '<preset id="N"><ContentItem …>…</ContentItem></preset>'` (den `ContentItem`-Block unverändert aus der Datei übernehmen). Falls `.out/hw-restore-backup` unbrauchbar ist, nehmen Sie die Sicherung aus H-10.
- Danach Standby prüfen und gegebenenfalls herstellen (siehe H-11).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-13 — Sicherung auf dem OCT-Server anlegen (Phase 1) · P1

**Worum es geht.** Bevor der Einrichtungsassistent die interne Konfiguration eines Lautsprechers ändert (Cloud-Adresse, hosts-Datei, Zeitserver), kann OCT eine Sicherung des Lautsprechers auf dem OCT-Server ablegen. Will ein Nutzer die Einrichtung rückgängig machen, soll „Wiederherstellen“ genau die alten Dateien zurückbringen. Der Gesamttest läuft in drei Phasen um den Assistenten herum: Diese Phase 1 legt die Server-Sicherung an und notiert Prüfsummen (digitale Fingerabdrücke) der Einrichtungsdateien; Phase 2 ist der Assistent (H-14); Phase 3 (H-45) stellt die Sicherung wieder her und vergleicht die Prüfsummen.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/server-backup.spec.ts` (nur Phase 1) |
| **Nachtest-Fall** | T37 |
| **Lautsprecher** | Testgerät, noch nicht mit diesem Test-OCT eingerichtet, per SSH erreichbar |
| **Verändert** | am Lautsprecher nur lesend (Prüfsummen über SSH); im Test-OCT eine neue Server-Sicherung; auf dem Test-PC die Datei `server-backup-before.json` |
| **Risiko** | gering |
| **Dauer** | unter 1 Minute (Schätzung; Zeitlimit 6 Minuten) |

**Voraussetzungen**
- H-10 ist erledigt.
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `OCT_HW_SPEAKER_IP`, `CYPRESS_HW_PYTHON`. Ohne diese oder ohne `CYPRESS_HW_SERVER_BACKUP` und `CYPRESS_HW_BACKUP_DIR` überspringt sich der Test.
- Der Lautsprecher ist noch nicht mit diesem Test-OCT eingerichtet (abgeleitet: Phase 3 erwartet, dass die `margeURL` auf den heutigen Wert zurückkehrt).
- SSH erreichbar; Python-Umgebung des Backends mit `asyncssh`.
- Node.js ab Version 20.11 (abgeleitet: der Test benutzt `import.meta.dirname`).
- Der Ordner `../../.out/hw-server-backup` (von `apps/frontend` aus) wird nur für H-13 und H-45 benutzt.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_SERVER_BACKUP=before CYPRESS_HW_BACKUP_DIR=../../.out/hw-server-backup \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/server-backup.spec.ts
```

**Ablauf**
1. Legt über `POST /api/devices/<ID>/backups` eine Sicherung auf dem OCT-Server an.
2. Versucht, diese Sicherung über `GET /api/devices/<ID>/backups/<Sicherungs-ID>` herunterzuladen (das muss scheitern, weil die Sicherung Anmeldedaten von Musikdiensten enthält).
3. Liest die `margeURL` des Lautsprechers und bildet über `hw_speaker.py run` die md5-Prüfsummen von `/mnt/nv/OverrideSdkPrivateCfg.xml`, `/mnt/nv/OverrideSdkPrivateCfg.xml.oct-backup`, `/mnt/nv/hosts_backup`, `/mnt/nv/ntpservers_backup`, `/etc/hosts`, `/etc/ntpservers.txt`.
4. Schreibt Sicherungs-ID, `margeURL` und Prüfsummen nach `../../.out/hw-server-backup/server-backup-before.json`.
5. Der Test für Phase 3 wird in diesem Lauf übersprungen.

**Erwartetes Ergebnis**
- Die Sicherung wird mit HTTP 201 angelegt und ist größer als 1000 Bytes (laut T37 etwa 30-50 KB).
- Der Download der Sicherung wird verweigert.
- Die Datei `.out/hw-server-backup/server-backup-before.json` existiert.
- Ausgabe: 1 Test bestanden, 1 übersprungen.
- Notieren Sie: Phase 1 am ________; Sicherung auf der OCT-Seite „Sicherungen auf dem OCT-Server“ sichtbar: ☐

**Aufräumen und bei Abbruch**
- Nichts zurückzusetzen. Den Ordner `.out/hw-server-backup` und die Server-Sicherung bis H-45 **nicht** löschen.
- Bricht Phase 1 ab, wiederholen Sie sie einfach vor H-14 (die JSON-Datei wird überschrieben; eine zusätzliche Server-Sicherung bleibt im Test-OCT liegen und kann auf der Seite „Sicherungen“ gelöscht werden).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

## Phase 3: Einrichtung und Kopplung

Der Einrichtungsassistent ist der riskanteste und wichtigste Ablauf von OCT: Er schreibt
Systemdateien des Lautsprechers, startet ihn neu und koppelt ihn an das Konto von OCT. H-14 prüft den
ganzen Assistenten und lässt beide Lautsprecher danach gekoppelt. Alle folgenden Phasen bauen auf
diesem Zustand auf. Die Tests danach prüfen, dass der gekoppelte Lautsprecher OCT als „Cloud“
akzeptiert und sich nach Neustarts wieder richtig meldet.

**Zustand vorher:** H-10 und H-13 sind erledigt. Beide Lautsprecher im Standby, Lautstärke 1.
**Zustand nachher:** Test- und Zweitgerät sind mit dem Test-OCT gekoppelt; die Sicherungsordner aus
H-14 bleiben unverändert liegen, bis H-47 gelaufen ist.

### H-14 — Einrichtungsassistent koppelt Testgerät und Zweitgerät mit OCT · P1

**Worum es geht.** Bose schaltet die Cloud ab, von der SoundTouch-Lautsprecher abhängen. OCTs Einrichtungsassistent leitet einen Lautsprecher stattdessen auf OCT um: Er schreibt die Server-Konfiguration, die hosts-Datei und die Zeitserver um, startet den Lautsprecher neu und verbindet ihn mit OCTs Haushaltskonto. Der Test klickt den ganzen Assistenten so durch, wie ein Nutzer es tun würde, und prüft, dass jede Datei sicher geschrieben wurde (keine Reste, Systempartition wieder schreibgeschützt, die eigene Quellenliste des Lautsprechers unberührt) und dass der Lautsprecher am Ende gekoppelt ist. Mit `CYPRESS_HW_STAY_PAIRED=1` bleibt der Lautsprecher danach mit dem Test-OCT eingerichtet; das brauchen die folgenden Tests. Er läuft zuerst für das Testgerät, dann für das Zweitgerät.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/wizard-pairing.spec.ts` |
| **Nachtest-Fall** | T03, T04, T05, T06, T07 (zusammen); T38 |
| **Lautsprecher** | zwei, nacheinander: Testgerät, dann Zweitgerät; jeweils Standby (spielt nicht), per SSH erreichbar, erreicht den Test-OCT |
| **Verändert** | Override-Datei, `/etc/hosts`, Zeitserver-Liste, Neustart, Kontokopplung (`setMargeAccount`), Lautstärke 1; bei grünem Lauf bleibt der Lautsprecher eingerichtet; legt je Lautsprecher eine Sicherung im angegebenen Ordner an |
| **Risiko** | hoch (Systemdateien, Neustart, bleibt umgestellt) |
| **Dauer** | ca. 3-6 Minuten je Lautsprecher (Schätzung; gemessen 2,6-3,8 Minuten; Zeitlimit 17 Minuten) |

**Voraussetzungen**
- H-10 und H-13 sind erledigt.
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL` (die LAN-Adresse, die der Lautsprecher erreicht, nie `localhost`), `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_OTHER_DEVICE_ID`, `OCT_HW_SPEAKER_IP`, `CYPRESS_HW_PYTHON`. Ohne `CYPRESS_HW_WIZARD=1`, `CYPRESS_HW_REBOOT=1` und `OCT_HW_SPEAKER_IP` überspringt sich der Test.
- `OCT_HW_SPEAKER_IP` ist gleich der IP, die der Test-OCT für den jeweiligen Lautsprecher gespeichert hat (der Test prüft das). Für das Zweitgerät werden Geräte-ID und IP nur für diesen Aufruf umgesetzt.
- Der Lautsprecher spielt nicht (bei `PLAY_STATE` überspringt sich der Test).
- SSH erreichbar: Schritt 2 des Assistenten muss „SSH verfügbar!“ melden.
- Der Lautsprecher erreicht den Test-OCT (Firewall-Regel auf dem OCT-Rechner angelegt). Ab jetzt kann H-11 nicht mehr sinnvoll laufen.
- Je Lautsprecher ein eigener Sicherungsordner (`CYPRESS_HW_BACKUP_DIR`), verschieden von H-10, H-12 und H-13. Diese Ordner brauchen H-45 und H-47 später; sie dürfen nicht überschrieben werden. Der Test schreibt bei **jedem** Lauf eine neue Sicherung in den Ordner: Wiederholen Sie einen Lauf für einen Lautsprecher, der nach einem grünen Lauf schon eingerichtet ist, nie mit demselben Ordner.
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
# 1. Testgerät
CYPRESS_HW_WIZARD=1 CYPRESS_HW_REBOOT=1 CYPRESS_HW_STAY_PAIRED=1 \
CYPRESS_HW_BACKUP_DIR=../../.out/hw-wizard-backup-testgeraet \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/wizard-pairing.spec.ts
# 2. Zweitgerät (erst nach grünem Lauf 1)
CYPRESS_HW_WIZARD=1 CYPRESS_HW_REBOOT=1 CYPRESS_HW_STAY_PAIRED=1 \
CYPRESS_HW_DEVICE_ID=$CYPRESS_HW_OTHER_DEVICE_ID OCT_HW_SPEAKER_IP=<IP-Zweitgerät> \
CYPRESS_HW_BACKUP_DIR=../../.out/hw-wizard-backup-zweitgeraet \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/wizard-pairing.spec.ts
```

**Ablauf**
1. Liest den Geräteeintrag aus OCT, prüft die IP, überspringt sich bei Wiedergabe; merkt sich die `margeURL`; bildet über SSH die md5-Prüfsumme von `Sources.xml` (Quellenliste mit Zugangsdaten); legt mit `hw_speaker.py backup` die Sicherung im angegebenen Ordner an.
2. Öffnet `/setup-wizard?deviceId=<ID>` und klickt „Setup-Assistent“.
3. Schritt 1 (USB): hakt alle Kästchen an, „Weiter“.
4. Schritt 2 (SSH): „Jetzt prüfen“, wartet bis zu 60 s auf „SSH verfügbar!“, klickt „Nicht dauerhaft halten“, „Weiter“.
5. Schritt 3 (Sicherung auf USB): „Weiter“ (die Sicherung aus Schritt 1 ersetzt sie).
6. Schritt 4: „Konfiguration jetzt ändern“; die Antwort muss `success: true` sein und die ersetzte Adresse nennen statt des Platzhalters `https://*.bose.com (4 URLs)`; „Weiter“.
7. Schritt 5 und 6: „Hosts-Datei jetzt ändern“, warten bis „Weiter“ aktiv ist (bis 60 s), „Weiter“; „NTP-Server anwenden“, ebenso.
8. Schritt 7: „Geräte-Setup abschließen“; wartet bis zu 60 s auf „Gerät jetzt neu starten“; vergleicht die Prüfsumme von `Sources.xml`; klickt „Gerät jetzt neu starten“; wartet bis zu 240 s auf „Neustart abgeschlossen“; setzt die Lautstärke auf 1; klickt „Vollständige Überprüfung starten“; wartet bis zu 120 s auf „Alle Checks bestanden!“.
9. Prüft die Reihenfolge der Assistenten-Aufrufe und über SSH den Zustand des Lautsprechers.
10. Zum Schluss: bei grünem Lauf mit `CYPRESS_HW_STAY_PAIRED=1` bleibt der Lautsprecher eingerichtet (Ausgabe „Left set up with this OCT; backup in …“); sonst schreibt der Test die Sicherung zurück, startet neu und wartet bis zu 240 s auf die alte `margeURL`. In jedem Fall Lautstärke 1 und Standby.

**Erwartetes Ergebnis**
- Sichtbar: „SSH verfügbar!“, „Neustart abgeschlossen“ (im Code: „Neustart abgeschlossen – Gerät sollte wieder erreichbar sein.“), „Alle Checks bestanden!“.
- Die Prüfsumme von `Sources.xml` ist vor dem Neustart unverändert.
- Die Assistenten-Aufrufe `finalize`, `reboot-device`, `pair-account`, `verify-setup` kamen alle und in dieser Reihenfolge.
- Am Lautsprecher: keine Reste `oct-new` (Zähler `0`), Systempartition `(ro,`, in `SystemConfigurationDB.xml` `<acctMode>global` und `<isMultiDeviceAccount>false`.
- Die `margeURL` enthält Host und Port des Test-OCT.
- Danach Lautstärke 1, Standby.
- Ausgabe je Lauf: 1 Test bestanden.
- Notieren Sie die Sicherungsordner: Testgerät ____________________; Zweitgerät ____________________.

**Aufräumen und bei Abbruch**
- Ein roter Lauf stellt den Lautsprecher selbst aus der Sicherung wieder her; ein grüner Lauf mit `CYPRESS_HW_STAY_PAIRED=1` lässt ihn absichtlich eingerichtet (zurückgestellt wird erst in H-45 bzw. H-47).
- Bricht der Test im Aufräumen ab, von Hand mit demselben Ordner (Beispiel Testgerät; für das Zweitgerät `OCT_HW_SPEAKER_IP=<IP-Zweitgerät>` voranstellen und dessen Ordner nehmen):
  ```bash
  cd apps/backend
  python scripts/hw_speaker.py restore ../../.out/hw-wizard-backup-testgeraet
  python scripts/hw_speaker.py restore-reboot
  # gut 1-2 Minuten warten
  curl -s http://$OCT_HW_SPEAKER_IP:8090/info | grep -o "<margeURL>[^<]*"
  curl -s -X POST http://$OCT_HW_SPEAKER_IP:8090/volume -d '<volume>1</volume>'
  ```
  Danach Standby prüfen (siehe H-11). Ist dieser Ordner zweifelhaft, nehmen Sie die Sicherung aus H-10.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-15 — Assistent-Schritt 8: Lautsprecher im gemeinsamen Haushaltskonto · P1

**Worum es geht.** Alle mit OCT eingerichteten Lautsprecher teilen sich ein „Haushaltskonto“, so wie ein Bose-Konto für den ganzen Haushalt; nur dann können sie Medienserver teilen und Gruppen bilden. Der Test öffnet den letzten Assistenten-Schritt für einen bereits eingerichteten Lautsprecher und prüft, dass OCT das gemeinsame Konto nennt. Mit `CYPRESS_HW_REBOOT=1` startet er den Lautsprecher zusätzlich neu, lässt die vollständige Prüfung laufen und wartet, bis der Lautsprecher selbst dieses Konto mit unveränderter Anzahl Presets meldet. Ohne diesen Schutz könnte ein Lautsprecher in einem eigenen Konto landen, von den anderen abgeschnitten, oder bei der Kopplung Presets verlieren.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/wizard-household.spec.ts` |
| **Nachtest-Fall** | T05, T06 |
| **Lautsprecher** | Testgerät, mit diesem Test-OCT eingerichtet (nach H-14) |
| **Verändert** | ohne Neustart nichts Kontobezogenes (`Sources.xml` nur bei einem fabrikneuen Lautsprecher); mit `CYPRESS_HW_REBOOT=1`: Neustart und erneute Kopplung (`setMargeAccount`) mit demselben Konto |
| **Risiko** | mittel (Neustart) |
| **Dauer** | ca. 3-6 Minuten mit Neustart, unter 1 Minute ohne (Schätzung; Zeitlimit 6 Minuten) |

**Voraussetzungen**
- H-14 ist für das Testgerät grün gelaufen (Lautsprecher eingerichtet, erreicht den Test-OCT).
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`. Ohne diese oder ohne `CYPRESS_HW_HOUSEHOLD` überspringt sich der Test. Ohne `CYPRESS_HW_REBOOT=1` prüft er nur die Kontozeile.
- `CYPRESS_HW_HOUSEHOLD` ist die Nummer des Haushaltskontos (nur Ziffern). Ermitteln nach H-14: `curl -s http://$OCT_HW_SPEAKER_IP:8090/info | grep -o "<margeAccountUUID>[^<]*"` (Wert hinter dem Tag). Das Zweitgerät sollte nach H-14 dieselbe Nummer melden.
- Der Code prüft nicht, ob der Lautsprecher spielt: starten Sie aus Standby.
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_HOUSEHOLD=<Kontonummer> CYPRESS_HW_REBOOT=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/wizard-household.spec.ts
```

**Ablauf**
1. Liest die IP aus `GET /api/devices` und zählt die Presets in `http://<IP>:8090/presets`.
2. Öffnet `/setup-wizard?deviceId=<ID>&step=8` und klickt „Geräte-Setup abschließen“.
3. Wartet bis zu 60 s auf die Kontozeile. Ohne `CYPRESS_HW_REBOOT=1` endet der Test hier.
4. Klickt „Gerät jetzt neu starten“ und wartet bis zu 240 s auf „Neustart abgeschlossen“.
5. Klickt „Vollständige Überprüfung starten“ (koppelt den Lautsprecher mit dem Konto, dann Prüfung).
6. Fragt alle 10 s bis zu 240 s `/info` und `/presets` des Lautsprechers ab, bis Kontonummer und Preset-Anzahl stimmen.

**Erwartetes Ergebnis**
- Sichtbar: „Lautsprecher nutzt das gemeinsame OCT-Konto: <Kontonummer>“ mit dem Wert aus `CYPRESS_HW_HOUSEHOLD`.
- Mit Neustart: „Neustart abgeschlossen“ erscheint; der Lautsprecher meldet in `/info` die Kontonummer `<margeAccountUUID>` = `CYPRESS_HW_HOUSEHOLD` und dieselbe Anzahl Presets wie vorher.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Der Test räumt nicht auf. Nach dem Lauf mit Neustart Lautstärke 1 und Standby herstellen:
  ```bash
  curl -s -X PUT "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/volume" -H "Content-Type: application/json" -d '{"level":1}'
  curl -s http://$OCT_HW_SPEAKER_IP:8090/now_playing | grep -o 'source="[^"]*"'
  # nur wenn nicht source="STANDBY":
  curl -s -X POST "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/key?key=POWER&state=both"
  ```
- Bricht der Test während des Neustarts ab: warten, bis der Lautsprecher wieder antwortet (`curl -s http://$OCT_HW_SPEAKER_IP:8090/info`), dann wie oben. Die Kopplung bleibt absichtlich bestehen.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-16 — Lautsprecher ohne Sprache wacht nicht mehr im Einrichtungsmodus auf · P2

**Worum es geht.** Ein SoundTouch, dessen Systemsprache nicht gesetzt ist (Wert 0), hält sich für nicht eingerichtet und landet beim Einschalten im Modus „SETUP“ statt bei seiner letzten Quelle. OCTs Diagnose erkennt das und bietet einen Knopf „Sprache einstellen“ an. Der Test bestätigt, dass das Problem gemeldet wird, dass der Knopf es behebt und dass der Lautsprecher danach normal aufwacht. Ohne diese Prüfung würden Nutzer erleben, dass ihr Lautsprecher bei jedem Einschalten seine Einrichtung „vergisst“.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/language-wake.cy.ts` |
| **Nachtest-Fall** | T40 |
| **Lautsprecher** | Testgerät, Standby, hat eine letzte Quelle, in die er aufwachen kann |
| **Verändert** | Ein-/Aus-Taste (Standby und Aufwecken, zwei- bis dreimal); Lautstärke wird bei jedem Aufwachen auf 1 gehalten; nur wenn die Sprache 0 ist: Sprache auf 2 (Deutsch), wird nie auf 0 zurückgesetzt |
| **Risiko** | mittel (Lautsprecher wacht auf und spielt kurz seine letzte Quelle; Sprachänderung bleibt) |
| **Dauer** | ca. 1-3 Minuten (Schätzung) |

**Voraussetzungen**
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`. Ohne diese Variablen überspringt sich der Test.
- Der Test-PC erreicht den Lautsprecher direkt auf Port 8090 (`/language`, `/now_playing`).
- Sprache des Lautsprechers prüfen: `curl -s http://$OCT_HW_SPEAKER_IP:8090/language`. Bei `<sysLanguage>0` läuft der volle Ablauf mit Ausgangsfehler (Aufwachen in „SETUP“); bei gesetzter Sprache prüft der Test nur den „gesetzt“-Pfad. In dieser Reihenfolge ist die Sprache in der Regel schon gesetzt; den Ausgangsfehler sieht man nur auf einem frisch zurückgesetzten Lautsprecher.
- Der Lautsprecher hat eine letzte Quelle (abgeleitet: das letzte Aufwachen muss 5 s lang auf einer Quelle außer `STANDBY` und `SETUP` bleiben).
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/language-wake.cy.ts
```

**Ablauf**
1. Liest die IP aus OCT und die Sprache vom Lautsprecher.
2. Nur bei Sprache 0: schaltet in Standby (Ein-/Aus-Taste über OCT, bis zu 40 × 500 ms warten), weckt ihn und fragt bis zu 60 × 500 ms die Quelle ab, wobei jede Abfrage die Lautstärke auf 1 setzt, bis die Quelle 10 Abfragen (5 s) lang gleich bleibt.
3. Öffnet `/diagnostics` auf Deutsch und klickt beim Gerät „Gerät prüfen“.
4. Nur bei Sprache 0: findet den Befund `language.not_set`, klickt „Sprache einstellen“, bestätigt im Dialog „Sprache einstellen“ und wartet bis zu 20 s auf „Sprache eingestellt“.
5. Prüft den Sprach-Befund und dass der Knopf verschwunden ist.
6. Schaltet in Standby und weckt erneut (wie in Schritt 2).
7. Zum Schluss: Lautstärke 1 und Standby.

**Erwartetes Ergebnis**
- Nur bei Sprache 0: Das erste Aufwachen bleibt auf `SETUP`; der Befund `language.not_set` hat den Status `problem`; nach der Aktion erscheint „Sprache eingestellt“ (im Code: „Sprache eingestellt. Der Lautsprecher wacht jetzt mit seiner letzten Quelle auf.“) und der Lautsprecher meldet Sprache `2`.
- In jedem Fall: Befund `language.ok` vorhanden; Knopf „Sprache einstellen“ nicht mehr vorhanden; Sprache ist nicht 0.
- Das letzte Aufwachen endet auf einer Quelle, die nicht `SETUP` ist.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Der Test setzt am Ende Lautstärke 1 und Standby. Die Sprache bleibt auf dem neuen Wert (gewollt).
- Bei Abbruch während eines Aufwachens:
  ```bash
  curl -s -X PUT "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/volume" -H "Content-Type: application/json" -d '{"level":1}'
  curl -s http://$OCT_HW_SPEAKER_IP:8090/now_playing | grep -o 'source="[^"]*"'
  # nur wenn nicht source="STANDBY":
  curl -s -X POST "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/key?key=POWER&state=both"
  ```

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-17 — Lautsprecher nimmt OCTs Cloud-Antworten an (Marge-Kompatibilität) · P1

**Worum es geht.** „Marge“ heißt der Bose-Cloud-Dienst, mit dem die Firmware des Lautsprechers spricht; OCT ahmt ihn nach. Die Firmware protokolliert, ob sie jede Antwort der Cloud angenommen hat. Der Test löst mehrere solcher Gespräche aus (Hochladen von Support-Daten, Prüfung des Anmeldeservers beim Start, Name des Lautsprechers), liest das Protokoll des Lautsprechers und bestätigt, dass nichts abgelehnt wurde. Außerdem spielt er einen öffentlichen HTTPS-Radiostream und zeigt so, dass OCT sichere Streams nicht mehr auf unverschlüsseltes HTTP umschreibt. Antwortet OCT in einer Form, die die Firmware ablehnt, fallen Funktionen am Lautsprecher stillschweigend aus.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/marge-compat.spec.ts` |
| **Nachtest-Fall** | T28, T30, T31 |
| **Lautsprecher** | Testgerät, mit diesem Test-OCT eingerichtet, Standby, per SSH erreichbar |
| **Verändert** | löst ein Support-Hochladen aus (OCT verwirft es); Test 4 spielt bis zu etwa 30 s einen HTTPS-Stream bei Lautstärke 1 und drückt dann die Ein-/Aus-Taste |
| **Risiko** | gering |
| **Dauer** | ca. 10-40 Sekunden (Schätzung; gemessen 8,9 s und 18,5 s) |

**Voraussetzungen**
- H-14 ist für das Testgerät grün gelaufen; die `/info` des Lautsprechers enthält Host und Port des Test-OCT (der Test prüft das).
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL` (LAN-Adresse, die der Lautsprecher erreicht), `CYPRESS_HW_DEVICE_ID`, `OCT_HW_SPEAKER_IP`, `CYPRESS_HW_PYTHON`. Ohne diese oder ohne `CYPRESS_HW_MARGE=1` überspringt sich die Datei.
- SSH erreichbar (das Protokoll wird mit `logread` über `hw_speaker.py run` nur gelesen).
- Test 2: Der Lautsprecher ist seit der letzten Protokollrotation gegen diesen Test-OCT gestartet (nach H-14 oder H-15 mit Neustart erfüllt).
- Test 4: Lautsprecher in `STANDBY` (sonst überspringt sich nur Test 4: „speaker in use“) und mit Internetzugang zu `stream.radioparadise.com`.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_MARGE=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/marge-compat.spec.ts
```

**Ablauf**
1. Test 1: Prüft, dass `/info` den Test-OCT nennt; liest die letzte Protokollzeile `SendCustomerSupportMessageCB`; ruft `http://<IP>:8090/pushCustomerSupportInfoToMarge` auf; fragt alle 3 s bis zu 30 s das Protokoll ab, bis eine neue Zeile kommt; ruft `GET <OCT>/oauth/token` auf.
2. Test 2: Liest die letzte Protokollzeile `AuthServerInfoRequestCB`.
3. Test 3: Vergleicht `<name>` aus `/info` mit dem Gerätenamen in OCT.
4. Test 4: Wählt einen stummen Sender (`http://192.0.2.1/x`) zum Aufwecken, wartet 3 s, Lautstärke 1; wählt den HTTPS-Sender `https://stream.radioparadise.com/mp3-128`, wartet 3 s, Lautstärke 1; fragt alle 2 s bis zu 30 s `/now_playing` ab.
5. Zum Schluss von Test 4: Lautstärke 1 und Ein-/Aus-Taste (Drücken und Loslassen).

**Erwartetes Ergebnis**
- Test 1: Die neue Protokollzeile enthält `Success with status = 200` (früher `Failed with status = 404`); `/oauth/token` antwortet mit 404 und Inhaltstyp `application/json`.
- Test 2: Die Zeile ist nicht leer und enthält kein `Failed`.
- Test 3: Der Name in OCT ist nicht leer, und `/info` enthält `<name><dieser Name></name>`.
- Test 4: `/now_playing` enthält `PLAY_STATE` und `source="LOCAL_INTERNET_RADIO"`.
- Ausgabe: 4 Tests bestanden.

**Aufräumen und bei Abbruch**
- Test 4 setzt Lautstärke 1 und drückt die Ein-/Aus-Taste. Diese Taste schaltet um: Startete der Stream nicht, kann der Lautsprecher danach an sein (abgeleitet). Prüfen Sie daher immer:
  ```bash
  curl -s http://$OCT_HW_SPEAKER_IP:8090/now_playing | grep -o 'source="[^"]*"'
  # nur wenn nicht source="STANDBY":
  curl -s -X POST "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/key?key=POWER&state=both"
  curl -s -X POST http://$OCT_HW_SPEAKER_IP:8090/volume -d '<volume>1</volume>'
  ```

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-18 — Marge-Token erkennt den Lautsprecher nach Neustarts, Neukopplung und falscher IP · P2

**Worum es geht.** Wenn der Lautsprecher bei OCT seine Presets und Quellen abholt (die Anfrage `/full`), muss OCT wissen, welcher Lautsprecher fragt. Der sichere Weg ist ein geheimes Token (eine Art Ausweisnummer), das der Lautsprecher bei jeder Anfrage mitschickt; der Notbehelf ist seine IP-Adresse, die sich ändern kann, wenn der Router eine neue vergibt. Der Test beweist, dass das Token allein den Lautsprecher erkennt: nach Neustarts, nach einer Neukopplung und sogar, wenn in OCTs Datenbank eine falsche IP steht. Außerdem prüft er, dass das Token nie im Klartext im Protokoll steht. Schlägt das fehl, könnte ein Lautsprecher die Presets eines anderen oder gar keine bekommen.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/marge-token.spec.ts` |
| **Nachtest-Fall** | keiner (der Kommentar in der Datei nennt T52 und T53; diese Fälle behandeln in der Nachtest-Anleitung etwas anderes) |
| **Lautsprecher** | Testgerät, mit diesem Test-OCT eingerichtet, Standby (spielt nicht) |
| **Verändert** | zwei Neustarts des Lautsprechers; `setMargeAccount` mit demselben Konto und dem Token-Wert `oct-hw-test`; in der Test-Datenbank einmal die IP des Geräts auf `192.0.2.1` (wird korrigiert bzw. zurückgeschrieben); am Ende Standby und Lautstärke 1 |
| **Risiko** | hoch (Schreibzugriff auf die OCT-Datenbank, zwei Neustarts; nie gegen einen produktiven OCT laufen lassen) |
| **Dauer** | ca. 8-15 Minuten (Schätzung; Zeitlimit 15 Minuten) |

**Voraussetzungen**
- H-14 ist für das Testgerät grün gelaufen: Der Lautsprecher hat ein Konto (`margeAccountUUID` nicht leer, der Test prüft das) und erreicht den Test-OCT.
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_DOCKER` (Befehlsanfang, der `docker` auf dem Rechner des Test-OCT ausführt, z. B. `ssh <benutzer>@<rechner> docker` oder nur `docker`), `CYPRESS_HW_CONTAINER` (Name des Test-Containers, Standard `opencloudtouch-test`). Ohne `CYPRESS_HW_DOCKER` oder `CYPRESS_HW_REBOOT=1` überspringt sich der Test.
- Der Test-OCT läuft als Docker-Container; darin ist `OCT_DB_PATH` gesetzt und `python` vorhanden. Prüfen: `$CYPRESS_HW_DOCKER logs --since 1m $CYPRESS_HW_CONTAINER` liefert Zeilen ohne Passwortabfrage.
- Der Lautsprecher spielt nicht und puffert nicht (sonst überspringt sich der Test).
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_REBOOT=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/marge-token.spec.ts
```

**Ablauf**
1. Liest die IP aus `GET /api/devices`; überspringt sich bei Wiedergabe; merkt sich Konto (`/info`), Presets (Platz, Adresse, Name) und Quellen (Quelle, Konto, Status).
2. Neustart über die Kopfzeile des Assistenten: öffnet `/setup-wizard?deviceId=<ID>`, klickt den Neustart-Knopf, bestätigt im Dialog „Gerät neu starten“ und erwartet „Neustart-Befehl gesendet“. Wartet bis zu 60 s, bis der Lautsprecher verschwindet, und bis zu 300 s auf eine neue Zeile `resolved by …` im Container-Protokoll. Fragt alle 5 s bis zu 180 s ab, bis Konto, Presets und Quellen wieder gleich sind.
3. Schickt `/setMargeAccount` mit demselben Konto und dem Token-Wert `oct-hw-test` an den Lautsprecher; wartet bis zu 90 s auf `AddDevice <ID> in account <Konto>` mit anschließender Zuordnungszeile im Protokoll; vergleicht erneut.
4. Setzt in der Test-Datenbank die IP des Geräts auf `192.0.2.1`, startet über `POST /api/setup/wizard/reboot-device` mit der echten IP neu und wartet auf den Start; prüft die IP in der Datenbank; vergleicht erneut. Danach schreibt der Test die echte IP auf jeden Fall noch einmal in die Datenbank.
5. Schaltet in Standby (falls nötig), setzt Lautstärke 1 und prüft beides.

**Erwartetes Ergebnis**
- Im Protokoll nach jedem Neustart: `resolved by token: device <ID>`; keine Zeile `resolved by ip` oder `resolved by none` für dieses Gerät; kein `to device <ID>` (kein „Handing token“); das Token aus der Datenbank steht nicht im Klartext im Protokoll.
- Nach Schritt 3: Protokoll enthält `POST /streaming/account/<Konto>/device/ HTTP/1.1" 201`; Konto, Presets und Quellen unverändert.
- Nach Schritt 4: In der Datenbank steht wieder die echte IP („OCT stored the speaker's real IP again“); das Protokoll enthält `IP updated`; Zuordnung über das Token; Zustand unverändert.
- Am Ende: `/now_playing` meldet innerhalb von 20 s `STANDBY`, Lautstärke `1` innerhalb von 10 s.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Der Test schreibt die echte IP immer zurück und stellt Standby und Lautstärke 1 her.
- Bei Abbruch während eines Neustarts: warten, bis der Lautsprecher antwortet; dann Lautstärke 1 und Standby (siehe H-11). IP in der Test-Datenbank prüfen:
  ```bash
  curl -s "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID" | grep -o '"ip":"[^"]*"'
  ```
  Steht dort `192.0.2.1`, korrigiert OCT das bei der nächsten Anfrage `/full` des Lautsprechers (laut Test); ein Neustart des Lautsprechers über die Gerätekarte löst sie aus.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-19 — OCT behält seine Presets, wenn der Lautsprecher einen fremden Server benutzt · P2

**Worum es geht.** OCT speichert eine Kopie der Presets jedes Lautsprechers. Zeigt der Lautsprecher auf einen anderen Server (einen anderen OCT oder, solange es sie gibt, die Bose-Cloud), kommen seine Presets von dort; sie zu übernehmen würde OCTs Kopie stillschweigend mit fremden Daten überschreiben. Der Test stellt den Lautsprecher auf einen erfundenen fremden Server um, drückt „Vom Gerät laden“ und prüft, dass OCT die Übernahme verweigert, einen Hinweis zeigt und seine Presets behält. Danach stellt er den Lautsprecher zurück und bestätigt, dass nichts verloren ging.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/preset-import-gate.spec.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | Testgerät, mit diesem Test-OCT eingerichtet, Standby (spielt nicht), per SSH erreichbar |
| **Verändert** | schreibt die Override-Datei des Lautsprechers zweimal (fremde Adresse `http://192.0.2.1:7777`, dann die ursprüngliche); zwei Neustarts; Lautstärke 1; Standby |
| **Risiko** | hoch (Systemdatei, zwei Neustarts; wird im Abschluss zurückgestellt) |
| **Dauer** | ca. 6-12 Minuten (Schätzung; Zeitlimit 15 Minuten) |

**Voraussetzungen**
- H-14 ist für das Testgerät grün gelaufen: Die `margeURL` des Lautsprechers zeigt auf diesen Test-OCT (vom Test nicht geprüft, aber vorausgesetzt; er stellt genau diesen Wert wieder her).
- OCT hat Presets für das Testgerät gespeichert (der Test prüft: mehr als 0). Prüfen: `curl -s "$CYPRESS_OCT_URL/api/presets/$CYPRESS_HW_DEVICE_ID"`.
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_DOCKER`, `CYPRESS_HW_CONTAINER`. Ohne `CYPRESS_HW_DOCKER` oder `CYPRESS_HW_REBOOT=1` überspringt sich der Test.
- Zugriff auf das Protokoll des Test-Containers (wie in H-18).
- SSH erreichbar (abgeleitet: die Assistenten-Schnittstelle schreibt die Override-Datei über SSH).
- Der Lautsprecher spielt nicht (sonst überspringt sich der Test).
- Frischer Build in `apps/frontend/dist`.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_REBOOT=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/preset-import-gate.spec.ts
```

**Ablauf**
1. Liest die IP aus `GET /api/devices`; überspringt sich bei Wiedergabe; setzt Lautstärke 1 und wartet bis zu 10 s darauf; merkt sich die `margeURL` und OCTs gespeicherte Presets (`GET /api/presets/<ID>`: Platz, Name, Adresse, Quelle).
2. Stellt den Lautsprecher über `POST /api/setup/wizard/modify-config` auf `http://192.0.2.1:7777` um, startet ihn über `POST /api/setup/wizard/reboot-device` neu, wartet bis zu 60 s, bis er verschwindet, und fragt alle 10 s bis zu 300 s ab, bis `/info` die fremde `margeURL` meldet.
3. Öffnet `/?device=<ID>`, klickt „Vom Gerät laden“ und erwartet auf `POST /api/presets/<ID>/sync` die Antwort 200.
4. Prüft Hinweis, Container-Protokoll (bis zu 30 s) und OCTs Presets.
5. Abschluss (immer): stellt die ursprüngliche `margeURL` wieder her, startet neu und wartet wie in Schritt 2.
6. Klickt erneut „Vom Gerät laden“, vergleicht die Presets (bis zu 30 s) und das Protokoll.
7. Schaltet in Standby (falls nötig), setzt Lautstärke 1 und prüft beides.

**Erwartetes Ergebnis**
- Der Hinweis (`toast-message`) lautet genau „Dieser Lautsprecher nutzt einen anderen Server, die gespeicherten Presets bleiben unverändert.“
- Das Container-Protokoll enthält innerhalb von 30 s `Speaker <ID> does not use this OCT as its Marge server` und nicht die fremde Adresse `192.0.2.1`.
- OCTs Presets sind unverändert.
- Nach dem Zurückstellen sind die Presets innerhalb von 30 s weiterhin gleich, und im Protokoll steht für diesen Lauf keine solche Zeile mehr.
- Am Ende: `STANDBY` innerhalb von 20 s, Lautstärke `1`.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Der Test stellt die `margeURL` im Abschluss selbst zurück.
- Zeigt der Lautsprecher nach einem Abbruch noch auf `192.0.2.1` (`curl -s http://$OCT_HW_SPEAKER_IP:8090/info | grep -o "<margeURL>[^<]*"`), stellen Sie ihn wie der Test zurück und starten neu:
  ```bash
  curl -s -X POST "$CYPRESS_OCT_URL/api/setup/wizard/modify-config" -H "Content-Type: application/json" -d "{\"device_ip\":\"$OCT_HW_SPEAKER_IP\",\"target_addr\":\"$CYPRESS_OCT_URL\"}"
  curl -s -X POST "$CYPRESS_OCT_URL/api/setup/wizard/reboot-device" -H "Content-Type: application/json" -d "{\"ip\":\"$OCT_HW_SPEAKER_IP\"}"
  ```
  Nach dem Neustart `margeURL` prüfen, dann Lautstärke 1 und Standby (siehe H-11). Hilft das nicht: Wiederherstellung aus der Sicherung (H-10), danach H-14 erneut mit einem **neuen** Sicherungsordner.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-20 — Preset-Bild übersteht einen Neustart des Lautsprechers · P2

**Worum es geht.** Ein Preset (eine der sechs Lieblingstasten) kann ein Bild tragen, etwa das Senderlogo. Speichert ein Nutzer ein Preset direkt am Lautsprecher, meldet der Lautsprecher das an OCT; ist er mit OCT eingerichtet, holt er nach jedem Neustart seine Preset-Liste von OCT. Ließe OCT das Bild weg, wäre das Logo nach dem nächsten Neustart verschwunden. Der Test speichert ein Preset mit Bild direkt am Lautsprecher, prüft, dass OCT das Bild gespeichert hat, startet den Lautsprecher neu und prüft, dass das Bild noch da ist.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/preset-art.spec.ts` |
| **Nachtest-Fall** | T56 |
| **Lautsprecher** | Testgerät, mit diesem Test-OCT eingerichtet, Standby, Preset-Platz 6 leer |
| **Verändert** | speichert auf Platz 6 ein Preset „OCT art“ mit Bild (OCT speichert es mit); ein Neustart über OCT; löscht den Platz wieder; Lautstärke 1; spielt nichts |
| **Risiko** | mittel (Neustart, Preset-Platz wird beschrieben und wieder geleert) |
| **Dauer** | ca. 4-5 Minuten (Schätzung; gemessen: Lautsprecher nach 129 s zurück, dazu 60 s feste Wartezeit) |

**Voraussetzungen**
- H-14 ist für das Testgerät grün gelaufen; `/info` des Lautsprechers enthält den Host des Test-OCT (der Test prüft das).
- Benötigt aus dem Rahmenteil: `CYPRESS_OCT_URL` (LAN-Adresse, die der Lautsprecher erreicht, nicht `localhost`), `CYPRESS_HW_DEVICE_ID`, `OCT_HW_SPEAKER_IP`. Ohne diese oder ohne gültigen `CYPRESS_HW_PRESET` (1-6) und `CYPRESS_HW_REBOOT=1` überspringt sich der Test.
- Abweichend von der Standardbelegung wird `CYPRESS_HW_PRESET=6` nur für diesen Aufruf gesetzt: Der Platz muss **leer** sein (der Test prüft das und schlägt sonst fehl). Prüfen: `curl -s http://$OCT_HW_SPEAKER_IP:8090/presets | grep -c 'preset id="6"'` ergibt `0`.
- Lautsprecher in `STANDBY`, sonst überspringt sich der Test („speaker in use“).

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_PRESET=6 CYPRESS_HW_REBOOT=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/preset-art.spec.ts
```

**Ablauf**
1. Prüft, dass `/info` den Test-OCT nennt; überspringt sich außerhalb von Standby; prüft, dass Platz 6 leer ist.
2. Baut eine Senderadresse auf dem Test-OCT (`/core02/svc-bmx-adapter-orion/prod/orion/station?data=…`, Platzhalter-Stream `http://radio.example.org/s.mp3`) und speichert über `http://<IP>:8090/storePreset` auf Platz 6 das Preset „OCT art“ mit dem Bild `http://img.example.org/oct-preset-art.png`.
3. Fragt bis zu 30 s `GET /api/presets/<ID>/6` ab, bis OCT das Bild (`station_favicon`) gespeichert hat.
4. Startet den Lautsprecher über `POST /api/devices/<ID>/reboot` neu und wartet bis zu 90 s, bis er nicht mehr antwortet.
5. Wartet bis zu 240 s, bis Platz 6 wieder „OCT art“ enthält, dann fest 60 s (der Lautsprecher ersetzt seine Liste einige Sekunden nach dem Start durch die von OCT); gibt `back after <n> s` aus.
6. Prüft das Bild auf Platz 6.
7. Abschluss (immer): löscht Platz 6 über `/removePreset` und setzt die Lautstärke auf 1.
8. Wartet bis zu 15 s, bis Platz 6 leer ist, und prüft Lautstärke und Standby.

**Erwartetes Ergebnis**
- OCTs Preset meldet `station_favicon` = `http://img.example.org/oct-preset-art.png` innerhalb von 30 s.
- Der Lautsprecher geht innerhalb von 90 s vom Netz und ist innerhalb von 240 s mit „OCT art“ auf Platz 6 zurück.
- Nach Start plus 60 s enthält Platz 6 `<containerArt>http://img.example.org/oct-preset-art.png</containerArt>`.
- Am Ende: Platz 6 leer, Lautstärke `1`, Quelle `STANDBY`.
- Ausgabe: 1 Test bestanden.

**Aufräumen und bei Abbruch**
- Der Test leert Platz 6 und setzt die Lautstärke selbst. Ob OCT seine eigene Kopie des Platzes ebenfalls löscht, ist nicht belegt: prüfen Sie auf der Geräteseite, dass Platz 6 leer angezeigt wird.
- Bei Abbruch während des Neustarts: warten, bis der Lautsprecher antwortet, dann:
  ```bash
  curl -s -X POST http://$OCT_HW_SPEAKER_IP:8090/removePreset -d '<preset id="6"></preset>'
  curl -s -X POST http://$OCT_HW_SPEAKER_IP:8090/volume -d '<volume>1</volume>'
  curl -s http://$OCT_HW_SPEAKER_IP:8090/now_playing | grep -o 'source="[^"]*"'
  # nur wenn nicht source="STANDBY":
  curl -s -X POST "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/key?key=POWER&state=both"
  ```
  Danach auf der Geräteseite prüfen, dass Platz 6 leer ist.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

## Phase 4: Wiedergabe und Presets

Das ist der Alltag der Nutzer: ein Preset antippen, einen Sender suchen und abspielen, aus dem
Standby aufwachen, Presets speichern und umbenennen. Die Tests spielen hörbar, aber immer mit
Lautstärke 1.

**Zustand vorher:** Testgerät gekoppelt, Preset-Plätze wie in [Abschnitt 3](#3-preset-belegung)
belegt, Medienserver A auf dem Testgerät eingerichtet, Internet erreichbar, Testgerät im Standby.

### H-21 — Preset-Start zeigt nur „Startet…“ und dann „Läuft“ · P1

**Worum es geht.** Tippt man auf ein Preset (einen gespeicherten Lieblingssender auf einem der sechs Plätze), soll die Preset-Zeile zuerst „Startet…“ und dann „Läuft“ zeigen, ohne Zwischenzustände. Der Lautsprecher schickt beim Laden eines Streams mehrere Zwischenmeldungen; ein DLNA-Preset (Musik von einem Medienserver im Heimnetz, z. B. NAS oder FRITZ!Box) meldet sogar ein frühes „spielt“, bevor er überhaupt puffert (Daten vorlädt). Zeigte OCT „Läuft“ zu früh oder flackerte über „Pausiert“ oder einen leeren Zustand, wüsste der Nutzer nicht, ob sein Tippen gewirkt hat. Der Test liest die Zeile 30 Sekunden lang alle 200 ms ab und vergleicht sie mit den Meldungen des Lautsprechers.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/preset-start-steady.cy.ts` |
| **Nachtest-Fall** | T41 |
| **Lautsprecher** | Testgerät, Standby, Lautstärke 1 |
| **Verändert** | Lautstärke 1; spielt das Preset; endet **pausiert, nicht im Standby**. Keine Presets, keine Dateien geändert. |
| **Risiko** | gering |
| **Dauer** | ca. 1 min je Lauf (Schätzung; feste Beobachtung 30 s) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1, Radiosender). Fehlt eine davon, überspringt sich der Test.
- Testgerät im Standby, Lautstärke 1 (für T41 verlangt; der Test selbst prüft den Standby nicht).
- Die Zeile des gewählten Platzes ist nicht das gerade laufende oder pausierte Preset. Sonst bricht der Test ab mit `Preset row is "<Zustand>": choose a preset that is not the current one`.
- Der Test schreibt Lautstärke 1 und liest sie nach 1 s zurück; liest er etwas anderes, bricht er vor der Wiedergabe ab (`Speaker volume reads …, not 1: aborting before playback.`).
- Die Datei-Kopfzeile verlangt einen zweiten Lauf mit einem DLNA-Preset. Liegt auf Platz 3 oder 4 ein DLNA-Preset (siehe `CYPRESS_HW_PRESET_KINDS`), nehmen Sie diesen Platz für den zweiten Lauf. Gibt es kein DLNA-Preset, entfällt der zweite Lauf; vermerken Sie das in der Notiz.

**Aufruf**
```bash
cd apps/frontend
# Lauf 1: Radiosender auf Platz 1 (CYPRESS_HW_PRESET aus dem Rahmenteil)
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/preset-start-steady.cy.ts

# Vor Lauf 2: Lautsprecher von Hand in Standby schalten (siehe „Aufräumen“), dann
# Lauf 2: DLNA-Preset (Platz 3 oder 4, je nach Belegung)
CYPRESS_HW_PRESET=3 \
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/preset-start-steady.cy.ts
```

**Ablauf**
1. Setzt über OCT die Lautstärke auf 1, wartet 1 s und prüft, dass der Lautsprecher 1 meldet.
2. Öffnet die Geräteseite `/?device=<ID>` und wartet bis zu 20 s auf die Preset-Zeile des Platzes; prüft, dass sie im Ruhezustand ist.
3. Öffnet einen eigenen Live-Kanal zu OCT (`/api/events/device-stream`, über den OCT Zustandsänderungen sofort an den Browser schickt) und zeichnet die Wiedergabemeldungen des Lautsprechers auf.
4. Klickt auf die Abspieltaste des Presets (`preset-play-<Platz>`).
5. Liest den Zustand der Zeile alle 200 ms ab, bis 150 Messwerte (30 s) vorliegen.
6. Pausiert den Lautsprecher am Ende mit der Taste `PAUSE`.

**Erwartetes Ergebnis**
- Die Zeile zeigt nacheinander nur „Startet…“ und dann „Läuft“, oder sofort „Läuft“ (geprüft über die Zustände `starting` und `playing`; kein „Pausiert“, „Start fehlgeschlagen“ oder leerer Zustand dazwischen).
- Der Lautsprecher meldet nach dem Klick mindestens einmal `BUFFERING_STATE` (sonst Fehler `The speaker reported no BUFFERING after the click.`).
- Die Zeile zeigt „Läuft“ erst zum Zeitpunkt dieser Puffer-Meldung oder danach.
- Im Cypress-Protokoll stehen die beobachteten Zustände (`row states: …`) und die Zeit bis „Läuft“ (`row playing after … ms`).

**Aufräumen und bei Abbruch**
- Der Test sendet am Ende nur `PAUSE`. **Der Lautsprecher bleibt eingeschaltet und pausiert.** Schalten Sie ihn danach von Hand in Standby, bevor Sie H-22 oder einen zweiten Lauf starten:
```bash
curl -s -X PUT -H "Content-Type: application/json" -d '{"level":1}' "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/volume"
curl -s -X POST "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/key?key=POWER&state=both"
curl -s "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/now-playing"   # erwartet "source":"STANDBY"
```
- `POWER` schaltet um: Senden Sie die Taste nur, wenn der Lautsprecher nicht schon im Standby ist. Alternativ den Ein/Aus-Knopf auf der Gerätekarte benutzen.
- Bei Abbruch mittendrin: dieselben Befehle; Lautstärke danach erneut prüfen.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-22 — Lautstärke nach dem Start aus dem Standby; ehrliche Antwort auf eine Taste · P1

**Worum es geht.** Wacht ein SoundTouch aus dem Standby auf, springt seine Firmware auf ihre eigene Einschaltlautstärke (beobachtet: von 1 auf 10), was unangenehm laut sein kann. OCT soll direkt nach dem Start wieder die vorherige Lautstärke des Nutzers einstellen. Außerdem tut die Taste Play/Pause im Standby am Gerät nichts; OCT soll dann sagen, dass der Lautsprecher die Taste angenommen hat, ohne vorzutäuschen, es sei etwas passiert. Der Test prüft beides.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/wake-volume.cy.ts` |
| **Nachtest-Fall** | T24, T25 |
| **Lautsprecher** | Testgerät, Standby |
| **Verändert** | Lautstärke 1; sendet `PLAY_PAUSE`; spielt das Preset kurz (für etwa 1 s mit der Einschaltlautstärke der Firmware); endet im Standby. |
| **Risiko** | gering |
| **Dauer** | ca. 20–45 s (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1, gefüllt). Fehlt eine, überspringt sich der Test.
- Testgerät im Standby (nach H-21 von Hand). Sonst bricht der Test ab mit `Speaker is not in standby.`
- Rechnen Sie damit, dass der Lautsprecher beim Start etwa eine Sekunde laut ist.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/wake-volume.cy.ts
```

**Ablauf**
1. Prüft über OCT, dass die Quelle `STANDBY` ist; setzt Lautstärke 1 und wartet (bis 20 × 500 ms), bis der Lautsprecher 1 meldet.
2. Teil 1: sendet über OCT `POST /api/devices/<ID>/key?key=PLAY_PAUSE&state=both` und liest danach 5-mal in etwa 2 s die Quelle.
3. Teil 2: öffnet die Geräteseite und klickt auf die Abspieltaste von Platz `CYPRESS_HW_PRESET`.
4. Wartet (bis 20 × 500 ms), bis die Quelle nicht mehr `STANDBY` ist.
5. Wartet (bis 12 × 500 ms), bis die Lautstärke wieder 1 ist.
6. Setzt Lautstärke 1 und schaltet über den Ein/Aus-Knopf der Gerätekarte in Standby.

**Erwartetes Ergebnis**
- Teil 1: Die Antwort enthält `accepted by the speaker` (vollständig: „Key PLAY_PAUSE accepted by the speaker“); die Quelle bleibt bei allen Messungen `STANDBY`.
- Teil 2: Der Lautsprecher wacht innerhalb von 10 s auf, und die Lautstärke steht innerhalb von 6 s danach wieder auf 1.
- Am Ende zeigt die Gerätekarte innerhalb von 20 s den ausgeschalteten Zustand.

**Aufräumen und bei Abbruch**
- Der Test setzt selbst Lautstärke 1 und schaltet in Standby (auch bei einem Fehler).
- Hängt er mittendrin, Lautstärke 1 setzen und in Standby schalten (Befehle wie bei H-21, „Aufräumen“).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-23 — Play-Taste im Standby startet das zuletzt Gespielte · P2

**Worum es geht.** Die Play-Taste auf der Gerätekarte soll bei einem schlafenden Lautsprecher einfach das zuletzt Gespielte starten, so wie die Taste am Gerät. OCT führt dafür eine Liste „zuletzt gespielt“ (Recents) und lässt den Lautsprecher deren neuesten Eintrag spielen. Ohne diese Funktion täte die Play-Taste im Standby nichts, und der Nutzer müsste erst eine Quelle auswählen.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/play-key.cy.ts` |
| **Nachtest-Fall** | keiner (verwandt: T11, Schritt 4) |
| **Lautsprecher** | Testgerät, Standby |
| **Verändert** | Lautstärke 1; weckt den Lautsprecher und spielt den neuesten Recents-Eintrag; endet im Standby. |
| **Risiko** | gering |
| **Dauer** | ca. 30–90 s (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`. Fehlt eine, überspringt sich der Test.
- OCT kennt mindestens einen zuletzt gespielten Eintrag für das Testgerät (nach H-21 und H-22 erfüllt).
- Testgerät im Standby: Die Gerätekarte muss beim Öffnen den ausgeschalteten Zustand zeigen. Spielt der Lautsprecher (`PLAY_STATE`), bricht der Test ab mit `Speaker plays …: not starting over someone's playback.`
- Die Lautstärke muss nach dem Schreiben 1 lesen, sonst Abbruch vor der Wiedergabe.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/play-key.cy.ts
```

**Ablauf**
1. Prüft, dass der Lautsprecher nicht spielt; setzt Lautstärke 1, wartet 1 s, prüft 1.
2. Öffnet die Geräteseite und wartet bis zu 20 s auf den ausgeschalteten Ein/Aus-Knopf der Gerätekarte.
3. Klickt auf die Play/Pause-Taste der Karte (`dv-PLAY_PAUSE`, muss bedienbar sein).
4. Wartet bis zu 30 s auf die Anfrage `POST /api/devices/<ID>/play-recent`; setzt danach sofort Lautstärke 1.
5. Wartet bis zu 20 s auf den eingeschalteten Zustand und bis zu 30 s auf einen Sendernamen auf der Karte.
6. Fragt bis zu 30-mal im Sekundenabstand den Wiedergabezustand ab.
7. Schaltet über den Ein/Aus-Knopf der Karte in Standby.

**Erwartetes Ergebnis**
- `play-recent` antwortet mit HTTP 202.
- Die Gerätekarte zeigt „eingeschaltet“ und einen nicht leeren Sendernamen.
- Der Lautsprecher meldet innerhalb von etwa 30 s `PLAY_STATE` oder `BUFFERING_STATE`.

**Aufräumen und bei Abbruch**
- Der Test schaltet am Ende selbst in Standby.
- Bei Abbruch: Lautstärke 1 setzen und in Standby schalten (Befehle wie bei H-21).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-24 — Zuletzt gespielt: neuester Eintrag oben, nichts doppelt · P2

**Worum es geht.** Der Lautsprecher führt eine Liste „zuletzt gespielt“ und meldet jeden Start an seinen Cloud-Server, den OCT ersetzt. Speicherte OCT denselben Sender doppelt oder in falscher Reihenfolge, füllte sich die Liste am Lautsprecher und in Apps mit Doppelten, und die Play-Taste (H-23) startete das Falsche. Der Test spielt Preset A, dann B, dann wieder A und prüft danach die Liste des Lautsprechers und die von OCT.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/recents.cy.ts` |
| **Nachtest-Fall** | T11 |
| **Lautsprecher** | Testgerät, Standby oder zumindest nicht spielend; mit dem Test-OCT gekoppelt |
| **Verändert** | Lautstärke 1; drei Starts (A, B, A); neue Einträge in den Recents von Lautsprecher und OCT (gewollt); endet im Standby. |
| **Risiko** | gering |
| **Dauer** | ca. 1–2,5 min (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`. `CYPRESS_HW_PRESET` wird nicht benutzt.
- Der Lautsprecher ist mit diesem Test-OCT gekoppelt: Seine Kopplungsadresse (`margeURL` in `http://<IP>:8090/info`) enthält Host und Port aus `CYPRESS_OCT_URL`. Sonst Abbruch mit `Speaker reports to …, not this OCT: pair it first (T06).`
- Der Test nimmt die **ersten zwei gefüllten Plätze** des Lautsprechers mit einer Stream-Adresse (`location=`). Bei der empfohlenen Belegung sind das Platz 1 und 2 (zwei Radiosender). Sind Platz 1 oder 2 leer, nimmt er die nächsten, auch DLNA-Plätze.
- Lautsprecher spielt nicht (`PLAY_STATE` führt zum Abbruch `Speaker plays: not interrupting it.`).
- Der Test-PC erreicht den Lautsprecher direkt auf Port 8090.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/recents.cy.ts
```

**Ablauf**
1. Liest IP, Kopplungsadresse und Konto-Kennung (`margeAccountUUID`) vom Lautsprecher (`/info`); sucht die ersten zwei gefüllten Plätze; prüft, dass nichts spielt; setzt Lautstärke 1.
2. Öffnet die Geräteseite und wartet bis zu 20 s auf die Preset-Liste.
3. Für A, B, A: Klick auf die Abspieltaste, Lautstärke 1, dann bis zu 30-mal im Sekundenabstand `http://<IP>:8090/now_playing`, bis `PLAY_STATE` mit der Adresse dieses Presets erscheint; erneut Lautstärke 1.
4. Fragt bis zu 15-mal im Sekundenabstand die Recents-Liste bei OCT ab (`<OCT>/streaming/account/<Konto>/device/<ID>/recents`), bis A oben und B an zweiter Stelle steht.
5. Liest beide Listen (Lautsprecher `/recents` und OCT) und prüft sie.
6. Schaltet über die Gerätekarte in Standby.

**Erwartetes Ergebnis**
- In beiden Listen steht A an erster und B an zweiter Stelle.
- Keine Stream-Adresse kommt in einer Liste doppelt vor.
- Keine Liste hat mehr als 50 Einträge.

**Aufräumen und bei Abbruch**
- Der Test schaltet am Ende selbst in Standby. Die neuen Recents-Einträge bleiben (gewollt).
- Bei Abbruch: Lautstärke 1 setzen und in Standby schalten (Befehle wie bei H-21).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-25 — Jede Preset-Art startet und wird stimmig angezeigt · P1

**Worum es geht.** Presets können sehr Verschiedenes enthalten: Internetradio in zwei Streaming-Formaten (HLS und MP3), einen ganzen Album-Ordner vom Medienserver (DLNA), einen einzelnen DLNA-Titel oder einen Stream, den der Lautsprecher nicht abspielen kann. Der Test startet jede eingetragene Art aus ihrer Preset-Zeile und prüft, dass OCT-Anzeige und Lautsprecher übereinstimmen, dass ein nicht abspielbarer Stream als Fehler erscheint statt endlos zu laden, und dass ein DLNA-Inhalt pausiert und fortgesetzt werden kann. Er misst außerdem, wie lange jeder Start dauert.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/preset-kinds.cy.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | Testgerät, Standby oder zumindest nicht spielend |
| **Verändert** | Lautstärke 1 (nach jedem Start erneut); spielt jedes eingetragene Preset; pausiert und setzt das erste DLNA-Preset fort; endet im Standby. Schreibt einen Zeitbericht nach `.out/state-sync-gap-report/preset-kinds-<Zeitstempel>.json` (im Repository-Wurzelverzeichnis). Presets bleiben unverändert. |
| **Risiko** | gering |
| **Dauer** | ca. 2–6 min (Schätzung; je Art bis 60 s Warten plus bis 60 s Abfrage) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET_KINDS`. Ohne gültigen Eintrag in `CYPRESS_HW_PRESET_KINDS` überspringt sich der Test.
- `CYPRESS_HW_PRESET_KINDS` ist eine Komma-Liste `art:platz`; erlaubte Arten: `hls`, `mp3`, `dlna-folder`, `dlna-track`, `unsupported`. Nach der empfohlenen Belegung stehen Platz 3 und 4 darin (z. B. `dlna-folder:3,unsupported:4`). Wissen Sie, in welchem Format die Radiosender auf Platz 1 und 2 senden, ergänzen Sie sie (z. B. `hls:1,mp3:2`). Nicht eingetragene Arten meldet der Test als übersprungen.
- Jeder eingetragene Platz enthält bereits ein Preset genau dieser Art. Der Test legt keine Presets an.
- Für DLNA-Arten: Medienserver eingeschaltet und am Lautsprecher eingerichtet (nicht belegt, aber nötig zum Abspielen).
- Lautsprecher spielt nicht und puffert nicht (sonst Abbruch `Speaker plays …: not starting over someone's playback.`). Keine eingetragene Zeile zeigt „Läuft“.
- Die Lautstärke muss nach dem Schreiben 1 lesen, sonst Abbruch.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/preset-kinds.cy.ts
```

**Ablauf**
1. Prüft, dass nichts spielt; setzt Lautstärke 1, wartet 1 s, prüft 1.
2. Für jede eingetragene Art in der Reihenfolge `hls`, `mp3`, `dlna-folder`, `dlna-track`, `unsupported`: öffnet die Geräteseite, prüft, dass die Zeile existiert und nicht „Läuft“ zeigt, klickt die Abspieltaste und setzt Lautstärke 1.
3. Bei `unsupported`: wartet bis zu 60 s auf „Start fehlgeschlagen“ an der Zeile oder auf eine Quellen-Fehlermeldung; liest danach den Wiedergabezustand.
4. Bei allen anderen: wartet bis zu 60 s auf „Läuft“ an der Zeile; fragt bis zu 60-mal im Sekundenabstand, bis der Lautsprecher `PLAY_STATE` meldet; prüft die Texte der Gerätekarte.
5. Nur beim ersten DLNA-Preset: klickt die Play/Pause-Taste der Karte, erwartet `PAUSE_STATE` und „Pausiert“ an der Zeile; klickt erneut, erwartet `PLAY_STATE` und „Läuft“.
6. Zum Schluss: öffnet die Seite neu, schaltet über den Ein/Aus-Knopf in Standby, wartet auf `STANDBY` und schreibt den Zeitbericht.

**Erwartetes Ergebnis**
- `unsupported`: Fehleranzeige innerhalb von 60 s; der Lautsprecher meldet nicht `PLAY_STATE`.
- `hls` und `mp3`: Zeile „Läuft“ innerhalb von 60 s; Lautsprecher `PLAY_STATE` mit Quelle `LOCAL_INTERNET_RADIO`.
- `dlna-folder` und `dlna-track`: ebenso, mit Quelle `STORED_MUSIC`.
- Meldet der Lautsprecher eine Preset-Nummer, ist es der gestartete Platz.
- Sendername oder Titel auf der Gerätekarte ist nicht leer.
- DLNA-Pause: `PAUSE_STATE` und Zeile „Pausiert“; Fortsetzen: `PLAY_STATE` und Zeile „Läuft“.
- Im Protokoll und in der JSON-Datei steht je Art die Startdauer in ms.

**Aufräumen und bei Abbruch**
- Der Test schaltet am Ende selbst in Standby (ohne erneutes Setzen der Lautstärke, weil das den Lautsprecher wecken kann).
- Bei Abbruch: Lautstärke 1 setzen und in Standby schalten (Befehle wie bei H-21).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-26 — „Durchsuchen“ spielt sofort, ohne Presets zu ändern · P1

**Worum es geht.** Über „Durchsuchen“ auf der Gerätekarte kann man einen Radiosender oder Musik vom Medienserver sofort abspielen, ohne sie als Preset zu speichern. Das Fenster darf „Spielt auf …“ erst anzeigen, wenn der Lautsprecher wirklich spielt, nicht schon, wenn die Anfrage abgeschickt ist, und es darf die gespeicherten Presets nie verändern. Auch den gerade laufenden Sender erneut zu starten muss klappen, statt einen Fehler zu zeigen.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/play-now.cy.ts` |
| **Nachtest-Fall** | T39 |
| **Lautsprecher** | Testgerät, Standby oder zumindest nicht spielend |
| **Verändert** | Lautstärke 1 (nur wenn sie nicht schon 1 ist); spielt je Fall einen Sender oder DLNA-Inhalt; endet im Standby. Schreibt einen Zeitbericht nach `.out/hw-play-now/play-now-<Zeitstempel>.json` (Repository-Wurzel). Presets werden nicht geändert (wird geprüft). |
| **Risiko** | gering |
| **Dauer** | ca. 2–5 min (Schätzung; bis zu 5 Fälle) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID` (Pflicht). Für die einzelnen Fälle zusätzlich: `CYPRESS_HW_TUNEIN_STATION`, `CYPRESS_HW_RADIOBROWSER_STATION`, `CYPRESS_HW_DLNA_SERVER`, `CYPRESS_HW_DLNA_TRACK`, `CYPRESS_HW_DLNA_FOLDER`. Fehlt der Wert eines Falls, wird nur dieser Fall übersprungen.
- Der Neustart-Fall läuft nur, wenn `CYPRESS_HW_TUNEIN_STATION` und `CYPRESS_HW_RADIOBROWSER_STATION` denselben Sendernamen haben (der Sender muss bei beiden Anbietern unter genau diesem Namen zu finden sein).
- DLNA: Der Medienserver ist eingeschaltet und am Lautsprecher eingerichtet; jeder Ordner auf dem Pfad (z. B. `Audio > Albums > <Album> > <Titel>`) steht auf der ersten Seite seines übergeordneten Ordners.
- OCT kennt das Gerät (sonst `OCT does not list device …`). Lautsprecher spielt und puffert nicht (sonst `Speaker plays …: not starting over someone's playback.`).
- Internetzugang für die Sendersuche (TuneIn, RadioBrowser). Der Test-PC erreicht den Lautsprecher auf Port 8090.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/play-now.cy.ts
```

**Ablauf**
1. Sucht die IP des Lautsprechers bei OCT; prüft, dass er nicht spielt; setzt Lautstärke 1, falls nötig; speichert die Preset-Liste des Lautsprechers (`/presets`).
2. Jeder Fall öffnet die Geräteseite auf Deutsch, klickt „Durchsuchen“ und erwartet die Überschrift „Auf … abspielen“.
3. TuneIn bzw. RadioBrowser: wählt den Anbieter-Reiter, tippt den Sendernamen und klickt „<Name> abspielen“.
4. Neustart: spielt den Sender über TuneIn, dann im selben Fenster über RadioBrowser, dann dieselbe RadioBrowser-Zeile noch einmal.
5. DLNA-Titel: Reiter „DLNA“, wartet auf das Ende der Netzwerksuche, klickt „<Server> öffnen“, für jeden Ordner „Ordner <Name> öffnen“, dann „<Titel> abspielen“.
6. DLNA-Ordner: öffnet alle Ordner des Pfads und klickt „Ganzen Ordner <Name> abspielen“.
7. Nach jedem Abspielklick: wartet bis zu 30 s auf `POST /api/devices/<ID>/play`, setzt Lautstärke 1, wartet bis zu 60 s auf „Spielt auf“ und liest dann direkt beim Lautsprecher (`/now_playing`), was er spielt.
8. Zum Schluss: Standby über die Gerätekarte, Prüfung von Lautstärke und Presets, Zeitbericht schreiben.

**Erwartetes Ergebnis**
- Die Statuszeile im Fenster zeigt zuerst „Wird auf <Gerät> gestartet …“ (geprüft wird der Teil „gestartet“) und innerhalb von 60 s „Spielt auf <Gerät>“; im Fenster erscheint keine Fehlermeldung.
- `/play` antwortet mit HTTP 202.
- Wenn „Spielt auf“ erscheint, meldet der Lautsprecher selbst bereits `PLAY_STATE`.
- Sender: Der Sender- bzw. Titelname am Lautsprecher ist genau der gesuchte Name; die Statuszeile enthält ihn. Neustart über den anderen Anbieter: andere Stream-Adresse als vorher; dieselbe Zeile erneut: dieselbe Adresse.
- DLNA-Titel: Quelle `STORED_MUSIC`, Titelname wie angeklickt, Adresse `<object_id> TRACK` wie von OCT gesendet; die Zeile ist als „jetzt abspielen“ markiert (`data-play="now"`).
- DLNA-Ordner: Quelle `STORED_MUSIC`, Album gleich dem Ordnernamen, Adresse gleich der gesendeten `object_id`.
- Am Ende: Gerätekarte ausgeschaltet; Lautsprecher meldet Lautstärke 1; seine Preset-Liste ist unverändert („speaker presets unchanged“).

**Aufräumen und bei Abbruch**
- Der Test schaltet am Ende selbst in Standby und prüft Lautstärke und Presets.
- Bei Abbruch: Lautstärke 1 setzen, in Standby schalten (Befehle wie bei H-21) und die Presets mit `curl -s "http://$OCT_HW_SPEAKER_IP:8090/presets"` gegen die empfohlene Belegung prüfen.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-27 — DLNA-Ordner und -Titel als Preset speichern · P1

**Worum es geht.** Nutzer können einen Album-Ordner oder ein einzelnes Lied vom Medienserver als Preset speichern. Der Test klickt sich im Preset-Fenster wie ein Nutzer durch den Medienserver, speichert und lädt danach die Presets vom Lautsprecher zurück, um zu beweisen, dass der Lautsprecher sie wirklich gespeichert hat. Ein SoundTouch hält jeden Inhalt nur auf einem Platz; speichert man dasselbe Album ein zweites Mal, löscht er es stillschweigend vom anderen Platz. Der Test prüft deshalb auch, dass sich kein anderer Platz verändert hat.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/dlna-preset-save.cy.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | Testgerät, Zustand egal (es wird nichts abgespielt) |
| **Verändert** | Schreibt Platz `CYPRESS_HW_DLNA_PRESET` (Platz 5) am Lautsprecher und in OCT (erst Ordner, dann Titel); löst Preset-Abgleiche aus; leert den Platz am Ende wieder. |
| **Risiko** | gering, solange die Voraussetzungen stimmen; liegt der Inhalt schon auf einem anderen Platz, verschwindet er dort (wird erkannt, nicht verhindert) |
| **Dauer** | ca. 2–4 min (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_DLNA_PRESET` (Platz 5), `CYPRESS_HW_DLNA_SERVER`; dazu `CYPRESS_HW_DLNA_FOLDER` und/oder `CYPRESS_HW_DLNA_TRACK`. Ohne Platz oder Server überspringt sich der Test; ohne Ordner bzw. Titel nur der jeweilige Fall.
- Platz 5 ist leer (OCT antwortet auf `GET /api/presets/<ID>/5` mit 404). Sonst Abbruch: `Slot 5 is not empty: choose an empty slot.`
- Ordner und Titel liegen auf **keinem** anderen Platz, also insbesondere nicht auf den DLNA-Plätzen 3 oder 4 aus `CYPRESS_HW_PRESET_KINDS`.
- Jeder Ordner auf dem Pfad steht unter den ersten 50 Einträgen seines übergeordneten Ordners.
- Medienserver eingeschaltet und am Lautsprecher eingerichtet. Der Test stellt die Oberfläche selbst auf Englisch.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/dlna-preset-save.cy.ts
```

**Ablauf**
1. Prüft, dass Platz 5 leer ist; gleicht die Presets ab und merkt sich die übrigen Plätze.
2. Ordner-Fall: öffnet die Geräteseite (Englisch), das Fenster des Platzes und den DLNA-Modus; wartet bis zu 30 s auf die Serverliste; geht über „All media servers“ und „Open <Server>“ zur Wurzel des Servers.
3. Klickt „Open folder <Name>“ für jeden Ordner außer dem letzten Pfadteil, dann „Select <letzter Pfadteil>“.
4. Erscheint ein Warnhinweis (erster Eintrag des Ordners ist kein Lied), muss er vollständig im sichtbaren Bereich liegen; der Test klickt „Save anyway“.
5. Wartet bis zu 30 s auf `POST /api/presets/dlna`; prüft den Namen in der Zeile; klickt „Load from device“, wartet auf den Abgleich, prüft den Namen erneut und vergleicht die übrigen Plätze.
6. Titel-Fall: gleiche Navigation, „Select <Titel>“, gleiche Prüfungen.
7. Löscht Platz 5 am Ende.

**Erwartetes Ergebnis**
- Speichern antwortet mit HTTP 201.
- Die Zeile von Platz 5 enthält den Ordner- bzw. Titelnamen, vor und nach „Load from device“ (Abgleich HTTP 200).
- Alle anderen Plätze sind unverändert („the content must not be on another slot“).
- Ordner-Fall: Entweder schließt das Fenster sofort, oder der Warnhinweis liegt vollständig im sichtbaren Bereich.
- Nach dem Test ist Platz 5 wieder leer (404).

**Aufräumen und bei Abbruch**
- Der Test leert Platz 5 am Ende selbst (am Lautsprecher und in OCT).
- Bei Abbruch vor dem Aufräumen: Platz 5 in OCT löschen (oder `curl -s -X DELETE "$CYPRESS_OCT_URL/api/presets/$CYPRESS_HW_DEVICE_ID/5"`) und mit `curl -s "http://$OCT_HW_SPEAKER_IP:8090/presets"` prüfen, dass kein anderer Platz seinen Inhalt verloren hat.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-28 — Am Lautsprecher umbenanntes Preset behält seinen Namen · P2

**Worum es geht.** Ein Preset kann außerhalb von OCT umbenannt werden, etwa durch eine andere App, die direkt mit dem Lautsprecher spricht. Drückt der Nutzer danach „Vom Gerät laden“, muss OCT den Namen des Lautsprechers übernehmen statt seinen eigenen, älteren Namen zu behalten. Sonst zeigte OCT einen veralteten Namen und könnte ihn später zurück auf den Lautsprecher schreiben und so die Umbenennung rückgängig machen.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/preset-rename.cy.ts` |
| **Nachtest-Fall** | T13 |
| **Lautsprecher** | Testgerät, Zustand egal (es wird nichts abgespielt) |
| **Verändert** | Benennt Platz 1 am Lautsprecher in „OCT Rename Test“ um (gleicher Sender) und schreibt danach den alten Namen zurück. OCT behält „OCT Rename Test“ bis zum nächsten „Vom Gerät laden“. |
| **Risiko** | gering |
| **Dauer** | ca. 15–40 s (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1).
- Platz 1 enthält einen Radiosender mit Stream-Adresse (`location=` im Preset). Ist er leer, bricht der Test ab: `Slot 1 is empty: store a radio station there first.`
- Der Test-PC erreicht den Lautsprecher auf Port 8090.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/preset-rename.cy.ts
```

**Ablauf**
1. Liest die IP bei OCT und die Presets direkt vom Lautsprecher; merkt sich Inhalt und Namen von Platz 1.
2. Schreibt denselben Inhalt mit dem Namen „OCT Rename Test“ direkt am Lautsprecher (`POST http://<IP>:8090/storePreset`).
3. Öffnet die Geräteseite und klickt „Vom Gerät laden“.
4. Schreibt am Ende den ursprünglichen Namen am Lautsprecher zurück.

**Erwartetes Ergebnis**
- Die Abspieltaste von Platz 1 trägt innerhalb von 20 s den Titel „OCT Rename Test“.

**Aufräumen und bei Abbruch**
- Der Test schreibt den alten Namen nur am Lautsprecher zurück. Drücken Sie danach auf der Geräteseite von Hand „Vom Gerät laden“, damit auch OCT wieder den alten Namen zeigt.
- Bei Abbruch vor dem Zurückschreiben: Den Namen wie in T13 (Schritt 2) mit `storePreset` zurücksetzen oder den Sender in OCT neu auf Platz 1 speichern, dann „Vom Gerät laden“.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-29 — Radiosender zeigt Titel und Interpret; Preset-Zeile „Läuft“ · P2

**Worum es geht.** Internetradiosender schicken den laufenden Titel als Text im Stream mit (sogenannte ICY-Titel). OCT liest sie und zeigt Titel und Interpret auf der Gerätekarte. TuneIn-Sender speichert OCT ohne direkte Stream-Adresse; OCT muss die Adresse erst nachschlagen, bevor es die Titel lesen kann. Ohne das zeigten TuneIn-Presets keine Titel, RadioBrowser-Sender aber schon. Der Test prüft außerdem, dass die gestartete Preset-Zeile als „Läuft“ markiert ist.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/radio-now-playing.cy.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | Testgerät, Standby oder zumindest nicht spielend |
| **Verändert** | **Überschreibt Platz 1** (`CYPRESS_HW_PRESET`) am Lautsprecher und in OCT, erst mit dem TuneIn-, dann mit dem RadioBrowser-Sender; stellt ihn nicht wieder her. Lautstärke 1; spielt die Sender; endet im Standby. |
| **Risiko** | mittel (Preset überschrieben) |
| **Dauer** | ca. 1–3 min (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1), `CYPRESS_HW_TUNEIN_STATION` (ein TuneIn-Sender, der ICY-Titel sendet). Optional `CYPRESS_HW_RADIOBROWSER_STATION`; ohne ihn wird der zweite Teil übersprungen.
- **Notieren Sie vorher Sender und Anbieter von Platz 1**, damit Sie ihn danach wiederherstellen können.
- Die beiden Sender liegen auf keinem anderen Platz als Platz 1 (insbesondere nicht auf Platz 2). Sonst entfernt der Lautsprecher sie beim Speichern stillschweigend vom anderen Platz.
- Lautsprecher spielt nicht (sonst `Speaker plays …: not starting over someone's playback.`). Lautstärke muss nach dem Schreiben 1 lesen.
- Internetzugang für Suche und Streams.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/radio-now-playing.cy.ts
```

**Ablauf**
1. Prüft, dass nichts spielt; setzt Lautstärke 1, wartet 1 s, prüft 1.
2. Teil 1 (TuneIn): öffnet die Geräteseite und das Fenster von Platz 1, wählt den Reiter „TuneIn“, tippt den Sendernamen, klickt den ersten passenden Treffer (bis 30 s) und dann „Als Preset speichern“; wartet bis zu 30 s auf `POST /api/presets/set`.
3. Prüft, dass das Fenster schließt und die Zeile nicht „Läuft“ zeigt; klickt die Abspieltaste, wartet bis zu 20 s auf „eingeschaltet“, setzt Lautstärke 1.
4. Wartet bis zu 60 s auf einen Titel auf der Gerätekarte; meldet OCT einen Interpreten, wartet bis zu 30 s auf dessen Anzeige; die Zeile zeigt innerhalb von 30 s „Läuft“.
5. Teil 2 (RadioBrowser, falls gesetzt): gleicher Ablauf mit dem Reiter „RadioBrowser“; die Zeile zeigt innerhalb von 60 s „Läuft“.
6. Schließt ein offenes Fenster und schaltet über die Gerätekarte in Standby.

**Erwartetes Ergebnis**
- Speichern antwortet mit HTTP 201 und dem Anbieter `tunein` (Teil 1) bzw. `radiobrowser` (Teil 2).
- Direkt nach dem Speichern ist die ersetzte Zeile nicht als „Läuft“ markiert.
- TuneIn: Die Gerätekarte zeigt einen nicht leeren Titel; meldet OCT einen Interpreten, wird er angezeigt (bei Wortbeiträgen ohne „ - “ im Titel entfällt diese Prüfung, im Protokoll steht dann `artist check skipped`); die Zeile zeigt „Läuft“.
- RadioBrowser: Die Zeile zeigt „Läuft“.

**Aufräumen und bei Abbruch**
- Der Test schaltet am Ende in Standby, **stellt Platz 1 aber nicht wieder her**. Danach liegt dort der RadioBrowser-Sender (ohne `CYPRESS_HW_RADIOBROWSER_STATION` der TuneIn-Sender).
- Stellen Sie Platz 1 von Hand wieder her: Geräteseite → bei Platz 1 „Sender für Preset 1 ändern“ → Reiter des notierten Anbieters → Sender suchen und auswählen → „Als Preset speichern“. Prüfen Sie danach mit `curl -s "http://$OCT_HW_SPEAKER_IP:8090/presets"`, dass Platz 1 wieder einen Radiosender mit `location=` enthält. H-31 bis H-34 und H-36 brauchen dort einen Radiosender.
- Wenn H-30 direkt folgt, können Sie die Wiederherstellung bis nach H-30 aufschieben.
- Bei Abbruch zusätzlich: offenes Fenster schließen, Lautstärke 1 setzen, in Standby schalten (Befehle wie bei H-21).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-30 — Bearbeiten eines Radio-Presets füllt den Reiter „Stream-URL“ vor · P3

**Worum es geht.** Bearbeitet ein Nutzer ein Radio-Preset, das aus RadioBrowser oder TuneIn stammt, und wechselt auf den Reiter „Stream-URL“, soll das Formular schon zeigen, woher der Sender spielt (seine Stream-Adresse), dazu Name und Logo. Für TuneIn muss OCT die echte Stream-Adresse erst nachschlagen. Ohne das sähe der Nutzer ein leeres Formular und könnte ein kaputtes Preset speichern; das bloße Öffnen des Fensters darf das Preset außerdem nie verändern.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware/edit-prefill.cy.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | Testgerät, Zustand egal (es wird nichts abgespielt) |
| **Verändert** | **Überschreibt Platz 1** (`CYPRESS_HW_PRESET`) zweimal (RadioBrowser-Sender, dann TuneIn-Sender) am Lautsprecher und in OCT; stellt ihn nicht wieder her. |
| **Risiko** | mittel (Preset überschrieben) |
| **Dauer** | ca. 1–2 min (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1), `CYPRESS_HW_RADIOBROWSER_STATION`, `CYPRESS_HW_TUNEIN_STATION`. Fehlt eine davon, überspringt sich der ganze Test.
- Sender und Anbieter von Platz 1 notiert (falls nicht schon bei H-29 geschehen).
- Die beiden Sender liegen auf keinem anderen Platz als Platz 1 (wie bei H-29).
- Internetzugang für beide Sendersuchen.

**Aufruf**
```bash
cd apps/frontend
npx cypress run --config-file cypress.hardware.config.ts --browser electron --spec tests/hardware/edit-prefill.cy.ts
```

**Ablauf**
1. Vor jedem Teil: öffnet die Geräteseite und wartet bis zu 20 s, bis die Presets geladen sind.
2. Teil 1 (RadioBrowser): öffnet das Fenster von Platz 1, Reiter „RadioBrowser“, tippt den Sender, klickt den ersten passenden Treffer und „Als Preset speichern“; wartet bis zu 30 s auf `POST /api/presets/set`; das Fenster schließt.
3. Öffnet Platz 1 erneut („Sender für Preset 1 ändern“), klickt „Stream-URL“ und liest die Felder; schließt das Fenster ohne zu speichern.
4. Teil 2 (TuneIn): gleicher Ablauf mit dem Reiter „TuneIn“.

**Erwartetes Ergebnis**
- Speichern antwortet mit HTTP 201; das Fenster schließt.
- Der Knopf „Stream-URL“ ist danach aktiv (`aria-pressed="true"`).
- Das Namensfeld enthält den gespeicherten Sendernamen, das Logo-Feld die gespeicherte Logo-Adresse (oder ist leer, wenn keine gespeichert wurde).
- RadioBrowser: Die gespeicherte Stream-Adresse beginnt mit `http://` oder `https://`, und das Feld „Stream-URL“ enthält genau sie.
- TuneIn: Das Feld „Stream-URL“ enthält eine Adresse mit `http://` oder `https://` (von OCT nachgeschlagen; gespeichert wurde keine).
- Das Fenster schließt nach dem Abbrechen innerhalb von 10 s.

**Aufräumen und bei Abbruch**
- Der Test räumt nichts auf. Danach liegt auf Platz 1 der TuneIn-Sender.
- **Stellen Sie Platz 1 wieder auf den notierten Radiosender** (Vorgehen wie bei H-29, „Aufräumen“) und prüfen Sie `curl -s "http://$OCT_HW_SPEAKER_IP:8090/presets"`. Ohne diesen Schritt können H-31, H-33, H-34 und H-36 fehlschlagen.
- Bei Abbruch: offenes Fenster schließen, dann ebenso Platz 1 wiederherstellen.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

## Phase 5: Live-Abgleich, Verbindung und Server-Neustart

OCT zeigt den Zustand des Lautsprechers live in jedem offenen Browser. Diese Tests prüfen, dass
Änderungen am Lautsprecher, an OCT oder in einem zweiten Browser überall ankommen, dass ein
Neustart von Lautsprecher oder OCT die Seite nicht „einfrieren“ lässt und dass Änderungen während
eines Ausfalls nicht verloren gehen. H-33, H-34 und H-40 starten den Test-OCT neu: In dieser Zeit
darf niemand anderes ihn benutzen.

**Zustand vorher:** Testgerät gekoppelt, Platz `CYPRESS_HW_PRESET` mit einem Radiosender, Standby.

### H-31 — Zwei offene Seiten folgen dem Lautsprecher; Ein/Aus-Knopf wie die Gerätetaste · P1

**Worum es geht.** Oft ist OCT an mehreren Stellen gleichzeitig offen, etwa auf Handy und Laptop. Drückt jemand eine Taste am Lautsprecher oder ändert etwas in einem anderen Browser, muss jede offene Seite den neuen Stand innerhalb von wenigen Sekunden zeigen, ohne neu zu laden. Der Test prüft außerdem, dass der Ein/Aus-Knopf in OCT genau wie die Ein/Aus-Taste des Lautsprechers wirkt: Einschalten setzt den zuletzt gespielten Sender fort. Ohne das zeigten Seiten eine veraltete Lautstärke oder einen falschen Ein/Aus-Zustand, und Nutzer drückten Knöpfe auf Grund falscher Angaben.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/state-sync.spec.ts` |
| **Nachtest-Fall** | keiner (verwandt: T15) |
| **Lautsprecher** | Testgerät, Standby, nicht spielend |
| **Verändert** | Lautstärke 1 und 2; spielt Platz 1; schaltet aus, ein und wieder aus; endet im Standby mit Lautstärke 1. Keine Presets, keine Dateien geändert. |
| **Risiko** | gering |
| **Dauer** | ca. 1–2 min (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1, Radiosender). Fehlt eine, überspringt sich der Test.
- Platz 1 enthält am Lautsprecher einen Radiosender (kein DLNA-Inhalt), sonst **Fehler** (kein Überspringen): `Slot 1 must hold a radio preset.` Nach H-29/H-30 muss Platz 1 wiederhergestellt sein.
- Lautsprecher im Standby und nicht spielend, sonst **Fehler**: `Speaker plays …: not starting over someone's playback.` bzw. `Speaker is on (…): start from standby.`
- Die Sprache des Lautsprechers ist eingestellt (nach dem Einrichtungsassistenten der Fall). Sonst wacht er im Einrichtungsmodus auf und der letzte Schritt scheitert.
- Der Test-PC erreicht den Lautsprecher direkt auf Port 8090.

**Aufruf**
```bash
cd apps/frontend
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/state-sync.spec.ts
```

**Ablauf**
1. Liest die IP bei OCT und den Inhalt von Platz 1 direkt vom Lautsprecher.
2. Prüft Standby; setzt über OCT Lautstärke 1 und liest sie nach 1 s am Lautsprecher zurück; hat das Schreiben ihn geweckt, drückt er die Ein/Aus-Taste und wartet bis zu 10 s auf Standby.
3. Öffnet zwei voneinander unabhängige Browserfenster (Seite A und B) auf der Geräteseite; beide zeigen innerhalb von 20 s „ausgeschaltet“.
4. Wählt Platz 1 direkt am Lautsprecher (`POST /select`, nicht über OCT); wartet bis zu 60 s auf Wiedergabe; setzt Lautstärke 1. Beide Seiten müssen „eingeschaltet“ zeigen, dann die Zeile von Platz 1 „Läuft“.
5. Setzt am Lautsprecher Lautstärke 2, dann 1; beide Seiten zeigen jeweils den neuen Wert.
6. Drückt die Ein/Aus-Taste des Lautsprechers (über seine API); beide Seiten zeigen „ausgeschaltet“.
7. Wartet 3 s; klickt in Seite A den Ein/Aus-Knopf; der Lautsprecher wacht innerhalb von 20 s auf; Lautstärke 1; vergleicht Quelle und Stream-Adresse mit dem Stand vor dem Ausschalten; beide Seiten zeigen „eingeschaltet“.
8. Klickt in Seite A erneut den Ein/Aus-Knopf; der Lautsprecher geht innerhalb von 10 s in Standby; beide Seiten zeigen „ausgeschaltet“.

**Erwartetes Ergebnis**
- Jede Anzeigeänderung erscheint auf **beiden** Seiten innerhalb von 3 s nach der Änderung am Lautsprecher bzw. in Seite A. Im Protokoll steht je Schritt `…: both pages after … ms`.
- Ein Verfehlen erscheint als `…: MISSED 3000 ms, both pages after … ms` (oder `not within 30 s`) und lässt den Test scheitern.
- Nach dem Einschalten über OCT spielt der Lautsprecher dieselbe Quelle und dieselbe Stream-Adresse wie vor dem Ausschalten („resumes the last source“).
- Am Ende: Lautsprecher im Standby, Lautstärke 1.

**Aufräumen und bei Abbruch**
- Der Test bringt den Lautsprecher am Ende immer in Standby mit Lautstärke 1. Scheitert das, steht im Protokoll `CLEANUP FAILED, check the speaker (power, volume)`.
- Dann von Hand Lautstärke 1 setzen und in Standby schalten (Befehle wie bei H-21).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-32 — Gerät geht beim Neustart offline und kommt ohne Neuladen zurück · P1

**Worum es geht.** Startet ein Lautsprecher neu oder verliert er den Strom, soll die geöffnete OCT-Seite sofort „Gerät nicht erreichbar“ melden und den Hinweis von selbst entfernen, sobald der Lautsprecher zurück ist. Früher bemerkte die Seite den Ausfall entweder gar nicht oder zeigte den Lautsprecher bis zum Neuladen weiter als offline. Der Test startet den echten Lautsprecher über OCT neu (derselbe Neustart wie über den Knopf in der Kopfzeile) und beobachtet währenddessen die offene Geräteseite.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/connection-state.spec.ts` |
| **Nachtest-Fall** | T08, T14 |
| **Lautsprecher** | Testgerät, nicht spielend (Standby empfohlen) |
| **Verändert** | Startet den Lautsprecher einmal neu; setzt danach über OCT Lautstärke 1. Keine Presets oder Einstellungen. |
| **Risiko** | mittel (Neustart) |
| **Dauer** | ca. 2–4 min (Schätzung; Startzeit des Lautsprechers 1–2 min) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`; dazu der Freischalter `CYPRESS_HW_REBOOT=1` (im Aufruf). Ohne ihn überspringt sich der Test.
- Spielt der Lautsprecher (`PLAY_STATE`), überspringt sich der Test (`speaker plays: not rebooting it`).
- Die Geräteseite zeigt innerhalb von 20 s die Preset-Liste und zu Beginn keinen Offline-Hinweis.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_REBOOT=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/connection-state.spec.ts
```

**Ablauf**
1. Liest den Wiedergabezustand bei OCT; überspringt bei `PLAY_STATE`.
2. Öffnet die Geräteseite (Deutsch), wartet bis zu 20 s auf die Preset-Liste und prüft, dass kein Offline-Hinweis da ist; beginnt zu zählen, ob die Seite neu geladen wird.
3. Startet den Lautsprecher über OCT neu (`POST /api/devices/<ID>/reboot`).
4. Wartet bis zu 60 s, bis der Offline-Hinweis erscheint.
5. Wartet bis zu 240 s, bis der Hinweis von selbst verschwindet; die Preset-Liste ist wieder sichtbar.
6. Prüft, dass die Seite nie neu geladen wurde.
7. Setzt über OCT Lautstärke 1 und liest sie zurück.

**Erwartetes Ergebnis**
- Der Hinweis „Gerät nicht erreichbar“ (darunter `"<Name>" ist offline oder nicht im Netzwerk.`) erscheint innerhalb von 60 s nach dem Neustartbefehl. Der Test prüft das Element, nicht den Text.
- Der Hinweis verschwindet innerhalb von 240 s von selbst; die Preset-Liste ist sichtbar; die Seite wurde nicht neu geladen („the page was not reloaded“).
- Die Lautstärke liest danach 1.

**Aufräumen und bei Abbruch**
- Der Test setzt nur am Ende Lautstärke 1. Die Kopfzeile der Datei verspricht „Standby“, der Code schaltet aber nicht aus; vermutlich kommt der Lautsprecher nach dem Neustart im Standby zurück (nicht belegt). Prüfen Sie den Zustand und schalten Sie bei Bedarf von Hand in Standby.
- Bei Abbruch: warten, bis der Lautsprecher wieder erreichbar ist (`curl -s "http://$OCT_HW_SPEAKER_IP:8090/info"`), dann Lautstärke 1 setzen und in Standby schalten (Befehle wie bei H-21). Die Firmware hebt die Lautstärke nach einem Neustart an.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-33 — Offene Seite folgt nach einem OCT-Neustart wieder den Änderungen · P1

**Worum es geht.** Die Seite bekommt Änderungen live über einen Ereignis-Kanal (eine dauerhaft offene Verbindung, über die OCT Neuigkeiten an den Browser schiebt). Startet der OCT-Server neu, muss sich der Browser selbst wieder verbinden; sonst bleibt die Seite bis zum Neuladen auf altem Stand stehen. Der Test lässt eine Geräteseite offen, startet OCT neu, benennt über OCT ein Preset um und prüft, dass die offene Seite den neuen Namen ohne Neuladen zeigt.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/sse-reconnect.spec.ts` |
| **Nachtest-Fall** | keiner (verwandt: T54) |
| **Lautsprecher** | Testgerät, Zustand egal (es wird nichts abgespielt) |
| **Verändert** | Startet den Test-OCT neu; benennt Platz 1 über OCT in „<Sender> (restart check)“ um und stellt den alten Namen wieder her (vermutlich auch am Lautsprecher, nicht belegt). |
| **Risiko** | hoch (OCT-Neustart) |
| **Dauer** | ca. 1–2 min (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1); dazu `CYPRESS_HW_RESTART_CMD` (im Aufruf): ein Befehl, der **den Test-OCT** neu startet, z. B. `ssh <Host> docker restart <CONTAINER>`. Fehlt eine Angabe, überspringt sich der Test.
- Der Befehl läuft ohne Rückfrage (z. B. SSH-Schlüssel) und ist innerhalb von 60 s fertig; OCT antwortet innerhalb von 90 s danach wieder.
- OCT führt auf Platz 1 einen Radiosender (kein DLNA). Sonst **Fehler** (kein Überspringen): `Slot 1 must hold a radio preset.`
- Kein anderer Test läuft gleichzeitig.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_RESTART_CMD='ssh <Host> docker restart <CONTAINER>' \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/sse-reconnect.spec.ts
```

**Ablauf**
1. Liest die Presets bei OCT und sucht Platz 1; bricht ab, wenn er fehlt oder DLNA ist.
2. Öffnet die Geräteseite und wartet (bis 120 s), bis der Ereignis-Kanal (`/api/events/device-stream`) antwortet; die Zeile von Platz 1 zeigt innerhalb von 20 s den Sendernamen.
3. Führt `CYPRESS_HW_RESTART_CMD` aus; fragt jede Sekunde bis zu 90 s `/api/devices` ab, bis OCT wieder antwortet; wartet (bis 120 s), bis die Seite den Ereignis-Kanal neu geöffnet hat.
4. Benennt Platz 1 über `POST /api/presets/set` in „<Sender> (restart check)“ um.
5. Schreibt am Ende in jedem Fall den alten Namen zurück.

**Erwartetes Ergebnis**
- Der Ereignis-Kanal öffnet beim Laden und nach dem Neustart erneut, ohne dass die Seite neu geladen wird.
- Das Umbenennen antwortet mit HTTP 201.
- Die Zeile von Platz 1 zeigt innerhalb von 30 s „<Sender> (restart check)“.

**Aufräumen und bei Abbruch**
- Der Test schreibt den alten Namen selbst zurück.
- Bei Abbruch: Prüfen, dass OCT läuft (`curl -s "$CYPRESS_OCT_URL/health"`); sonst den Container von Hand starten. Steht noch „(restart check)“ im Namen, Platz 1 in OCT wieder unter dem alten Namen speichern (Vorgehen wie bei H-29, „Aufräumen“).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-34 — Am Lautsprecher geändertes Preset erscheint nach einem OCT-Ausfall · P2

**Worum es geht.** Presets liegen sowohl am Lautsprecher als auch in OCT. Ändert der Nutzer ein Preset am Lautsprecher, während OCT aus ist (Update, Stromausfall), muss OCT das beim Wiederanlaufen von selbst bemerken, ohne dass jemand „Vom Gerät laden“ drückt. Sonst zeigte OCT einen alten Namen oder schriebe später seine veraltete Liste zurück auf den Lautsprecher, und das neue Preset wäre weg. Der Test stoppt OCT, benennt das Preset direkt am Lautsprecher um, startet OCT und prüft, dass die Seite den neuen Namen zeigt.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/preset-reconcile.spec.ts` |
| **Nachtest-Fall** | T12 |
| **Lautsprecher** | Testgerät, Zustand egal (es wird nichts abgespielt) |
| **Verändert** | Stoppt und startet den Test-OCT; benennt Platz 1 am Lautsprecher in „OCT Reconcile <HH:MM:SS>“ um (gleicher Sender) und schreibt den alten Namen zurück. OCT ist bis zu etwa 3 min nicht erreichbar. |
| **Risiko** | hoch (OCT gestoppt und neu gestartet) |
| **Dauer** | ca. 1–3 min (Schätzung; Obergrenze 300 s) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1, Radiosender); dazu `CYPRESS_HW_STOP_CMD` und `CYPRESS_HW_START_CMD` (im Aufruf), die **den Test-OCT** stoppen und starten. Fehlt eine Angabe, überspringt sich der Test.
- Beide Befehle laufen ohne Rückfrage (z. B. SSH-Schlüssel).
- Platz 1 ist am Lautsprecher gefüllt; ist er leer, überspringt sich der Test (`slot 1 is empty`).
- Der Test-PC erreicht den Lautsprecher auf Port 8090. Kein anderer Test läuft gleichzeitig.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_STOP_CMD='ssh <Host> docker stop <CONTAINER>' \
CYPRESS_HW_START_CMD='ssh <Host> docker start <CONTAINER>' \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/preset-reconcile.spec.ts
```

**Ablauf**
1. Liest die IP bei OCT und Inhalt und Namen von Platz 1 direkt vom Lautsprecher.
2. Führt `CYPRESS_HW_STOP_CMD` aus und wartet bis zu 60 s, bis `/health` nicht mehr antwortet.
3. Schreibt am Lautsprecher denselben Sender mit dem Namen „OCT Reconcile <Uhrzeit>“ (`POST /storePreset`).
4. Führt `CYPRESS_HW_START_CMD` aus und fragt alle 2 s bis zu 120 s `/health`, bis OCT antwortet.
5. Öffnet die Geräteseite (ohne „Vom Gerät laden“) und wartet bis zu 60 s.
6. Am Ende in jedem Fall: startet OCT, falls es nicht läuft, und schreibt den alten Namen am Lautsprecher zurück.

**Erwartetes Ergebnis**
- OCT antwortet nach dem Stoppbefehl nicht mehr und nach dem Startbefehl wieder.
- Die Abspieltaste von Platz 1 trägt innerhalb von 60 s den Titel „OCT Reconcile <Uhrzeit>“, ohne dass „Vom Gerät laden“ gedrückt wurde.

**Aufräumen und bei Abbruch**
- Der Test startet OCT bei Bedarf und schreibt den alten Namen am Lautsprecher zurück. Ob OCT den zurückgeschriebenen Namen von selbst übernimmt, ist nicht belegt: Prüfen Sie die Geräteseite und drücken Sie sonst „Vom Gerät laden“.
- Bei Abbruch: OCT von Hand starten (`ssh <Host> docker start <CONTAINER>`), `curl -s "$CYPRESS_OCT_URL/health"` prüfen, den Namen von Platz 1 am Lautsprecher zurücksetzen (wie T13, Schritt 2) und „Vom Gerät laden“ drücken.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-35 — Langsamer Browser: Live-Kanal wird beendet, Stand wird neu geholt · P3

**Worum es geht.** Jede offene OCT-Seite bekommt Live-Änderungen über eine dauerhaft offene Verbindung (Ereignis-Kanal). Liest ein Browser zu langsam (schwacher Laptop, schlafender Tab), darf OCT Änderungen für ihn nicht stillschweigend verwerfen, sonst zeigte die Seite ohne Warnung einen veralteten Stand. Stattdessen beendet OCT diese Verbindung; der Browser verbindet sich neu und erhält einen kompletten aktuellen Stand („Snapshot“). Das Skript simuliert einen langsamen Browser mit winzigem Empfangspuffer und überschüttet ihn mit Ereignissen.

| | |
|---|---|
| **Datei** | `apps/backend/scripts/hw_sse_slow_consumer.py` |
| **Nachtest-Fall** | T16 |
| **Lautsprecher** | Testgerät, Zustand egal; wird nur gelesen |
| **Verändert** | Lautsprecher: nur lesend. OCT: 400 Preset-Abgleiche (`POST /api/presets/<ID>/sync`), die die Presets des Lautsprechers lesen und je ein Ereignis senden; ob OCT dabei Daten neu in die Datenbank schreibt, ist nicht belegt (gleiche Daten). |
| **Risiko** | gering |
| **Dauer** | einige Minuten (laut T16; Schätzung 2–5 min) |

**Voraussetzungen**
- Das Skript nutzt **eigene** Variablennamen: `OCT_URL` (Adresse des Test-OCT) und `OCT_HW_DEVICE_ID` (Geräte-ID). Optional `OCT_HW_SYNCS` (Anzahl der Abgleiche, Standard 400). Ohne die beiden Pflichtwerte endet es mit `needs OCT_URL and OCT_HW_DEVICE_ID`.
- `OCT_URL` muss eine einfache `http://`-Adresse mit Host und Port sein (das Skript öffnet eine rohe Verbindung, kein HTTPS; ein Pfad nach dem Port wird ignoriert).
- Der Test-OCT läuft, kennt das Testgerät und erreicht es (jeder Abgleich liest dessen Presets).
- Python 3 (das Skript braucht nur die Standardbibliothek).

**Aufruf**
```bash
cd apps/backend
OCT_URL="$CYPRESS_OCT_URL" OCT_HW_DEVICE_ID="$CYPRESS_HW_DEVICE_ID" \
python3 scripts/hw_sse_slow_consumer.py
```

**Ablauf**
1. Öffnet einen Ereignis-Kanal mit 1 KB Empfangspuffer, liest bis zum ersten `snapshot` und merkt sich dessen `last_event_id`.
2. Sendet 400-mal `POST /api/presets/<ID>/sync` (je bis 15 s), während der langsame Kanal nichts liest.
3. Liest den langsamen Kanal bis zu 30 s leer, bis das Ende-Zeichen der Verbindung kommt.
4. Prüft, ob die empfangenen Ereignis-Nummern (`id:`) lückenlos aufeinander folgen.
5. Öffnet einen neuen Kanal, liest dessen `snapshot` und vergleicht `last_event_id`.

**Erwartetes Ergebnis**
- Ausgabe `stream ended: True` (OCT hat den langsamen Kanal beendet).
- Ausgabe `slow client got <n> events, ids contiguous: True` (keine Lücke in dem, was ankam).
- Ausgabe `resync ok: True` (der neue Snapshot ist neuer als der alte).
- Exit-Code 0 (`echo $?` zeigt `0`). Jede andere Kombination ist ein Fehler; `drain timed out: the stream is still open` heißt, dass OCT den langsamen Kanal nicht beendet hat.

**Aufräumen und bei Abbruch**
- Nichts aufzuräumen. Bei Abbruch (Strg+C) einfach erneut starten.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-36 — Messung: Wie schnell zeigt ein zweiter Browser eine Änderung? · P3

**Worum es geht.** Dies ist eine **Messung**, kein Test mit festem Bestanden/Fehler im engeren Sinn. Das Skript misst in Millisekunden, wie lange es dauert, bis eine Änderung aus einem Browser (oder über die OCT-Schnittstelle) in einem zweiten Browser erscheint: Lautstärke, Preset-Start, Standby und Umbenennen eines Presets. Jede Situation wird etwa zehnmal wiederholt; ausgegeben werden der Median (p50, die Hälfte der Messungen war schneller) und das 90. Perzentil (p90, 9 von 10 Messungen waren schneller), verglichen mit einer Grenze. So sieht man, ob sich „live“ auch wirklich sofort anfühlt.

| | |
|---|---|
| **Datei** | `scripts/state-sync-latency.mjs` (Repository-Wurzel) |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | Testgerät, Standby, nicht spielend |
| **Verändert** | Lautstärke 1 und 2; spielt Platz 1 und Platz 2 mehrfach; schaltet mehrfach aus und ein; benennt Platz 1 in OCT vorübergehend in „<Sender> (sync A)“/„(sync B)“ um und stellt den Namen wieder her; endet im Standby. Schreibt eine CSV-Datei `.out/state-sync-gap-report/latency-<Zeitstempel>.csv` (bei Abbruch zusätzlich Bildschirmfotos `abort-A.png`, `abort-B.png`). |
| **Risiko** | gering |
| **Dauer** | ca. 10–20 min mit Standardwerten (Schätzung) |

**Voraussetzungen**
- Variablen aus dem Rahmenteil: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1, Radiosender). Zusätzlich im Aufruf:
  - `CYPRESS_HW_WRITE_DEVICE_IDS` muss die Geräte-ID enthalten (Sicherheitssperre). Sonst endet das Skript vor jedem Schreibzugriff mit `Device <ID> is not in CYPRESS_HW_WRITE_DEVICE_IDS: refusing to write.` (Exit-Code 2).
  - `CYPRESS_HW_RESET_PRESET=2`: der zweite Radiosender, den das Skript zwischen den Preset-Starts abspielt. Ohne Angabe nimmt es den ersten anderen Platz der Seite (bei der empfohlenen Belegung ebenfalls Platz 2).
  - Optional `RUNS` (Messläufe je Situation, Standard 10) und `WARMUP` (verworfene Vorläufe, Standard 2).
- Lautsprecher spielt und puffert nicht, sonst Abbruch ohne Schreibzugriff (`Speaker is playing (…) and this run did not start it: aborting.`).
- Platz 1 ist ein Radiosender in OCT; ist er leer oder DLNA, entfällt nur die Umbenennungs-Messung (`preset-change skipped: …`).
- `npm ci` in `apps/frontend` ist gelaufen (das Skript benutzt das dort installierte Playwright mit Chromium).

**Aufruf**
```bash
cd <Repository-Wurzel>
CYPRESS_HW_WRITE_DEVICE_IDS="$CYPRESS_HW_DEVICE_ID" \
CYPRESS_HW_RESET_PRESET=2 \
node scripts/state-sync-latency.mjs
```

**Ablauf**
1. Öffnet zwei unsichtbare Browserfenster A und B auf der Geräteseite; prüft, dass nichts spielt; setzt Lautstärke 1; schaltet über A ein, falls der Lautsprecher aus ist.
2. Lautstärke: setzt abwechselnd 1 und 2 über OCT und misst, wann B den Wert zeigt.
3. Preset-Start: spielt in A Platz 2 (Rücksetzen), wartet, bis B „Läuft“ zeigt, setzt Lautstärke 1; klickt dann in A Platz 1 und misst, wann B „Startet…“ zeigt (`preset-start`) und wie weit B beim Wechsel auf „Läuft“ hinter A liegt (`preset-playing-lag`, bis 60 s).
4. Umbenennen: speichert Platz 1 über `POST /api/presets/set` abwechselnd als „<Sender> (sync A)“ und „(sync B)“ und misst, wann B den Namen zeigt.
5. Standby: schaltet über OCT mit der Ein/Aus-Taste aus, misst, wann B „ausgeschaltet“ zeigt; wartet 3 s und schaltet über A wieder ein.
6. Am Ende: schreibt den alten Namen von Platz 1 zurück und schaltet über A in Standby; gibt die Tabelle aus und schreibt die CSV-Datei.

**Erwartetes Ergebnis**
- So lesen Sie das Ergebnis: Am Ende steht eine Tabelle mit je einer Zeile pro Situation (`volume`, `preset-start`, `preset-playing-lag`, `preset-change-oct-api`, `standby`) und den Spalten `n` (gewertete Läufe), `p50 ms`, `p90 ms`, `fail` (Läufe, in denen B die Änderung nicht innerhalb von 10 s bzw. beim Start 60 s zeigte), `limit ms` und `result`.
- Grenzen: `volume` 1000 ms, alle anderen 2000 ms. `result` heißt `within limit`, wenn `fail` 0 ist und p90 die Grenze nicht überschreitet; sonst `OVER LIMIT`.
- Als „bestanden“ werten Sie den Lauf, wenn alle Zeilen `within limit` zeigen und das Skript mit Exit-Code 0 endet. Tragen Sie p50 und p90 jeder Zeile in die Notiz ein, auch wenn alles im Rahmen ist; die Werte dienen dem Vergleich mit späteren Läufen.
- `OVER LIMIT` ist ein Befund, kein Abbruch: Notieren Sie die Zeile und hängen Sie die CSV-Datei an. `ABORTED: …` (Exit-Code 1) bedeutet, die Messung ist unvollständig; Ursache aus der Meldung und den Bildschirmfotos ablesen.
- Einzelzeilen im Verlauf wie `volume #3: 140 ms` oder `… TIMEOUT` zeigen die Rohwerte; Vorläufe sind mit `(warm-up)` markiert und zählen nicht.

**Aufräumen und bei Abbruch**
- Das Skript stellt den Namen von Platz 1 wieder her und schaltet über die Seite in Standby. Scheitert das, steht `CLEANUP FAILED, check the speaker (volume, power, preset 1 name)` im Protokoll.
- Dann von Hand: Platz 1 in OCT wieder unter dem alten Namen speichern (falls „(sync A)“ oder „(sync B)“ im Namen steht), Lautstärke 1 setzen und in Standby schalten (Befehle wie bei H-21).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

## Phase 6: Wecker und Timer

Wecker, Einschalt-Timer und Schlaf-Timer laufen ohne Zutun des Nutzers zu einer bestimmten Zeit.
Fehler fallen deshalb oft erst auf, wenn niemand hinsieht, etwa ein Wecker, der nicht klingelt,
oder ein Lautsprecher, der nachts mit hoher Lautstärke angeht. Die Tests warten echte Minuten ab.

**Zustand vorher:** Test- und Zweitgerät gekoppelt und im Standby, Lautstärke 1, Platz
`CYPRESS_HW_PRESET` mit einem Radiosender. **Achtung:** H-37 löscht alle Wecker des Testgeräts,
H-39 löscht alle Zonen im Test-OCT.

### H-37 — Wecker weckt den Lautsprecher auf seinem Preset · P1

**Worum es geht.** Auf der Seite „Wecker“ stellen Nutzer ein, dass ein Lautsprecher zu einer bestimmten Uhrzeit aus dem Standby aufwacht und eines seiner Presets spielt (ein Preset ist einer der sechs gespeicherten Lieblingssender auf den Tasten des Lautsprechers). Der Test prüft, dass ein einmaliger Wecker wirklich klingelt, auf dem richtigen Sender, mit der Lautstärke, die der Lautsprecher im Standby hatte, und sich danach selbst ausschaltet. Der Browser läuft dabei absichtlich in der Zeitzone Tokio, OCT meist in UTC: Ein Wecker, der die Zeitzonen verwechselt, würde Stunden daneben klingeln und der Test schlüge fehl. Ohne diese Funktion verschläft ein Nutzer, oder der Lautsprecher weckt den Haushalt zur falschen Zeit.

**Achtung: Der Test löscht am Ende ALLE Wecker des Testgeräts in OCT, nicht nur den eigenen.** Notieren Sie vorher jeden Wecker, den Sie behalten wollen.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/alarm.spec.ts` |
| **Nachtest-Fall** | T43 |
| **Lautsprecher** | 1: Testgerät, Standby |
| **Verändert** | Lautstärke des Testgeräts auf 1; legt einen Wecker in der OCT-Datenbank an; Lautsprecher spielt das Preset hörbar mit Lautstärke 1; löscht danach **alle** Wecker des Testgeräts in OCT |
| **Risiko** | mittel (fremde Wecker des Testgeräts gehen verloren) |
| **Dauer** | ca. 4 min (Schätzung; Wecker zwei Minuten voraus, bis zu 60 s Warten auf das Ergebnis; harte Grenze 6 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1, Radiosender laut Rahmenteil).
- Testgerät ist in OCT bekannt; der Test-PC erreicht es direkt auf Port 8090 (die Adresse liest der Test aus `GET /api/devices/{id}`).
- Testgerät im Standby. Ist es nicht im Standby, überspringt sich der Test mit „speaker in use“.
- Preset-Platz `CYPRESS_HW_PRESET` enthält einen spielbaren Radiosender; der Lautsprecher hat Internetzugang für den Stream.
- Der Test-OCT liefert den aktuellen Frontend-Stand aus (ein veralteter Stand ohne Zeitzonen-Unterstützung ließ den Test am 2026-12-13 scheitern).
- Alle Wecker des Testgeräts, die Sie behalten wollen, sind notiert (siehe Warnung oben).
- Ohne `CYPRESS_HW_ALARM=1` überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_ALARM=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/alarm.spec.ts
```

**Ablauf**
1. Liest die IP-Adresse des Testgeräts aus OCT, prüft den Standby (sonst Überspringen) und setzt die Lautstärke direkt am Lautsprecher auf 1.
2. Berechnet eine Uhrzeit zwei Minuten in der Zukunft in der Zeitzone `Asia/Tokyo` im Format `HH:MM`.
3. Öffnet `{CYPRESS_OCT_URL}/alarms?device={id}` und klickt „Wecker hinzufügen“ (`alarm-add`).
4. Wählt im Formular Gerät, Stunde, Minute und Preset-Platz, klickt die Dauer „unbegrenzt“ (`alarm-duration-none`) und speichert (`alarm-save`).
5. Prüft, dass das Formular geschlossen ist, genau ein Wecker mit dieser Uhrzeit in der Liste steht und der Lautsprecher noch im Standby ist.
6. Fragt alle 2 s, bis zu 200 s lang, ob der Lautsprecher den Standby verlassen hat.
7. Wartet bis zu 30 s auf den Wiedergabezustand `PLAY_STATE` und bis zu 10 s auf Lautstärke 1.
8. Lädt die Wecker-Seite alle 3 s neu, bis zu 60 s lang, bis beim Wecker das Ergebnis „gespielt“ steht.
9. Prüft, dass der Schalter des Weckers jetzt aus ist.
10. Zum Schluss (auch bei Fehler): löscht alle Wecker des Testgeräts, Lautstärke 1, Standby per POWER-Taste, falls der Lautsprecher noch spielt.

**Erwartetes Ergebnis**
- Nach dem Speichern ist das Formular zu; in der Liste steht genau ein Wecker mit der gewählten Uhrzeit `HH:MM`.
- Direkt nach dem Speichern ist der Lautsprecher noch im Standby.
- Innerhalb von 200 s wacht der Lautsprecher auf und spielt innerhalb weiterer 30 s (`PLAY_STATE`).
- Die Lautstärke ist 1 (der Wecker behält die Standby-Lautstärke).
- Die Wiedergabe meldet kein `INVALID_SOURCE`.
- Der Wecker zeigt „Zuletzt …: gespielt“ (der Test prüft das Attribut `data-result="played"`), und sein Schalter ist aus (einmaliger Wecker hat sich selbst abgeschaltet).

**Aufräumen und bei Abbruch**
- Der Test löscht selbst alle Wecker des Testgeräts, setzt Lautstärke 1 und schaltet in den Standby. Ob dieses Aufräumen auch läuft, wenn sich der Test wegen „speaker in use“ überspringt, ist im Code nicht belegt; rechnen Sie damit, dass die Wecker auch dann gelöscht werden.
- Bei hartem Abbruch: übrig gebliebene Wecker auf der Seite „Wecker“ löschen oder per API:
  ```bash
  curl -s "$CYPRESS_OCT_URL/api/alarms"
  curl -X DELETE "$CYPRESS_OCT_URL/api/alarms/<id>"
  curl -s -d '<volume>1</volume>' "http://$OCT_HW_SPEAKER_IP:8090/volume"
  curl -s "http://$OCT_HW_SPEAKER_IP:8090/standby"
  ```
- Vorher vorhandene Wecker des Testgeräts legen Sie anhand Ihrer Notiz von Hand neu an.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-38 — Ein-Timer schaltet ein und behält die Standby-Lautstärke · P2

**Worum es geht.** Mit dem „Ein-Timer“ auf der Gerätekarte schaltet OCT einen Lautsprecher einmalig zu einer gewählten Zeit ein. Die Firmware (die Software im Lautsprecher) dreht beim Einschalten die Lautstärke von sich aus hoch (beobachtet: von 1 auf 10); OCT stellt direkt danach die vorherige Standby-Lautstärke wieder ein. Der Test stellt die Standby-Lautstärke auf 7, setzt einen Ein-Timer von 60 Sekunden und erwartet, dass der Lautsprecher mit Lautstärke 7 angeht. Ohne diese Korrektur würde jeder Ein-Timer den Raum unerwartet laut beschallen.

**Hinweis: Der Lautsprecher spielt nach dem Aufwachen für einige Sekunden hörbar mit Lautstärke 7.**

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/wake-timer.spec.ts` |
| **Nachtest-Fall** | T45 |
| **Lautsprecher** | 1: Testgerät, Standby |
| **Verändert** | Lautstärke im Standby auf 7; Ein-Timer in OCT gesetzt und wieder gelöscht; Lautsprecher wacht auf und spielt vermutlich seine zuletzt gespielte Quelle (nach H-37 das Radio-Preset) hörbar mit Lautstärke 7 (welche Quelle, ist im Code nicht belegt); endet im Standby mit Lautstärke 1 |
| **Risiko** | gering (laut) |
| **Dauer** | ca. 1,5–2 min (Schätzung; Grenze 4 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`.
- Testgerät in OCT bekannt, vom Test-PC auf Port 8090 erreichbar.
- Testgerät im Standby, sonst überspringt sich der Test mit „speaker in use“.
- Niemand im Raum wird von kurzer Musik mit Lautstärke 7 gestört.
- Ohne `CYPRESS_HW_WAKE=1` überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_WAKE=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/wake-timer.spec.ts
```

**Ablauf**
1. Liest die IP-Adresse aus OCT, prüft den Standby und setzt am Lautsprecher die Lautstärke 7.
2. Setzt per `PUT /api/devices/{id}/wake-timer` mit `{seconds: 60}` einen Ein-Timer.
3. Öffnet `{CYPRESS_OCT_URL}/?device={id}` und prüft auf der Gerätekarte die Schaltfläche „Ein-Timer“ (`tm-wake`); prüft, dass der Lautsprecher noch im Standby ist.
4. Fragt alle 2 s, bis zu 120 s lang, ob der Lautsprecher den Standby verlassen hat.
5. Fragt alle 0,5 s, bis zu 15 s lang, ob die Lautstärke wieder 7 ist.
6. Liest den Timer aus OCT und prüft, dass er abgelaufen ist.
7. Zum Schluss (auch bei Fehler): löscht den Ein-Timer, Lautstärke 1, POWER-Taste, falls nicht im Standby.

**Erwartetes Ergebnis**
- OCT nimmt den Ein-Timer an (HTTP-Erfolg).
- Die Schaltfläche „Ein-Timer“ auf der Gerätekarte ist bedienbar und als aktiv markiert (Klasse `tm-pill--on`), obwohl der Lautsprecher im Standby ist.
- Der Lautsprecher verlässt innerhalb von 120 s den Standby.
- Innerhalb von 15 s danach ist die Lautstärke wieder 7.
- Danach meldet OCT `wakes_at: null` (kein Timer mehr gesetzt).

**Aufräumen und bei Abbruch**
- Der Test löscht den Timer, setzt Lautstärke 1 und schaltet in den Standby.
- Bei hartem Abbruch:
  ```bash
  curl -X DELETE "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/wake-timer"
  curl -s -d '<volume>1</volume>' "http://$OCT_HW_SPEAKER_IP:8090/volume"
  curl -s "http://$OCT_HW_SPEAKER_IP:8090/standby"
  ```

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-39 — Sleep-Timer: Ausblenden, kein Aufwecken, ganze Zone aus · P1

**Worum es geht.** Der SoundTouch 10 hat keinen eigenen Sleep-Timer (Ausschalt-Timer), deshalb bietet OCT einen an: Nach der gewählten Zeit wird der Lautsprecher in der letzten Minute leiser, geht in den Standby und bekommt seine vorherige Lautstärke für das nächste Mal zurück. Auf dem Master einer Zone (eine Zone ist eine Gruppe von Lautsprechern, die dasselbe spielen; der Master steuert sie) schaltet der Timer die ganze Gruppe aus. Die drei Teiltests prüfen das Ausblenden, dass ein Timer auf einem bereits ausgeschalteten Lautsprecher ihn nicht versehentlich einschaltet, und das Ausschalten der ganzen Zone. Ohne diese Funktion liefe Musik die ganze Nacht oder ein Lautsprecher ginge unerwartet an.

**Achtung: Der Test löscht am Ende ALLE Zonen, die OCT kennt, nicht nur seine eigene.**

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/sleep-timer.spec.ts` |
| **Nachtest-Fall** | T36 |
| **Lautsprecher** | 2: Testgerät und Zweitgerät, beide Standby |
| **Verändert** | spielt einen öffentlichen Radio-Stream mit Lautstärke 1 auf beiden Geräten; setzt und löscht Sleep-Timer; bildet und löst eine Zone aus beiden Geräten; löscht **alle** Zonen in OCT; beide Geräte enden im Standby mit Lautstärke 1 |
| **Risiko** | mittel (vorhandene Zonen gehen verloren) |
| **Dauer** | ca. 6–7 min (Schätzung; Teiltest 1 ca. 2,5 min, Teiltest 2 ca. 1,5 min, Teiltest 3 ca. 2 min; Grenze 5 min je Teiltest) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_OTHER_DEVICE_ID`.
- `CYPRESS_OCT_URL` ist die LAN-Adresse, die **die Lautsprecher** erreichen (nicht `localhost`): Sie holen den Test-Sender über OCT ab. Nach der Kopplung (H-14) ist die Firewall-Regel dafür vorhanden.
- Beide Geräte in OCT bekannt, vom Test-PC auf Port 8090 erreichbar, beide im Standby; sonst überspringt sich der Test mit „<Geräte-ID> in use“.
- Beide Lautsprecher haben Internetzugang (Stream `https://stream.radioparadise.com/mp3-128`).
- Vorhandene Zonen in OCT, die Sie behalten wollen, sind notiert (Seite „Zonen“).
- Die drei Teiltests laufen nacheinander und bauen aufeinander auf (Teiltest 2 erwartet den Standby aus Teiltest 1).
- Ohne `CYPRESS_HW_SLEEP=1` überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_SLEEP=1 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/sleep-timer.spec.ts
```

**Ablauf**
1. Liest die IP-Adressen beider Geräte aus OCT und prüft den Standby.
2. Hilfsschritt „abspielen“ (in Teiltest 1 und 3): wählt zuerst einen absichtlich unerreichbaren Stream (leises Aufwecken), wartet 3 s, Lautstärke 1, wählt dann den Radio-Paradise-Stream über OCTs Sender-Adresse, wartet 2 s, Lautstärke 1, wartet bis zu 30 s auf `PLAY_STATE`.
3. Teiltest 1: spielt auf dem Testgerät; setzt `PUT /api/devices/{test}/sleep-timer` mit `{minutes: 2}`; wartet fest 50 s und prüft, dass noch gespielt wird; fragt dann alle 5 s, bis zu 90 s lang, nach dem Standby; wartet bis zu 15 s auf Lautstärke 1; liest den Timer.
4. Teiltest 2: prüft den Standby; setzt einen Timer von 1 Minute; fragt alle 5 s, bis zu 90 s lang, ob der Timer abgelaufen ist; prüft den Standby.
5. Teiltest 3: spielt auf dem Testgerät; weckt das Zweitgerät leise; Lautstärke 1; bildet per `POST /api/zones` eine Zone (Master Testgerät, Mitglied Zweitgerät); wartet bis zu 20 s, bis das Zweitgerät die Zone meldet; versucht einen Timer von 5 Minuten auf dem Mitglied; setzt dann einen Timer von 1 Minute auf dem Master; wartet je Gerät bis zu 100 s auf den Standby und bis zu 15 s auf Lautstärke 1; prüft, dass die Zone aufgelöst ist.
6. Zum Schluss (auch bei Fehler): löscht die Sleep-Timer beider Geräte, löscht **jede** Zone in OCT, beide Geräte Lautstärke 1 und Standby.

**Erwartetes Ergebnis**
- Teiltest 1: Timer gesetzt mit HTTP 200 und `devices` = nur Testgerät; nach 50 s spielt der Lautsprecher noch (das Ausblenden beginnt erst in der letzten Minute); innerhalb weiterer 90 s Standby; Lautstärke wieder 1; `ends_at: null`.
- Teiltest 2: Der Timer läuft innerhalb von 90 s ab, und der Lautsprecher bleibt im Standby.
- Teiltest 3: Das Zweitgerät meldet die Zone mit dem Testgerät als Master; der Timer auf dem Mitglied wird abgelehnt (HTTP-Status 400 oder höher); der Timer auf dem Master gilt für `[Testgerät, Zweitgerät]`; beide Geräte gehen in den Standby mit Lautstärke 1; die Zone ist danach aufgelöst.

**Aufräumen und bei Abbruch**
- Der Test löscht Timer und alle Zonen und schaltet beide Geräte in den Standby mit Lautstärke 1.
- Bei hartem Abbruch:
  ```bash
  curl -X DELETE "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/sleep-timer"
  curl -X DELETE "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_OTHER_DEVICE_ID/sleep-timer"
  curl -s "$CYPRESS_OCT_URL/api/zones"
  curl -X DELETE "$CYPRESS_OCT_URL/api/zones/<master_id>"
  ```
  Danach beide Geräte mit `curl -s -d '<volume>1</volume>' http://<IP>:8090/volume` auf Lautstärke 1 und mit `curl -s http://<IP>:8090/standby` in den Standby schalten. Vorher vorhandene Zonen legen Sie von Hand neu an.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-40 — Sleep-Timer läuft nach einem Neustart von OCT weiter · P2

**Worum es geht.** Sleep-Timer laufen auf dem OCT-Server, nicht im Lautsprecher. Startet OCT neu, während ein Timer läuft (Update, Stromausfall des Servers), ging der Timer früher verloren und der Lautsprecher spielte weiter. Heute wird der Timer gespeichert und nach dem Neustart fortgesetzt. Der Test spielt ein Preset, setzt einen 2-Minuten-Timer, startet OCT neu und prüft, dass der Timer dieselbe Endzeit hat und den Lautsprecher trotzdem ausschaltet.

**Achtung: Der Test startet den Test-OCT einmal neu.** Andere laufende Tests oder Nutzer des Test-OCT verlieren kurz die Verbindung.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/sleep-timer-restart.spec.ts` |
| **Nachtest-Fall** | T42 |
| **Lautsprecher** | 1: Testgerät, Standby |
| **Verändert** | spielt das Preset hörbar mit Lautstärke 1; setzt einen Sleep-Timer; startet den Test-OCT neu; endet im Standby mit Lautstärke 1 |
| **Risiko** | hoch (OCT-Neustart) |
| **Dauer** | ca. 3–4 min (Schätzung; Grenze 5 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_PRESET` (Platz 1, Radiosender).
- Testgerät in OCT bekannt, vom Test-PC auf Port 8090 erreichbar, im Standby; sonst überspringt sich der Test mit „speaker in use“.
- Das Preset spielt einen funktionierenden Radiosender (Internet).
- `CYPRESS_HW_RESTART_CMD` ist ein Shell-Befehl, der **nur den Test-OCT** neu startet, ohne Rückfrage (z. B. SSH mit Schlüssel) und innerhalb von 60 s zurückkehrt. Das Beispiel unten (`ssh <host> docker restart <container>`) ist eine Annahme; passen Sie Host und Containernamen an. Probieren Sie den Befehl vorher einmal von Hand.
- Kein anderer Test läuft gleichzeitig gegen den Test-OCT.
- Ohne `CYPRESS_HW_SLEEP=1` oder ohne `CYPRESS_HW_RESTART_CMD` überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_SLEEP=1 \
CYPRESS_HW_RESTART_CMD='ssh <host> docker restart <test-oct-container>' \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/sleep-timer-restart.spec.ts
```

**Ablauf**
1. Liest die IP-Adresse aus OCT und prüft den Standby.
2. Lautstärke 1; drückt am Lautsprecher die Taste `PRESET_<Platz>`; setzt sechsmal im Abstand von 0,5 s Lautstärke 1 (die Firmware dreht beim Aufwachen hoch); wartet bis zu 30 s auf `PLAY_STATE`.
3. Setzt `PUT /api/devices/{id}/sleep-timer` mit `{minutes: 2}` und merkt sich die Endzeit `ends_at`.
4. Führt `CYPRESS_HW_RESTART_CMD` aus (Grenze 60 s).
5. Fragt alle 2 s, bis zu 60 s lang, bis OCT wieder antwortet und dieselbe Endzeit meldet; prüft, dass der Lautsprecher noch spielt.
6. Fragt alle 5 s, bis zu 150 s lang, nach dem Standby; wartet bis zu 15 s auf Lautstärke 1 und bis zu 10 s darauf, dass der Timer abgelaufen ist.
7. Zum Schluss (auch bei Fehler): löscht den Timer, Lautstärke 1, POWER-Taste, falls nicht im Standby.

**Erwartetes Ergebnis**
- Der Timer wird mit HTTP 200 gesetzt.
- Nach dem Neustart meldet OCT dieselbe Endzeit `ends_at`; der Lautsprecher spielt weiter.
- Innerhalb von 150 s geht der Lautsprecher in den Standby; Lautstärke 1; der Timer meldet `ends_at: null`.

**Aufräumen und bei Abbruch**
- Der Test löscht den Timer, setzt Lautstärke 1 und schaltet in den Standby.
- Bei hartem Abbruch: prüfen Sie zuerst, dass der Test-OCT wieder läuft (`curl -s "$CYPRESS_OCT_URL/api/devices"` antwortet), dann:
  ```bash
  curl -X DELETE "$CYPRESS_OCT_URL/api/devices/$CYPRESS_HW_DEVICE_ID/sleep-timer"
  curl -s -d '<volume>1</volume>' "http://$OCT_HW_SPEAKER_IP:8090/volume"
  curl -s "http://$OCT_HW_SPEAKER_IP:8090/standby"
  ```

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

## Phase 7: Mehrere Lautsprecher

Zonen (mehrere Lautsprecher spielen dasselbe), Stereopaare und gemeinsam eingerichtete
Medienserver betreffen mehrere Lautsprecher gleichzeitig. Hier entstehen leicht Widersprüche
zwischen dem, was OCT anzeigt, und dem, was die Lautsprecher wirklich tun, zum Beispiel wenn eine
andere App die Zone auflöst.

**Zustand vorher:** Test- und Zweitgerät gekoppelt (für H-41 Test 2 zusätzlich ein Drittgerät),
alle im Standby und in keiner Zone, Medienserver B auf keinem Lautsprecher eingerichtet.
**Achtung:** H-44 löscht alle Stereopaare im Test-OCT und alle Wecker des Testgeräts.

### H-41 — Zone, die außerhalb von OCT geändert wird, verschwindet sofort aus OCT · P2

**Worum es geht.** Eine Zone (Multiroom-Gruppe: mehrere Lautsprecher spielen dasselbe) kann auch außerhalb von OCT geändert werden, etwa von der Bose-App oder an den Tasten eines Lautsprechers. Früher bemerkte OCT solche Änderungen erst nach 15 Minuten (manchmal 45), und die Seite „Zonen“ zeigte Gruppen, die es nicht mehr gab. Heute meldet jeder Lautsprecher Änderungen sofort an OCT. Teiltest 1 löst eine Zone direkt am Lautsprecher auf; Teiltest 2 verschiebt einen Lautsprecher von einer Zone in eine andere und prüft, dass alle Lautsprecher und OCT übereinstimmen und die Lautstärken nach dem erzwungenen Aufwachen wieder stimmen.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/zone-event.spec.ts` |
| **Nachtest-Fall** | T26 |
| **Lautsprecher** | Teiltest 1: 2 (Testgerät als Master, Zweitgerät als Mitglied), Standby. Teiltest 2: zusätzlich ein **dritter** Lautsprecher (Master der zweiten Zone), Standby, in keiner Zone |
| **Verändert** | Teiltest 1: Lautstärke 1 auf beiden, eine Zone über OCT gebildet und am Master entfernt, Standby. Teiltest 2: Lautstärke 1 auf drei Geräten, Zonen gebildet und gelöscht, Standby, danach die vorherige Lautstärke jedes Geräts zurück |
| **Risiko** | gering (nur vorübergehende Gruppen) |
| **Dauer** | ca. 3 min (Schätzung; Teiltest 1 unter 1 min, Teiltest 2 1–2 min; Grenze 3 min je Teiltest) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID` (Master), `CYPRESS_HW_OTHER_DEVICE_ID` (Mitglied).
- Für Teiltest 2 zusätzlich `CYPRESS_HW_THIRD_DEVICE_ID`: Geräte-ID eines dritten Lautsprechers, der in OCT bekannt ist. Ohne diese Variable überspringt sich nur Teiltest 2 mit „needs CYPRESS_HW_THIRD_DEVICE_ID“; Teiltest 1 läuft trotzdem.
- Alle beteiligten Lautsprecher im Standby, sonst überspringt sich der jeweilige Teiltest mit „<Geräte-ID> plays“.
- Teiltest 2: keiner der drei Lautsprecher ist bereits in einer Zone, sonst Überspringen mit „<Geräte-ID> is in a zone“.
- Der Test-PC erreicht Port 8090 aller beteiligten Lautsprecher. Die Lautsprecher müssen OCT nicht erreichen.
- Ohne `CYPRESS_HW_ZONE=1` überspringt sich der ganze Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_ZONE=1 \
CYPRESS_HW_THIRD_DEVICE_ID=<Geräte-ID des dritten Lautsprechers> \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/zone-event.spec.ts
```

**Ablauf**
1. Teiltest 1: liest die IP-Adressen von Master und Mitglied aus OCT, prüft den Standby, setzt bei beiden Lautstärke 1.
2. Bildet per `POST /api/zones` eine Zone (Master Testgerät, Mitglied Zweitgerät); wartet bis zu 15 s, bis OCT das Mitglied in der Zone führt.
3. Entfernt das Mitglied direkt an der Schnittstelle des Masters (`/removeZoneSlave`, so wie es eine andere App täte); fragt jede Sekunde, bis zu 30 s lang, ob OCT das Mitglied nicht mehr führt; schreibt die gemessene Zeit ins Protokoll.
4. Aufräumen Teiltest 1: löscht die Zone in OCT, Lautstärke 1, POWER-Taste, falls nicht im Standby.
5. Teiltest 2: liest die drei IP-Adressen, prüft Standby und „in keiner Zone“, merkt sich die Lautstärken; setzt bei allen Lautstärke 1.
6. Bildet zuerst die Zone Testgerät + Zweitgerät, dann die Zone drittes Gerät + Zweitgerät. Nach jeder Bildung: OCT führt das Zweitgerät nur in dieser Zone (bis zu 15 s); das Zweitgerät selbst meldet diesen Master (bis zu 15 s); Master und Zweitgerät sind innerhalb von 10 s wieder auf Lautstärke 1.
7. Prüft, dass die Zone des Testgeräts das Zweitgerät nicht mehr enthält (bis zu 15 s) und die des dritten Geräts es enthält; wartet 10 s und prüft, dass OCT das Zweitgerät nur noch beim dritten Gerät führt.
8. Aufräumen Teiltest 2: löscht beide Zonen, schaltet jedes Gerät in den Standby (bis zu 30 s), stellt die gemerkten Lautstärken wieder ein.

**Erwartetes Ergebnis**
- Teiltest 1: OCT führt das Mitglied innerhalb von 30 s nicht mehr; im Protokoll steht `OCT dropped the member …s after the speaker did` (zuletzt gemessen: etwa 1,2 s).
- Teiltest 2: nach jeder Zonenbildung zeigen Master und Zweitgerät Lautstärke 1; am Ende führt OCT das Zweitgerät nur in der Zone des dritten Geräts, auch noch nach 10 s.

**Aufräumen und bei Abbruch**
- Beide Teiltests räumen in einem `finally`-Block selbst auf (Zonen gelöscht, Standby, Lautstärke).
- Bei hartem Abbruch: Zonen auf der Seite „Zonen“ auflösen oder per `curl -s "$CYPRESS_OCT_URL/api/zones"` und `curl -X DELETE "$CYPRESS_OCT_URL/api/zones/<master_id>"`; jedes Gerät mit `curl -s http://<IP>:8090/standby` in den Standby und mit `curl -s -d '<volume>1</volume>' http://<IP>:8090/volume` auf Lautstärke 1 (beim dritten Gerät ggf. seine übliche Lautstärke).

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-42 — Medienserver auf einem Lautsprecher einrichten erreicht den ganzen Haushalt · P2

**Worum es geht.** Ein Medienserver (DLNA: ein Gerät im Heimnetz, das Musik bereitstellt, z. B. ein NAS oder eine FRITZ!Box) muss auf einem Lautsprecher „eingerichtet“ werden, bevor dieser davon spielen kann. Weil alle mit OCT gekoppelten Lautsprecher ein gemeinsames Haushaltskonto teilen, soll das Einrichten auf einem Lautsprecher den Server auch auf den anderen verfügbar machen, wie früher bei der Bose-Cloud. Der Test richtet einen Server auf Lautsprecher A ein, prüft, dass Lautsprecher B ihn als bereit führt (oder OCT ankündigt, dass er bereit wird, sobald B erreichbar ist), entfernt ihn wieder und prüft, dass sich keine Presets verändert haben.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/household-media-server.spec.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | 2: Testgerät (A) und Zweitgerät (B), beide mit dem Test-OCT gekoppelt; Standby wird nicht geprüft |
| **Verändert** | richtet den Medienserver als Quelle auf A ein (über den Haushalt auch auf B) und entfernt ihn wieder; Presets bleiben unverändert |
| **Risiko** | gering (stellt sich selbst wieder her) |
| **Dauer** | ca. 1–3 min (Schätzung; Grenze 4 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID` (A), `CYPRESS_HW_OTHER_DEVICE_ID` (B).
- Beide Geräte stehen in OCTs Geräteliste und sind mit diesem OCT gekoppelt (gleiches Haushaltskonto, aus H-14).
- `CYPRESS_HW_DLNA_SERVER` = Name eines Medienservers, genau so geschrieben, wie er in der DLNA-Liste erscheint. Dieser Server ist auf **keinem** der beiden Lautsprecher eingerichtet und wird von keinem Preset benutzt. Nehmen Sie **einen anderen Server als für die Cypress-DLNA-Tests**: H-43 entfernt den Server am Ende von allen Lautsprechern.
- OCT findet den Server im Netz (sonst Fehler „server discovered by OCT“).
- Der Test-PC erreicht Port 8090 beider Lautsprecher.
- Ist der Server bereits auf A oder B eingerichtet, schlägt der Test fehl („not set up on A before“ bzw. „… on B before“); dann entfernen Sie ihn zuerst (siehe Aufräumen).
- Ohne eine der vier Variablen überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_DLNA_SERVER='<Servername wie in der DLNA-Liste>' \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/household-media-server.spec.ts
```

**Ablauf**
1. Liest die IP-Adressen beider Geräte und die Kennung (UDN) des Servers aus OCT; prüft, dass der Server auf keinem Lautsprecher eingerichtet ist; merkt sich die Presets beider Lautsprecher.
2. Öffnet `{CYPRESS_OCT_URL}/?device=<A>`, klickt auf der Gerätekarte „Durchsuchen“, wählt den Reiter „DLNA“ und wartet bis zu 60 s, bis die Liste geladen ist.
3. Klickt „<Server> einrichten“; wartet bis zu 60 s auf den Text „<Server> ist eingerichtet.“; fragt dann bis zu 30 s lang A, bis der Server dort `READY` ist.
4. Fragt bis zu 30 s lang B, ob der Server dort `READY` ist, und protokolliert das Ergebnis; öffnet die DLNA-Liste von B und prüft den Zustand der Zeile.
5. Entfernt den Server auf A über die OCT-Schnittstelle (`DELETE /api/dlna/native/<A>/servers/<UDN>`), auch bei Fehler.
6. Wartet je Lautsprecher bis zu 30 s, bis der Server verschwunden ist; vergleicht die Presets.

**Erwartetes Ergebnis**
- „<Server> ist eingerichtet.“ erscheint; auf A ist der Server `READY`.
- In der DLNA-Liste von B zeigt die Zeile „Bereit“, wenn B den Server innerhalb von 30 s übernommen hat; sonst beginnt der Zustand mit „Wird verfügbar, sobald dieser Lautsprecher wieder erreichbar ist“. Das Protokoll zeigt `B READY live after … ms` oder `B not READY within 30000 ms`; beides ist ein Bestehen, notieren Sie aber, welcher Fall eintrat.
- Beide Lautsprecher führen den Server innerhalb von 30 s nach dem Entfernen nicht mehr.
- Die Presets beider Lautsprecher sind byte-gleich wie vorher.

**Aufräumen und bei Abbruch**
- Der Test entfernt den Server auf A selbst.
- Bricht er vorher ab: in der DLNA-Liste von A „<Server> entfernen“ klicken und bestätigen, oder per API:
  ```bash
  curl -s "$CYPRESS_OCT_URL/api/dlna/native?device_id=$CYPRESS_HW_DEVICE_ID"
  curl -X DELETE "$CYPRESS_OCT_URL/api/dlna/native/$CYPRESS_HW_DEVICE_ID/servers/<server_id>"
  ```
  Alternativ H-43 ausführen; es endet ebenfalls mit „nicht eingerichtet“.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-43 — Medienserver entfernen entfernt ihn auf allen Lautsprechern · P2

**Worum es geht.** Das Gegenstück zu H-42: Entfernt ein Nutzer einen Medienserver aus der Liste eines Lautsprechers, muss er nach einer deutlichen Warnung, dass alle Lautsprecher betroffen sind, auf allen Lautsprechern des Haushalts verschwinden, und kein Preset darf sich ändern. Sonst zeigen Lautsprecher weiter einen Server, der weg sein sollte, oder Nutzer verlieren unerwartet Presets.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/household-media-server-remove.spec.ts` |
| **Nachtest-Fall** | keiner |
| **Lautsprecher** | 2: Testgerät (A) und Zweitgerät (B), beide mit dem Test-OCT gekoppelt; Standby wird nicht geprüft |
| **Verändert** | richtet den Server auf A ein, falls er dort noch nicht bereit ist, und entfernt ihn dann über die Oberfläche von allen Lautsprechern; endet mit dem Server auf keinem Lautsprecher eingerichtet (auch wenn er vorher eingerichtet war) |
| **Risiko** | gering |
| **Dauer** | ca. 1–3 min (Schätzung; Grenze 4 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID` (A), `CYPRESS_HW_OTHER_DEVICE_ID` (B).
- `CYPRESS_HW_DLNA_SERVER` = derselbe Server wie in H-42 (von keinem Preset benutzt, **nicht** der Server der Cypress-DLNA-Tests). Er muss vorher nicht eingerichtet sein; der Test richtet ihn selbst ein.
- Beide Geräte in OCTs Liste und mit diesem OCT gekoppelt; OCT findet den Server.
- Der Test-PC erreicht Port 8090 beider Lautsprecher.
- Ohne eine der vier Variablen überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_DLNA_SERVER='<Servername wie in der DLNA-Liste>' \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/household-media-server-remove.spec.ts
```

**Ablauf**
1. Liest IP-Adressen und Server-Kennung aus OCT.
2. Ist der Server auf A nicht `READY`: öffnet A, „Durchsuchen“, Reiter „DLNA“, klickt „<Server> einrichten“, wartet bis zu 60 s auf „<Server> ist eingerichtet.“ und bis zu 30 s auf `READY` an A.
3. Merkt sich die Presets beider Lautsprecher.
4. Öffnet die DLNA-Liste von A; prüft, dass die Zeile „Bereit“ zeigt; klickt „<Server> entfernen“.
5. Prüft den Text des Bestätigungsdialogs und bestätigt; wartet bis zu 60 s, bis der Dialog zu ist.
6. Wartet je Lautsprecher bis zu 30 s, bis der Server aus dessen Quellenliste verschwunden ist.
7. Öffnet die DLNA-Listen von A und B und prüft den Zustand; vergleicht die Presets.

**Erwartetes Ergebnis**
- Vor dem Entfernen zeigt die Zeile auf A „Bereit“.
- Der Bestätigungsdialog enthält „allen Lautsprechern“ (vollständiger Text laut Übersetzung: „Der Medienserver wird auf allen Lautsprechern dieses Haushalts entfernt. Die Presets bleiben unverändert.“).
- Beide Lautsprecher führen den Server innerhalb von 30 s nicht mehr (Protokoll: `A dropped it after … ms`, `B dropped it after … ms`).
- In beiden DLNA-Listen zeigt die Zeile „Nicht eingerichtet“.
- Die Presets beider Lautsprecher sind unverändert.

**Aufräumen und bei Abbruch**
- Kein Aufräumen nötig: Endzustand ist „Server auf keinem Lautsprecher eingerichtet“.
- War der Server vor dem Lauf auf einem Lautsprecher eingerichtet und brauchen Sie ihn dort, richten Sie ihn in der DLNA-Liste mit „<Server> einrichten“ von Hand wieder ein.
- Bricht der Test nach dem Einrichten, aber vor dem Entfernen ab: entfernen wie bei H-42 beschrieben.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-44 — Stereopaar spielt das für links Gewählte, auch wenn rechts führt · P1

**Worum es geht.** Zwei gleiche Lautsprecher können ein Stereopaar bilden (einer spielt den linken, der andere den rechten Kanal). Einer der beiden ist der „Master“, der die Befehle tatsächlich annimmt, und die Firmware tauscht diese Rolle selbstständig. Früher schickte OCT den Befehl für den linken Lautsprecher an den gefragten Lautsprecher; führte gerade der rechte, spielte das Paar dessen Preset oder seinen zuletzt gespielten Titel statt der Wahl des Nutzers. Der Test zwingt den rechten Lautsprecher in die Master-Rolle und prüft, dass ein Preset, „Jetzt abspielen“ und ein Wecker jeweils das für links Gewählte mit Lautstärke 1 spielen.

**Achtung: Der Test löscht am Ende ALLE Stereopaare in OCT und ALLE Wecker des linken Geräts (Testgerät).** Er schreibt außerdem kurz ein Preset auf den rechten Lautsprecher und leert diesen Platz danach.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/stereo-pair-preset.spec.ts` |
| **Nachtest-Fall** | T58 |
| **Lautsprecher** | 2: Testgerät (links) und Zweitgerät (rechts), beide mit dem Test-OCT gekoppelt, kein Stereopaar, beide Standby |
| **Verändert** | speichert das Preset „OCT test right“ auf dem Platz `CYPRESS_HW_PRESET` des rechten Geräts und löscht es wieder; bildet ein Stereopaar „OCT GAP-44 test“; wählt AUX am rechten Gerät; spielt Preset, „Jetzt abspielen“ und Wecker hörbar mit Lautstärke 1; legt einen Wecker am linken Gerät an; löscht **alle** Stereopaare in OCT und **alle** Wecker des linken Geräts; beide Geräte bleiben mit dem Test-OCT gekoppelt |
| **Risiko** | mittel (Preset-Platz rechts überschrieben und geleert; fremde Stereopaare und Wecker gehen verloren) |
| **Dauer** | ca. 5–8 min (Schätzung; Grenze 10 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID` (links), `CYPRESS_HW_OTHER_DEVICE_ID` (rechts), `CYPRESS_HW_PRESET`.
- **Abweichung von der Preset-Belegung im Rahmenteil:** `CYPRESS_HW_PRESET` muss ein Platz sein, der auf dem Testgerät einen Radiosender enthält **und auf dem Zweitgerät leer ist** (der Test prüft beides und schlägt sonst fehl). Prüfen Sie das Zweitgerät mit `curl -s http://<IP-Zweitgerät>:8090/presets` (ein belegter Platz erscheint als `<preset id="N"`). Ist dort Platz 1 belegt, nehmen Sie Platz 2 (zweiter Radiosender auf dem Testgerät), sofern er auf dem Zweitgerät leer ist. Sind beide belegt, notieren Sie den Inhalt und leeren Sie einen davon auf dem Zweitgerät; der Test hinterlässt diesen Platz leer.
- Beide Geräte mit diesem OCT gekoppelt (H-14); `/info` beider Geräte enthält den Host des Test-OCT, sonst schlägt der Test fehl.
- Kein bestehendes Stereopaar; beide Geräte im Standby, sonst überspringt sich der Test mit „<Geräte-ID> plays“.
- Beide Lautsprecher erreichen den Test-OCT (Firewall-Regel aus H-14) und haben Internetzugang zu `liveradio.swr.de` (Test-Stream).
- Wecker des Testgeräts und Stereopaare in OCT, die Sie behalten wollen, sind notiert.
- Der Wecker wird in der Zeitzone des Test-PCs angelegt; die Uhr des Test-PCs geht richtig.
- Ohne `CYPRESS_HW_STEREO=1` oder ohne gültigen Platz 1–6 überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_STEREO=1 \
CYPRESS_HW_PRESET=<Platz: Radio auf dem Testgerät, leer auf dem Zweitgerät> \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/stereo-pair-preset.spec.ts
```

**Ablauf**
1. Liest beide IP-Adressen; prüft Kopplung und Standby; liest den Namen des Presets auf dem linken Gerät und prüft, dass der Platz rechts leer ist; setzt Lautstärke 1 auf beiden und hält sie 2 s.
2. Speichert per `POST /api/presets/set` auf dem rechten Gerät das Preset „OCT test right“ (SWR3-Stream); erwartet HTTP 201.
3. Startet per `POST /api/stereo-pairs` das Paar „OCT GAP-44 test“ und fragt alle 2 s, bis zu 120 s lang, bis der Vorgang `succeeded` meldet.
4. Wählt AUX am rechten Gerät (dadurch wird es Master), wartet bis zu 15 s auf diesen Wechsel, schaltet das Paar in den Standby und prüft, dass rechts Master bleibt.
5. Drückt über OCT die Preset-Taste des linken Geräts (`POST /api/devices/<links>/key?key=PRESET_<Platz>&state=both`); wartet bis zu 30 s, bis das linke Gerät den Namen des linken Presets spielt; prüft innerhalb von 5 s Lautstärke 1 auf beiden.
6. Standby; „Jetzt abspielen“ per `POST /api/devices/<links>/play` mit dem Namen „OCT test now“; wartet bis zu 30 s auf diesen Namen; prüft Lautstärke 1.
7. Standby; legt per `POST /api/alarms` einen Wecker 90 s in der Zukunft mit dem Preset-Platz an (HTTP 201); wartet bis zu 150 s, bis das linke Preset spielt; prüft Lautstärke 1.
8. Zum Schluss (auch bei Fehler): löscht alle Wecker des linken Geräts, Standby, löscht alle Stereopaare, leert den Platz auf dem rechten Gerät, Lautstärke 1.

**Erwartetes Ergebnis**
- Das Preset auf dem rechten Gerät wird mit HTTP 201 gespeichert; der Paar-Vorgang endet mit `succeeded`; danach ist das rechte Gerät Master.
- Nach der Preset-Taste spielt das Paar den Namen des **linken** Presets, nicht „OCT test right“.
- Nach „Jetzt abspielen“ spielt es „OCT test now“.
- Nach dem Wecker spielt es wieder das **linke** Preset.
- Nach jedem Start haben beide Geräte innerhalb von 5 s Lautstärke 1.

**Aufräumen und bei Abbruch**
- Der Test löscht Wecker, Paar und Test-Preset selbst und setzt beide Geräte auf Standby und Lautstärke 1. Die Geräte bleiben mit dem Test-OCT gekoppelt (H-45 und H-47 stellen sie zurück).
- Bei hartem Abbruch:
  ```bash
  curl -s "$CYPRESS_OCT_URL/api/stereo-pairs"
  curl -X DELETE "$CYPRESS_OCT_URL/api/stereo-pairs/<id>"
  curl -s "$CYPRESS_OCT_URL/api/alarms"
  curl -X DELETE "$CYPRESS_OCT_URL/api/alarms/<id>"
  curl -X DELETE "$CYPRESS_OCT_URL/api/presets/$CYPRESS_HW_OTHER_DEVICE_ID/<Platz>"
  ```
  Danach beide Geräte mit `curl -s http://<IP>:8090/standby` in den Standby und mit `curl -s -d '<volume>1</volume>' http://<IP>:8090/volume` auf Lautstärke 1.
- Vorher vorhandene Stereopaare, Wecker des Testgeräts und einen eventuell geleerten Platz des Zweitgeräts stellen Sie von Hand wieder her.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

## Phase 8: Rückbau

Zum Schluss wird geprüft, dass OCT seine Änderungen sauber zurücknehmen kann, und beide
Lautsprecher kommen in ihren Zustand vor der Kopplung zurück. Die Reihenfolge ist zwingend:
H-45 setzt das Testgerät aus der Server-Sicherung zurück. H-46 koppelt es erneut, damit H-47 ein
Stereopaar aus zwei gekoppelten Lautsprechern bilden kann. H-47 stellt am Ende beide Lautsprecher
aus ihren Sicherungen wieder her.

**Zustand vorher:** Test- und Zweitgerät gekoppelt und im Standby; die Sicherungsordner aus H-13
und H-14 sind unverändert vorhanden.

### H-45 — Server-Sicherung holt das Testgerät auf den Stand vor der Kopplung zurück (Phase 3) · P1

**Worum es geht.** Bevor der Einrichtungsassistent die interne Konfiguration eines Lautsprechers ändert (welche Cloud-Adresse er benutzt, seine Hosts-Datei, seine Zeitserver), kann OCT eine Sicherung des Lautsprechers auf dem OCT-Server anlegen. Will ein Nutzer die Einrichtung rückgängig machen, soll „Wiederherstellen“ genau die alten Dateien zurückschreiben und den Lautsprecher neu starten. In H-13 (Phase 1) hat OCT diese Sicherung angelegt und der Test Prüfsummen (digitale Fingerabdrücke) der Einrichtungsdateien notiert; diese Phase 3 stellt die Sicherung wieder her und prüft, dass die Dateien bitgenau gleich sind und die alte Cloud-Adresse zurück ist. Danach ist das Testgerät nicht mehr mit dem Test-OCT gekoppelt.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/server-backup.spec.ts` |
| **Nachtest-Fall** | T37 |
| **Lautsprecher** | 1: Testgerät, mit dem Test-OCT gekoppelt (seit H-14) |
| **Verändert** | schreibt die Einrichtungsdateien des Testgeräts aus der Server-Sicherung zurück (u. a. `/mnt/nv/OverrideSdkPrivateCfg.xml`, `/etc/hosts`, `/etc/ntpservers.txt`), startet das Testgerät neu, Lautstärke 1, Standby; die Server-Sicherung bleibt in OCT |
| **Risiko** | hoch (Systemdateien des Lautsprechers, Neustart) |
| **Dauer** | ca. 3–5 min (Schätzung; Wiederherstellung zuletzt 1,5 min; Grenze 6 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL`, `CYPRESS_HW_DEVICE_ID`, `OCT_HW_SPEAKER_IP` (IP des Testgeräts; daran liest der Test `/info` und die Prüfsummen per SSH).
- `CYPRESS_HW_BACKUP_DIR` ist **genau derselbe Ordner wie in H-13**; darin liegt `server-backup-before.json` aus Phase 1. Fehlt die Datei, schlägt der Test fehl.
- Das Testgerät ist mit diesem OCT gekoppelt: seine `margeURL` (die Cloud-Adresse in `/info`) enthält den Host des Test-OCT, sonst schlägt der Test fehl („speaker is set up with this OCT now“).
- Die Server-Sicherung aus H-13 existiert noch in OCT (Seite „Sicherungen auf dem OCT-Server“); der Test stellt genau die Sicherung mit der in Phase 1 notierten Kennung wieder her.
- SSH zum Testgerät funktioniert; die Python-Umgebung des Backends ist installiert (`CYPRESS_HW_PYTHON`, Standard `python`).
- Die Sicherungsordner aus H-14 (Testgerät und Zweitgerät) bleiben als Rückfallebene unangetastet.
- Ohne `CYPRESS_HW_SERVER_BACKUP=after` (oder ohne eine der übrigen Variablen) überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_SERVER_BACKUP=after \
CYPRESS_HW_BACKUP_DIR=<derselbe Ordner wie in H-13> \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/server-backup.spec.ts
```

**Ablauf**
1. Phase 1 im selben Lauf wird übersprungen (nur Phase 3 ist gewählt).
2. Liest `server-backup-before.json` (Sicherungs-Kennung, alte `margeURL`, Prüfsummen) und prüft, dass die aktuelle `margeURL` den Host des Test-OCT enthält.
3. Startet per `POST /api/devices/{id}/backups/{Kennung}/restore` die Wiederherstellung (Grenze 120 s).
4. Fragt alle 10 s, bis zu 4 min lang, `/info` ab, bis die `margeURL` wieder dem notierten Wert entspricht.
5. Berechnet per SSH die Prüfsummen der sechs Einrichtungsdateien und vergleicht sie mit den notierten.
6. Setzt über OCT Lautstärke 1 und schaltet per POWER in den Standby, falls das Gerät nicht im Standby ist (kein `finally`: das geschieht nur, wenn alle Prüfungen bestanden sind).

**Erwartetes Ergebnis**
- Die Wiederherstellung meldet `success: true` und `device_rebooted: true`.
- Innerhalb von 4 min ist die `margeURL` wieder die vor der Kopplung.
- Die Prüfsummen von `/mnt/nv/OverrideSdkPrivateCfg.xml`, `/mnt/nv/OverrideSdkPrivateCfg.xml.oct-backup`, `/mnt/nv/hosts_backup`, `/mnt/nv/ntpservers_backup`, `/etc/hosts` und `/etc/ntpservers.txt` sind identisch mit Phase 1 (Dateien, die es vor der Kopplung nicht gab, dürfen auch jetzt nicht da sein).
- Laut Nachtest-Fall T37 (vom Test nicht geprüft): die Seite meldet „Wiederhergestellt“, Presets sind unverändert.

**Aufräumen und bei Abbruch**
- Der Test ist selbst die Wiederherstellung; am Ende Lautstärke 1 und Standby nur bei Erfolg.
- Schlägt er vor Schritt 3 fehl, ist nichts verändert; Ursache beheben und wiederholen.
- Schlägt er ab Schritt 3 fehl: Testgerät mit der Sicherung aus H-14 von Hand zurückholen und neu starten:
  ```bash
  cd apps/backend
  OCT_HW_SPEAKER_IP=<IP Testgerät> python scripts/hw_speaker.py restore <Sicherungsordner Testgerät aus H-14>
  OCT_HW_SPEAKER_IP=<IP Testgerät> python scripts/hw_speaker.py restore-reboot
  curl -s "http://<IP Testgerät>:8090/info" | grep -o "<margeURL>[^<]*"
  ```
  Nach etwa einer Minute zeigt `margeURL` wieder die Adresse von vor der Kopplung. Dann Lautstärke 1 und Standby von Hand.
- Die Server-Sicherung bleibt in OCT; löschen Sie sie auf der Seite „Sicherungen auf dem OCT-Server“, wenn Sie sie nicht mehr brauchen.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-46 — Hilfsschritt: Testgerät erneut koppeln (neuer Sicherungsordner) · P1

**Worum es geht.** H-45 hat das Testgerät von OCT entkoppelt. Der folgende Test H-47 braucht aber beide Lautsprecher mit dem Test-OCT gekoppelt und für jeden eine Sicherung aus dem **ungekoppelten** Zustand, aus der er am Ende zurückgestellt wird. Dieser Schritt koppelt das Testgerät deshalb noch einmal mit dem vollständigen Einrichtungsassistenten (derselbe Test wie in H-14) und lässt es gekoppelt. Vorher legt der Test eine Sicherung des jetzigen, ungekoppelten Zustands in einem **neuen** Ordner an; den Ordner aus H-14 lassen Sie als Rückfallebene unverändert.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/wizard-pairing.spec.ts` |
| **Nachtest-Fall** | T03–T07 |
| **Lautsprecher** | 1: Testgerät, nicht gekoppelt (nach H-45), nicht spielend |
| **Verändert** | sichert `/mnt/nv`, `/etc/hosts`, `/etc/ntpservers.txt` in den neuen Ordner; schreibt die Cloud-Umleitung, Hosts-Datei und Zeitserver des Testgeräts um, startet es neu, koppelt es mit dem Haushaltskonto von OCT; Lautstärke 1, Standby; bleibt gekoppelt |
| **Risiko** | hoch (Systemdateien, Neustart) |
| **Dauer** | ca. 3–4 min (zuletzt 2,6–3,8 min gemessen; Grenze 17 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL` (LAN-Adresse, die der Lautsprecher erreicht, nie `localhost`), `CYPRESS_HW_DEVICE_ID`, `OCT_HW_SPEAKER_IP` (IP des Testgeräts; muss mit der in OCT gespeicherten IP übereinstimmen, sonst Fehler).
- H-45 ist bestanden: `curl -s "http://<IP Testgerät>:8090/info" | grep -o "<margeURL>[^<]*"` zeigt **nicht** den Host des Test-OCT.
- Testgerät spielt nicht (bei `PLAY_STATE` überspringt sich der Test mit „speaker plays: not setting it up now“).
- SSH zum Testgerät funktioniert (der Assistent muss „SSH verfügbar!“ melden); Firewall-Regel, damit das Testgerät den Test-OCT erreicht, ist noch aktiv.
- `CYPRESS_HW_BACKUP_DIR` zeigt auf einen **neuen, leeren** Ordner, z. B. `<Repository>/.out/hw-pair-test-2`. Verwenden Sie einen absoluten Pfad (siehe H-47). Notieren Sie den Pfad; H-47 braucht ihn.
- Die Python-Umgebung des Backends ist installiert (`CYPRESS_HW_PYTHON`).
- Ohne `CYPRESS_HW_WIZARD=1`, `CYPRESS_HW_REBOOT=1` oder `OCT_HW_SPEAKER_IP` überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_WIZARD=1 \
CYPRESS_HW_REBOOT=1 \
CYPRESS_HW_STAY_PAIRED=1 \
CYPRESS_HW_BACKUP_DIR=/absoluter/pfad/zum/repository/.out/hw-pair-test-2 \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/wizard-pairing.spec.ts
```

**Ablauf**
1. Liest die Geräte-Zeile aus OCT und prüft die IP; liest die `margeURL` und die Prüfsumme von `Sources.xml`; sichert den Lautsprecher mit `hw_speaker.py backup` in den neuen Ordner.
2. Öffnet `/setup-wizard?deviceId=<id>` und klickt „Setup-Assistent“.
3. Schritt 1 (USB): hakt alle Kästchen an, „Weiter“. Schritt 2 (SSH): „Jetzt prüfen“, wartet bis zu 60 s auf „SSH verfügbar!“, „Nicht dauerhaft halten“, „Weiter“. Schritt 3 (Sicherung auf USB): „Weiter“.
4. Schritt 4: „Konfiguration jetzt ändern“, prüft die Antwort, „Weiter“.
5. Schritte 5 und 6: „Hosts-Datei jetzt ändern“ bzw. „NTP-Server anwenden“, jeweils bis zu 60 s auf ein freigeschaltetes „Weiter“ warten.
6. Schritt 7: „Geräte-Setup abschließen“; wartet bis zu 60 s auf „Gerät jetzt neu starten“; prüft, dass `Sources.xml` unverändert ist; klickt den Neustart; wartet bis zu 240 s auf „Neustart abgeschlossen“; Lautstärke 1; „Vollständige Überprüfung starten“; wartet bis zu 120 s auf „Alle Checks bestanden!“.
7. Prüft die Reihenfolge der Assistenten-Aufrufe und per SSH den Zustand des Lautsprechers.
8. Weil `CYPRESS_HW_STAY_PAIRED=1` gesetzt ist und alles bestanden hat: bleibt gekoppelt, schreibt `Left set up with this OCT; backup in <Ordner>` ins Protokoll; Lautstärke 1, Standby.

**Erwartetes Ergebnis**
- „SSH verfügbar!“, „Neustart abgeschlossen“ und „Alle Checks bestanden!“ erscheinen.
- `Sources.xml` ist vor der Kopplung unverändert; die Aufrufe `finalize`, `reboot-device`, `pair-account`, `verify-setup` kommen alle und in dieser Reihenfolge.
- Auf dem Lautsprecher: keine `oct-new`-Reste, Systempartition wieder schreibgeschützt (`(ro,`), `<acctMode>global`, `<isMultiDeviceAccount>false`; die `margeURL` enthält den Host des Test-OCT.
- Im Protokoll steht `Left set up with this OCT; backup in <neuer Ordner>`; im neuen Ordner liegen `testgeraet-backup.tar` und `md5-before.txt`.

**Aufräumen und bei Abbruch**
- Schlägt der Test fehl, stellt er das Testgerät selbst aus dem neuen Ordner wieder her und startet es neu; es ist dann **nicht** gekoppelt. Führen Sie H-47 in diesem Fall nicht aus (es würde vor dem Aufräumen abbrechen und das Zweitgerät gekoppelt lassen), sondern wiederholen Sie H-46 mit einem weiteren neuen Ordner.
- Stirbt der Lauf während des eigenen Aufräumens: von Hand wiederherstellen mit demselben Ordner:
  ```bash
  cd apps/backend
  OCT_HW_SPEAKER_IP=<IP Testgerät> python scripts/hw_speaker.py restore <neuer Ordner>
  OCT_HW_SPEAKER_IP=<IP Testgerät> python scripts/hw_speaker.py restore-reboot
  ```
  Danach Lautstärke 1 und Standby.
- Nach Erfolg den neuen Ordner nicht löschen und nicht für einen weiteren Lauf von `wizard-pairing.spec.ts` verwenden, bis H-47 das Testgerät zurückgestellt hat.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

### H-47 — Stereopaar, das am Lautsprecher aufgelöst wird, verschwindet sofort aus OCT (stellt beide Lautsprecher zurück) · P2

**Worum es geht.** Wie eine Zone kann auch ein Stereopaar (zwei Lautsprecher als linker und rechter Kanal) außerhalb von OCT aufgelöst werden, etwa von der Bose-App oder am Lautsprecher. OCT muss das sofort bemerken und das Paar von seinen Seiten entfernen; sonst sehen Nutzer ein Paar, das es nicht mehr gibt, und Befehle landen beim falschen Lautsprecher. Der Test bildet über OCT ein Paar, löst es direkt am Master auf und misst, wie schnell OCT folgt. Weil sich ein Stereopaar beim Cloud-Dienst anmeldet, müssen beide Lautsprecher mit OCT gekoppelt sein; am Ende stellt der Test **beide** Lautsprecher aus ihren Sicherungen auf den Stand vor der Kopplung zurück.

| | |
|---|---|
| **Datei** | `apps/frontend/tests/hardware-pw/stereo-pair-event.spec.ts` |
| **Nachtest-Fall** | T26 (Teil Stereopaar) |
| **Lautsprecher** | 2: Testgerät (links, gekoppelt seit H-46) und Zweitgerät (rechts, gekoppelt seit H-14), beide Standby, kein Stereopaar |
| **Verändert** | bildet ein Stereopaar „OCT GAP-34 test“ und löst es am Master auf; löscht alle verbleibenden Stereopaare in OCT; schreibt auf beiden Lautsprechern die Einrichtungsdateien aus den Sicherungen zurück und startet beide neu; Lautstärke 1, Standby; danach sind beide nicht mehr mit dem Test-OCT gekoppelt |
| **Risiko** | hoch (Systemdateien und Neustarts auf zwei Lautsprechern) |
| **Dauer** | ca. 5–10 min (Schätzung; zwei Wiederherstellungen mit Neustart; Grenze 12 min) |

**Voraussetzungen**
- Benötigte allgemeine Variablen: `CYPRESS_OCT_URL` (LAN-Adresse, die die Lautsprecher erreichen), `CYPRESS_HW_DEVICE_ID` (links = Testgerät), `CYPRESS_HW_OTHER_DEVICE_ID` (rechts = Zweitgerät). `OCT_HW_SPEAKER_IP` setzt der Test für jeden Lautsprecher selbst.
- `CYPRESS_HW_BACKUP_DIR` = der **neue Ordner aus H-46** (Testgerät, ungekoppelt gesichert).
- `CYPRESS_HW_OTHER_BACKUP_DIR` = der **Sicherungsordner des Zweitgeräts aus H-14** (vor dessen Kopplung erstellt). Er darf seitdem nicht überschrieben worden sein.
- Beide Ordnerangaben als **absolute Pfade**: Der Test übergibt sie unverändert an `hw_speaker.py`, das im Ordner `apps/backend` läuft; ein relativer Pfad wird dort anders aufgelöst als in `wizard-pairing.spec.ts`.
- Beide Lautsprecher sind mit diesem OCT gekoppelt (`margeURL` in `/info` enthält den Host des Test-OCT), sonst schlägt der Test fehl („<Geräte-ID> set up with this OCT“).
- Beide im Standby, sonst überspringt sich der Test mit „<Geräte-ID> plays“.
- Kein Stereopaar in OCT; beide Lautsprecher erreichen den Test-OCT (Firewall-Regel für beide Adressen); SSH zu beiden funktioniert; Python-Umgebung des Backends installiert (`CYPRESS_HW_PYTHON`).
- **Wichtig:** Überspringt sich der Test oder scheitert er bei diesen Eingangsprüfungen, stellt er **keinen** Lautsprecher zurück (siehe Aufräumen).
- Ohne `CYPRESS_HW_STEREO=1` oder ohne einen der beiden Ordner überspringt sich der Test.

**Aufruf**
```bash
cd apps/frontend
CYPRESS_HW_STEREO=1 \
CYPRESS_HW_BACKUP_DIR=/absoluter/pfad/zum/repository/.out/hw-pair-test-2 \
CYPRESS_HW_OTHER_BACKUP_DIR=<absoluter Pfad: Sicherungsordner des Zweitgeräts aus H-14> \
npx playwright test --config playwright.hardware.config.ts --workers=1 tests/hardware-pw/stereo-pair-event.spec.ts
```

**Ablauf**
1. Liest für beide Lautsprecher die IP-Adresse aus OCT, prüft die Kopplung (`margeURL`) und den Standby.
2. Startet per `POST /api/stereo-pairs` das Paar „OCT GAP-34 test“ (erwartet HTTP 202); fragt alle 2 s, bis zu 120 s lang, bis der Vorgang nicht mehr läuft; er muss `succeeded` sein; OCT führt das Paar.
3. Liest den Master aus `/getGroup` des linken Geräts und ruft am Master `/removeGroup` auf (so wie es eine andere App täte); fragt jede Sekunde, bis zu 30 s lang, ob OCT das Paar nicht mehr führt; protokolliert die Zeit.
4. Aufräumen (auch bei Fehler in Schritt 2–3): löscht alle Stereopaare in OCT; stellt nacheinander jeden Lautsprecher mit `hw_speaker.py restore <sein Ordner>` und `restore-reboot` zurück.
5. Wartet je Lautsprecher bis zu 240 s, bis `/info` eine nicht leere `margeURL` meldet, die **nicht** auf den Test-OCT zeigt; setzt dann Lautstärke 1 und schaltet per POWER in den Standby, falls nötig.

**Erwartetes Ergebnis**
- Der Paar-Vorgang endet mit `succeeded`, und OCT führt das Paar.
- Innerhalb von 30 s nach `/removeGroup` führt OCT das Paar nicht mehr; im Protokoll steht `OCT dropped the pair …s after the speaker did` (zuletzt gemessen 0,1 s).
- Nach dem Aufräumen melden beide Lautsprecher eine `margeURL` ohne den Host des Test-OCT (Stand vor der Kopplung), Lautstärke 1, Standby.

**Aufräumen und bei Abbruch**
- Ab Schritt 2 stellt der Test beide Lautsprecher in jedem Fall selbst zurück.
- **Überspringt sich der Test oder scheitert er in Schritt 1**, bleiben beide Lautsprecher gekoppelt. Stellen Sie sie dann von Hand zurück (ebenso, wenn der Lauf während des Aufräumens stirbt):
  ```bash
  cd apps/backend
  OCT_HW_SPEAKER_IP=<IP Testgerät> python scripts/hw_speaker.py restore <neuer Ordner aus H-46>
  OCT_HW_SPEAKER_IP=<IP Testgerät> python scripts/hw_speaker.py restore-reboot
  OCT_HW_SPEAKER_IP=<IP Zweitgerät> python scripts/hw_speaker.py restore <Ordner Zweitgerät aus H-14>
  OCT_HW_SPEAKER_IP=<IP Zweitgerät> python scripts/hw_speaker.py restore-reboot
  ```
  Danach je Gerät `curl -s http://<IP>:8090/info | grep -o "<margeURL>[^<]*"` prüfen (nicht mehr der Test-OCT), übrige Stereopaare mit `curl -s "$CYPRESS_OCT_URL/api/stereo-pairs"` und `curl -X DELETE "$CYPRESS_OCT_URL/api/stereo-pairs/<id>"` löschen, Lautstärke 1 und Standby von Hand.
- Wartet der Test in Schritt 5 vergeblich (240 s) auf eine fremde `margeURL`, enthielt der Ordner vermutlich schon einen gekoppelten Stand; dann mit dem Ordner aus H-14 (Testgerät) bzw. einer früheren manuellen Sicherung zurückstellen.

**Ergebnis:** ☐ bestanden ☐ Fehler ☐ übersprungen — Datum: ________ Notiz: ______________________________

---

## 9. Abschluss: Ausgangszustand prüfen

Nach Phase 8 sollen beide Lautsprecher wieder so sein wie vor H-10.

1. Für jeden Lautsprecher die Prüfsummen der von OCT geänderten Dateien mit der Sicherung aus H-10
   vergleichen:
   ```bash
   cd apps/backend
   OCT_HW_SPEAKER_IP=<IP> python scripts/hw_speaker.py run "md5sum /mnt/nv/OverrideSdkPrivateCfg.xml /etc/hosts /etc/ntpservers.txt"
   ```
   **Erwartet:** dieselben Werte wie in `md5-before.txt` des H-10-Ordners. Eine Datei, die es vor
   der Kopplung nicht gab, fehlt auch jetzt.
2. Weicht etwas ab: aus der H-10-Sicherung wiederherstellen und neu starten:
   ```bash
   cd apps/backend
   OCT_HW_SPEAKER_IP=<IP> python scripts/hw_speaker.py restore <H-10-Ordner>
   OCT_HW_SPEAKER_IP=<IP> python scripts/hw_speaker.py restore-reboot
   ```
3. Presets, Lautstärke 1 und Standby von Hand prüfen. Im Test-OCT keine übrig gebliebenen Zonen,
   Stereopaare, Wecker oder Test-Presets (Namen mit „OCT …“, „(restart check)“, „(sync A|B)“).
4. Server-Sicherungen auf der Seite „Sicherungen auf dem OCT-Server“ bei Bedarf löschen.

## 10. Ergebnisprotokoll

Tragen Sie jedes Ergebnis zusätzlich in Abschnitt 7 von
[REDESIGN_RETEST_GUIDE.md](REDESIGN_RETEST_GUIDE.md) ein (Spec, Datum, Ergebnis, Beobachtung).

Lauf vom: __________ Build/Commit: __________ Test-OCT: __________ Testgerät/Zweitgerät/Drittgerät: __________

| Nr. | Test | Priorität | Ergebnis | Datum | Notiz |
|---|---|---|---|---|---|
| H-01 | Jede Seite nennt sich im Browser-Tab | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-02 | Firmware-Verzeichnis zeigt nie auf Bose-Downloads | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-03 | Hinweis bei unterbrochener Verbindung und offline, mit Wiederverbindung | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-04 | Diagnose „Gerät prüfen“ und Bericht ohne persönliche Daten | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-05 | Quellentasten passen zur Quellenliste des Lautsprechers | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-06 | Preset-Plätze erscheinen beim Laden nicht fälschlich leer | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-07 | mDNS-Suche findet das Testgerät | P3 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-08 | Lautsprecher finden: Nachfrage an bekannter Adresse, Netzwerksuche, Ankündigung | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-09 | Ausgeblendeter Medienserver bleibt nach dem Neuladen ausgeblendet | P3 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-10 | Hilfsschritt: Sicherung jedes beteiligten Lautsprechers | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-11 | Nicht eingerichteter Lautsprecher: Fehlermeldung verweist auf den Einrichtungsassistenten | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-12 | Saubere Wiederherstellung entfernt die Umleitung und bestätigt erst nach dem Neustart | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-13 | Sicherung auf dem OCT-Server anlegen (Phase 1) | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-14 | Einrichtungsassistent koppelt Testgerät und Zweitgerät mit OCT | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-15 | Assistent-Schritt 8: Lautsprecher im gemeinsamen Haushaltskonto | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-16 | Lautsprecher ohne Sprache wacht nicht mehr im Einrichtungsmodus auf | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-17 | Lautsprecher nimmt OCTs Cloud-Antworten an (Marge-Kompatibilität) | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-18 | Marge-Token erkennt den Lautsprecher nach Neustarts, Neukopplung und falscher IP | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-19 | OCT behält seine Presets, wenn der Lautsprecher einen fremden Server benutzt | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-20 | Preset-Bild übersteht einen Neustart des Lautsprechers | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-21 | Preset-Start zeigt nur „Startet…“ und dann „Läuft“ | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-22 | Lautstärke nach dem Start aus dem Standby; ehrliche Antwort auf eine Taste | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-23 | Play-Taste im Standby startet das zuletzt Gespielte | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-24 | Zuletzt gespielt: neuester Eintrag oben, nichts doppelt | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-25 | Jede Preset-Art startet und wird stimmig angezeigt | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-26 | „Durchsuchen“ spielt sofort, ohne Presets zu ändern | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-27 | DLNA-Ordner und -Titel als Preset speichern | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-28 | Am Lautsprecher umbenanntes Preset behält seinen Namen | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-29 | Radiosender zeigt Titel und Interpret; Preset-Zeile „Läuft“ | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-30 | Bearbeiten eines Radio-Presets füllt den Reiter „Stream-URL“ vor | P3 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-31 | Zwei offene Seiten folgen dem Lautsprecher; Ein/Aus-Knopf wie die Gerätetaste | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-32 | Gerät geht beim Neustart offline und kommt ohne Neuladen zurück | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-33 | Offene Seite folgt nach einem OCT-Neustart wieder den Änderungen | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-34 | Am Lautsprecher geändertes Preset erscheint nach einem OCT-Ausfall | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-35 | Langsamer Browser: Live-Kanal wird beendet, Stand wird neu geholt | P3 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-36 | Messung: Wie schnell zeigt ein zweiter Browser eine Änderung? | P3 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-37 | Wecker weckt den Lautsprecher auf seinem Preset | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-38 | Ein-Timer schaltet ein und behält die Standby-Lautstärke | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-39 | Sleep-Timer: Ausblenden, kein Aufwecken, ganze Zone aus | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-40 | Sleep-Timer läuft nach einem Neustart von OCT weiter | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-41 | Zone, die außerhalb von OCT geändert wird, verschwindet sofort aus OCT | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-42 | Medienserver auf einem Lautsprecher einrichten erreicht den ganzen Haushalt | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-43 | Medienserver entfernen entfernt ihn auf allen Lautsprechern | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-44 | Stereopaar spielt das für links Gewählte, auch wenn rechts führt | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-45 | Server-Sicherung holt das Testgerät auf den Stand vor der Kopplung zurück (Phase 3) | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-46 | Hilfsschritt: Testgerät erneut koppeln (neuer Sicherungsordner) | P1 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |
| H-47 | Stereopaar, das am Lautsprecher aufgelöst wird, verschwindet sofort aus OCT (stellt beide Lautsprecher zurück) | P2 | ☐ bestanden ☐ Fehler ☐ übersprungen | | |

## Anhang A: Bekannte Widersprüche

Beim Zusammenstellen dieses Plans fielen Abweichungen zwischen `tests/hardware/README.md`, der
Nachtest-Anleitung und dem Code der Specs auf. Der Plan folgt dem Code. Die Punkte sollten in einer
eigenen Änderung bereinigt werden.

| # | Wo | Widerspruch |
|---|---|---|
| A-1 | Nachtest-Anleitung 1.4 | `CYPRESS_HW_PRESET` heißt dort „freier Preset-Platz“. Fast alle Specs brauchen aber einen **gefüllten Radio-Platz**; nur `preset-art.spec.ts` braucht einen leeren. |
| A-2 | Nachtest-Anleitung 1.1 | „Kein anderer Lautsprecher wird für die Tests benutzt.“ Gerätesuche, Schlaf-Timer, Zonen, Stereopaare und Haushalt-Medienserver brauchen zwei oder drei Lautsprecher. |
| A-3 | Nachtest-Anleitung 1.2 | Der Test-OCT soll den Stand von `oct-redesign` haben. Getestet werden muss der Stand, der geändert wurde. |
| A-4 | Nachtest-Anleitung T26 | Der Wechsel eines Lautsprechers zwischen zwei Zonen heißt dort „nicht prüfbar“; `zone-event.spec.ts` Test 2 prüft genau das, mit grünem Lauf am 2026-12-14. |
| A-5 | Nachtest-Anleitung T36 | „Ein Neustart von OCT löscht laufende Timer“ widerspricht T42 und `sleep-timer-restart.spec.ts`: Timer überstehen einen Neustart. |
| A-6 | Nachtest-Anleitung 5 | Erwartet „fünf Prüfsummen“; `hw_speaker.py` gibt eine pro vorhandener Datei aus, auf einem nie gekoppelten Lautsprecher also weniger. |
| A-7 | README | Erwähnt `wake-volume.cy.ts`, `discovery`, `dlna-hidden`, `page-title`, `sleep-timer`, `server-backup`, `wake-timer`, `connection-banner`, `marge-compat`, `zone-event` und beide `stereo-pair`-Specs nicht, ebenso die Freischalter `CYPRESS_HW_MARGE`, `CYPRESS_HW_ZONE`, `CYPRESS_HW_STEREO`, `CYPRESS_HW_THIRD_DEVICE_ID`, `CYPRESS_HW_OTHER_BACKUP_DIR`, `CYPRESS_HW_PYTHON`. |
| A-8 | README | Nennt `node scripts/state-sync-latency.mjs` im Abschnitt für `apps/frontend`; das Skript liegt im Repository-Wurzelverzeichnis. |
| A-9 | README | `recents.cy.ts` brauche „zwei gefüllte Presets“ (Radio); der Code nimmt die ersten zwei Plätze mit Inhalt, gleich welcher Art. |
| A-10 | README | `household-media-server.spec.ts` erwarte „Für alle Lautsprecher eingerichtet“; der Code erwartet „Bereit“ oder „Wird verfügbar, sobald dieser Lautsprecher wieder erreichbar ist“. |
| A-11 | README | `wizard-household.spec.ts` schreibe die Kontodatei, „wenn sie abweicht“, und später, der Abschluss schreibe „nichts Kontobezogenes“. Der Spec folgt dem Zweiten. |
| A-12 | README | `alarm.spec.ts` stelle „Endlautstärke 1“ ein; der Spec stellt keine Wecker-Lautstärke ein, der Lautsprecher behält seine Standby-Lautstärke 1. |
| A-13 | `marge-token.spec.ts` | Verweist auf „T52, T53“; diese Fälle betreffen TuneIn-Logos und die Preset-Anzeige. |
| A-14 | `connection-state.spec.ts` | Kopfkommentar: endet „im Standby mit Lautstärke 1“; der Code setzt nur die Lautstärke. |
| A-15 | `marge-compat.spec.ts` | Kopfkommentar nennt etwa 20 s Wiedergabe; die Abfrage erlaubt bis zu 30 s plus Wartezeiten. Abschnitt 7 der Anleitung nennt 3 Tests, die Datei hat 4. |
| A-16 | `preset-start-steady.cy.ts` | Endet pausiert. T41 Schritt 3 erwartet danach Standby; das muss der Tester selbst herstellen. |
| A-17 | `sse-reconnect.spec.ts` | Scheitert (statt sich zu überspringen), wenn der Platz leer ist oder DLNA enthält. Er und `play-not-set-up.spec.ts` haben keinen Nachtest-Fall, obwohl die README für jeden Spec einen nennt. |
| A-18 | Abschnitt 7 der Anleitung | Für `preset-kinds`, `dlna-preset-save`, `edit-prefill`, `preset-load`, `page-title` und `sse-reconnect` ist noch kein Lauf eingetragen. |
| A-19 | `hw_sse_slow_consumer.py` | Benutzt `OCT_URL`/`OCT_HW_DEVICE_ID` statt der `CYPRESS_*`-Namen aller anderen Tests. |
| A-20 | Nachtest-Anleitung T11 | Nennt für die OCT-Liste „Zuletzt gespielt“ den Pfad `<OCT>/v1/systems/devices/<ID>/recents`; `recents.cy.ts` liest `<OCT>/streaming/account/<Konto>/device/<ID>/recents`. Einer der beiden ist vermutlich veraltet (nicht geprüft). |
| A-21 | `play-key.cy.ts`, `preset-kinds`, `dlna-preset-save`, `edit-prefill`, `radio-now-playing`, `state-sync-latency.mjs` | Kein Nachtest-Fall in der Anleitung, obwohl die Definition of Done für jeden einen manuellen Gegenpart verlangt. |
| A-22 | `preset-import-gate.spec.ts` | Setzt voraus, dass der Lautsprecher mit diesem OCT gekoppelt ist, prüft es aber nicht; auf einem ungekoppelten Lautsprecher könnte er trotzdem bestehen (abgeleitet). |
| A-23 | Nachtest-Anleitung T05 / `wizard-household.spec.ts` | T05 nennt Assistenten-Schritt 7, der Spec öffnet Schritt 8. Wie man `CYPRESS_HW_HOUSEHOLD` ermittelt, steht in keiner Datei. |
| A-24 | `marge-token.spec.ts` | Kommentar: die IP werde nur zurückgeschrieben, „wenn das fehlschlug“; der Code schreibt sie immer zurück. Harmlos. |
| A-25 | `CYPRESS_HW_BACKUP_DIR` | Drei Specs benutzen denselben Namen für verschiedene Ordner (Server-Sicherungsnotiz, Assistent, Wiederherstellung). Eigene Namen je Zweck würden Verwechslungen verhindern. |
