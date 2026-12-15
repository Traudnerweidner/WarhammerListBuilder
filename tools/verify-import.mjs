import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
import { dataset as ds, lib } from "./lib/library.mjs";
import { root } from "./lib/runtime.mjs";
import { toXml } from "./lib/roster-xml.mjs";

const { rosToJson } = await import(new URL("./import/battlescribe-ros.js", import.meta.resolve("@alpaca-software/40kdc-data")).href);

const ROSTERS = Number(process.env.VERIFY_IMPORT_ROSTERS ?? 15);
let seed = Number(process.env.VERIFY_SEED ?? 4242);
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (items) => items[Math.floor(random() * items.length)];
const plain = (value) => JSON.parse(JSON.stringify(value));

const context = vm.createContext({});
for (const file of ["data/index.js", "core.js", "core-official.js", "rules.js", "play.js", "listimport.js"]) vm.runInContext(readFileSync(root + file, "utf8"), context, { filename: file });
const R = vm.runInContext("ListRules", context);
const I = vm.runInContext("ListImport", context);
const P = vm.runInContext("PlaySheet", context);
for (const info of R.factionIndex()) vm.runInContext(readFileSync(root + info.file, "utf8"), context, { filename: info.file });

const failures = [];
const stats = { rosters: 0, units: 0, exact: 0, loadoutDefault: 0, libraryAgrees: 0, xmlChecked: 0, rosExport: 0, rosExportUnits: 0, notices: {} };
const fail = (message) => { failures.push(message); if (failures.length <= 30) console.error("FAIL " + message); };

function owner(factionId, unitId) {
  let current = factionId;
  while (current) {
    if (ds.units.getInFaction(unitId, current)) return ds.units.getInFaction(unitId, current);
    current = ds.factions.get(current).raw.parent_faction_id;
  }
  return null;
}

function countsOf(entry) {
  const unit = R.findUnit(entry.unitId);
  return Object.entries(R.loadoutCounts(unit, entry.models, entry.split, entry.loadout) || {}).filter(([, n]) => n > 0).sort();
}

function mutate(unit, entry) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const loadout = plain(entry.loadout);
    const r = Math.floor(random() * loadout.rows.length);
    if (!loadout.rows[r].length) continue;
    const row = unit.loadout.rows[r];
    if (row.plain || !row.regular.length) continue;
    const m = Math.floor(random() * loadout.rows[r].length);
    const s = Math.floor(random() * row.regular.length);
    const slot = row.regular[s];
    const picks = [];
    for (let p = 0; p < slot.picks; p++) picks.push(Math.floor(random() * slot.choices.length));
    if (loadout.rows[r][m].mode !== "regular" || !R.validPicks(slot, picks)) continue;
    loadout.rows[r][m].picks[s] = picks;
    if (R.checkLoadout(unit, entry.models, entry.split, loadout).valid) entry.loadout = loadout;
  }
}

function randomState(faction) {
  const state = R.fresh(faction.id);
  state.name = "Rundreise " + stats.rosters;
  state.detachments = [pick(faction.detachments).id];
  const units = faction.units.filter((unit) => unit.sizes.length);
  const total = 3 + Math.floor(random() * 6);
  for (let i = 0; i < total; i++) {
    const unit = pick(units);
    const entry = R.newEntry(unit, "entry-" + (i + 1));
    const size = pick(unit.sizes);
    entry.models = size.models;
    entry.split = Math.floor(random() * size.splits.length);
    entry.loadout = plain(size.splits[entry.split].loadout);
    for (let k = 0; k < 4; k++) mutate(unit, entry);
    state.entries.push(entry);
  }
  state.entries.forEach((entry, index) => {
    const enhancements = R.availableEnhancements(state, index);
    if (enhancements.length && random() < 0.5) entry.enhancementId = pick(enhancements).id;
  });
  state.entries.forEach((entry, index) => {
    const targets = R.attachmentTargets(state, index);
    if (targets.length && random() < 0.6) entry.attachedTo = pick(targets);
  });
  const offered = R.forceDispositions(state.detachments);
  if (offered.length && random() < 0.8) state.forceDisposition = pick(offered);
  const warlords = R.warlordCandidates(state);
  state.warlordId = warlords.length ? pick(warlords) : null;
  return state;
}

