# Armeewerkstatt – Listenbuilder für Warhammer 40.000 (11. Edition)

Inoffizieller, nicht kommerzieller Fan-Listenbuilder für alle Fraktionen von Warhammer 40.000. Die App läuft komplett lokal im Browser: kein Konto, kein Server, kein Netzwerk. Listen bleiben im Browser gespeichert und lassen sich als Datei exportieren.

> **Kein offizielles Produkt.** Dieses Projekt steht in keiner Verbindung zu Games Workshop Ltd. und wird von Games Workshop weder unterstützt noch genehmigt. Siehe [Rechtliches & Takedown](#rechtliches--takedown).

## Funktionen

- **34 Fraktionen und Orden**, 1.705 Datenblätter, 431 Detachments
  - Imperium: Adepta Sororitas, Adeptus Astartes, Adeptus Custodes, Adeptus Mechanicus, Agents of the Imperium, Astra Militarum, Grey Knights, Imperial Knights sowie die Orden Black Templars, Blood Angels, Dark Angels, Deathwatch, Imperial Fists, Iron Hands, Raven Guard, Salamanders, Space Wolves, Ultramarines, White Scars
  - Chaos: Chaos Daemons, Chaos Knights, Chaos Space Marines, Death Guard, Emperor’s Children, Thousand Sons, World Eaters
  - Xenos: Aeldari, Drukhari, Genestealer Cults, Leagues of Votann, Necrons, Orks, T’au Empire, Tyranids
- **Listenbau in vier Schritten:** Spielgröße → Detachments und Force Disposition → Einheiten → Prüfung & Export
- **Ausrüstung pro Modell** mit allen Ausrüstungsregeln des Datensatzes; gleich ausgerüstete Modelle lassen sich gemeinsam bearbeiten. Unzulässige Optionen sind gesperrt.
- **Listenprüfung:** Punkte (inkl. teurerer Folgekopien und Ausrüstungsaufpreisen), Detachment-Punkte, Datenblatt-Limits, Verbesserungen, Kriegsherr / Supreme Commander, Leader- und Support-Zuordnungen, Keyword-Limits und Detachment-Einschränkungen
- **Im Spiel:** Datacards mit der gewählten Ausrüstung, ein Spickzettel nach Phasen und eine mitgelieferte englische Spielreferenz (PDF, offline) mit Kapitelsprung unter *Regeln & Quellen → Spielreferenz*
- **Import & Export:**
  - eigener Textexport (lesbar, mit eingebetteten Listendaten zum Wiederimport)
  - Turnierliste im Listhammer-/GW-App-Format (englisch) zum Herunterladen oder Kopieren
  - Import von BattleScribe (`.ros`, `.rosz`) und NewRecruit-JSON
  - Drucken / PDF

## Benutzung

`index.html` im Browser öffnen, fertig. Getestet mit Microsoft Edge; andere aktuelle Browser sollten funktionieren. Für den `.rosz`-Import wird `DecompressionStream` benötigt (in aktuellen Browsern vorhanden).

Hintergrundbilder sind nicht enthalten, siehe [`bilder/LIESMICH.md`](bilder/LIESMICH.md).

## Projektstruktur

| Pfad | Inhalt |
|---|---|
| `index.html`, `styles.css`, `app.js` | Oberfläche |
| `rules.js` | Regel-Engine: Ausrüstung, Punkte, Listenprüfung |
| `play.js` | Datacards, Spickzettel, Textexport |
| `listimport.js` | BattleScribe- / NewRecruit-Import |
| `core.js`, `core-official.js` | Grundregeln-Kurzreferenz und Glossar |
| `data/` | **generierte** Fraktionsdaten – nicht von Hand bearbeiten |
| `tools/` | Generator und Prüfskripte (Node.js) |
| `tools/overlays/` | Regeltexte für Adepta Sororitas, Hinweise, eigene Texte für Datensatzlücken |
| `beispiele/` | Beispiellisten, die bei jedem UI-Test importiert werden |
| `bilder/` | lokale Hintergrundbilder (nicht im Repository) |

## Entwicklung

Voraussetzung: Node.js ≥ 20. Die Daten werden aus [`@alpaca-software/40kdc-data`](https://www.npmjs.com/package/@alpaca-software/40kdc-data) erzeugt (Version fest in `tools/package.json`).

```sh
cd tools
npm install
npm run build-data         # Fraktionsdaten neu erzeugen
npm run verify-data        # Ausrüstung, Punkte und Listenprüfung gegen die Bibliothek abgleichen
npm run verify-import      # Import-Rundreise gegen den NewRecruit-Export der Bibliothek
npm run ui-test            # Bedientest in Headless Edge
npm run compare-sororitas  # Sororitas-Texte vs. generierte Beschreibungen
npm run import-samples     # Beispieldateien für den Import neu erzeugen
```

Unter Windows zusätzlich: `cscript //nologo tests.wsf` (Regel-Engine unter Windows Script Host).

Hinweise für Mitwirkende und KI-Assistenten stehen in [`AGENTS.md`](AGENTS.md).

## Datenquellen

- **Datenblätter, Punkte, Ausrüstungsregeln, Detachments, Verbesserungen, Stratagems:** [40kdc-data](https://40kdc.alpacasoft.dev) von Alpaca Software und den 40kdc community contributors. Code unter MIT mit Namensnennung, Datenergänzungen unter CC BY 4.0. **Powered by 40kdc-data.**
- **Regeltexte Adepta Sororitas:** englische Texte nach [Dakkapedia](https://dakkapedia.com/faction/adepta-sororitas/). Laut Dakkapedia in eigenen Worten verfasst und kein Wortlaut von Games Workshop.
- **Regeltexte aller anderen Fraktionen:** automatisch aus den strukturierten Regeldaten von 40kdc-data erzeugt. In der App und im Export als „generierte Beschreibung“ gekennzeichnet; kein offizieller Wortlaut, teils ungenau. Im Zweifel gilt der Codex.
- Werte und Punkte sind Fakten; die App ersetzt keine offiziellen Regeln und bestätigt keine Turnierlegalität.

## Rechtliches & Takedown

Warhammer, Warhammer 40,000, das Warhammer-40,000-Logo sowie alle zugehörigen Namen, Fraktionen, Einheiten, Figuren und Bilder sind ® bzw. ™ und/oder © Games Workshop Limited. Sie werden hier nur genannt, um das Spiel zu bezeichnen; es wird kein Eigentum daran beansprucht.

Dieses Projekt will keine offiziellen Inhalte von Games Workshop verbreiten: keine Artworks, Fotos, Logos und keinen veröffentlichten Regel-, Lore- oder Flavourtext im Wortlaut. Das Projekt ist nicht kommerziell; es gibt keine Werbung und keine Bezahlfunktionen.

**Sollte trotzdem Material von Games Workshop oder anderen Rechteinhabern enthalten sein, wird es auf Hinweis sofort entfernt.** Das gilt ebenso für Inhalte von Dakkapedia, 40kdc-data oder Künstlern, falls sie mit der Nutzung nicht einverstanden sind.

Kontakt für Entfernungsanfragen: **[Kontakt eintragen]** oder ein Issue in diesem Repository. Bitte angeben:

- betroffene Datei(en) oder Stelle(n),
- kurze Beschreibung des Materials und des Anliegens,
- Name und Kontaktmöglichkeit,
- dass Sie Rechteinhaber oder bevollmächtigt sind.

Berechtigte Anfragen werden umgehend bearbeitet und das Material entfernt, bevor es diskutiert wird.

## Lizenz

Für den eigenen Code dieses Projekts ist noch keine Lizenz festgelegt. Daten und Texte Dritter unterliegen den oben genannten Bedingungen ihrer jeweiligen Quellen.
