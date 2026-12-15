import { writeFileSync } from "node:fs";
import { dataset as ds } from "./lib/library.mjs";
import { generatedText } from "./lib/convert.mjs";
import { loadOverlays } from "./lib/overlay.mjs";
import { createRuntime, root } from "./lib/runtime.mjs";

const FACTION = "adepta-sororitas";
const runtime = createRuntime(["data/index.js", `data/factions/${FACTION}.js`]);
const R = runtime.ListRules;
R.useFaction(FACTION);
const faction = R.faction();
const overlay = loadOverlays(FACTION);

const WORD_NUMBERS = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6" };

function tokens(text) {
  const normalized = String(text)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/(\d+)\s*(?:inches|inch|")/gi, '$1"')
    .replace(/\b(one|two|three|four|five|six)\b(?=\s+(?:d6|dice|die|cp|miracle|mortal|wound|attack))/gi, (word) => WORD_NUMBERS[word.toLowerCase()]);
  const found = new Set();
  for (const match of normalized.matchAll(/\b\d*D\d+(?:\+\d+)?\b|\b\d+\+|[+-]\d+\b|\b\d+"|\b\d+\s*CP\b|\b\d+\b/gi)) {
    found.add(match[0].replace(/\s+/g, "").toUpperCase());
  }
  return found;
}

function keywords(text) {
  const found = new Set();
  for (const match of String(text).matchAll(/\b[A-Z][A-Z'\u2019-]{2,}(?:\s+[A-Z][A-Z'\u2019-]{2,})*\b/g)) found.add(match[0].replace(/\u2019/g, "'"));
  return found;
}

function difference(a, b) {
  return [...a].filter((item) => !b.has(item));
}

const rows = [];

function compare(group, owner, name, transcribed, abilityId, extra = {}) {
  const generated = generatedText(abilityId);
  const row = { group, owner, name, transcribed: transcribed || "", generated: generated ? generated.text : "", quality: generated ? generated.quality : null, ...extra, flags: [] };
  if (!row.transcribed) row.flags.push("keine Abschrift");
  if (!row.generated) row.flags.push("keine generierte Beschreibung");
  if (row.transcribed && row.generated) {
    const a = tokens(row.transcribed);
    const b = tokens(row.generated);
    const onlyTranscribed = difference(a, b);
    const onlyGenerated = difference(b, a);
    if (onlyTranscribed.length || onlyGenerated.length) row.flags.push(`Zahlen: nur Abschrift [${onlyTranscribed.join(", ")}], nur generiert [${onlyGenerated.join(", ")}]`);
    const ka = keywords(row.transcribed);
    const kb = keywords(row.generated);
    const missing = difference(ka, kb).filter((word) => !/^(WHEN|TARGET|EFFECT|RESTRICTIONS|CP|NOTE)$/.test(word));
    if (missing.length) row.flags.push(`Keywords nur in Abschrift: ${missing.join(", ")}`);
  }
  if (row.quality) row.flags.push(row.quality === "provisional" ? "generiert aus 10. Edition (vorläufig)" : "generiert, als ungefähr markiert");
  rows.push(row);
}

for (const rule of faction.armyRules) {
  const text = [rule.text, ...rule.sections.map((section) => `${section.title}: ${section.intro} ${section.items.join("; ")} ${section.after ?? ""}`)].join("\n");
  compare("Fraktionsregel", faction.name, rule.name, text, rule.id);
}

for (const unit of faction.units) {
  for (const ability of unit.abilities.filter((entry) => entry.kind === "unit")) {
    compare("Einheitenfähigkeit", unit.name, ability.name, ability.text, ability.id);
  }
}

for (const detachment of faction.detachments) {
  const raw = ds.detachments.get(detachment.id);
  for (const rule of detachment.rules) compare("Detachment-Regel", detachment.name, rule.name, rule.text, rule.id);
  for (const item of detachment.enhancements) {
    const overlayItem = overlay.enhancement(detachment.id, item.name);
    const record = ds.enhancements.get(item.id);
    const extra = {};
    if (overlayItem && overlayItem.points !== record.cost) extra.cost = `Punkte: Abschrift ${overlayItem.points}, Datensatz ${record.cost}`;
    compare("Verbesserung", detachment.name, item.name, [item.restriction, item.text].filter(Boolean).join(" "), record.ability_id, extra);
    if (extra.cost) rows[rows.length - 1].flags.unshift(extra.cost);
  }
  for (const item of detachment.stratagems) {
    const overlayItem = overlay.stratagem(detachment.id, item.name);
    const record = ds.stratagems.get(item.id);
    const extra = {};
    compare("Stratagem", detachment.name, item.name, item.text, record.ability_id, extra);
    if (overlayItem && overlayItem.cp !== record.cp_cost) rows[rows.length - 1].flags.unshift(`CP: Abschrift ${overlayItem.cp}, Datensatz ${record.cp_cost}`);
  }
  if (!raw) rows.push({ group: "Detachment", owner: detachment.name, name: detachment.name, transcribed: "", generated: "", flags: ["fehlt im Datensatz"] });
}

const flagged = rows.filter((row) => row.flags.length);
const escape = (text) => String(text).replace(/\|/g, "\\|").replace(/\n/g, "<br>");
const lines = [
  `# Adepta Sororitas: Abschrift vs. 40kdc-data`,
  "",
  `Erzeugt von tools/compare-sororitas.mjs. ${rows.length} Texte verglichen, ${flagged.length} mit Auffälligkeiten.`,
  "Die Prüfung ist automatisch: Sie vergleicht Zahlen, Würfel, Reichweiten, CP und Großbuchstaben-Keywords. Unterschiede in der Formulierung werden nicht bewertet.",
  ""
];
for (const group of [...new Set(rows.map((row) => row.group))]) {
  lines.push(`## ${group}`, "");
  for (const row of rows.filter((entry) => entry.group === group)) {
    lines.push(`### ${row.owner}: ${row.name}${row.flags.length ? " ⚠" : ""}`, "");
    if (row.flags.length) lines.push(...row.flags.map((flag) => `- **${escape(flag)}**`), "");
    lines.push("| Abschrift | 40kdc-data (generiert) |", "|---|---|", `| ${escape(row.transcribed || "–")} | ${escape(row.generated || "–")} |`, "");
  }
}
writeFileSync(root + "tools/sororitas-comparison.md", lines.join("\n"), "utf8");
console.log(`${rows.length} compared, ${flagged.length} flagged`);
const counts = {};
for (const row of flagged) for (const flag of row.flags) { const key = flag.split(":")[0]; counts[key] = (counts[key] ?? 0) + 1; }
console.log(counts);
