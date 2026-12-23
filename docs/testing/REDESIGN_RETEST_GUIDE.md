# Nachtest-Anleitung — OCT-Redesign (Milestone 1 und 2)

**Branch:** `oct-redesign` · **Stand:** 2026-12-04 · **Plan:** `REDESIGN_PLAN.md` · **Protokoll:** `REDESIGN_PROGRESS.md`

Diese Anleitung führt Schritt für Schritt durch alle Nachtests der umgesetzten Änderungen.
Sie ist für Testerinnen und Tester ohne Programmierkenntnisse geschrieben. Jeder Testfall
beschreibt, **was sich geändert hat**, **wie es vorher war**, **was zu tun ist** und
**was herauskommen muss**. Am Ende steht eine Vorlage für Rückmeldungen und Fehler.

---

## 0. So benutzen Sie diese Anleitung

1. Arbeiten Sie die Kapitel 1 (Vorbereitung) und 2 (Sicherung) **immer zuerst** ab.
2. Testen Sie danach die Testfälle einzeln. Die Reihenfolge ist egal, außer wo „Vorher: Tnn“ steht.
3. Haken Sie bei jedem Testfall **bestanden** oder **Fehler** an und notieren Sie Auffälligkeiten.
4. Stellen Sie am Ende mit Kapitel 5 den Ausgangszustand wieder her.
5. Schicken Sie die ausgefüllte Rückmeldung (Kapitel 6) an die Entwicklung.

Jeder Testfall kann auf bis zu drei Wegen geprüft werden:

| Weg | Was Sie brauchen | Wann |
|---|---|---|
| **Oberfläche** | Browser mit der OCT-Seite | immer, wenn ein Oberflächen-Schritt angegeben ist |
| **Container / Terminal** | ein Terminal (PowerShell, Git Bash oder Linux-Shell) | wenn etwas im Hintergrund geprüft wird |
| **Automatisch (E2E)** | Node.js im Projektordner, Umgebungsvariablen aus Kapitel 1.4 | optional, prüft denselben Fall per Skript im echten Browser |

**Wichtig:** Alle Tests laufen nur auf dem **Testgerät** und dem **Test-OCT**. Nie auf
Lautsprechern, die im Alltag benutzt werden.

### Begriffe

| Begriff | Bedeutung |
|---|---|
| OCT | OpenCloudTouch, die getestete Anwendung |
| Test-OCT | die OCT-Installation aus dem Branch `oct-redesign` (Container oder lokal gestartet) |
| Testgerät | der eine SoundTouch-Lautsprecher, der für Tests freigegeben ist |
| `<OCT>` | Adresse des Test-OCT, z. B. `http://192.168.1.50:7777` |
| `<IP>` | IP-Adresse des Testgeräts, z. B. `192.168.1.79` |
| `<ID>` | Geräte-ID des Testgeräts (12 Zeichen, z. B. `AABBCCDDEEFF`), steht im Diagnose-Bereich |
| `<CONTAINER>` | Name des Test-OCT-Containers, meist `opencloudtouch-test` |
| Standby | Lautsprecher ist aus, aber im Netzwerk erreichbar |

---

## 1. Vorbereitung

### 1.1 Testgerät

- [ ] Das Testgerät ist eingeschaltet, im WLAN und hat Firmware 27.x.
- [ ] Kein anderer Lautsprecher wird für die Tests benutzt.
- [ ] Die **Lautstärke** steht auf **1**, bevor irgendetwas abgespielt wird.
      Hinweis: Die Firmware hebt die Lautstärke beim Einschalten aus dem Standby und nach
      einem Neustart selbst an (beobachtet: von 1 auf 10). Stellen Sie sie nach jedem
      Einschalten wieder auf 1.

### 1.2 Test-OCT

- [ ] Der Test-OCT läuft mit dem Stand des Branches `oct-redesign`.
- [ ] Im Browser öffnet `<OCT>` die OCT-Seite.
- [ ] Im Terminal antwortet:
  ```sh
  curl -s <OCT>/health
  ```
  **Erwartet:** eine Zeile mit `"status":"healthy"`.

Läuft der Test-OCT als Container, sehen Sie die Protokolle mit:
```sh
docker logs --since 10m <CONTAINER>
```
Unter Windows, wenn der Test-OCT lokal (ohne Container) läuft: vor dem Start
`PYTHONIOENCODING=utf-8` setzen, sonst erscheinen harmlose Kodierungsfehler im Protokoll
(siehe `docs/TROUBLESHOOTING.md`).

### 1.3 Testgerät im Test-OCT

- [ ] Auf der Seite **Geräte** ist das Testgerät zu sehen. Falls nicht: unter **Einstellungen**
      die IP `<IP>` als manuelle IP eintragen und auf **Geräte** die Suche starten.

### 1.4 Nur für automatische Tests (E2E)

Im Ordner `apps/frontend` (einmalig `npm ci`):

```sh
export CYPRESS_OCT_URL=<OCT>
export CYPRESS_HW_DEVICE_ID=<ID>
export CYPRESS_HW_PRESET=<freier Preset-Platz 1-6 für Tests>
export OCT_HW_SPEAKER_IP=<IP>          # nur das Hilfsskript hw_speaker.py nutzt das
```
Cypress-Tests: `npm run test:hw -- --spec tests/hardware/<datei>.cy.ts`
Playwright-Tests: `npm run test:hw:pw -- tests/hardware-pw/<datei>.spec.ts`

Jeder automatische Test prüft dasselbe wie der manuelle Testfall, in dem er genannt ist.
Ohne die Umgebungsvariablen überspringt er sich selbst.

---

## 2. Sicherung (vor jedem Testdurchlauf)

Einige Tests ändern Dateien auf dem Testgerät. Deshalb wird es **vorher** gesichert.

```sh
cd apps/backend
python scripts/hw_speaker.py backup ../../.out/hw-backup-<datum>
```

**Erwartet:** Ausgabe `... bytes <prüfsumme>` und im Ordner die Dateien
`testgeraet-backup.tar` und `md5-before.txt`.

- [ ] Sicherung erstellt am: ____________ Ordner: ______________________

Das Skript arbeitet nur mit der Adresse aus `OCT_HW_SPEAKER_IP` und verweigert jede andere.

---

## 3. Testfälle Milestone 1

### T01 — Lautsprecher wird an seiner echten Geräte-ID erkannt (GAP-24)

| | |
|---|---|
| **Was wurde geändert** | Ein gefundenes Gerät wird über seine geprüfte Geräte-ID (12 Zeichen) erkannt. Geräte, deren Kennung keine gültige Geräte-ID ist, gelten nicht als SoundTouch und werden übersprungen. |
| **Altes Verhalten** | Die Erkennung übernahm die Kennung aus der Netzwerksuche ungeprüft und nannte sie „MAC“. Ein fremdes Gerät mit ähnlicher Kennung konnte durchrutschen. |
| **Vorbedingung** | Kapitel 1 erledigt. |

**Schritte (Oberfläche)**
1. Seite **Geräte** öffnen. Das Testgerät auswählen.
2. Seite **Info → Diagnose** öffnen. Bei der Karte des Testgeräts auf **Gerät prüfen** klicken.

**Erwartet**
- Die Karte zeigt Name und Modell des Testgeräts.
- In der Prüfung steht **OK — Unter dieser Adresse antwortet der erwartete Lautsprecher**.

**Schritte (Terminal)**
```sh
curl -s <OCT>/api/devices | grep -o '"device_id":"[^"]*"'
curl -s http://<IP>:8090/info | grep -o 'deviceID="[^"]*"'
```
**Erwartet:** Beide Ausgaben zeigen **dieselbe** 12-stellige ID.

**Automatisch:** `tests/hardware/diagnosis.cy.ts`

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T02 — Nur vorhandene Quellen bekommen eine Taste

| | |
|---|---|
| **Was wurde geändert** | Die Quellentasten (Presets, Bluetooth, AUX) richten sich nach der Quellenliste des Lautsprechers selbst. |
| **Altes Verhalten** | Jede Gerätekarte zeigte immer Presets, Bluetooth und AUX, auch auf Modellen ohne diese Quelle (SoundTouch 300 hat kein AUX, Portable kein Bluetooth). Ein Tipp darauf tat nichts. |
| **Vorbedingung** | T01. |

**Schritte (Oberfläche)**
1. Seite **Geräte**, Testgerät auswählen.
2. Die Quellentasten oberhalb der Wiedergabe ansehen.

**Erwartet (SoundTouch 10, 20, 30)**: Tasten **Presets**, **Bluetooth**, **AUX**.
**Erwartet (SoundTouch 300)**: keine Taste **AUX**. **(Portable)**: keine Taste **Bluetooth**.

**Schritte (Terminal)**
```sh
curl -s <OCT>/api/devices/<ID>/capabilities
curl -s http://<IP>:8090/sources
```
**Erwartet:** Die Liste `listed_sources` enthält genau die Quellennamen, die in `/sources`
als `source="..."` vorkommen (Reihenfolge egal).

**Automatisch:** `tests/hardware/source-keys.cy.ts`

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T03 — Assistent: Umleitung wird geprüft und sicher geschrieben (GAP-01)

| | |
|---|---|
| **Was wurde geändert** | Die Datei, mit der der Lautsprecher auf OCT umgeleitet wird (`OverrideSdkPrivateCfg.xml`), wird vor dem Schreiben geprüft und so geschrieben, dass sie nie halb vorhanden ist (erst Kopie, dann Austausch). Seit Milestone 2 zeigt der Schritt als „alte Adresse“ die Adresse, die wirklich ersetzt wurde. |
| **Altes Verhalten** | Die Datei wurde direkt überschrieben. Bei Stromausfall im falschen Moment konnte eine halbe Datei bleiben, und der Lautsprecher startete im Kreis neu (Boot-Schleife). Als alte Adresse stand immer der feste Text `https://*.bose.com (4 URLs)`, auch wenn vorher ein anderer OCT eingetragen war. |
| **Vorbedingung** | Kapitel 2 (Sicherung) erledigt. Lautsprecher kann den Test-OCT erreichen (siehe Hinweis unten). |

**Schritte (Oberfläche)**
1. Seite **Geräte**, Testgerät, oben **Setup-Assistent**.
2. Schritt 1 (USB): die drei Haken setzen, **Weiter**.
3. Schritt 2 (Neustart): **Jetzt prüfen**, dann **Nicht dauerhaft halten**, **Weiter**.
4. Schritt 3 (Backup): **Weiter** (die Sicherung aus Kapitel 2 reicht).
5. Schritt 4 (Verbindung): Die Server-URL ist mit der Adresse des Test-OCT vorbelegt.
   Auf **Konfiguration jetzt ändern** klicken.

**Erwartet**
- Meldung „Config modified successfully“ bzw. der Schritt wird als erledigt markiert.
- Unter **Von** steht die Adresse, die vorher im Lautsprecher stand (bei einem frischen
  Lautsprecher die Bose-Adressen, sonst z. B. die Adresse eines anderen OCT), **nicht** der
  feste Text `https://*.bose.com (4 URLs)`.

**Schritte (Terminal)**
```sh
cd apps/backend
python scripts/hw_speaker.py run "grep -o '<[a-zA-Z]*Url>[^<]*' /mnt/nv/OverrideSdkPrivateCfg.xml; ls /mnt/nv | grep oct-new; echo fertig"
```
**Erwartet:** vier Zeilen (`margeServerUrl`, `statsServerUrl`, `swUpdateUrl`, `bmxRegistryUrl`),
alle mit der Adresse des Test-OCT; **keine** Zeile mit `oct-new`; dann `fertig`.

**Automatisch:** `tests/hardware-pw/wizard-pairing.spec.ts` (Schritte T03 bis T07 zusammen, nur mit
`CYPRESS_HW_WIZARD=1`, `CYPRESS_HW_REBOOT=1` und `OCT_HW_SPEAKER_IP`; sichert vorher und stellt danach wieder her)

**Hinweis Netzwerk:** Für T03 bis T07 muss der Lautsprecher den Test-OCT erreichen. Läuft der
Test-OCT auf einem Windows-PC, braucht es eine vorübergehende Firewall-Regel (nur TCP-Port des
Test-OCT, nur Profil Privat, nur die IP des Testgeräts). Sie wird nach dem Test wieder gelöscht.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T04 — Assistent: hosts und Zeitserver sicher geschrieben (GAP-04)

| | |
|---|---|
| **Was wurde geändert** | `/etc/hosts` (Umleitung der Bose-Adressen) und `/etc/ntpservers.txt` (Zeitserver) werden erst als Kopie geschrieben und dann ausgetauscht. Danach ist das Systemlaufwerk wieder schreibgeschützt. |
| **Altes Verhalten** | Die Dateien wurden direkt überschrieben (halbe Datei bei Stromausfall möglich). Die Wiederherstellung kopierte ebenfalls direkt über die Datei. |
| **Vorher** | T03 |

**Schritte (Oberfläche)**
1. Schritt 5 (DNS): **Hosts-Datei jetzt ändern**, dann **Weiter**.
2. Schritt 6 (NTP): Zeitserver `pool.ntp.org` lassen, **NTP-Server anwenden**, dann **Weiter**.

**Erwartet:** Beide Schritte werden als erledigt markiert.

**Schritte (Terminal)**
```sh
python scripts/hw_speaker.py run "grep -c OpenCloudTouch /etc/hosts; cat /etc/ntpservers.txt; ls /etc | grep oct-new; mount | grep ubi0:rootfs"
```
**Erwartet**
- eine Zahl größer 0 (Anzahl umgeleiteter Adressen),
- `pool.ntp.org` in der Zeitserver-Liste,
- **keine** Zeile mit `oct-new`,
- die letzte Zeile enthält `(ro,` — das Systemlaufwerk ist wieder schreibgeschützt.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T05 — Assistent: Quellen-Datei bleibt unangetastet (GAP-02)

| | |
|---|---|
| **Was wurde geändert** | Eine vorhandene `Sources.xml` (enthält u. a. Zugangsdaten von Diensten) wird nie mehr überschrieben. Nur ein ganz neuer Lautsprecher ohne diese Datei bekommt eine Standarddatei. |
| **Altes Verhalten** | Der Assistent überschrieb `Sources.xml` beim Abschluss immer. Dabei gingen gespeicherte Anmeldungen (z. B. Musikdienste) verloren. |
| **Vorher** | T04 |

**Schritte (Terminal), vor dem nächsten Klick**
```sh
python scripts/hw_speaker.py run "md5sum /mnt/nv/BoseApp-Persistence/1/Sources.xml"
```
Prüfsumme notieren: ______________________

**Schritte (Oberfläche)**
1. Schritt 7 (Prüfung): **Geräte-Setup abschließen**.

**Erwartet**
- Anzeige **Lautsprecher nutzt das gemeinsame OCT-Konto: <Nummer>** und **Sources.xml vorhanden**.
- Den Terminal-Befehl erneut ausführen: **dieselbe** Prüfsumme wie notiert.
- Hinweis: Nach Neustart und Kopplung darf sich die Prüfsumme ändern, wenn der Lautsprecher vorher
  an einem anderen Konto hing. Das schreibt der Lautsprecher selbst (Quellenliste des neuen Kontos),
  nicht OCT. Darum direkt nach **Geräte-Setup abschließen** vergleichen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T06 — Assistent: Neustart über die Firmware und Kopplung danach (GAP-03)

| | |
|---|---|
| **Was wurde geändert** | Der Neustart läuft über den Befehl der Firmware selbst (`sys reboot`) nach einem Speichern aller Daten. **Erst nach dem Neustart** wird der Lautsprecher über seine eigene Schnittstelle mit dem Haushaltskonto gekoppelt (`setMargeAccount`). Die Firmware schreibt ihre Kontodatei dann selbst. OCT schreibt `SystemConfigurationDB.xml` nicht mehr. |
| **Altes Verhalten** | OCT schrieb die Kontodatei per SSH vor dem Neustart und startete mit einem harten `reboot` neu. Die Firmware konnte ihre Daten aus dem Speicher darüberschreiben, die Kopplung war dann weg oder halb. |
| **Vorher** | T05 |

**Schritte (Oberfläche)**
1. In Schritt 7 **Gerät jetzt neu starten**. Warten, bis **Neustart abgeschlossen** erscheint (gut 1 Minute).
2. **Vollständige Überprüfung starten**.

**Erwartet**
- Am Ende **Alle Checks bestanden!**
- In der Liste u. a.: **UUID in Datenbank registriert**, **UUID in SystemConfigurationDB.xml stimmt mit Gerät überein**.
- Lautstärke nach dem Neustart wieder auf 1 stellen.

**Schritte (Terminal)**
```sh
curl -s http://<IP>:8090/info | grep -o "<margeAccountUUID>[^<]*\|<margeURL>[^<]*"
python scripts/hw_speaker.py run "grep -o '<acctMode>[^<]*\|<isMultiDeviceAccount>[^<]*' /mnt/nv/BoseApp-Persistence/1/SystemConfigurationDB.xml"
```
**Erwartet**
- `margeAccountUUID` zeigt eine Kontonummer, `margeURL` die Adresse des Test-OCT.
- `acctMode` = `global` und `isMultiDeviceAccount` = `false` (das schreibt die Firmware selbst).

**Technische Gegenprüfung (Protokoll des Test-OCT):** Nach der Überprüfung stehen dort
`POST /streaming/account/<nummer>/device/` mit `201` und `GET /streaming/account/<nummer>/full` mit `200`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T07 — Assistent: Prüfung meldet keine widersprüchlichen Details (Milestone 2, Finding b)

| | |
|---|---|
| **Was wurde geändert** | Die Detailangabe der Konto-Prüfung erwartet jetzt den Wert, den die Firmware nach der Kopplung schreibt (`isMultiDeviceAccount=false`). |
| **Altes Verhalten** | Die Prüfung galt als bestanden, ihre Details sagten aber `"passed": false`, weil noch der Wert des entfernten SSH-Schreibers (`true`) erwartet wurde. |
| **Vorher** | T06 |

**Schritte (Terminal)**
```sh
curl -s -X POST <OCT>/api/setup/wizard/verify-setup -H "Content-Type: application/json" \
  -d '{"device_ip":"<IP>","device_id":"<ID>","expected_oct_ip":"<IP des Test-OCT>"}'
```
**Erwartet:** Beim Eintrag `system_config_uuid_match` steht `"passed":true` **und** in seinen
Details ebenfalls `"passed":true` und `"single_device_account":true`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T08 — Geräte-Neustart über die Kopfzeile

| | |
|---|---|
| **Was wurde geändert** | Die Schaltfläche **Gerät neu starten** (Kopfzeile des Assistenten) nutzt den Neustart-Befehl der Firmware. |
| **Altes Verhalten** | Harter Neustart über SSH (`reboot`), ohne die Firmware ihre Daten speichern zu lassen. |

**Schritte (Oberfläche)**
1. **Setup-Assistent** öffnen, oben **Gerät neu starten**.
2. Gut 1 Minute warten, dann Seite **Geräte** öffnen.

**Erwartet**
- Der Lautsprecher startet neu (LED-Anzeige) und ist danach wieder bedienbar.
- Presets, Konto und Quellen sind unverändert (Diagnose → **Gerät prüfen**: Konto **OK**).
- Lautstärke danach wieder auf 1 stellen.

**Automatisch:** `tests/hardware-pw/connection-state.spec.ts` (nutzt denselben Neustart)

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T09 — Wiederherstellung: Neustart über die Firmware

| | |
|---|---|
| **Was wurde geändert** | Der letzte Schritt des Wiederherstellungs-Assistenten startet ebenfalls über `sync` und `sys reboot` neu. |
| **Altes Verhalten** | Harter `reboot` über SSH. |
| **Hinweis** | Der volle Wiederherstellungs-Assistent spielt eine USB-Sicherung zurück. Ohne USB-Stick im Gerät ist nur der Neustart-Schritt prüfbar. |

**Schritte (Terminal)**
```sh
python scripts/hw_speaker.py restore-reboot
```
**Erwartet:** Ausgabe `step: StepStatus.COMPLETED None`; nach gut einer Minute
`python scripts/hw_speaker.py run uptime` zeigt `up 0 min` oder `up 1 min`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T10 — Firmware-Index zeigt nie auf Bose-Downloads (GAP-07)

| | |
|---|---|
| **Was wurde geändert** | Die Firmware-Liste, die OCT dem Lautsprecher anbietet, verweist bei jedem Eintrag auf OCT selbst. OCT liefert dort keine Firmware aus. So kann über OCT nie eine Firmware auf den Lautsprecher gelangen. |
| **Altes Verhalten** | Die Liste verwies auf `downloads.bose.com`. Ein Lautsprecher hätte eine Firmware von Bose laden können. |

**Schritte (Terminal)**
```sh
curl -s <OCT>/updates/soundtouch | grep -o 'HTTPHOST="[^"]*"' | sort | uniq -c
```
**Erwartet:** nur Zeilen mit der Adresse des Test-OCT, **keine** mit `bose.com`.

**Automatisch:** `tests/hardware/firmware-index.cy.ts`

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T11 — Zuletzt gespielt: 50 Einträge, keine Doppelten (GAP-16/17)

| | |
|---|---|
| **Was wurde geändert** | OCT merkt sich bis zu 50 zuletzt gespielte Einträge je Lautsprecher (wie die Firmware) und erkennt denselben Sender wie die Firmware (gleiche Quelle, Art und Adresse). |
| **Altes Verhalten** | Nur 20 Einträge. Derselbe Sender konnte doppelt erscheinen, wenn er einmal mit und einmal ohne Art-Angabe gemeldet wurde. |

**Schritte (Oberfläche)**
1. Lautstärke auf 1 stellen.
2. Preset A abspielen, kurz warten, Preset B abspielen, dann Preset A noch einmal.
3. Den Lautsprecher mit **Ein/Ausschalten** in Standby schalten.
4. Auf der Gerätekarte die Wiedergabe-Taste (▶) drücken. Lautstärke sofort wieder auf 1.

**Erwartet:** Der Lautsprecher spielt **Preset A** (zuletzt gespielt) und OCT meldet
**„<Name von A> spielt“**. Danach wieder in Standby schalten.

**Schritte (Terminal)**
```sh
curl -s http://<IP>:8090/recents | grep -o '<itemName>[^<]*' | head
curl -s <OCT>/v1/systems/devices/<ID>/recents | head -c 800
```
**Erwartet:** In beiden Listen steht A **einmal** und ganz oben, B darunter; kein Sender doppelt.

**Automatisch:** `tests/hardware/recents.cy.ts`

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T12 — Presets: Änderungen am Lautsprecher gehen bei einem OCT-Ausfall nicht verloren (GAP-19)

| | |
|---|---|
| **Was wurde geändert** | Jedes Mal, wenn OCT die Verbindung zum Lautsprecher (wieder) aufbaut, liest OCT dessen Presets. Der Lautsprecher hat Vorrang. |
| **Altes Verhalten** | War OCT kurz weg (Neustart, Update) und wurde in der Zeit ein Preset am Lautsprecher geändert, kannte OCT die Änderung nicht. Beim nächsten Start des Lautsprechers schickte OCT die alte Liste zurück — das neue Preset war weg. |

**Schritte**
1. Test-OCT stoppen: `docker stop <CONTAINER>`.
2. Am Lautsprecher einen Sender spielen und die Preset-Taste `<Platz>` lange drücken, bis er gespeichert ist
   (alternativ per Terminal, siehe unten).
3. Test-OCT starten: `docker start <CONTAINER>`, 30 Sekunden warten.
4. Seite **Geräte** öffnen (nicht **Vom Gerät laden** drücken).

**Erwartet:** Das am Lautsprecher gespeicherte Preset erscheint in OCT auf dem richtigen Platz.

**Hinweis:** Speichert man denselben Sender auf einem zweiten Platz, **verschiebt** der Lautsprecher
ihn dorthin (er ist danach nur noch auf dem neuen Platz). Das ist Firmware-Verhalten, kein Fehler.

**Automatisch:** `tests/hardware-pw/preset-reconcile.spec.ts` (braucht `CYPRESS_HW_STOP_CMD` und `CYPRESS_HW_START_CMD`, z. B. `docker stop <CONTAINER>` / `docker start <CONTAINER>`)

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4. Testfälle Milestone 2

### T13 — Umbenanntes Preset behält seinen Namen (Finding c)

| | |
|---|---|
| **Was wurde geändert** | OCT übernimmt den Namen, den der Lautsprecher für ein Preset anzeigt. |
| **Altes Verhalten** | OCT zeigte den ursprünglichen Sendernamen aus den Senderdaten, auch wenn das Preset am Lautsprecher umbenannt wurde. |

**Schritte**
1. In OCT auf Platz `<Platz>` einen Radiosender als Preset speichern.
2. Im Terminal das Preset am Lautsprecher umbenennen (überschreibt nur diesen Platz):
   ```sh
   curl -s http://<IP>:8090/presets          # Zeile mit id="<Platz>" suchen, location="..." kopieren
   curl -s -X POST http://<IP>:8090/storePreset -H "Content-Type: text/xml" \
     -d '<preset id="<Platz>"><ContentItem source="LOCAL_INTERNET_RADIO" type="stationurl" location="<kopierte location>" sourceAccount="" isPresetable="true"><itemName>Mein Testname</itemName></ContentItem></preset>'
   ```
3. In OCT bei den Presets **Vom Gerät laden**.

**Erwartet:** Der Platz heißt **Mein Testname**.

**Automatisch:** `tests/hardware/preset-rename.cy.ts` (benennt um und stellt den alten Namen wieder her)

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T14 — Gerät geht offline und kommt ohne Neuladen der Seite zurück

| | |
|---|---|
| **Was wurde geändert** | Verliert OCT die Verbindung zum Lautsprecher, zeigt die Seite das sofort an. Kommt er zurück, verschwindet die Offline-Anzeige von selbst und die aktuelle Wiedergabe wird neu geladen. |
| **Altes Verhalten** | Die Seite reagierte nicht auf den Verbindungsverlust (zwei Fehler: der Verbindungsstatus wurde nicht weitergegeben, und die Seite verglich ihn mit falscher Schreibweise). Die Karte zeigte weiter die alte Wiedergabe. Einmal als offline erkannt, blieb ein Gerät bis zum Neuladen der Seite offline. |

**Schritte (Oberfläche)**
1. Seite **Geräte**, Testgerät auswählen. Seite offen lassen, **nicht** neu laden.
2. Lautsprecher neu starten (T08) oder kurz vom Strom trennen.

**Erwartet**
- Innerhalb weniger Sekunden: Hinweis **Gerät nicht erreichbar**.
- Nach dem Hochfahren (gut 1 Minute) verschwindet der Hinweis von selbst; die Karte zeigt wieder
  den aktuellen Zustand (z. B. Standby).
- Lautstärke danach wieder auf 1 stellen.

**Automatisch:** `tests/hardware-pw/connection-state.spec.ts`

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T15 — Live-Updates: neues Format mit Nummer, Version und Zeitstempel

| | |
|---|---|
| **Was wurde geändert** | Jedes Live-Update hat eine fortlaufende Nummer (`id:`), eine Formatversion (`schema_version`) und einen Zeitstempel. Beim Verbinden kommt zuerst der aktuelle Zustand aller Geräte inklusive Verbindungsstatus, dann eine Abschlussmeldung `snapshot`. |
| **Altes Verhalten** | Keine Nummer, keine Version, kein Zeitstempel, kein Verbindungsstatus im Anfangszustand, keine Abschlussmeldung. |

**Schritte (Terminal)** — der Befehl bleibt offen, nach dem Ablesen mit Strg+C beenden:
```sh
curl -s -N <OCT>/api/events/device-stream
```
Während er läuft, in OCT die Lautstärke von 1 auf 2 und zurück auf 1 stellen.

**Erwartet**
- Zuerst Zeilen `event: connection` (mit `"connection_state": "connected"`) und
  `event: snapshot` (mit `"last_event_id"`).
- Nach der Lautstärkeänderung: `id: <zahl>`, `event: volume`, in `data` `"schema_version": 1`
  und `"timestamp"`. Die Nummern steigen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T16 — Langsamer Browser holt den Stand selbst nach

| | |
|---|---|
| **Was wurde geändert** | Kommt ein Browser mit den Live-Updates nicht hinterher, beendet OCT dessen Verbindung. Der Browser verbindet sich neu und bekommt den kompletten aktuellen Stand. |
| **Altes Verhalten** | Updates wurden für diesen Browser still verworfen. Die Seite zeigte ohne Hinweis einen veralteten Stand. |
| **Hinweis** | Diesen Fall kann man von Hand kaum erzeugen. Er wird mit einem Skript geprüft, das das Testgerät nur liest. |

**Schritte (Terminal)**
```sh
cd apps/backend
OCT_URL=<OCT> OCT_HW_DEVICE_ID=<ID> python scripts/hw_sse_slow_consumer.py
```
**Erwartet** (dauert einige Minuten, liest 400-mal die Presets des Lautsprechers):
- `stream ended: True`
- `resync ok: True`

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T17 — Diagnose: Gerät prüfen

| | |
|---|---|
| **Was wurde geändert** | Neu: Auf der Seite **Diagnose** hat jede Gerätekarte die Schaltfläche **Gerät prüfen**. Sie liest nur (schreibt nichts, repariert nichts) und zeigt je Punkt Status, Auswirkung und nächsten Schritt: Erreichbarkeit, richtige Geräte-ID unter der Adresse, Firmware, genutzter OCT, Konto, Live-Verbindung, erfasste Quellen. |
| **Altes Verhalten** | Die Diagnose-Seite zeigte nur feste Angaben (IP, Firmware, letzter Kontakt), keine Bewertung. |

**Schritte (Oberfläche)**
1. Seite **Info → Diagnose**.
2. Bei der Karte des Testgeräts **Gerät prüfen**.

**Erwartet**
- Eine Liste mit Status-Abzeichen (Symbol **und** Text: OK, Warnung, Problem, Unbekannt), Probleme zuerst.
- Bei einem eingerichteten Testgerät, das auf diesen Test-OCT zeigt: alle Punkte **OK**.
- Zeigt das Testgerät auf einen anderen OCT: **Warnung — Der Lautsprecher nutzt eine andere OCT-Adresse**
  mit nächstem Schritt.
- Die Texte sind auf Deutsch (bei deutscher Sprache in OCT).

**Automatisch:** `tests/hardware/diagnosis.cy.ts`

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T18 — Diagnose: Bericht exportieren ohne persönliche Daten

| | |
|---|---|
| **Was wurde geändert** | Neu: **Bericht exportieren** lädt die Prüfung als Datei. IP-Adressen sind maskiert (`192.x.x.79`), Kontonummer und Geheimnisse entfernt, die Geräte-ID bis auf die letzten 4 Zeichen unkenntlich. Höchstens 64 KB. |
| **Altes Verhalten** | Gab es nicht. |
| **Vorher** | T17 |

**Schritte (Oberfläche)**
1. Nach **Gerät prüfen** auf **Bericht exportieren** klicken.
2. Die Datei `oct-device-diagnosis.json` mit einem Texteditor öffnen.

**Erwartet**
- Keine vollständige IP-Adresse, keine Kontonummer, keine vollständige Geräte-ID.
- Die Geräte-ID erscheint als `********XXXX`.

**Automatisch:** `tests/hardware/diagnosis.cy.ts`

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T19 — Diagnose bei ausgeschaltetem Lautsprecher meldet keinen Defekt

| | |
|---|---|
| **Was wurde geändert** | Antwortet der Lautsprecher nicht, meldet die Prüfung **Warnung** (nicht erreichbar) und **Unbekannt** für alles, was sich dann nicht prüfen lässt, aber nie **Problem**. |
| **Altes Verhalten** | Gab es nicht. |

**Schritte**
1. Lautsprecher vom Strom trennen.
2. Diagnose → **Gerät prüfen**.
3. Lautsprecher wieder einstecken, Lautstärke auf 1.

**Erwartet:** **Warnung — Der Lautsprecher antwortet gerade nicht**, mehrere **Unbekannt**, **kein** **Problem**.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T20 — Schnittstelle: Gerätefähigkeiten mit „unbekannt“ (technisch)

| | |
|---|---|
| **Was wurde geändert** | Die Antwort zu den Gerätefähigkeiten ist im API-Vertrag beschrieben. Fehlt bei älteren Daten die Quellenliste, steht `listed_sources: null` (= unbekannt, alle Tasten werden gezeigt). |
| **Altes Verhalten** | Die Antwort war im Vertrag nicht beschrieben (`schema: {}`). |

**Schritte (Terminal)**
```sh
curl -s <OCT>/api/devices/<ID>/capabilities
curl -s <OCT>/openapi.json | grep -o '"DeviceCapabilitiesResponse"' | head -1
```
**Erwartet:** Die erste Antwort enthält `"listed_sources"`; die zweite gibt `"DeviceCapabilitiesResponse"` aus.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4a. Testfälle Milestone 4 (Wiederherstellung)

### T21 — Saubere Wiederherstellung startet den Lautsprecher neu und wirkt

| | |
|---|---|
| **Was wurde geändert** | Nach der Wiederherstellung startet OCT den Lautsprecher über den Firmware-Befehl neu. Presets werden über die Schnittstelle des Lautsprechers geleert bzw. zurückgespielt, nicht mehr als Datei geschrieben. Eine Konfiguration aus einer Sicherung wird erst geprüft und dann ohne halbe Zwischenstände geschrieben. |
| **Altes Verhalten** | Kein Neustart: Die Änderungen wirkten erst beim nächsten Neustart, und die Firmware konnte ihre alten Presets aus dem Speicher wieder zurückschreiben. Die Konfiguration aus einer Sicherung wurde direkt an Ort und Stelle entpackt (halbe Datei = Boot-Schleife möglich). |
| **Vorher** | Kapitel 2 (Sicherung); das Testgerät ist auf den Test-OCT eingerichtet (z. B. nach T03–T06). |

**Schritte (Oberfläche)**
1. **Setup-Assistent** öffnen, **Wiederherstellungs-Assistent**, **Saubere Wiederherstellung**.
2. Warten auf **Alle Schritte erfolgreich abgeschlossen**, dann **Weiter**.

**Erwartet**
- Der Lautsprecher startet von selbst neu (Anzeigen gehen aus und wieder an).
- Danach (siehe T22) meldet er wieder die Bose-Adresse; seine Presets sind leer.

**Schritte (Terminal)**, nach dem Neustart:
```sh
curl -s http://<IP>:8090/info | grep -o "<margeURL>[^<]*"
python scripts/hw_speaker.py run "ls /mnt/nv | grep -c OverrideSdkPrivateCfg.xml$; grep -c OCT-START /etc/hosts; mount | grep ubi0:rootfs"
```
**Erwartet:** `https://streaming.bose.com`; zweimal `0`; die letzte Zeile enthält `(ro,`.

**Automatisch:** `tests/hardware-pw/restore-clean.spec.ts` (nur mit `CYPRESS_HW_RESTORE=1`, `CYPRESS_HW_REBOOT=1`, `OCT_HW_SPEAKER_IP`; sichert vorher, stellt danach wieder her und spielt die Presets zurück)

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T22 — Bestätigung erst nach dem beobachteten Neustart, letzte Wiederherstellung sichtbar

| | |
|---|---|
| **Was wurde geändert** | Der Schritt „Warte auf Gerät“ bestätigt die Wiederherstellung erst, wenn der Lautsprecher wirklich neu gestartet ist (kurz offline, dann wieder verbunden) und die Diagnose passt. Jeder Schritt wird gespeichert; die Auswahl des Wiederherstellungs-Assistenten zeigt die **letzte Wiederherstellung** mit Ergebnis. |
| **Altes Verhalten** | „Gerät ist wieder online“ erschien, sobald das Gerät in der Geräteliste stand, auch ohne Neustart. Nach dem Neuladen der Seite war nicht mehr zu sehen, wie die letzte Wiederherstellung ausging. |
| **Vorher** | T21 |

**Schritte (Oberfläche)**
1. Im Schritt **Warte auf Gerät** beobachten, ohne etwas zu klicken.
2. Danach die Seite neu laden, erneut **Wiederherstellungs-Assistent** öffnen.

**Erwartet**
- Zuerst **Warte auf den Neustart des Lautsprechers…**, dann **Der Lautsprecher startet neu…**, dann
  **Wiederherstellung bestätigt: … nutzt wieder die Bose-Adressen.**
- Nach dem Neuladen: **Letzte Wiederherstellung: bestätigt (<Datum, Uhrzeit>)**.
- Gegenprobe: **Jetzt prüfen** vor dem Neustart zeigt **Der Lautsprecher ist noch nicht neu gestartet**.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T23 — Anleitung zur Notfall-Wiederherstellung

| | |
|---|---|
| **Was wurde geändert** | Neue Seite **Notfall-Wiederherstellung** (Link auf der Seite **Diagnose** und in der Auswahl des Wiederherstellungs-Assistenten): erklärt das Notfall-Update vom USB-Stick für einen Lautsprecher, der nicht mehr startet. OCT führt dabei nichts aus. |
| **Altes Verhalten** | Gab es nicht. |

**Schritte (Oberfläche)**
1. **Info → Diagnose**, Link **Lautsprecher startet nicht mehr? Notfall-Wiederherstellung**.

**Erwartet**
- Hinweis, dass OCT den Vorgang nicht ausführt und keine Firmware bereitstellt.
- Erprobt nur auf SoundTouch 10; andere Modelle „nicht geprüft“.
- Zwei Varianten (Lautstärke minus + Preset 4 = Daten behalten; + Preset 1 = alles löschen) und der
  Hinweis, dass „Daten behalten“ eine fehlerhafte OCT-Konfiguration nicht behebt.
- Fünf Schritte, der Hinweis „nur Prüfsummen, keine Signatur“, am Ende ein Link zur Diagnose.
- Auf der Seite gibt es keine Schaltfläche, die etwas am Lautsprecher auslöst.

**Nicht auf echter Hardware ausführen:** Das Notfall-Update selbst nur auf einem ausdrücklich dafür
freigegebenen Gerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4b. Testfälle Milestone 5 (Gerätesteuerung)

### T24 — Lautstärke bleibt beim Start aus dem Standby

| | |
|---|---|
| **Was wurde geändert** | Startet OCT die Wiedergabe auf einem Lautsprecher im Standby (Preset-Taste in OCT, Sender abspielen), stellt OCT danach wieder die Lautstärke ein, die der Lautsprecher vorher hatte. |
| **Altes Verhalten** | Die Firmware setzt beim Aufwachen ihre Einschaltlautstärke (beim SoundTouch 10: 10). Sie blieb so, auch wenn vorher 1 eingestellt war. |
| **Automatisch** | `tests/hardware/wake-volume.cy.ts` |

