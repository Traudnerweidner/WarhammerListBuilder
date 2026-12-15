import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { root } from "./runtime.mjs";

const DIR = root + "tools/overlays/texts/";
const NOTE = "Eigene englische Regeltexte für Regeln ohne Text im Datensatz. 'text' ausfüllen und im Ordner tools/ 'npm run build-data' ausführen. " +
  "Ausgefüllte Einträge haben Vorrang vor generierten Beschreibungen; ein Eintrag mit 'text' kann auch eine ungenaue generierte Beschreibung ersetzen, " +
  "dazu den Eintrag mit dem Schlüssel (z. B. \"stratagem:<id>\") von Hand hinzufügen. Leere Einträge werden bei jedem Lauf neu erzeugt.";

export function loadManualTexts(factionId) {
  const file = DIR + factionId + ".json";
  const stored = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).entries ?? {} : {};
  const next = {};
  const used = new Set();
  const missing = new Set();
  const note = (entry, where) => {
    if (where && !entry.where.includes(where)) entry.where.push(where);
  };
  return {
    lookup(key, name, where) {
      const entry = stored[key];
      const text = entry && typeof entry.text === "string" ? entry.text.trim() : "";
      if (!text) return "";
      used.add(key);
      next[key] ??= { name, where: [], text };
      note(next[key], where);
      return text;
    },
    missing(key, name, where) {
      missing.add(key);
      next[key] ??= { name, where: [], text: "" };
      note(next[key], where);
    },
    save() {
      for (const [key, entry] of Object.entries(stored)) {
        if (!next[key] && typeof entry.text === "string" && entry.text.trim()) next[key] = { ...entry, unused: true };
      }
      const keys = Object.keys(next).sort();
      if (!keys.length) return { missing: 0, filled: 0, unused: 0 };
      mkdirSync(DIR, { recursive: true });
      const entries = {};
      for (const key of keys) entries[key] = next[key];
      writeFileSync(DIR + factionId + ".json", JSON.stringify({ hinweis: NOTE, entries }, null, 2) + "\n", "utf8");
      return { missing: missing.size, filled: used.size, unused: keys.filter((key) => next[key].unused).length };
    }
  };
}
