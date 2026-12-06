# Quick Files

Ein schneller, aufgeräumter Datei-Explorer für Windows – entstanden aus dem Wunsch heraus, ein Werkzeug zu haben, das sich modern anfühlt, direkt reagiert und nicht bei jedem Kopiervorgang oder jeder Suche ins Stocken gerät.

![Projekt-Screenshot](screenshot.png)

Das Besondere an diesem Projekt: **Ein gemeinsames React-Frontend**, das sich wahlweise mit einem **super-kompakten Rust/Tauri-Backend (~7 MB)** oder dem **klassischen Electron-Backend** bauen lässt.

---

## Warum überhaupt zwei Backends?

Kurz gesagt: Flexibilität.

| Edition | Größe (ca.) | Besonderheiten |
| :--- | :--- | :--- |
| **Rust / Tauri** (`rust-tauri/`) | ~7 MB App / ~2 MB Installer | Extrem leichtgewichtig, nutzt Windows WebView2 und nativen Multithread-Dateitransfer in Rust. |
| **Electron** (`electron/`) | ~400 MB App / ~110 MB Installer | Bringt eigenes Chromium mit, funktioniert ohne WebView2 und lässt sich ohne Rust-/C++-Toolchain bauen. |

Beide Varianten greifen auf dieselbe Oberfläche in `src/` zu und liefern den vollen Funktionsumfang. Im Browser lässt sich die App zusätzlich über Vite als interaktive Vorschau (mit virtuellem Dateisystem) testen.

---

## Was Quick Files kann

- **Tabs & Schnellzugriff**  
  Mehrere Ordner parallel in Tabs öffnen, eigene Ordner anpinnen (inkl. Sync mit dem Windows-Schnellzugriff) und per Adressleiste oder Breadcrumbs navigieren.
- **Live-Aktualisierung**  
  Änderungen im aktuellen Ordner (neue, gelöschte oder umbenannte Dateien) sowie Änderungen bei der Laufwerksbelegung oder angesteckte USB-Laufwerke erscheinen automatisch in der Oberfläche. Verschwindet der aktuell geöffnete Ordner extern, springt Quick Files sauber eine Ebene höher.
- **Schneller Dateitransfer mit Live-Status**  
  Paralleles Kopieren, Verschieben und Löschen mit Fortschritts-Popup rechts unten (inkl. Geschwindigkeit, Restzeit, Abbrechen-Button und Konflikt-Dialog bei doppelten Dateien). Fehler landen übersichtlich in der Statusleiste statt still unterzugehen.
- **Suche, mit der man wirklich was findet**  
  - **Ordnersuche + Filter im Details-Panel:** Nach Dateityp, Dateiendung, Größe, Änderungsdatum, Groß-/Kleinschreibung oder inklusive Unterordner filtern.
  - **Globale Suche:** Oben rechts über einen einzelnen, ausgewählte oder gleich alle Laufwerke suchen – ebenfalls mit Filtern und Live-Treffern.
- **Archive & Alltagstools direkt eingebaut**  
  ZIP-, 7z-, RAR- und TAR-Archive wie normale Ordner durchstöbern, einzelne Dateien herausziehen, komplette Ordner packen, Text-/Code-Dateien direkt ansehen oder bearbeiten und ein eingebautes Terminal im aktuellen Ordner öffnen.
- **Appearance Studio**  
  Anpassbare Optik im Windows-11-/Discord-Stil: Themes, Transparenz/Blur, Akzentfarben, kompakte Darstellung, Statusleiste und Bild-Thumbnails.

---

## Selbst bauen & ausprobieren

### Voraussetzungen
- **Node.js** (inkl. npm)
- **Für die Web-Vorschau oder Electron:** keine weiteren System-Tools nötig.
- **Für den Rust/Tauri-Build (nur Windows):**
  - [Rustup / Cargo](https://rustup.rs/) (`winget install Rustlang.Rustup`)
  - Microsoft Visual Studio **C++ Build Tools** (`link.exe`), da Rust auf Windows den MSVC-Linker braucht:
    ```powershell
    winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
    ```

### 1. Nur im Browser testen (Web-Vorschau)
```bash
npm install
npm run dev
```
Danach läuft die Vorschau unter `http://localhost:3000`.

### 2. Rust / Tauri-Version bauen (empfohlen für Windows)
Am einfachsten per Doppelklick oder über das Terminal starten:
```cmd
rust-tauri\build-tauri-windows.cmd
```
Das Skript prüft automatisch, ob Cargo und die C++ Build Tools da sind, beendet eventuell noch laufende Quick-Files-Instanzen, räumt alte Exporte weg und baut mit begrenzter Job-Anzahl (`CARGO_BUILD_JOBS=2`), damit Windows währenddessen flüssig bedienbar bleibt.

Die fertige `.exe` und der schlanke NSIS-Installer liegen danach unter `rust-tauri/target/release/`.

Zum Entwickeln im Live-Modus:
```bash
cd rust-tauri
npm install
npx tauri dev
```

### 3. Electron-Version bauen oder starten
Für den fertigen Windows-Export (NSIS-Installer + Portable-Version im Ordner `release/`) gibt es ebenfalls ein passendes Skript:
```cmd
build-windows-admin.cmd
```
*(Fragt bei Bedarf nach Admin-Rechten, beendet laufende Instanzen und ersetzt den alten `release/`-Export sauber.)*

Oder direkt zum lokalen Starten:
```bash
npm install
npm run electron:start
```

---

## Projektstruktur

```text
├── src/                    # Gemeinsames React- + TypeScript- + Tailwind-Frontend
│   ├── components/         # UI-Bausteine (FileViewport, Sidebar, GlobalSearchModal, ...)
│   ├── services/           # Abstraktion zwischen Web-VFS, Electron und Tauri-Bridge
│   └── hooks/              # Theme- & Appearance-Verwaltung
├── rust-tauri/             # Rust/Tauri-v2-Backend (Transfer, Suche, Archive, Watcher)
│   ├── src/                # Rust-Module (fs_ops, transfer, search_ops, archive_ops, ...)
│   └── build-tauri-windows.cmd
├── electron/               # Electron-Main- & Preload-Prozess
│   ├── main.cjs
│   └── preload.cjs
└── build-windows-admin.cmd # Windows-Buildskript für Electron
```

---

## Lizenz & Hinweise

Privates/offenes Desktop-Projekt für Windows 10/11. Falls dir ein Bug auffällt oder eine Funktion fehlt, gerne einfach ein Issue aufmachen oder direkt im Code mitanpacken.