**Schritte (Oberfläche)**
1. Lautstärke des Testgeräts auf 1 stellen, Lautsprecher in Standby schalten.
2. In OCT auf der Gerätekarte ein belegtes Preset antippen.
3. Die Lautstärkeanzeige in OCT und am Lautsprecher beobachten.

**Erwartet**
- Für etwa eine Sekunde kann die Lautstärke kurz höher sein (die Firmware lässt sich darin nicht
  aufhalten); danach steht sie wieder auf 1.
- Läuft der Lautsprecher schon, ändert OCT beim Preset-Wechsel nichts an der Lautstärke.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T25 — Ehrliche Antwort auf eine Taste

| | |
|---|---|
| **Was wurde geändert** | Die Schnittstelle für Tasten (`POST /api/devices/<ID>/key`) antwortet „Key … accepted by the speaker“. Der Lautsprecher bestätigt nur den Empfang, nicht, dass er etwas getan hat. |
| **Altes Verhalten** | Antwort „Key … pressed successfully“, auch wenn die Taste nichts bewirkte (z. B. Play/Pause im Standby). |
| **Automatisch** | `tests/hardware/wake-volume.cy.ts` (erster Test) |

**Schritte (technisch)**
1. Lautsprecher in Standby.
2. `curl -s -X POST "http://<OCT>/api/devices/<ID>/key?key=PLAY_PAUSE&state=both"`

**Erwartet**
- Antwort enthält „accepted by the speaker“.
- Der Lautsprecher bleibt im Standby.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T26 — Zone, die außerhalb von OCT aufgelöst wird, verschwindet sofort

| | |
|---|---|
| **Was wurde geändert** | Meldet ein Lautsprecher eine Änderung seiner Zone (z. B. weil die Bose-App ein Mitglied entfernt hat), gleicht OCT seine Zonen und Stereopaare sofort ab. Ein Lautsprecher, der in eine neue Zone wechselt, wird aus seiner alten Zone in OCT entfernt. Meldet der erreichbare Master gar keine Zone mehr, löst OCT die Zone sofort auf. |
| **Altes Verhalten** | OCT prüfte Zonen nur alle 15 Minuten; eine leere Zone wurde wie ein nicht erreichbarer Master behandelt und erst nach drei Prüfungen (bis zu 45 Minuten) entfernt. |
| **Vorher** | Zwei Lautsprecher, beide in OCT, beide im Standby. |
| **Automatisch** | `tests/hardware-pw/zone-event.spec.ts` |

**Schritte**
1. In OCT unter **Multiroom** eine Zone aus beiden Lautsprechern anlegen.
2. In der Bose-App (oder mit `removeZoneSlave` auf dem Master) das zweite Gerät aus der Zone nehmen.
3. Die Multiroom-Seite in OCT beobachten, ohne neu zu laden.

**Erwartet**
- Innerhalb weniger Sekunden ist die Zone in OCT verschwunden (gemessen: 1,2 s).
- Am Ende: Zone in OCT auflösen, Lautstärke 1, beide Lautsprecher in Standby.

**Wechsel in eine andere Zone (GAP-35), drei Lautsprecher A, B und C im Standby**
- **Altes Verhalten:** Beim Gruppieren aus dem Standby sprang die Lautstärke aller beteiligten
  Lautsprecher auf 10 und blieb dort.
- **Neues Verhalten:** OCT stellt auf jedem Lautsprecher, der im Standby war, seine vorherige
  Lautstärke wieder ein. Der Hauptlautsprecher startet beim Gruppieren weiterhin seine letzte
  Quelle; das macht die Firmware.
1. Auf allen drei Lautsprechern eine leise Lautstärke einstellen und merken, dann Standby.
2. In OCT eine Zone mit A als Hauptlautsprecher und C anlegen, danach eine mit B und C.
3. Erwartet: C steht nur noch in der Zone von B, A ist wieder allein, auch nach einer Minute.
4. Erwartet: Jeder Lautsprecher hat nach höchstens drei Sekunden wieder seine Lautstärke.
5. Am Ende: Zone auflösen, alle Lautsprecher in Standby.

**Stereopaar (GAP-34), auf echter Hardware grün (2026-12-06):** `tests/hardware-pw/stereo-pair-event.spec.ts`.
Ein Stereopaar meldet sich beim Server an, darum müssen **beide** Lautsprecher den Test-OCT
erreichen (Firewall-Regel für beide Adressen). Ablauf:
1. Beide Lautsprecher mit `wizard-pairing.spec.ts` und `CYPRESS_HW_STAY_PAIRED=1` einrichten, jeder
   mit eigenem `CYPRESS_HW_BACKUP_DIR` und seinem `OCT_HW_SPEAKER_IP`.
2. `stereo-pair-event.spec.ts` mit beiden Geräte-IDs, `CYPRESS_HW_STEREO=1` und beiden
   Sicherungsordnern (`CYPRESS_HW_BACKUP_DIR`, `CYPRESS_HW_OTHER_BACKUP_DIR`) starten.

**Erwartet:** OCT legt das Paar an; nach `/removeGroup` am Master ist es in OCT innerhalb weniger
Sekunden verschwunden (gemessen: 0,1 s). Danach stellt die Spec beide Lautsprecher aus ihren Sicherungen wieder her
(Neustart), Lautstärke 1, Standby.

**Nicht prüfbar:** das Umziehen eines Lautsprechers zwischen zwei Zonen (braucht drei
Lautsprecher); durch Unit-Tests abgedeckt.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T27 — Presets anderer Dienste bleiben unverändert

| | |
|---|---|
| **Was wurde geändert** | Presets und „Zuletzt gespielt“ von Quellen, die OCT nicht selbst abbildet (z. B. Spotify), gibt OCT beim Koppeln und bei jedem Abgleich unverändert an den Lautsprecher zurück. |
| **Altes Verhalten** | Solche Presets wurden in einen Radio-Eintrag umgeschrieben und funktionierten danach nicht mehr. |
| **Vorher** | Ein Spotify-Preset auf dem Lautsprecher (in der Bose- oder Spotify-App angelegt). |

**Schritte**
1. Lautsprecher mit OCT koppeln (T06) oder den Preset-Abgleich auslösen (T12).
2. Das Spotify-Preset am Lautsprecher antippen.

**Erwartet**
- Das Preset hat danach denselben Namen und spielt dieselbe Spotify-Quelle wie vorher.

**Automatisch:** `tests/hardware-pw/wizard-pairing.spec.ts` mit `CYPRESS_HW_NATIVE_SLOT=<Platz>`
vergleicht den Eintrag dieses Platzes vor und nach der Kopplung. Der Lautsprecher muss den Test-OCT
erreichen (vorübergehende Firewall-Regel). Auf echter Hardware lief er mit einem Preset im
Spotify-Format, das über die Geräte-API angelegt wurde, nicht mit einem Preset eines echten
Spotify-Kontos; ob ein echtes Spotify-Preset danach abspielt, ist damit nicht geprüft.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4c. Testfälle Milestone 7 (Marge-Kompatibilität)

### T28 — Support-Upload des Lautsprechers wird angenommen

| | |
|---|---|
| **Was wurde geändert** | Schickt der Lautsprecher seine Support-Daten an „Marge“ (bei OCT), antwortet OCT mit Erfolg und verwirft den Inhalt (er enthält Netzwerkdaten); im OCT-Log steht nur die Größe. Weitere Marge-Aufrufe, die OCT nicht bedient, bekommen eine klare Ablehnung (404) und eine Warnung im OCT-Log. Meldet der Lautsprecher, dass er ein gelöschtes „Zuletzt gespielt“ entfernt hat, entfernt OCT es auch; meldet er, dass er das Konto verlassen hat, behält OCT seine Daten. |
| **Altes Verhalten** | OCT antwortete 404; der Lautsprecher meldete „SendCustomerSupportMessageCB Failed with status = 404“. Unbediente Aufrufe hinterließen keine Spur. |
| **Vorher** | Lautsprecher mit OCT gekoppelt (T06). |

**Schritte (Terminal)**
```sh
curl http://<Lautsprecher-IP>:8090/pushCustomerSupportInfoToMarge
python scripts/hw_speaker.py run "logread | grep SendCustomerSupportMessageCB | tail -1"
```

**Erwartet**
- Die letzte Zeile enthält **Success with status = 200**.
- Im OCT-Log: „Customer support upload of … bytes discarded“, ohne den Inhalt.

**Automatisch:** `tests/hardware-pw/marge-compat.spec.ts` (mit `CYPRESS_HW_MARGE=1`; prüft auch, dass
`/oauth/…` an OCT eine JSON-Ablehnung statt der Weboberfläche bekommt).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T29 — Lautsprecher, den OCT nicht zuordnen kann, erscheint in der Diagnose

| | |
|---|---|
| **Was wurde geändert** | Fragt ein Lautsprecher seine Kontodaten ab und OCT kann ihn keinem gespeicherten Gerät zuordnen, zeigt die Diagnose dieses Lautsprechers ein Problem „OCT kann die Kontosynchronisierung dieses Lautsprechers nicht zuordnen“ mit der Zahl der Versuche. Sobald die Zuordnung wieder klappt, verschwindet der Eintrag. |
| **Altes Verhalten** | OCT antwortete still mit „nicht verfügbar“ (503); der Lautsprecher versuchte es endlos (nach 15 s, dann jede Minute), ohne dass es irgendwo sichtbar war. |
| **Vorher** | Nur mit einem Test-OCT: Konto des Lautsprechers in dessen Datenbank verfälschen (nur Fachleute; OCT dafür anhalten und die Datenbank **mit** ihren `-wal`/`-shm`-Dateien sichern und zurückspielen). |

**Schritte**
1. Lautsprecher neu starten.
2. Nach etwa zwei Minuten die Diagnose des Lautsprechers öffnen.

**Erwartet**
- Eintrag **OCT kann die Kontosynchronisierung dieses Lautsprechers nicht zuordnen** (Problem), mit Anzahl der Anfragen.
- Nach dem Zurückspielen der Datenbank und einem Neustart des Lautsprechers ist der Eintrag weg.

**Automatisch:** nur Unit-Tests (die Datenbank des Test-OCT zu verfälschen ist kein sicherer
automatischer Schritt).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4d. Testfälle Milestone 8 (Cloud-Antworten nach Firmware-Beleg)

### T30 — Radiosender mit HTTPS-Adresse spielen unverändert

| | |
|---|---|
| **Was wurde geändert** | OCT gibt die Adresse eines Radiosenders so weiter, wie sie ist. Eine `https://`-Adresse wird nicht mehr in `http://` umgeschrieben. |
| **Altes Verhalten** | Jede `https://`-Adresse wurde in `http://` umgeschrieben. Sender, die es nur über HTTPS gibt, spielten nicht (leere Anzeige). |
| **Vorher** | Lautsprecher mit OCT gekoppelt (T06); Lautstärke 1. |

**Schritte**
1. In OCT einen Radiosender mit `https://`-Adresse als Preset speichern (z. B. aus der Radiosuche).
2. Das Preset abspielen; sofort Lautstärke 1 prüfen.

**Erwartet**
- Der Sender spielt. Im OCT-Log steht bei „Custom stream“ die `https://`-Adresse unverändert.

**Automatisch:** `tests/hardware-pw/marge-compat.spec.ts` (Test „an HTTPS stream plays…“).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T31 — Neustart des Lautsprechers ohne Fehler bei OCT

| | |
|---|---|
| **Was wurde geändert** | Antworten, die der Lautsprecher nicht braucht, sind entfernt (`/v1/systems/…`, `/v1/blacklist`, `/streaming/stats/usage`, `/setMargeAccount`). Die Anfrage `streaming_token` bekommt eine leere Erfolgsantwort statt eines erfundenen JSON. Die Liste der Radiodienste nennt nur noch TuneIn und Internetradio mit den Angaben, die der Lautsprecher braucht. OCT schickt dem Lautsprecher beim Start auch den Namen, den es für ihn kennt. Die Suche erkennt zusätzlich Bose-Modelle mit der zweiten Kennung der Bose-App (nur mit einem solchen Modell prüfbar). |
| **Altes Verhalten** | Für den Lautsprecher gleich; OCT lieferte erfundene Inhalte, die die Firmware nie liest. |
| **Vorher** | Lautsprecher mit OCT gekoppelt (T06). |

**Schritte**
1. Lautsprecher neu starten (Stecker ziehen oder Assistent).
2. Nach zwei Minuten das OCT-Protokoll ansehen (Einstellungen → Protokoll herunterladen).
3. Leise einen TuneIn-Sender und einen anderen Internetradio-Sender starten.

**Erwartet**
- Keine Zeile „Unserved firmware call“, Presets und „Zuletzt gespielt“ unverändert.
- Der Lautsprecher heißt in OCT und in der Bose-App wie vor dem Neustart.
- Beide Sender spielen.

**Automatisch:** `tests/hardware-pw/marge-compat.spec.ts` (Tests „auth-server answer“ und „agree on its name“).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4e. Testfälle Milestone 9 (Lautsprecher finden)

### T32 — Bekannte Lautsprecher werden auch ohne Netzwerksuche aktualisiert

| | |
|---|---|
| **Was wurde geändert** | „Geräte suchen“ fragt jeden Lautsprecher, den OCT schon kennt, direkt unter seiner gespeicherten Adresse ab. Das klappt auch, wenn die Netzwerksuche nichts findet (Docker, VLAN, PC-Firewall). |
| **Altes Verhalten** | Nur Lautsprecher aus der Suche oder der Liste „manuelle IPs“ wurden aktualisiert; andere blieben mit altem Stand stehen. |
| **Vorher** | OCT kennt mindestens einen Lautsprecher, der **nicht** in den manuellen IPs steht. |

**Schritte**
1. Einstellungen → Geräte suchen.

**Erwartet**
- Alle bekannten Lautsprecher erscheinen als erreichbar; „zuletzt gesehen“ ist aktuell.

**Automatisch:** `tests/hardware-pw/discovery.spec.ts` (Test „re-probed at its address“).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T33 — Netzwerksuche auf PCs mit mehreren Netzwerkkarten

| | |
|---|---|
| **Was wurde geändert** | Die Suche läuft über die Netzwerkkarte des Heimnetzes (Einstellung `OCT_DISCOVERY_INTERFACE`, sonst die Adresse der Standardroute), von einem freien Port, mehrfach gesendet, nur nach Lautsprechern gefragt. |
| **Altes Verhalten** | Auf einem PC mit virtuellen Netzwerkkarten (WSL, Hyper-V, Docker) fand die Suche **keinen** Lautsprecher. |
| **Vorher** | OCT auf einem PC/Server mit mehreren Netzwerkkarten. |

**Schritte**
1. Einstellungen → Geräte suchen.

**Erwartet**
- Die Lautsprecher im Heimnetz werden gefunden.

**Automatisch:** `tests/hardware-pw/discovery.spec.ts` mit `CYPRESS_HW_MULTICAST=1` (nur in einem Netz, in dem ausschließlich freigegebene Lautsprecher stehen: OCT liest jeden, der antwortet).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T34 — Neuer oder umgezogener Lautsprecher erscheint von selbst

| | |
|---|---|
| **Was wurde geändert** | OCT hört auf die Ankündigungen der Lautsprecher (alle 30 s). Ein neuer Lautsprecher oder eine neue Adresse wird ohne „Geräte suchen“ übernommen. |
| **Altes Verhalten** | Erst eine manuelle Suche bemerkte neue Lautsprecher oder Adresswechsel. |
| **Vorher** | Einen Lautsprecher in OCT entfernen (oder seine Adresse im Router ändern). |

**Schritte**
1. Bis zu einer Minute warten, ohne etwas zu klicken.

**Erwartet**
- Der Lautsprecher steht wieder in der Liste (gemessen: 21 s).

**Automatisch:** wie T33 (Test „announcement“, opt-in).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4f. Testfälle Milestone 10 (Diagnose)

### T35 — Diagnose zeigt Netzwerk, Dienste, Fehler und eine fehlende Dienstadresse

| | |
|---|---|
| **Was wurde geändert** | „Gerät prüfen“ zeigt zusätzlich: die WLAN-Signalstärke, ob der Lautsprecher Internetradio als verfügbar meldet, den letzten vom Lautsprecher gemeldeten Fehler und – als Problem – eine leere oder ungültige Dienstadresse (Ursache von Neustart-Schleifen). |
| **Altes Verhalten** | Diese Punkte fehlten; eine leere Dienstadresse erschien als „andere OCT-Adresse“. |
| **Vorher** | Lautsprecher in OCT bekannt. |

**Schritte**
1. Diagnose → beim Lautsprecher **Gerät prüfen**.
2. **Bericht exportieren** und die Datei öffnen.

**Erwartet**
- Einträge „Die Netzwerkverbindung des Lautsprechers ist in Ordnung“ (oder „WLAN-Signal schwach“) und „Internetradio ist auf dem Lautsprecher verfügbar“.
- Im Export stehen weder WLAN-Name noch Adressen.
- Eine leere Dienstadresse bitte **nicht** absichtlich herstellen (sie löst die Neustart-Schleife aus); dieser Fall ist nur automatisch getestet.

**Automatisch:** `tests/hardware/diagnosis.cy.ts`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4g. Testfälle Milestone 11 (Sleep-Timer)

### T36 — Sleep-Timer schaltet Lautsprecher oder Zone leise aus

| | |
|---|---|
| **Was wurde geändert** | Neue Funktion in der Gerätekarte: **Sleep-Timer**. Man wählt 15, 30, 60 oder 90 Minuten aus der Liste oder tippt eine ganze Zahl von 1 bis 240. In der letzten Minute wird der Lautsprecher langsam leiser, dann geht er in Standby und bekommt seine vorherige Lautstärke zurück. Auf dem Master einer Zone gilt der Timer für die ganze Zone. Ein Neustart von OCT löscht laufende Timer. |
| **Altes Verhalten** | Keinen Timer (der Lautsprecher hat selbst keinen). |
| **Vorher** | Lautsprecher spielt, Lautstärke niedrig. |

**Schritte**
1. In der Gerätekarte bei „Sleep-Timer“ **2** eintippen und **Ausschalten in** drücken.
2. Die Restzeit beobachten; nach etwa einer Minute wird es leiser.
3. Danach einen Wert wie **300** oder **abc** eintippen.

**Erwartet**
- Nach 2 Minuten ist der Lautsprecher im Standby; beim nächsten Einschalten hat er wieder seine vorherige Lautstärke.
- **300** oder **abc** wird mit einem Hinweis abgelehnt, der Knopf bleibt gesperrt.
- Ist der Lautsprecher Mitglied einer Zone, ist das Feld gesperrt mit dem Hinweis auf den Master.

**Automatisch:** `tests/hardware-pw/sleep-timer.spec.ts` (Einzelgerät, Gerät im Standby, Zone). Hören: mit `HW_LISTEN=1` und `HW_MIC` (Mikrofon am Test-PC, ffmpeg nötig) prüft die Spec zusätzlich, ob der Lautsprecher nach dem Timer wirklich still ist; die Lautstärke wird dafür stufenweise über das vorher gemessene Raumrauschen angehoben.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4h. Testfälle Milestone 12 (Sicherung auf dem OCT-Server)

### T37 — Lautsprecher aus einer Server-Sicherung zurückholen

| | |
|---|---|
| **Was wurde geändert** | Neue Seite **Sicherungen** (Link auf der Diagnose- und der Notfall-Seite): pro Lautsprecher „Jetzt sichern“, Liste der Sicherungen (Zeit, Größe, Prüfsumme), „Wiederherstellen“ mit Rückfrage und „Löschen“. Die Sicherung liegt auf dem OCT-Server, nicht auf einem USB-Stick; sie enthält Anmeldedaten von Musikdiensten und lässt sich deshalb nicht herunterladen. Beim Wiederherstellen schreibt OCT zurück, was der Setup-Assistent geändert hat (Dienstadressen, hosts, Zeitserver), und startet den Lautsprecher neu; Presets und Konto auf dem Lautsprecher bleiben. |
| **Altes Verhalten** | Gesichert und wiederhergestellt wurde nur über einen USB-Stick am Lautsprecher. |
| **Vorher** | Lautsprecher in OCT bekannt und per SSH erreichbar (Setup-Schritt SSH). |

**Schritte**
1. Diagnose → **Sicherungen auf dem OCT-Server** → beim Lautsprecher **Jetzt sichern**.
2. Den Lautsprecher mit dem Setup-Assistenten einrichten (er zeigt danach auf OCT).
3. Auf der Seite **Sicherungen** bei der Sicherung aus Schritt 1 **Wiederherstellen** und bestätigen.

**Erwartet**
- Nach Schritt 1 steht eine Sicherung mit etwa 30–50 KB in der Liste.
- Nach Schritt 3 meldet die Seite „Wiederhergestellt“; der Lautsprecher startet neu und zeigt danach in der Diagnose wieder die Dienstadresse von vor Schritt 2.
- Presets bleiben unverändert.

**Automatisch:** `tests/hardware-pw/server-backup.spec.ts` (zwei Phasen, dazwischen `wizard-pairing.spec.ts`).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

## 4i. Testfall nach der Integration mit main

### T38 — Lautsprecher von einem anderen Server übernehmen, ohne Presets zu verlieren

| | |
|---|---|
| **Was wurde geändert** | Beim Setup-Schritt „Geräte-Setup abschließen“ liest OCT zuerst die Presets und die Medienserver des Lautsprechers ein, auch wenn er noch an einem anderen Server (oder der Bose-Cloud) hängt. Kann OCT sie nicht lesen, bricht der Schritt mit einem Hinweis ab und startet nichts neu. |
| **Altes Verhalten** | Ein Lautsprecher, der von einem anderen Server kam, verlor nach dem Neustart des Assistenten die Presets, die OCT noch nicht kannte (vor allem Musik von einem Medienserver). |
| **Vorher** | Lautsprecher mit Presets (auch Musik vom Medienserver), noch nicht mit diesem OCT eingerichtet. |

**Schritte**
1. Am Lautsprecher die Presets notieren (oder die Bose-App/Tasten ansehen).
2. Den Setup-Assistenten für diesen Lautsprecher vollständig durchlaufen.

**Erwartet**
- Nach dem Assistenten hat der Lautsprecher dieselben Presets auf denselben Plätzen.
- Musik-Presets vom Medienserver spielen wie vorher.

**Automatisch:** `tests/hardware-pw/wizard-pairing.spec.ts` mit einem Lautsprecher, der vorher an einem anderen Server hing; die Presets vorher/nachher vergleichen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T39 — „Spielt auf“ erst, wenn der Lautsprecher wirklich spielt

| | |
|---|---|
| **Was wurde geändert** | OCT zeigt den Wiedergabestatus nur noch so an, wie der Lautsprecher ihn live meldet, und gibt jeden Zwischenschritt („Puffert“) weiter. Die Anzeige „Spielt auf …“ erscheint erst, wenn der Lautsprecher nach dem Puffern meldet, dass er spielt. |
| **Altes Verhalten** | Beim erneuten Start eines Senders, der schon lief, und manchmal bei Musik vom Medienserver stand „Spielt auf …“ schon da, während der Lautsprecher noch lud oder kurz stoppte. |
| **Vorher** | Lautsprecher im Standby, Lautstärke 1. Ein Radiosender und ein Album auf dem Medienserver sind bekannt. |

**Schritte**
1. Gerätekarte → „Durchsuchen“ → TuneIn → einen Sender suchen und abspielen.
2. Auf die Anzeige unten im Fenster achten, bis der Sender zu hören ist.
3. Denselben Sender bei RadioBrowser suchen und abspielen, danach dieselbe Zeile noch einmal.
4. Unter DLNA ein Album öffnen, einen Titel abspielen, dann das ganze Album über die Ordnerzeile.
5. Am Ende die Gerätekarte in den Standby schalten.

**Erwartet**
- Bei jedem Start steht zuerst „Wird gestartet“. „Spielt auf …“ erscheint erst, wenn der Ton zu hören ist (bei Radio etwa 2 s nach dem Klick, bei Medienserver-Musik etwa 2,5 s), nie vorher.
- Die Karte zeigt beim Umschalten kurz den Ladezustand und dann „spielt“, ohne zwischendurch wieder auf den alten Stand zu springen.

**Automatisch:** `tests/hardware/play-now.cy.ts` (TuneIn, RadioBrowser, Neustart desselben Senders, DLNA-Titel und -Ordner).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T40 — Lautsprecher ohne Sprache wacht nicht mehr im Einrichtungsmodus auf

| | |
|---|---|
| **Was wurde geändert** | Ein Lautsprecher ohne eingestellte Sprache gilt für seine Firmware als „nicht eingerichtet“. OCT erkennt das jetzt in der Gerätediagnose („Die Sprache des Lautsprechers ist nicht eingestellt“) und kann die Sprache dort mit „Sprache einstellen“ setzen. Der Einrichtungsassistent setzt sie im Schritt „Abschließen“ automatisch. Eine bereits eingestellte Sprache ändert OCT nie. |
| **Altes Verhalten** | Nach dem Standby wachte so ein Lautsprecher im Einrichtungsmodus auf (Quelle SETUP) statt mit dem zuletzt gespielten Sender. OCT zeigte dazu keinen Hinweis. |
| **Vorher** | Ein Lautsprecher, dessen Sprache nicht eingestellt ist (z. B. nach einer Einrichtung ohne die Bose-App), im Standby, Lautstärke 1. |

**Schritte**
1. Info → Diagnose → beim Lautsprecher „Gerät prüfen“.
2. Beim Befund „Die Sprache des Lautsprechers ist nicht eingestellt“ auf „Sprache einstellen“ klicken und bestätigen.
3. Den Lautsprecher am Gerät ausschalten und wieder einschalten (Ein/Aus-Taste).
4. Auf die Gerätekarte schauen, danach die Lautstärke wieder auf 1 stellen und den Lautsprecher in den Standby schalten.

**Erwartet**
- Nach Schritt 2 steht „Sprache eingestellt …“, und die erneute Prüfung zeigt „Die Sprache des Lautsprechers ist eingestellt“.
- Nach Schritt 3 spielt der Lautsprecher wieder seine letzte Quelle; er zeigt nicht mehr den Einrichtungsmodus.
- Bei einem Lautsprecher mit eingestellter Sprache erscheint der Knopf gar nicht.

**Automatisch:** `tests/hardware/language-wake.cy.ts` (Ausgangszustand SETUP, Sprache setzen, Aufwachen ohne SETUP) und `tests/hardware/diagnosis.cy.ts`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T41 — DLNA-Preset zeigt „spielt“ erst, wenn der Lautsprecher wirklich spielt

| | |
|---|---|
| **Was wurde geändert** | Wird ein Preset mit Musik vom Medienserver (DLNA) aus dem Standby gestartet, bleibt die Preset-Zeile auf „startet“, bis der Lautsprecher den Titel wirklich spielt. |
| **Altes Verhalten** | Die Zeile sprang kurz zu früh auf „spielt“, noch bevor der Lautsprecher den Titel geladen hatte. |
| **Vorher** | Ein Lautsprecher im Standby, Lautstärke 1, mit einem DLNA-Preset (z. B. ein Album vom Medienserver). |

**Schritte**
1. Geräte → auf der Gerätekarte beim DLNA-Preset auf Abspielen klicken.
2. Die Preset-Zeile beobachten, bis Musik zu hören ist.
3. Danach den Lautsprecher in den Standby schalten.

**Erwartet**
- Die Zeile zeigt erst „startet“ und wechselt zu „spielt“, wenn die Musik einsetzt; dazwischen kein „pausiert“ oder leerer Zustand.

**Automatisch:** `tests/hardware/preset-start-steady.cy.ts` (aus dem Standby, mit einem DLNA-Preset).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T42 — Sleep-Timer läuft nach einem Neustart von OCT weiter

| | |
|---|---|
| **Was wurde geändert** | Ein laufender Sleep-Timer wird gespeichert und nach einem Neustart von OCT weitergeführt. War seine Zeit während des Neustarts schon abgelaufen, schaltet OCT den Lautsprecher nicht mehr nachträglich aus. |
| **Altes Verhalten** | Ein Neustart von OCT (Update, Stromausfall des Servers) löschte alle laufenden Sleep-Timer; der Lautsprecher spielte weiter. |
| **Vorher** | Ein Lautsprecher spielt bei Lautstärke 1. Wer OCT neu starten kann (z. B. den Container), hilft beim Test. |

**Schritte**
1. Geräte → auf der Gerätekarte den „Aus-Timer“ antippen, „…“ (Eigene Dauer) wählen, mit − auf 5 Minuten stellen und „Start“ tippen.
2. OCT neu starten lassen und die Seite neu laden.
3. Die Restzeit auf der Gerätekarte ansehen und bis zum Ende warten.

**Erwartet**
- Nach dem Neustart zeigt die Karte dieselbe Endzeit wie vorher.
- In der letzten Minute wird es leiser, dann geht der Lautsprecher in den Standby und hat danach wieder Lautstärke 1.

**Automatisch:** `tests/hardware-pw/sleep-timer-restart.spec.ts`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T43 — Wecker

| | |
|---|---|
| **Was wurde geändert** | Die Seite „Wecker“ ist neu gestaltet: ein Wecker ist eine Karte mit Uhrzeit, Tagen (Mo–So), Gerät, Sender (Preset), Dauer (15/30/60/90 Minuten oder unbegrenzt) und dem Schalter „Lautstärke langsam erhöhen“. Lautstärke und Einblendsekunden gibt es nicht mehr: der Lautsprecher behält die Lautstärke, die er im Standby hatte. Bestehende Wecker werden beim Update übernommen (mit Einblenden wird daraus „langsam erhöhen“). Ein Wecker klingelt jetzt in der Zeitzone des Browsers, in dem er gespeichert wurde, und die Seite zeigt jeden Wecker in der Zeit deines Browsers. |
| **Altes Verhalten** | Ein Wecker hatte eine Ziellautstärke und Einblendsekunden und lief ohne Ende. Er klingelte nach der Uhr des OCT-Servers: Läuft OCT in einem Container mit UTC, kam er in Deutschland ein bis zwei Stunden zu spät. |
| **Vorher** | Ein Lautsprecher im Standby, Lautstärke 1, mit einem Radio-Preset. |

**Schritte**
1. Wecker → „Wecker hinzufügen“.
2. Lautsprecher wählen, Uhrzeit zwei Minuten nach jetzt, keinen Tag, das Radio-Preset, Dauer „∞“, „Lautstärke langsam erhöhen“ aus. Speichern.
3. Warten, bis die Zeit erreicht ist.
4. Die Seite neu laden; danach den Wecker löschen (Bestätigung) und den Lautsprecher in den Standby schalten.
5. Zweiter Durchgang: Dauer 15 Minuten, „Lautstärke langsam erhöhen“ an, Standby-Lautstärke vorher auf 10 stellen; Tage so wählen, dass der Wecker heute noch klingelt.
6. Nur wenn es schon vor dem Update Wecker gab: den Hinweis an diesem Wecker lesen, ihn bearbeiten und ohne Änderung speichern.

**Erwartet**
- Oben steht deine Zeitzone, zum Beispiel „Europe/Berlin“.
- Ein Wecker von vor dem Update erscheint in deiner Zeit (aus 19:16 auf einem Server in UTC wird im Winter 20:16) und klingelt auch dann. Der Hinweis nennt die Zeitzone des Servers; nach dem Speichern ist er weg.
- Zur eingestellten Zeit geht der Lautsprecher an und spielt das Preset in der Lautstärke, die er im Standby hatte (Durchgang 1: 1).
- Durchgang 2: Es beginnt leise und wird bis Lautstärke 10 lauter; nach 15 Minuten geht der Lautsprecher in den Standby. Wurde er vorher von Hand ausgeschaltet, passiert nichts.
- Nach dem Neuladen steht beim Wecker „Zuletzt …: gespielt“; ein einmaliger Wecker steht danach auf aus.
- Ein Wecker auf einem leeren Preset zeigt „nichts gespielt (Preset leer?)“.
- Alle Tasten sind mindestens 44 px hoch; ausgewählte Tage und die gewählte Dauer sind auch ohne Farbe erkennbar (fett, Rahmen).

**Automatisch:** `tests/hardware-pw/alarm.spec.ts` (der Browser läuft dabei in der Zeitzone Tokio). Hören: mit `HW_LISTEN=1` und `HW_MIC` (Mikrofon am Test-PC, ffmpeg nötig) prüft die Spec zusätzlich, ob der Lautsprecher beim Wecken hörbar spielt; die Lautstärke wird dafür stufenweise über das vorher gemessene Raumrauschen angehoben. Die Dauer „danach aus“ und das langsame Erhöhen sind nur durch Unit-Tests abgedeckt und hier von Hand zu prüfen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T44 — Lautsprecher werden auch über mDNS gefunden

| | |
|---|---|
| **Was wurde geändert** | Die Gerätesuche fragt zusätzlich über mDNS (wie die Bose-App) und führt beide Ergebnisse über die Geräte-ID zusammen. |
| **Altes Verhalten** | Nur SSDP: Ging dort eine Antwort verloren, fehlte der Lautsprecher in der Suche. |
| **Vorher** | OCT läuft im selben Netz wie die Lautsprecher. |

**Schritte**
1. Einstellungen → Geräte suchen.
2. Die gefundenen Lautsprecher mit der Bose-App oder den Gerätekarten vergleichen.

**Erwartet**
- Jeder Lautsprecher erscheint genau einmal, mit seinem Namen und seiner Adresse.

**Automatisch:** `apps/backend/scripts/hw_mdns.py` (fragt nur und liest die Antworten; prüft den Testlautsprecher).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T45 — Ein-Timer: Lautsprecher einmal einschalten

| | |
|---|---|
| **Was wurde geändert** | Auf der Gerätekarte schaltet der „Ein-Timer“ einen Lautsprecher einmal ein (in 1, 2, 4 oder 8 Stunden oder zu einer Uhrzeit). OCT drückt Power nur, wenn der Lautsprecher im Standby ist, und stellt danach seine Standby-Lautstärke wieder ein. Der Timer bleibt nach einem Neustart von OCT erhalten; eine Zeit, die während des Neustarts verstrich, wird verworfen. Ein Ein-Timer auf einem Zonen-Mitglied weckt nur diesen Lautsprecher; die Zone wird nicht mit aufgeweckt. Täglich wiederkehrende Weckzeiten bleiben auf der Seite „Wecker“ („Täglich? Wecker einrichten“). |
| **Altes Verhalten** | Der Ein-Timer war ein Link auf die Wecker-Seite; es gab keinen Einmal-Timer. |
| **Vorher** | Ein Lautsprecher im Standby mit Lautstärke 7. |

**Schritte**
1. Geräte → „Ein-Timer“ antippen, „1h“ wählen. Die Pille zeigt jetzt die Uhrzeit.
2. Die Seite neu laden: die Pille zeigt dieselbe Uhrzeit. Pille antippen → „Löschen“: der Timer ist weg.
3. Erneut setzen (Uhrzeit-Symbol, mit + / − auf etwa 3 Minuten nach jetzt, „Start“) und warten.
4. Wiederholen mit eingeschaltetem Lautsprecher: Er bekommt keinen Power-Befehl und bleibt an.

**Erwartet**
- Der Ein-Timer lässt sich auch im Standby und bei einem Offline-Gerät bedienen.
- Zur Zeit geht der Lautsprecher aus dem Standby an und hat danach wieder Lautstärke 7; die Pille verschwindet.
- Ein bereits eingeschalteter Lautsprecher wird nicht ausgeschaltet.
- Auf einem Zonen-Mitglied geht nur dieses eine Gerät an; Master und andere Mitglieder bleiben unverändert.

**Automatisch:** `tests/hardware-pw/wake-timer.spec.ts`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T46 — Gerätekarte: Timer-Zeile und eine Tastenreihe

| | |
|---|---|
| **Was wurde geändert** | Unter dem Gerätenamen stehen die zwei Timer-Pillen „Aus-Timer“ und „Ein-Timer“ statt des Eingabefelds. Zurück, Play und Weiter stehen in einer Reihe; Shuffle und Wiederholen sitzen mittig darunter, jeweils unter der Lücke zwischen zwei Tasten (wie olympische Ringe), die Lautstärke direkt darunter. Die Timer hängen nicht vom Zustand des Lautsprechers ab; nur ein Zonen-Mitglied folgt dem Aus-Timer des Masters. Der Countdown beginnt sofort mit der gewählten Zeit, auch wenn die Uhren von Server und Browser verschieden gehen. |
| **Altes Verhalten** | Das Sleep-Timer-Formular belegte einen eigenen Block; Shuffle und Wiederholen standen in einer zweiten Reihe (zwischenzeitlich in einer Reihe mit den anderen drei). Der Countdown zeigte in der ersten Sekunde zu viel an, umso mehr, je länger die Seite schon offen war (zum Beispiel 414:00 statt 1:00). |
| **Vorher** | Ein Gerät im Standby und eines mit laufender Wiedergabe; ein Handy (Breite 320–390 px) und ein Desktop-Browser. |

**Schritte**
1. Die Gerätekarte auf dem Handy (320, 360 und 390 px Breite) und am Desktop ansehen; die Seite seitlich nicht scrollen.
2. Beim Gerät im Standby beide Pillen antippen.
3. Aus-Timer „30“ wählen; die Pille zeigt den Countdown; antippen → „+15“, dann „Beenden“.
4. Die Seite mindestens 2 Minuten offen lassen, ohne einen Timer zu stellen. Dann den Aus-Timer auf 1 Minute stellen und sofort auf die Pille schauen.

**Erwartet**
- Drei Tasten oben, Shuffle und Wiederholen darunter in den Lücken; kein seitliches Scrollen, alle Tasten mindestens 44 px groß mit Abstand zueinander.
- Beide Pillen sind im Standby bedienbar.
- Der Countdown läuft, „+15“ verlängert, „Beenden“ löscht den Timer.
- Der Countdown beginnt bei 1:00 und nie mit einer höheren Zeit.

**Automatisch:** keine (Unit-Tests `DeviceTimers`, `TimerPills`, `TransportKeys`, `Devices`).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T47 — Dropdown-Listen im runden App-Design

