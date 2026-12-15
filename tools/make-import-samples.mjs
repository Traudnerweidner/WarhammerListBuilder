import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { dataset as ds, lib } from "./lib/library.mjs";
import { root } from "./lib/runtime.mjs";
import { toXml } from "./lib/roster-xml.mjs";

const require = createRequire(import.meta.resolve("@alpaca-software/40kdc-data"));
const { zipSync, strToU8 } = require("fflate");

const context = vm.createContext({});
for (const file of ["data/index.js", "data/factions/aeldari.js", "rules.js"]) vm.runInContext(readFileSync(root + file, "utf8"), context);
const R = vm.runInContext("ListRules", context);
R.useFaction("aeldari");
const text = readFileSync(root + "beispiele/aeldari-geisterheer.txt", "utf8");
const state = JSON.parse(text.slice(text.lastIndexOf("{\"version\"")));
const summary = R.rosterSummary(state);
const roster = {
  name: state.name,
  source: { format: "roster-json", generated_by: "armeewerkstatt" },
  faction_id: "aeldari",
  detachments: state.detachments.map((id) => ({ ref: { id, raw_name: R.findDetachment(id).name, resolved: true, candidates: [] }, dp_cost: R.findDetachment(id).dp })),
  battle_size: state.battleSize,
  force_disposition: null,
  points: { declared_limit: 2000, detachment_cap: 3, total_reported: summary.total.known, total_computed: summary.total.known },
  units: state.entries.map((entry, i) => {
    const unit = R.findUnit(entry.unitId);
    const counts = new Map(Object.entries(summary.loadouts[i].counts).filter(([, n]) => n > 0));
    const groups = ds.loadoutOf(ds.units.getInFaction(unit.id, "aeldari").raw).groups(entry.models, counts);
    const ref = (id) => ({ id, raw_name: unit.items[id], resolved: true, candidates: [] });
    const enhancement = entry.enhancementId ? R.enhancement(entry.enhancementId) : null;
    return {
      ref: { id: unit.id, raw_name: unit.name, resolved: true, candidates: [] },
      model_count: entry.models,
      points: summary.prices[i].base + summary.prices[i].wargear,
      is_warlord: state.warlordId === entry.id,
      enhancement: enhancement ? { id: enhancement.id, raw_name: enhancement.name, resolved: true, candidates: [] } : null,
      enhancement_points: enhancement ? enhancement.cost : null,
      wargear: [...counts].map(([id, n]) => ({ ref: ref(id), count: n })),
      ...(groups ? { loadout_groups: groups.map((g) => ({ model_name: g.model_name, count: g.count, wargear: g.weapons.map((w) => ({ ref: ref(w.id), count: w.count })) })) } : {}),
      leader_attachment: null
    };
  }),
  game_version: { edition: "11th", dataslate: "2026-10-14" },
  diagnostics: { resolved_units: 0, unresolved_units: 0, resolved_weapons: 0, unresolved_weapons: 0, warnings: [] }
};
const json = JSON.parse(lib.exportRoster(roster, "newrecruit-json"));
json.roster.forces[0].catalogueName = "Xenos - Aeldari";
const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' + toXml(json.roster) + "\n";
const check = lib.importBattleScribe(xml);
if (!check.ok) throw new Error("library rejects sample: " + check.message);
writeFileSync(root + "beispiele/aeldari-geisterheer.ros", xml, "utf8");
writeFileSync(root + "beispiele/aeldari-geisterheer.rosz", zipSync({ "aeldari-geisterheer.ros": strToU8(xml) }));
writeFileSync(root + "tools/fixtures-import.js",
  "var IMPORT_FIXTURES = { aeldari: " + JSON.stringify(json.roster).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) + " };\n", "utf8");
console.log("written: .ros", xml.length, "bytes; library import units", check.roster.units.length);
