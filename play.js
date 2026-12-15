var PlaySheet = (function () {
  var PHASES = [
    { id: 'prebattle', label: 'Vor der Schlacht' },
    { id: 'round-start', label: 'Zug- und Rundenbeginn' },
    { id: 'command', label: 'Kommandophase' },
    { id: 'movement', label: 'Bewegungsphase' },
    { id: 'shooting', label: 'Fernkampfphase' },
    { id: 'charge', label: 'Angriffsphase' },
    { id: 'fight', label: 'Nahkampfphase' },
    { id: 'any', label: 'Jede Phase' },
    { id: 'passive', label: 'Dauerhaft / situativ' }
  ];
  var TURN_LABELS = { own: 'Mein Zug', opponent: 'Gegnerischer Zug', both: 'Beide Z\u00fcge' };
  var KIND_LABELS = {
    army: 'Fraktionsregel',
    detachment: 'Detachment-Regel',
    stratagem: 'Stratagem',
    enhancement: 'Verbesserung',
    ability: 'F\u00e4higkeit',
    core: 'Kernregel'
  };
  var CORE_RULES = [
    { pattern: /^Scouts\b/i, phases: ['prebattle'] },
    { pattern: /^Infiltrators$/i, phases: ['prebattle'] },
    { pattern: /^Deep Strike$/i, phases: ['prebattle'] },
    { pattern: /^Fights First$/i, phases: ['fight'] },
    { pattern: /^Firing Deck\b/i, phases: ['shooting'] }
  ];
  var BATTLE_SIZE_LABELS = { incursion: 'Aufkl\u00e4rungsmission', 'strike-force': 'Einsatzverband' };
  var STATS = ['M', 'T', 'SV', 'W', 'LD', 'OC', 'INV'];

  function lower(value) {
    return String(value).toLowerCase();
  }

  function has(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function contains(items, value) {
    var i;
    for (i = 0; i < items.length; i += 1) {
      if (items[i] === value) return true;
    }
    return false;
  }

  function isPhase(id) {
    var i;
    for (i = 0; i < PHASES.length; i += 1) {
      if (PHASES[i].id === id) return true;
    }
    return false;
  }

  function phaseLabel(id) {
    var i;
    for (i = 0; i < PHASES.length; i += 1) {
      if (PHASES[i].id === id) return PHASES[i].label;
    }
    return id;
  }

  function addTiming(result, phase, turn) {
    var i;
    for (i = 0; i < result.length; i += 1) {
      if (result[i].phase === phase) {
        if (result[i].turn !== turn) result[i].turn = 'both';
        return;
      }
    }
    result.push({ phase: phase, turn: turn });
  }

  function timingSegment(text) {
    var when = text.indexOf('WHEN:');
    var target;
    var end;
    if (when >= 0) {
      target = text.indexOf('TARGET:', when);
      return text.substring(when + 5, target > when ? target : text.length);
    }
    end = text.indexOf('. ');
    return end >= 0 ? text.substring(0, end + 1) : text;
  }

  function timing(text, override) {
    var result = [];
    var segment;
    var pattern;
    var match;
    var qualifier;
    var parts;
    var i;
    if (override && override.length) {
      for (i = 0; i < override.length; i += 1) {
        parts = String(override[i]).split(':');
        if (isPhase(parts[0])) addTiming(result, parts[0], parts[1] === 'own' || parts[1] === 'opponent' ? parts[1] : 'both');
      }
      return result;
    }
    text = String(text || '');
    segment = timingSegment(text);
    pattern = /(your opponent's (?:next )?|your (?:next )?|the |any |each )?(command|movement|shooting|charge|fight) phase/gi;
    while ((match = pattern.exec(segment)) !== null) {
      qualifier = lower(match[1] || '');
      addTiming(result, lower(match[2]), qualifier.indexOf('your opponent\'s') === 0 ? 'opponent' : qualifier.indexOf('your') === 0 ? 'own' : 'both');
    }
    if (/\bany phase\b/i.test(segment)) addTiming(result, 'any', 'both');
    if (/start of (each|the|every|your) (battle round|turn)/i.test(segment)) {
      addTiming(result, 'round-start', /start of your turn/i.test(segment) ? 'own' : 'both');
    }
    if (/declare battle formations|start of the battle(?! round)/i.test(segment)) addTiming(result, 'prebattle', 'both');
    if (!result.length) {
      if (/selected to (shoot or )?fight/i.test(segment)) addTiming(result, 'fight', 'both');
      if (/selected to shoot|after (this|that) (model|unit) has shot/i.test(segment)) addTiming(result, 'shooting', 'both');
    }
    if (!result.length) {
      if (/melee (attack|weapon)/i.test(text)) addTiming(result, 'fight', 'both');
      if (/ranged (attack|weapon)/i.test(text)) addTiming(result, 'shooting', 'both');
      if (!result.length && /makes an attack|each time an attack|each time .{0,60}attack/i.test(text)) {
        addTiming(result, 'shooting', 'both');
        addTiming(result, 'fight', 'both');
      }
    }
    if (!result.length) addTiming(result, 'passive', 'both');
    return result;
  }

  function dataTiming(phases, turn, text, fallback) {
    var result = [];
    var i;
    for (i = 0; i < (phases || []).length; i += 1) {
      if (isPhase(phases[i])) addTiming(result, phases[i], turn || 'both');
    }
    if (result.length) return result;
    if (text) return timing(text);
    addTiming(result, fallback || 'passive', turn || 'both');
    return result;
  }

  function turnOf(playerTurn) {
    if (playerTurn === 'your-turn') return 'own';
    if (playerTurn === 'opponent-turn') return 'opponent';
    return 'both';
  }

  function entryNumber(entry) {
    return String(entry.id || '').replace(/^entry-/, '');
  }

  function unitName(unitId) {
    var unit = ListRules.findUnit(unitId);
    return unit ? unit.name : String(unitId);
  }

  function entryLabel(entry) {
    return 'Eintrag #' + entryNumber(entry) + ' \u00b7 ' + unitName(entry.unitId);
  }

  function listName(state) {
    var name = String(state.name || '').replace(/^\s+|\s+$/g, '');
    return name || 'Unbenannte Liste';
  }

  function battleLabel(state) {
    return has(BATTLE_SIZE_LABELS, state.battleSize) ? BATTLE_SIZE_LABELS[state.battleSize] : 'Benutzerdefiniert';
  }

  function findEntryIndex(entries, id) {
    var i;
    if (typeof id !== 'string' || !id) return -1;
    for (i = 0; i < entries.length; i += 1) {
      if (entries[i].id === id) return i;
    }
    return -1;
  }

  function gearText(gear) {
    var names = [];
    var counts = {};
    var parts = [];
    var i;
    for (i = 0; i < gear.length; i += 1) {
      if (!has(counts, gear[i])) {
        counts[gear[i]] = 0;
        names.push(gear[i]);
      }
      counts[gear[i]] += 1;
    }
    for (i = 0; i < names.length; i += 1) {
      parts.push((counts[names[i]] > 1 ? counts[names[i]] + '\u00d7 ' : '') + names[i]);
    }
    return parts.length ? parts.join(', ') : 'Keine Ausr\u00fcstung';
  }

  function bundleGear(unit, bundle) {
    var gear = [];
    var id;
    var n;
    for (id in bundle) {
      if (!has(bundle, id)) continue;
      for (n = 0; n < bundle[id]; n += 1) gear.push(ListRules.itemName(unit, id));
    }
    return gear;
  }

  function loadoutGroups(unit, checked) {
    var groups = [];
    var keys = [];
    var gear;
    var key;
    var found;
    var r;
    var m;
    var i;
    if (!checked || !checked.structural) return groups;
    for (r = 0; r < checked.rows.length; r += 1) {
      for (m = 0; m < checked.rows[r].bundles.length; m += 1) {
        gear = bundleGear(unit, checked.rows[r].bundles[m]);
        key = unit.loadout.rows[r].label + '|' + gear.join('|');
        found = -1;
        for (i = 0; i < keys.length; i += 1) {
          if (keys[i] === key) found = i;
        }
        if (found >= 0) {
          groups[found].count += 1;
        } else {
          keys.push(key);
          groups.push({ count: 1, role: unit.loadout.rows[r].label, gear: gear });
        }
      }
    }
    gear = bundleGear(unit, checked.unitItems);
    if (gear.length) groups.push({ count: 1, role: 'Einheit', gear: gear });
    return groups;
  }

  function equippedAbilities(unit, counts) {
    var result = [];
    var i;
    for (i = 0; i < unit.abilities.length; i += 1) {
      if (unit.abilities[i].kind !== 'unit') continue;
      if (unit.abilities[i].wargear && (!counts || !has(counts, unit.abilities[i].wargear) || counts[unit.abilities[i].wargear] <= 0)) continue;
      result.push(unit.abilities[i]);
    }
    return result;
  }

  function specialRules(unit, counts) {
    var result = [];
    var i;
    for (i = 0; i < unit.abilities.length; i += 1) {
      if (unit.abilities[i].kind === 'unit') continue;
      if (unit.abilities[i].wargear && (!counts || !has(counts, unit.abilities[i].wargear) || counts[unit.abilities[i].wargear] <= 0)) continue;
      result.push(unit.abilities[i].label);
    }
    return result;
  }

  function enhancementText(enhancement) {
    var parts = [];
    if (enhancement.restriction) parts.push(enhancement.restriction);
    if (enhancement.text) parts.push(enhancement.text);
    if (enhancement.note) parts.push('NOTE: ' + enhancement.note);
    return parts.join(' ');
  }

  var QUALITY_LABELS = { provisional: 'vorl\u00e4ufig (10. Edition)', approx: 'ungef\u00e4hr' };

  function textLabel(item) {
    if (!item || !item.generated || !item.text) return '';
    return 'generierte Beschreibung' + (item.quality && has(QUALITY_LABELS, item.quality) ? ', ' + QUALITY_LABELS[item.quality] : '');
  }

  function textMark(item) {
    var label = textLabel(item);
    return label ? ' [' + label + ']' : '';
  }

  function indented(text, prefix) {
    return String(text).replace(/\n/g, '\n' + prefix);
  }

  function baseTerm(term) {
    return String(term)
      .replace(/\s*\([^)]*\)\s*$/, '')
      .replace(/:.*$/, '')
      .replace(/\s+(\d+\+?|\d+"|\d+ inches|\d*D\d+(\+\d+)?)$/i, '')
      .replace(/^\s+|\s+$/g, '');
  }

  function coreRule(id) {
    var sections = CORE_DATA.coreRules ? CORE_DATA.coreRules.sections : [];
    var i;
    var j;
    for (i = 0; i < sections.length; i += 1) {
      for (j = 0; j < sections[i].items.length; j += 1) {
        if (sections[i].items[j].id === id) {
          return { title: sections[i].items[j].title, text: sections[i].items[j].text, change: sections[i].items[j].change === true, section: 'Kurzreferenz / ' + sections[i].title, anchor: 'core-' + id, list: [], correction: sections[i].items[j].correction || '' };
        }
      }
    }
    return null;
  }

  function officialRule(id) {
    var sections = CORE_DATA.officialRules ? CORE_DATA.officialRules.sections : [];
    var i;
    var j;
    for (i = 0; i < sections.length; i += 1) {
      for (j = 0; j < sections[i].items.length; j += 1) {
        if (sections[i].items[j].id === id) {
          return { title: sections[i].items[j].title, text: sections[i].items[j].text, change: false, section: 'Core Rules ' + sections[i].items[j].ref, anchor: 'rule-' + id, list: [], correction: '' };
        }
      }
    }
    return null;
  }

  function armyRules() {
    var faction = ListRules.faction();
    return faction ? faction.armyRules : [];
  }

  function armyRuleEntry(base) {
    var rules = armyRules();
    var faction = ListRules.faction();
    var rule;
    var items;
    var i;
    var j;
    for (i = 0; i < rules.length; i += 1) {
      rule = rules[i];
      if (lower(rule.name) !== base) continue;
      items = [{ title: rule.name, text: rule.text || 'Kein Regeltext hinterlegt.', change: false, section: 'Fraktionsregel', anchor: 'faction-rule', list: [], correction: '' }];
      for (j = 0; j < rule.sections.length; j += 1) {
        items.push({ title: rule.sections[j].title, text: rule.sections[j].intro, change: false, section: rule.name, anchor: 'faction-rule', list: rule.sections[j].items.slice(0), after: rule.sections[j].after || '', correction: '' });
      }
      return { term: rule.name, note: textLabel(rule) ? 'Automatisch aus 40kdc-data generierte Beschreibung, kein offizieller Wortlaut' + (rule.quality && has(QUALITY_LABELS, rule.quality) ? ' (' + QUALITY_LABELS[rule.quality] + ')' : '') + '.' : '', source: faction ? faction.name : '', items: items };
    }
    return null;
  }

  function glossaryEntry(term) {
    var base = lower(baseTerm(term));
    var glossary = CORE_DATA.glossary || [];
    var entry;
    var items;
    var item;
    var sourceText;
    var found;
    var i;
    var j;
    var k;
    if (!base) return null;
    if (/^anti-./.test(base)) base = 'anti';
    found = armyRuleEntry(base);
    if (found) return found;
    for (i = 0; i < glossary.length; i += 1) {
      entry = glossary[i];
      for (j = 0; j < entry.terms.length; j += 1) {
        if (lower(entry.terms[j]) !== base) continue;
        items = [];
        sourceText = [];
        for (k = 0; k < (entry.official || []).length; k += 1) {
          item = officialRule(entry.official[k]);
          if (item) items.push(item);
        }
        if (items.length && CORE_DATA.officialRules) sourceText.push(CORE_DATA.officialRules.source);
        for (k = 0; k < (entry.rules || []).length; k += 1) {
          item = coreRule(entry.rules[k]);
          if (item) items.push(item);
        }
        if ((entry.rules || []).length && CORE_DATA.coreRules) sourceText.push('Quick reference: ' + CORE_DATA.coreRules.source);
        if (!items.length) return null;
        return { term: entry.terms[j], note: entry.note || '', source: sourceText.join(' '), items: items };
      }
    }
    return null;
  }

  var KEYWORD_MENTION_LIMIT = 15;

  function keywordMentions(term) {
    var pattern = new RegExp('(^|[^A-Za-z])' + String(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^A-Za-z])', 'i');
    var faction = ListRules.faction();
    var result = [];
    var detachment;
    var unit;
    var i;
    var j;
    function check(text, label) {
      if (text && pattern.test(text)) result.push(label);
    }
    if (!faction) return result;
    for (i = 0; i < faction.detachments.length; i += 1) {
      detachment = faction.detachments[i];
      for (j = 0; j < detachment.rules.length; j += 1) check(detachment.rules[j].text, detachment.name + ' (Detachment-Regel)');
      for (j = 0; j < detachment.stratagems.length; j += 1) check(detachment.stratagems[j].text, detachment.stratagems[j].name + ' (Stratagem, ' + detachment.name + ')');
      for (j = 0; j < detachment.enhancements.length; j += 1) {
        check(enhancementText(detachment.enhancements[j]), detachment.enhancements[j].name + ' (Verbesserung, ' + detachment.name + ')');
      }
    }
    for (i = 0; i < faction.units.length; i += 1) {
      unit = faction.units[i];
      for (j = 0; j < unit.abilities.length; j += 1) check(unit.abilities[j].text, unit.abilities[j].name + ' (' + unit.name + ')');
    }
    for (i = 0; i < (CORE_DATA.coreStratagems || []).length; i += 1) check(CORE_DATA.coreStratagems[i].effect, CORE_DATA.coreStratagems[i].name + ' (Core-Stratagem)');
    return result;
  }

  function keywordItem(term) {
    var mentions = keywordMentions(term);
    var shown = mentions.slice(0, KEYWORD_MENTION_LIMIT);
    if (mentions.length > shown.length) shown.push('und ' + (mentions.length - shown.length) + ' weitere');
    return {
      title: 'Keyword',
      text: 'Keywords sind Merkmale der Einheit. Regeln, die dieses Keyword nennen, gelten f\u00fcr Einheiten mit diesem Merkmal.' +
        (mentions.length ? ' Erw\u00e4hnt in den hinterlegten Regeltexten:' : ' In den hinterlegten Regeltexten dieser Fraktion wird es nicht erw\u00e4hnt.'),
      change: false,
      section: '',
      anchor: '',
      list: shown,
      keyword: true
    };
  }

  function termEntry(term, isKeyword) {
    var entry = glossaryEntry(term);
    if (!isKeyword) return entry;
    if (!String(term).replace(/^\s+|\s+$/g, '')) return null;
    if (!entry) return { term: String(term), note: '', source: '', items: [keywordItem(term)] };
    entry.items.push(keywordItem(term));
    return entry;
  }

  function entrySheet(state, index, summary) {
    var entries = state.entries || [];
    var entry = entries[index];
    var unit = ListRules.findUnit(entry.unitId);
    var checked;
    var counts;
    var weapons = [];
    var weaponIds = {};
    var equipment = [];
    var attached = [];
    var targetIndex = findEntryIndex(entries, entry.attachedTo);
    var keywords = [];
    var chosen = [];
    var id;
    var i;
    summary = summary || ListRules.rosterSummary(state);
    checked = summary.loadouts[index] || (unit ? ListRules.checkLoadout(unit, entry.models, entry.split, entry.loadout) : null);
    counts = checked && checked.structural ? checked.counts : null;
    if (unit) {
      for (i = 0; i < unit.weapons.length; i += 1) {
        weaponIds[unit.weapons[i].id] = true;
        if (counts && has(counts, unit.weapons[i].id) && counts[unit.weapons[i].id] > 0) {
          weapons.push({ id: unit.weapons[i].id, name: unit.weapons[i].name, type: unit.weapons[i].type, count: counts[unit.weapons[i].id], profiles: unit.weapons[i].profiles });
        }
      }
      for (id in counts) {
        if (has(counts, id) && counts[id] > 0 && !has(weaponIds, id)) equipment.push({ name: ListRules.itemName(unit, id), count: counts[id] });
      }
      keywords = unit.keywords.concat(unit.factionKeywords);
      chosen = ListRules.activeKeywords(unit, entry, state.detachments);
      for (i = 0; i < chosen.length; i += 1) {
        if (!contains(keywords, chosen[i])) keywords.push(chosen[i]);
      }
    }
    for (i = 0; i < entries.length; i += 1) {
      if (i !== index && entries[i].attachedTo === entry.id) attached.push(entries[i]);
    }
    return {
      index: index,
      entry: entry,
      unit: unit,
      label: entryLabel(entry),
      modelCount: entry.models,
      price: summary.prices[index],
      legends: !!(unit && unit.legends),
      warlord: state.warlordId === entry.id,
      loadout: unit ? loadoutGroups(unit, checked) : [],
      profiles: unit ? unit.profiles : [],
      weapons: weapons,
      equipment: equipment,
      abilities: unit ? equippedAbilities(unit, counts) : [],
      specialRules: unit ? specialRules(unit, counts) : [],
      keywords: keywords,
      chosenKeywords: chosen,
      summary: unit ? unit.summary || '' : '',
      enhancement: entry.enhancementId ? ListRules.enhancement(entry.enhancementId) : null,
      role: summary.roles ? summary.roles[index] : null,
      attachedTo: targetIndex >= 0 ? entries[targetIndex] : null,
      attached: attached
    };
  }

  function usedTerms(state) {
    var entries = state.entries || [];
    var summary = ListRules.rosterSummary(state);
    var seen = {};
    var result = [];
    var sheet;
    var abilities;
    var i;
    var j;
    var k;
    var m;
    function consider(term) {
      var entry = glossaryEntry(term);
      if (!entry || has(seen, lower(entry.term))) return;
      seen[lower(entry.term)] = true;
      result.push(entry);
    }
    for (i = 0; i < entries.length; i += 1) {
      sheet = entrySheet(state, i, summary);
      for (j = 0; j < sheet.weapons.length; j += 1) {
        for (k = 0; k < sheet.weapons[j].profiles.length; k += 1) {
          abilities = sheet.weapons[j].profiles[k].abilities || [];
          for (m = 0; m < abilities.length; m += 1) consider(abilities[m]);
        }
      }
      for (j = 0; j < sheet.specialRules.length; j += 1) consider(sheet.specialRules[j]);
      for (j = 0; j < sheet.keywords.length; j += 1) consider(sheet.keywords[j]);
    }
    return result;
  }

  function profileValue(value, inches) {
    var text;
    if (value === null || typeof value === 'undefined' || value === '') return '-';
    text = String(value);
    return inches && /^\d+(\.\d+)?$/.test(text) ? text + '"' : text;
  }

  function profileRows(sheet) {
    var rows = [];
    var row;
    var i;
    var j;
    for (i = 0; i < sheet.profiles.length; i += 1) {
      row = [profileValue(sheet.profiles[i].name)];
      for (j = 0; j < STATS.length; j += 1) row.push(profileValue((sheet.profiles[i].stats || {})[STATS[j]]));
      rows.push(row);
    }
    return rows;
  }

  function weaponRows(sheet, type) {
    var rows = [];
    var weapon;
    var profile;
    var i;
    var j;
    for (i = 0; i < sheet.weapons.length; i += 1) {
      weapon = sheet.weapons[i];
      if (weapon.type !== type) continue;
      for (j = 0; j < weapon.profiles.length; j += 1) {
        profile = weapon.profiles[j];
        rows.push([
          weapon.profiles.length > 1 ? weapon.name + ' - ' + profile.name : weapon.name,
          String(weapon.count),
          profileValue(profile.range),
          profileValue(profile.a),
          profileValue(profile.skill),
          profileValue(profile.s),
          profileValue(profile.ap),
          profileValue(profile.d),
          (profile.abilities || []).length ? profile.abilities.join(', ') : '-'
        ]);
      }
    }
    return rows;
  }

  function roleLabel(role) {
    if (role === 'leader') return 'Leader';
    if (role === 'support') return 'Support';
    return 'Zuordnung';
  }

  function sheetFlags(sheet) {
    var flags = [];
    var labels = [];
    var i;
    if (sheet.warlord) flags.push('KRIEGSHERR');
    if (sheet.enhancement) flags.push('Verbesserung: ' + sheet.enhancement.name + ' (' + sheet.enhancement.cost + ' Pkt.)');
    if (sheet.attachedTo) flags.push(roleLabel(sheet.role) + ' von ' + entryLabel(sheet.attachedTo));
    for (i = 0; i < sheet.attached.length; i += 1) labels.push(entryLabel(sheet.attached[i]));
    if (labels.length) flags.push('Angeschlossen: ' + labels.join(', '));
    if (sheet.chosenKeywords && sheet.chosenKeywords.length) flags.push('Gew\u00e4hlte Keywords: ' + sheet.chosenKeywords.join(', '));
    return flags;
  }

  function selectedDetachments(state) {
    var faction = ListRules.faction();
    var result = [];
    var ids = state.detachments || [];
    var i;
    if (!faction) return result;
    for (i = 0; i < faction.detachments.length; i += 1) {
      if (contains(ids, faction.detachments[i].id)) result.push(faction.detachments[i]);
    }
    return result;
  }

  function sourceLabel(name, numbers) {
    return numbers.length ? name + ' (#' + numbers.join(', #') + ')' : name;
  }

  function addCandidate(list, keys, key, item, number) {
    var i;
    if (key !== null) {
      for (i = 0; i < keys.length; i += 1) {
        if (keys[i] === key) {
          if (number !== null) list[i].numbers.push(number);
          return;
        }
      }
    }
    keys.push(key);
    item.numbers = number !== null ? [number] : [];
    list.push(item);
  }

  function hasKeyword(unit, name) {
    var all = unit.keywords.concat(unit.factionKeywords);
    var i;
    for (i = 0; i < all.length; i += 1) {
      if (lower(all[i]) === lower(name)) return true;
    }
    return false;
  }

  function coreStratagemUnits(entries, stratagem) {
    var result = [];
    var unit;
    var i;
    var j;
    if (!stratagem.requires) return [];
    for (i = 0; i < entries.length; i += 1) {
      unit = ListRules.findUnit(entries[i].unitId);
      if (!unit) continue;
      for (j = 0; j < stratagem.requires.length; j += 1) {
        if (hasKeyword(unit, stratagem.requires[j])) {
          result.push('#' + entryNumber(entries[i]));
          break;
        }
      }
    }
    return result.length ? result : null;
  }

  // ---------- Regeln je Einheit ----------

  function targetLabel(entry) {
    return '#' + entryNumber(entry) + ' ' + unitName(entry.unitId);
  }

  function entryKeywords(state, index) {
    var entry = state.entries[index];
    var unit = ListRules.findUnit(entry.unitId);
    var set = unit ? ListRules.keywordSet(unit, entry, state.detachments || []) : {};
    var result = [];
    var key;
    for (key in set) {
      if (has(set, key)) result.push(key);
    }
    if (unit && !contains(result, unit.name)) result.push(unit.name);
    return result;
  }

  function hasAllKeywords(keywords, required) {
    var found;
    var i;
    var j;
    for (i = 0; i < required.length; i += 1) {
      found = false;
      for (j = 0; j < keywords.length && !found; j += 1) if (lower(keywords[j]) === lower(required[i])) found = true;
      if (!found) return false;
    }
    return true;
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function mentioned(text, term, suffix) {
    return new RegExp('(^|[^A-Za-z])' + escapeRegExp(term) + (suffix || '') + '($|[^A-Za-z])', 'i').test(text);
  }

  function mentionsKeyword(text, keyword) {
    var words = String(keyword).split(' ');
    var n;
    var prefix;
    if (mentioned(text, keyword, 's?')) return true;
    if (/s$/i.test(keyword) && keyword.length > 4 && mentioned(text, keyword.slice(0, -1), 's?')) return true;
    for (n = words.length - 1; n >= 1; n -= 1) {
      prefix = words.slice(0, n).join(' ');
      if (n >= 2 && mentioned(text, prefix, 's?')) return true;
      if (mentioned(text, prefix, '\\s+(unit|model)s?')) return true;
    }
    return false;
  }

  function factionKeywordOf(entry) {
    var unit = ListRules.findUnit(entry.unitId);
    return unit ? unit.factionKeywords : [];
  }

  function withoutTerms(text, terms) {
    var result = String(text);
    var i;
    for (i = 0; i < terms.length; i += 1) result = result.replace(new RegExp(escapeRegExp(terms[i]), 'gi'), ' ');
    return result;
  }

  function textTargets(state, text) {
    var entries = state.entries || [];
    var specific = [];
    var broad = [];
    var broadWords = [];
    var keywords;
    var factionWords;
    var narrowed;
    var hit;
    var i;
    var j;
    if (!text) return null;
    for (i = 0; i < entries.length; i += 1) {
      if (!ListRules.findUnit(entries[i].unitId)) continue;
      keywords = entryKeywords(state, i);
      factionWords = factionKeywordOf(entries[i]);
      narrowed = withoutTerms(text, factionWords);
      hit = false;
      for (j = 0; j < keywords.length && !hit; j += 1) {
        if (!contains(factionWords, keywords[j]) && mentionsKeyword(narrowed, keywords[j])) hit = true;
      }
      if (hit) specific.push(i);
      for (j = 0; j < factionWords.length; j += 1) {
        if (mentionsKeyword(text, factionWords[j])) {
          if (!contains(broad, i)) broad.push(i);
          if (!contains(broadWords, factionWords[j])) broadWords.push(factionWords[j]);
        }
      }
    }
    if (specific.length) return { basis: 'text', indices: specific, broad: broadWords, broadIndices: broad };
    if (broad.length) return { basis: 'text', indices: broad, broad: broadWords, broadIndices: [] };
    return null;
  }

  function keywordTargets(state, required) {
    var entries = state.entries || [];
    var indices = [];
    var i;
    for (i = 0; i < entries.length; i += 1) {
      if (ListRules.findUnit(entries[i].unitId) && hasAllKeywords(entryKeywords(state, i), required)) indices.push(i);
    }
    return { basis: 'keywords', indices: indices, keywords: required };
  }

  function abilityTargets(state, abilityId) {
    var entries = state.entries || [];
    var indices = [];
    var unit;
    var i;
    var j;
    for (i = 0; i < entries.length; i += 1) {
      unit = ListRules.findUnit(entries[i].unitId);
      if (!unit) continue;
      for (j = 0; j < unit.abilities.length; j += 1) {
        if (unit.abilities[j].id === abilityId) {
          indices.push(i);
          break;
        }
      }
    }
    return { basis: 'ability', indices: indices };
  }

  function knownCount(state) {
    var entries = state.entries || [];
    var known = 0;
    var i;
    for (i = 0; i < entries.length; i += 1) if (ListRules.findUnit(entries[i].unitId)) known += 1;
    return known;
  }

  function namesText(state, indices) {
    var entries = state.entries || [];
    var known = knownCount(state);
    var names = [];
    var i;
    if (known > 1 && indices.length === known) return 'alle Einheiten';
    for (i = 0; i < indices.length; i += 1) names.push(targetLabel(entries[indices[i]]));
    return names.join(', ');
  }

  function targetsText(state, targets) {
    var text;
    if (!targets) return '';
    if (targets.basis === 'keywords') {
      if (!targets.indices.length) return 'Ziel (' + targets.keywords.join(' + ') + '): keine passende Einheit in der Liste';
      return 'Ziel (' + targets.keywords.join(' + ') + '): ' + namesText(state, targets.indices);
    }
    if (targets.basis === 'ability') return targets.indices.length ? 'Einheiten mit dieser Regel: ' + namesText(state, targets.indices) : '';
    if (!targets.indices.length) return '';
    text = 'Im Regeltext genannt: ' + namesText(state, targets.indices);
    if (targets.broadIndices && targets.broadIndices.length) text += '; allgemein (' + targets.broad.join(', ') + '): ' + namesText(state, targets.broadIndices);
    return text + ' (automatisch erkannt, Regeltext pr\u00fcfen)';
  }

  function stratagemTargets(state, item) {
    if (item.targetKeywords && item.targetKeywords.length) return keywordTargets(state, item.targetKeywords);
    return textTargets(state, item.text);
  }

  function rulesByEntry(state) {
    var entries = state.entries || [];
    var detachments = selectedDetachments(state);
    var rules = armyRules();
    var known = knownCount(state);
    var result = { units: [], general: [] };
    var targets;
    var item;
    var unit;
    var i;
    var j;
    var k;
    function add(found, line) {
      var field;
      var indices;
      var n;
      if (!found || !found.indices.length) return;
      if (found.basis === 'text') {
        indices = found.indices;
        if (known > 1 && (indices.length === known || (found.broadIndices || []).length === known)) {
          if (!contains(result.general, line + ' (laut Regeltext)')) result.general.push(line + ' (laut Regeltext)');
          if (indices.length === known) return;
        } else {
          indices = indices.concat(found.broadIndices || []);
        }
        for (n = 0; n < indices.length; n += 1) {
          if (!contains(result.units[indices[n]].mentioned, line)) result.units[indices[n]].mentioned.push(line);
        }
        return;
      }
      if (known > 1 && found.indices.length === known) {
        if (!contains(result.general, line)) result.general.push(line);
        return;
      }
      field = 'applies';
      indices = found.indices;
      for (n = 0; n < indices.length; n += 1) {
        if (!contains(result.units[indices[n]][field], line)) result.units[indices[n]][field].push(line);
      }
    }
    for (i = 0; i < entries.length; i += 1) result.units.push({ applies: [], mentioned: [] });
    for (i = 0; i < rules.length; i += 1) add(abilityTargets(state, rules[i].id), 'Fraktionsregel ' + rules[i].name);
    for (i = 0; i < detachments.length; i += 1) {
      for (j = 0; j < detachments[i].rules.length; j += 1) {
        add(textTargets(state, detachments[i].rules[j].text), 'Detachment-Regel ' + detachments[i].rules[j].name);
      }
      for (j = 0; j < detachments[i].stratagems.length; j += 1) {
        item = detachments[i].stratagems[j];
        add(stratagemTargets(state, item), 'Stratagem ' + item.name + ' (' + item.cp + ' CP)');
      }
    }
    for (i = 0; i < (CORE_DATA.coreStratagems || []).length; i += 1) {
      item = CORE_DATA.coreStratagems[i];
      if (!item.requires) continue;
      targets = { basis: 'keywords', indices: [] };
      for (j = 0; j < entries.length; j += 1) {
        unit = ListRules.findUnit(entries[j].unitId);
        for (k = 0; unit && k < item.requires.length; k += 1) {
          if (hasKeyword(unit, item.requires[k])) {
            targets.indices.push(j);
            break;
          }
        }
      }
      add(targets, 'Core-Stratagem ' + item.name + ' (' + item.cp + ' CP)');
    }
    return result;
  }

  function armyText(rule) {
    var parts = rule.text ? [rule.text] : [];
    var i;
    for (i = 0; i < rule.sections.length; i += 1) {
      parts.push(rule.sections[i].title + ': ' + rule.sections[i].intro + ' ' + rule.sections[i].items.join('; ') + (rule.sections[i].after ? ' ' + rule.sections[i].after : ''));
    }
    return parts.join(' ');
  }

  function cheatsheet(state) {
    var list = [];
    var keys = [];
    var entries = state.entries || [];
    var detachments = selectedDetachments(state);
    var rules = armyRules();
    var phases = [];
    var summary = ListRules.rosterSummary(state);
    var unit;
    var sheet;
    var ability;
    var item;
    var rule;
    var number;
    var eligible;
    var i;
    var j;
    var k;
    for (i = 0; i < rules.length; i += 1) {
      addCandidate(list, keys, 'army|' + rules[i].id, { kind: 'army', name: rules[i].name, source: '', text: armyText(rules[i]), label: textLabel(rules[i]), timing: dataTiming(rules[i].phases, 'both', '', 'any'),
        targets: targetsText(state, abilityTargets(state, rules[i].id)) }, null);
    }
    for (i = 0; i < detachments.length; i += 1) {
      for (j = 0; j < detachments[i].rules.length; j += 1) {
        rule = detachments[i].rules[j];
        addCandidate(list, keys, null, { kind: 'detachment', name: rule.name, source: detachments[i].name, text: rule.text, label: textLabel(rule), timing: dataTiming(rule.phases, 'both', rule.text, 'passive'),
          targets: targetsText(state, textTargets(state, rule.text)) }, null);
      }
    }
    for (i = 0; i < detachments.length; i += 1) {
      for (j = 0; j < detachments[i].stratagems.length; j += 1) {
        item = detachments[i].stratagems[j];
        addCandidate(list, keys, null, { kind: 'stratagem', name: item.name, cp: item.cp, source: detachments[i].name, text: item.text, label: textLabel(item), timing: dataTiming(item.phases, turnOf(item.turn), item.text, 'any'),
          targets: targetsText(state, stratagemTargets(state, item)) }, null);
      }
    }
    for (i = 0; i < (CORE_DATA.coreStratagems || []).length; i += 1) {
      item = CORE_DATA.coreStratagems[i];
      eligible = coreStratagemUnits(entries, item);
      if (eligible === null) continue;
      addCandidate(list, keys, null, { kind: 'stratagem', name: item.name, cp: item.cp, source: 'Core-Stratagem' + (eligible.length ? ' (' + eligible.join(', ') + ')' : ''), text: item.effect, label: '', timing: timing(item.effect, item.timing) }, null);
    }
    for (i = 0; i < entries.length; i += 1) {
      item = entries[i].enhancementId ? ListRules.enhancement(entries[i].enhancementId) : null;
      if (!item) continue;
      addCandidate(list, keys, 'enhancement|' + item.id, { kind: 'enhancement', name: item.name, source: unitName(entries[i].unitId), text: enhancementText(item), label: textLabel(item), timing: dataTiming(item.phases, 'both', item.text, 'passive') }, entryNumber(entries[i]));
    }
    for (i = 0; i < entries.length; i += 1) {
      unit = ListRules.findUnit(entries[i].unitId);
      if (!unit) continue;
      number = entryNumber(entries[i]);
      sheet = entrySheet(state, i, summary);
      for (j = 0; j < sheet.abilities.length; j += 1) {
        ability = sheet.abilities[j];
        addCandidate(list, keys, 'ability|' + unit.id + '|' + ability.id, { kind: 'ability', name: ability.name, source: unit.name, text: ability.text, label: textLabel(ability), timing: dataTiming(ability.phases, 'both', ability.text, 'passive') }, number);
      }
      for (j = 0; j < sheet.specialRules.length; j += 1) {
        rule = sheet.specialRules[j];
        for (k = 0; k < CORE_RULES.length; k += 1) {
          if (CORE_RULES[k].pattern.test(rule)) {
            addCandidate(list, keys, 'core|' + rule, { kind: 'core', name: rule, source: '', text: coreText(rule), label: '', timing: coreTiming(CORE_RULES[k].phases) }, number + ' ' + unit.name);
          }
        }
      }
    }
    for (i = 0; i < PHASES.length; i += 1) phases.push({ id: PHASES[i].id, label: PHASES[i].label, items: [] });
    for (i = 0; i < list.length; i += 1) {
      for (j = 0; j < list[i].timing.length; j += 1) {
        for (k = 0; k < phases.length; k += 1) {
          if (phases[k].id !== list[i].timing[j].phase) continue;
          phases[k].items.push({
            kind: list[i].kind,
            name: list[i].name,
            cp: typeof list[i].cp === 'number' ? list[i].cp : null,
            source: list[i].kind === 'core' ? coreSource(list[i].numbers) : sourceLabel(list[i].source, list[i].numbers),
            text: list[i].text,
            textLabel: list[i].label,
            targets: list[i].targets || '',
            turn: list[i].timing[j].turn
          });
        }
      }
    }
    return phases;
  }

  function coreText(term) {
    var entry = glossaryEntry(term);
    return entry && entry.items.length ? entry.items[0].text : '';
  }

  function coreTiming(phases) {
    var result = [];
    var i;
    for (i = 0; i < phases.length; i += 1) result.push({ phase: phases[i], turn: 'both' });
    return result;
  }

  function coreSource(numbers) {
    var parts = [];
    var i;
    for (i = 0; i < numbers.length; i += 1) parts.push('#' + numbers[i]);
    return parts.join(', ');
  }

  function pad(text, width) {
    var result = String(text);
    while (result.length < width) result += ' ';
    return result;
  }

  function table(lines, headers, rows) {
    var widths = [];
    var line;
    var i;
    var j;
    for (j = 0; j < headers.length; j += 1) widths.push(headers[j].length);
    for (i = 0; i < rows.length; i += 1) {
      for (j = 0; j < rows[i].length; j += 1) {
        if (j < rows[i].length - 1 && rows[i][j].length > widths[j]) widths[j] = rows[i][j].length;
      }
    }
    line = '    ';
    for (j = 0; j < headers.length; j += 1) line += j < headers.length - 1 ? pad(headers[j], widths[j]) + '  ' : headers[j];
    lines.push(line);
    for (i = 0; i < rows.length; i += 1) {
      line = '    ';
      for (j = 0; j < rows[i].length; j += 1) line += j < rows[i].length - 1 ? pad(rows[i][j], widths[j]) + '  ' : rows[i][j];
      lines.push(line);
    }
  }

  function heading(lines, title) {
    lines.push('', '==================================================', title, '==================================================');
  }

  function pointsText(price) {
    return price && typeof price.points === 'number' ? price.points + ' Pkt.' : 'Punkte unvollst\u00e4ndig';
  }

  function warlordText(state) {
    var index = findEntryIndex(state.entries || [], state.warlordId);
    if (index < 0) return state.warlordId ? 'ung\u00fcltig (' + state.warlordId + ')' : 'nicht ausgew\u00e4hlt';
    return entryLabel(state.entries[index]);
  }

  function exportUnit(lines, sheet, position, applicable) {
    var flags = sheetFlags(sheet);
    var rows;
    var list;
    var i;
    lines.push('', '[' + position + '] ' + sheet.label + ' \u00b7 ' + sheet.modelCount + (sheet.modelCount === 1 ? ' Modell' : ' Modelle') + ' \u00b7 ' + pointsText(sheet.price));
    if (flags.length) lines.push('  ' + flags.join(' \u00b7 '));
    lines.push('  Ausr\u00fcstung:');
    for (i = 0; i < sheet.loadout.length; i += 1) lines.push('    ' + sheet.loadout[i].count + '\u00d7 ' + sheet.loadout[i].role + ': ' + gearText(sheet.loadout[i].gear));
    rows = profileRows(sheet);
    if (rows.length) {
      lines.push('  Profil:');
      table(lines, ['Modell'].concat(STATS), rows);
    }
    rows = weaponRows(sheet, 'ranged');
    if (rows.length) {
      lines.push('  Fernkampfwaffen:');
      table(lines, ['Waffe', 'Anz.', 'Range', 'A', 'BS', 'S', 'AP', 'D', 'Abilities'], rows);
    }
    rows = weaponRows(sheet, 'melee');
    if (rows.length) {
      lines.push('  Nahkampfwaffen:');
      table(lines, ['Waffe', 'Anz.', 'Range', 'A', 'WS', 'S', 'AP', 'D', 'Abilities'], rows);
    }
    if (sheet.equipment.length) {
      list = [];
      for (i = 0; i < sheet.equipment.length; i += 1) list.push((sheet.equipment[i].count > 1 ? sheet.equipment[i].count + '\u00d7 ' : '') + sheet.equipment[i].name);
      lines.push('  Ausr\u00fcstung ohne Waffenprofil: ' + list.join(', '));
    }
    if (sheet.abilities.length || sheet.enhancement) {
      lines.push('  F\u00e4higkeiten:');
      for (i = 0; i < sheet.abilities.length; i += 1) lines.push('    - ' + sheet.abilities[i].name + textMark(sheet.abilities[i]) + (sheet.abilities[i].text ? ': ' + indented(sheet.abilities[i].text, '      ') : ''));
      if (sheet.enhancement) lines.push('    - Verbesserung ' + sheet.enhancement.name + textMark(sheet.enhancement) + (enhancementText(sheet.enhancement) ? ': ' + indented(enhancementText(sheet.enhancement), '      ') : ''));
    }
    if (sheet.specialRules.length) lines.push('  Sonderregeln: ' + sheet.specialRules.join(', '));
    if (sheet.keywords.length) lines.push('  Keywords: ' + sheet.keywords.join(', '));
    if (applicable && applicable.applies.length) lines.push('  Passende Regeln: ' + applicable.applies.join(', '));
    if (applicable && applicable.mentioned.length) lines.push('  Im Regeltext genannt (automatisch erkannt): ' + applicable.mentioned.join(', '));
  }

  function itemLine(item) {
    return '  - [' + KIND_LABELS[item.kind] + (item.cp !== null ? ' ' + item.cp + ' CP' : '') + '] ' + item.name +
      (item.source ? ' \u2013 ' + item.source : '') + (item.turn !== 'both' ? ' (' + TURN_LABELS[item.turn] + ')' : '');
  }

  function sourceLine() {
    var lib = typeof FACTION_LIBRARY !== 'undefined' ? FACTION_LIBRARY.dataset : null;
    var faction = ListRules.faction();
    var info = faction ? ListRules.factionInfo(faction.id) : null;
    var texts = info && info.textSource ? ' Regeltexte: ' + info.textSource.title + ' (' + info.textSource.url + '); ' + info.textSource.note : '';
    return 'Quellen: ' + (lib ? lib.name + ' v' + lib.version + ' (Stand ' + lib.effectiveDate + ')' : 'unbekannt') +
      '. Powered by 40kdc-data (https://40kdc.alpacasoft.dev).' + texts +
      ' Regeltexte auf Englisch; als \u201egenerierte Beschreibung\u201c markierte Texte sind automatisch erzeugt und kein offizieller Wortlaut.';
  }

  // ---------- BattleScribe-Export (.ros) ----------

  var ROS_BATTLE_SIZES = { incursion: 'Incursion (1000 Point limit)', 'strike-force': 'Strike Force (2000 Point limit)' };
  var ROS_GAME_SYSTEM_ID = 'sys-352e-adc2-7639-d6a9';
  var ROS_PRIMARY = ['Epic Hero', 'Character', 'Battleline', 'Dedicated Transport', 'Vehicle', 'Monster', 'Infantry'];

  function xmlEscape(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  }

  function xmlTag(name, attributes, children, text) {
    var parts = ['<' + name];
    var key;
    for (key in attributes) {
      if (has(attributes, key) && attributes[key] !== null && typeof attributes[key] !== 'undefined') parts.push(' ' + key + '="' + xmlEscape(attributes[key]) + '"');
    }
    if (typeof text === 'string') return parts.join('') + '>' + xmlEscape(text) + '</' + name + '>';
    if (!children || !children.length) return parts.join('') + '/>';
    return parts.join('') + '>' + children.join('') + '</' + name + '>';
  }

  function rosCost(points) {
    return xmlTag('costs', {}, [xmlTag('cost', { name: 'pts', typeId: 'pts-type', value: String(points || 0) })]);
  }

  function rosProfile(ids, name, typeName, characteristics) {
    var list = [];
    var i;
    for (i = 0; i < characteristics.length; i += 1) list.push(xmlTag('characteristic', { name: characteristics[i][0] }, null, String(characteristics[i][1])));
    return xmlTag('profile', { id: ids.next(), name: name, hidden: 'false', typeName: typeName }, [xmlTag('characteristics', {}, list)]);
  }

  function labelled(item, text) {
    var label = item ? textLabel(item) : '';
    return (label ? '[' + label + '] ' : '') + (text || '');
  }

  function rosWeaponProfiles(ids, weapon) {
    var result = [];
    var profile;
    var melee = weapon.type === 'melee';
    var i;
    for (i = 0; i < weapon.profiles.length; i += 1) {
      profile = weapon.profiles[i];
      result.push(rosProfile(ids, profile.name || weapon.name, melee ? 'Melee Weapons' : 'Ranged Weapons', [
        ['Range', melee ? 'Melee' : profileValue(profile.range)], ['A', profileValue(profile.a)], [melee ? 'WS' : 'BS', profileValue(profile.skill)],
        ['S', profileValue(profile.s)], ['AP', profileValue(profile.ap)], ['D', profileValue(profile.d)],
        ['Keywords', (profile.abilities || []).length ? profile.abilities.join(', ') : '-']
      ]));
    }
    return result;
  }

  function itemEntryId(unit, itemId) {
    var key;
    for (key in unit.itemRefs || {}) {
      if (has(unit.itemRefs, key) && unit.itemRefs[key] === itemId) return key;
    }
    return null;
  }

  function rosItems(ids, unit, counts, weaponsById) {
    var result = [];
    var weapon;
    var id;
    for (id in counts) {
      if (!has(counts, id) || !counts[id]) continue;
      weapon = has(weaponsById, id) ? weaponsById[id] : null;
      result.push(xmlTag('selection', { id: ids.next(), name: ListRules.itemName(unit, id), entryId: itemEntryId(unit, id), number: String(counts[id]), type: 'upgrade' },
        weapon ? [xmlTag('profiles', {}, rosWeaponProfiles(ids, weapon)), xmlTag('categories', {}, [xmlTag('category', { id: ids.next(), name: weapon.type === 'melee' ? 'Melee Weapon' : 'Ranged Weapon', primary: 'false' })])] : null));
    }
    return result;
  }

  function scaled(bundle, factor) {
    var result = {};
    var id;
    for (id in bundle) if (has(bundle, id)) result[id] = bundle[id] * factor;
    return result;
  }

  function bundleKey(bundle) {
    var keys = [];
    var id;
    for (id in bundle) if (has(bundle, id) && bundle[id]) keys.push(id + ':' + bundle[id]);
    return keys.sort().join('|');
  }

  function rosModels(unit, checked) {
    var groups = [];
    var keys = [];
    var key;
    var found;
    var r;
    var m;
    var i;
    if (!checked || !checked.structural) return groups;
    for (r = 0; r < checked.rows.length; r += 1) {
      for (m = 0; m < checked.rows[r].bundles.length; m += 1) {
        key = r + '#' + bundleKey(checked.rows[r].bundles[m]);
        found = -1;
        for (i = 0; i < keys.length; i += 1) if (keys[i] === key) found = i;
        if (found >= 0) groups[found].count += 1;
        else {
          keys.push(key);
          groups.push({ name: unit.loadout.rows[r].label, count: 1, bundle: checked.rows[r].bundles[m] });
        }
      }
    }
    return groups;
  }

  function rosRules(ids, unit, sheet) {
    var rules = [];
    var army = armyRules();
    var entry;
    var text;
    var i;
    var j;
    for (i = 0; i < sheet.specialRules.length; i += 1) {
      text = '';
      for (j = 0; j < army.length; j += 1) if (army[j].name === sheet.specialRules[i]) text = labelled(army[j], armyText(army[j]));
      if (!text) {
        entry = glossaryEntry(sheet.specialRules[i]);
        text = entry && entry.items.length ? entry.items[0].text : '';
      }
      rules.push(xmlTag('rule', { id: ids.next(), name: sheet.specialRules[i], hidden: 'false' }, [xmlTag('description', {}, null, text)]));
    }
    return rules;
  }

  function rosUnitProfiles(ids, unit, sheet) {
    var profiles = [];
    var inv = null;
    var stats;
    var i;
    for (i = 0; i < sheet.profiles.length; i += 1) {
      stats = sheet.profiles[i].stats || {};
      profiles.push(rosProfile(ids, sheet.profiles[i].name, 'Unit', [['M', profileValue(stats.M)], ['T', profileValue(stats.T)], ['SV', profileValue(stats.SV)],
        ['W', profileValue(stats.W)], ['LD', profileValue(stats.LD)], ['OC', profileValue(stats.OC)]]));
      if (!inv && stats.INV && stats.INV !== '-') inv = stats.INV;
    }
    for (i = 0; i < sheet.abilities.length; i += 1) {
      profiles.push(rosProfile(ids, sheet.abilities[i].name, 'Abilities', [['Description', labelled(sheet.abilities[i], sheet.abilities[i].text || 'No rules text in the dataset.')]]));
    }
    if (inv) profiles.push(rosProfile(ids, 'Invulnerable Save', 'Abilities', [['Description', inv + ' invulnerable save']]));
    return profiles;
  }

  function rosCategories(ids, unit, chosen) {
    var result = [];
    var words = unit.keywords.concat(chosen);
    var primary = null;
    var seen = {};
    var i;
    for (i = 0; i < ROS_PRIMARY.length && primary === null; i += 1) if (contains(words, ROS_PRIMARY[i])) primary = ROS_PRIMARY[i];
    for (i = 0; i < unit.factionKeywords.length; i += 1) result.push(xmlTag('category', { id: ids.next(), name: 'Faction: ' + unit.factionKeywords[i], primary: 'false' }));
    for (i = 0; i < unit.keywords.length; i += 1) {
      if (has(seen, unit.keywords[i])) continue;
      seen[unit.keywords[i]] = true;
      result.push(xmlTag('category', { id: ids.next(), name: unit.keywords[i], primary: unit.keywords[i] === primary ? 'true' : 'false' }));
    }
    for (i = 0; i < chosen.length; i += 1) {
      if (has(seen, chosen[i])) continue;
      seen[chosen[i]] = true;
      result.push(xmlTag('category', { id: '40kdc-keyword-' + lower(chosen[i]).replace(/[^a-z0-9]+/g, '-'), name: chosen[i], primary: chosen[i] === primary ? 'true' : 'false' }));
    }
    return result;
  }

  function rosUnit(ids, state, summary, index) {
    var entry = state.entries[index];
    var unit = ListRules.findUnit(entry.unitId);
    var sheet = entrySheet(state, index, summary);
    var price = summary.prices[index];
    var checked = summary.loadouts[index];
    var weaponsById = {};
    var models = rosModels(unit, checked);
    var target = findEntryIndex(state.entries, entry.attachedTo);
    var targetUnit = target >= 0 ? ListRules.findUnit(state.entries[target].unitId) : null;
    var extras = [];
    var children = [];
    var item;
    var rules;
    var i;
    for (i = 0; i < unit.weapons.length; i += 1) weaponsById[unit.weapons[i].id] = unit.weapons[i];
    if (state.warlordId === entry.id) extras.push(xmlTag('selection', { id: ids.next(), name: 'Warlord', number: '1', type: 'upgrade' }));
    if (sheet.enhancement) {
      item = sheet.enhancement;
      extras.push(xmlTag('selection', { id: ids.next(), name: item.name, number: '1', type: 'upgrade', group: 'Enhancements' },
        [xmlTag('profiles', {}, [rosProfile(ids, item.name, 'Abilities', [['Description', labelled(item, enhancementText(item) || 'No rules text in the dataset.')]])]), rosCost(price ? price.enhancement : 0)]));
    }
    if (targetUnit && summary.roles[index]) {
      extras.push(xmlTag('selection', { id: ids.next(), name: targetUnit.name, number: '1', type: 'upgrade', group: '40kdc Attachment:' + summary.roles[index] + ':confirmed' }));
    }
    rules = rosRules(ids, unit, sheet);
    children = extras;
    for (i = 0; i < models.length; i += 1) {
      children.push(xmlTag('selection', { id: ids.next(), name: models[i].name, number: String(models[i].count), type: 'model' },
        [xmlTag('selections', {}, rosItems(ids, unit, scaled(models[i].bundle, models[i].count), weaponsById))]));
    }
    if (checked && checked.structural) children = children.concat(rosItems(ids, unit, checked.unitItems, weaponsById));
    return xmlTag('selection', { id: ids.next(), name: unit.name, entryId: (unit.bsdata || [])[0], number: '1', type: 'unit' }, [
      rules.length ? xmlTag('rules', {}, rules) : '',
      xmlTag('profiles', {}, rosUnitProfiles(ids, unit, sheet)),
      xmlTag('selections', {}, children),
      xmlTag('categories', {}, rosCategories(ids, unit, sheet.chosenKeywords || [])),
      rosCost(price ? (price.base || 0) + (price.wargear || 0) : 0)
    ]);
  }

  function rosConfig(ids, name, value) {
    return xmlTag('selection', { id: ids.next(), name: name, number: '1', type: 'upgrade' }, [
      xmlTag('selections', {}, [xmlTag('selection', { id: ids.next(), name: value, number: '1', type: 'upgrade' })]),
      xmlTag('categories', {}, [xmlTag('category', { id: ids.next(), name: 'Configuration', primary: 'true' })])
    ]);
  }

  function catalogueName(factionId) {
    var info = ListRules.factionInfo(factionId);
    var parent = info && info.parentId ? ListRules.factionInfo(info.parentId) : null;
    if (!info) return String(factionId);
    return (info.alliance ? info.alliance + ' - ' : '') + (parent ? parent.name + ' - ' : '') + info.name;
  }

  function battleScribeXml(state) {
    var summary = ListRules.rosterSummary(state);
    var entries = state.entries || [];
    var detachments = selectedDetachments(state);
    var counter = 0;
    var ids = { next: function () { counter += 1; return 'aw-' + counter; } };
    var selections = [];
    var i;
    selections.push(rosConfig(ids, 'Battle Size', has(ROS_BATTLE_SIZES, state.battleSize) ? ROS_BATTLE_SIZES[state.battleSize] : 'Custom (' + state.budget + ' Point limit)'));
    for (i = 0; i < detachments.length; i += 1) selections.push(rosConfig(ids, 'Detachment', detachments[i].name));
    if (state.forceDisposition) selections.push(rosConfig(ids, 'Force Disposition', state.forceDisposition));
    for (i = 0; i < entries.length; i += 1) {
      if (ListRules.findUnit(entries[i].unitId)) selections.push(rosUnit(ids, state, summary, i));
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + xmlTag('roster', {
      id: 'armeewerkstatt-roster', name: listName(state), battleScribeVersion: '2.03', generatedBy: 'Armeewerkstatt (40kdc-data)',
      gameSystemId: ROS_GAME_SYSTEM_ID, gameSystemName: 'Warhammer 40,000',
      xmlns: 'http://www.battlescribe.net/schema/rosterSchema'
    }, [
      rosCost(summary.total.known),
      xmlTag('forces', {}, [xmlTag('force', { id: ids.next(), name: 'Army Roster', catalogueName: catalogueName(state.factionId) }, [xmlTag('selections', {}, selections)])])
    ]) + '\n';
  }

  function exportText(state) {
    var summary = ListRules.rosterSummary(state);
    var faction = ListRules.faction();
    var detachments = selectedDetachments(state);
    var entries = state.entries || [];
    var rules = armyRules();
    var phases;
    var terms;
    var applicable;
    var names = [];
    var lines = [];
    var i;
    var j;
    var k;
    for (i = 0; i < detachments.length; i += 1) names.push(detachments[i].name + ' (' + detachments[i].dp + ' DP)');
    lines.push(listName(state));
    lines.push((faction ? faction.name : String(state.factionId)) + ' \u00b7 ' + battleLabel(state) + ' \u00b7 ' + summary.total.known + ' / ' + state.budget + ' Pkt.' +
      (summary.total.unknown ? ' (Teilsumme: ' + summary.total.unknown + ' Eintr\u00e4ge mit unbekannten Kosten)' : ''));
    lines.push('Detachments: ' + (names.length ? names.join(', ') : 'keine'));
    lines.push('Force Disposition: ' + (state.forceDisposition || 'nicht gew\u00e4hlt'));
    lines.push('Detachment-Punkte: ' + summary.dp + (summary.dpLimit !== null ? ' / ' + summary.dpLimit : '') + ' \u00b7 Verbesserungen: ' + summary.enhancementCount +
      (ListRules.battleSizes[state.battleSize] ? ' / ' + ListRules.battleSizes[state.battleSize].enhancements : ''));
    lines.push('Kriegsherr: ' + warlordText(state));
    lines.push('Listenpr\u00fcfung: ' + summary.errors.length + ' Fehler, ' + summary.warnings.length + ' Hinweise');
    for (i = 0; i < summary.errors.length; i += 1) lines.push('  FEHLER: ' + summary.errors[i]);
    for (i = 0; i < summary.warnings.length; i += 1) lines.push('  Hinweis: ' + summary.warnings[i]);
    lines.push(sourceLine());

    heading(lines, 'EINHEITEN');
    if (!entries.length) lines.push('', 'Keine Einheiten ausgew\u00e4hlt.');
    applicable = rulesByEntry(state);
    if (entries.length > 1 && applicable.general.length) lines.push('', 'F\u00fcr alle Einheiten: ' + applicable.general.join(', '));
    for (i = 0; i < entries.length; i += 1) exportUnit(lines, entrySheet(state, i, summary), i + 1, applicable.units[i]);

    heading(lines, 'DETACHMENTS');
    if (!detachments.length) lines.push('', 'Kein Detachment ausgew\u00e4hlt.');
    for (i = 0; i < detachments.length; i += 1) {
      lines.push('', detachments[i].name + ' \u00b7 ' + detachments[i].dp + ' DP' + (detachments[i].forceDispositions.length ? ' \u00b7 ' + detachments[i].forceDispositions.join(' / ') : ''));
      for (j = 0; j < detachments[i].rules.length; j += 1) lines.push('  Regel: ' + detachments[i].rules[j].name + textMark(detachments[i].rules[j]) + (detachments[i].rules[j].text ? ': ' + indented(detachments[i].rules[j].text, '    ') : ''));
      if (detachments[i].stratagems.length) lines.push('  Stratagems:');
      for (j = 0; j < detachments[i].stratagems.length; j += 1) {
        lines.push('    - ' + detachments[i].stratagems[j].name + ' (' + detachments[i].stratagems[j].cp + ' CP)' + textMark(detachments[i].stratagems[j]) + (detachments[i].stratagems[j].text ? ': ' + indented(detachments[i].stratagems[j].text, '      ') : ''));
      }
    }

    for (i = 0; i < rules.length; i += 1) {
      heading(lines, 'FRAKTIONSREGEL: ' + rules[i].name);
      lines.push('', (textLabel(rules[i]) ? '[' + textLabel(rules[i]) + '] ' : '') + (rules[i].text || 'Kein Regeltext hinterlegt.'));
      for (j = 0; j < rules[i].sections.length; j += 1) {
        lines.push('', rules[i].sections[j].title, rules[i].sections[j].intro);
        for (k = 0; k < rules[i].sections[j].items.length; k += 1) lines.push('  - ' + rules[i].sections[j].items[k]);
        if (rules[i].sections[j].after) lines.push(rules[i].sections[j].after);
      }
    }

    heading(lines, 'SPICKZETTEL NACH PHASE');
    phases = cheatsheet(state);
    for (i = 0; i < phases.length; i += 1) {
      if (!phases[i].items.length) continue;
      lines.push('', '--- ' + phases[i].label + ' ---');
      for (j = 0; j < phases[i].items.length; j += 1) {
        lines.push(itemLine(phases[i].items[j]));
        if (phases[i].items[j].targets) lines.push('      ' + phases[i].items[j].targets);
        if (phases[i].items[j].text) lines.push('      ' + (phases[i].items[j].textLabel ? '[' + phases[i].items[j].textLabel + '] ' : '') + indented(phases[i].items[j].text, '      '));
      }
    }

    terms = usedTerms(state);
    if (terms.length) {
      heading(lines, 'BEGRIFFE (Core Rules 11. Edition)');
      for (i = 0; i < terms.length; i += 1) {
        if (armyRuleEntry(lower(terms[i].term))) continue;
        lines.push('', terms[i].term);
        if (terms[i].note) lines.push('  Hinweis: ' + terms[i].note);
        for (j = 0; j < terms[i].items.length; j += 1) {
          lines.push('  - ' + (terms[i].items[j].section ? terms[i].items[j].section + ' / ' : '') + terms[i].items[j].title +
            (terms[i].items[j].change ? ' [11th-ed change]' : '') + ': ' + terms[i].items[j].text);
          if (terms[i].items[j].correction) lines.push('    ' + terms[i].items[j].correction);
        }
      }
    }
    return lines.join('\r\n');
  }

  // ---------- Turnierliste ----------

  var TOURNAMENT_SIZES = { incursion: 'Incursion', 'strike-force': 'Strike Force' };

  function thousands(value) {
    var text = String(Math.round(value));
    var result = '';
    var i;
    for (i = 0; i < text.length; i += 1) {
      if (i > 0 && (text.length - i) % 3 === 0) result += ',';
      result += text.charAt(i);
    }
    return result;
  }

  function sortedItems(unit, counts) {
    var result = [];
    var id;
    var swap;
    var i;
    var j;
    for (id in counts) {
      if (has(counts, id) && counts[id] > 0) result.push({ name: ListRules.itemName(unit, id), count: counts[id] });
    }
    for (i = 1; i < result.length; i += 1) {
      for (j = i; j > 0 && lower(result[j].name) < lower(result[j - 1].name); j -= 1) {
        swap = result[j];
        result[j] = result[j - 1];
        result[j - 1] = swap;
      }
    }
    return result;
  }

  function addCounts(target, source) {
    var id;
    for (id in source) {
      if (has(source, id)) target[id] = (target[id] || 0) + source[id];
    }
  }

  function tournamentGear(lines, unit, entry, checked) {
    var groups = [];
    var byName = {};
    var items;
    var name;
    var r;
    var m;
    var i;
    var j;
    if (!checked || !checked.structural) return;
    if (entry.models === 1) {
      items = sortedItems(unit, checked.counts);
      for (i = 0; i < items.length; i += 1) lines.push('\u2022 ' + items[i].count + 'x ' + items[i].name);
      return;
    }
    for (r = 0; r < checked.rows.length; r += 1) {
      if (!checked.rows[r].models) continue;
      name = unit.loadout.rows[r].name.replace(/#[1-9][0-9]*$/, '');
      if (!has(byName, name)) {
        byName[name] = { name: name, models: 0, counts: {} };
        groups.push(byName[name]);
      }
      byName[name].models += checked.rows[r].models;
      for (m = 0; m < checked.rows[r].bundles.length; m += 1) addCounts(byName[name].counts, checked.rows[r].bundles[m]);
    }
    for (i = 0; i < groups.length; i += 1) {
      lines.push('\u2022 ' + groups[i].models + 'x ' + groups[i].name);
      items = sortedItems(unit, groups[i].counts);
      for (j = 0; j < items.length; j += 1) lines.push('\u25e6 ' + items[j].count + 'x ' + items[j].name);
    }
    items = sortedItems(unit, checked.unitItems);
    for (i = 0; i < items.length; i += 1) lines.push('\u2022 ' + items[i].count + 'x ' + items[i].name);
  }

  function isBattleline(unit, entry, state) {
    return unit.role === 'battleline' || contains(unit.keywords, 'Battleline') || contains(ListRules.activeKeywords(unit, entry, state.detachments), 'Battleline');
  }

  function isCharacter(unit, entry, state) {
    return unit.characterBase || contains(ListRules.activeKeywords(unit, entry, state.detachments), 'Character');
  }

  function tournamentUnit(lines, state, summary, index, attachedAs) {
    var entry = state.entries[index];
    var unit = ListRules.findUnit(entry.unitId);
    var price = summary.prices[index];
    var enhancement = entry.enhancementId ? ListRules.enhancement(entry.enhancementId) : null;
    var chosen;
    if (!unit) return;
    chosen = ListRules.activeKeywords(unit, entry, state.detachments);
    lines.push(unit.name + ' (' + (price && price.points !== null ? thousands(price.points) + ' Points' : 'Points unknown') + ')');
    if (attachedAs) lines.push('\u2022 Attached as: ' + attachedAs);
    if (state.warlordId === entry.id) lines.push('\u2022 Warlord');
    if (chosen.length) lines.push('\u2022 ' + chosen.join(', '));
    tournamentGear(lines, unit, entry, summary.loadouts[index]);
    if (enhancement) lines.push('\u2022 Enhancements: ' + enhancement.name);
  }

  function attachedLabel(state, summary, index, bodyguard) {
    var entry = state.entries[index];
    var unit = ListRules.findUnit(entry.unitId);
    if (bodyguard) return 'Bodyguard' + (unit && isBattleline(unit, entry, state) ? ' (Battleline)' : '');
    if (summary.roles[index] === 'support') return 'Support';
    return 'Leader' + (unit && isCharacter(unit, entry, state) ? ' (Character)' : '');
  }

  function dispositionText(detachments) {
    var common = null;
    var i;
    var j;
    var next;
    for (i = 0; i < detachments.length; i += 1) {
      if (!detachments[i].forceDispositions.length) continue;
      if (common === null) {
        common = detachments[i].forceDispositions.slice(0);
        continue;
      }
      next = [];
      for (j = 0; j < common.length; j += 1) if (contains(detachments[i].forceDispositions, common[j])) next.push(common[j]);
      common = next;
    }
    return common && common.length === 1 ? common[0] : '';
  }

  function tournamentText(state) {
    var summary = ListRules.rosterSummary(state);
    var faction = ListRules.faction();
    var entries = state.entries || [];
    var detachments = selectedDetachments(state);
    var lines = [];
    var names = [];
    var used = {};
    var groups = [];
    var sections = [
      { title: 'CHARACTERS', items: [] },
      { title: 'BATTLELINE', items: [] },
      { title: 'DEDICATED TRANSPORTS', items: [] },
      { title: 'OTHER DATASHEETS', items: [] }
    ];
    var disposition = state.forceDisposition || dispositionText(detachments);
    var members;
    var unit;
    var size;
    var i;
    var j;
    var k;
    for (i = 0; i < detachments.length; i += 1) names.push(detachments[i].name);
    lines.push(listName(state) + ' (' + thousands(summary.total.known) + ' Points)');
    lines.push(faction ? faction.name : String(state.factionId));
    if (names.length) {
      lines.push((names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]) +
        ' (' + summary.dp + ' Detachment Point' + (summary.dp === 1 ? '' : 's') + ')');
    }
    if (disposition) lines.push(disposition);
    size = has(TOURNAMENT_SIZES, state.battleSize) ? TOURNAMENT_SIZES[state.battleSize] : 'Custom';
    lines.push(size + ' (' + thousands(state.budget) + ' Points)');
    for (i = 0; i < entries.length; i += 1) {
      members = [];
      for (k = 0; k < 2; k += 1) {
        for (j = 0; j < entries.length; j += 1) {
          if (j === i || entries[j].attachedTo !== entries[i].id || has(used, String(j))) continue;
          if ((summary.roles[j] === 'support') !== (k === 1)) continue;
          members.push(j);
        }
      }
      if (!members.length || entries[i].attachedTo) continue;
      for (j = 0; j < members.length; j += 1) used[String(members[j])] = true;
      used[String(i)] = true;
      groups.push({ members: members, bodyguard: i });
    }
    if (groups.length) {
      lines.push('', 'ATTACHED UNITS');
      for (i = 0; i < groups.length; i += 1) {
        lines.push('', 'Attached unit ' + (i + 1));
        for (j = 0; j < groups[i].members.length; j += 1) tournamentUnit(lines, state, summary, groups[i].members[j], attachedLabel(state, summary, groups[i].members[j], false));
        tournamentUnit(lines, state, summary, groups[i].bodyguard, attachedLabel(state, summary, groups[i].bodyguard, true));
      }
    }
    for (i = 0; i < entries.length; i += 1) {
      if (has(used, String(i))) continue;
      unit = ListRules.findUnit(entries[i].unitId);
      if (!unit) continue;
      if (isCharacter(unit, entries[i], state)) sections[0].items.push(i);
      else if (isBattleline(unit, entries[i], state)) sections[1].items.push(i);
      else if (unit.role === 'dedicated-transport') sections[2].items.push(i);
      else sections[3].items.push(i);
    }
    for (i = 0; i < sections.length; i += 1) {
      if (!sections[i].items.length) continue;
      lines.push('', sections[i].title);
      for (j = 0; j < sections[i].items.length; j += 1) {
        lines.push('');
        tournamentUnit(lines, state, summary, sections[i].items[j], '');
      }
    }
    return lines.join('\r\n') + '\r\n';
  }

  return {
    PHASES: PHASES,
    TURN_LABELS: TURN_LABELS,
    KIND_LABELS: KIND_LABELS,
    phaseLabel: phaseLabel,
    timing: timing,
    baseTerm: baseTerm,
    entryLabel: entryLabel,
    roleLabel: roleLabel,
    gearText: gearText,
    bundleGear: bundleGear,
    loadoutGroups: loadoutGroups,
    enhancementText: enhancementText,
    textLabel: textLabel,
    entrySheet: entrySheet,
    profileRows: profileRows,
    weaponRows: weaponRows,
    sheetFlags: sheetFlags,
    cheatsheet: cheatsheet,
    rulesByEntry: rulesByEntry,
    glossaryEntry: glossaryEntry,
    termEntry: termEntry,
    usedTerms: usedTerms,
    exportText: exportText,
    battleScribeXml: battleScribeXml,
    tournamentText: tournamentText
  };
}());