function rosterOf(state) {
  const summary = R.rosterSummary(state);
  return {
    name: state.name,
    source: { format: "roster-json", generated_by: "armeewerkstatt" },
    faction_id: state.factionId,
    detachments: state.detachments.map((id) => ({ ref: { id, raw_name: R.findDetachment(id).name, resolved: true, candidates: [] }, dp_cost: R.findDetachment(id).dp })),
    battle_size: state.battleSize,
    force_disposition: state.forceDisposition ? state.forceDisposition.toLowerCase().replace(/[^a-z0-9]+/g, "-") : null,
    points: { declared_limit: state.budget, detachment_cap: 3, total_reported: summary.total.known, total_computed: summary.total.known },
    units: state.entries.map((entry, i) => {
      const unit = R.findUnit(entry.unitId);
      const counts = new Map(countsOf(entry));
      const view = owner(state.factionId, unit.id);
      const groups = view ? ds.loadoutOf(view.raw).groups(entry.models, counts) : null;
      const ref = (id) => ({ id, raw_name: unit.items[id], resolved: true, candidates: [] });
      const enhancement = entry.enhancementId ? R.enhancement(entry.enhancementId) : null;
      const target = state.entries.find((other) => other.id === entry.attachedTo);
      return {
        ref: { id: unit.id, raw_name: unit.name, resolved: true, candidates: [] },
        model_count: entry.models,
        points: summary.prices[i].points,
        is_warlord: state.warlordId === entry.id,
        keyword_overrides: entry.keywords.slice(),
        enhancement: enhancement ? { id: enhancement.id, raw_name: enhancement.name, resolved: true, candidates: [] } : null,
        enhancement_points: enhancement ? enhancement.cost : null,
        wargear: [...counts].map(([id, n]) => ({ ref: ref(id), count: n })),
        ...(groups ? { loadout_groups: groups.map((g) => ({ model_name: g.model_name, count: g.count, wargear: g.weapons.map((w) => ({ ref: ref(w.id), count: w.count })) })) } : {}),
        leader_attachment: target ? { bodyguard_ref: { id: target.unitId, raw_name: R.findUnit(target.unitId).name, resolved: true, candidates: [] }, role: summary.roles[i] || "leader", provisional: false } : null
      };
    }),
    game_version: { edition: "11th", dataslate: "2026-10-14" },
    diagnostics: { resolved_units: 0, unresolved_units: 0, resolved_weapons: 0, unresolved_weapons: 0, warnings: [] }
  };
}

function weaponCounts(entry) {
  const unit = R.findUnit(entry.unitId);
  return countsOf(entry).filter(([id]) => unit.weapons.some((weapon) => weapon.id === id));
}

function checkRosExport(info, state) {
  const summary = R.rosterSummary(state);
  const xml = P.battleScribeXml(state);
  if (!xml.includes('gameSystemId="sys-352e-adc2-7639-d6a9"')) fail(`${info.id}: exported .ros lacks the 40k game-system id Yellowscribe requires`);
  const result = lib.importBattleScribe(xml);
  if (!result.ok) { fail(`${info.id}: library rejects exported .ros (${result.message})`); return; }
  const roster = result.roster;
  if (roster.diagnostics.unresolved_units || roster.diagnostics.unresolved_weapons) fail(`${info.id}: exported .ros has unresolved entries ${JSON.stringify(roster.diagnostics)}`);
  if (JSON.stringify(roster.detachments.map((d) => d.ref.id)) !== JSON.stringify(state.detachments)) fail(`${info.id}: exported .ros detachments ${JSON.stringify(roster.detachments.map((d) => d.ref.id))}`);
  if (roster.units.length !== state.entries.length) { fail(`${info.id}: exported .ros has ${roster.units.length} of ${state.entries.length} units`); return; }
  const built = I.build(I.parse(rosToJson(xml)), info.id);
  if (!built) { fail(`${info.id}: own importer rejects exported .ros`); return; }
  if (built.state.warlordId !== state.warlordId || built.state.forceDisposition !== state.forceDisposition || built.state.battleSize !== state.battleSize) {
    fail(`${info.id}: exported .ros round trip: warlord/disposition/battle size differ`);
  }
  state.entries.forEach((entry, i) => {
    const unit = roster.units[i];
    const mine = built.state.entries[i];
    const wargear = (unit.wargear || []).map((w) => [w.ref.id, w.count]).sort();
    const target = state.entries.find((other) => other.id === entry.attachedTo);
    const problems = [];
    if (unit.ref.id !== entry.unitId) {
      if (unit.ref.raw_name === R.findUnit(entry.unitId).name) stats.rosExportNameTwins = (stats.rosExportNameTwins ?? 0) + 1;
      else problems.push(`unit ${unit.ref.id}`);
    }
    if (unit.model_count !== entry.models) problems.push(`models ${unit.model_count}/${entry.models}`);
    if (JSON.stringify(wargear) !== JSON.stringify(weaponCounts(entry))) problems.push(`weapons ${JSON.stringify(wargear)} vs ${JSON.stringify(weaponCounts(entry))}`);
    if ((unit.enhancement ? unit.enhancement.id : null) !== entry.enhancementId) problems.push(`enhancement ${unit.enhancement && unit.enhancement.id}`);
    if (unit.is_warlord !== (state.warlordId === entry.id)) problems.push("warlord");
    const exported = target && summary.roles[i] ? target.unitId : null;
    const imported = unit.leader_attachment ? unit.leader_attachment.bodyguard_ref.id : null;
    if (imported !== exported && !(exported === null && unit.leader_attachment && unit.leader_attachment.role === "support")) problems.push(`attachment ${imported} vs ${exported} (${summary.roles[i]})`);
    if (!mine || mine.unitId !== entry.unitId || mine.models !== entry.models || JSON.stringify(countsOf(mine)) !== JSON.stringify(countsOf(entry)) ||
        mine.enhancementId !== entry.enhancementId || JSON.stringify(mine.keywords) !== JSON.stringify(R.activeKeywords(R.findUnit(entry.unitId), entry, state.detachments))) {
      problems.push(`own round trip ${mine && JSON.stringify(countsOf(mine))} vs ${JSON.stringify(countsOf(entry))}`);
    }
    if (problems.length) fail(`${info.id}: exported .ros ${entry.unitId}: ${problems.join(", ")}`);
    else stats.rosExportUnits++;
  });
  stats.rosExport++;
}

