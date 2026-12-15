var ListImport = (function () {
  var DETACHMENT_ALIASES = { 'hearthband covenant': 'Hearthguard Covenant', 'lord of the forge': 'Lords of the Forge', radzone: 'Rad-Zone Corps' };
  var FACTION_ALIASES = { 'imperial guard': 'Astra Militarum', 'league of votann': 'Leagues of Votann' };
  var NAME_ALIASES = {
    'astartes chainsword': 'Chainsword',
    'exo armour grenade launcher': 'Exoarmour grenade launcher',
    'kombi rokkit': 'Kombi-weapon',
    'kombi shoota': 'Kombi-weapon',
    'leaders bio weapons': 'Leader\u2019s cult weapons',
    'pan spectral scanner': 'Panspectral Scanner',
    'squig bomb': 'Bomb Squig'
  };
  var DIACRITICS = [
    [/[\u00e0-\u00e5\u0101]/g, 'a'], [/[\u00e7]/g, 'c'], [/[\u00e8-\u00eb\u0113]/g, 'e'], [/[\u00ec-\u00ef\u012b]/g, 'i'],
    [/[\u00f1]/g, 'n'], [/[\u00f2-\u00f6\u00f8\u014d]/g, 'o'], [/[\u00f9-\u00fc\u016b]/g, 'u'], [/[\u00fd\u00ff]/g, 'y']
  ];
  var MAX_SEARCH = 200000;

  // ---------- Helpers ----------

  function isArray(value) {
    return Object.prototype.toString.call(value) === '[object Array]';
  }

  function has(object, key) {
    return object !== null && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key);
  }

  function list(value) {
    return isArray(value) ? value : [];
  }

  function text(value) {
    return typeof value === 'string' ? value : '';
  }

  function contains(items, value) {
    var i;
    for (i = 0; i < items.length; i += 1) if (items[i] === value) return true;
    return false;
  }

  function trim(value) {
    return String(value).replace(/^\s+|\s+$/g, '');
  }

  function norm(value) {
    var result = String(value).toLowerCase();
    var i;
    for (i = 0; i < DIACRITICS.length; i += 1) result = result.replace(DIACRITICS[i][0], DIACRITICS[i][1]);
    return trim(result.replace(/['\u2019\u2018`"\u201c\u201d]/g, '').replace(/[\s\-\u2010-\u2015\u2212]+/g, ' '));
  }

  function punctuation(value) {
    return String(value).replace(/[\u2010-\u2015]/g, '-').replace(/\s*&\s*/g, ' and ').replace(/\bautocanon\b/gi, 'autocannon');
  }

  function variants(value) {
    var result = [value, punctuation(value)];
    var alias = NAME_ALIASES[norm(punctuation(value))];
    if (alias) result.push(alias);
    return result;
  }

  function nameKeys(value) {
    var keys = {};
    var all = variants(value);
    var match;
    var i;
    for (i = 0; i < all.length; i += 1) {
      keys[norm(all[i])] = true;
      keys[norm('The ' + all[i])] = true;
      match = /^the\s+(.+)$/i.exec(trim(all[i]));
      if (match) keys[norm(match[1])] = true;
    }
    return keys;
  }

  function singular(value) {
    return norm(value).replace(/s\b/g, '');
  }

  function count(selection) {
    return typeof selection.number === 'number' && selection.number > 0 ? selection.number : 1;
  }

  function points(selection) {
    var costs = list(selection.costs);
    var i;
    for (i = 0; i < costs.length; i += 1) {
      if (text(costs[i].name) === 'pts' && typeof costs[i].value === 'number') return costs[i].value;
    }
    return 0;
  }

  function categoryNames(selection) {
    var result = [];
    var categories = list(selection.categories);
    var i;
    for (i = 0; i < categories.length; i += 1) if (text(categories[i].name)) result.push(categories[i].name);
    return result;
  }

  function entryIds(selection) {
    var raw = text(selection.entryId).split('::');
    var result = [];
    var i;
    for (i = 0; i < raw.length; i += 1) if (raw[i]) result.push(raw[i]);
    return result;
  }

  function children(selection) {
    return list(selection.selections);
  }

  function totalPoints(selection) {
    var sum = points(selection);
    var kids = children(selection);
    var i;
    for (i = 0; i < kids.length; i += 1) sum += totalPoints(kids[i]);
    return sum;
  }

  // ---------- Baum lesen ----------

  function rosterOf(value) {
    if (!value || typeof value !== 'object') return null;
    if (value.roster && typeof value.roster === 'object' && isArray(value.roster.forces)) return value.roster;
    if (isArray(value.forces)) return value;
    return null;
  }

  function forcesOf(roster) {
    var result = [];
    function walk(forces) {
      var i;
      for (i = 0; i < forces.length; i += 1) {
        result.push(forces[i]);
        walk(list(forces[i].forces));
      }
    }
    walk(list(roster.forces));
    return result;
  }

  function isUnit(selection) {
    return selection.type === 'unit' || selection.type === 'model';
  }

  function itemNode(selection, multiplier) {
    return { name: text(selection.name), ids: entryIds(selection), count: count(selection) * multiplier, weapon: false,
      categories: categoryNames(selection), group: text(selection.group), points: points(selection), children: [] };
  }

  function collectItems(selection, target) {
    var kids = children(selection);
    var node;
    var i;
    var j;
    for (i = 0; i < kids.length; i += 1) {
      if (kids[i].type === 'model') continue;
      node = itemNode(kids[i], 1);
      for (j = 0; j < node.categories.length; j += 1) if (/ Weapon$/.test(node.categories[j])) node.weapon = true;
      collectItems(kids[i], node.children);
      target.push(node);
    }
  }

  function parseUnit(selection) {
    var unit = { name: text(selection.name), ids: entryIds(selection), points: totalPoints(selection), ownPoints: points(selection), categories: categoryNames(selection),
      keywordCategories: [], groups: [], items: [] };
    var categories = list(selection.categories);
    var kids = children(selection);
    var group;
    var i;
    for (i = 0; i < categories.length; i += 1) {
      if (/^40kdc-keyword-/.test(text(categories[i].id)) && text(categories[i].name)) unit.keywordCategories.push(categories[i].name);
    }
    if (selection.type === 'model') {
      group = { name: unit.name, ids: unit.ids, count: count(selection), items: [] };
      collectItems(selection, group.items);
      unit.groups.push(group);
      return unit;
    }
    collectModels(selection, unit.groups);
    collectItems(selection, unit.items);
    return unit;
  }

  function collectModels(selection, groups) {
    var kids = children(selection);
    var group;
    var i;
    for (i = 0; i < kids.length; i += 1) {
      if (kids[i].type !== 'model') {
        collectModels(kids[i], groups);
        continue;
      }
      group = { name: text(kids[i].name), ids: entryIds(kids[i]), count: count(kids[i]), items: [] };
      collectItems(kids[i], group.items);
      groups.push(group);
    }
  }

  function configValues(selections, pattern) {
    var result = [];
    var kids;
    var i;
    var j;
    for (i = 0; i < selections.length; i += 1) {
      if (!pattern.test(text(selections[i].name))) continue;
      kids = children(selections[i]);
      for (j = 0; j < kids.length; j += 1) if (text(kids[j].name)) result.push(kids[j].name);
    }
    return result;
  }

  function parse(value) {
    var roster = rosterOf(value);
    var forces;
    var parsed;
    var top;
    var match;
    var categories;
    var i;
    var j;
    if (!roster) return null;
    forces = forcesOf(roster);
    parsed = { name: text(roster.name) || text(value.name) || 'Importierte Liste', generatedBy: text(roster.generatedBy) || text(value.generatedBy),
      factionNames: [], detachments: [], battleSize: '', forceDisposition: '', units: [], others: [], forces: forces.length, total: points(roster) };
    for (i = 0; i < forces.length; i += 1) {
      if (text(forces[i].catalogueName)) parsed.factionNames.push(forces[i].catalogueName);
      top = children(forces[i]);
      parsed.detachments = parsed.detachments.concat(configValues(top, /^detachments?(\s+choice)?$/i));
      if (!parsed.battleSize) parsed.battleSize = configValues(top, /^battle\s*size$/i)[0] || '';
      if (!parsed.forceDisposition) parsed.forceDisposition = configValues(top, /^force\s*disposition$/i)[0] || '';
      for (j = 0; j < top.length; j += 1) {
        if (isUnit(top[j])) parsed.units.push(parseUnit(top[j]));
        else if (!/^(detachments?(\s+choice)?|battle\s*size|force\s*disposition)$/i.test(text(top[j].name))) parsed.others.push(text(top[j].name));
      }
    }
    for (i = 0; i < parsed.units.length; i += 1) {
      categories = parsed.units[i].categories;
      for (j = 0; j < categories.length; j += 1) {
        match = /^Faction:\s*(.+)$/.exec(categories[j]);
        if (match && !contains(parsed.factionNames, trim(match[1]))) parsed.factionNames.push(trim(match[1]));
      }
    }
    return parsed;
  }

  // ---------- Fraktion ----------

  function factionCandidates(name) {
    var result = [];
    var parts = String(name).split(/\s+-\s+/);
    var aliases = [];
    var alias;
    var i;
    for (i = parts.length - 1; i >= 0; i -= 1) {
      if (trim(parts[i])) result.push(trim(parts[i]));
    }
    result.push(trim(name));
    for (i = 0; i < result.length; i += 1) {
      alias = has(FACTION_ALIASES, norm(result[i])) ? FACTION_ALIASES[norm(result[i])] : null;
      if (alias && !contains(aliases, alias)) aliases.push(alias);
    }
    return aliases.concat(result);
  }

  function factionFor(parsed) {
    var index = ListRules.factionIndex();
    var candidates;
    var key;
    var i;
    var j;
    var k;
    for (i = 0; i < parsed.factionNames.length; i += 1) {
      candidates = factionCandidates(parsed.factionNames[i]);
      for (j = 0; j < candidates.length; j += 1) {
        key = norm(candidates[j]);
        for (k = 0; k < index.length; k += 1) {
          if (norm(index[k].name) === key || norm(index[k].id.replace(/-/g, ' ')) === key) return index[k].id;
        }
        for (k = 0; k < index.length; k += 1) {
          if (contains(normList(index[k].aliases || []), key)) return index[k].id;
        }
      }
    }
    return null;
  }

  function normList(values) {
    var result = [];
    var i;
    for (i = 0; i < values.length; i += 1) result.push(norm(values[i]));
    return result;
  }

  // ---------- Einheiten & Ausrüstung zuordnen ----------

  function unitCandidates(name, factionName) {
    var result = [name];
    var parts = String(name).split(/\s+--?\s+/);
    var nickname = String(name).replace(/\s+(?:["\u201c][^"\u201d]+["\u201d]|'[^']+')\s*$/, '');
    var prefix = factionName + ' ';
    var rest;
    if (parts.length > 1) result.push(trim(parts[parts.length - 1]));
    if (nickname !== name) result.push(nickname);
    if (factionName && String(name).length > prefix.length && String(name).toLowerCase().indexOf(prefix.toLowerCase()) === 0) {
      rest = trim(String(name).slice(prefix.length));
      if (rest) {
        result.push(rest);
        result.push('Chaos ' + rest);
      }
    }
    return result;
  }

  function findUnit(parsedUnit, faction) {
    var units = faction.units;
    var candidates = unitCandidates(parsedUnit.name, faction.name);
    var key;
    var i;
    var j;
    var k;
    for (i = 0; i < parsedUnit.ids.length; i += 1) {
      for (j = 0; j < units.length; j += 1) if (contains(units[j].bsdata || [], parsedUnit.ids[i])) return units[j];
    }
    for (i = 0; i < candidates.length; i += 1) {
      key = norm(candidates[i]);
      for (j = 0; j < units.length; j += 1) {
        if (norm(units[j].name) === key) return units[j];
        for (k = 0; k < (units[j].aliases || []).length; k += 1) if (norm(units[j].aliases[k]) === key) return units[j];
      }
    }
    return null;
  }

  function findItem(unit, node) {
    var keys = nameKeys(node.name);
    var single = {};
    var matches = [];
    var all;
    var id;
    var i;
    for (i = 0; i < node.ids.length; i += 1) {
      if (has(unit.itemRefs || {}, node.ids[i])) return unit.itemRefs[node.ids[i]];
    }
    all = variants(node.name);
    for (i = 0; i < all.length; i += 1) single[singular(all[i])] = true;
    for (id in unit.items) {
      if (!has(unit.items, id)) continue;
      all = variants(unit.items[id]);
      for (i = 0; i < all.length; i += 1) {
        if (has(keys, norm(all[i]))) return id;
      }
      for (i = 0; i < all.length; i += 1) {
        if (has(single, singular(all[i]))) { matches.push(id); break; }
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function enhancementKey(name) {
    return norm(String(name).replace(/\(\s*upgrade\s*\)/gi, '').replace(/\bupgrade\b/gi, ''));
  }

  function findEnhancement(faction, name, detachmentIds) {
    var key = enhancementKey(name);
    var fallback = null;
    var i;
    var j;
    for (i = 0; i < faction.detachments.length; i += 1) {
      for (j = 0; j < faction.detachments[i].enhancements.length; j += 1) {
        if (enhancementKey(faction.detachments[i].enhancements[j].name) !== key) continue;
        if (!detachmentIds || contains(detachmentIds, faction.detachments[i].id)) return faction.detachments[i].enhancements[j];
        if (!fallback) fallback = faction.detachments[i].enhancements[j];
      }
    }
    return fallback;
  }

  function findDetachment(faction, name) {
    var cleaned = trim(String(name).replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2010-\u2015]/g, '-')
      .replace(/\s*\(\s*\d*\s*(?:detachment points?|dp|pd)\s*\)/gi, ''));
    var key = norm(DETACHMENT_ALIASES[norm(cleaned)] || cleaned);
    var i;
    for (i = 0; i < faction.detachments.length; i += 1) if (norm(faction.detachments[i].name) === key) return faction.detachments[i];
    return null;
  }

  function choiceKeyword(unit, name) {
    var key = norm(String(name).replace(/^mark of\s+/i, ''));
    var i;
    for (i = 0; i < unit.choiceKeywords.length; i += 1) if (norm(unit.choiceKeywords[i][0]) === key) return unit.choiceKeywords[i];
    return null;
  }

  function scanItems(nodes, unit, faction, bag) {
    var attachment;
    var choice;
    var item;
    var i;
    for (i = 0; i < nodes.length; i += 1) {
      attachment = /^40kdc Attachment:(leader|support):(confirmed|provisional)$/.exec(nodes[i].group);
      if (attachment) { bag.attachment = { name: nodes[i].name, role: attachment[1] }; continue; }
      if (/^warlord$/i.test(trim(nodes[i].name))) { bag.warlord = true; continue; }
      if (/^enhancements?/i.test(nodes[i].group) || (!findItem(unit, nodes[i]) && findEnhancement(faction, nodes[i].name))) {
        if (!bag.enhancement) bag.enhancement = { name: nodes[i].name, points: nodes[i].points };
        continue;
      }
      item = findItem(unit, nodes[i]);
      if (item) {
        bag.items[item] = (bag.items[item] || 0) + nodes[i].count;
        continue;
      }
      choice = choiceKeyword(unit, nodes[i].name);
      if (choice) { bag.choices.push(choice); continue; }
      if (nodes[i].children.length) scanItems(nodes[i].children, unit, faction, bag);
      else if (nodes[i].weapon) bag.unknown.push(nodes[i].name);
    }
  }

  function newBag() {
    return { items: {}, unknown: [], choices: [], warlord: false, enhancement: null, attachment: null };
  }

  // ---------- Picks suchen ----------

  function combos(slot) {
    var result = [];
    function walk(from, left, acc) {
      var i;
      if (left === 0) {
        if (ListRules.validPicks(slot, acc)) result.push(acc.slice(0));
        return;
      }
      for (i = from; i < slot.choices.length; i += 1) {
        acc.push(i);
        walk(slot.repeats || !slot.choices[i].length ? i : i + 1, left - 1, acc);
        acc.pop();
      }
    }
    walk(0, slot.picks, []);
    return result;
  }

  function addChoice(totals, choice, sign) {
    var i;
    for (i = 0; i < choice.length; i += 1) totals[choice[i][0]] = (totals[choice[i][0]] || 0) + sign * choice[i][1];
  }

  function templateMap(row) {
    var map = {};
    addChoice(map, row.template, 1);
    return map;
  }

  function fits(totals, wanted, implicit, final) {
    var id;
    for (id in totals) {
      if (!has(totals, id) || !totals[id]) continue;
      if (has(wanted, id)) {
        if (totals[id] > wanted[id]) return false;
      } else if (!implicit || !has(implicit, id) || totals[id] > implicit[id]) {
        return false;
      }
    }
    if (final) {
      for (id in wanted) if (has(wanted, id) && wanted[id] && (totals[id] || 0) !== wanted[id]) return false;
    }
    return true;
  }

  function findPicks(slots, wanted, implicit, budget) {
    var lists = [];
    var picks = [];
    var totals = {};
    var i;
    for (i = 0; i < slots.length; i += 1) lists.push(combos(slots[i]));
    function walk(s) {
      var options;
      var j;
      var k;
      if (budget.left-- <= 0) return false;
      if (s === slots.length) return fits(totals, wanted, implicit, true);
      options = lists[s];
      for (j = 0; j < options.length; j += 1) {
        for (k = 0; k < options[j].length; k += 1) addChoice(totals, slots[s].choices[options[j][k]], 1);
        if (fits(totals, wanted, implicit, false)) {
          picks.push(options[j]);
          if (walk(s + 1)) return true;
          picks.pop();
        }
        for (k = 0; k < options[j].length; k += 1) addChoice(totals, slots[s].choices[options[j][k]], -1);
      }
      return false;
    }
    return walk(0) ? picks : null;
  }

  function isEmpty(map) {
    var id;
    for (id in map) if (has(map, id) && map[id]) return false;
    return true;
  }

  function pickFor(row, wanted) {
    var implicit = templateMap(row);
    var passes = [null, implicit];
    var budget = { left: MAX_SEARCH };
    var picks;
    var i;
    if (row.plain) {
      return fits(templateMap(row), wanted, null, true) || fits(templateMap(row), wanted, implicit, true) ? { mode: 'regular', picks: [] } : null;
    }
    for (i = 0; i < passes.length; i += 1) {
      if (i === 1 && isEmpty(wanted) && row.bare > 0) return { mode: 'bare', picks: [] };
      picks = findPicks(row.regular, wanted, passes[i], budget);
      if (picks) return { mode: 'regular', picks: picks };
      if (row.alternate.length) {
        picks = findPicks(row.alternate, wanted, passes[i], budget);
        if (picks) return { mode: 'alternate', picks: picks };
      }
    }
    if (isEmpty(wanted) && row.bare > 0) return { mode: 'bare', picks: [] };
    return null;
  }

  function splitPerModel(items, models, spread) {
    var result = [];
    var start = 0;
    var id;
    var base;
    var extra;
    var amount;
    var k;
    var m;
    for (m = 0; m < models; m += 1) result.push({});
    for (id in items) {
      if (!has(items, id)) continue;
      base = Math.floor(items[id] / models);
      extra = items[id] - base * models;
      for (m = 0; m < models; m += 1) {
        k = spread ? (m - start + models) % models : m;
        amount = base + (k < extra ? 1 : 0);
        if (amount) result[m][id] = amount;
      }
      if (spread) start = (start + extra) % models;
    }
    return result;
  }

  function assignModels(unit, candidates, perModel, rowCounts, rowMax) {
    var counts = rowCounts.slice(0);
    var picks = [];
    var pick;
    var r;
    var c;
    var m;
    for (m = 0; m < perModel.length; m += 1) {
      pick = null;
      for (c = 0; c < candidates.length && !pick; c += 1) {
        r = candidates[c];
        if (candidates.length > 1 && counts[r] >= rowMax[r]) continue;
        pick = pickFor(unit.loadout.rows[r], perModel[m]);
        if (pick) { picks.push([r, pick]); counts[r] += 1; }
      }
      if (!pick) return null;
    }
    return picks;
  }

  function rowName(name) {
    return String(name).replace(/#[1-9][0-9]*$/, '');
  }

  function rowsFor(unit, groupName) {
    var rows = unit.loadout.rows;
    var key = norm(groupName);
    var single = singular(groupName);
    var result = [];
    var r;
    if (rows.length === 1) return [0];
    for (r = 0; r < rows.length; r += 1) if (norm(rowName(rows[r].name)) === key || norm(rows[r].label) === key) result.push(r);
    if (result.length) return result;
    for (r = 0; r < rows.length; r += 1) if (singular(rowName(rows[r].name)) === single) result.push(r);
    return result;
  }

  function rowFor(unit, groupName) {
    var rows = rowsFor(unit, groupName);
    return rows.length ? rows[0] : -1;
  }

  function sameCounts(a, b) {
    var i;
    if (a.length !== b.length) return false;
    for (i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }

  function addMap(target, source) {
    var id;
    for (id in source) if (has(source, id)) target[id] = (target[id] || 0) + source[id];
  }

  function reachable(slots, extra) {
    var ids = {};
    var s;
    var c;
    var k;
    for (s = 0; s < slots.length; s += 1) {
      for (c = 0; c < slots[s].choices.length; c += 1) {
        for (k = 0; k < slots[s].choices[c].length; k += 1) ids[slots[s].choices[c][k][0]] = true;
      }
    }
    for (k = 0; k < (extra || []).length; k += 1) ids[extra[k][0]] = true;
    return ids;
  }

  function moveUnitItems(unit, rows, items, target) {
    var unitIds = reachable(unit.loadout.unitSlots, null);
    var rowIds = {};
    var id;
    var i;
    for (i = 0; i < rows.length; i += 1) addKeys(rowIds, reachable(unit.loadout.rows[rows[i]].regular.concat(unit.loadout.rows[rows[i]].alternate), unit.loadout.rows[rows[i]].template));
    for (id in items) {
      if (!has(items, id) || !has(unitIds, id) || has(rowIds, id)) continue;
      target[id] = (target[id] || 0) + items[id];
      delete items[id];
    }
  }

  function addKeys(target, source) {
    var id;
    for (id in source) if (has(source, id)) target[id] = true;
  }

  function loadoutFor(unit, parsedUnit, faction, bag) {
    var groups = parsedUnit.groups.length ? parsedUnit.groups.slice(0) : [{ name: parsedUnit.name, ids: parsedUnit.ids, count: 1, items: parsedUnit.items }];
    var ownItems = parsedUnit.groups.length ? parsedUnit.items : [];
    var extraItems = [];
    var kept = [];
    var gi;
    if (groups.length > 1) {
      for (gi = 0; gi < groups.length; gi += 1) {
        if (norm(groups[gi].name) === norm(unit.name) && rowFor(unit, groups[gi].name) < 0) extraItems = extraItems.concat(groups[gi].items);
        else kept.push(groups[gi]);
      }
      if (kept.length) groups = kept;
      else extraItems = [];
    }
    var models = 0;
    var size;
    var rowPicks = [];
    var rowCounts = [];
    var failed = false;
    var group;
    var groupBag;
    var assigned;
    var split = -1;
    var loadout;
    var unitItems = newBag();
    var unitPicks;
    var counts = {};
    var candidates;
    var rowMax = [];
    var r;
    var g;
    var m;
    var s;
    for (r = 0; r < unit.loadout.rows.length; r += 1) { rowPicks.push([]); rowCounts.push(0); rowMax.push(0); }
    for (g = 0; g < groups.length; g += 1) models += groups[g].count;
    size = ListRules.sizeOf(unit, models);
    for (s = 0; size && s < size.splits.length; s += 1) {
      for (r = 0; r < rowMax.length; r += 1) rowMax[r] = Math.max(rowMax[r], size.splits[s].rows[r]);
    }
    for (g = 0; g < groups.length; g += 1) {
      group = groups[g];
      groupBag = newBag();
      scanItems(group.items, unit, faction, groupBag);
      mergeSpecial(bag, groupBag);
      if (!size) {
        addMap(counts, groupBag.items);
        continue;
      }
      candidates = rowsFor(unit, group.name);
      if (!candidates.length) for (r = 0; r < unit.loadout.rows.length; r += 1) candidates.push(r);
      moveUnitItems(unit, candidates, groupBag.items, unitItems.items);
      addMap(counts, groupBag.items);
      assigned = assignModels(unit, candidates, splitPerModel(groupBag.items, group.count, false), rowCounts, rowMax) ||
        assignModels(unit, candidates, splitPerModel(groupBag.items, group.count, true), rowCounts, rowMax);
      if (!assigned) {
        failed = true;
        continue;
      }
      for (m = 0; m < assigned.length; m += 1) {
        rowPicks[assigned[m][0]].push(assigned[m][1]);
        rowCounts[assigned[m][0]] += 1;
      }
    }
    scanItems(ownItems.concat(extraItems), unit, faction, unitItems);
    mergeSpecial(bag, unitItems);
    addMap(counts, unitItems.items);
    if (!size) return { models: ListRules.defaultSize(unit), split: 0, loadout: null, reason: 'size', counts: counts, wanted: models };
    for (s = 0; s < size.splits.length; s += 1) if (sameCounts(size.splits[s].rows, rowCounts)) split = s;
    if (failed || split < 0) return { models: models, split: 0, loadout: null, reason: 'loadout', counts: counts };
    unitPicks = unit.loadout.unitSlots.length ? findPicks(unit.loadout.unitSlots, unitItems.items, unitDefaults(unit, size, split), { left: MAX_SEARCH }) : [];
    if (!unitPicks) return { models: models, split: split, loadout: null, reason: 'loadout', counts: counts };
    if (!unit.loadout.unitSlots.length && !isEmpty(unitItems.items)) return { models: models, split: split, loadout: null, reason: 'loadout', counts: counts };
    loadout = { rows: rowPicks, unit: unitPicks };
    if (!ListRules.checkLoadout(unit, models, split, loadout).structural) return { models: models, split: split, loadout: null, reason: 'loadout', counts: counts };
    return { models: models, split: split, loadout: loadout, reason: null, counts: counts };
  }

  function unitDefaults(unit, size, split) {
    var defaults = size.splits[split].loadout.unit;
    var map = {};
    var s;
    var p;
    for (s = 0; s < defaults.length; s += 1) {
      for (p = 0; p < defaults[s].length; p += 1) addChoice(map, unit.loadout.unitSlots[s].choices[defaults[s][p]], 1);
    }
    return map;
  }

  function mergeSpecial(target, source) {
    var i;
    if (source.warlord) target.warlord = true;
    if (source.enhancement && !target.enhancement) target.enhancement = source.enhancement;
    if (source.attachment && !target.attachment) target.attachment = source.attachment;
    for (i = 0; i < source.choices.length; i += 1) target.choices.push(source.choices[i]);
    for (i = 0; i < source.unknown.length; i += 1) if (!contains(target.unknown, source.unknown[i])) target.unknown.push(source.unknown[i]);
  }

  // ---------- Liste aufbauen ----------

  function battleSize(label, total) {
    var key = norm(label);
    var match = /(\d[\d,.]*)\s*point/i.exec(String(label));
    var limit = match ? Number(match[1].replace(/[,.]/g, '')) : 0;
    if (key.indexOf('strike force') >= 0 || key.indexOf('strikeforce') >= 0) return { size: 'strike-force', budget: 2000 };
    if (key.indexOf('incursion') >= 0) return { size: 'incursion', budget: 1000 };
    if (limit >= 1 && limit <= 100000) return { size: null, budget: limit };
    return { size: label ? null : 'strike-force', budget: label ? Math.max(1, Math.min(100000, total || 2000)) : 2000 };
  }

  function findDisposition(faction, name) {
    var key = norm(name) === 'recon' ? 'reconnaissance' : norm(name);
    var i;
    var j;
    for (i = 0; i < faction.detachments.length; i += 1) {
      for (j = 0; j < faction.detachments[i].forceDispositions.length; j += 1) {
        if (norm(faction.detachments[i].forceDispositions[j]) === key) return faction.detachments[i].forceDispositions[j];
      }
    }
    return null;
  }

  function occupied(state, targetId, role) {
    var i;
    for (i = 0; i < state.entries.length; i += 1) {
      if (state.entries[i].attachedTo === targetId && ListRules.attachmentRole(state, i) === role) return true;
    }
    return false;
  }

  function build(parsed, factionId) {
    var faction = ListRules.faction();
    var state;
    var notices = [];
    var size;
    var detachment;
    var parsedUnit;
    var unit;
    var entry;
    var bag;
    var result;
    var item;
    var groups;
    var sources = [];
    var prices;
    var normalized;
    var role;
    var targets;
    var target;
    var leaders = 0;
    var warlords = [];
    var taken;
    var i;
    var j;
    if (!faction || faction.id !== factionId) return null;
    state = ListRules.fresh(factionId);
    state.name = trim(parsed.name).slice(0, 100);
    size = battleSize(parsed.battleSize, parsed.total);
    state.battleSize = size.size;
    state.budget = size.budget;
    if (parsed.forces > 1) notices.push({ code: 'import-multi-force' });
    for (i = 0; i < parsed.detachments.length; i += 1) {
      detachment = findDetachment(faction, parsed.detachments[i]);
      if (!detachment) notices.push({ code: 'import-detachment-unresolved', name: parsed.detachments[i] });
      else if (!contains(state.detachments, detachment.id)) state.detachments.push(detachment.id);
    }
    if (!state.detachments.length) {
      for (i = 0; i < parsed.others.length; i += 1) {
        detachment = findDetachment(faction, parsed.others[i]);
        if (detachment && !contains(state.detachments, detachment.id)) state.detachments.push(detachment.id);
      }
    }
    if (parsed.forceDisposition) {
      state.forceDisposition = findDisposition(faction, parsed.forceDisposition);
      if (!state.forceDisposition) notices.push({ code: 'import-disposition-unresolved', name: parsed.forceDisposition });
    }
    for (i = 0; i < parsed.units.length; i += 1) {
      parsedUnit = parsed.units[i];
      unit = findUnit(parsedUnit, faction);
      if (!unit || !unit.sizes.length) {
        notices.push({ code: 'import-unit-unresolved', name: parsedUnit.name });
        continue;
      }
      if (state.entries.length >= ListRules.MAX_ENTRIES) {
        notices.push({ code: 'import-too-many' });
        break;
      }
      entry = ListRules.newEntry(unit, 'entry-' + (state.entries.length + 1));
      bag = newBag();
      result = loadoutFor(unit, parsedUnit, faction, bag);
      if (result.reason === 'size') {
        notices.push({ code: 'import-size-reset', entryId: entry.id, unitId: unit.id, models: result.wanted });
      } else {
        entry.models = result.models;
        entry.split = result.split;
        entry.loadout = result.loadout || ListRules.defaultLoadout(unit, result.models, result.split);
        if (result.reason) notices.push({ code: 'import-loadout-default', entryId: entry.id, unitId: unit.id });
        else if (!ListRules.checkLoadout(unit, entry.models, entry.split, entry.loadout).valid) notices.push({ code: 'import-loadout-invalid', entryId: entry.id, unitId: unit.id });
      }
      if (bag.unknown.length) notices.push({ code: 'import-wargear-unresolved', entryId: entry.id, unitId: unit.id, name: bag.unknown.join(', ') });
      if (bag.enhancement) {
        item = findEnhancement(faction, bag.enhancement.name, state.detachments);
        if (item) entry.enhancementId = item.id;
        else notices.push({ code: 'import-enhancement-unresolved', entryId: entry.id, unitId: unit.id, name: bag.enhancement.name });
      }
      groups = {};
      for (j = 0; j < parsedUnit.keywordCategories.length; j += 1) {
        item = choiceKeyword(unit, parsedUnit.keywordCategories[j]);
        if (item) bag.choices.push(item);
      }
      for (j = 0; j < bag.choices.length; j += 1) {
        if (has(groups, bag.choices[j][1])) continue;
        groups[bag.choices[j][1]] = true;
        entry.keywords.push(bag.choices[j][0]);
      }
      if (bag.warlord) warlords.push(entry.id);
      state.entries.push(entry);
      sources.push({ entry: entry, parsed: parsedUnit, attachment: bag.attachment });
    }
    if (warlords.length) state.warlordId = warlords[0];
    if (warlords.length > 1) notices.push({ code: 'import-multiple-warlords' });
    for (i = 0; i < sources.length; i += 1) {
      if (!sources[i].attachment) continue;
      target = null;
      targets = ListRules.attachmentTargets(state, i);
      for (j = 0; j < sources.length && !target; j += 1) {
        if (j === i || norm(sources[j].parsed.name) !== norm(sources[i].attachment.name)) continue;
        if (!contains(targets, sources[j].entry.id) || occupied(state, sources[j].entry.id, ListRules.attachmentRole(state, i))) continue;
        target = sources[j].entry;
      }
      for (j = 0; j < sources.length && !target; j += 1) {
        if (j !== i && norm(sources[j].parsed.name) === norm(sources[i].attachment.name)) target = sources[j].entry;
      }
      if (target) sources[i].entry.attachedTo = target.id;
    }
    for (i = 0; i < state.entries.length; i += 1) {
      if (state.entries[i].attachedTo) continue;
      role = ListRules.attachmentRole(state, i);
      if (role === 'leader') leaders += 1;
      if (role !== 'support') continue;
      targets = ListRules.attachmentTargets(state, i);
      target = null;
      for (j = 0; j < targets.length && !target; j += 1) {
        taken = false;
        for (var k = 0; k < state.entries.length; k += 1) {
          if (state.entries[k].attachedTo === targets[j] && ListRules.attachmentRole(state, k) === 'support') taken = true;
        }
        if (!taken) target = targets[j];
      }
      if (target) {
        state.entries[i].attachedTo = target;
        notices.push({ code: 'import-attachment-inferred', entryId: state.entries[i].id, unitId: state.entries[i].unitId });
      }
    }
    if (leaders) notices.push({ code: 'import-leaders-unassigned', count: leaders });
    prices = ListRules.priceEntries(state);
    for (i = 0; i < sources.length; i += 1) {
      j = sources[i].parsed.points;
      if (j && prices[i].points !== null && prices[i].points !== j && prices[i].points !== sources[i].parsed.ownPoints) {
        notices.push({ code: 'import-points-differ', entryId: sources[i].entry.id, unitId: sources[i].entry.unitId, source: j, points: prices[i].points });
      }
    }
    normalized = ListRules.normalizeStored(state);
    if (!normalized) return null;
    return { state: normalized.state, notices: notices.concat(normalized.notices) };
  }

  return {
    norm: norm,
    parse: parse,
    factionFor: factionFor,
    build: build
  };
}());