| | |
|---|---|
| **Was wurde geändert** | Die geöffnete Liste aller Auswahlfelder (Lautsprecher, Preset und Lautstärke-Anhebung im Wecker, Log-Level in den Einstellungen, Betriebssystem im USB-Assistenten) ist jetzt eine runde Karte wie das Sprachmenü: abgerundete Ecken, 44 px hohe Einträge, der gewählte Eintrag mit blauem Hintergrund und Haken. Das Feld selbst ist unverändert. |
| **Altes Verhalten** | Das Betriebssystem öffnete eine eckige, graue Liste im Stil von Windows. |
| **Vorher** | Chrome oder Edge ab Version 135 (andere Browser zeigen weiter ihre eigene Liste) und ein Handy. |

**Schritte**
1. Wecker → neuen Wecker anlegen; „Lautsprecher“ und „Preset“ öffnen.
2. Einstellungen → „Log-Level“ öffnen und einen anderen Eintrag wählen.
3. Einrichtung → Schritt „USB-Stick vorbereiten“ → „Betriebssystem“ öffnen.
4. In jeder Liste mit den Pfeiltasten wählen, mit Enter übernehmen, mit Esc schließen.

**Erwartet**
- Jede Liste ist eine runde, dunkle Karte; der gewählte Eintrag hat einen Haken und einen blauen Hintergrund.
- Pfeiltasten, Enter und Esc funktionieren; die Auswahl wird übernommen.
- Lange Listen (16 Lautsprecher) scrollen innerhalb der Karte und bleiben im Bildschirm.
- Auf dem Handy bleibt jeder Eintrag gut treffbar.

**Automatisch:** keine (Darstellung der Liste; Unit-Tests der Seiten prüfen die Auswahl weiter).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T48 — Medienserver in den Einstellungen: klare Schalter, Test-Ergebnis, Server ausblenden

| | |
|---|---|
| **Was wurde geändert** | Jeder Medienserver ist in den Einstellungen eine eigene Karte mit zwei beschrifteten Schaltern: „Bibliothekssuche“ (Zeile darunter: was das Suchfeld im Preset-Dialog jetzt tut) und „Im Quellendialog anzeigen“. Der lange Einleitungstext ist weg. „Erneut prüfen“ zeigt beim Testen nur einen Spinner im Knopf; erst danach erscheinen Titel, Album und Künstler, jeweils mit Haken oder Warnzeichen. Ein ausgeblendeter Server erscheint nicht mehr im Quellendialog; dort steht „Ausgeblendete Medienserver: N“ mit Link zu den Einstellungen. |
| **Altes Verhalten** | Der Schalter hieß nur „An/Aus“ und wurde durch einen Absatz über der Liste erklärt. Beim Testen zeigten Titel, Album und Künstler graue Punkte, nur „Titel“ hatte einen Spinner, danach sprangen alle auf das Ergebnis. Es gab keine Möglichkeit, einen Server aus dem Quellendialog zu entfernen, ohne ihn zu löschen. |
| **Vorher** | Mindestens zwei Medienserver im Netz, einer davon eine Fritzbox. |

**Schritte**
1. Einstellungen → „Medienserver (DLNA)“ ansehen; der Zweck jedes Schalters ist ohne weiteren Text klar.
2. Bei einem Server „Erneut prüfen“ antippen und die Anzeige beobachten.
3. Bei der Fritzbox „Im Quellendialog anzeigen“ ausschalten.
4. Gerätekarte → Preset belegen → Quelle „Medienserver“ öffnen: die Fritzbox fehlt, unten steht „Ausgeblendete Medienserver: 1“.
5. Den Link „In den Einstellungen anzeigen“ antippen, den Schalter wieder einschalten, den Quellendialog erneut öffnen.

**Erwartet**
- Jeder Schalter hat einen sichtbaren Namen und eine Zeile, die den aktuellen Zustand erklärt.
- Beim Testen läuft nur ein Spinner im Knopf („Wird geprüft …“); Titel, Album und Künstler erscheinen erst mit dem Ergebnis, alle mit Symbol, keine Punkte.
- Die ausgeblendete Fritzbox fehlt im Quellendialog, auch nach einem Neustart von OCT; nach dem Einschalten ist sie wieder da.
- Die Bibliothekssuche des Servers bleibt davon unberührt.

**Automatisch:** `tests/hardware-pw/dlna-hidden.spec.ts` (Einstellung bleibt nach dem Neuladen erhalten).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T49 — Wecker-Seite nach dem Regelwerk

| | |
|---|---|
| **Was wurde geändert** | Jeder Wecker hat einen benannten Schalter „Wecker aktiv“ mit einer Zeile, was er gerade bewirkt. „Löschen“ ist rot umrandet. Die Uhrzeit wählst du mit zwei Listen (Stunde, Minute) statt mit der Auswahl des Betriebssystems. Die Dauer-Tasten tragen die Einheit („30 min“). Wochentage und Dauer brechen auf dem Handy sauber um. Ohne Wecker erscheint ein Leerzustand mit „Wecker hinzufügen“. Schlägt das Laden fehl, gibt es „Erneut versuchen“. Der Einleitungstext ist auf eine Zeile gekürzt; die Bedingung „OCT muss laufen“ steht extra. |
| **Altes Verhalten** | Der Schalter hieß nur „Ein“. „Löschen“ sah aus wie „Bearbeiten“. Die Uhrzeit öffnete die System-Auswahl. Ohne Wecker stand nur ein Satz da. |
| **Vorher** | Ein Handy (Breite 375 px) und ein Desktop-Browser; ein Lautsprecher mit mindestens einem Preset. |

**Schritte**
1. Wecker öffnen, ohne Wecker: Leerzustand mit Knopf „Wecker hinzufügen“.
2. Wecker anlegen: Uhrzeit mit den zwei Listen wählen, Wochentage und Dauer antippen.
3. In der Liste den Schalter aus- und wieder einschalten; die Zeile unter dem Namen ändert sich.
4. „Löschen“ antippen: der Dialog fragt nach, der Fokus liegt auf „Abbrechen“.

**Erwartet**
- Der Schalter und die Zeile darunter erklären sich ohne weiteren Text.
- Die Uhrzeit lässt sich ohne System-Auswahl einstellen; gespeicherte Zeiten erscheinen unverändert (z. B. 06:45).
- Alle Wochentage und Dauer-Tasten sind mindestens 44 px groß mit Abstand und laufen nicht über den Rand.

