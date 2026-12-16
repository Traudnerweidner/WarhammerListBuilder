import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "./lib/runtime.mjs";

const EDGE = process.env.EDGE_PATH ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = Number(process.env.CDP_PORT ?? 9333);
const profile = mkdtempSync(join(tmpdir(), "armeewerkstatt-ui-"));
const page = pathToFileURL(root + "index.html").href;
const browser = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
let nextId = 1;
const pending = new Map();
const problems = [];

async function connect() {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const target = targets.find((entry) => entry.type === "page");
      if (target) return target.webSocketDebuggerUrl;
    } catch (error) {
      await sleep(200);
    }
  }
  throw new Error("Edge DevTools endpoint not reachable");
}

function send(method, params = {}) {
  const id = nextId++;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function load(url) {
  await send("Page.navigate", { url });
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    const ready = await evaluate("document.readyState === 'complete' && !document.documentElement.classList.contains('is-loading') && !!document.querySelector('#detachments .detachment')").catch(() => false);
    if (ready) return;
  }
  throw new Error("Page did not finish loading: " + await evaluate("document.getElementById('save-status') && document.getElementById('save-status').textContent"));
}

const helpers = `
  window.confirm = function () { return true; };
  window.alert = function () {};
  window.__fire = function (element, type) { element.dispatchEvent(new Event(type, { bubbles: true })); };
  window.__wait = function (test) { return new Promise(function (resolve, reject) { var n = 0; (function poll() { if (test()) return resolve(true); if (++n > 200) return reject(new Error('timeout')); setTimeout(poll, 50); })(); }); };
`;