for (const info of R.factionIndex()) {
  R.useFaction(info.id);
  const faction = R.faction();
  for (let n = 0; n < ROSTERS; n++) {
    const state = randomState(faction);
    stats.rosters++;
    checkRosExport(info, state);
    const json = JSON.parse(lib.exportRoster(rosterOf(state), "newrecruit-json"));
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' + toXml(json.roster);
    if (n === 0) {
      const viaLibrary = lib.importBattleScribe(xml);
      if (!viaLibrary.ok) fail(`${info.id}: library rejects generated .ros (${viaLibrary.message})`);
      else stats.xmlChecked++;
    }
    const parsed = I.parse(json);
    const factionId = I.factionFor(parsed);
    if (factionId !== info.id) { fail(`${info.id}: faction resolved as ${factionId}`); continue; }
    R.useFaction(factionId);
    const built = I.build(parsed, factionId);
    if (!built) { fail(`${info.id}: build failed`); continue; }
    for (const notice of built.notices) stats.notices[notice.code] = (stats.notices[notice.code] ?? 0) + 1;
    if (built.notices.some((notice) => notice.code === "import-unit-unresolved")) fail(`${info.id}: unresolved unit ${JSON.stringify(built.notices.filter((x) => x.code === "import-unit-unresolved"))}`);
    if (built.notices.some((notice) => notice.code === "import-points-differ")) fail(`${info.id}: points differ ${JSON.stringify(built.notices.filter((x) => x.code === "import-points-differ"))}`);
    if (JSON.stringify(built.state.detachments) !== JSON.stringify(state.detachments)) fail(`${info.id}: detachments ${built.state.detachments} vs ${state.detachments}`);
    if (built.state.forceDisposition !== state.forceDisposition) fail(`${info.id}: force disposition ${built.state.forceDisposition} vs ${state.forceDisposition}`);
    if (built.state.warlordId !== state.warlordId) fail(`${info.id}: warlord ${built.state.warlordId} vs ${state.warlordId}`);
    const libraryRoster = lib.importNewRecruit(JSON.stringify(json));
    state.entries.forEach((entry, i) => {
      stats.units++;
      const mine = built.state.entries[i];
      if (!mine || mine.unitId !== entry.unitId) { fail(`${info.id}: unit ${i} ${mine && mine.unitId} vs ${entry.unitId}`); return; }
      if (libraryRoster.units[i]?.ref.id === entry.unitId) stats.libraryAgrees++;
      if (built.notices.some((notice) => notice.entryId === mine.id && notice.code === "import-loadout-default")) {
        stats.loadoutDefault++;
        if (stats.loadoutDefault <= 5) console.log(`loadout-default ${info.id}/${entry.unitId}@${entry.models}: ${JSON.stringify(countsOf(entry))} groups ${JSON.stringify(json.roster.forces[0].selections.filter((s) => s.name === R.findUnit(entry.unitId).name)[0])}`.slice(0, 1500));
        return;
      }
      const inferred = built.notices.some((notice) => notice.entryId === mine.id && notice.code === "import-attachment-inferred");
      const unitOf = (list, id) => list.find((other) => other.id === id)?.unitId ?? null;
      const sameTarget = mine.attachedTo === entry.attachedTo || (entry.attachedTo !== null && unitOf(built.state.entries, mine.attachedTo) === unitOf(state.entries, entry.attachedTo));
      const same = mine.models === entry.models && JSON.stringify(countsOf(mine)) === JSON.stringify(countsOf(entry)) &&
        mine.enhancementId === entry.enhancementId && (sameTarget || (inferred && entry.attachedTo === null));
      if (same) stats.exact++;
      else fail(`${info.id}: ${entry.unitId} differs: models ${mine.models}/${entry.models} counts ${JSON.stringify(countsOf(mine))} vs ${JSON.stringify(countsOf(entry))} enh ${mine.enhancementId}/${entry.enhancementId} att ${mine.attachedTo}/${entry.attachedTo}`);
    });
  }
}

console.log(JSON.stringify(stats, null, 1));
if (failures.length) {
  console.error(`\n${failures.length} import verification failure(s).`);
  process.exit(1);
}
console.log("\nAll import verifications passed.");