**Automatisch:** `tests/hardware-pw/alarm.spec.ts` (nutzt die neuen Stunden- und Minuten-Listen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T50 — Gerätesuche mit einem Lautsprecher, der nicht antwortet

| | |
|---|---|
| **Was wurde geändert** | OCT liest alle gefundenen Lautsprecher gleichzeitig ein und wartet auf jeden höchstens 8 Sekunden. Während OCT auf einen Lautsprecher wartet, läuft alles andere weiter. |
| **Altes Verhalten** | Ein einziger Lautsprecher, der keine Verbindung annahm, hielt OCT 12 Sekunden lang an (auch Wecker und Timer). Die Suche brach danach mit „Fehler bei der Gerätesuche“ ab, und die übrigen Lautsprecher wurden nicht eingelesen. |
| **Vorher** | Mindestens zwei Lautsprecher sind in OCT bekannt. |

**Schritte**
1. Einen Lautsprecher vom Strom trennen.
2. Einstellungen → „Jetzt suchen“.
3. Während die Suche läuft, in einem zweiten Browser-Tab die Geräteseite öffnen und bei einem anderen Lautsprecher die Lautstärke ändern.
4. Den getrennten Lautsprecher wieder anschließen, eine Minute warten und noch einmal suchen.

**Erwartet**
- Die Suche endet nach höchstens etwa 15 Sekunden ohne „Fehler bei der Gerätesuche“; alle anderen Lautsprecher sind da.
- Die Geräteseite reagiert während der Suche ohne Wartezeit.
- Nach Schritt 4 wird auch der wieder angeschlossene Lautsprecher gefunden.

**Automatisch:** Unit-Tests mit einem nachgebildeten Lautsprecher, der nicht antwortet (`tests/unit/devices/test_sync_service.py`, `test_client_off_event_loop.py`). Kein Hardware-Test: Dieser Zustand lässt sich am Testgerät nicht gezielt herstellen.

---

### T51 — Restliche Seiten nach dem Regelwerk

| | |
|---|---|
| **Was wurde geändert** | Server-Backups: Löschen ist rot umrandet, jeder Eintrag zeigt Datum, Größe und Prüfsumme als kurze Liste, ohne Backups gibt es einen Leerzustand, schlägt das Laden fehl, erscheint „Erneut versuchen“ statt einer leeren Liste. Diagnose und Zonen bieten bei einem Ladefehler ebenfalls „Erneut versuchen“. „Entfernen“ in der Medienserver-Liste ist rot umrandet. Häkchen im Einrichtungsassistenten und in der Zonen-Auswahl sehen überall gleich aus (kein System-Häkchen mehr). Abstände zwischen Tasten sind mindestens 8 px; Farben, Radien und Schriftgrößen kommen aus den Design-Variablen. |
| **Altes Verhalten** | Löschen und Wiederherstellen sahen gleich aus. Ein Ladefehler zeigte „keine Backups“ bzw. nur eine Fehlermeldung ohne Knopf. Häkchen hatten das Aussehen des Betriebssystems. |
| **Vorher** | Handy (320–375 px) und Desktop; ein Lautsprecher, am besten mit mindestens einem Backup. |

**Schritte**
1. Einstellungen → Server-Backups: Liste prüfen; „Löschen“ ist rot umrandet, „Wiederherstellen“ nicht.
2. Server kurz stoppen und die Seite neu laden: Fehlermeldung mit „Erneut versuchen“; Server starten und antippen: Liste erscheint.
3. Das Gleiche bei Über → Diagnose und bei Zonen.
4. Einrichtungsassistent, Schritt „USB vorbereiten“ und „Hosts“: Häkchen antippen.
5. Navigationsleiste bei 320 px: nichts läuft über, Abstände zwischen den Einträgen sichtbar.

**Erwartet**
- Bei jedem Ladefehler gibt es einen Knopf „Erneut versuchen“, der die Daten nachlädt.
- Häkchen haben überall dieselbe Form und einen sichtbaren Fokusrahmen.
- Die Seiten sehen sonst unverändert aus (keine verschobenen Farben oder Größen).

**Automatisch:** Unit-Tests der Seiten; kein eigener Hardware-Test (keine neue Geräte-Funktion).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T52 — TuneIn-Sender behält Logo und Reiter

| | |
|---|---|
| **Was wurde geändert** | Ein TuneIn-Sender, den du in einem Preset speicherst, behält sein Logo und die Herkunft „TuneIn“, auch nachdem OCT die Presets vom Lautsprecher neu eingelesen hat (Seite öffnen, „Vom Gerät laden“). Zum Bearbeiten öffnet sich der TuneIn-Reiter mit dem Suchbegriff. Ein gleichnamiger Sender aus RadioBrowser in einem anderen Preset bleibt davon getrennt. |
| **Altes Verhalten** | Nach dem Neueinlesen zeigte das Preset nur das Initialenkürzel, und beim Bearbeiten öffnete sich „Stream-URL“ mit einer langen Adresse. |
| **Vorher** | Ein Lautsprecher; ein Preset mit einem TuneIn-Sender (z. B. „Exclusively ABBA“) und ein zweites mit demselben Namen aus RadioBrowser. |

**Schritte**
1. Preset 1 belegen: Reiter TuneIn, „Exclusively ABBA“ suchen, wählen, „Als Preset speichern“.
2. Preset 2 mit „Exclusively ABBA“ aus RadioBrowser belegen.
3. Seite neu laden und „Vom Gerät laden“ antippen.
4. Preset 1 bearbeiten (Stift).

**Erwartet**
- Preset 1 zeigt das Logo des Senders, nicht „EA“; Preset 2 behält sein eigenes Logo.
- Beim Bearbeiten von Preset 1 ist „TuneIn“ vorgewählt, die Suche ist vorbelegt; bei Preset 2 ist „RadioBrowser“ vorgewählt.
- Vorhandene, schon beschädigte Presets (Initialen, Stream-URL) werden dadurch nicht repariert: einmal neu speichern.

**Automatisch:** Unit-Tests des Preset-Imports (`tests/unit/presets/test_service.py`); kein neuer Hardware-Test.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T53 — Preset-Anzeige bleibt aktuell, auch bei zwei Sendern mit gleichem Namen

| | |
|---|---|
| **Was wurde geändert** | Die Seite bemerkt jetzt, wenn die Live-Verbindung zu OCT ohne Fehlermeldung abreißt (Standby, WLAN-Wechsel, Proxy), und baut sie nach höchstens etwa einer Minute selbst neu auf; beim Zurückkehren in den Tab oder wenn das Netz wieder da ist, sofort. Welches Preset „Läuft“, richtet sich nach dem tatsächlich gespielten Eintrag und nie nach dem Namen. Zwei Presets mit demselben Namen (TuneIn und RadioBrowser) behalten je ihr eigenes Logo. |
| **Altes Verhalten** | Nach einem Verbindungsabriss blieb „Startet…“ stehen, obwohl der Lautsprecher schon spielte. Ein zweites Preset wurde nicht als laufend erkannt; bei gleichem Namen leuchtete das erste. Das Logo des ersten gleichnamigen Presets erschien bei beiden. |
| **Vorher** | Ein Lautsprecher mit zwei Presets „Exclusively ABBA“ (eines TuneIn, eines RadioBrowser) in den Slots 1 und 2. |

**Schritte**
1. Geräteseite öffnen. Preset 1 antippen: „Startet…“ wechselt innerhalb weniger Sekunden zu „Läuft“.
2. Preset 2 antippen: Preset 1 verliert „Läuft“, Preset 2 zeigt „Startet…“ und dann „Läuft“, der Lautsprecher spielt den zweiten Sender.
3. Auf dem Rechner das WLAN für etwa 20 Sekunden ausschalten und wieder einschalten, danach Preset 1 antippen.
4. Den Tab eine Minute in den Hintergrund legen, zurückwechseln, Preset 2 antippen.

**Erwartet**
- Bei jedem Antippen folgt der Zustand dem Lautsprecher; „Startet…“ bleibt nicht hängen.
- Das Cover zeigt bei Preset 2 das Logo von Preset 2, nicht das von Preset 1.
- Nach Schritt 3 und 4 aktualisiert sich die Anzeige spätestens nach etwa einer Minute von selbst, ohne die Seite neu zu laden.

**Automatisch:** Unit-Tests der Live-Verbindung (`tests/unit/hooks/useDeviceEvents.test.ts`), der Slot-Zuordnung (`tests/unit/matchedPreset.test.ts`) und der Logo-Suche (`tests/unit/test_preset_lookup_same_name.py`); kein Hardware-Test.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T54 — Verbindungsabbruch: Hinweis, automatische Wiederverbindung, „Jetzt verbinden“

| | |
|---|---|
| **Was wurde geändert** | Reißt die Live-Verbindung zu OCT ab, erscheint oben ein gelber Hinweis „Verbindung zu OCT unterbrochen“. Der Browser verbindet sich dabei selbst immer wieder neu. Klappt das etwa 10 Sekunden lang nicht, wechselt der Hinweis zu „Keine Verbindung zu OCT“ und zeigt den Knopf „Jetzt verbinden“; die automatischen Versuche laufen weiter. Steht die Verbindung wieder, verschwindet der Hinweis. Schlägt ein Befehl fehl (Power, Play/Pause, Tasten), zeigt die Meldung „Erneut versuchen“. Nichts wird heimlich später nachgeholt. |
| **Altes Verhalten** | Ohne Verbindung zeigte die Seite alte Zustände („Startet…“ blieb stehen, ein Preset zeigte „Läuft“, obwohl der Lautsprecher etwas anderes spielte), ohne dass es jemand erfuhr. |
| **Vorher** | Ein Rechner mit Browser, auf dem OCT-Server und Lautsprecher laufen. |

**Schritte**
1. Geräteseite öffnen; es ist kein Hinweis zu sehen.
2. Den OCT-Server anhalten und die Seite offen lassen. (Der Schalter „Offline“ in den Browser-Entwicklerwerkzeugen trennt eine bereits offene Live-Verbindung nicht; dafür ist eine eigene Erkennung geplant.)
3. Etwa 10 Sekunden warten; beobachten, wann der Knopf „Jetzt verbinden“ erscheint.
4. Den Server wieder starten und „Jetzt verbinden“ antippen.
5. Mit gestopptem Server eine Taste (z. B. Play/Pause) antippen und die Meldung ansehen; sie verschwindet nach 5 Sekunden. Den Server wieder starten, warten, bis der gelbe Hinweis weg ist, und die Taste neu antippen.
6. Ohne die Seite neu zu laden den Server ein zweites Mal anhalten und wieder etwa 10 Sekunden warten.

**Erwartet**
- Der gelbe Hinweis erscheint nach etwa einer Sekunde ohne Knopf; der Knopf kommt erst, wenn die automatische Wiederverbindung etwa 10 Sekunden lang nicht geklappt hat.
- Nach „Jetzt verbinden“ (oder von selbst, sobald der Server wieder läuft) ist der Hinweis weg und die Seite zeigt den aktuellen Zustand.
- Ein fehlgeschlagener Befehl wird nicht von allein wiederholt, auch nicht nach dem Neustart des Servers. „Erneut versuchen“ in der Meldung sendet ihn genau einmal; nach einem Serverneustart ist die Meldung meist schon weg, dann die Taste neu antippen.
- Auch beim zweiten Abbruch erscheint „Jetzt verbinden“ nach etwa 10 Sekunden.

**Automatisch:** Unit-Tests (`tests/unit/hooks/useDeviceEvents.test.ts`, `tests/unit/components/ConnectionBanner.test.tsx`, `tests/unit/Devices.test.tsx`); `tests/hardware-pw/connection-banner.spec.ts` sperrt den Event-Stream im Browser und prüft Hinweis, Knopf und Erholung.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T55 — OCT nicht erreichbar oder Gerät offline: Hinweis auf jeder Seite, nichts lädt ewig

| | |
|---|---|
| **Was wurde geändert** | Die Seite merkt jetzt selbst, wenn OCT nicht antwortet: schon die erste fehlgeschlagene Anfrage (zum Beispiel beim Wechsel des Geräts) oder das Netz-Aus des Browsers lässt den gelben Hinweis erscheinen, auch wenn die Live-Verbindung noch offen wirkt. Ohne Netz heißt er „Dieses Gerät ist offline“, sonst „Verbindung zu OCT unterbrochen“. Die Seite prüft alle 3 Sekunden, ob OCT wieder antwortet; kommt es zurück, verschwindet der Hinweis und die Seite lädt ihre Daten von selbst neu. Nach etwa 10 Sekunden erscheint „Jetzt verbinden“. Dialoge und Seiten zeigen bei fehlender Verbindung sofort einen Fehler mit „Erneut versuchen“, statt endlos zu laden. |
| **Altes Verhalten** | Der Hinweis kam nur, wenn die Live-Verbindung abriss; war nur das Netz weg, zeigte zum Beispiel der DLNA-Reiter im Quellendialog ewig „Medienserver werden geladen“, während TuneIn und RadioBrowser sofort einen Fehler zeigten. |
| **Vorher** | Ein Rechner mit Browser, auf dem OCT-Server und Lautsprecher laufen. |

**Schritte**
1. Geräteseite öffnen, ein Preset-Feld antippen (Quellendialog), die Seite „Zonen“ und „Wecker“ einmal besuchen.
2. In den Browser-Entwicklerwerkzeugen unter „Netzwerk“ auf „Offline“ stellen.
3. Im Quellendialog den Reiter „DLNA“ antippen, danach die Seiten „Einstellungen“, „Diagnose“ und „Info“ öffnen.
4. „Offline“ wieder abschalten.
5. Alternativ den OCT-Server anhalten (Netz bleibt) und zwischen zwei Geräten wechseln; danach den Server wieder starten.

**Erwartet**
- Der gelbe Hinweis erscheint innerhalb von etwa zwei Sekunden („Dieses Gerät ist offline“ bei Schritt 2, „Verbindung zu OCT unterbrochen“ bei Schritt 5), auf jeder Seite.
- Der DLNA-Reiter und alle anderen Seiten zeigen innerhalb weniger Sekunden einen Fehler mit „Erneut versuchen“; nirgends dreht sich ein Ladekreis endlos.
- Nach Schritt 4 oder dem Neustart des Servers verschwindet der Hinweis von selbst (nach höchstens etwa drei Sekunden) und die Seite zeigt wieder aktuelle Daten.
- Antwortet OCT mit einem Fehler (zum Beispiel „Lautsprecher nicht erreichbar“), erscheint der Hinweis **nicht**, denn OCT selbst läuft.

**Automatisch:** Unit-Tests (`tests/unit/reachability.test.ts`, `tests/unit/queryClient.test.ts`); `tests/playwright/offline.spec.ts` (alle Seiten offline, toter Server, Erholung, Flattern, Quellendialog); `tests/hardware-pw/connection-banner.spec.ts` (offline gegen einen echten OCT-Server).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

---

### T56 — Preset-Bild bleibt, wenn man das Preset am Lautsprecher speichert

| | |
|---|---|
| **Was wurde geändert** | Speicherst du ein Preset am Lautsprecher selbst (Preset-Taste lange drücken), übernimmt OCT auch das Senderbild, das der Lautsprecher mitschickt. Liegt auf dem Platz vorher ein anderer Sender, zeigt OCT nicht mehr dessen Bild. |
| **Altes Verhalten** | OCT verwarf das Bild; nach dem nächsten Neustart fehlte es auch am Lautsprecher. Ein neuer Sender ohne eigenes Bild behielt das Bild des vorigen Senders. |
| **Vorher** | Ein Lautsprecher, der mit diesem OCT eingerichtet ist, und ein freier Preset-Platz. |

**Schritte**
1. Einen Sender mit Bild starten (zum Beispiel über „Durchsuchen“), ohne ihn als Preset zu speichern.
2. Am Lautsprecher die Taste des freien Platzes lange drücken, bis er bestätigt.
3. Die Geräteseite in OCT neu laden.
4. Den Lautsprecher vom Strom trennen, wieder anstecken, zwei Minuten warten und die Seite neu laden.

**Erwartet**
- Nach Schritt 3 zeigt der Platz den Sender mit seinem Bild.
- Nach Schritt 4 sind Sender und Bild unverändert.

**Automatisch:** Unit-Tests (`tests/unit/marge/test_speaker_write_routes.py`); `tests/hardware-pw/preset-art.spec.ts` (speichert ein Preset über die Schnittstelle des Lautsprechers, startet ihn einmal neu, leert den Platz wieder).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T57 — Einrichtungsassistent nennt, was OCT am Lautsprecher nicht ersetzt

| | |
|---|---|
| **Was wurde geändert** | Im Schritt „Hosts-Datei ändern“ des Einrichtungsassistenten steht ein kurzer Hinweis: OCT ersetzt weder den Sprachassistenten (Alexa) noch die Nutzungsstatistik des Lautsprechers, Alexa funktioniert nicht über OCT, und wer diese Verbindungen stoppen will, sperrt sie im Router. |
| **Altes Verhalten** | Der Assistent sagte nichts dazu; man konnte annehmen, dass nach der Einrichtung keine Verbindung zu Bose-Servern mehr besteht. |
| **Vorher** | OCT läuft, der Einrichtungsassistent ist erreichbar (kein Lautsprecher nötig, um den Text zu sehen). |

**Schritte**
1. Den Einrichtungsassistenten öffnen und bis zum Schritt „Hosts-Datei ändern“ gehen.
2. Den Hinweis unter dem Titel lesen.
3. Die Sprache auf Englisch umstellen und den Schritt noch einmal öffnen.

**Erwartet**
- Der Hinweis nennt Alexa und die Nutzungsstatistik, sagt, dass Alexa nicht über OCT funktioniert, und nennt den Router als Weg, die Verbindungen zu stoppen. Es kommen keine Servernamen vor.
- Er ist in jeder Sprache übersetzt zu sehen, nicht als Textschlüssel.

**Automatisch:** Unit-Test (`tests/unit/WizardSteps3to8.test.tsx`, „says which speaker functions OCT does not replace“); die Übersetzungen prüft `tests/unit/i18n.test.ts` auf Vollständigkeit.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T58 — Stereopaar spielt das Gewählte, auch wenn der rechte Lautsprecher führt

| | |
|---|---|
| **Was wurde geändert** | Ein Stereopaar hat immer einen führenden Lautsprecher, und die beiden tauschen diese Rolle von selbst. Preset, „Jetzt abspielen“, „Zuletzt gespielt“ und Wecker gehen jetzt an den Lautsprecher, der gerade führt. Die Lautstärke bleibt nach dem Start aus dem Standby auf beiden wie vorher. |
| **Altes Verhalten** | Führte der rechte Lautsprecher, spielte das Paar aus dem Standby das Preset, das der rechte auf demselben Platz hat, oder den zuletzt gespielten Titel. |
| **Vorher** | Zwei SoundTouch 10, beide mit diesem OCT eingerichtet. Auf Platz 2 liegt links ein anderer Sender als rechts. Lautstärke leise. |

**Schritte**
1. Unter „Stereopaare“ ein Paar aus den beiden Lautsprechern erstellen.
2. Am rechten Lautsprecher die AUX-Taste drücken. Damit führt er das Paar.
3. Das Paar in OCT ausschalten und 15 Sekunden warten.
4. In OCT Preset 2 des Paares antippen.
5. Wieder ausschalten, 15 Sekunden warten und über „Durchsuchen“ einen dritten Sender mit „Jetzt abspielen“ starten.
6. Wieder ausschalten und für das Paar einen Wecker mit Preset 2 stellen, der in zwei Minuten klingelt.
7. Das Paar wieder trennen.

**Erwartet**
- Schritt 4 und 6: beide Lautsprecher spielen den Sender, der links auf Platz 2 liegt, nicht den vom rechten.
- Schritt 5: beide spielen den dritten Sender.
- Die Lautstärke ist jedes Mal nach wenigen Sekunden wieder wie vor dem Ausschalten (beim Aufwachen kann sie kurz höher sein).

**Automatisch:** `tests/hardware-pw/stereo-pair-preset.spec.ts` (Preset, „Jetzt abspielen“, Wecker und Lautstärke; wählt AUX über die Schnittstelle des Lautsprechers); Unit-Tests für „Zuletzt gespielt“.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T59 — Zwei Sicherungen an einem Tag: keine überschreibt die andere

| | |
|---|---|
| **Was wurde geändert** | Die Sicherung im Einrichtungsassistenten trägt jetzt Datum und Uhrzeit (UTC) im Namen, zum Beispiel `soundtouch-<Gerät>-20261215-174500-rootfs.tar`. Eine vorhandene Datei wird nie überschrieben; gäbe es den Namen schon, bricht die Sicherung mit einer Meldung ab. Die Wiederherstellung zeigt jede Sicherung des Lautsprechers mit Datum und Uhrzeit zur Auswahl, ältere Sicherungen nur mit Datum. Die Zusammenfassung am Ende des Assistenten nennt den echten Ordner der Sicherung. |
| **Altes Verhalten** | Der Name trug nur das Datum. Eine zweite Sicherung am selben Tag ersetzte die erste, damit konnte der Originalzustand des Lautsprechers verloren gehen. Die Wiederherstellung bot nur die neueste Sicherung an. Die Zusammenfassung zeigte immer `USB:/oct-backup`. |
| **Vorher** | Ein Lautsprecher mit USB-Stick, den der Einrichtungsassistent erreicht. Auf dem Stick darf schon eine ältere Sicherung liegen. |

**Schritte**
1. Den Einrichtungsassistenten starten und bis zum Schritt „Backup erstellen“ gehen; das Backup anlegen.
2. Den Assistenten zu Ende führen und in der Zusammenfassung den „Backup-Speicherort“ lesen.
3. Den Assistenten am selben Tag noch einmal starten und wieder eine Sicherung anlegen.
4. Den Wiederherstellungsassistenten starten, „Aus Backup wiederherstellen“ wählen und warten, bis die Suche fertig ist.
5. In der Auswahl „Backup vom“ die ältere Sicherung wählen und die Dateiliste ansehen. Danach mit „Zurück“ abbrechen, ohne wiederherzustellen.

**Erwartet**
- Schritt 2: der Ordner ist der echte Ordner auf dem Stick (zum Beispiel `/media/sda1/oct-backup`), nicht `USB:/oct-backup`.
- Schritt 4: die Auswahl zeigt beide Sicherungen von heute mit Datum und Uhrzeit (neueste zuerst) und ältere Sicherungen nur mit Datum.
- Schritt 5: die Dateinamen in der Liste tragen die Uhrzeit der gewählten Sicherung; beide Sicherungen sind noch da.

**Automatisch:** Unit-Tests (`apps/backend/tests/unit/setup/test_backup_service.py` „TestBackupNamesWithTime“, `test_restore_service.py` „TestBackupSetsWithTime“, `apps/frontend/tests/unit/BackupScan.test.tsx`, `tests/unit/pages/SetupWizard.test.tsx` „backup path in the summary“). Ein Hardware-Test fehlt noch (keine Gerätefreigabe).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T60 — Bibliothekssuche: gefundene Ordner öffnen und zurück zu den Treffern

| | |
|---|---|
| **Was wurde geändert** | In den Treffern der Suche „Ganze Bibliothek“ öffnet ein Tipp auf den Namen eines Ordners diesen Ordner, wie in der normalen Liste; darin kann man weiter nach unten gehen. „Auswählen“ (oder „Abspielen“) neben dem Ordner bleibt. Über dem geöffneten Ordner steht „Zurück zu den Treffern“: es bringt Suchbegriff, Treffer und die Stelle in der Liste zurück, ohne neu zu suchen. „Nach oben“ führt in den echten übergeordneten Ordner. |
| **Altes Verhalten** | Ordner in den Treffern ließen sich nur als Ganzes auswählen, nicht öffnen. |
| **Vorher** | Ein Medienserver mit Suche (zum Beispiel Musik eines Interpreten in mehreren Ordnern). Im Preset-Dialog den Reiter „DLNA“ öffnen und den Medienserver wählen. |

**Schritte**
1. „Ganze Bibliothek“ wählen und den Namen eines Interpreten eingeben, der als Ordner und als Titel vorkommt.
2. In den Treffern etwas nach unten scrollen und auf den Namen eines Ordners tippen (nicht auf „Auswählen“).
3. Im geöffneten Ordner einen Unterordner öffnen.
4. „Zurück zu den Treffern“ antippen.
5. Einen Ordner in den Treffern über „Auswählen“ als Preset speichern.

**Erwartet**
- Schritt 2: die Treffer verschwinden sofort; der Ordner öffnet sich, der Pfad oben zeigt seine echten Elternordner, das Suchfeld ist leer.
- Schritt 3: der Unterordner öffnet sich wie gewohnt; „Zurück zu den Treffern“ bleibt sichtbar.
- Schritt 4: Suchbegriff und Treffer sind sofort wieder da, an derselben Stelle der Liste; es erscheint kein „Suche läuft“.
- Schritt 5: das Preset spielt den ganzen Ordner, wie bisher.

**Automatisch:** Unit-Tests (`apps/frontend/tests/unit/DlnaBrowser.test.tsx` „folders among the results“). Ein Hardware-Test fehlt noch; einige Medienserver geben Ordnern in Suchtreffern eigene Kennungen, ob diese sich öffnen lassen, ist an echten Servern zu prüfen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T61 — Einrichtungsassistent: „Zurück“ zeigt jeden Schritt so, wie man ihn verlassen hat

| | |
|---|---|
| **Was wurde geändert** | Jeder Schritt des Einrichtungsassistenten behält sein Ergebnis, wenn man mit „Zurück“ und „Weiter“ hin und her geht: Häkchen und Betriebssystem (USB), Prüfung und SSH-Wahl, Backup mit Dateien, eingegebene Adresse, Hosts-Optionen, Zeitserver, Neustart und Prüfung. Ein fertiger Schritt bietet seine Aktion noch einmal an: „Erneut prüfen“, „Weiteres Backup erstellen“, „Konfiguration erneut ändern“, „Hosts-Datei erneut ändern“, „NTP-Server erneut anwenden“, „Überprüfung erneut ausführen“. Solange eine Aktion läuft (auch während der Neustart-Wartezeit), ist „Zurück“ gesperrt. Wer Schritt 4, 5 oder 6 noch einmal ausführt, muss danach neu starten: Schritt 7 beginnt dann von vorn. Ein anderer Lautsprecher beginnt leer. Im Wiederherstellungsassistenten zeigt „Zurück“ von der Prüfung das fertige Ergebnis der Wiederherstellung, statt sie neu zu starten. |
| **Altes Verhalten** | Jeder Schritt vergaß beim Verlassen alles: nach „Zurück“ standen Häkchen, Prüfung, Backup und Eingaben wieder am Anfang, Weiter war oft gesperrt. Nach einem Erfolg verschwanden die Knöpfe für Backup, Hosts und Zeitserver. Im Wiederherstellungsassistenten startete „Zurück“ von der Prüfung die ganze Wiederherstellung noch einmal. |
| **Vorher** | Ein Lautsprecher mit USB-Stick, den der Einrichtungsassistent erreicht (wie bei T59). Für den letzten Teil eine Sicherung auf dem Stick. |

**Schritte**
1. Den Einrichtungsassistenten starten. In Schritt 1 alle Häkchen setzen und ein anderes Betriebssystem wählen, „Weiter“, dann „Zurück“.
2. In Schritt 2 „Jetzt prüfen“ und „SSH dauerhaft aktivieren“ wählen, „Weiter“, dann „Zurück“.
3. In Schritt 3 das Backup anlegen. Während es läuft, auf „Zurück“ achten. Danach „Weiter“ und „Zurück“, dann „Weiteres Backup erstellen“.
4. Schritt 4 bis 6 ausführen (in Schritt 4 die Adresse ändern), in Schritt 7 einrichten, neu starten und prüfen lassen.
5. Mit „Zurück“ bis Schritt 6 gehen und wieder vor bis Schritt 7.
6. Mit „Zurück“ bis Schritt 5 gehen, „Hosts-Datei erneut ändern“ drücken und vor bis Schritt 7 gehen.
7. Den Wiederherstellungsassistenten starten, „Aus Backup wiederherstellen“ wählen, die Wiederherstellung laufen lassen, „Weiter“ und auf der Prüfseite „Zurück“ drücken.

**Erwartet**
- Schritt 1: Häkchen und Betriebssystem sind noch gesetzt, „Weiter“ ist frei.
- Schritt 2: das Prüfergebnis („SSH verfügbar!“) und die Wahl stehen noch da, „Erneut prüfen“ ist da.
- Schritt 3: „Zurück“ ist gesperrt, solange das Backup läuft. Nach „Zurück“ stehen Ergebnis und Dateiliste noch da. „Weiteres Backup erstellen“ legt eine zweite Sicherung an; die erste bleibt auf dem Stick (siehe T59).
- Schritt 4: in Schritt 7 ist „Zurück“ während Einrichtung, Neustart-Wartezeit und Prüfung gesperrt.
- Schritt 5: Schritt 6 und 7 zeigen ihr Ergebnis; Schritt 7 startet nichts von selbst und bietet „Überprüfung erneut ausführen“.
- Schritt 6: Schritt 7 beginnt von vorn („Geräte-Setup abschließen“), weil ein neuer Neustart nötig ist.
- Schritt 7: die Seite zeigt das fertige Ergebnis der Wiederherstellung; sie startet nicht noch einmal (kein „Wiederherstellung läuft“).

**Automatisch:** Unit-Tests (`apps/frontend/tests/unit/WizardSteps3to8.test.tsx` „wizard steps keep their result when the user comes back“, `Step2USBPreparation.test.tsx`, `Step8Verification.test.tsx` „Going back and forth“, `RestoreExecution.test.tsx`, `tests/unit/pages/SetupWizard.test.tsx` „going back shows each step as it was left“). Ein Hardware-Test fehlt noch (keine Gerätefreigabe).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T62 — Einrichtungsassistent wartet auf den Lautsprecher statt 100 Sekunden

| | |
|---|---|
| **Was wurde geändert** | Nach „Gerät jetzt neu starten“ fragt Schritt 7 etwa alle 3 Sekunden bei OCT nach, ob der Lautsprecher antwortet. Weiter geht es erst, wenn er weg war und wieder antwortet (direkt nach dem Befehl antwortet er noch ein paar Sekunden). Wurde der Ausfall verpasst, zählt eine Antwort erst nach 100 Sekunden. Der Balken läuft anfangs schnell und dann immer langsamer, erreicht 100 % nie von selbst und springt auf 100 %, sobald der Lautsprecher antwortet. Darunter steht „Dauert meist etwa eine Minute.“, keine Restzeit. Nach 4 Minuten ohne Antwort erscheint eine Fehlermeldung mit „Erneut prüfen“. Ein Fehler von OCT selbst zählt nicht als „Lautsprecher weg“. Im Wiederherstellungsassistenten zählt jetzt auch ein Neustart, der schon vor „Weiter“ passiert ist. |
| **Altes Verhalten** | Der Schritt zählte immer 100 Sekunden herunter (große Sekundenzahl, linearer Balken) und fragte den Lautsprecher nie. Manche Lautsprecher waren schon nach einer Minute zurück, andere nach 100 Sekunden noch nicht. Der Wiederherstellungsassistent übersah einen Neustart, der vor „Weiter“ lag, und meldete dann „Ergebnis unbekannt“. |
| **Vorher** | Ein Lautsprecher, den der Einrichtungsassistent erreicht (wie bei T61), bis Schritt 7 eingerichtet. Für Schritt 4 zusätzlich eine Sicherung auf dem USB-Stick. |

**Schritte**
1. In Schritt 7 „Geräte-Setup abschließen“ und dann „Gerät jetzt neu starten“ drücken. Mit einer Uhr die Zeit bis „Neustart abgeschlossen“ messen und dabei den Balken beobachten.
2. Gleich danach „Vollständige Überprüfung starten“ drücken.
3. Den Einrichtungsassistenten noch einmal bis Schritt 7 durchlaufen. Nach „Gerät jetzt neu starten“ den Netzstecker des Lautsprechers ziehen und erst nach gut 4 Minuten wieder einstecken; etwa eine Minute warten und dann „Erneut prüfen“ drücken.
4. Den Wiederherstellungsassistenten mit „Aus Backup wiederherstellen“ starten. Wenn die Wiederherstellung fertig ist, etwa 2 Minuten warten und erst dann „Weiter“ drücken.

**Erwartet**
- Schritt 1: der Balken ist nach etwa 30 Sekunden gut halb voll und wird dann langsamer; es läuft keine Sekundenzahl. „Neustart abgeschlossen“ erscheint kurz nachdem der Lautsprecher wieder da ist (meist nach etwa einer Minute, nicht fest nach 100 Sekunden), der Balken steht dann voll.
- Schritt 2: die Überprüfung koppelt und prüft ohne Fehler („Alle Checks bestanden!“).
- Schritt 3: nach 4 Minuten erscheint „Der Lautsprecher antwortet seit 4 Minuten nicht …“ mit „Erneut prüfen“, „Zurück“ ist frei. Nach „Erneut prüfen“ (Lautsprecher wieder da) erscheint „Neustart abgeschlossen“.
- Schritt 4: die Prüfseite bestätigt die Wiederherstellung gleich („Wiederherstellung bestätigt“), statt bis zum Ablauf zu warten oder „Ergebnis unbekannt“ zu melden.

**Automatisch:** Unit-Tests (`apps/frontend/tests/unit/Step8Verification.test.tsx` „Waiting for the speaker after the restart“, `RestoreExecution.test.tsx` und `RestoreVerification.test.tsx` „plan W7“), Cypress-Mocks (`tests/e2e/support/wizardMocks.ts` `mockSpeakerRestart`). Hardware: `tests/hardware-pw/wizard-pairing.spec.ts` prüft, dass der Schritt den Ausfall gesehen hat und der Lautsprecher beim Weitergehen antwortet; grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T63 — Medienserver: eigene Meldungen für fehlende Dateien, stumme und verschwundene Server

| | |
|---|---|
| **Was wurde geändert** | Kann der Lautsprecher einen Titel vom Medienserver nicht spielen, nennt die Meldung auf der Geräteseite jetzt die Ursache: „Datei nicht auf dem Medienserver“ (Datei gelöscht oder verschoben), „Medienserver antwortet nicht“ (Server nimmt die Anfrage an, schickt aber keine Musik), „Datei kann nicht abgespielt werden“ (beschädigte Datei), außerdem „Lautsprecher beschäftigt“, „Wiedergabe stockt“ und „Stream-Adresse nicht nutzbar“. Schickt der Lautsprecher zu einem Tipp mehrere Fehler, zählt der erste. Neu: verschwindet der Medienserver während ein Titel läuft, erscheint nach etwa 20 Sekunden „Medienserver nicht mehr erreichbar“. Das normale Ende einer Liste bleibt still. |
| **Altes Verhalten** | Fehlende Datei, stummer Server und die übrigen neuen Fälle zeigten nur „Wiedergabe konnte nicht starten“; eine beschädigte Datei zeigte „Inhalt nicht unterstützt“. Verschwand der Server während der Wiedergabe, zeigte OCT gar nichts, wie am Ende einer Liste. |
| **Vorher** | Ein Test-Medienserver, der am Lautsprecher eingerichtet ist, mit drei kurzen Titeln (unter 5 Minuten): einer Datei, die man nach dem Einlesen löscht, einer abgeschnittenen MP3-Datei und einem normalen Titel. Die Geräteseite des Lautsprechers ist offen, Lautstärke niedrig. |

**Schritte**
1. Auf dem Server die erste Datei löschen (der Server darf die Liste nicht neu einlesen). In OCT diesen Titel über „Durchsuchen“ abspielen.
2. Die abgeschnittene MP3-Datei abspielen.
3. Den normalen Titel abspielen und nach etwa 20 Sekunden den Medienserver beenden (Programm schließen oder Netzwerkkabel ziehen). Etwa 30 Sekunden warten.
4. Den Server wieder starten, den normalen Titel abspielen und bis zum Ende laufen lassen (nur dieser eine Titel in der Liste).

**Erwartet**
- Schritt 1: nach wenigen Sekunden erscheint „Datei nicht auf dem Medienserver“ (nicht „Wiedergabe konnte nicht starten“).
- Schritt 2: es erscheint „Datei kann nicht abgespielt werden“ als gelber Hinweis.
- Schritt 3: die Musik hört auf; nach etwa 20 Sekunden erscheint „Medienserver nicht mehr erreichbar“ als rote Meldung.
- Schritt 4: am Ende des Titels erscheint keine Meldung.

**Automatisch:** Unit-Tests (`apps/backend/tests/unit/devices/test_state.py` „media server lost“, `websocket/test_parser.py`, `test_dlna_client.py`; `apps/frontend/tests/unit/SourceErrorAlert.test.tsx`, `tests/unit/hooks/useSourceError.test.ts`). Hardware: `tests/hardware-pw/media-server-errors.spec.ts` prüft gelöschte Datei und stummen Server; grün am 2026-12-16 auf dem Testgerät. Schritt 3 und 4 nur von Hand; ob der Lautsprecher die Position des Titels so meldet, wie OCT sie liest, ist am Gerät noch zu prüfen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T64 — Einrichtungsassistent: Zusammenfassung zeigt, was wirklich passiert ist

| | |
|---|---|
| **Was wurde geändert** | In Schritt 7 heißt die Zeile zu `Sources.xml` jetzt „Sources.xml geprüft: OCT legt sie nur an, wenn sie fehlt, und ändert eine vorhandene nie“ (konnte OCT sie nicht prüfen: „Sources.xml konnte nicht geprüft werden“). Die Zeile „SystemConfigurationDB.xml vorhanden“ entfällt, weil OCT die Datei in diesem Schritt weder prüft noch schreibt. In der Zusammenfassung am Ende steht „SSH dauerhaft aktiviert“ oder „SSH aktiviert, nicht dauerhaft“, je nach Wahl in Schritt 2, und „Vollständiges Backup erstellt“ nur, wenn das Backup in Schritt 3 gelungen ist. |
| **Altes Verhalten** | „Sources.xml vorhanden“ las sich, als hätte OCT die Datei geschrieben. „SystemConfigurationDB.xml vorhanden“, „SSH aktiviert“ und „Vollständiges Backup erstellt“ standen immer mit Häkchen da, auch ohne Prüfung, ohne dauerhaftes SSH oder bei übersprungenem Backup. |
| **Vorher** | Ein Lautsprecher, den der Einrichtungsassistent erreicht (wie bei T61). |

**Schritte**
1. Den Einrichtungsassistenten starten. In Schritt 2 „Nicht dauerhaft halten“ wählen, in Schritt 3 kein Backup anlegen und „Weiter“ drücken.
2. Schritte 4 bis 6 ausführen, in Schritt 7 „Geräte-Setup abschließen“ drücken und die Liste darunter lesen.
3. Neu starten, prüfen lassen und mit „Weiter“ zur Zusammenfassung gehen.
4. Den Assistenten noch einmal durchlaufen, diesmal „SSH dauerhaft aktivieren“ wählen und in Schritt 3 das Backup anlegen; wieder bis zur Zusammenfassung gehen.

**Erwartet**
- Schritt 2: die Liste zeigt „Sources.xml geprüft: OCT legt sie nur an, wenn sie fehlt, und ändert eine vorhandene nie“; eine Zeile zu `SystemConfigurationDB.xml` gibt es nicht.
- Schritt 3: die Zusammenfassung zeigt „SSH aktiviert, nicht dauerhaft“ und keine Zeile „Vollständiges Backup erstellt“; darunter steht der Hinweis „Kein Backup erstellt“.
- Schritt 4: die Zusammenfassung zeigt „SSH dauerhaft aktiviert“ und „Vollständiges Backup erstellt“.

**Automatisch:** Unit-Tests (`apps/frontend/tests/unit/Step8Verification.test.tsx` „plan W9“, `WizardSteps3to8.test.tsx` „summary shows what really happened“). Hardware: `tests/hardware-pw/wizard-pairing.spec.ts` prüft die Zeile zu `Sources.xml` und die Zusammenfassung (SSH nicht dauerhaft, kein Backup); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T65 — Wave: CD, DAB+, Radio und AUX der Konsole als eigene Quelle

| | |
|---|---|
| **Was wurde geändert** | Spielt die Konsole des Wave SoundTouch CD, DAB+, AM/FM oder ihren eigenen AUX-Eingang, meldet der Lautsprecher nur „eigene Quelle“ (`LOCAL`), ohne Sender und ohne Titel. OCT zeigt dann auf der Geräteseite, in der Gerätekarte unter „Multiroom“ und in einer Zone „Spielt eigene Quelle (CD, Radio oder AUX)“ mit einem Lautsprecher-Symbol statt eines Platzhalterbilds. Will man mit dem Wave als Hauptlautsprecher eine Zone bilden oder Lautsprecher hinzufügen, lehnt OCT das ab und meldet „Die eigene Quelle der Konsole kann nicht mit anderen Lautsprechern geteilt werden.“, weil am Gerät festgestellt wurde, dass bei den anderen Lautsprechern kein Ton ankommt. |
| **Altes Verhalten** | Die Geräteseite zeigte „Kein Sender“ und ein zufälliges Platzhalterbild, die Gerätekarte blieb leer. Die Zone ließ sich bilden; die anderen Lautsprecher meldeten dieselbe Quelle, blieben aber stumm. |
| **Vorher** | Ein Wave SoundTouch mit CD im Laufwerk und ein zweiter Lautsprecher, beide in OCT eingerichtet. Lautstärke niedrig. |

**Schritte**
1. Am Wave mit der Fernbedienung der Konsole die CD starten. In OCT die Geräteseite des Wave öffnen.
2. Nacheinander DAB+, FM und den AUX-Eingang der Konsole wählen und jeweils auf die Geräteseite schauen.
3. Wieder die CD starten. In OCT „Multiroom“ öffnen, den Wave und den zweiten Lautsprecher auswählen (der Wave ist Hauptlautsprecher, Stern) und „Zone erstellen“ drücken.
4. Am Wave eine Internetradio-Voreinstellung starten und Schritt 3 wiederholen; danach die Zone wieder auflösen.

**Erwartet**
- Schritt 1 und 2: oben auf der Karte steht „Spielt eigene Quelle (CD, Radio oder AUX)“, darunter kein Titel und kein Interpret, statt eines Bilds ein ruhiges Lautsprecher-Symbol.
- Schritt 3: in der Gerätekarte des Wave steht „Spielt eigene Quelle (CD, Radio oder AUX)“; nach „Zone erstellen“ erscheint die rote Meldung „Die eigene Quelle der Konsole kann nicht mit anderen Lautsprechern geteilt werden.“ und es entsteht keine Zone.
- Schritt 4: die Zone entsteht wie bisher, beide Lautsprecher spielen das Radio.

**Automatisch:** Unit-Tests (`apps/backend/tests/unit/zones/test_zone_service.py` „TestLocalSourceMaster“, `test_client_adapter_zones.py` „TestMasterListedAsOwnMember“, `websocket/test_parser.py`; `apps/frontend/tests/unit/NowPlaying.test.tsx` „Wave console source“, `DeviceNowPlaying.test.tsx`, `useZoneBuilder.test.ts`). Hardware: `tests/hardware-pw/wave-local-source.spec.ts` liest nur (Geräteseite zeigt den Text, während eine CD läuft); nicht gelaufen, braucht die Wave (Stand 2026-12-16). Schritt 3 und 4 nur von Hand.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T66 — Gerätekarte: „Zuletzt gespielt“ unter den Presets

| | |
|---|---|
| **Was wurde geändert** | Unter den sechs Presets steht jetzt der Abschnitt „Zuletzt gespielt“ mit dem, was dieser Lautsprecher über OCT gespielt hat (höchstens 50 Einträge, neueste oben). Jede Zeile zeigt Bild oder Quellen-Symbol, Namen und darunter Quelle in Worten und Zeit („Internetradio · vor 5 Min.“, „Mediathek · Gestern, 21:40“). Ein Tipp auf die Zeile spielt den Eintrag; der Eintrag, der gerade läuft, hat einen blauen Rahmen und „Läuft“ statt der Zeit. Bei Internetradio speichert der Knopf mit dem Disketten-Symbol am Zeilenende den Sender auf ein Preset. Zuerst stehen 10 Einträge da, „Mehr anzeigen“ zeigt 10 weitere; oben rechts steht „10 von 50“. |
| **Altes Verhalten** | Die Gerätekarte zeigte nichts Zuletzt-Gespieltes; nur die Play-Taste setzte den letzten Sender fort. |
| **Vorher** | Ein in OCT eingerichteter Lautsprecher mit mindestens zwei Internetradio-Presets und, wenn vorhanden, einem Medienserver-Preset. Lautstärke niedrig. |

**Schritte**
1. Auf der Geräteseite nacheinander zwei Internetradio-Presets und, falls vorhanden, ein Medienserver-Preset starten, jeweils ein paar Sekunden warten.
2. Unter den Presets zum Abschnitt „Zuletzt gespielt“ scrollen.
3. Auf den zweiten Eintrag der Liste tippen und warten, bis er spielt.
4. Beim Internetradio-Eintrag den Knopf mit dem Disketten-Symbol am Zeilenende drücken, ein freies Preset wählen.
5. Beim Medienserver-Eintrag (falls vorhanden) nach diesem Knopf schauen.
6. Bei einem Lautsprecher, der noch nie über OCT gespielt hat, den Abschnitt ansehen.

**Erwartet**
- Schritt 2: die gespielten Sender stehen dort, der zuletzt gestartete oben mit blauem Rahmen und „Läuft · Internetradio“; die anderen mit Quelle und Zeit. Oben rechts steht „2 von 50“ (bzw. die Anzahl), darunter der Hinweis, dass die letzten 50 Einträge bleiben.
- Schritt 3: der Lautsprecher spielt den Eintrag; danach steht er oben und trägt „Läuft“.
- Schritt 4: das gewählte Preset zeigt danach den Sender.
- Schritt 5: der Medienserver-Eintrag hat keinen Speichern-Knopf (ein Medienserver-Titel lässt sich von hier noch nicht als Preset speichern), Abspielen geht.
- Schritt 6: „Noch nichts gespielt.“ mit einem Satz, was hier erscheint, und ohne Knopf.

**Automatisch:** Backend `apps/backend/tests/unit/devices/test_play.py` (Liste und Abspielen eines Eintrags), Frontend `tests/unit/RecentsSection.test.tsx`, `tests/unit/formatPlayedAt.test.ts`, `tests/unit/api/devices.test.ts`. Hardware: `tests/hardware-pw/recently-played.spec.ts` (Liste sichtbar, Tipp spielt, Zeile zeigt „Läuft“); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T67 — Einschlaf-Timer: neuer Name, eigene Dauer minutengenau, letzte Minute sichtbar

| | |
|---|---|
| **Was wurde geändert** | Der „Aus-Timer“ heißt jetzt „Einschlaf-Timer“. Läuft er, steht im geöffneten Timer „Schläft in 29:51“ und der Knopf heißt „Abbrechen“ statt „Beenden“. Die eigene Dauer („…“) hat ein Zahlenfeld (1 bis 240 Minuten), das man direkt eintippen oder mit − und + um je 1 Minute ändern kann. In der letzten Minute bekommt der Timer einen gelben Rahmen, ein Lautsprecher-Symbol und „Leiser · 0:42“; darunter steht „Die Lautstärke sinkt. „Abbrechen“ stellt sie wieder her.“ Bei einer Gruppe steht darunter „Gilt für die ganze Gruppe (2 Lautsprecher).“ |
| **Altes Verhalten** | „Aus-Timer“, „Aus in …“ und „Beenden“; die eigene Dauer nur in 5-Minuten-Schritten und ohne Eingabefeld; die letzte Minute nur als Zusatz „– wird leiser“. |
| **Vorher** | Ein Lautsprecher, der gerade einen Sender spielt, Lautstärke niedrig. |

**Schritte**
1. Auf der Geräteseite „Einschlaf-Timer“ antippen, dann „…“.
2. Im Zahlenfeld „2“ eintippen, einmal + und einmal − drücken, „Start“ drücken.
3. Den Timer antippen, danach mit × schließen.
4. Warten, bis weniger als eine Minute übrig ist.
5. Den Timer antippen und „Abbrechen“ drücken.

**Erwartet**
- Schritt 1: das Feld zeigt eine Zahl, darunter „Zahl direkt eingeben oder mit − und + ändern (1 Minute).“
- Schritt 2: + und − ändern die Zahl um 1; nach „Start“ zeigt der Timer etwa 2:00 und zählt herunter.
- Schritt 3: „Schläft in 1:5x“, daneben „+15“ und „Abbrechen“.
- Schritt 4: gelber Rahmen, Lautsprecher-Symbol, „Leiser · 0:5x“, darunter der Satz zur sinkenden Lautstärke; der Lautsprecher wird leiser.
- Schritt 5: der Timer zeigt wieder „Einschlaf-Timer“, die Lautstärke ist wieder wie vorher, der Lautsprecher spielt weiter.

**Automatisch:** `apps/frontend/tests/unit/TimerPills.test.tsx`, `src/components/DeviceTimers.test.tsx`. Hardware: `tests/hardware-pw/sleep-timer-pills.spec.ts` (Schritte 1 bis 5 über die Oberfläche); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T68 — „Presets vom Lautsprecher laden“: Ergebnis direkt unter dem Knopf

| | |
|---|---|
| **Was wurde geändert** | Der Knopf „Vom Gerät laden“ oben rechts heißt jetzt „Presets vom Lautsprecher laden“ und steht mit Download-Symbol über der Preset-Liste; darunter sagt eine Zeile, dass ein Preset in OCT mit gleicher Nummer ersetzt wird. Während des Ladens zeigt der Knopf selbst einen Spinner und „Presets werden geladen …“. Das Ergebnis steht danach direkt unter dem Knopf statt in einer kurzen Einblendung: grün „Presets übernommen“, oder gelb „Gespeicherte Presets bleiben unverändert“ mit dem Grund (Lautsprecher zeigt auf einen anderen OCT-Server, oder er hat nicht geantwortet). Nur wenn er nicht geantwortet hat, gibt es „Erneut versuchen“. |
| **Altes Verhalten** | Kleiner Knopf „Vom Gerät laden“ neben dem Titel; das Ergebnis erschien nur als Einblendung unten, ein Fehler als rote Box über der Liste. |
| **Vorher** | Ein in OCT eingerichteter, eingeschalteter Lautsprecher, der diesen OCT nutzt. |

**Schritte**
1. Auf der Geräteseite „Presets vom Lautsprecher laden“ drücken.
2. Den Lautsprecher vom Strom trennen, eine Minute warten, den Knopf noch einmal drücken.
3. Den Lautsprecher wieder einstecken, warten, bis er im Netz ist, dann „Erneut versuchen“ drücken.

**Erwartet**
- Schritt 1: der Knopf zeigt kurz den Spinner und „Presets werden geladen …“, danach steht darunter „Presets übernommen“ mit dem Namen des Lautsprechers; die Preset-Liste zeigt die Tasten des Lautsprechers.
- Schritt 2: darunter steht gelb „Gespeicherte Presets bleiben unverändert“ und „… hat nicht geantwortet …“ mit „Erneut versuchen“; die Preset-Liste ist unverändert, keine rote Box.
- Schritt 3: wie Schritt 1.

**Automatisch:** `apps/frontend/tests/unit/Devices.test.tsx` („Preset Assignment Flow“), Cypress `tests/e2e/preset-sync-kept.cy.ts`. Hardware: `tests/hardware-pw/preset-import-gate.spec.ts` prüft den gelben Hinweis bei einem fremden Server; grün am 2026-12-16 auf dem Testgerät gegen eine lokale OCT ohne Docker; mit Docker noch nicht gelaufen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T69 — Wiedergabe-Meldung: „Fehler“ oder „Warnung“ und der Name des Lautsprechers

| | |
|---|---|
| **Was wurde geändert** | Die Meldung unter dem Player, wenn eine Wiedergabe scheitert, beginnt jetzt mit einem Schild „Fehler“ (rot, Kreuz) oder „Warnung“ (gelb, Dreieck) und dem Namen des Lautsprechers. „Fehler“ heißt: es spielt nichts, du musst etwas tun (Datei fehlt, Medienserver antwortet nicht, Format nicht unterstützt, beschädigte Datei, Quelle nicht verfügbar, unbekannter Fehler). „Warnung“ heißt: nichts ist kaputt, warten oder erneut versuchen hilft (Lautsprecher beschäftigt, Wiedergabe stockt, Ordner enthält nur Unterordner). Ein Screenreader liest einen Fehler sofort vor, eine Warnung höflich. |
| **Altes Verhalten** | Kein Schild und kein Name; ein nicht unterstütztes Format, eine beschädigte Datei und „Quelle nicht verfügbar“ waren gelb (Warnung). |
| **Vorher** | Ein eingerichteter Lautsprecher und ein Medienserver mit einer hochauflösenden FLAC-Datei (24 Bit/96 kHz) oder einem Titel, dessen Datei gelöscht wurde. |

**Schritte**
1. Über „Abspielen“ die FLAC-Datei (oder den gelöschten Titel) auf dem Lautsprecher starten.
2. Bis zu 30 Sekunden warten und die Meldung unter dem Player lesen.
3. Die Meldung mit × schließen.

**Erwartet**
- Schritt 2: rote Meldung, oben das Schild „Fehler“ mit Kreuz und daneben der Name des Lautsprechers, darunter der Grund in Fettschrift („Format nicht unterstützt“ bzw. „Datei nicht auf dem Medienserver“) und ein Satz, was zu tun ist.
- Schritt 3: die Meldung verschwindet.

**Automatisch:** `apps/frontend/tests/unit/SourceErrorAlert.test.tsx`, `tests/unit/Devices.test.tsx`, Cypress `tests/e2e/device-card.cy.ts`. Hardware: `tests/hardware-pw/media-server-errors.spec.ts` prüft zusätzlich „Fehler“ und den Namen; grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T71 — Medienserver-Liste: eine Karte je Server mit Adresse und Zustands-Schild

| | |
|---|---|
| **Was wurde geändert** | Im Dialog „Durchsuchen“ > DLNA ist jeder Medienserver eine eigene Karte: Symbol, Name, die Adresse in Schreibmaschinenschrift und rechts ein Schild mit Symbol und Wort: „Bereit“ (grün, Haken), „Nicht eingerichtet“ (grau, ohne Symbol), „Nicht verfügbar“ (rot, Kreuz) oder „Ausstehend“ (gelb, Uhr). Unter „Nicht verfügbar“ steht „Prüfe, ob der Server eingeschaltet und erreichbar ist.“ und unter der Liste der Knopf „Erneut suchen“. Unter „Ausstehend“ steht der Satz, dass der Server verfügbar wird, sobald der Lautsprecher wieder erreichbar ist, und „Einrichten“ bleibt bedienbar. Der Dialog „Entfernen“ zeigt den Satz, dass der Server von allen Lautsprechern entfernt wird, und – wenn Presets ihn noch nutzen – die Plätze in einem gelb umrandeten Hinweis. |
| **Altes Verhalten** | Eine schmale Zeile je Server: Name und Zustand als Text, ohne Adresse und ohne Symbol; „Ausstehend“ war der lange Satz selbst; beim Entfernen mit Presets ersetzte der Hinweis auf die Plätze den Satz über die Folgen. |
| **Vorher** | Ein Lautsprecher mit mindestens einem Medienserver im Netzwerk; für die Zustände „Nicht verfügbar“ und „Nicht eingerichtet“ ein Server, der ausgeschaltet bzw. noch nicht eingerichtet ist. |

**Schritte**
1. Auf der Geräteseite „Durchsuchen“ öffnen und „DLNA“ wählen.
2. Warten, bis „Weitere Medienserver werden gesucht …“ verschwunden ist, und die Karten ansehen.
3. Einen Server ausschalten, „Erneut suchen“ drücken.
4. Bei einem eingerichteten Server „Entfernen“ drücken, dann „Abbrechen“.

**Erwartet**
- Schritt 2: jede Karte zeigt Name, Adresse und ein Schild mit Symbol und Wort (außer „Nicht eingerichtet“, das nur ein Wort trägt); „Öffnen“ bzw. „Einrichten“ ist der kräftige Knopf, „Entfernen“ der rot umrandete.
- Schritt 3: der ausgeschaltete Server zeigt „Nicht verfügbar“ mit dem Satz „Prüfe, ob der Server eingeschaltet und erreichbar ist.“; „Erneut suchen“ steht unter der Liste und startet die Suche neu.
- Schritt 4: der Dialog „… entfernen?“ nennt die Folgen (von allen Lautsprechern entfernt, Presets bleiben), der Fokus liegt auf „Abbrechen“.

**Automatisch:** `apps/frontend/tests/unit/DlnaServerList.test.tsx`, `tests/unit/DlnaRemoveDialog.test.tsx`, Cypress `tests/e2e/dlna-server-list.cy.ts`. Hardware: `tests/hardware-pw/dlna-servers-cards.spec.ts` (nur lesend); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T72 — Medienserver-Browser: nicht abspielbare Titel, Zähler, Weg zurück zur Suche

> **Teilweise überholt durch T134:** Hi-Res-FLAC-Titel sind nur noch gekennzeichnet, nicht mehr gesperrt: „Auswählen“/„Abspielen“ bleiben bedienbar, die Zeile ist nicht mehr gedämpft, das Schild ist gelber Text ohne Rahmen. Die übrigen Schritte gelten weiter.

| | |
|---|---|
| **Was wurde geändert** | (1) Ein Titel, den der Lautsprecher nicht abspielen kann (hochauflösendes FLAC), steht gedämpft in der Liste, trägt das gelbe Schild „Auf dem Lautsprecher nicht abspielbar“ mit Warndreieck, sein Knopf „Auswählen“/„Abspielen“ ist ausgegraut, und unter der Liste erklärt ein gelb umrandeter Hinweis die Grenze (FLAC nur in 8 oder 16 Bit Stereo bis 48 kHz). (2) Hat ein Ordner mehr als eine Seite, steht unter der Liste „50 von 128 Einträgen geladen“. (3) Die Trefferzahl der Suche ist sichtbar: „Treffer für „blue“: 12“. (4) Wurde ein Ordner aus den Suchergebnissen geöffnet, stehen oben zwei Knöpfe nebeneinander: „Suchergebnisse“ (Lupe, blau umrandet) und „Eine Ebene hoch“ (Pfeil nach oben); der Zurück-Pfeil im Pfad entfällt dann. Beim Zurückkehren trägt der zuletzt geöffnete Ordner „Zuletzt geöffnet“ mit Uhr-Symbol und einen Rahmen. Ordnerzeilen in den Treffern haben am Ende einen Pfeil „>“. |
| **Altes Verhalten** | (1) Der Knopf war bedienbar; ein Klick zeigte erst danach den Hinweis, dass der Titel nicht gespeichert wird; das Schild war nur ein grauer Text. (2) Kein Zähler. (3) Die Trefferzahl wurde nur vorgelesen. (4) Ein einziger Knopf „Zurück zu den Treffern“ und der Pfeil im Pfad; kein Marker am zuletzt geöffneten Ordner. |
| **Vorher** | Ein eingerichteter Lautsprecher, ein Medienserver mit Bibliothekssuche und einer FLAC-Datei mit 24 Bit/96 kHz; ein Ordner mit mehr als 50 Einträgen. |

**Schritte**
1. „Durchsuchen“ > „DLNA“ > den Server öffnen, den Ordner mit der FLAC-Datei öffnen.
2. Den Ordner mit mehr als 50 Einträgen öffnen und ganz nach unten blättern.
3. „Ganze Bibliothek“ wählen und nach einem Wort suchen, das auch Ordner trifft.
4. Einen Ordner aus den Treffern öffnen. Dann „Eine Ebene hoch“, danach „Suchergebnisse“ drücken.

**Erwartet**
- Schritt 1: die FLAC-Zeile ist gedämpft, trägt das Schild mit Warndreieck, „Auswählen“ ist ausgegraut; unter der Liste steht der gelbe Hinweis mit dem Satz zu 8/16 Bit und 48 kHz. Andere Titel bleiben bedienbar.
- Schritt 2: unter dem Knopf „Mehr laden“ (oder nach dem Nachladen) steht „N von M Einträgen geladen“; die Zahl wächst mit dem Nachladen.
- Schritt 3: über den Treffern steht „Treffer für „…“: N“.
- Schritt 4: im geöffneten Ordner sind „Suchergebnisse“ und „Eine Ebene hoch“ gleich hoch (mindestens 44 px) nebeneinander. „Eine Ebene hoch“ zeigt alle Einträge des Elternordners; „Suchergebnisse“ bleibt dabei stehen. „Suchergebnisse“ bringt dieselbe Trefferliste mit demselben Suchwort und an derselben Stelle zurück, ohne neue Suche; der zuletzt geöffnete Ordner trägt „Zuletzt geöffnet“.

**Automatisch:** `apps/frontend/tests/unit/DlnaBrowser.test.tsx`, `tests/unit/DlnaPane.test.tsx`, Cypress `tests/e2e/dlna-preset.cy.ts`. Hardware: `tests/hardware-pw/dlna-browser-redesign.spec.ts` (nur lesend, deckt Schritt 2 bis 4 ab); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T73 — Ladefehler: ein Satz, ein Symbol, „Erneut versuchen“

| | |
|---|---|
| **Was wurde geändert** | Schlägt das Laden von Wecker, Diagnose, Server-Sicherungen oder Zonen fehl, erscheint immer dieselbe Karte: ein rotes Symbol, ein Satz, was fehlgeschlagen ist und dass die gespeicherten Daten unverändert sind („Die Wecker konnten nicht geladen werden. Gespeicherte Wecker sind unverändert.“), und der Knopf „Erneut versuchen“. |
| **Altes Verhalten** | Die Seiten zeigten den rohen Fehlertext des Servers (z. B. „Server unreachable“) und unterschiedlich gestaltete Fehlerblöcke; die Zonen hatten eine Überschrift „Error loading“ plus Rohtext. |
| **Vorher** | OCT läuft, mindestens ein Lautsprecher bekannt. Zum Auslösen des Fehlers OCT kurz anhalten und die Seite neu laden (oder im Browser die Netzwerkverbindung kappen). |

**Schritte**
1. OCT anhalten, dann „Wecker“ im Menü öffnen (Seite neu laden).
2. Dasselbe mit „Diagnose“, „Server-Sicherungen“ (Einstellungen > Wiederherstellung) und „Multi-Room“.
3. OCT wieder starten und „Erneut versuchen“ drücken.

**Erwartet**
- Schritt 1 und 2: je eine Karte mit rotem Symbol, einem Satz („… konnten nicht geladen werden. … unverändert.“) und dem Knopf „Erneut versuchen“; kein englischer oder technischer Fehlertext; nirgends eine leere Liste („Noch kein Wecker“, „Noch keine Sicherung“).
- Schritt 3: die Daten erscheinen, die Karte verschwindet.

**Automatisch:** `apps/frontend/tests/unit/components/LoadError.test.tsx`, `src/pages/Alarms.test.tsx`, `Diagnostics.test.tsx`, `ServerBackups.test.tsx`, `tests/unit/MultiRoom.test.tsx`. Hardware: `tests/hardware-pw/load-error.spec.ts` (nur lesend); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T74 — Wecker-Seite: Einmalig/Wochentage, Löschen im Editor, Datum des einmaligen Weckers

| | |
|---|---|
| **Was wurde geändert** | (1) „Neuer Wecker“ steht neben dem Seitentitel; der Hinweis „Wecker klingeln nur, solange OCT läuft.“ steht am Seitenende. Neben der Zeitzone-Zeile ist eine Uhr. (2) Im Editor (Überschrift „Neuer Wecker“ / „Wecker bearbeiten“) wählst du unter „Wiederholen“ zwischen „Einmalig“ und „Wochentage“. Bei „Wochentage“ erscheinen sieben runde Tasten Mo–So (gefüllt = gewählt), vorbelegt Mo–Fr; ohne Tag ist Speichern gesperrt („Wähle mindestens einen Wochentag.“). Bei „Einmalig“ stehen keine Tage da, sondern eine Zeile: „Klingelt einmal, am Do., 16.12. um 07:15. Danach schaltet sich der Wecker aus.“ (3) Die Dauer „unbegrenzt“ heißt „Ohne“ (vorgelesen: „Ohne Dauer, bis zum Ausschalten“). (4) „Wecker löschen“ (rot umrandet) steht am Ende des Editors, nicht mehr auf der Karte; der Dialog nennt den Wecker („Wecker 06:30 löschen?“, „Mo, Di, Mi, Do, Fr, Preset 1 · Radio Paradise auf Schlafzimmer. Der Wecker klingelt danach nicht mehr.“), der Knopf heißt „Wecker löschen“, der Fokus liegt auf „Abbrechen“. (5) Die Karte zeigt einen einmaligen Wecker als Schild „Einmalig · Do., 16.12.“, nennt immer die Lautstärke („Lautstärke langsam erhöhen“ oder „Sofort mit Lautstärke des Lautsprechers“) und zeigt den Lautsprecher mit Symbol. Der Leerzustand hat eine Glocke. |
| **Altes Verhalten** | Der Knopf stand unter dem Text, sieben Kästchen-Tasten ohne Auswahl „Einmalig“ (kein Tag = einmalig, unsichtbar), „∞“ für die Dauer, „Löschen“ auf jeder Karte, ein allgemeiner Löschtext. |
| **Vorher** | Ein eingerichteter Lautsprecher mit Presets; Handy (375 px) und Desktop. |

**Schritte**
1. „Wecker“ öffnen. „Neuer Wecker“ drücken; „Einmalig“ ist gewählt. Uhrzeit ändern und die Zeile lesen.
2. „Wochentage“ drücken, einen Tag abwählen; alle Tage abwählen.
3. Als Wochentag-Wecker für heute plus 12 Stunden speichern; danach einen einmaligen Wecker anlegen.
4. Den Wecker mit „Bearbeiten“ öffnen, „Wecker löschen“ drücken, im Dialog „Abbrechen“, dann erneut löschen und bestätigen.

**Erwartet**
- Schritt 1: die Zeile nennt den heutigen Tag, wenn die Uhrzeit noch vor dir liegt, sonst den morgigen; die Tage fehlen.
- Schritt 2: Mo–Fr sind gefüllt; ohne Tag erscheint der Satz in Rot, „Speichern“ ist grau. Die Tasten sind mindestens 44 px groß, vier und drei Tasten auf dem Handy.
- Schritt 3: der einmalige Wecker trägt das Schild mit Datum, der andere die Tage; beide nennen Lautstärke und Lautsprecher.
- Schritt 4: kein „Löschen“ auf der Karte; der Dialog nennt Zeit, Tage, Preset und Lautsprecher; der Wecker verschwindet erst nach der Bestätigung; keine Meldung (ruhig).

**Automatisch:** `apps/frontend/src/pages/Alarms.test.tsx`. Hardware: `tests/hardware-pw/alarm-editor.spec.ts` (schreibt nur einen Wecker auf OCT und löscht ihn wieder); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T75 — Geräteprüfung: Bewertung mit Wort, Auswirkung, nächster Schritt, „nur lesen“

| | |
|---|---|
| **Was wurde geändert** | (1) „Gerät prüfen“ ist der Hauptknopf der Prüfung (44 px). Darunter steht mit Lupe: „Die Prüfung liest nur und ändert nichts am Lautsprecher. Sie repariert nichts von selbst.“ (2) Jeder Befund ist eine Karte mit Symbol, Thema (z. B. „Dienst-Adresse“), Titel und einem Schild mit Wort: „In Ordnung“, „Hinweis“, „Problem“ oder „Unbekannt“; Rand und Symbol folgen der Bewertung. (3) Auswirkung und nächster Schritt stehen als zwei Zeilen mit fettem Stichwort („**Auswirkung** · …“). (4) Befunde „In Ordnung“ sind eine einzige Zeile: fettes Thema, eine Tatsache. (5) Unter den Knöpfen steht „Geprüft vor 2 Minuten · Der Bericht enthält keine IP-Adressen, Seriennummern oder Konto-IDs.“ |
| **Altes Verhalten** | Das Schild hieß „OK“ und „Warnung“, kein Thema, kein Symbol vor dem Befund, „Auswirkung:“ mit Doppelpunkt, Prüfzeit als Datum und Uhrzeit, kein Hinweis auf „nur lesen“ und auf den geschwärzten Bericht. |
| **Vorher** | Ein Lautsprecher, bei dem mindestens ein Befund „Hinweis“ oder „Problem“ ist (z. B. Sprache nicht eingestellt); danach auch einer ohne Auffälligkeit. |

**Schritte**
1. „Diagnose“ (Über OpenCloudTouch) öffnen. Die Zeile „nur lesen“ lesen.
2. Beim Lautsprecher „Gerät prüfen“ drücken; während der Prüfung steht auf dem Knopf „Prüfe …“ mit Spinner.
3. Die Liste lesen: Reihenfolge Problem, Hinweis, Unbekannt, In Ordnung.
4. Bei „Sprache nicht eingestellt“ „Sprache einstellen“ drücken und „Abbrechen“ wählen.

**Erwartet**
- Schritt 1: die Zeile mit Lupe ist da, bevor geprüft wird.
- Schritt 3: jeder Befund trägt ein Symbol und ein Schild mit einem Wort; Befunde mit Hinweis oder Problem zeigen „Auswirkung“ und „Nächster Schritt“; „In Ordnung“ ist eine Zeile ohne diese beiden. Ein nicht lesbarer Befund sagt „Nicht bekannt.“ und „Erneut prüfen, sobald der Lautsprecher erreichbar ist.“ Über der Liste steht „Geprüft vor … · Der Bericht enthält keine IP-Adressen, Seriennummern oder Konto-IDs.“; „Bericht exportieren“ erscheint nach der Prüfung.
- Schritt 4: der Dialog nennt die Wirkung und dass eine eingestellte Sprache nie geändert wird; „Abbrechen“ ändert nichts am Lautsprecher.

**Automatisch:** `apps/frontend/tests/unit/DeviceDiagnosis.test.tsx`, `src/pages/Diagnostics.test.tsx`. Hardware: `tests/hardware-pw/diagnosis-findings.spec.ts` (nur lesend); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T76 — Server-Sicherungen: fünf behalten, Datum mit Uhrzeit, kein Download, Bestätigungen

| | |
|---|---|
| **Was wurde geändert** | (1) Unter „Jetzt sichern“ (Hauptknopf mit Diskettensymbol) steht „OCT behält die neuesten 5 Sicherungen pro Lautsprecher.“; ist die Liste voll, kommt „Die Liste ist voll: Beim Sichern wird die älteste gelöscht.“ dazu. Bei voller Liste fragt ein Dialog „Neue Sicherung anlegen?“ und nennt die älteste („… Die älteste wird dabei gelöscht: 28.11.2026, 12:30“); der Knopf heißt „Sichern und älteste löschen“. (2) Jede Zeile zeigt Datum mit Uhrzeit, Größe und den Anfang der Prüfsumme; die neueste trägt das Schild „Neueste“. Die Liste ist nach Datum sortiert. (3) „Löschen“ ist ein roter Papierkorb-Knopf mit dem Namen „Sicherung <Datum> löschen“. (4) Ein dauerhafter Hinweis mit Schloss „Kein Download“ erklärt, warum es keinen Download gibt. (5) Der Dialog zum Wiederherstellen nennt die gewählte Sicherung („11.12.2026, 08:14 · Küche“), das Risiko steht in einem gelb umrandeten Kasten („… startet neu (etwa 2 Minuten)“), der rote Knopf heißt „Wiederherstellen“, der Fokus liegt auf „Abbrechen“; das Löschen nennt ebenfalls Datum und Lautsprecher. (6) Während des Sicherns dreht sich ein Spinner im Knopf („Sichere Küche …“). (7) Ohne Sicherung: Diskettensymbol, „Noch keine Sicherung.“ und der einzige Knopf „Jetzt sichern“. Ergebnisse stehen als Kasten mit Haken oder Kreuz. |
| **Altes Verhalten** | Zeitangabe wie vom Browser, „Löschen“ als Textknopf, der Hinweis zu den Anmeldungen stand als Satz unter dem Knopf, kein Hinweis auf die Grenze von fünf, Bestätigungen ohne Datum, Ergebnis nur als Text. |
| **Vorher** | Ein eingerichteter Lautsprecher; für Schritt 2 fünf Sicherungen (fünfmal „Jetzt sichern“). |

**Schritte**
1. Einstellungen > Wiederherstellung > „Server-Sicherungen“ öffnen. Ohne Sicherung: den Leerzustand ansehen.
2. „Jetzt sichern“ drücken; auf den Spinner im Knopf achten.
3. Das bis fünf Sicherungen wiederholen, danach „Jetzt sichern“ drücken und im Dialog „Abbrechen“ wählen.
4. Bei einer Sicherung „Wiederherstellen“ drücken und „Abbrechen“ wählen (nicht bestätigen). Dann den Papierkorb drücken und „Abbrechen“ wählen.

**Erwartet**
- Schritt 1: Leerzustand mit Symbol, Satz und dem einen Knopf; der Hinweis „Kein Download“ steht dauerhaft unter der Liste.
- Schritt 2: „Sichere … “ nur im Knopf, danach Kasten „Sicherung erstellt.“ mit Haken; die Zeile erscheint oben mit „Neueste“.
- Schritt 3: bei fünf Einträgen steht die Zeile „Die Liste ist voll …“; der Dialog nennt das Datum der ältesten; „Abbrechen“ ändert nichts, nur „Sichern und älteste löschen“ legt an und entfernt die älteste.
- Schritt 4: der Dialog nennt Datum und Lautsprecher, das Risiko steht gelb umrandet, der Fokus liegt auf „Abbrechen“; nichts geschieht ohne Bestätigung. Alle Knöpfe sind mindestens 44 px hoch.

**Nicht Teil dieses Eintrags:** die Anzeige „Küche ist wieder da“ erst nach dem beobachteten Neustart, der Fortschrittsbalken und „Erneut prüfen“ nach vier Minuten; das Wiederherstellen meldet weiter „Wiederhergestellt; der Lautsprecher startet neu.“ (siehe T37).

**Automatisch:** `apps/frontend/src/pages/ServerBackups.test.tsx`. Hardware: `tests/hardware-pw/server-backup-list.spec.ts` (nur lesend: öffnet und bricht den Wiederherstellen-Dialog ab); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T77 — Notfall-Anleitung: Hinweis zuerst, zwei Varianten als Karten, Risiken als Warnkasten

| | |
|---|---|
| **Was wurde geändert** | (1) Direkt nach dem Einleitungssatz steht ein blauer Hinweis mit „i“-Symbol: „OCT führt diesen Vorgang nicht aus und stellt keine Firmware bereit. Alle Schritte machen Sie selbst am Lautsprecher.“ (vorher gelb mit Warndreieck). (2) „Zwei Varianten“ sind zwei gleich große Karten nebeneinander (auf dem Handy untereinander): „Daten behalten: Lautstärke minus + Preset 4“ und „Alles löschen: Lautstärke minus + Preset 1“; die zweite hat einen roten Rand und einen Papierkorb. (3) Die Schritte tragen runde Nummern, jede Zeile mindestens 44 px hoch. (4) „Risiken“ ist ein gelb umrandeter Kasten mit Warndreieck nach den Schritten, nicht mehr eine eigene Karte. (5) „Diagnose öffnen“ ist ein blauer Knopf, der einzige Handlungsknopf; der Link zu den Server-Sicherungen steht ganz unten. |
| **Altes Verhalten** | Gelber Hinweis, die Varianten als zwei Überschriften mit Text in einer Karte, Schritte als einfache nummerierte Liste, Risiken als Karte, „Diagnose öffnen“ als Textlink. |
| **Vorher** | Ein Browser, kein Lautsprecher nötig. |

**Schritte**
1. Auf „Diagnose“ den ruhigen Link „Lautsprecher startet nicht mehr? Notfall-Wiederherstellung“ öffnen.
2. Von oben nach unten lesen: Hinweis, Wann das passt, Welche Lautsprecher, Was Sie brauchen, Zwei Varianten, Schritte, Risiken, Danach.
3. Bei 375 px Breite wiederholen.
4. „Diagnose öffnen“ drücken.

**Erwartet**
- Schritt 2: der blaue Hinweis ist das Erste nach dem Einleitungssatz; „Alles löschen“ ist als einzige Karte rot umrandet; fünf nummerierte Schritte; der gelbe Risikokasten nennt „Nicht vom Strom trennen, solange die Anzeigen wechseln“.
- Schritt 3: die Karten stehen untereinander, nichts läuft über den Rand, „Diagnose öffnen“ ist mindestens 44 px hoch.
- Schritt 4: die Diagnose-Seite öffnet sich; die Anleitung hat keinen Lautsprecher angesprochen.

**Nicht Teil dieses Eintrags:** der geführte Ablauf („Schritt 3 von 5“, „Erledigt, weiter“, Risiko vor dem Schritt). Die Vorlage nennt dafür weder den Einstieg noch die Texte der anderen Schritte; die Seite bleibt die statische Übersicht.

**Automatisch:** `apps/frontend/tests/unit/EmergencyRecovery.test.tsx`, Cypress `tests/e2e/responsive.cy.ts` (320 bis 1280 px, jetzt auch Wecker, Server-Sicherungen und diese Seite). Hardware: `tests/hardware-pw/emergency-guide.spec.ts` (nur lesend, statische Seite); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T78 — Einrichtungsassistent: Fortschrittsstreifen, Wahlzeilen und Grund für gesperrtes „Zurück“

| | |
|---|---|
| **Was wurde geändert** | (1) Der Fortschritt ist ein Streifen aus Segmenten oben in der Karte (erledigte Segmente blau) mit der Ansage „Schritt 4 von 8“ (beim Wiederherstellen „… von 5“); die Kreise mit Nummern und der „Schritt n“-Hinweis über dem Titel entfallen. (2) Die Karte ist auf dem Computer 560 px breit. (3) Beim Wiederherstellen sind „Saubere Wiederherstellung“ und „Aus Backup wiederherstellen“ zwei Wahlzeilen mit Kreis links (56 px hoch); die saubere ist vorgewählt, erst „Weiter“ startet. (4) Prüfung nach dem Wiederherstellen, Ergebnis unklar: Überschrift „Ergebnis nicht bestätigt“, Knopf „Erneut prüfen“ und „Gerät ist zurück, ich kann es sehen“ als zweite Wahl; der Balken beim Warten zeigt keinen Fortschritt mehr, sondern läuft nur gleichmäßig. (5) Ist „Zurück“ gesperrt, steht der Grund mit Schloss-Symbol darunter. (6) Die Sprache, die nicht gesetzt werden konnte, hat ein Warndreieck statt eines roten Kreuzes. |
| **Altes Verhalten** | Zahlenkreise mit Linien, Karte über die ganze Seitenbreite; zwei große Karten, die beim Antippen sofort losliefen; beim unklaren Ergebnis nur „Gerät ist zurück …“ als Hauptknopf; der Balken füllte sich nach der Uhr bis zu den 4 Minuten; „Zurück“ war ohne Begründung grau. |
| **Vorher** | Test-OCT mit einem Lautsprecher; kein Lautsprecher wird verändert, wenn Sie nur bis zur Wahl gehen. |

**Schritte**
1. Auf dem Computer „Einrichtung“ → „Wiederherstellen“ öffnen (oder `/setup-wizard?mode=restore`).
2. Oben den Streifen und darunter die zwei Wahlzeilen ansehen. Die zweite Zeile antippen, danach die erste.
3. Bei 375 px Breite wiederholen.
4. Im Einrichten (nicht im Wiederherstellen) bis „Backup“ gehen, ein Backup starten und währenddessen „Zurück“ ansehen.
5. Optional, nur am Testgerät: Wiederherstellen starten, bis „Prüfung“ gehen und warten.

**Erwartet**
- Schritt 2: Streifen mit fünf Segmenten, das erste blau; die Wahlzeilen sind mindestens 56 px hoch, die gewählte hat einen blauen Rand und einen gefüllten Kreis; es startet nichts, bevor Sie „Weiter“ drücken.
- Schritt 3: die Karte füllt die Breite, nichts läuft über den Rand.
- Schritt 4: „Zurück“ ist gesperrt und darunter steht „Zurück ist möglich, sobald der Schritt fertig ist.“ mit Schloss.
- Schritt 5: wird der Neustart nicht gesehen, erscheint „Ergebnis nicht bestätigt“ mit „Erneut prüfen“ und „Gerät ist zurück, ich kann es sehen“; es wird nie von allein grün.

**Nicht Teil dieses Eintrags:** das Gruppieren der acht Einrichtungsschritte in fünf Abschnitte (die Vorlage zeigt „von 5“; der Ablauf hat acht Schritte, der Streifen zeigt sie alle).

**Automatisch:** `apps/frontend/tests/unit/ProgressTracker.test.tsx`, `WizardStep.test.tsx`, `RestoreChoice.test.tsx`, `RestoreVerification.test.tsx`, Cypress `tests/e2e/restore-wizard.cy.ts`, `a11y-wizard.cy.ts`, `responsive.cy.ts`. Hardware: `tests/hardware-pw/wizard-frame.spec.ts` (nur lesend, drückt nie „Weiter“); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T79 — Sicherung wählen: Wahlzeilen mit Datum und Uhrzeit, Hinweis bei unbrauchbarer Sicherung

| | |
|---|---|
| **Was wurde geändert** | (1) Beim Wiederherstellen aus einer Sicherung auf dem USB-Stick stehen mehrere Sicherungen als Wahlzeilen untereinander (56 px hoch): oben Datum und Uhrzeit (in UTC, wie sie im Dateinamen stehen), darunter Größe und Hinweise; die neueste ist vorgewählt und trägt „Neueste“. (2) Eine alte Sicherung nur mit Datum zeigt „Nur Datum“ und „Uhrzeit nicht gespeichert“, ohne erfundene Uhrzeit. (3) Eine beschädigte Sicherung ist nicht wählbar: „Nicht nutzbar“ und der Grund in Worten darunter. (4) Gibt es nur eine nutzbare Sicherung, gibt es nichts zu wählen: eine Zeile sagt „Diese Sicherung wird verwendet“. (5) Ist keine nutzbar, steht ein gelber Hinweis mit dem Weg zur sauberen Wiederherstellung und „Weiter“ ist gesperrt. (6) Geht man von der Prüfung zurück, zeigt der Schritt „Ergebnis der Wiederherstellung“ mit „Wiederherstellung abgeschlossen“, der verwendeten Sicherung und einem aufklappbaren „Protokoll (n)“; es wird nichts erneut ausgeführt. |
| **Altes Verhalten** | Ein Aufklappmenü mit „YYYY-MM-DD HH:MM:SS UTC“, darunter eine Dateiliste mit Dateinamen; der Knopf hieß „Dieses Backup verwenden“ und war bei beschädigter Sicherung gesperrt; beim Zurückgehen stand „Alle Schritte erfolgreich abgeschlossen! Gesamt: 8.3s“. |
| **Vorher** | Testgerät mit USB-Stick, der mindestens zwei Sicherungen hält (eine davon gern von Hand beschädigt oder ohne Uhrzeit im Namen); nur der Stick wird gelesen. |

**Schritte**
1. Wiederherstellen öffnen, „Aus Backup wiederherstellen“ wählen, „Weiter“.
2. Die Liste ansehen, eine andere Sicherung antippen, mit den Pfeiltasten zwischen den Zeilen wechseln.
3. Eine Sicherung mit beschädigtem Archiv ansehen (falls vorhanden).
4. Nur mit einer Sicherung auf dem Stick wiederholen.
5. Optional, nur am Testgerät: bis zur Prüfung gehen und dort „Zurück“ drücken.

**Erwartet**
- Schritt 2: die neueste Sicherung ist vorgewählt und getaggt; die Auswahl wandert mit dem Tippen und den Pfeiltasten; es gibt nur einen Tabstopp in der Liste.
- Schritt 3: die Zeile ist grau, trägt „Nicht nutzbar“ und nennt den Grund; sie lässt sich nicht wählen.
- Schritt 4: keine Wahl, eine Zeile „Diese Sicherung wird verwendet“.
- Schritt 5: das Ergebnis steht da wie verlassen, mit dem Datum der Sicherung; es startet nichts neu.

**Nicht Teil dieses Eintrags:** die Uhrzeit pro Protokollzeile (die Schnittstelle liefert für die Wiederherstellungsschritte nur die Dauer, keine Zeit); „Protokoll“ zeigt deshalb Symbol, Schritt, Meldung und Dauer.

**Automatisch:** `apps/frontend/tests/unit/BackupScan.test.tsx`, `RestoreExecution.test.tsx`, Cypress `tests/e2e/restore-wizard.cy.ts`, `responsive.cy.ts`, `a11y-wizard.cy.ts`. Hardware: `tests/hardware-pw/backup-picker.spec.ts` (nur lesend, drückt nach dem Scan nie „Weiter“); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T80 — Zurück zu einem fertigen Schritt: Ergebnis bleibt, Wiederholen als zweite Wahl mit Kosten

| | |
|---|---|
| **Was wurde geändert** | (1) Der Knopf, mit dem man einen fertigen Schritt wiederholt („Weiteres Backup erstellen“, „Konfiguration erneut anwenden“, „Hosts-Datei erneut ändern“, „NTP-Server erneut setzen“), ist ein Rahmenknopf in einem ruhigen Kasten; der einzige blaue Knopf bleibt „Weiter“. (2) Direkt unter dem Wiederholen-Knopf steht, was es kostet: „Der Schritt „Prüfung“ beginnt danach von vorn.“ (bei den drei Schritten, die den Lautsprecher ändern; beim Backup steht nichts, denn es setzt die Prüfung nicht zurück). (3) Läuft die Aktion, sind „Zurück“ und „Weiter“ gesperrt und der Grund steht darunter („Zurück ist möglich, sobald der Schritt fertig ist.“); beim Backup gibt es nur noch einen Spinner. (4) Wurde nach einer begonnenen Prüfung ein früherer Schritt wiederholt, öffnet „Überprüfung & Test“ mit dem Hinweis „Prüfung beginnt von vorn“, drei Zeilen „… noch nicht geprüft“ (mit Fragezeichen-Symbol, keine leeren Punkte) und dem Knopf „Prüfung starten“. |
| **Altes Verhalten** | Der Wiederholen-Knopf war ein grauer Zweitknopf ohne Kasten und ohne Hinweis auf die Folgen; „Zurück“ war beim Lauf grau ohne Begründung; die Prüfung öffnete nach einer Wiederholung leer mit „Geräte-Setup abschließen“, ohne zu sagen, dass sie neu beginnt. |
| **Vorher** | Testgerät im Einrichtungsassistenten, USB-Stick im Gerät; die Schritte bis zur Konfiguration sind durchlaufen. |

**Schritte**
1. Im Schritt „Backup“ ein Backup erstellen und während des Laufs „Zurück“ ansehen.
2. Nach dem Ende: „Zurück“, dann wieder „Weiter“. Den Knopf „Weiteres Backup erstellen“ ansehen.
3. Im Schritt „Konfiguration“ die Konfiguration anwenden, dann den Knopf „Konfiguration erneut anwenden“ ansehen.
4. Bis zur Prüfung gehen, sie starten (nur bis zum Neustart), zurück zur Konfiguration, sie erneut anwenden und wieder bis zur Prüfung gehen.

**Erwartet**
- Schritt 1: „Zurück“ und „Weiter“ sind gesperrt, darunter steht der Grund mit Schloss; nur ein Spinner.
- Schritt 2: das Ergebnis steht da wie verlassen, es startet nichts neu; der Wiederholen-Knopf ist ein Rahmenknopf im Kasten, ohne Kostenzeile.
- Schritt 3: der Kasten nennt unter dem Knopf, dass die Prüfung danach von vorn beginnt.
- Schritt 4: die Prüfung zeigt „Prüfung beginnt von vorn“, dreimal „noch nicht geprüft“ und den Knopf „Prüfung starten“.

**Nicht Teil dieses Eintrags:** die Anzeige, welcher Schritt wiederholt wurde („Du hast „Konfiguration“ erneut ausgeführt“): der Hinweis sagt allgemein „einen früheren Schritt“, weil der Assistent nicht festhält, welcher es war; die Zeilen der Vorlage („Erreichbarkeit“, „Kopplung an OCT“) heißen hier wie die drei Abschnitte der Prüfung (Einrichten, Neustart, Prüfen).

**Automatisch:** `apps/frontend/tests/unit/WizardSteps3to8.test.tsx`, `Step8Verification.test.tsx`, `pages/SetupWizard.test.tsx`, `WizardStep.test.tsx`. Hardware: `tests/hardware-pw/wizard-revisit.spec.ts` (schreibt ein Backup auf den USB-Stick des Geräts, braucht die Gerätefreigabe); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T81 — Neustart abwarten: Phasen in Worten, kein Countdown, ein Spinner, Meldung nach 4 Minuten

| | |
|---|---|
| **Was wurde geändert** | (1) Nach „Gerät jetzt neu starten“ stehen die Phasen untereinander: „Neustart ausgelöst“ (Haken), „Wartet, bis der Lautsprecher nicht mehr antwortet“ (der eine Spinner, fett), „Danach: wartet, bis er wieder antwortet“ (Uhr). Ist der Lautsprecher weg, wird die erste Phase zu „Der Lautsprecher war weg“ (Haken) und die zweite läuft. (2) Der Balken zeigt keinen Fortschritt mehr, sondern gleitet nur gleichmäßig (bei „Bewegung reduzieren“ steht er still). (3) Ein Satz sagt die Erwartung: „Das dauert meist etwa eine Minute, manchmal bis zu zwei. Diese Seite offen lassen.“ (4) „Zurück“ ist gesperrt, mit dem Grund „Während des Neustarts nicht möglich.“ (5) Wieder da: grüner Hinweis „„Küche“ antwortet wieder“. (6) Nach 4 Minuten ohne Antwort: gelber Hinweis mit Strom und WLAN als Prüfpunkte und „Nichts wurde zurückgesetzt“; „Erneut prüfen“ ist der einzige blaue Knopf. |
| **Altes Verhalten** | Ein Satz „Gerät startet neu – bitte warten …“ mit einem gelben Balken, der sich nach einer Kurve füllte und so einen Fortschritt vortäuschte; „Dauert meist etwa eine Minute.“; nach 4 Minuten ein roter Streifen mit grauem Knopf. |
| **Vorher** | Testgerät im Einrichtungsassistenten, bis „Gerät jetzt neu starten“ (Schritt „Überprüfung & Test“). |

**Schritte**
1. „Gerät jetzt neu starten“ drücken und die Anzeige beobachten, bis der Lautsprecher wieder antwortet.
2. Währenddessen „Zurück“ ansehen.
3. Optional: den Strom des Testgeräts nach dem Neustart-Befehl trennen und 4 Minuten warten; danach wieder anschließen und „Erneut prüfen“ drücken.

**Erwartet**
- Schritt 1: die Phasen wechseln von „wartet, bis nicht mehr antwortet“ zu „wartet, bis wieder antwortet“; es gibt nur einen drehenden Spinner, keine Prozentzahl und keine Restzeit; am Ende „… antwortet wieder“.
- Schritt 2: „Zurück“ ist grau und darunter steht der Grund.
- Schritt 3: nach 4 Minuten erscheint der gelbe Hinweis; nach „Erneut prüfen“ wird er grün.

**Nicht Teil dieses Eintrags:** Der Assistent hat „Überprüfung & Test“ als einen Schritt mit Neustart, Kopplung und Prüfung; die Vorlage zeigt den Neustart als eigene Seite mit eigener Überschrift. Die Phasen stehen deshalb innerhalb des Schritts. Die Kopplung kommt in T82.

**Automatisch:** `apps/frontend/tests/unit/Step8Verification.test.tsx`, Cypress `tests/e2e/a11y-wizard.cy.ts`, `responsive.cy.ts`. Hardware: `tests/hardware-pw/wizard-pairing.spec.ts` (um die neuen Texte erweitert, startet das Testgerät neu); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T82 — Kopplung: zwei Zeilen, ein Spinner, „OCT schreibt keine Dateien“, Ergebnis in Worten

| | |
|---|---|
| **Was wurde geändert** | (1) Nach „Vollständige Überprüfung starten“ steht eine Liste: „Neustart abgeschlossen“ (Haken), „„Küche“ wird an OCT gekoppelt“ (der eine Spinner, fett); danach „An OCT gekoppelt“ (Haken) und die Prüfung läuft als nächste Zeile. Ein ruhiger Balken gleitet, ohne Restzeit. (2) Darunter: „Der Lautsprecher schreibt seine Dateien selbst. OCT schreibt keine Dateien auf ihn.“ (3) „Zurück“ ist gesperrt, Grund: „Zurück ist möglich, sobald die Kopplung fertig ist.“ (4) Am Ende steht ein grüner Hinweis „„Küche“ ist an OCT gekoppelt“ / „Der Lautsprecher hat seine Dateien geschrieben.“ über den Prüfergebnissen. |
| **Altes Verhalten** | Ein Spinner mit „Vollständige Systemprüfung läuft …“, ohne Hinweis auf die Kopplung; „Zurück“ ohne Begründung. |
| **Vorher** | Testgerät im Einrichtungsassistenten nach dem Neustart (T81). |

**Schritte**
1. „Vollständige Überprüfung starten“ drücken und die Liste beobachten.
2. Währenddessen „Zurück“ ansehen.
3. Nach dem Ende den grünen Hinweis lesen.

**Erwartet**
- Schritt 1: die Zeilen wechseln von „wird gekoppelt“ zu „gekoppelt“, dann läuft die Prüfung; nur ein drehender Spinner.
- Schritt 2: „Zurück“ ist gesperrt und darunter steht der Grund.
- Schritt 3: der Hinweis nennt das Gerät und sagt, dass der Lautsprecher seine Dateien geschrieben hat.

**Nicht Teil dieses Eintrags:** (a) Der blaue Hinweis „Kam von einem anderen OCT: Seine 6 Presets und seine Medienserver sind unverändert“. Die Antwort der Kopplung sagt nicht, ob der Lautsprecher von einem anderen OCT kam, und nennt keine Preset-Zahl; ohne diese Daten bleibt der Hinweis weg. (b) Die Vorlage zeigt „gekoppelt“ und „wartet auf die Dateien“ als zwei getrennte Phasen; die Schnittstelle liefert beides in einem Aufruf, deshalb steht es in einer Zeile.

**Automatisch:** `apps/frontend/tests/unit/Step8Verification.test.tsx`. Hardware: `tests/hardware-pw/wizard-pairing.spec.ts` (um die Ergebnis-Zeile erweitert, koppelt das Testgerät); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T83 — Abschluss: ein Bildschirm mit der ehrlichen Zusammenfassung und dem Hinweis, was OCT nicht ersetzt

| | |
|---|---|
| **Was wurde geändert** | Der letzte Schritt ist ein einziger Bildschirm. Titel „<Gerät> ist eingerichtet“, pro Tatsache eine Zeile mit Symbol und fettem Wort (Erledigt, Übersprungen, Vorübergehend, Nicht gesetzt): SSH, Backup (mit Ablageort), Zeitserver, Sprache; dazu die Zeile „Quellen-Datei“. Darunter der blaue Hinweis „Zwei Dienste sprechen weiter mit dem Internet“ (Alexa und Nutzungsstatistik) und das Feld „Wenn du das nicht willst“ (beide Verbindungen im Router sperren). Ein einziger Knopf: „Zu den Lautsprechern“; kein „Zurück“. |
| **Altes Verhalten** | Eine Seite „Einrichtung abgeschlossen!“ mit Konfetti-Symbol, Haken-Liste, Backup-Karte, drei „Nächste Schritte“, Support-Link und dem Knopf „Fertig“, der den Abschluss meldete und nach einer halben Sekunde automatisch zur Startseite sprang (dieses Verhalten des Knopfes gilt weiter). |
| **Vorher** | Testgerät im Einrichtungsassistenten bis zur erfolgreichen Überprüfung (T82). |

**Schritte**
1. Nach der Überprüfung „Weiter“ drücken.
2. Die Zeilen der Zusammenfassung lesen und mit dem vergleichen, was du im Assistenten gewählt hast (SSH dauerhaft oder nicht, Backup gemacht oder übersprungen, Zeitserver gesetzt oder übersprungen).
3. Den blauen Hinweis und das Feld „Wenn du das nicht willst“ auf demselben Bildschirm lesen.
4. „Zu den Lautsprechern“ drücken.

**Erwartet**
- Schritt 1: Zusammenfassung und Hinweis stehen zusammen auf einem Bildschirm; es gibt nur den Knopf „Zu den Lautsprechern“.
- Schritt 2: Jede Zeile stimmt mit deiner Wahl überein. Ein übersprungenes Backup heißt „Übersprungen · Kein Backup erstellt.“, kein Zustand steht nur als Farbe da. Gerätesprache erscheint nur, wenn der Assistent sie gesetzt oder sein Setzen gescheitert ist.
- Schritt 4: Der Abschluss geht an den Server, und nach etwa einer halben Sekunde öffnet sich die Lautsprecher-Liste von selbst; das Gerät gilt als eingerichtet.

**Nicht Teil dieses Eintrags:** (a) Der Zeitpunkt des Backups („14.12.2026, 08:14“): die Antwort der Sicherung liefert keinen Zeitpunkt, die Zeile nennt deshalb den Ablageort. (b) Die Vorlage nennt „Schritt 5 von 5“; der Assistent hat 8 Schritte, der Streifen bleibt bei „Schritt 8 von 8“. (c) Ob die Quellen-Datei schon vorhanden war, meldet die Antwort nicht: die Zeile beschreibt nur die Regel. (d) Die zweistufige Fassung der Vorlage („Verstanden, abschließen“ vor der Zusammenfassung) ist auf Wunsch des Maintainers zurückgebaut.

**Automatisch:** `apps/frontend/tests/unit/WizardSteps3to8.test.tsx`, Cypress `wizard-ui-rendering` und `wizard-i18n`. Hardware: `tests/hardware-pw/wizard-pairing.spec.ts` (prüft Zusammenfassung, Hinweis und automatischen Wechsel); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T84 — Auswahlkästchen im Stereopaar-Dialog im Stil des Design-Systems

| | |
|---|---|
| **Was wurde geändert** | Im Dialog „Stereopaar anlegen“ (Schritt 1, Lautsprecher wählen) haben die Kästchen die Gestalt des Design-Systems: 22 px großes Kästchen mit Haken und Fokusrahmen, die Trefferfläche bleibt 44 px. Gesperrte Lautsprecher bleiben gesperrt. |
| **Altes Verhalten** | Eigene Kästchen mit gestricheltem Rand für gesperrte Zeilen. |
| **Vorher** | Mindestens zwei stereofähige Lautsprecher in OCT. |

**Schritte**
1. Seite „Multiroom“ öffnen, „Stereopaar anlegen“ drücken.
2. Ein Kästchen mit der Maus anklicken, dann mit Tab zum nächsten springen und die Leertaste drücken.
3. Zwei Lautsprecher wählen, einen dritten versuchen.

**Erwartet**
- Schritt 2: der Haken erscheint, der Fokusrahmen ist beim Tabben sichtbar.
- Schritt 3: nach zwei gewählten Lautsprechern sind die übrigen Kästchen gesperrt; „Weiter“ wird aktiv.

**Automatisch:** `tests/unit/StereoPairCreateDialog.test.tsx`, Cypress `stereo-pair-card`. Hardware: `tests/hardware-pw/checkbox-stereo-dialog.spec.ts` (nur lesend, legt kein Paar an); grün am 2026-12-16 mit Testgerät und Zweitgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T85 — Auswahlkästchen auf der Multiroom-Seite im Stil des Design-Systems

| | |
|---|---|
| **Was wurde geändert** | Die Kästchen vor den Lautsprechern auf der Seite „Multiroom“ haben die Gestalt des Design-Systems (22 px Kästchen mit Haken, sichtbarer Fokusrahmen, Trefferfläche 44 px). Lautsprecher, die schon in einer Zone sind, bleiben gesperrt. |
| **Altes Verhalten** | Eigene Kästchen mit gestricheltem Rand für gesperrte Zeilen. |
| **Vorher** | Mindestens zwei Lautsprecher in OCT. |

**Schritte**
1. Seite „Multiroom“ öffnen.
2. Ein Kästchen anklicken, mit Tab zum nächsten springen und die Leertaste drücken.
3. Einen Lautsprecher abwählen.

**Erwartet**
- Schritt 2: der Haken erscheint, der Fokusrahmen ist sichtbar, die Auswahlleiste unten zeigt die Anzahl.
- Schritt 3: der Haken verschwindet, die Anzahl sinkt.

**Automatisch:** `tests/unit/MultiRoom.test.tsx`, Cypress `app-states`. Hardware: `tests/hardware-pw/checkbox-multiroom.spec.ts` (nur lesend, legt keine Zone an); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T86 — „Puffert…“ zwischen Start und Wiedergabe

| | |
|---|---|
| **Was wurde geändert** | Meldet der Lautsprecher nach dem Start „Puffern“, zeigt die Preset-Zeile „Puffert…“ (Balken-Symbol) und der Abspielen-Dialog „<Gerät> puffert …“. „Läuft“ und „Spielt auf <Gerät>“ erscheinen erst, wenn der Lautsprecher selbst spielt. |
| **Altes Verhalten** | Beide Stellen zeigten bis zum Spielen „Startet…“. |
| **Vorher** | Lautsprecher online, Lautstärke 1, ein Preset, das nicht gerade läuft. |

**Schritte**
1. Auf das Preset tippen.
2. Die Zeile beobachten, bis sie „Läuft“ zeigt.
3. Im Dialog „Radio suchen“ einen Sender abspielen und das Statusfeld unten beobachten.

**Erwartet**
- Schritt 2: erst „Startet…“, dann „Puffert…“, dann „Läuft“; nie „Läuft“ vor „Puffert…“.
- Schritt 3: „Wird auf <Gerät> gestartet …“, dann „<Gerät> puffert …“, dann „Spielt auf <Gerät>“.

**Automatisch:** `tests/unit/useSettledPresetState.test.ts`, `PresetRow.test.tsx`, `RadioSearch.play.test.tsx`, Cypress `preset-row-state`, `play-now`. Hardware: `tests/hardware-pw/preset-buffering.spec.ts`; grün am 2026-12-16 auf dem Testgerät. Hören: mit `HW_LISTEN=1` und `HW_MIC` (Mikrofon am Test-PC, ffmpeg nötig) prüft die Spec zusätzlich, ob der Lautsprecher hörbar spielt; die Lautstärke wird dafür stufenweise über das vorher gemessene Raumrauschen angehoben.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T87 — Lautsprecher, der bei der Suche nicht lesbar war: Name, Adresse, „Erneut prüfen“

| | |
|---|---|
| **Was wurde geändert** | Findet die Suche einen Lautsprecher, den sie nicht lesen kann, zeigt eine Warnung unter der Suche seine Adresse (und den Namen, falls bekannt) und „<Adresse> erneut prüfen“. Der Knopf prüft nur diesen einen Lautsprecher. Gefundene Lautsprecher bleiben benutzbar. |
| **Altes Verhalten** | Der Fehlschlag wurde nur gezählt; der Nutzer sah nicht, welcher Lautsprecher fehlte. |
| **Vorher** | OCT läuft; ein Lautsprecher im Netz, der bei der Suche nicht antwortet (z. B. kurz vom Strom getrennt). |

**Schritte**
1. Auf der Seite „Einstellungen“ „Jetzt suchen“ drücken (oder auf dem Willkommensbildschirm die Suche starten).
2. Nach dem Ende der Suche die Warnung ansehen.
3. Den Lautsprecher wieder einschalten und „<Adresse> erneut prüfen“ drücken.

**Erwartet**
- Schritt 2: „1 Lautsprecher nicht erreichbar“ mit der Adresse in Festschrift und dem Knopf; die anderen Lautsprecher sind unverändert.
- Schritt 3: der Knopf zeigt „Wird geprüft …“, danach „<Adresse> wurde hinzugefügt“. Antwortet er nicht, steht „<Adresse> antwortet weiterhin nicht“ und der Knopf bleibt.
- Das Ereignis der Suche enthält nur die Adresse, keinen Namen; der Name erscheint erst, wenn das Backend ihn mitschickt.

**Automatisch:** `tests/unit/UnreachableDevices.test.tsx`, `useDiscoveryStream.test.ts`, `EmptyState.test.tsx`, `Settings.discover.test.tsx`, Cypress `device-discovery`. Hardware: `tests/hardware-pw/discovery-unreachable.spec.ts`; grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T88 — AUX und Bluetooth: Wiedergabe-Tasten bleiben, gestrichelt und ohne Wirkung

| | |
|---|---|
| **Was wurde geändert** | Bei AUX und Bluetooth bleiben „Zurück“, „Wiedergabe“ und „Weiter“ an ihrem Platz, gestrichelt und gesperrt (`aria-disabled`); darunter steht mit Info-Symbol, warum („AUX: Die Wiedergabe-Tasten haben hier keine Wirkung. Steuere das Gerät am AUX-Eingang.“, bei Bluetooth „… am Telefon.“). |
| **Altes Verhalten** | Bei AUX ersetzte ein Hinweis die Tasten (der Kartenaufbau sprang); bei Bluetooth waren die Tasten aktiv. |
| **Vorher** | Lautsprecher mit AUX-Eingang oder gekoppeltem Telefon (Bluetooth). |

**Schritte**
1. Am Lautsprecher (oder über die Quellenwahl der Karte) AUX wählen und die Karte ansehen.
2. Dasselbe mit Bluetooth.
3. Die drei Tasten antippen und mit Tab ansteuern.

**Erwartet**
- Schritt 1 und 2: die Tasten sind gestrichelt und an derselben Stelle wie bei Radio; der Hinweis nennt die Quelle.
- Schritt 3: Antippen sendet nichts; die Tasten sind fokussierbar und lesen den Hinweis vor.
- **Offen:** Im Standby bleibt „Wiedergabe“ aktiv (startet das zuletzt Gespielte); das war Bestandsverhalten und wurde nicht geändert. Der Zustand „nicht verfügbar, aber wählbar“ (z. B. Bluetooth ohne Telefon) ist nicht gebaut, die API liefert keinen Zustand je Quelle.

**Automatisch:** `tests/unit/TransportKeys.test.tsx`, `Devices.test.tsx`, Cypress `device-card`. Hardware: `tests/hardware-pw/transport-inert.spec.ts`; grün am 2026-12-16 auf dem Testgerät mit AUX; Bluetooth nicht geprüft.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T89 — Sicherung zurückspielen: Schritte beim Neustart, „<Name> ist wieder da“ erst danach

| | |
|---|---|
| **Was wurde geändert** | Nach „Wiederherstellen“ auf der Seite „Sicherungen auf dem Server“ zeigt die Karte den Neustart in Schritten („Sicherung wurde zurückgeschrieben“, „Lautsprecher hat neu gestartet“, „Warte, bis er wieder verbunden ist“). Die Meldung „<Name> ist wieder da“ kommt erst, wenn OCT den Lautsprecher weg und wieder da gesehen hat. Nach 4 Minuten ohne Antwort steht dort „antwortet nach 4 Minuten nicht“ mit „Erneut prüfen“. |
| **Altes Verhalten** | Gleich nach der Antwort des Servers stand „Wiederhergestellt; der Lautsprecher startet neu.“, ohne Prüfung, ob er zurückkam. |
| **Vorher** | Mindestens eine Sicherung des Lautsprechers; Test-Lautsprecher (der Neustart dauert etwa 2 Minuten). |

**Schritte**
1. Seite „Sicherungen auf dem Server“ öffnen, bei einer Sicherung „Wiederherstellen“ und im Dialog bestätigen.
2. Die Karte beobachten (Seite offen lassen).
3. Optional: den Lautsprecher während des Wartens vom Strom trennen und nach 4 Minuten „Erneut prüfen“ drücken.

**Erwartet**
- Schritt 2: erst „Sicherung wurde zurückgeschrieben“ und „Warte auf den Neustart des Lautsprechers …“; sobald er nicht mehr antwortet „Lautsprecher hat neu gestartet“ und „Warte, bis er wieder verbunden ist …“; die Tasten der Karte sind gesperrt. Erst danach „<Name> ist wieder da“ mit Datum der Sicherung.
- Schritt 3: nach 4 Minuten die Warnung und „Erneut prüfen“; antwortet er wieder, kommt „<Name> ist wieder da“.
- Der Balken läuft ohne Prozentangabe (OCT kennt die Restzeit nicht).

**Automatisch:** `src/pages/ServerBackups.test.tsx`, `tests/unit/useRestartWait.test.ts`, `Step8Verification.test.tsx` (derselbe Wartecode wie im Assistenten). Hardware: `tests/hardware-pw/server-backup-restart-wait.spec.ts` (startet den Lautsprecher neu, nur mit `CYPRESS_HW_RESTORE=1`); grün am 2026-12-16 auf dem Testgerät.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T90 — Medienserver-Suche auf einem Rechner mit mehreren Netzwerkanschlüssen

| | |
|---|---|
| **Was wurde geändert** | OCT sucht Medienserver jetzt über denselben Netzwerkanschluss, über den es auch die Lautsprecher sucht (Einstellung `OCT_DISCOVERY_INTERFACE`, sonst der Anschluss zum Router). |
| **Altes Verhalten** | Bei mehreren Anschlüssen (zum Beispiel VPN, virtuelle Maschinen, Docker) suchte OCT über irgendeinen davon und fand dann keinen Medienserver. |
| **Vorher** | OCT läuft auf einem Rechner mit mehr als einem Netzwerkanschluss; im Heimnetz läuft mindestens ein Medienserver. |

**Schritte**
1. OCT neu starten.
2. Bei einem Lautsprecher einen leeren Preset-Platz antippen und „Medienserver“ wählen.

**Erwartet**
- Schritt 2: der Medienserver aus dem Heimnetz steht in der Liste.

**Automatisch:** `apps/backend/tests/unit/dlna/test_discovery.py`. Hardware: `tests/hardware-pw/dlna-browser-redesign.spec.ts`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T91 — Medienserver einrichten: OCT wartet, bis der Lautsprecher ihn erreicht hat

| | |
|---|---|
| **Was wurde geändert** | Nach „Einrichten“ wartet OCT bis zu 15 Sekunden, bis der Medienserver bereit ist, und sieht nicht nur einmal nach. |
| **Altes Verhalten** | Manchmal erschien „… ist nicht verfügbar“, obwohl der Server kurz danach „Bereit“ war. |
| **Vorher** | Ein Medienserver im Heimnetz, der auf dem Lautsprecher noch nicht eingerichtet ist. |

**Schritte**
1. Bei einem Lautsprecher „Durchsuchen“ und „DLNA“ wählen und beim Medienserver „Einrichten“ antippen.
2. Den Server wieder entfernen, ausschalten und gleich noch einmal „Einrichten“ antippen, solange er noch in der Liste steht.

**Erwartet**
- Schritt 1: nach kurzer Zeit „… ist eingerichtet.“, die Karte zeigt „Bereit“.
- Schritt 2: nach etwa 15 Sekunden „… ist nicht verfügbar“.

**Automatisch:** `apps/backend/tests/unit/dlna/test_native_service.py`. Hardware: `tests/hardware-pw/household-media-server.spec.ts`; mit dieser Änderung noch nicht gelaufen (Stand 2026-12-16).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T92 — TuneIn-Preset spielt auch nach einem Neustart des Lautsprechers

| | |
|---|---|
| **Was wurde geändert** | Beim Abgleich nach dem Neustart bekommt der Lautsprecher die Kennung des TuneIn-Senders wieder mit. |
| **Altes Verhalten** | Das Preset spielte nach dem Speichern, nach einem Neustart lud es nur noch endlos. |
| **Vorher** | TuneIn ist in der Sendersuche wählbar; ein freier Preset-Platz. |

**Schritte**
1. Einen TuneIn-Sender auf den freien Platz speichern und abspielen.
2. Den Lautsprecher vom Strom trennen, wieder anschließen und etwa 2 Minuten warten.
3. Dasselbe Preset noch einmal abspielen.

**Erwartet**
- Schritt 1 und 3: der Sender spielt nach wenigen Sekunden.
- Ein TuneIn-Preset, das schon vor dieser Änderung verstummt ist, muss einmal neu gespeichert werden.

**Automatisch:** `apps/backend/tests/unit/marge/test_xml_builder.py`, `test_marge_dlna_import.py`. Hardware: mit dieser Änderung noch nicht gelaufen (Stand 2026-12-16).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T93 — Einrichtung ohne Änderung der hosts-Datei

| | |
|---|---|
| **Was wurde geändert** | Der Einrichtungsassistent ändert die hosts-Datei des Lautsprechers nur noch, wenn ein HTTPS-Proxy auf Port 443 erkannt wird. OCT gibt dem Lautsprecher Links mit seiner echten Adresse. |
| **Altes Verhalten** | Der Assistent schrieb immer einen OCT-Block in die hosts-Datei und prüfte am Ende die DNS-Umleitungen. |
| **Vorher** | Ein Lautsprecher, der noch nicht mit OCT eingerichtet ist, oder einer mit OCT-Block aus einer älteren Einrichtung. OCT ohne HTTPS-Proxy. |

**Schritte**
1. Den Einrichtungsassistenten für den Lautsprecher bis zum Ende durchlaufen.
2. Auf die Anzeige „Schritt … von 8“ achten.
3. Am Ende „Run Full Verification“ starten.
4. Ein Radio-Preset und einen TuneIn-Sender speichern und abspielen, dann den Lautsprecher neu starten und beide Presets noch einmal abspielen.
5. Nur bei einem Lautsprecher mit altem OCT-Block: OCT unter einer neuen Adresse starten und den Assistenten erneut durchlaufen.

**Erwartet**
- Schritt 2: nach „Schritt 4 von 8“ folgt direkt „Schritt 6 von 8“, der Assistent zeigt keinen hosts-Schritt.
- Schritt 3: keine DNS-Prüfung; die Gruppe „/etc/hosts“ erscheint nur bei einem Lautsprecher mit OCT-Block aus einer älteren Einrichtung; alle Prüfungen grün.
- Schritt 4: beide Presets spielen vor und nach dem Neustart.
- Schritt 5: der vorhandene OCT-Block enthält danach die neue Adresse, es kommt kein zweiter Block hinzu.

**Automatisch:** `apps/backend/tests/unit/core/test_base_url.py`, `devices/test_device_base_url.py`, `setup/test_hosts_service.py`, `setup/wizard/test_verify_setup.py`; `apps/frontend/tests/unit/pages/SetupWizard.test.tsx`, `Step8Verification.test.tsx`, `tests/e2e/wizard-full-flow.cy.ts`. Hardware: `tests/hardware-pw/wizard-pairing.spec.ts` lief am 2026-12-17 grün auf dem Testgerät (mit altem OCT-Block); ein Lautsprecher ohne OCT-Block ist auf Hardware noch nicht geprüft.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T94 — Wiedergabetasten eine Nummer kleiner

| | |
|---|---|
| **Was wurde geändert** | Die Wiedergabetasten in der Gerätekarte sind kleiner: Play/Pause 56 px, Zurück/Weiter 44 px (so groß wie der Ein/Aus-Knopf), Zufall/Wiederholen sehen 36 px groß aus, reagieren aber weiter auf eine 44-px-Fläche. |
| **Altes Verhalten** | Play/Pause 76 px, Zurück/Weiter 56 px, Zufall/Wiederholen 44 px; die Tasten wirkten neben dem Ein/Aus-Knopf zu groß. |
| **Vorher** | Ein Lautsprecher spielt Musik von einem Medienserver (Zufall und Wiederholen sind dann bedienbar). |

**Schritte**
1. Die Gerätekarte auf einem Handy (ca. 375 px breit) und auf einem breiten Bildschirm öffnen.
2. Die Größen vergleichen: Play/Pause, Zurück/Weiter, Zufall/Wiederholen, Ein/Aus-Knopf.
3. Zufall und Wiederholen je zweimal antippen, dabei knapp neben den sichtbaren Kreis tippen.
4. Den Lautsprecher in den Standby schalten.

**Erwartet**
- Schritt 2: Play/Pause ist die größte Taste; Zurück/Weiter sind so groß wie der Ein/Aus-Knopf; Zufall/Wiederholen sind kleiner und sitzen mittig unter den Lücken der oberen Reihe.
- Schritt 3: auch ein Tipp knapp neben den Kreis schaltet; der An-Zustand zeigt Ring und Punkt, Wiederholen eins zusätzlich die „1“.
- Schritt 4: alle Tasten bleiben an ihrer Stelle und gleich groß, nur abgedunkelt.

**Automatisch:** `apps/frontend/tests/unit` (TransportKeys), `tests/playwright/forced-colors.spec.ts`. Hardware: noch nicht auf dem Testlautsprecher geprüft.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T95 — Presets vom Lautsprecher laden: eigene Zeile unter der Liste

| | |
|---|---|
| **Was wurde geändert** | „Presets vom Lautsprecher laden“ ist eine Zeile unter den sechs Presets: links „Tasten vom Lautsprecher“ mit der Folge „Ersetzt OCT-Presets mit gleicher Nummer“, rechts ein kleiner Knopf „Laden“. „Durchsuchen“ ist ein kleiner grauer Knopf. Der erklärende Absatz entfällt. |
| **Altes Verhalten** | Ein großer blauer Knopf „Presets vom Lautsprecher laden“ über der Liste, darunter ein Absatz; „Durchsuchen“ blau umrandet. Auf breiten Bildschirmen wirkten beide Knöpfe riesig. |
| **Vorher** | Ein eingerichteter Lautsprecher mit mindestens einem Preset auf seinen Tasten. |

**Schritte**
1. Die Gerätekarte auf einem Handy (ca. 375 px) und auf einem Bildschirm mit 1200 px Breite öffnen.
2. Den Presets-Bereich ansehen.
3. Unter der Liste auf „Laden“ tippen.
4. Die Sprache auf Englisch und Französisch umstellen und Schritt 2 wiederholen.

**Erwartet**
- Schritt 2: Im Kopf stehen nur „Presets“ und ein kleiner grauer Knopf „Durchsuchen“. Unter Preset 6 folgt nach einer Trennlinie die Zeile „Tasten vom Lautsprecher“ mit „Laden“ rechts. Auf dem breiten Bildschirm ist kein Knopf in die Breite gezogen.
- Schritt 3: Der Knopf zeigt einen Kreisel und „Presets werden geladen …“; danach erscheint das Ergebnis direkt unter der Zeile, die Presets entsprechen den Tasten des Lautsprechers.
- Schritt 4: Die Texte passen ohne Abschneiden; auf dem Handy rutscht der Knopf bei Bedarf unter den Text.

**Automatisch:** `apps/frontend/tests/unit/Devices.test.tsx`, `tests/e2e/preset-sync-kept.cy.ts`. Hardware: `tests/hardware-pw/preset-import-gate.spec.ts` nutzt denselben Knopf, ist mit dem neuen Aufbau aber noch nicht auf dem Testlautsprecher gelaufen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T96 — Sleep- und Wake-Timer passen auf schmale Handys

| | |
|---|---|
| **Was wurde geändert** | Die Knöpfe heißen „Sleep-Timer“ und „Wake-Timer“. Mond und Sonne behalten ihre Größe. Offene Auswahl und Eingabe passen in die Karte; bei schmaler Karte stehen die Zeiten in drei Spalten, die Eingabe in zwei Zeilen. |
| **Altes Verhalten** | „Einschlaf-Timer“/„Ein-Timer“; unter 383 px wurde der Mond winzig oder verschwand, bei 320 px ragten Text, die „…“-Pille, das Eingabefeld und „Start“ aus der Karte. |
| **Vorher** | Ein eingerichteter Lautsprecher, Browser-Breite einstellbar (Entwicklerwerkzeuge). |

**Schritte**
1. Gerätekarte bei 320 px, 383 px und am Desktop öffnen.
2. „Sleep-Timer“ antippen, dann „…“ antippen und eine Zahl eingeben.
3. Schließen, „Wake-Timer“ antippen, dann die Uhr antippen.

**Erwartet**
- Schritt 1: beide Knöpfe zeigen Symbol und vollen Text, nichts ragt heraus.
- Schritt 2: bei 320 px 15/30/60 und 90/…/× in zwei gleichen Reihen; die Eingabe zeigt −, die Zahl lesbar und +, darunter „Start“ und ×.
- Schritt 3: 1h/2h/4h und 8h/Uhr/× in zwei Reihen; die Uhrzeit ist lesbar, „Start“ darunter.

**Automatisch:** `apps/frontend/tests/unit/TimerPills*`, `src/components/DeviceTimers.test.tsx`. Hardware: nicht nötig (reine Darstellung), Sichtprüfung offen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T97 — Medienserver: Name, Adresse und Zustand überlappen nicht; Hinweis ohne Einrichtung

| | |
|---|---|
| **Was wurde geändert** | Ein langer Servername wird nach zwei Zeilen mit „…“ gekürzt, der volle Name steht im Tooltip. Adresse und Zustand stehen in einer eigenen Zeile und brechen um. Hat der Lautsprecher kein OCT-Konto, steht oben „Lautsprecher ist nicht eingerichtet“ und „Einrichten“ ist gesperrt. |
| **Altes Verhalten** | Lange Namen brachen Buchstabe für Buchstabe um, Adresse und Zustand überlappten. Ohne Konto ließ sich „Einrichten“ drücken und scheiterte mit einer Fehlermeldung. |
| **Vorher** | Ein Lautsprecher ohne Einrichtung (z. B. frisch zurückgesetzt) und einer mit; ein Medienserver mit langem Namen im Netz. |

**Schritte**
1. Beim nicht eingerichteten Lautsprecher „Durchsuchen“ → „DLNA“ öffnen (320 px).
2. Mit der Maus über einen gekürzten Namen fahren.
3. Dasselbe beim eingerichteten Lautsprecher.

**Erwartet**
- Schritt 1: gelber Hinweis oben, „Einrichten“ gesperrt; nichts überlappt.
- Schritt 2: der Tooltip zeigt den ganzen Namen und bleibt im Fenster.
- Schritt 3: kein Hinweis, „Einrichten“ funktioniert wie bisher.

**Automatisch:** `apps/frontend/tests/unit/DlnaServerList.test.tsx`; `apps/backend/tests/unit/dlna/test_native_service.py`, `test_native_routes.py`. Hardware: offen (Konto wird live von `/info` gelesen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T98 — Medienserver durchsuchen: keine Noten-Spalte mehr

| | |
|---|---|
| **Was wurde geändert** | Ordner zeigen nur noch ihr Ordnersymbol vor dem Namen (höchstens zwei Zeilen, Tooltip mit vollem Namen). Titel ohne Cover haben eine kleine Note vor Titel und Künstler. „Ganzer Ordner“ zeigt ein Ordnersymbol. |
| **Altes Verhalten** | Jede Zeile hatte vorne eine Noten-Spalte, auch Ordner; Ordnernamen brachen deshalb bei 320 px früh um. |
| **Vorher** | Ein eingerichteter Medienserver mit Ordnern und Titeln. |

**Schritte**
1. Einen Medienserver öffnen (320 px) und durch zwei Ordnerebenen bis zu einem Album gehen.

**Erwartet**
- Ordnerzeilen: Ordnersymbol + Name, kein Notensymbol; „PC Directory“ passt in eine Zeile.
- Albumansicht: „Ganzer Ordner“ mit Ordnersymbol, Titel mit kleiner Note, Cover wo vorhanden.

**Automatisch:** `apps/frontend/tests/unit/DlnaBrowser.test.tsx`. Hardware: nicht nötig (reine Darstellung).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T99 — Einrichtung: kürzerer Backup-Knopf, ruhige Neustart-Anzeige, Quellen-Datei nur wenn angelegt

| | |
|---|---|
| **Was wurde geändert** | Backup-Knopf „Backup erstellen“ / „Erneut sichern“. Beim Neustart steht nur „Neustart“ über dem Balken, danach „Neustart von „<Name>“ ist abgeschlossen.“ Die Quellen-Datei erscheint nur noch, wenn OCT sie angelegt hat. |
| **Altes Verhalten** | „Backup jetzt erstellen“ brach bei 320 px um. Der Neustart zeigte „Neustart ausgelöst / Der Lautsprecher war weg / Wartet, bis er wieder antwortet“ und am Ende „„<Name>“ antwortet wieder“. Die Zusammenfassung erklärte immer, dass OCT die Quellen-Datei nicht ändert. |
| **Vorher** | Ein Lautsprecher, der eingerichtet werden kann (am besten einer mit vorhandener Quellen-Datei und einer frisch zurückgesetzt). |

**Schritte**
1. Den Assistenten bei 320 px bis zum Backup-Schritt durchlaufen.
2. Bis zur Prüfung weiter und den Neustart starten.
3. Bis zur Zusammenfassung durchlaufen.

**Erwartet**
- Schritt 1: der Knopf ist einzeilig.
- Schritt 2: nur „Neustart“ und der Balken; am Ende „Neustart von „<Name>“ ist abgeschlossen.“
- Schritt 3: „Quellen-Datei angelegt.“ nur beim zurückgesetzten Lautsprecher, sonst keine Zeile dazu.

**Automatisch:** `apps/frontend/tests/unit/Step8Verification.test.tsx`, `WizardSteps3to8.test.tsx`; `apps/backend/tests/unit/setup/wizard/test_step8_finalize_verify.py`. Hardware: `tests/hardware-pw/wizard-pairing.spec.ts` noch nicht mit diesem Stand gelaufen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T100 — Zahnrad an der Gerätekarte: Menü statt Einrichtungs-Plakette

| | |
|---|---|
| **Was wurde geändert** | Rechts oben auf jeder Gerätekarte steht ein Zahnrad. Ein Tipp öffnet ein Menü mit dem Zustand des Lautsprechers und den Punkten „Einrichtung starten“, „Lautsprecher-Einstellungen“, „Wiederherstellen“, „Diagnose“ und „Neu starten“. Jeder Punkt führt auf eine eigene Seite; kein Dialog legt sich über die Seite. Jede dieser Seiten hat oben links den Link „← Zurück zu <Name>“ (gleiche Art wie „← Info“ auf der Diagnose-Seite), der auf „Geräte“ mit diesem Lautsprecher zurückführt. Ein Zeichen am Zahnrad erscheint nur, wenn etwas zu tun ist (z. B. gelbes Warnzeichen „Einrichtung nötig“); ohne Zeichen ist der Lautsprecher eingerichtet. |
| **Altes Verhalten** | Eine Plakette („Einrichten“, „Eingerichtet“ …) stand auf der Karte und führte direkt in den Einrichtungs-Assistenten. Einstellungen, Diagnose und Neustart waren von der Karte aus nicht erreichbar. |
| **Vorher** | Ein eingerichteter und ein nicht eingerichteter Lautsprecher (oder einer im Mock-Modus). Handy (320 px) und Desktop. |

**Schritte**
1. Auf „Geräte“ die Karte des nicht eingerichteten Lautsprechers ansehen.
2. Das Zahnrad antippen. Danach neben das Menü tippen. Erneut öffnen und Esc drücken (Desktop).
3. Das Menü öffnen und nacheinander jeden Punkt antippen; auf jeder Seite oben links „Zurück zu <Name>“ antippen.
4. Die Karte des eingerichteten Lautsprechers ansehen.

**Erwartet**
- Schritt 1: Am Zahnrad steht ein kleines gelbes Warnzeichen.
- Schritt 2: Das Menü zeigt oben „Einrichtung nötig“; ein Tipp daneben und Esc schließen es. Bei 320 px ragt es nicht aus dem Bild.
- Schritt 3: „Einrichtung starten“ öffnet den Assistenten direkt bei der Einrichtung, „Wiederherstellen“ direkt bei der Wiederherstellung, „Lautsprecher-Einstellungen“ und „Neu starten“ öffnen eigene Seiten (T101, T103), „Diagnose“ öffnet die Diagnose mit diesem Lautsprecher hervorgehoben (T104). Auf jeder Seite steht oben „Zurück zu <Name>“; es führt zurück auf „Geräte“, und dort ist derselbe Lautsprecher ausgewählt.
- Schritt 4: Das Zahnrad hat kein Zeichen; das Menü zeigt „Eingerichtet“ und „Erneut einrichten“ statt „Einrichtung starten“.

**Automatisch:** `apps/frontend/src/components/DeviceGearMenu.test.tsx`, `apps/frontend/tests/e2e/wizard-device-persistence.cy.ts`. Hardware: `apps/frontend/tests/hardware-pw/speaker-settings.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T101 — Lautsprecher-Einstellungen: nur, was das Modell kann; jede Änderung gilt sofort

| | |
|---|---|
| **Was wurde geändert** | Neue Seite „Lautsprecher-Einstellungen“ (Zahnrad → „Lautsprecher-Einstellungen“). OCT fragt beim ersten Öffnen einmal ab, was der Lautsprecher unterstützt, merkt es sich und zeigt nur diese Einstellungen: Name, Sprache, „Automatisch ausschalten“, Uhr-Anzeige an/aus mit 24/12 Std., „Uhrzeit stellen“ (mit OCT abgleichen), Bass, Höhen, Balance, Center/Surround und Klangmodus. Jede Änderung wird sofort geschrieben und danach vom Lautsprecher zurückgelesen; kurz erscheint „Gespeichert“. Unten steht, wann die Fähigkeiten geprüft wurden, mit „Erneut prüfen“. |
| **Altes Verhalten** | Es gab nur den Namen auf der Karte und den Bass im Einrichtungs-Assistenten; Sprache, Uhr, Abschaltung und Klang ließen sich in OCT nicht einstellen. |
| **Vorher** | Möglichst mehrere Modelle: SoundTouch 10, 20, 30, 300, Portable, Wave IV. Die Bose-App oder das Display am Gerät zum Gegenprüfen. |

**Schritte**
1. Bei jedem Modell die Seite öffnen und die gezeigten Karten notieren.
2. Die Sprache auf eine andere stellen, dann zurück.
3. „Automatisch ausschalten“ umschalten, dann zurück.
4. Bei einem Modell mit Display: Uhr-Anzeige aus und wieder an, 12/24 Std. wechseln, „Mit OCT abgleichen“ tippen.
5. Bass (bzw. Höhen/Balance) um einen Schritt ändern, Klangmodus wechseln (nur SoundTouch 300).
6. Den Lautsprecher vom Strom trennen und die Seite neu laden; danach wieder einstecken und „Erneut versuchen“.

**Erwartet**
- Schritt 1: SoundTouch 10 zeigt keine Uhr und keine Balance; 20/30/Wave zeigen die Uhr; 300 zeigt Bass/Höhen/Center/Surround und Klangmodus statt des einfachen Basses. Keine Einstellung erscheint, die das Gerät nicht kann.
- Schritt 2–5: Nach jedem Tipp kurz „Gespeichert“; die Ansage-Sprache, die Uhr am Display bzw. der Klang ändern sich am Gerät; nach einem Neuladen der Seite stehen die neuen Werte da.
- Schritt 3: Die Zeile heißt „Automatisch ausschalten“, darunter „Schaltet sich nach 20 Minuten Stille aus.“
- Schritt 6: Gelber Hinweis „Lautsprecher antwortet nicht“, alle Schalter gesperrt; nach dem Wiedereinstecken und „Erneut versuchen“ ist alles wieder bedienbar.

**Automatisch:** `apps/frontend/src/pages/SpeakerSettings.test.tsx`, `apps/backend/tests/unit/devices/test_settings_client.py`, `test_speaker_settings_service.py`, `api/test_settings_routes.py`. Hardware: `apps/frontend/tests/hardware-pw/speaker-settings.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T102 — Bluetooth: Kopplungsmodus starten und gekoppelte Geräte löschen

| | |
|---|---|
| **Was wurde geändert** | Auf der Einstellungsseite gibt es die Karte „Bluetooth“ mit „Neues Gerät koppeln“ (Knopf „Koppeln starten“) und „Gekoppelte Geräte“ (Knopf „Liste löschen“, Hinweis „Löscht alle gekoppelten Geräte“). Das Löschen fragt an derselben Stelle nach („Abbrechen“ / „Löschen“), ohne Box über der Seite. |
| **Altes Verhalten** | Die Bluetooth-Quelle schaltete nur Bluetooth als Quelle ein; einen Kopplungsmodus oder das Löschen der Liste gab es in OCT nicht. |
| **Vorher** | Ein Lautsprecher mit Bluetooth und ein Handy, das schon einmal mit ihm gekoppelt war. |

**Schritte**
1. „Koppeln starten“ tippen und am Handy nach Bluetooth-Geräten suchen.
2. „Liste löschen“ tippen, dann „Abbrechen“.
3. Erneut „Liste löschen“, dann „Löschen“. Danach am Handy verbinden.

**Erwartet**
- Schritt 1: Der Lautsprecher meldet sich im Kopplungsmodus (Ton/Licht) und erscheint am Handy.
- Schritt 2: Die Frage verschwindet, nichts wird gelöscht.
- Schritt 3: „Liste gelöscht. Geräte müssen neu gekoppelt werden.“; das Handy verbindet sich erst nach neuem Koppeln.

**Automatisch:** `apps/frontend/src/pages/SpeakerSettings.test.tsx`, `apps/backend/tests/unit/devices/test_speaker_settings_service.py`. Hardware: Kopplung und Löschen bisher nicht am Gerät geprüft.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T103 — Neu starten: eigene Seite mit Bestätigung, ohne Dialog

| | |
|---|---|
| **Was wurde geändert** | Zahnrad → „Neu starten“ öffnet eine eigene Seite, die selbst die Bestätigung ist („Abbrechen“ / „Neu starten“). Danach zeigt sie, dass OCT auf den Lautsprecher wartet, und am Ende „Wieder da“ (oder einen Fehler mit „Erneut versuchen“) und einen Link zurück. |
| **Altes Verhalten** | Ein Neustart war nur im Einrichtungs-Assistenten möglich. |
| **Vorher** | Ein erreichbarer Lautsprecher. |

**Schritte**
1. Zahnrad → „Neu starten“, dann „Abbrechen“.
2. Erneut öffnen und „Neu starten“ tippen; warten.

**Erwartet**
- Schritt 1: Zurück auf „Geräte“, nichts passiert.
- Schritt 2: Der Lautsprecher startet neu (etwa 1–2 Minuten); die Seite zeigt das Warten und danach, dass er wieder da ist. Kein Fenster legt sich über die Seite.

**Automatisch:** `apps/frontend/src/pages/DeviceRestart.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/speaker-settings.spec.ts` startet den Lautsprecher nicht neu; Neustart am Gerät noch nicht geprüft.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T104 — Diagnose springt zum Lautsprecher

| | |
|---|---|
| **Was wurde geändert** | Zahnrad → „Diagnose“ öffnet die Diagnose, scrollt zum gewählten Lautsprecher und hebt ihn hervor; der Link oben heißt dann „Zurück zu <Name>“ statt „Info“. (Die frühere dritte Karte „Lautsprecher-Einstellungen“ in der Assistenten-Auswahl gibt es nicht mehr: die ganze Auswahlseite ist entfallen, siehe T121.) |
| **Altes Verhalten** | Die Diagnose öffnete immer oben. |
| **Vorher** | Mindestens zwei Lautsprecher. |

**Schritte**
1. Auf „Geräte“ beim unteren Lautsprecher Zahnrad → „Diagnose“.
2. „Zurück zu <Name>“ antippen.
3. Über „Info“ → „Diagnose“ öffnen.

**Erwartet**
- Schritt 1: Die Diagnose steht beim gewählten Lautsprecher, sein Abschnitt ist hervorgehoben. Oben steht „Zurück zu <Name>“.
- Schritt 2: „Geräte“ mit diesem Lautsprecher.
- Schritt 3: Oben steht weiter „Info“.

**Automatisch:** `apps/frontend/src/pages/Diagnostics.test.tsx`, `apps/frontend/src/components/BackToDevice.test.tsx`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T121 — Keine Auswahlseite mehr: jeder Zahnrad-Punkt führt direkt ans Ziel

| | |
|---|---|
| **Was wurde geändert** | Die Seite „Was möchten Sie tun?“ mit den Karten „Setup-Assistent“, „Lautsprecher-Einstellungen“ und „Wiederherstellungs-Assistent“ ist entfernt. Zahnrad → „Einrichtung starten“ öffnet sofort den ersten Schritt der Einrichtung („USB-Stick vorbereiten“), „Wiederherstellen“ sofort die Wahl der Wiederherstellungsart. Wer den Assistenten ohne Zahnrad öffnet (z. B. „Manuell einrichten“ auf der Startseite ohne gefundene Lautsprecher, alte Lesezeichen), landet ebenfalls direkt in der Einrichtung des zuletzt gewählten bzw. ersten Lautsprechers. „Zurück“ im ersten Schritt der Wiederherstellung führt zurück auf „Geräte“ zu diesem Lautsprecher (früher zur Auswahlseite). |
| **Altes Verhalten** | Ohne `mode` in der Adresse erschien zuerst die Auswahlseite mit drei Karten; „Zurück“ in der Wiederherstellung führte dorthin. |
| **Vorher** | Ein Lautsprecher, Handy (320 px) und Desktop. Nichts wird am Lautsprecher gestartet. |

**Schritte**
1. Auf „Geräte“ Zahnrad → „Einrichtung starten“.
2. Oben „Zurück zu <Name>“ antippen. Dann Zahnrad → „Wiederherstellen“.
3. Unten „Zurück“ antippen.
4. In der Adresszeile `/setup-wizard` (ohne weitere Angaben) öffnen.

**Erwartet**
- Schritt 1: Sofort „USB-Stick vorbereiten“ mit Fortschrittsleiste; keine Seite „Was möchten Sie tun?“.
- Schritt 2: Sofort „Wiederherstellungstyp wählen“ mit „Saubere Wiederherstellung“ und „Aus Backup wiederherstellen“.
- Schritt 3: „Geräte“, derselbe Lautsprecher ist ausgewählt. Nichts wurde wiederhergestellt.
- Schritt 4: Direkt „USB-Stick vorbereiten“ für den zuletzt gewählten Lautsprecher; kein seitliches Scrollen bei 320 px.

**Automatisch:** `apps/frontend/tests/unit/pages/SetupWizard.test.tsx`, `apps/frontend/tests/e2e/restore-wizard.cy.ts`, `apps/frontend/tests/e2e/wizard-full-flow.cy.ts`. Hardware: `apps/frontend/tests/hardware-pw/gear-direct-and-clock.spec.ts` (noch nicht gelaufen), angepasst: `wizard-pairing.spec.ts`, `restore-clean.spec.ts`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T122 — Uhrzeit des Lautsprechers von Hand stellen

> **Überholt durch T133:** Das Stellen der Uhr von Hand („Von Hand stellen“) und „Mit OCT abgleichen“ gibt es nicht mehr. Die Uhr wird nur noch angezeigt. Diesen Test nicht mehr ausführen.

| | |
|---|---|
| **Was wurde geändert** | Auf der Seite „Lautsprecher-Einstellungen“ (Karte „Uhr“) gibt es unter „Uhrzeit stellen“ / „Mit OCT abgleichen“ die neue Zeile „Von Hand stellen“: Felder „Datum“ und „Uhrzeit“ (Stunde : Minute) und der Knopf „Stellen“. Vorbelegt ist die Uhrzeit, die der Lautsprecher gerade meldet. Nach „Stellen“ schreibt OCT Datum und Uhrzeit auf den Lautsprecher, liest sie zurück und zeigt kurz „Gespeichert“; die Zeile darüber zeigt dann „Am Lautsprecher: <neue Uhrzeit>“. Ein leeres Datum oder ein Jahr außerhalb 2000–2099 wird nicht gesendet; unter den Feldern steht „Bitte ein Datum von 2000 bis 2099 wählen“. Übernimmt der Lautsprecher die Zeit nicht, erscheint der Fehler mit „Erneut versuchen“. |
| **Altes Verhalten** | Die Uhr ließ sich nur mit „Mit OCT abgleichen“ auf die Zeit des OCT-Servers stellen. |
| **Vorher** | Ein Lautsprecher mit Display (SoundTouch 20/30 oder Wave). |

**Schritte**
1. Zahnrad → „Lautsprecher-Einstellungen“, Karte „Uhr“ ansehen.
2. Datum leeren (oder 31.12.1999 eingeben) und „Stellen“ tippen.
3. Datum 24.12.2026, Uhrzeit 18 : 30 wählen, „Stellen“ tippen. Display des Lautsprechers ansehen.
4. „Mit OCT abgleichen“ tippen.
5. Lautsprecher vom Strom trennen, Seite neu laden.

**Erwartet**
- Schritt 1: „Von Hand stellen“ mit Datum, Stunde, Minute und „Stellen“; vorbelegt mit der Uhrzeit des Lautsprechers. Bei 320 px stehen die Felder untereinander, nichts ragt heraus.
- Schritt 2: Rot umrandetes Datum und der Satz „Bitte ein Datum von 2000 bis 2099 wählen“; am Lautsprecher ändert sich nichts.
- Schritt 3: Im Knopf kurz „Wird gestellt …“, danach „Gespeichert“; oben „Am Lautsprecher: 18:30“; das Display zeigt 18:30.
- Schritt 4: Die Uhr springt zurück auf die aktuelle Zeit.
- Schritt 5: Gelber Hinweis, alle Felder und Knöpfe gesperrt.

**Automatisch:** `apps/frontend/src/pages/SpeakerSettings.test.tsx`, `apps/frontend/src/api/speakerSettings.test.ts`, `apps/backend/tests/unit/devices/test_speaker_settings_service.py`, `apps/backend/tests/unit/devices/api/test_settings_routes.py`, `apps/backend/tests/unit/devices/test_settings_client.py`. Hardware: `apps/frontend/tests/hardware-pw/gear-direct-and-clock.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T123 — Zeichen am Zahnrad: kleiner, mit Abstand zum Rand

| | |
|---|---|
| **Was wurde geändert** | Das Zeichen am Zahnrad ist ein Kreis von 16 px (vorher 20 px) mit einem schlichten Symbol von 10 px, das auf allen Seiten 3 px Abstand zum Kreisrand hält. Statt gerahmter Symbole (Kreis im Kreis, Dreieck im Kreis) stehen dort nur noch „!“ (Einrichtung nötig, alte Einrichtung), „×“ (fehlgeschlagen), Sanduhr (läuft), „?“ (unbekannt) und WLAN-aus (nicht erreichbar). Ein schmaler Ring in Kartenfarbe trennt es vom Zahnrad. Im Menü selbst bleiben die bisherigen Symbole. |
| **Altes Verhalten** | 20-px-Kreis mit 12-px-Symbol, das fast bis an den Rand reichte; gerahmte Symbole wirkten wuchtig. |
| **Vorher** | Lautsprecher in verschiedenen Zuständen (z. B. einer nicht eingerichtet, einer vom Strom getrennt). Handy (320 px) und Desktop; unter Windows zusätzlich „Kontrastdesign“ einschalten. |

**Schritte**
1. Auf „Geräte“ die Zahnräder der Lautsprecher nacheinander ansehen (nah heranzoomen).
2. Mit eingeschaltetem Kontrastdesign wiederholen.

**Erwartet**
- Schritt 1: Jedes Zeichen ist klein und ruhig; das Symbol berührt den Kreisrand nicht und sitzt mittig. Ein eingerichteter Lautsprecher hat kein Zeichen.
- Schritt 2: Das Zeichen bleibt als umrandeter Kreis mit Symbol sichtbar.

**Automatisch:** `apps/frontend/src/components/DeviceGearMenu.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/gear-direct-and-clock.spec.ts` (misst Kreis, Symbol und Abstand; noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T124 — Auswahl ohne Haken: Chips, Auswahlkarten, Sprachliste

| | |
|---|---|
| **Was wurde geändert** | Gewählte Optionen zeigen keinen Haken mehr. Chips (z. B. „24 h“ / „12 h“ in den Lautsprecher-Einstellungen) sind blau getönt mit kräftigerem blauem Rand. Die Auswahlkarten in der Einrichtung (Schritt „Strom trennen“: dauerhaft / vorübergehend) zeigen die Wahl nur über Rahmen und Tönung. In der Sprachauswahl hat die aktive Sprache eine Tönung und links einen blauen Balken. Kontrollkästchen (z. B. Multiroom, Wecker-Lautsprecher) behalten ihren Haken. |
| **Altes Verhalten** | Gewählte Chips, die Auswahlkarten und die aktive Sprache trugen zusätzlich einen Haken. |
| **Vorher** | Ein eingerichteter Lautsprecher mit Uhr-Anzeige. Handy (320 px) und Desktop; unter Windows zusätzlich „Kontrastdesign“. |

**Schritte**
1. Zahnrad → „Lautsprecher-Einstellungen“ → bei „Zeitformat“ zwischen „24 h“ und „12 h“ wechseln.
2. Sprachauswahl oben rechts öffnen.
3. Einrichtung bis zum Schritt „Strom trennen“ öffnen und beide Karten nacheinander wählen.
4. Schritte 1–3 mit Kontrastdesign wiederholen.

**Erwartet**
- Schritte 1–3: Kein Haken; die Wahl ist an Tönung und Rand (Sprachliste: Balken links) klar erkennbar.
- Schritt 4: Die Wahl bleibt erkennbar (hervorgehobene Fläche bzw. Rahmen).

**Automatisch:** `apps/frontend/tests/unit/LanguageSelector.test.tsx`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T125 — Medienserver: Ordner mit Cover zeigen nur das Cover, Namen bündig

| | |
|---|---|
| **Was wurde geändert** | Jede Zeile hat eine Bild-Spalte von 40 px: das Cover, wenn der Medienserver eins liefert, sonst das Ordner- bzw. Noten-Symbol. Namen und zweite Zeile beginnen dadurch in allen Zeilen an derselben Stelle. |
| **Altes Verhalten** | Ordner mit Cover zeigten Cover **und** Ordner-Symbol nebeneinander; ihre Namen standen weiter rechts als die der Ordner ohne Cover. |
| **Vorher** | Ein Medienserver mit Alben, von denen einige ein Cover haben (z. B. „Albums“-Ansicht). Handy (320 px). |

**Schritte**
1. Lautsprecher → Preset belegen → DLNA → in einen Ordner mit Alben wechseln, in dem einige Alben ein Cover haben.

**Erwartet**
- Alben mit Cover zeigen nur das Cover, ohne Ordner-Symbol daneben.
- Alle Namen („00-20 Best Movie Soundtracks“, „00-40 Licks“ …) und die Zeile „N Titel“ beginnen bündig untereinander.

**Automatisch:** `apps/frontend/tests/unit/DlnaBrowser.test.tsx` („a folder with cover shows the cover …“).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T126 — Lautsprecher-Einstellungen: „antwortet nicht“ nur, wenn der Lautsprecher wirklich weg ist

| | |
|---|---|
| **Was wurde geändert** | OCT fragt die Einstellungen des Lautsprechers nicht mehr alle gleichzeitig ab, sondern höchstens zwei auf einmal. Zuerst prüft OCT mit einer einzigen Abfrage (`/info`), ob der Lautsprecher antwortet. Nur wenn diese Abfrage scheitert, zeigt die Seite „Der Lautsprecher antwortet nicht“. Antwortet danach eine einzelne Einstellung nicht (Zeitüberschreitung, Verbindung abgebrochen), gilt nur diese Einstellung als „nicht unterstützt“ und wird ausgeblendet; alles andere erscheint. Einstellungen, die der Lautsprecher in seiner Liste `/supportedURLs` nicht nennt (Balance, Klangregler, Pegel, Audiomodus), fragt OCT gar nicht erst ab. Fällt der Lautsprecher mitten in der Abfrage aus, wird nichts gespeichert. |
| **Altes Verhalten** | OCT stellte zwölf Abfragen gleichzeitig. Hing auch nur eine davon (z. B. bei der SoundTouch Portable), zeigte die Seite „Der Lautsprecher antwortet nicht“, obwohl der Lautsprecher spielte und auf alles andere reagierte. |
| **Vorher** | Der Lautsprecher, bei dem der Fehler auftrat (SoundTouch Portable), ist eingeschaltet und spielt oder reagiert in OCT. Zugang zum Log des OCT-Servers (z. B. `docker logs <container>`). |

**Schritte**
1. Zahnrad → „Lautsprecher-Einstellungen“ öffnen.
2. Unten auf „Erneut prüfen“ tippen (fragt den Lautsprecher neu ab).
3. Im Log des OCT-Servers nach Zeilen mit `Speaker settings` suchen (z. B. `docker logs <container> 2>&1 | grep "Speaker settings"`).
4. Lautsprecher vom Strom trennen, eine Minute warten, Seite neu laden.

**Erwartet**
- Schritte 1–2: Die Seite zeigt die Einstellungen, die der Lautsprecher kann (mindestens Sprache oder „Automatisch ausschalten“); kein „Der Lautsprecher antwortet nicht“. Das Laden kann einige Sekunden dauern.
- Schritt 3: Eine Zeile `Speaker settings probe on <IP>: supported …; endpoints not supported: …` nennt, was erkannt wurde und welche Abfragen warum fehlten (z. B. `HTTP 404`, `ReadTimeout`, `… not in /supportedURLs`). Für jede Abfrage, die nicht antwortete, steht zusätzlich `Speaker settings: /<Pfad> on <IP> did not answer (<Fehlerart>), treated as not supported`.
- Schritt 4: Jetzt erscheint „Der Lautsprecher antwortet nicht“ (bzw. der gelbe Hinweis mit gesperrten Feldern); im Log steht `Speaker settings: /info on <IP> did not answer (…), speaker unreachable`.
- Bei einem Fehler bitte alle Log-Zeilen mit `Speaker settings` aus Schritt 3 mitschicken.

**Automatisch:** `apps/backend/tests/unit/devices/test_settings_client.py`, `apps/backend/tests/unit/devices/test_speaker_settings_service.py`. Hardware: `apps/frontend/tests/hardware-pw/speaker-settings.spec.ts` („a speaker that answers OCT is not shown as unreachable …“, noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T127 — Zahnrad-Menü: Einträge reagieren auf die Maus

| | |
|---|---|
| **Was wurde geändert** | Das Zahnrad-Menü hat jetzt dieselbe Grundfarbe wie die Sprachauswahl oben rechts. Fährt die Maus über einen Eintrag (oder steht die Tastatur-Auswahl darauf), wird die Zeile sichtbar heller hinterlegt, Text und Symbol werden weiß. Im Kontrastmodus von Windows bekommt der Eintrag stattdessen einen Rahmen. |
| **Altes Verhalten** | Die Zeile wurde beim Überfahren nur minimal heller; der Unterschied war praktisch nicht zu sehen. |
| **Vorher** | OCT im Browser am Rechner (mit Maus), ein Lautsprecher in der Liste. |

**Schritte**
1. Auf der Gerätekarte auf das Zahnrad klicken.
2. Mit der Maus langsam über „Lautsprecher-Einstellungen“, „Wiederherstellen“, „Diagnose“ und „Neu starten“ fahren.
3. Menü mit Esc schließen, Zahnrad wieder öffnen, mit den Pfeiltasten durch die Einträge gehen.

**Erwartet**
- Schritt 2: Die Zeile unter der Maus ist deutlich heller hinterlegt (so wie in der Sprachauswahl), Text und Symbol werden weiß; die anderen Zeilen bleiben unverändert.
- Schritt 3: Der gerade gewählte Eintrag ist genauso hinterlegt und hat zusätzlich den hellblauen Fokusrahmen.

**Automatisch:** `apps/frontend/tests/unit/narrowScreenPolish.test.ts` („gear menu items show hover and focus“). Hardware: `apps/frontend/tests/hardware-pw/narrow-polish.spec.ts` („T127 …“, noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T128 — Obere Navigation auf dem Handy: keine Beschriftung ragt heraus

| | |
|---|---|
| **Was wurde geändert** | Bis 480 px Breite zeigt die Navigation nur Symbole; allein der aktive Eintrag trägt seine Beschriftung und wird nie schmaler als diese. Unter 375 px (z. B. 320 px) passt auch die aktive Beschriftung in keiner Sprache neben vier Symbole und die Sprachauswahl; dort zeigt die Navigation nur Symbole, der aktive Eintrag bleibt blau hinterlegt und unterstrichen. Jeder Eintrag nennt seinen Namen als Tooltip und für Screenreader. |
| **Altes Verhalten** | Bei 320 px ragte die aktive Beschriftung „Einstellungen“ links und rechts über die blaue Fläche hinaus. Zwischen 361 und etwa 460 px standen alle fünf Beschriftungen da und liefen ineinander. |
| **Vorher** | Handy mit 320 px Breite (oder Browser-Fenster auf 320 px und 383 px verkleinert). |

**Schritte**
1. Bei 320 px nacheinander „Geräte“, „Zonen“, „Wecker“, „Einstellungen“ und „Info“ antippen.
2. Dasselbe bei 383 px.
3. Sprache oben rechts auf „Português (Brasil)“ stellen und Schritt 2 wiederholen; danach zurück auf Deutsch.
4. Am Rechner mit der Maus kurz auf einem Symbol stehen bleiben.

**Erwartet**
- Schritt 1: Nur Symbole; der aktive Eintrag ist blau hinterlegt und unterstrichen. Nichts ragt über eine Fläche hinaus, nichts ist abgeschnitten.
- Schritte 2–3: Nur der aktive Eintrag zeigt seinen Namen („Einstellungen“, „Configurações“) vollständig innerhalb der blauen Fläche; die übrigen Einträge sind Symbole.
- Schritt 4: Ein Tooltip nennt den Namen des Eintrags.

**Automatisch:** `apps/frontend/tests/unit/narrowScreenPolish.test.ts` („top navigation fits its labels on phones“), `apps/frontend/tests/unit/Navigation.test.tsx` („every entry carries its label as tooltip …“). Hardware: `apps/frontend/tests/hardware-pw/narrow-polish.spec.ts` („T128 …“, noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T129 — Quellendialog: abgeschnittene Namen zeigen den ganzen Text als Tooltip

| | |
|---|---|
| **Was wurde geändert** | Jeder Text im Quellendialog, der mit „…“ gekürzt wird, trägt den ganzen Text als Tooltip: Titel und zweite Zeile (Interpret · Album) der Medienserver-Treffer und -Titel, Ordnernamen, die Zeile „Ganzer Ordner · N Titel“, Sendername und Land bei TuneIn/Radio-Browser, Preset-Namen im Fenster „Preset wählen“ und der Interpret in der Preset-Zeile. Ordner-Treffer der Medienserver-Suche haben keinen Pfeil „›“ mehr (wie die Ordner in der Liste), ihr Name bekommt so fast die Breite eines Titels. |
| **Altes Verhalten** | Die zweite Zeile („MTV Allstars · 20 Ye…“), Land und Sendername hatten keinen Tooltip. Ein Ordner-Treffer mit Cover zeigte zusätzlich einen Pfeil, der Name schrumpfte bei 320 px auf „All I …“. |
| **Vorher** | Medienserver mit Titeln, deren Name, Interpret oder Album lang ist. OCT im Browser am Rechner mit Maus, Fenster auf 320 px verkleinert (am Handy gibt es keine Tooltips). |

**Schritte**
1. Gerätekarte → „Durchsuchen“ → DLNA → Medienserver öffnen → „Ganze Bibliothek“ → nach einem Titel suchen, dessen Name lang ist (z. B. „all i want“).
2. Mit der Maus auf einem gekürzten Titel, dann auf der gekürzten zweiten Zeile stehen bleiben.
3. Einen Ordner-Treffer (Album) mit Cover ansehen.
4. Quelle „Radio-Browser“ → nach einem Sender mit langem Namen suchen, auf Name und Land stehen bleiben.

**Erwartet**
- Schritt 2: Jeweils erscheint ein Tooltip mit dem ganzen Text der Zeile.
- Schritt 3: Cover, dann der Name (zwei Zeilen), dann „Abspielen“ und „Speichern“; kein Pfeil, der Name ist etwa so breit wie bei den Titeln darunter.
- Schritt 4: Tooltip mit dem ganzen Sendernamen bzw. Land.

**Automatisch:** `apps/frontend/tests/unit/DlnaBrowser.test.tsx` („cut-off hit lines keep their whole text as tooltip …“, „shows the artist on its own line …“), `RadioSearch.test.tsx` („result name and country carry …“), `RadioSearch.play.test.tsx`, `PresetRow.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/narrow-polish.spec.ts` („T129 + T130 …“, noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T130 — Medienserver: Knopf „Zu allen Alben“ statt Ordner-Symbol

| | |
|---|---|
| **Was wurde geändert** | Der Knopf rechts in der Pfadzeile (neben z. B. „Albums“), der in den Album-Ordner des Medienservers springt, zeigt jetzt ein Album-Symbol (Plattenhülle mit Scheibe, eine zweite Hülle dahinter) statt eines Ordners. Er heißt „Zu allen Alben“ – als Tooltip, für Screenreader und am breiten Bildschirm als Beschriftung. Was er tut, ist unverändert. |
| **Altes Verhalten** | Ein Ordner-Symbol ohne Tooltip, das wie die Ordner der Liste aussah; am Rechner hieß es „Albumansicht öffnen“. |
| **Vorher** | Ein Medienserver mit Album-Ordner (z. B. MiniDLNA, Synology). |

**Schritte**
1. Gerätekarte → „Durchsuchen“ → DLNA → Medienserver öffnen.
2. Handy (320 px): auf das Symbol rechts in der Pfadzeile schauen; am Rechner mit der Maus darauf stehen bleiben.
3. Darauf tippen.

**Erwartet**
- Schritt 2: Album-Symbol statt Ordner; Tooltip „Zu allen Alben“. Am breiten Bildschirm steht „Zu allen Alben“ neben dem Symbol.
- Schritt 3: Die Liste aller Alben des Servers öffnet sich (wie bisher). Hat der Server keinen Album-Ordner, verschwindet der Knopf (wie bisher).

**Automatisch:** `apps/frontend/tests/unit/DlnaAlbumView.test.tsx` („album button says where it goes …“). Hardware: `apps/frontend/tests/hardware-pw/narrow-polish.spec.ts` („T129 + T130 …“, noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T131 — Uhrzeit: richtiger Monat, Abgleich mit OCT klappt

> **Teilweise überholt durch T133:** Die Schritte zum Stellen und Abgleichen (Schritte 2–4) entfallen, weil OCT die Uhr nicht mehr stellt. Gültig bleibt nur das richtige Lesen des Monats (Monat ab 0); es wird automatisch geprüft (`test_clock_month_is_zero_based`). Auf der Seite ist nur noch die Uhrzeit zu sehen, kein Datum.

| | |
|---|---|
| **Was wurde geändert** | Der Lautsprecher zählt Monate ab 0 (Dezember = 11). OCT las und schrieb den Monat bisher ab 1: Die Vorbelegung zeigte den Vormonat (21.11. statt 21.12.), „Mit OCT abgleichen“ und das Stellen eines Datums im richtigen Monat scheiterten mit „Der Lautsprecher hat den Wert nicht übernommen“, und ein Stellen im (falschen) Vormonat meldete „Gespeichert“, ohne etwas zu ändern. Jetzt rechnet OCT den Monat in beide Richtungen um. |
| **Altes Verhalten** | Siehe oben (beobachtet an „Mimis Box“, SoundTouch Portable). |
| **Vorher** | Ein Lautsprecher mit Uhr (z. B. SoundTouch Portable oder ST 20). Datum am Handy prüfen. |

**Schritte**
1. Zahnrad → „Lautsprecher-Einstellungen“ → Karte „Uhr“: unter „Von Hand stellen“ das vorbelegte Datum ansehen.
2. „Mit OCT abgleichen“ tippen.
3. Unter „Von Hand stellen“ eine Uhrzeit 10 Minuten später wählen, „Stellen“ tippen und das Display des Lautsprechers ansehen.
4. Wieder „Mit OCT abgleichen“.

**Erwartet**
- Schritt 1: Das Datum ist das heutige (richtiger Monat).
- Schritt 2: „Gespeichert“, kein Fehler; „Am Lautsprecher“ zeigt die aktuelle Uhrzeit.
- Schritt 3: „Gespeichert“; das Display zeigt die neue Uhrzeit.
- Schritt 4: Die Uhrzeit ist wieder die aktuelle.

**Automatisch:** `apps/backend/tests/unit/devices/test_settings_client.py` („test_clock_month_is_zero_based“). Hardware: `apps/frontend/tests/hardware-pw/gear-direct-and-clock.spec.ts`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T132 — Medienserver: Ordnernamen so hell wie Titel

| | |
|---|---|
| **Was wurde geändert** | Ordnernamen haben dieselbe Helligkeit wie Titelnamen; grau ist nur noch die zweite Zeile („12 Titel“, Interpret). |
| **Altes Verhalten** | Ordnernamen waren grau wie die zweite Zeile, Titelnamen weiß. |
| **Vorher** | Ein Medienserver mit Ordnern und Titeln in einer Liste. |

**Schritte**
1. Preset belegen → DLNA → einen Ordner öffnen, der Unterordner und Titel enthält; die Suche „Ganze Bibliothek“ mit einem Ordner-Treffer ausprobieren.

**Erwartet**
- Ordner- und Titelnamen gleich hell; „N Titel“ / „N Einträge“ und der Interpret gleich grau.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T133 — Uhr des Lautsprechers: nur noch anzeigen, nicht mehr stellen

| | |
|---|---|
| **Was wurde geändert** | Auf der Seite „Lautsprecher-Einstellungen“ (Karte „Uhr“) zeigt die Zeile „Uhrzeit am Lautsprecher“ nur noch die Uhrzeit, die der Lautsprecher meldet (z. B. „14:05“), mit dem Hinweis „Stellt der Lautsprecher selbst über das Internet.“ Der Knopf „Mit OCT abgleichen“ und die Zeile „Von Hand stellen“ (Datum, Stunde, Minute, „Stellen“) sind entfernt. Grund: Der Lautsprecher stellt seine Uhr nach dem Start selbst über das Internet; das Stellen von außen wird von der SoundTouch Portable abgelehnt und war nie verlässlich. „Uhrzeit anzeigen“ und „Zeitformat“ bleiben unverändert. Kann der Lautsprecher die Uhrzeit nicht melden, steht dort „Nicht lesbar“. |
| **Altes Verhalten** | „Uhrzeit stellen“ mit „Mit OCT abgleichen“ und darunter „Von Hand stellen“; an „Mimis Box“ (SoundTouch Portable) stand „Gespeichert“, die Uhrzeit änderte sich aber nicht. |
| **Vorher** | Ein Lautsprecher mit Uhr (z. B. SoundTouch Portable, ST 20/30 oder Wave), mit Internet verbunden. |

**Schritte**
1. Zahnrad → „Lautsprecher-Einstellungen“, Karte „Uhr“ ansehen.
2. Die angezeigte Uhrzeit mit der Uhr am Handy vergleichen.
3. Fenster auf Handybreite (320 px) verkleinern oder am Handy öffnen.

**Erwartet**
- Schritt 1: Zeilen „Uhrzeit anzeigen“, „Zeitformat“ und „Uhrzeit am Lautsprecher“ mit der Uhrzeit rechts und dem Hinweis „Stellt der Lautsprecher selbst über das Internet.“ Kein Knopf „Mit OCT abgleichen“, keine Felder für Datum oder Uhrzeit, kein Knopf „Stellen“.
- Schritt 2: Die Uhrzeit stimmt mit der Uhr am Handy überein (höchstens eine Minute Abweichung, Stand beim Laden der Seite).
- Schritt 3: Text und Uhrzeit passen in die Karte, nichts ragt heraus.

**Automatisch:** `apps/frontend/src/pages/SpeakerSettings.test.tsx`, `apps/backend/tests/unit/devices/test_settings_client.py`, `apps/backend/tests/unit/devices/api/test_settings_routes.py`. Hardware: `apps/frontend/tests/hardware-pw/gear-direct-and-clock.spec.ts` („the speaker clock is shown read only …“, noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T114 — Sleep-Timer: 30/60/90 wählen, Uhrzeit sehen, mit „Start“ stellen

| | |
|---|---|
| **Was wurde geändert** | Ein Tipp auf „Sleep-Timer“ öffnet darunter ein Feld; die beiden Knöpfe bleiben stehen. Oben „Ausschalten in“ mit 30 Min., 60 Min. und 90 Min. (30 ist vorgewählt). Darunter − , die **Uhrzeit, zu der der Lautsprecher ausgeht** (z. B. 23:41), + und „Start“. Ein Zeitknopf wählt nur aus und wird hervorgehoben; gestellt wird erst mit „Start“. − und + ändern um je 1 Minute (1 bis 240 Minuten). Bleibt das Feld offen, wandert die Uhrzeit mit jeder Minute mit. Ein zweiter Tipp auf „Sleep-Timer“ (oder Esc) schließt das Feld. |
| **Altes Verhalten** | Die Zeile wurde zur Auswahl 15/30/60/90/…/×; ein Tipp auf eine Zahl stellte den Timer sofort. Für andere Zeiten gab es „…“ mit einem Zahlenfeld (Minuten), eine Uhrzeit wurde nie gezeigt. |
| **Vorher** | Ein Lautsprecher, der Radio spielt, leise. Browser bei 320 px, 383 px und am Desktop. |

**Schritte**
1. „Sleep-Timer“ antippen und auf die Uhr schauen.
2. „90 Min.“ antippen.
3. Zweimal „+“ antippen.
4. Eine Minute warten, ohne etwas zu tippen.
5. „Start“ antippen.

**Erwartet**
- Schritt 1: „30 Min.“ ist hervorgehoben, in der Mitte steht die Uhrzeit in 30 Minuten (24-Stunden-Format). Nichts ragt aus der Karte, jeder Knopf ist mindestens fingerbreit.
- Schritt 2: „90 Min.“ ist hervorgehoben, „30 Min.“ nicht mehr; die Uhrzeit springt 60 Minuten weiter. Der Timer läuft noch **nicht** (der Knopf heißt weiter „Sleep-Timer“).
- Schritt 3: die Uhrzeit steigt um 2 Minuten, kein Zeitknopf ist mehr hervorgehoben.
- Schritt 4: die Uhrzeit springt um eine Minute weiter.
- Schritt 5: das Feld schließt, der Knopf zählt ab 92:00 herunter.

**Automatisch:** `apps/frontend/tests/unit/TimerPills.test.tsx`, `src/components/DeviceTimers.test.tsx`. Hardware: `tests/hardware-pw/sleep-timer-pills.spec.ts` (angepasst, noch nicht auf dem Testlautsprecher gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T115 — Wake-Timer: 1/4/8 Std. wählen, Einschaltzeit sehen, mit „Start“ stellen

| | |
|---|---|
| **Was wurde geändert** | Gleicher Aufbau wie beim Sleep-Timer: „Einschalten in“ mit 1 Std., 4 Std. und 8 Std. (1 Std. vorgewählt), darunter −, die **Uhrzeit, zu der der Lautsprecher angeht**, + und „Start“. − und + gehen in Viertelstunden (z. B. von 07:11 auf 07:15, dann 07:30). Der Link „Täglich? Wecker einrichten“ steht darunter. |
| **Altes Verhalten** | 1h/2h/4h/8h stellten sofort; für eine Uhrzeit gab es ein eigenes Uhr-Symbol mit −/+ ab 06:30. |
| **Vorher** | Ein Lautsprecher (Zustand egal). |

**Schritte**
1. „Wake-Timer“ antippen.
2. „8 Std.“ antippen.
3. Einmal „+“ antippen, dann „Start“.
4. Den Knopf (jetzt mit Uhrzeit) antippen und „Löschen“ wählen.

**Erwartet**
- Schritt 1: „1 Std.“ hervorgehoben, Uhrzeit = jetzt + 1 Stunde.
- Schritt 2: Uhrzeit = jetzt + 8 Stunden; noch nichts gestellt.
- Schritt 3: die Uhrzeit springt auf die nächste Viertelstunde, „8 Std.“ ist nicht mehr hervorgehoben; nach „Start“ zeigt der Wake-Knopf genau diese Uhrzeit.
- Schritt 4: der Knopf heißt wieder „Wake-Timer“.

**Automatisch:** `apps/frontend/tests/unit/TimerPills.test.tsx`. Hardware: neu `tests/hardware-pw/wake-timer-panel.spec.ts` (noch nicht auf dem Testlautsprecher gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T116 — Letzte Minute des Sleep-Timers: Hinweis nennt den gelben Timer

| | |
|---|---|
| **Was wurde geändert** | Unter den Timern steht in der letzten Minute: „Die Lautstärke sinkt. Gelben Timer „Leiser“ antippen, dann „Abbrechen“ – die Lautstärke kommt zurück.“ Der gelb umrandete Knopf „Leiser · 0:42“ bleibt immer vollständig lesbar (der Wake-Knopf daneben gibt Platz ab). |
| **Altes Verhalten** | „Die Lautstärke sinkt. „Abbrechen“ stellt sie wieder her.“ – ein Knopf „Abbrechen“ war aber nicht zu sehen. |
| **Vorher** | Ein Lautsprecher, der Radio spielt, leise. |

**Schritte**
1. Sleep-Timer stellen: „Sleep-Timer“, „30 Min.“, so oft „−“, bis die Uhrzeit 2 Minuten nach jetzt zeigt, „Start“.
2. Warten, bis der Knopf gelb „Leiser · 0:…“ zeigt; den Hinweis lesen (auch bei 320 px).
3. Den gelben Knopf antippen, dann „Abbrechen“.

**Erwartet**
- Schritt 2: der Hinweis nennt den gelben Timer „Leiser“ und „Abbrechen“; der gelbe Knopf ist nicht abgeschnitten.
- Schritt 3: der Timer ist weg, die Lautstärke geht auf den Wert vor dem Leiserwerden zurück.

**Automatisch:** `src/components/DeviceTimers.test.tsx`. Hardware: `tests/hardware-pw/sleep-timer-pills.spec.ts` prüft den Hinweistext und die zurückgeholte Lautstärke (noch nicht auf dem Testlautsprecher gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T105 — Wecker: eigene Bearbeitungsansicht mit Zusammenfassungszeilen

| | |
|---|---|
| **Was wurde geändert** | „Neuer Wecker“ und „Bearbeiten“ öffnen eine eigene Ansicht (Adresse `/alarms/new` bzw. `/alarms/<Nr.>`); die Weckerliste ist dabei ausgeblendet, oben steht „‹ Wecker“. Unter der großen Uhrzeit stehen Zeilen „Wiederholen“, „Lautsprecher“, „Preset“, „Ausschalten nach (Min.)“ mit dem aktuellen Wert rechts; ein Tipp klappt die Zeile auf (immer nur eine). „Wiederholen“ bietet Einmalig, Werktags, Wochenende, Täglich und Eigene Tage (nur dort erscheinen die Tage). „Ausschalten nach (Min.)“: 15 · 30 · 60 · 90 · Nie. Der Schalter heißt „Langsam lauter“. Unten „Abbrechen“ und „Speichern“ nebeneinander, „Wecker löschen“ abgesetzt darunter. Ein neuer Wecker wiederholt sich zunächst werktags. |
| **Altes Verhalten** | Das Formular erschien über der Liste, der bearbeitete Wecker war doppelt zu sehen; nur „Einmalig/Wochentage“; Dauer „Ohne“; drei Knöpfe verschiedener Breite nebeneinander, „Wecker löschen“ direkt neben „Speichern“. |
| **Vorher** | OCT mit mindestens einem Lautsprecher; Seite „Wecker“. |

**Schritte**
1. „Neuer Wecker“ antippen.
2. Nacheinander die Zeilen „Wiederholen“, „Lautsprecher“, „Preset“, „Ausschalten nach (Min.)“ antippen.
3. Unter „Wiederholen“ „Eigene Tage“ wählen, alle Tage abwählen, dann „Mi“ wählen.
4. „Ausschalten nach (Min.)“ → „Nie“, dann „Speichern“.
5. Beim neuen Wecker „Bearbeiten“, dann „Abbrechen“.

**Erwartet**
- Schritt 1: Die Liste ist weg, oben „‹ Wecker“ und „Neuer Wecker“; „Wiederholen“ zeigt „Werktags“.
- Schritt 2: Es ist immer nur eine Zeile offen; die zuletzt geöffnete schließt die vorige.
- Schritt 3: Ohne Tag erscheint „Wähle mindestens einen Tag.“ und „Speichern“ ist gesperrt; mit „Mi“ zeigt die Zeile „Mi“.
- Schritt 4: Unter den Knöpfen steht „Spielt, bis du ihn ausschaltest.“; nach dem Speichern zeigt die Liste den Wecker und „Wecker gespeichert.“.
- Schritt 5: Zurück in der Liste, nichts geändert. Auf 320 px ragt nichts heraus.

**Automatisch:** `apps/frontend/src/pages/Alarms.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/alarm-editor.spec.ts` (noch nicht auf dem Testlautsprecher gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T106 — Ein Wecker für mehrere Lautsprecher, auch einen gerade offline

| | |
|---|---|
| **Was wurde geändert** | Unter „Lautsprecher“ ist eine Liste mit Häkchen; mehrere Lautsprecher können gewählt werden. Ein nicht erreichbarer Lautsprecher bleibt wählbar, trägt das Schild „Offline“ und den Satz „<Name> spielt nur, wenn er zur Weckzeit erreichbar ist.“ (bei zugeklappter Zeile unter den Zeilen). Bei mehreren Lautsprechern zeigt „Preset“ „Nr. 2 · je Gerät“; aufgeklappt stehen unter jeder Nummer die Sender je Lautsprecher („Küche: Radio Paradise · Bad: FM4“, leere Plätze „leer“). In der Liste zeigt die Karte alle Lautsprecher und „Preset Nr. 2 · je Gerät“. |
| **Altes Verhalten** | Ein Wecker hatte genau einen Lautsprecher (Auswahlliste). Bestehende Wecker werden beim Update automatisch zu Weckern mit diesem einen Lautsprecher. |
| **Vorher** | OCT mit zwei Lautsprechern; einen davon vom Strom trennen und die Seite neu laden. |

**Schritte**
1. „Neuer Wecker“ → „Lautsprecher“ aufklappen.
2. Beide Lautsprecher ankreuzen, Zeile wieder zuklappen.
3. „Preset“ aufklappen.
4. Alle Häkchen entfernen.
5. Beide wieder ankreuzen, „Speichern“.

**Erwartet**
- Schritt 1: Der getrennte Lautsprecher hat das Schild „Offline“ und den Satz „… spielt nur, wenn er zur Weckzeit erreichbar ist.“.
- Schritt 2: Die Zeile zeigt beide Namen; darunter der gelbe Hinweis für den Offline-Lautsprecher.
- Schritt 3: Die Zeile zeigt „Nr. 1 · je Gerät“ und den Satz „Jeder Lautsprecher spielt sein eigenes Preset dieser Nummer.“; unter jeder Nummer die Sender beider Lautsprecher.
- Schritt 4: „Keiner gewählt“, „Wähle mindestens einen Lautsprecher.“, „Speichern“ gesperrt.
- Schritt 5: Die Karte in der Liste zeigt beide Lautsprecher und „Preset Nr. 1 · je Gerät“.

**Automatisch:** `apps/frontend/src/pages/Alarms.test.tsx`, `apps/backend/tests/unit/alarms/` (Migration, API, Service). Hardware: `apps/frontend/tests/hardware-pw/alarm-editor.spec.ts` mit `CYPRESS_HW_DEVICE_ID_2` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T107 — Mehrere Lautsprecher spielen zur Weckzeit gleichzeitig, jeder sein Preset

| | |
|---|---|
| **Was wurde geändert** | Zur Weckzeit startet OCT alle Lautsprecher des Weckers gleichzeitig; jeder spielt **sein eigenes** Preset der gewählten Nummer, mit eigener Lautstärke, „Langsam lauter“ und „Ausschalten nach“ je Lautsprecher. Ein nicht erreichbarer Lautsprecher hält die anderen nicht auf. Die Karte meldet das Ergebnis je Lautsprecher, z. B. „Zuletzt 18.12.2026, 07:00:00: Küche gespielt, Bad nicht erreichbar“ (gelb mit Warnsymbol). |
| **Altes Verhalten** | Nur ein Lautsprecher je Wecker, ein Ergebnis. |
| **Vorher** | Zwei Lautsprecher im Standby mit belegtem Preset 1; einer davon vom Strom getrennt. |

**Schritte**
1. Einen Wecker für beide Lautsprecher anlegen: „Einmalig“, Uhrzeit 2 Minuten nach jetzt, „Preset“ Nr. 1, „Ausschalten nach (Min.)“ „Nie“, speichern.
2. Bis zur Weckzeit warten, dann die Seite neu laden.
3. Den zweiten Lautsprecher wieder anschließen, Test mit beiden erreichbaren Lautsprechern wiederholen.

**Erwartet**
- Schritt 2: Der erreichbare Lautsprecher spielt sein Preset 1; die Karte meldet „… <Name> gespielt, <Name> nicht erreichbar“ und der Schalter „Wecker aktiv“ ist aus.
- Schritt 3: Beide spielen etwa gleichzeitig ihr jeweils eigenes Preset 1; die Karte meldet „Zuletzt …: gespielt“.

**Automatisch:** `apps/backend/tests/unit/alarms/test_service.py` (gleichzeitig, Teilerfolg, entfernter Lautsprecher). Hardware: `apps/frontend/tests/hardware-pw/alarm.spec.ts` (ein Lautsprecher, noch nicht gelaufen); der Lauf mit zwei Lautsprechern ist offen.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T108 — Wecker löschen: Bestätigung in der Ansicht, kein Dialog darüber

| | |
|---|---|
| **Was wurde geändert** | „Wecker löschen“ steht abgesetzt unter „Abbrechen“ und „Speichern“. Ein Tipp darauf öffnet keine Box über der Seite, sondern an derselben Stelle die Frage „Wecker 07:00 löschen?“ mit Tagen, Preset und Lautsprechern und den Knöpfen „Abbrechen“ (vorausgewählt) und „Löschen“; der Text endet mit „Der Wecker spielt danach nicht mehr.“ |
| **Altes Verhalten** | Ein Bestätigungsdialog legte sich über das Formular. |
| **Vorher** | Ein gespeicherter Wecker. |

**Schritte**
1. Beim Wecker „Bearbeiten“, dann „Wecker löschen“.
2. „Abbrechen“ in der Frage antippen.
3. Erneut „Wecker löschen“, dann in der Frage „Löschen“.

**Erwartet**
- Schritt 1: Die Frage erscheint in der Ansicht, rot umrandet; nichts verdeckt die Seite; der Fokus liegt auf „Abbrechen“.
- Schritt 2: Die Frage verschwindet, der Wecker bleibt.
- Schritt 3: Zurück in der Liste mit „Wecker gelöscht.“; der Wecker ist weg.

**Automatisch:** `apps/frontend/src/pages/Alarms.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/alarm-editor.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T109 — Quellenauswahl im Preset- und Abspiel-Dialog: eine Leiste mit Symbol und Name

| | |
|---|---|
| **Was wurde geändert** | Die Quellen stehen in einer gemeinsamen Leiste „TuneIn \| Radio-Browser \| Stream \| DLNA“, jede mit Symbol und Name. TuneIn und Radio-Browser haben dasselbe Radio-Symbol, Stream eine Schallwelle (siehe T117–T118). Die gewählte Quelle ist blau hinterlegt und umrandet und behält ihr Symbol. Die Leiste ist eine Auswahlgruppe: einmal mit Tab hinein, mit den Pfeiltasten wechseln. Der rosa gestrichelte Rahmen ist weg. |
| **Altes Verhalten** | Einzelne Text-Knöpfe „TuneIn“, „RadioBrowser“, „Stream-URL“, „DLNA“ ohne Symbole, mit gestricheltem Rahmen; auf dem Handy zwei Zeilen. |
| **Vorher** | Ein Lautsprecher in der Liste. |

**Schritte**
1. Auf der Gerätekarte „Durchsuchen“ antippen (320 px Breite, z. B. Handy hochkant).
2. Nacheinander „Radio-Browser“, „Stream“, „DLNA“, „TuneIn“ antippen.
3. Am Computer: mit Tab in die Leiste, dann Pfeil rechts und links drücken.
4. Unter Windows den Kontrastmodus einschalten und Schritt 2 wiederholen.

**Erwartet**
- Alle vier Quellen passen nebeneinander; kein Name ist abgeschnitten („Radio-Browser“ darf umbrechen); Schrift gut lesbar.
- Die gewählte Quelle ist blau hinterlegt und umrandet und behält ihr Symbol; der Inhalt darunter wechselt.
- Pfeiltasten wechseln die Quelle; ein Tab verlässt die Leiste.
- Im Kontrastmodus ist die gewählte Quelle deutlich umrandet.

**Automatisch:** `apps/frontend/tests/unit/RadioSearch.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/source-picker-save.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T110 — Sender speichern: „Speichern“ direkt in jeder Zeile

| | |
|---|---|
| **Was wurde geändert** | Jede Trefferzeile (TuneIn, Radio-Browser) hat einen Knopf „Speichern“ mit Diskettensymbol. Im Preset-Dialog („Preset 3 belegen“) speichert ein Tipp darauf den Sender sofort in dieses Preset, ohne Umweg über die Detailansicht und ohne Nachfrage, auch wenn das Preset schon belegt ist. Im Abspiel-Dialog stehen „Abspielen“ (blaues Symbol) und „Speichern“ nebeneinander; „Speichern“ fragt nach dem Preset-Platz. Ein Tipp auf den Sendernamen öffnet weiter die Detailansicht. |
| **Altes Verhalten** | Im Preset-Dialog musste man den Sender antippen, die Detailansicht abwarten und dort „Als Preset speichern“ wählen; im Abspiel-Dialog hieß der Knopf „Als Preset speichern“. |
| **Vorher** | Ein Lautsprecher mit einem freien und einem belegten Preset. |

**Schritte**
1. Beim freien Preset „+“ antippen, Quelle TuneIn, „Radio“ suchen, in einer Zeile „Speichern“ antippen.
2. Beim belegten Preset „Ändern“, Radio-Browser, einen Sender suchen, „Speichern“ antippen.
3. „Durchsuchen“ öffnen, einen Sender suchen, „Speichern“ antippen, einen Preset-Platz wählen.
4. Mit Bildschirmleser (z. B. VoiceOver) den Knopf „Speichern“ einer Zeile ansagen lassen.

**Erwartet**
- Schritt 1 und 2: Der Dialog schließt sofort; das Preset zeigt den neuen Sender; keine Rückfrage.
- Schritt 3: Die Platzauswahl erscheint wie bisher; nach der Wahl ist der Sender im Preset.
- Schritt 4: Die Ansage nennt den Sender und das Ziel, z. B. „„Bayern 3“ in Preset 2 speichern“.
- Auf dem Handy (320 px) zeigen die Knöpfe nur ihr Symbol, mindestens fingergroß.

**Automatisch:** `apps/frontend/tests/unit/RadioSearch.test.tsx`, `RadioSearch.play.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/source-picker-save.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T111 — Detailansicht eines Senders: dieselben Knöpfe wie die Zeile

| | |
|---|---|
| **Was wurde geändert** | Die Detailansicht (Tipp auf den Sendernamen) ist nur noch Zusatzinformation. Sie hat dieselben Aktionen wie die Zeile: im Preset-Dialog „Speichern“, im Abspiel-Dialog „Abspielen“ und „Speichern“. |
| **Altes Verhalten** | Im Preset-Dialog war die Detailansicht der einzige Weg zum Speichern; im Abspiel-Dialog gab es dort nur „Abspielen“. |
| **Vorher** | Wie T110. |

**Schritte**
1. Im Preset-Dialog einen Sendernamen antippen, dann „Speichern“.
2. Im Abspiel-Dialog einen Sendernamen antippen; „Abspielen“, danach „Speichern“ antippen.

**Erwartet**
- Schritt 1: Der Sender landet im Preset; der Dialog schließt.
- Schritt 2: „Abspielen“ startet den Sender auf dem Lautsprecher; „Speichern“ öffnet die Platzauswahl.

**Automatisch:** `apps/frontend/tests/unit/StationDetail.test.tsx`, `RadioSearch.test.tsx`. Hardware: nicht nötig (gleiche Aktion wie T110).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T112 — Medienserver-Zeilen: Symbol vor zwei Zeilen, „Speichern“ statt „Auswählen“

| | |
|---|---|
| **Was wurde geändert** | In der DLNA-Quelle steht das Noten- oder Ordnersymbol vor Haupt- und Nebenzeile und ist so hoch wie beide. Titel zeigen Titel und Interpret, „Ganzer Ordner“ zeigt den Ordnernamen und „Ganzer Ordner · 12 Titel“, sobald alle Titel des Ordners geladen sind. Der Knopf heißt „Speichern“ (Diskettensymbol), auch im Abspiel-Dialog neben „Abspielen“. Lange Namen brechen nach zwei Zeilen ab; der volle Name steht im Tooltip. |
| **Altes Verhalten** | Das Symbol stand nur vor der ersten Zeile; der Knopf hieß „Auswählen“ bzw. „Als Preset speichern“; „Ganzer Ordner als Preset“ ohne Titelzahl. |
| **Vorher** | Ein eingerichteter Medienserver mit Album-Ordnern. |

**Schritte**
1. Preset-Dialog öffnen, Quelle DLNA, Server und ein Album öffnen (320 px und Computer).
2. In einer Titelzeile „Speichern“ antippen.

**Erwartet**
- Symbol links, Text in einer Spalte daneben; nichts überlappt.
- „Ganzer Ordner“ nennt die Zahl der Titel.
- Schritt 2: Der Titel landet sofort in diesem Preset (keine Rückfrage).
- Bildschirmleser sagt z. B. „„Song“ in Preset 3 speichern“.

**Automatisch:** `apps/frontend/tests/unit/DlnaBrowser.test.tsx`, `RadioSearch.dlna.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/source-picker-save.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T113 — Stream-Quelle: Knopf „Speichern“

| | |
|---|---|
| **Was wurde geändert** | Die Quelle heißt „Stream“; der Knopf unter dem Formular heißt im Preset- und im Abspiel-Dialog einheitlich „Speichern“ (Bildschirmleser: „„Name“ in Preset 2 speichern“). |
| **Altes Verhalten** | „Stream-URL“; der Knopf hieß „Sender verwenden“ bzw. „Als Preset speichern“. |
| **Vorher** | Eine erreichbare Stream-Adresse. |

**Schritte**
1. Preset-Dialog öffnen, „Stream“ wählen, Adresse und Namen eingeben, „Speichern“ antippen.

**Erwartet**
- Ohne Adresse ist „Speichern“ gesperrt; danach landet der Stream im Preset und der Dialog schließt.

**Automatisch:** `apps/frontend/tests/unit/RadioSearch.test.tsx`, `RadioSearch.play.test.tsx`. Hardware: nicht nötig (nur Beschriftung).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T117 — Quellenleiste: die gewählte Quelle behält ihr Symbol

| | |
|---|---|
| **Was wurde geändert** | Die gewählte Quelle in der Leiste „TuneIn \| Radio-Browser \| Stream \| DLNA“ zeigt weiter ihr eigenes Symbol. Sie ist blau hinterlegt und blau umrandet; im Windows-Kontrastmodus ist sie in der Systemfarbe hinterlegt und dick umrandet. |
| **Altes Verhalten** | Das Symbol der gewählten Quelle wurde durch einen Haken ersetzt. |
| **Vorher** | Ein Lautsprecher in der Liste. |

**Schritte**
1. Auf der Gerätekarte „Durchsuchen“ antippen.
2. Nacheinander „TuneIn“, „Radio-Browser“, „Stream“, „DLNA“ antippen.
3. Unter Windows den Kontrastmodus einschalten und Schritt 2 wiederholen.

**Erwartet**
- Es erscheint nie ein Haken; jede Quelle zeigt immer ihr eigenes Symbol.
- Die gewählte Quelle ist klar zu erkennen (Hintergrund und Rahmen), auch im Kontrastmodus.

**Automatisch:** `apps/frontend/tests/unit/RadioSearch.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/source-picker-save.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T118 — Quellenleiste: ein Radio-Symbol für beide Senderdienste, Schallwelle für Stream

| | |
|---|---|
| **Was wurde geändert** | TuneIn und Radio-Browser zeigen dasselbe Radio-Symbol (das bisherige von Radio-Browser). „Stream“ zeigt eine Schallwelle (senkrechte Balken) statt zweier Kettenglieder. |
| **Altes Verhalten** | TuneIn hatte einen Funkturm, Radio-Browser Funkwellen, Stream zwei Kettenglieder. |
| **Vorher** | Wie T117. |

**Schritte**
1. „Durchsuchen“ öffnen und die Symbole der vier Quellen ansehen (320 px und Computer).

**Erwartet**
- TuneIn und Radio-Browser haben das gleiche Symbol; Stream hat die Schallwelle; DLNA den Server.
- Alle vier Quellen passen nebeneinander; kein Name ist abgeschnitten.

**Automatisch:** `apps/frontend/tests/unit/RadioSearch.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/source-picker-save.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T119 — Medienserver: Unterordner zeigen ihre Größe

| | |
|---|---|
| **Was wurde geändert** | Unter dem Namen eines Unterordners steht jetzt, wie viel er enthält: bei Alben „12 Titel“, bei anderen Ordnern „5 Einträge“ (dort zählt der Server auch Unterordner mit, deshalb nicht „Titel“). Meldet der Server keine Zahl, bleibt die Zeile wie bisher einzeilig. Der Bildschirmleser liest die Zahl nach dem Ordnernamen vor. |
| **Altes Verhalten** | Unterordner zeigten nur ihren Namen; die Zahl gab es nur in der Zeile „Ganzer Ordner“. |
| **Vorher** | Ein eingerichteter Medienserver mit Ordnern und Alben (z. B. Musik > Alben). |

**Schritte**
1. „Durchsuchen“ > DLNA > Server öffnen; durch die Ordner bis zu einer Liste von Alben gehen.
2. Die zweite Zeile unter den Ordnernamen ansehen; einen Ordner öffnen und die Zahl vergleichen.

**Erwartet**
- Alben zeigen „N Titel“ (1 Titel / 12 Titel); andere Ordner „N Einträge“ (1 Eintrag).
- Die Zahl stimmt mit dem Inhalt des geöffneten Ordners überein.
- Bei einem Server ohne Zahlen fehlt die zweite Zeile, es steht nichts Falsches da.

**Automatisch:** `apps/frontend/tests/unit/DlnaBrowser.test.tsx`, `apps/backend/tests/unit/dlna/test_routes.py`, `apps/backend/tests/integration/test_api_contract.py`. Hardware: `apps/frontend/tests/hardware-pw/source-picker-save.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T120 — Medienserver auf dem Handy: Pfadzeile sauber gekürzt, Suchbereich nebeneinander

| | |
|---|---|
| **Was wurde geändert** | Die Pfadzeile über der Liste schneidet nichts mehr hart ab: zu lange Namen enden mit „…“, der volle Name steht im Tooltip. Zuerst wird der aktuelle Ordner und der Servername gekürzt, kurze Ordnernamen („Musik“) bleiben ganz. Jedes Pfadstück ist mindestens fingergroß (44 px). „In diesem Ordner“ und „Ganze Bibliothek“ unter „Suchen in“ stehen auch bei 320 px nebeneinander. |
| **Altes Verhalten** | Bei 320 px war der aktuelle Ordner ohne „…“ abgeschnitten (z. B. „Albums mit e“), Zwischenstücke zeigten nur „S…“ und waren schmaler als ein Finger; die beiden Suchbereiche standen untereinander. |
| **Vorher** | Ein eingerichteter Medienserver mit mindestens drei Ordnerebenen und langen Ordnernamen. |

**Schritte**
1. Handy hochkant (320 px), „Durchsuchen“ > DLNA > Server öffnen.
2. Drei Ordnerebenen tief gehen, möglichst in einen Ordner mit langem Namen.
3. Die Pfadzeile ansehen; am Computer mit der Maus über ein gekürztes Pfadstück fahren.
4. Ein Pfadstück antippen.
5. Unter dem Filterfeld „Suchen in“ ansehen.

**Erwartet**
- Gekürzte Namen enden mit „…“; nichts ist mitten im Buchstaben abgeschnitten; der Tooltip zeigt den vollen Namen.
- Das Antippen trifft zuverlässig und springt in diesen Ordner.
- „In diesem Ordner“ und „Ganze Bibliothek“ stehen in einer Zeile nebeneinander; nichts ragt über den Rand.

**Automatisch:** `apps/frontend/tests/unit/DlnaBrowser.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/source-picker-save.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T134 — Medienserver: Alben nur mit Hi-Res-FLAC sind schon in der Albenliste gekennzeichnet

| | |
|---|---|
| **Was wurde geändert** | Ein Ordner oder Album, dessen Titel alle hochauflösendes FLAC sind (mehr als 16 Bit oder mehr als 48 kHz), ist schon in der Liste gekennzeichnet: Name und Cover sehen normal aus; in der zweiten Zeile steht „13 Titel · ⚠ Nur Hi-Res-FLAC“ in Gelb (ohne Rahmen), darunter immer sichtbar „Hi-Res-FLAC (über 16 Bit/48 kHz) spielt der Lautsprecher nicht ab.“ „Abspielen“ und „Speichern“ bleiben bedienbar: Es ist nur ein Hinweis, denn andere Lautsprechermodelle können solche Dateien eventuell abspielen. Dasselbe gilt jetzt für einzelne Hi-Res-FLAC-Titel, die vorher gesperrt waren. Im geöffneten Album trägt die Zeile „Ganzer Ordner“ dieselbe Kennzeichnung. Der Hinweis „Auf dem Lautsprecher nicht abspielbar“ an einzelnen Titeln ist jetzt ebenfalls gelber Text mit Warnsymbol ohne Rahmen und bricht auf schmalen Bildschirmen um, statt abgeschnitten zu werden. Die Kennzeichnung erscheint kurz nach der Liste (OCT schaut im Hintergrund in jedes Album); Alben mit gemischten Titeln, mit abspielbaren Titeln oder ohne Titel (nur Unterordner) bleiben unverändert. |
| **Altes Verhalten** | Nur einzelne Titel im geöffneten Album waren gekennzeichnet; die Erklärung stand ganz unten unter der Liste. In der Albenliste sah ein nicht abspielbares Album aus wie jedes andere, sein „Abspielen“ war bedienbar und schlug am Lautsprecher fehl. |
| **Vorher** | Ein eingerichteter Lautsprecher und ein Medienserver mit mindestens einem Album nur aus FLAC in 24 Bit oder 96 kHz und einem normalen Album (MP3 oder FLAC 16 Bit/44,1 kHz). |

**Schritte**
1. „Abspielen“ (oder „Durchsuchen“) > DLNA > den Server öffnen > „Zu allen Alben“.
2. Etwa 2 Sekunden warten und das Hi-Res-Album in der Liste suchen; ein normales Album daneben ansehen.
3. Beim Hi-Res-Album auf „Abspielen“ und „Speichern“ tippen.
4. Das Hi-Res-Album öffnen und die Zeile „Ganzer Ordner“ oben ansehen.
5. Zurück, weit nach unten scrollen und wieder nach oben.
6. Handy hochkant (320 px) und breites Fenster (1200 px) ansehen.

**Erwartet**
- Schritt 2: Das Hi-Res-Album zeigt normalen Namen und normales Cover, „N Titel · ⚠ Nur Hi-Res-FLAC“ in Gelb und darunter den Satz zu 16 Bit/48 kHz. Das normale Album sieht aus wie bisher.
- Schritt 3: Beide Knöpfe sind bedienbar. „Abspielen“ startet; auf einer SoundTouch 10/20 kommt danach „Wiedergabe nicht möglich“ mit dem Hinweis auf 16 Bit/48 kHz. „Speichern“ legt das Preset an.
- Schritt 4: „Ganzer Ordner · N Titel · ⚠ Nur Hi-Res-FLAC“ mit demselben Satz darunter; „Abspielen“/„Speichern“ der Zeile bleiben bedienbar; alle Titel tragen „⚠ Auf dem Lautsprecher nicht abspielbar“ als gelben Text ohne Rahmen, vollständig lesbar (bei 320 px umgebrochen, nicht abgeschnitten).
- Schritt 5: Beim Zurückscrollen sind die Kennzeichen sofort da (kein erneutes Laden), die Liste springt nicht.
- Schritt 6: Nichts ragt über den Rand; bei 320 px darf „Nur Hi-Res-FLAC“ in die nächste Zeile umbrechen.

**Automatisch:** `apps/backend/tests/unit/dlna/test_service_playability.py`, `apps/backend/tests/unit/dlna/test_routes.py`, `apps/backend/tests/integration/test_api_contract.py`, `apps/frontend/tests/unit/DlnaBrowser.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/dlna-hires-album.spec.ts` (noch nicht gelaufen).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T135 — Medienserver: Formathinweis nur noch, wenn der Lautsprecher das Format als Ursache meldet

| | |
|---|---|
| **Was wurde geändert** | Schlägt das Abspielen eines DLNA-Ordners oder -Titels fehl, nennt OCT die 16-Bit/48-kHz-Grenze nur noch, wenn der Lautsprecher einen Decoder- bzw. Formatfehler meldet (1652, 3102, 1604). Meldet er keine Ursache (nur „Quelle nicht verfügbar“) oder kommt nach 20 s keine Rückmeldung, steht dort: „Der Lautsprecher konnte das nicht vom Medienserver laden. Andere Ordner und Titel funktionieren eventuell trotzdem.“ |
| **Altes Verhalten** | Jeder fehlgeschlagene DLNA-Start zeigte den Formathinweis „…in 16 Bit/48 kHz oder weniger um“, auch bei MP3-Alben. Beispiel: Das Album „Bad“ (nur MP3) scheiterte, weil der Lautsprecher die Antwort des Medienservers nicht lesen konnte. |
| **Vorher** | Ein eingerichteter Lautsprecher, ein Medienserver mit einem Hi-Res-FLAC-Titel (24 Bit oder 96 kHz) und ein Album, das der Lautsprecher nicht startet, obwohl es nur MP3 enthält (beim Test-Gerbera: „Bad“ unter „Albums“). |

**Schritte**
1. „Abspielen“ > DLNA > einen einzelnen Hi-Res-FLAC-Titel abspielen (falls er nicht gesperrt ist, z. B. über die Suche).
2. „Zu allen Alben“ > „Bad“ > „Abspielen“.
3. Ein normales Album abspielen.

**Erwartet**
- Schritt 1: „Wiedergabe nicht möglich“ mit dem Hinweis auf 16 Bit/48 kHz.
- Schritt 2: „Wiedergabe nicht möglich“ mit „Der Lautsprecher konnte das nicht vom Medienserver laden…“, **ohne** den Hinweis auf 16 Bit/48 kHz; die Zeile zeigt „Fehlgeschlagen“.
- Schritt 3: Das Album spielt.

**Automatisch:** `apps/frontend/tests/unit/RadioSearch.dlna.test.tsx`, `apps/frontend/tests/e2e/play-now.cy.ts`. Hardware: manuell (das auslösende Album hängt vom Medienserver ab).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T136 — Medienserver: OCT gibt einen DLNA-Start nach 5 s auf und prüft dann die Antwort des Servers

| | |
|---|---|
| **Was wurde geändert** | Ein DLNA-Start gilt schon nach **5 s** ohne Wiedergabe als gescheitert (Radio weiter 20 s). Nennt der Lautsprecher keine Ursache, fragt OCT danach den Medienserver mit der Anfrage, die der Lautsprecher stellt (leerer Filter, 20 Einträge), und prüft die Antwort auf gültiges XML. Ist sie kaputt, steht dort „…Daten, die der Lautsprecher nicht lesen kann (ungültiges XML)…“; enthält der Ordner nur Hi-Res-FLAC, kommt der Formathinweis; sonst die Meldung aus T135. **Grenze:** Gerbera 3.3.0 schickt `&quote;` nur an Geräte mit dem Client-Profil „Standard UPnP“ (den Lautsprecher), OCT bekommt gültiges XML. Diesen Fall erkennt OCT daher nicht; er endet mit der Meldung aus T135. |
| **Altes Verhalten** | Bei einem Album wie „Bad“ stand etwa 20 s lang „Wird auf … gestartet“, danach die allgemeine Meldung. |
| **Vorher** | Ein eingerichteter Lautsprecher und der Test-Gerbera mit einem Album, das der Lautsprecher nicht startet (z. B. „Bad“ mit Anführungszeichen in Titel 17). |

**Schritte**
1. „Abspielen“ > DLNA > „Zu allen Alben“ > das Album > „Abspielen“; die Zeit bis zur Meldung stoppen.
2. Ein normales MP3-Album abspielen.

**Erwartet**
- Schritt 1: Nach etwa 5 s „Wiedergabe nicht möglich“; die Zeile zeigt „Fehlgeschlagen“. Bei „Bad“ steht die Meldung aus T135 (siehe Grenze oben).
- Schritt 2: Das Album spielt, ohne dass vorher eine Fehlermeldung erscheint.

**Automatisch:** `apps/backend/tests/unit/dlna/test_client.py`, `test_service_start_failure.py`, `test_routes.py`, `apps/frontend/tests/unit/RadioSearch.dlna.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/dlna-start-failure.spec.ts` (braucht `HW_DLNA_BROKEN_ALBUM`: der genaue Titel eines Albums, das der Lautsprecher nicht startet, z. B. „Bad“; erwartet die Meldung aus T135 nach höchstens 15 s).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T137 — Zuletzt gespielt: ein Mediathek-Eintrag wird als Preset gespeichert

| | |
|---|---|
| **Was wurde geändert** | Ein Eintrag aus der Mediathek (Quelle „Mediathek“) in „Zuletzt gespielt“ hat jetzt denselben Speichern-Knopf wie ein Radio-Eintrag. OCT liest den Titel oder Ordner beim Speichern frisch vom Medienserver und speichert ihn wie im DLNA-Browser als Preset auf dem Lautsprecher. Beginnt ein Ordner nicht mit einem Titel, fragt OCT vorher nach („Trotzdem speichern“). |
| **Altes Verhalten** | Mediathek-Einträge in „Zuletzt gespielt“ hatten keinen Speichern-Knopf; nur Radio ließ sich von dort speichern. |
| **Vorher** | Ein eingerichteter Lautsprecher mit einem Medienserver; ein Titel aus der Mediathek wurde einmal gespielt, ein Preset-Platz ist frei. |

**Schritte**
1. Geräteseite öffnen, in „Zuletzt gespielt“ beim Mediathek-Eintrag auf den Speichern-Knopf tippen.
2. Den freien Preset-Platz wählen.
3. Am Lautsprecher (oder in OCT) die Preset-Taste dieses Platzes drücken.
4. Den Platz wieder leeren.

**Erwartet**
- Schritt 1: Die Auswahl „Preset wählen“ öffnet sich.
- Schritt 2: „Preset N gespeichert.“; der Platz zeigt Titel und Interpret des Eintrags.
- Schritt 3: Der Lautsprecher spielt den Eintrag.
- Ist der Medienserver aus, steht die Meldung „Medienserver nicht gefunden …“ in der Preset-Fehlerbox, der Platz bleibt unverändert.

**Automatisch:** `apps/backend/tests/unit/presets/test_dlna_preset.py`, `tests/unit/presets/api/test_routes.py`, `tests/integration/presets/test_dlna_recent_preset.py`, `apps/frontend/tests/unit/RecentsSection.test.tsx`, `Devices.test.tsx`, `api/dlna.test.ts`. Hardware: `apps/frontend/tests/hardware-pw/recents-dlna-save.spec.ts` (braucht `CYPRESS_HW_DLNA_PRESET`: ein leerer Platz).

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

### T138 — Wake-Timer: die Pille zeigt genau die gewählte Uhrzeit

| | |
|---|---|
| **Was wurde geändert** | OCT speichert den Wake-Timer als „jetzt + Sekunden“; der gespeicherte Zeitpunkt liegt dadurch oft Bruchteile einer Sekunde vor der vollen Minute. Die Pille und „Schaltet um … ein“ runden jetzt auf die nächste Minute. Auch das Einstellfeld rechnet die Uhrzeit nach „+“/„−“ jetzt exakt statt über gerundete Sekunden. |
| **Altes Verhalten** | „+“ auf 08:15, dann „Start“: die Pille zeigte manchmal 08:14. Schon das Einstellfeld zeigte nach „+“ manchmal 17:59 statt 18:00. |
| **Vorher** | Ein eingerichteter Lautsprecher, kein Wake-Timer gesetzt. |

**Schritte**
1. Auf der Geräteseite die Pille „Wake-Timer“ öffnen, „8 Std.“ wählen, einmal „+“ tippen und die angezeigte Uhrzeit merken.
2. „Start“ tippen.
3. Die Pille öffnen und „Löschen“ tippen.

**Erwartet**
- Schritt 1: Nach „+“ zeigt das Feld eine Viertelstunde (:00, :15, :30 oder :45), nie eine Minute davor.
- Schritt 2: Die Pille zeigt genau die gemerkte Uhrzeit (eine Viertelstunde, z. B. 08:15), auch nach mehreren Versuchen.
- Schritt 3: Die Pille zeigt wieder „Wake-Timer“.

**Automatisch:** `apps/frontend/src/components/DeviceTimers.test.tsx`, `apps/frontend/tests/unit/TimerPills.test.tsx`. Hardware: `apps/frontend/tests/hardware-pw/wake-timer-panel.spec.ts`.

Ergebnis: ☐ bestanden ☐ Fehler — Notiz: ______________________________

## 5. Ausgangszustand wiederherstellen

1. Lautsprecher auf den vorherigen OCT zurückstellen und die Dateien aus der Sicherung
   (Kapitel 2) byte-genau zurückschreiben:
   ```sh
   cd apps/backend
   python scripts/hw_speaker.py restore ../../.out/hw-backup-<datum>
   ```
   **Erwartet:** fünf Prüfsummen, die mit `md5-before.txt` übereinstimmen, dann `clean`.
2. Neustart: `python scripts/hw_speaker.py restore-reboot`, gut 1 Minute warten.
3. Kontrolle:
   ```sh
   curl -s http://<IP>:8090/info | grep -o "<margeURL>[^<]*"
   ```
   **Erwartet:** die Adresse des vorherigen OCT.
4. Lautstärke auf 1, Lautsprecher in Standby.
5. Falls angelegt: die vorübergehende Firewall-Regel löschen.

- [ ] Ausgangszustand wiederhergestellt am: ____________

---

## 6. Rückmeldung und Fehlermeldung

### 6.1 Zusammenfassung

| Testfall | bestanden | Fehler | Notiz |
|---|---|---|---|
| T01 Geräte-ID | ☐ | ☐ | |
| T02 Quellentasten | ☐ | ☐ | |
| T03 Umleitung | ☐ | ☐ | |
| T04 hosts / Zeitserver | ☐ | ☐ | |
| T05 Sources.xml | ☐ | ☐ | |
| T06 Kopplung nach Neustart | ☐ | ☐ | |
| T07 Prüfdetails | ☐ | ☐ | |
| T08 Neustart Kopfzeile | ☐ | ☐ | |
| T09 Neustart Wiederherstellung | ☐ | ☐ | |
| T10 Firmware-Index | ☐ | ☐ | |
| T11 Zuletzt gespielt | ☐ | ☐ | |
| T12 Preset-Abgleich | ☐ | ☐ | |
| T13 Preset-Name | ☐ | ☐ | |
| T14 Offline / Online | ☐ | ☐ | |
| T15 Live-Update-Format | ☐ | ☐ | |
| T16 Langsamer Browser | ☐ | ☐ | |
| T17 Gerät prüfen | ☐ | ☐ | |
| T18 Bericht exportieren | ☐ | ☐ | |
| T19 Diagnose offline | ☐ | ☐ | |
| T20 Fähigkeiten-API | ☐ | ☐ | |
| T21 Saubere Wiederherstellung | ☐ | ☐ | |
| T22 Bestätigung / letzte Wiederherstellung | ☐ | ☐ | |
| T23 Notfall-Anleitung | ☐ | ☐ | |
| T24 Lautstärke nach Standby | ☐ | ☐ | |
| T25 Antwort auf Taste | ☐ | ☐ | |
| T26 Zone außerhalb aufgelöst | ☐ | ☐ | |
| T27 Presets anderer Dienste | ☐ | ☐ | |
| T28 Support-Upload | ☐ | ☐ | |
| T29 Nicht zuordenbarer Lautsprecher | ☐ | ☐ | |
| T30 HTTPS-Sender | ☐ | ☐ | |
| T31 Neustart ohne Fehler | ☐ | ☐ | |
| T32 Bekannte Lautsprecher | ☐ | ☐ | |
| T33 Suche mehrere Netzwerkkarten | ☐ | ☐ | |
| T34 Lautsprecher erscheint von selbst | ☐ | ☐ | |
| T35 Diagnose Netzwerk/Dienste/Fehler | ☐ | ☐ | |
| T36 Sleep-Timer | ☐ | ☐ | |
| T37 Server-Sicherung | ☐ | ☐ | |
| T38 Presets beim Übernehmen | ☐ | ☐ | |

Getestet von: ____________ am: ____________ Testgerät (Modell, Firmware): ____________
Test-OCT-Stand (Commit, `git log --oneline -1`): ____________

### 6.2 Vorlage für einen Fehler

Bitte für **jeden** Fehler einzeln:

```
Testfall:            T__ — <Titel>
Schritt:             <Nummer und Text des Schritts>
Erwartet:            <Text aus „Erwartet“>
Beobachtet:          <was stattdessen passiert ist, möglichst wörtlich>
Wiederholbar:        ja / nein / manchmal
Uhrzeit:             <für die Protokolle>
Anhänge:             Bildschirmfoto; Diagnose-Bericht (T18) des Geräts;
                     „Support-Bundle herunterladen“ auf der Diagnose-Seite;
                     bei Container: Ausgabe von  docker logs --since 15m <CONTAINER>
```

**Niemals** in eine Fehlermeldung kopieren: Passwörter, WLAN-Daten, Zugangstoken, vollständige
Adressen mit `token=` oder ähnlichem. Der Diagnose-Bericht (T18) und das Support-Bundle sind
dafür bereits bereinigt.

---

## 7. Stand der automatischen Läufe (Testgerät SoundTouch 10, Firmware 27.0.6)

| Spec | Datum | Ergebnis |
|---|---|---|
| `tests/hardware/diagnosis.cy.ts` | 2026-12-05 | grün |
| `tests/hardware/source-keys.cy.ts` | 2026-12-05 | grün (nach einer Gerätesynchronisierung, siehe Hinweis) |
| `tests/hardware/firmware-index.cy.ts` | 2026-12-05 | grün |
| `tests/hardware/preset-rename.cy.ts` | 2026-12-05 | grün (Platz mit einem von OCT gespeicherten Sender) |
| `tests/hardware-pw/connection-state.spec.ts` | 2026-12-05 | grün |
| `tests/hardware-pw/preset-reconcile.spec.ts` | 2026-12-05 | grün |
| `apps/backend/scripts/hw_sse_slow_consumer.py` | 2026-12-05 | grün |
| `tests/hardware-pw/wizard-pairing.spec.ts` | 2026-12-05 | erst rot (Prüfung zu früh nach der Kopplung, behoben), dann grün |
| `tests/hardware-pw/wizard-household.spec.ts` | 2026-12-05 | grün |
| `tests/hardware/recents.cy.ts` | 2026-12-05 | erst rot (Preset-Verlust, behoben; Spec las die falsche Adresse, korrigiert), dann grün |
| `tests/hardware-pw/restore-clean.spec.ts` | 2026-12-05 | grün (zweiter Lauf nach Korrektur der Warte-Logik im Aufräumteil) |
| `tests/hardware/wake-volume.cy.ts` | 2026-12-05 | erst rot (Spec wartete auf Wiedergabe statt auf das Aufwachen, korrigiert), dann grün |
| `tests/hardware-pw/zone-event.spec.ts` (Testgerät + zweiter Lautsprecher) | 2026-12-05 | erst rot (leere Zone galt als „Master nicht erreichbar“, behoben), dann grün |
| `tests/hardware-pw/wizard-pairing.spec.ts` mit `CYPRESS_HW_NATIVE_SLOT=2` (Spotify-förmiges Preset) | 2026-12-05 | erst rot (Spec mit `localhost` statt LAN-Adresse aufgerufen, kein Produktfehler), dann grün (3,8 min); Lautsprecher holte `/full` von OCT, Platz 2 danach byte-gleich |
| `tests/hardware-pw/wizard-pairing.spec.ts` mit `CYPRESS_HW_STAY_PAIRED=1` (Testgerät, dann zweiter Lautsprecher) | 2026-12-06 | erst rot (Sources.xml-Prüfung erst nach der Kopplung; der Lautsprecher hing vorher an einem anderen Konto und schrieb die Datei selbst neu; OCT fasste sie laut Log nicht an; Prüfung hinter „Geräte-Setup abschließen“ verschoben), dann beide grün |
| `tests/hardware-pw/stereo-pair-event.spec.ts` (Testgerät + zweiter Lautsprecher) | 2026-12-06 | grün (1,6 min); OCT entfernte das Paar 0,1 s nach `/removeGroup`; beide Lautsprecher danach wiederhergestellt, Lautstärke 1, Standby |
| `tests/hardware-pw/marge-compat.spec.ts` | 2026-12-06 | grün (8,9 s); vorher (Baseline) meldete der Lautsprecher „Failed with status = 404“ |
| `tests/hardware-pw/marge-compat.spec.ts` (3 Tests, mit HTTPS-Wiedergabe) | 2026-12-07 | grün (18,5 s) |
| `tests/hardware-pw/server-backup.spec.ts` (vorher, Kopplung, nachher) | 2026-12-07 | grün; Wiederherstellung 1,5 min, Setup-Dateien und Presets/Sources byte-gleich, alte Dienstadresse zurück |
| `tests/hardware-pw/sleep-timer.spec.ts` (Testgerät + zweiter Lautsprecher) | 2026-12-07 | erst ein Test rot (einzelner `ECONNRESET` des Test-PCs bei der Abfrage, kein Produktfehler; Abfrage robust gemacht), dann alle drei grün |
| `tests/hardware/diagnosis.cy.ts` (Milestone 10) | 2026-12-07 | grün (9 s), 9 Befunde, kein WLAN-Name im Export |
| `tests/hardware-pw/discovery.spec.ts` (Test 1) | 2026-12-07 | grün; Tests 2/3 liefen einmal rot (Suche über die falsche Netzwerkkarte, behoben), danach als opt-in markiert, weil sie in diesem Haushalt alle 16 Lautsprecher lesen würden; Listener-Nachweis von Hand: Zweitgerät nach 21 s zurück |
| `tests/hardware/play-now.cy.ts` (T39) | 2026-12-09 | erst rot (zu frühes „Spielt auf“ beim Neustart und bei DLNA, behoben), dann zweimal grün (5/5); ein Zwischenlauf rot durch einen Serverfehler der RadioBrowser-Suche (externer Dienst) |
| `tests/hardware-pw/state-sync.spec.ts` | 2026-12-09 | rot nur im letzten Schritt: der Lautsprecher wacht über die Einschalttaste im Modus SETUP auf (Gerätesprache nicht gesetzt, eigener Punkt), alle Synchronprüfungen davor grün |
| `tests/hardware/language-wake.cy.ts` (T40) | 2026-12-10 | grün auf dem Testgerät und dem Zweitgerät: beide wachten vorher in SETUP auf (Sprache 0), danach mit ihrer letzten Quelle; Sprache jetzt 2 |
| `tests/hardware/diagnosis.cy.ts` | 2026-12-10 | grün (mit dem neuen Befund zur Sprache) |
| `tests/hardware/play-now.cy.ts` (T39) | 2026-12-10 | grün (5/5) nach dem Zusammenführen mit `main` |
| `tests/hardware-pw/state-sync.spec.ts` | 2026-12-10 | grün, auch der letzte Schritt: das Aufwachen über die Einschalttaste landet beim Radio statt in SETUP |
| `tests/hardware/radio-now-playing.cy.ts` | 2026-12-10 | erst rot (die Senderdetails von RadioBrowser hingen über 10 s, externer Dienst; das Aufräumen scheiterte am offenen Dialog), nach dem Fix des Aufräumens grün (2/2); Slot 5 danach wieder geleert |
| `tests/hardware/preset-start-steady.cy.ts` (DLNA-Preset 3) | 2026-12-10 | grün (3 Läufe): die Zeile zeigt „spielt“ erst nach dem Puffern des Lautsprechers; seine frühen PLAY-Meldungen beim Preset-Start tragen keinen Preset-Bezug und lassen die Zeile auf „startet“ |
| `tests/hardware/preset-start-steady.cy.ts` (T41) | 2026-12-10 | aus dem Standby erst rot (DLNA-Preset 3: „spielt“ 0,2–0,5 s vor dem Puffern; die früheren grünen Läufe starteten vom Radio aus), nach der Korrektur grün für die Presets 1, 2, 3 und 4 |
| `tests/hardware/play-now.cy.ts` (T39) | 2026-12-10 | grün (5/5) nach der Aufteilung des Suchdialogs; ein Lauf davor rot beim DLNA-Titel („fehlgeschlagen“), nicht wiederholbar |
| `tests/hardware/play-key.cy.ts` | 2026-12-10 | grün nach der Aufteilung der Gerätekarte |
| `tests/hardware-pw/wizard-pairing.spec.ts` (T40) | 2026-12-10 | grün nach einem Werksreset (WLAN per Bluetooth über den Raspberry Pi): der Assistent setzte die Sprache von 0 auf 2 |
| `tests/hardware/language-wake.cy.ts` (T40) | 2026-12-10 | grün nach dem Werksreset und dem Assistenten: kein Aufwachen in SETUP |
| `tests/hardware-pw/sleep-timer-restart.spec.ts` (T42) | 2026-12-10 | grün: nach dem Neustart der Test-OCT lief der Timer mit 114 s Rest weiter; Standby, Lautstärke 1 |
| `tests/hardware-pw/alarm.spec.ts` (T43) | 2026-12-10 | grün: einmaliger Wecker auf Radio-Preset 2 weckte das Testgerät bei Lautstärke 1; Ergebnis „gespielt“, Wecker danach aus |
| `tests/hardware-pw/alarm.spec.ts` (T43), mit Zeitzone Tokio im Browser | 2026-12-13 | erst rot (der Test-OCT lieferte noch die alte Wecker-Seite ohne Zeitzone aus, kein Produktfehler), nach dem richtigen Build grün: klingelte auf die Sekunde, Lautstärke 1 |
| `tests/hardware-pw/wake-timer.spec.ts` (T45) | 2026-12-13 | grün: Testgerät ging nach 60 s an, Lautstärke 7 blieb erhalten |
| `tests/hardware-pw/dlna-hidden.spec.ts` (T48) | 2026-12-14 | grün; dazu alle Schritte im Browser mit vier Medienservern: nur ein Spinner beim Prüfen, der ausgeblendete FRITZ!Box-Server fehlt im Quellendialog und kommt über den Link zurück, die Bibliothekssuche bleibt unverändert; der Server bleibt auch nach einem OCT-Neustart ausgeblendet |
| T49 von Hand im Browser, 375 px und 1280 px | 2026-12-14 | in Ordnung: Leerzustand, 06:45 über die Listen, Schalter mit Zeile, Löschdialog mit Fokus auf „Abbrechen“; alle Tasten mindestens 44 px, nichts läuft über den Rand |
| `tests/hardware-pw/connection-banner.spec.ts` (T54, T55) | 2026-12-14 | grün (2/2); dazu ein echter Server zweimal angehalten: Hinweis sofort, Knopf nach 10 s, weg nach dem Knopf und beim zweiten Mal von selbst nach 2 s. Dabei fiel auf, dass der Willkommensbildschirm ohne Gerät keinen Hinweis zeigte (behoben). Schritt 5 von T54 nur teilweise: nichts wird von allein nachgeholt, „Erneut versuchen“ sendet genau einmal (geprüft mit gesperrter Verbindung im Browser); die Meldung verschwindet aber nach 5 s, also bevor ein neu gestarteter Server antwortet; das bleibt so, die Schritte sind angepasst |
| `tests/hardware-pw/preset-art.spec.ts` (T56) | 2026-12-14 | grün nach der Kopplung mit dem Test-OCT: das Bild war nach dem Neustart noch da (Lautsprecher nach 129 s zurück), Platz 5 danach wieder leer, Lautstärke 1 |
| `tests/hardware-pw/wizard-pairing.spec.ts`, Testgerät und Zweitgerät | 2026-12-14 | grün auf beiden (2,6 und 2,7 min) |
| `tests/hardware/play-now.cy.ts` (T31, T39) | 2026-12-14 | grün (3 bestanden, 2 übersprungen: DLNA braucht eigene Angaben): TuneIn und Internetradio mit der gekürzten Dienstliste. Eine erste Fassung der Liste ließ eine Angabe weg, die der Lautsprecher braucht; er meldete beide Quellen nicht mehr. Vor diesem Lauf behoben |
| `tests/hardware/wake-volume.cy.ts`, `preset-start-steady.cy.ts` (Preset 2), `language-wake.cy.ts` | 2026-12-14 | grün (2/2, 1/1, 1/1) |
| `tests/hardware/recents.cy.ts` | 2026-12-14 | erst rot durch einen Zählfehler im Test (OCT lieferte die richtige Liste), nach der Korrektur grün |
| `tests/hardware-pw/stereo-pair-preset.spec.ts` (T58) | 2026-12-14 | grün (Preset, „Jetzt abspielen“, Wecker, Lautstärke 1). Gegenprobe mit dem alten Stand und führendem rechten Lautsprecher: Preset 3 von 3 falsch, „Jetzt abspielen“ 4 von 4 falsch |
| `tests/hardware-pw/stereo-pair-event.spec.ts` | 2026-12-14 | grün: OCT entfernte das Paar 0,1 s nach den Lautsprechern. Danach beide aus ihren Sicherungen zurückgesetzt, Presets, Lautstärke und Dateien wie vorher |
| `tests/hardware-pw/zone-event.spec.ts`, Wechsel der Zone (T26), Testgerät, Zweitgerät, Werkstatt | 2026-12-14 | grün: Werkstatt wechselte von der Zone des Testgeräts in die des Zweitgeräts, alle drei Lautsprecher und OCT meldeten dasselbe. Dabei fiel die Lautstärke 10 nach dem Gruppieren auf; nach der Korrektur blieb sie bei 1 |
| `apps/backend/scripts/hw_mdns.py` (T44) | 2026-12-10 | grün: 16 Lautsprecher antworteten, das Testgerät mit seiner Geräte-ID und Adresse |

**Bekannte Fehler aus diesen Läufen**

- **Preset ging beim Koppeln verloren (behoben 2026-12-05):** Ein TuneIn-Preset, das ein anderer
  OCT angelegt hat, wurde nicht eingelesen; OCT behielt einen alten Eintrag und schrieb ihn beim
  Koppeln auf den Lautsprecher. Jetzt wird es mit seiner eigenen Adresse übernommen und bleibt
  erhalten. Nachtest: T06 und T12 auf einem Gerät mit einem TuneIn-Preset eines anderen OCT; das
  Preset muss danach unverändert auf dem Lautsprecher sein.
- **Andere nicht lesbare Presets:** Für Presets, die OCT gar nicht lesen kann (z. B. defekte
  Senderdaten), behält OCT weiterhin seinen alten Eintrag. Das betrifft keinen beobachteten Fall
  mehr, ist aber noch nicht gelöst.
- **Quellenliste veraltet bis zur nächsten Suche:** OCT speichert die Quellenliste eines Geräts
  und erneuert sie erst bei der nächsten Gerätesuche. Nach einem Zurücksetzen des Lautsprechers
  zeigt die Diagnose „Quellenliste erfasst“, obwohl sich die Liste geändert hat.