async function run() {
  socket = new WebSocket(await connect());
  await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    } else if (message.method === "Runtime.exceptionThrown") {
      problems.push("Exception: " + (message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text));
    } else if (message.method === "Runtime.consoleAPICalled" && (message.params.type === "error" || message.params.type === "warning")) {
      problems.push("Console " + message.params.type + ": " + message.params.args.map((arg) => arg.value ?? arg.description).join(" "));
    } else if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
      if (/\/(aeldari|chaos|hive-city)\.jpg$/i.test(message.params.entry.url ?? "")) return;
      problems.push("Log: " + message.params.entry.text + " " + (message.params.entry.url ?? ""));
    }
  });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Log.enable");

  // 1. Legacy Sororitas list migration
  await load(page);
  await evaluate(`localStorage.clear(); localStorage.setItem('sororitas-workshop-v1', JSON.stringify({ version: 2, name: 'Alte Liste', battleSize: 'strike-force', budget: 2000,
    detachments: ['army-of-faith'], warlordId: 'entry-1', entries: [
      { id: 'entry-1', unitId: 'canoness', points: null, choices: ['default'], enhancementId: 'army-of-faith--litanies-of-faith', attachedTo: 'entry-2' },
      { id: 'entry-2', unitId: 'battle-sisters-squad', points: null, choices: ['default','default','default','default','default','default','default','default','default','default'], enhancementId: null, attachedTo: null },
      { id: 'entry-3', unitId: 'aveline', points: 45, choices: ['default'], enhancementId: null, attachedTo: null } ] })); true`);
  await load(page);
  const migrated = await evaluate(`({ status: document.getElementById('save-status').textContent, notices: Array.prototype.map.call(document.querySelectorAll('#storage-notices li'), function (li) { return li.textContent; }),
    eyebrow: document.getElementById('faction-eyebrow').textContent, entries: document.querySelectorAll('#selection-list li').length,
    errors: Array.prototype.map.call(document.querySelectorAll('#validation li.error'), function (li) { return li.textContent; }) })`);
  console.log("Migration:", JSON.stringify(migrated, null, 1));
  if (migrated.entries !== 2) problems.push("Migration: expected 2 entries, got " + migrated.entries);
  if (!/ADEPTA SORORITAS/.test(migrated.eyebrow)) problems.push("Migration: faction header wrong");

  // 2. Every faction: add units, open entries, change wargear, open game view
  await evaluate(helpers + "true");
  const factions = await evaluate("ListRules.factionIndex().map(function (f) { return f.id; })");
  for (const id of factions) {
    const result = await evaluate(`(async function () {
      ${helpers}
      var select = document.getElementById('faction');
      select.value = '${id}'; __fire(select, 'change');
      await __wait(function () { return !document.documentElement.classList.contains('is-loading') && ListRules.faction() && ListRules.faction().id === '${id}'; });
      document.getElementById('tab-detachments-step').click();
      var detachment = document.querySelector('#detachments input[type=checkbox]:not(:disabled)');
      if (detachment) { detachment.checked = true; __fire(detachment, 'change'); }
      document.getElementById('tab-units-step').click();
      var buttons = Array.prototype.slice.call(document.querySelectorAll('#catalogue button.add'));
      var picks = [];
      for (var i = 0; i < buttons.length && picks.length < 6; i += Math.max(1, Math.floor(buttons.length / 6))) picks.push(buttons[i].id);
      picks.forEach(function (bid) { document.getElementById(bid).click(); });
      var changed = 0;
      Array.prototype.forEach.call(document.querySelectorAll('#selection-list .entry-select'), function (entryButton) {
        entryButton.click();
        var details = document.querySelector('#roster details[data-models]');
        if (details) details.open = true;
        var gear = document.querySelector('#roster select[id^="gear-"]:not([id$="-count"])');
        if (gear) {
          var option = Array.prototype.find.call(gear.options, function (o) { return !o.disabled && o.value !== gear.value; });
          if (option) { gear.value = option.value; __fire(gear, 'change'); changed++; }
        }
        var size = document.querySelector('#roster select[id^="size-"]');
        if (size && size.options.length > 1) { size.value = size.options[size.options.length - 1].value; __fire(size, 'change'); }
        var enh = document.querySelector('#roster select[id^="enhancement-"]');
        if (enh && enh.options.length > 1) { enh.value = enh.options[1].value; __fire(enh, 'change'); }
        var att = document.querySelector('#roster select[id^="attachment-"]');
        if (att && att.options.length > 1) { att.value = att.options[1].value; __fire(att, 'change'); }
      });
      var warlord = document.getElementById('warlord');
      if (warlord.options.length > 1) { warlord.value = warlord.options[1].value; __fire(warlord, 'change'); }
      document.getElementById('tab-units-step').click();
      var sheetButton = document.querySelector('#catalogue button[id^="sheet-"]');
      sheetButton.click();
      var dialogCards = document.querySelectorAll('#rule-dialog-body .datacard').length;
      document.getElementById('rule-dialog-close').click();
      document.getElementById('tab-review-step').click();
      document.getElementById('tab-game-step').click();
      var datacards = document.querySelectorAll('#game-units .datacard').length;
      var generatedBadges = document.querySelectorAll('#game-step .badge.generated').length;
      var view = document.getElementById('game-view'); view.value = 'compact'; __fire(view, 'change');
      var compact = document.querySelectorAll('#game-units details.game-unit').length;
      view.value = 'cards'; __fire(view, 'change');
      var damageUnit = document.getElementById('damage-unit');
      var damageRows = 0;
      for (var du = 0; du < damageUnit.options.length && !damageRows; du++) {
        damageUnit.value = damageUnit.options[du].value; __fire(damageUnit, 'change');
        var preset = document.getElementById('damage-t0-preset'); preset.value = 'teq'; __fire(preset, 'change');
        damageRows = document.querySelectorAll('#damage-result tr').length;
        if (!damageRows) { document.getElementById('damage-all-melee').click(); damageRows = document.querySelectorAll('#damage-result tr').length; }
      }
      document.getElementById('damage-add-target').click();
      var splitButton = Array.prototype.filter.call(document.querySelectorAll('#damage-weapons button'), function (b) { return b.textContent === 'Teilen'; })[0];
      if (splitButton) splitButton.click();
      var secondTarget = document.querySelector('#damage-weapons select[id$="-target"]');
      if (secondTarget) { secondTarget.value = '1'; __fire(secondTarget, 'change'); }
      var damageTargets = document.querySelectorAll('#damage-result .damage-target-result').length;
      if (damageTargets !== 2) damageRows = 0;
      document.getElementById('tab-references').click();
      document.getElementById('ref-tab-faction').click();
      var dialogTerm = document.querySelector('#game-units .rule-term');
      if (dialogTerm) { dialogTerm.click(); document.getElementById('rule-dialog-close').click(); }
      document.getElementById('tab-list-settings').click();
      return { entries: document.querySelectorAll('#selection-list li').length, changed: changed,
        cheat: document.querySelectorAll('#cheatsheet .cheat-item').length, units: document.querySelectorAll('#game-units details').length,
        errors: document.querySelectorAll('#validation li.error').length, dialogCards: dialogCards, datacards: datacards, compact: compact, damage: damageRows, generated: generatedBadges, eyebrow: document.getElementById('faction-eyebrow').textContent };
    })()`);
    console.log(id.padEnd(24), JSON.stringify(result));
    if (!result.entries) problems.push(`${id}: no entries added`);
    if (result.dialogCards !== 1) problems.push(`${id}: catalogue datasheet dialog missing`);
    if (result.datacards !== result.entries || result.compact !== result.entries) problems.push(`${id}: game view shows ${result.datacards} cards / ${result.compact} compact for ${result.entries} entries`);
    if (!result.damage) problems.push(`${id}: damage calculator shows no result`);
    if (result.generated === 0) problems.push(`${id}: generated texts are not labelled`);
  }

  // Bundled reference PDF: game-view link jumps to page 3, chapter buttons switch pages
  const playRef = await evaluate(`(async function () {
    ${helpers}
    document.getElementById('tab-game-step').click();
    document.querySelector('#game-step a[data-playref-page]').click();
    await __wait(function () { return !document.getElementById('ref-playref').hidden && !!document.querySelector('#playref-viewer iframe'); });
    var first = document.querySelector('#playref-viewer iframe').getAttribute('src');
    document.querySelector('.playref-chapters [data-playref-page="6"]').click();
    var second = document.querySelector('#playref-viewer iframe').getAttribute('src');
    var pressed = document.querySelector('.playref-chapters [aria-pressed="true"]').getAttribute('data-playref-page');
    var references = !document.getElementById('references').hidden;
    document.getElementById('tab-list-settings').click();
    return { references: references, first: first, second: second, pressed: pressed, frames: document.querySelectorAll('#playref-viewer iframe').length };
  })()`);
  console.log("Play reference:", JSON.stringify(playRef));
  if (!playRef.references || playRef.first !== "referenz/cormorant-rules-reference.pdf#page=3" || playRef.second !== "referenz/cormorant-rules-reference.pdf#page=6" || playRef.pressed !== "6" || playRef.frames !== 1) problems.push("Play reference: viewer did not open or switch pages");
  if (!readFileSync(root + "referenz/cormorant-rules-reference.pdf").subarray(0, 5).equals(Buffer.from("%PDF-"))) problems.push("Play reference: PDF missing");

  // 3. Bulk editing of identical models
  const bulk = await evaluate(`(async function () {
    ${helpers}
    var select = document.getElementById('faction');
    select.value = 'adepta-sororitas'; __fire(select, 'change');
    await __wait(function () { return !document.documentElement.classList.contains('is-loading') && ListRules.faction().id === 'adepta-sororitas'; });
    document.getElementById('tab-units-step').click();
    document.getElementById('add-battle-sisters-squad').click();
    var entry = ListRules.faction() && null;
    var id = document.querySelector('#roster article.roster-card').id;
    var unit = ListRules.findUnit('battle-sisters-squad');
    var row = -1;
    unit.loadout.rows.forEach(function (r, i) { if (r.name === 'Battle Sister') row = i; });
    var prefix = 'gear-' + id + '-' + row + '-g';
    var count = document.querySelector('#roster select[id^="' + prefix + '"][id$="-count"]');
    var slotSelect = function () {
      return Array.prototype.filter.call(document.querySelectorAll('#roster select[id^="' + prefix + '"]'), function (s) {
        return !/-count$|-mode$/.test(s.id) && Array.prototype.some.call(s.options, function (o) { return /Meltagun/.test(o.textContent); });
      })[0];
    };
    var meltaOption = function (s) { return Array.prototype.find.call(s.options, function (o) { return /^Meltagun/.test(o.textContent); }); };
    var allBlocked = meltaOption(slotSelect()).disabled;
    count = document.querySelector('#roster select[id^="' + prefix + '"][id$="-count"]');
    count.value = '2'; __fire(count, 'change');
    var s = slotSelect();
    var option = meltaOption(s);
    var twoAllowed = !option.disabled;
    s.value = option.value; __fire(s, 'change');
    var stateEntry = JSON.parse(localStorage.getItem('armeewerkstatt-v3')).entries.filter(function (e) { return e.id === id; })[0];
    var counts = ListRules.loadoutCounts(unit, stateEntry.models, stateEntry.split, stateEntry.loadout);
    var groups = Array.prototype.map.call(document.querySelectorAll('#' + id + ' .gear-summary'), function (p) { return p.textContent; });
    return { allBlocked: allBlocked, twoAllowed: twoAllowed, melta: counts['meltagun-battle-sisters-squad'] || 0,
      singles: document.querySelectorAll('#' + id + ' details.model-single').length, groups: groups };
  })()`);
  console.log("Bulk edit:", JSON.stringify(bulk));
  if (!bulk.allBlocked) problems.push("Bulk edit: meltagun for all 9 Battle Sisters should be blocked by the limit");
  if (!bulk.twoAllowed || bulk.melta !== 2) problems.push("Bulk edit: two meltaguns should be applied to two models");
  if (!bulk.singles) problems.push("Bulk edit: single-model editor missing");

  // 3b. Tournament export buttons
  const tournament = await evaluate(`(async function () {
    ${helpers}
    document.getElementById('tab-detachments-step').click();
    if (!document.querySelector('#detachments input[type=checkbox]:checked')) {
      var box = document.querySelector('#detachments input[type=checkbox]:not(:disabled)');
      box.checked = true; __fire(box, 'change');
    }
    var disposition = document.getElementById('force-disposition');
    var chosen = disposition.options.length > 1 ? disposition.options[1].value : '';
    if (chosen) { disposition.value = chosen; __fire(disposition, 'change'); }
    document.getElementById('tab-review-step').click();
    document.getElementById('tournament-copy').click();
    await __wait(function () { return /kopiert|blockiert/.test(document.querySelector('.tournament-status').textContent); });
    var dialogText = document.querySelector('#rule-dialog-body .tournament-text');
    var dialogOk = /kopiert/.test(document.querySelector('.tournament-status').textContent) || (dialogText && dialogText.value.length > 50);
    document.getElementById('rule-dialog-close').click();
    document.getElementById('tournament-export').click();
    var text = PlaySheet.tournamentText(JSON.parse(localStorage.getItem('armeewerkstatt-v3')));
    return { dialogOk: dialogOk, chosen: chosen, hasDisposition: !!chosen && text.split('\\r\\n')[3] === chosen, status: document.querySelector('.tournament-status').textContent, first: text.split('\\r\\n')[0], lines: text.split('\\r\\n').length };
  })()`);
  console.log("Tournament:", JSON.stringify(tournament));
  if (!/Points\)$/.test(tournament.first) || tournament.lines < 5 || !tournament.dialogOk || !tournament.hasDisposition) problems.push("Tournament export text malformed or copy fallback missing");

  // 3c. BattleScribe export (.rosz for Yellowscribe) imports back
  const rosz = await evaluate(`(async function () {
    ${helpers}
    var original = URL.createObjectURL;
    var captured = null;
    URL.createObjectURL = function (blob) { captured = blob; return original.call(URL, blob); };
    document.getElementById('rosz-export').click();
    URL.createObjectURL = original;
    if (!captured) return { error: 'no blob' };
    var before = JSON.parse(localStorage.getItem('armeewerkstatt-v3'));
    var beforePoints = document.getElementById('tab-status-review').textContent;
    var bytes = new Uint8Array(await captured.arrayBuffer());
    var xml = PlaySheet.battleScribeXml(before);
    var input = document.getElementById('import-file');
    var transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'export.rosz'));
    var confirmOriginal = window.confirm;
    window.confirm = function () { return true; };
    document.getElementById('save-status').textContent = '';
    input.files = transfer.files; __fire(input, 'change');
    await __wait(function () { return /importiert|fehlgeschlagen/.test(document.getElementById('save-status').textContent); });
    window.confirm = confirmOriginal;
    var after = JSON.parse(localStorage.getItem('armeewerkstatt-v3'));
    return { zip: bytes[0] === 0x50 && bytes[1] === 0x4b, size: bytes.length, gameSystem: xml.indexOf('sys-352e-adc2-7639-d6a9') > 0,
      status: document.getElementById('save-status').textContent, entries: after.entries.length, expected: before.entries.length,
      units: after.entries.map(function (e) { return e.unitId; }).join(',') === before.entries.map(function (e) { return e.unitId; }).join(','),
      points: document.getElementById('tab-status-review').textContent.split(' ')[0] === beforePoints.split(' ')[0], warlord: !!after.warlordId === !!before.warlordId };
  })()`);
  console.log("Rosz export:", JSON.stringify(rosz));
  if (rosz.error || !rosz.zip || !rosz.gameSystem || !/importiert/.test(rosz.status) || rosz.entries !== rosz.expected || !rosz.units || !rosz.points || !rosz.warlord) {
    problems.push("BattleScribe export does not round-trip: " + JSON.stringify(rosz));
  }

  // 4. Import of an exported list
  const imported = await evaluate(`(async function () {
    ${helpers}
    var marker = '=== ARMEEWERKSTATT-DATEN (für den Import, bitte nicht verändern) ===';
    var exported = JSON.parse(localStorage.getItem('armeewerkstatt-v3'));
    exported.name = 'Importtest';
    var text = 'Exportierter Text\\r\\n\\r\\n' + marker + '\\r\\n' + JSON.stringify(exported);
    var select = document.getElementById('faction');
    select.value = 'orks'; __fire(select, 'change');
    await __wait(function () { return !document.documentElement.classList.contains('is-loading') && ListRules.faction().id === 'orks'; });
    var input = document.getElementById('import-file');
    var transfer = new DataTransfer();
    transfer.items.add(new File([text], 'liste.txt', { type: 'text/plain' }));
    input.files = transfer.files; __fire(input, 'change');
    await __wait(function () { return ListRules.faction().id === exported.factionId && document.getElementById('list-name').value === 'Importtest'; });
    var good = { faction: document.getElementById('faction').value, entries: document.querySelectorAll('#selection-list li').length,
      expected: exported.entries.length, status: document.getElementById('save-status').textContent };
    transfer = new DataTransfer();
    transfer.items.add(new File(['kein Inhalt'], 'falsch.txt', { type: 'text/plain' }));
    input.files = transfer.files; __fire(input, 'change');
    await __wait(function () { return /fehlgeschlagen/.test(document.getElementById('save-status').textContent); });
    good.bad = document.getElementById('save-status').textContent;
    good.unchanged = document.querySelectorAll('#selection-list li').length;
    return good;
  })()`);
  console.log("Import:", JSON.stringify(imported));
  if (imported.entries !== imported.expected || !/importiert/.test(imported.status)) problems.push("Import: exported list was not restored");
  if (imported.unchanged !== imported.expected) problems.push("Import: invalid file changed the list");

  // 5. Example lists import without errors (own format, BattleScribe .ros and zipped .rosz)
  for (const file of readdirSync(root + "beispiele").filter((name) => /\.(txt|ros|rosz)$/.test(name))) {
    const base64 = readFileSync(root + "beispiele/" + file).toString("base64");
    const foreign = !file.endsWith(".txt");
    const example = await evaluate(`(async function () {
      ${helpers}
      document.getElementById('save-status').textContent = '';
      var binary = atob(${JSON.stringify(base64)});
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      var input = document.getElementById('import-file');
      var transfer = new DataTransfer();
      transfer.items.add(new File([bytes], ${JSON.stringify(file)}));
      input.files = transfer.files; __fire(input, 'change');
      await __wait(function () { return /importiert|fehlgeschlagen/.test(document.getElementById('save-status').textContent); });
      return { status: document.getElementById('save-status').textContent, errors: document.querySelectorAll('#validation li.error').length,
        entries: document.querySelectorAll('#selection-list li').length, points: document.getElementById('tab-status-review').textContent,
        notices: Array.prototype.map.call(document.querySelectorAll('#storage-notices li'), function (li) { return li.textContent; }) };
    })()`);
    console.log("Example " + file + ":", JSON.stringify(example));
    const unexpected = example.notices.filter((text) => !(foreign && /^Aus (BattleScribe|NewRecruit)|Leader ohne Zuordnung/.test(text)));
    if (!/importiert/.test(example.status) || example.errors || unexpected.length) problems.push(`Example ${file} does not import cleanly: ${JSON.stringify(unexpected)}`);
    if (foreign && (example.entries !== 14 || !/^1995\/2000/.test(example.points))) problems.push(`Example ${file}: expected 14 units and 1995 points`);
  }

  // 6. Reload keeps the last list
  const before = await evaluate("localStorage.getItem('armeewerkstatt-v3')");
  await load(page);
  const after = await evaluate("({ status: document.getElementById('save-status').textContent, entries: document.querySelectorAll('#selection-list li').length })");
  console.log("Reload:", JSON.stringify(after));
  if (!before || !after.entries) problems.push("Reload lost the saved list");
}

try {
  await run();
} catch (error) {
  problems.push("Runner: " + error.stack);
} finally {
  try { socket?.close(); } catch (error) { /* ignore */ }
  browser.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch (error) { /* profile still locked */ }
}
if (problems.length) {
  console.error("\nUI problems:\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log("\nUI smoke test passed.");
