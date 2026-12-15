(function () {
  var assertions = 0;
  var fso = new ActiveXObject('Scripting.FileSystemObject');
  var base = fso.GetParentFolderName(WScript.ScriptFullName) + '\\';
  var index = FACTION_LIBRARY.index;
  var i;
  var j;
  var k;

  function assert(condition, message) {
    if (!condition) throw new Error(message);
    assertions += 1;
  }

  function read(path) {
    var stream = fso.OpenTextFile(base + path.replace(/\//g, '\\'), 1);
    var text = stream.ReadAll();
    stream.Close();
    return text;
  }

  function serialize(value) {
    var parts = [];
    var key;
    var n;
    if (value === null || typeof value !== 'object') return String(typeof value) + ':' + String(value);
    if (Object.prototype.toString.call(value) === '[object Array]') {
      for (n = 0; n < value.length; n += 1) parts.push(serialize(value[n]));
      return '[' + parts.join(',') + ']';
    }
    for (key in value) {
      if (Object.prototype.hasOwnProperty.call(value, key)) parts.push(key + '=' + serialize(value[key]));
    }
    return '{' + parts.join(',') + '}';
  }

  function contains(items, value) {
    var n;
    for (n = 0; n < items.length; n += 1) if (items[n] === value) return true;
    return false;
  }

  function hasCode(summary, code) {
    return contains(summary.codes, code);
  }

  function entry(unitId, id) {
    return ListRules.newEntry(ListRules.findUnit(unitId), id);
  }

  function findChoice(slot, itemId) {
    var c;
    var n;
    for (c = 0; c < slot.choices.length; c += 1) {
      for (n = 0; n < slot.choices[c].length; n += 1) if (slot.choices[c][n][0] === itemId) return c;
    }
    return -1;
  }

  function findSlotWith(row, itemId) {
    var s;
    for (s = 0; s < row.regular.length; s += 1) if (findChoice(row.regular[s], itemId) >= 0) return s;
    return -1;
  }

  // ---------- Fraktionsindex & alle Datenblätter ----------

  assert(index.length === 34, '34 playable factions');
  assert(FACTION_LIBRARY.dataset.name === '@alpaca-software/40kdc-data', 'dataset recorded');
  for (i = 0; i < index.length; i += 1) {
    eval(read(index[i].file));
    assert(ListRules.useFaction(index[i].id), index[i].id + ': loads');
    var faction = ListRules.faction();
    assert(faction.units.length === index[i].units && faction.units.length > 0, index[i].id + ': unit count');
    assert(faction.detachments.length === index[i].detachments && faction.detachments.length > 0, index[i].id + ': detachments');
    for (j = 0; j < faction.units.length; j += 1) {
      var unit = faction.units[j];
      assert(unit.sizes.length > 0, unit.id + ': buildable');
      for (k = 0; k < unit.sizes.length; k += 1) {
        var size = unit.sizes[k];
        var split;
        for (split = 0; split < size.splits.length; split += 1) {
          var checked = ListRules.checkLoadout(unit, size.models, split, size.splits[split].loadout);
          assert(checked.valid, unit.id + '@' + size.models + ': default loadout valid');
        }
        assert(ListRules.tierCost(unit.points, size.models, 1) !== null || (unit.pointsProvisional && !unit.points.length), unit.id + '@' + size.models + ': priced');
      }
      var before = serialize(unit.sizes[0].splits[0].loadout);
      var fresh = ListRules.newEntry(unit, 'entry-1');
      fresh.loadout.rows.length = 0;
      assert(serialize(unit.sizes[0].splits[0].loadout) === before, unit.id + ': newEntry copies defaults');
    }
  }

  // ---------- Adepta Sororitas: Daten ----------

  ListRules.useFaction('adepta-sororitas');
  var sororitas = ListRules.faction();
  assert(sororitas.units.length === 33 && sororitas.detachments.length === 8, 'Sororitas: 33 units, 8 detachments');
  assert(sororitas.armyRules[0].name === 'Acts of Faith' && sororitas.armyRules[0].text.length > 50, 'Acts of Faith with text');
  assert(ListRules.findUnit('aveline') === null, 'Legends are not part of the dataset');
  var exorcist = ListRules.findUnit('exorcist');
  assert(ListRules.tierCost(exorcist.points, 1, 1) === 175 && ListRules.tierCost(exorcist.points, 1, 2) === 175 && ListRules.tierCost(exorcist.points, 1, 3) === 215, 'Exorcist ordinal pricing');
  var seraphim = ListRules.findUnit('seraphim-squad');
  assert(ListRules.tierCost(seraphim.points, 5, 1) === 75 && ListRules.tierCost(seraphim.points, 10, 1) === 150 && ListRules.tierCost(seraphim.points, 10, 3) === 160, 'Seraphim size and ordinal pricing');
  assert(ListRules.findDetachment('army-of-faith').stratagems.length === 6, 'Army of Faith stratagems');

  // ---------- Ausrüstung ----------

  var sisters = ListRules.findUnit('battle-sisters-squad');
  var row = -1;
  for (i = 0; i < sisters.loadout.rows.length; i += 1) if (sisters.loadout.rows[i].name === 'Battle Sister') row = i;
  assert(row >= 0, 'Battle Sister row');
  var slot = findSlotWith(sisters.loadout.rows[row], 'meltagun-battle-sisters-squad');
  var melta = findChoice(sisters.loadout.rows[row].regular[slot], 'meltagun-battle-sisters-squad');
  var heavy = findChoice(sisters.loadout.rows[row].regular[slot], 'multi-melta');
  var loadout = ListRules.defaultLoadout(sisters, 10, 0);
  loadout.rows[row][0].picks[slot] = [melta];
  assert(ListRules.checkLoadout(sisters, 10, 0, loadout).valid, 'one meltagun valid');
  loadout.rows[row][1].picks[slot] = [heavy];
  assert(ListRules.checkLoadout(sisters, 10, 0, loadout).valid, 'meltagun + multi-melta valid');
  loadout.rows[row][2].picks[slot] = [heavy];
  var tooMany = ListRules.checkLoadout(sisters, 10, 0, loadout);
  assert(tooMany.structural && !tooMany.valid, 'two multi-meltas plus meltagun rejected');
  assert(tooMany.counts['multi-melta'] === 2, 'counts tracked');
  loadout.rows[row][0].picks[slot] = [999];
  assert(!ListRules.checkLoadout(sisters, 10, 0, loadout).structural, 'out-of-range choice is structural error');
  assert(!ListRules.checkLoadout(sisters, 9, 0, ListRules.defaultLoadout(sisters, 10, 0)).structural, 'invalid size rejected');
  assert(!ListRules.checkLoadout(sisters, 10, 0, null).structural, 'missing loadout rejected');

  var immolator = ListRules.findUnit('immolator');
  var immolatorLoadout = ListRules.defaultLoadout(immolator, 1, 0);
  var irow = immolator.loadout.rows[0];
  var islot = findSlotWith(irow, 'twin-multi-melta');
  assert(islot >= 0, 'Immolator twin multi-melta option');
  immolatorLoadout.rows[0][0].picks[islot] = [findChoice(irow.regular[islot], 'twin-multi-melta')];
  var counts = ListRules.loadoutCounts(immolator, 1, 0, immolatorLoadout);
  var cost = ListRules.unitCost(immolator, 1, 1, counts, []);
  assert(cost.base === 100 && cost.wargear === 15 && cost.points === 115, 'Immolator wargear surcharge');

  var seraphimLoadout = ListRules.resizeLoadout(seraphim, 10, 0, ListRules.defaultLoadout(seraphim, 5, 0));
  assert(ListRules.checkLoadout(seraphim, 10, 0, seraphimLoadout).valid, 'resize keeps a valid loadout');

  // ---------- Listenprüfung ----------

  var state = ListRules.fresh('adepta-sororitas');
  state.detachments = ['army-of-faith'];
  state.entries = [entry('canoness', 'entry-1'), entry('battle-sisters-squad', 'entry-2'), entry('exorcist', 'entry-3'), entry('sororitas-rhino', 'entry-4')];
  state.entries[0].attachedTo = 'entry-2';
  state.warlordId = 'entry-1';
  var snapshot = serialize(state);
  var summary = ListRules.rosterSummary(state);
  assert(summary.errors.length === 0, 'valid list has no errors: ' + summary.errors.join(' | '));
  assert(summary.total.known === 60 + 100 + 175 + 65, 'points total');
  assert(serialize(state) === snapshot, 'rosterSummary does not mutate state');
  assert(contains(ListRules.attachmentTargets(state, 0), 'entry-2'), 'Canoness can lead Battle Sisters');
  assert(!contains(ListRules.attachmentTargets(state, 0), 'entry-3'), 'Canoness cannot lead an Exorcist');

  var available = ListRules.availableEnhancements(state, 0);
  assert(available.length > 0, 'Canoness has enhancements');
  state.entries[0].enhancementId = available[0].id;
  summary = ListRules.rosterSummary(state);
  assert(summary.errors.length === 0 && summary.enhancementCount === 1, 'enhancement accepted');
  assert(summary.total.known === 400 + available[0].cost, 'enhancement cost added');

  state.entries.push(entry('morvenn-vahl', 'entry-5'));
  state.entries[4].enhancementId = available[1].id;
  summary = ListRules.rosterSummary(state);
  assert(hasCode(summary, 'warlord-not-supreme-commander'), 'Supreme Commander must be warlord');
  assert(hasCode(summary, 'enhancement-on-epic-hero'), 'no enhancement on Epic Hero');
  state.entries.pop();

  state.entries.push(entry('dialogus', 'entry-6'));
  assert(hasCode(ListRules.rosterSummary(state), 'leader-must-attach'), 'Support must attach');
  state.entries[4].attachedTo = 'entry-2';
  summary = ListRules.rosterSummary(state);
  assert(!hasCode(summary, 'leader-must-attach') && !hasCode(summary, 'leader-attachment-illegal'), 'Support attached');
  state.entries[4].attachedTo = 'entry-3';
  assert(hasCode(ListRules.rosterSummary(state), 'leader-attachment-illegal'), 'illegal bodyguard');
  state.entries.pop();

  state.entries.push(entry('exorcist', 'entry-7'), entry('exorcist', 'entry-8'), entry('exorcist', 'entry-9'));
  summary = ListRules.rosterSummary(state);
  assert(hasCode(summary, 'unit-limit-exceeded'), 'four Exorcists exceed the Strike Force limit');
  assert(summary.prices[5].base === 215 && summary.prices[6].base === 215, 'third and fourth Exorcist cost more');
  state.entries.length = 4;

  state.warlordId = 'entry-2';
  assert(hasCode(ListRules.rosterSummary(state), 'warlord-not-character'), 'warlord must be a character');
  state.warlordId = null;
  assert(hasCode(ListRules.rosterSummary(state), 'no-warlord'), 'warlord required');
  state.warlordId = 'entry-1';

  state.battleSize = 'incursion';
  state.budget = 1000;
  state.detachments = ['hallowed-martyrs'];
  summary = ListRules.rosterSummary(state);
  assert(summary.dp === 3 && summary.dpLimit === 3 && !hasCode(summary, 'detachment-points-over'), 'Incursion allows one 3 DP detachment');
  state.detachments = ['hallowed-martyrs', 'chorus-of-condemnation'];
  assert(hasCode(ListRules.rosterSummary(state), 'detachment-points-over'), 'Incursion DP limit');
  state.detachments = ['sacred-champions', 'champions-of-faith'];
  assert(hasCode(ListRules.rosterSummary(state), 'detachment-tag-conflict'), 'shared detachment tag');
  state.battleSize = 'strike-force';
  state.budget = 2000;
  state.detachments = ['army-of-faith'];

  // ---------- Speicherformat ----------

  var stored = ListRules.normalizeStored(state);
  assert(stored && stored.notices.length === 0 && serialize(stored.state) === serialize(state), 'v3 round trip');
  assert(ListRules.normalizeStored({ version: 3, factionId: 'orks' }) === null, 'foreign faction rejected');
  assert(ListRules.normalizeStored('garbage') === null, 'garbage rejected');
  var broken = ListRules.normalizeStored({ version: 3, factionId: 'adepta-sororitas', name: '', battleSize: 'strike-force', budget: 2000, detachments: ['army-of-faith', 'gone'], warlordId: 'entry-1',
    entries: [{ id: 'entry-1', unitId: 'canoness', models: 1, split: 0, loadout: { rows: [], unit: [] }, enhancementId: null, attachedTo: null, keywords: [] },
      { id: 'entry-2', unitId: 'aveline', models: 1, split: 0, loadout: null, enhancementId: null, attachedTo: null, keywords: [] }] });
  assert(broken.state.entries.length === 1 && broken.state.detachments.length === 1, 'removed units and detachments dropped');
  assert(ListRules.checkLoadout(ListRules.findUnit('canoness'), 1, 0, broken.state.entries[0].loadout).valid, 'invalid loadout reset to default');
  assert(broken.notices.length === 3, 'notices for loadout, unit and detachment');

  var legacy = ListRules.normalizeStored({ version: 2, name: 'Alt', battleSize: 'strike-force', budget: 2000, detachments: ['army-of-faith'], warlordId: 'entry-1',
    entries: [{ id: 'entry-1', unitId: 'canoness', points: null, choices: ['default'], enhancementId: 'army-of-faith--litanies-of-faith', attachedTo: 'entry-2' },
      { id: 'entry-2', unitId: 'battle-sisters-squad', points: null, choices: ['default', 'default', 'default', 'default', 'default', 'default', 'default', 'default', 'default', 'default'], enhancementId: null, attachedTo: null }] });
  assert(legacy && legacy.state.version === 3 && legacy.state.factionId === 'adepta-sororitas', 'legacy list migrated');
  assert(legacy.state.entries[0].enhancementId === 'litanies-of-faith-army-of-faith-adepta-sororitas', 'legacy enhancement mapped');
  assert(legacy.state.entries[0].attachedTo === 'entry-2' && legacy.state.entries[1].models === 10, 'legacy attachment and size kept');
  assert(ListRules.rosterSummary(legacy.state).errors.length === 0, 'migrated list valid');

  // ---------- Spielansicht & Export ----------

  var phases = PlaySheet.cheatsheet(state);
  assert(phases.length === PlaySheet.PHASES.length, 'cheatsheet phases');
  var text = PlaySheet.exportText(state);
  assert(text.indexOf('Adepta Sororitas') >= 0 && text.indexOf('Powered by 40kdc-data') >= 0, 'export header and attribution');
  var sheet = PlaySheet.entrySheet(state, 1, ListRules.rosterSummary(state));
  assert(sheet.loadout.length === 2 && sheet.weapons.length > 0, 'unit sheet loadout and weapons');
  assert(PlaySheet.baseTerm('Scouts 6"') === 'Scouts' && PlaySheet.baseTerm('Damaged: 1-4 Wounds Remaining') === 'Damaged' &&
    PlaySheet.baseTerm('Deadly Demise D6+2') === 'Deadly Demise' && PlaySheet.baseTerm('Sustained Hits 1 (vs Monster)') === 'Sustained Hits', 'glossary terms normalized');

  ListRules.useFaction('space-wolves');
  var wolves = ListRules.fresh('space-wolves');
  wolves.detachments = [ListRules.faction().detachments[0].id];
  wolves.entries = [entry('captain', 'entry-1'), entry('intercessor-squad', 'entry-2')];
  wolves.warlordId = 'entry-1';
  summary = ListRules.rosterSummary(wolves);
  assert(summary.errors.length === 0, 'Space Wolves list valid: ' + summary.errors.join(' | '));
  assert(ListRules.findUnit('death-company-marines') === null, 'other chapters excluded');
  assert(PlaySheet.exportText(wolves).indexOf('Space Wolves') >= 0, 'export for other faction');

  // ---------- Regeltexte ----------

  var stratagems = 0;
  var withText = 0;

  for (i = 0; i < index.length; i += 1) {
    ListRules.useFaction(index[i].id);
    var data = ListRules.faction();
    var generated = 0;
    var transcribed = 0;
    var check = function (item) {
      if (!item.text) {
        assert(item.generated === false && item.quality === null, item.id + ': empty text is not marked');
        return;
      }
      if (item.generated) generated += 1; else transcribed += 1;
      assert(item.quality === null || item.quality === 'provisional' || item.quality === 'approx', item.id + ': quality');
      assert(item.generated || item.quality === null, item.id + ': only generated texts carry a quality');
    };
    for (j = 0; j < data.armyRules.length; j += 1) check(data.armyRules[j]);
    for (j = 0; j < data.units.length; j += 1) {
      for (k = 0; k < data.units[j].abilities.length; k += 1) {
        if (data.units[j].abilities[k].kind === 'unit') check(data.units[j].abilities[k]);
        else assert(data.units[j].abilities[k].text === '', data.units[j].id + ': core and faction abilities use the glossary');
      }
    }
    for (j = 0; j < data.detachments.length; j += 1) {
      for (k = 0; k < data.detachments[j].stratagems.length; k += 1) {
        check(data.detachments[j].stratagems[k]);
        stratagems += 1;
        if (data.detachments[j].stratagems[k].text) withText += 1;
      }
      for (k = 0; k < data.detachments[j].enhancements.length; k += 1) check(data.detachments[j].enhancements[k]);
      for (k = 0; k < data.detachments[j].rules.length; k += 1) check(data.detachments[j].rules[k]);
    }
    if (index[i].texts) assert(generated === 0 && transcribed > 0, index[i].id + ': transcribed texts only');
    else assert(generated > 0, index[i].id + ': generated texts present');
  }
  assert(withText >= stratagems * 0.95, 'at least 95% of all stratagems have a text: ' + withText + '/' + stratagems);
  ListRules.useFaction('space-wolves');
  text = PlaySheet.exportText(wolves);
  assert(text.indexOf('[generierte Beschreibung') >= 0, 'generated texts are marked in the export');
  assert(PlaySheet.textLabel({ text: 'x', generated: true, quality: 'provisional' }).indexOf('vorl') > 0, 'provisional label');
  assert(PlaySheet.textLabel({ text: 'x', generated: false, quality: null }) === '', 'transcribed texts have no label');
  ListRules.useFaction('adepta-sororitas');
  assert(PlaySheet.exportText(state).indexOf('[generierte Beschreibung') >= 0, 'Sororitas export marks generated texts');

  // ---------- BattleScribe / NewRecruit-Import ----------

  var parsedImport = ListImport.parse({ roster: IMPORT_FIXTURES.aeldari });
  assert(parsedImport && parsedImport.units.length === 14, 'import: fourteen units parsed');
  assert(ListImport.factionFor(parsedImport) === 'aeldari', 'import: faction from catalogue name');
  ListRules.useFaction('aeldari');
  var importedList = ListImport.build(parsedImport, 'aeldari');
  assert(importedList && importedList.state.entries.length === 14, 'import: fourteen entries built');
  summary = ListRules.rosterSummary(importedList.state);
  assert(summary.errors.length === 0, 'import: list valid: ' + summary.errors.join(' | '));
  assert(summary.total.known === 1995, 'import: points 1995, got ' + summary.total.known);
  assert(importedList.state.detachments.length === 2, 'import: two detachments');
  assert(importedList.state.warlordId === 'entry-1', 'import: warlord kept');
  for (i = 0; i < importedList.notices.length; i += 1) {
    assert(importedList.notices[i].code === 'import-leaders-unassigned' || importedList.notices[i].code === 'import-attachment-inferred', 'import: unexpected notice ' + importedList.notices[i].code);
  }
  var lord = null;
  for (i = 0; i < importedList.state.entries.length; i += 1) if (importedList.state.entries[i].unitId === 'wraithlord') lord = importedList.state.entries[i];
  var lordCounts = ListRules.loadoutCounts(ListRules.findUnit('wraithlord'), 1, 0, lord.loadout);
  assert(lordCounts.ghostglaive === 1 && lordCounts['bright-lance'] === 2, 'import: Wraithlord keeps ghostglaive and two bright lances');
  assert(ListImport.parse({ nothing: true }) === null, 'import: garbage rejected');
  assert(ListImport.norm('Kh\u00e2rn the Betrayer') === 'kharn the betrayer' && ListImport.norm('T\u2019au') === 'tau', 'import: name normalization');

  // ---------- Turnierliste ----------

  var tournament = PlaySheet.tournamentText(importedList.state).split('\r\n');
  assert(tournament[0] === 'Geisterheer von Iyanden (1,995 Points)', 'tournament: title line with points');
  assert(tournament[1] === 'Aeldari', 'tournament: faction line');
  assert(tournament[2] === 'Spirit Conclave and Path of the Outcast (3 Detachment Points)' || tournament[2] === 'Path of the Outcast and Spirit Conclave (3 Detachment Points)', 'tournament: detachments line: ' + tournament[2]);
  assert(tournament[3] === 'Strike Force (2,000 Points)', 'tournament: battle size line (no common force disposition)');
  var joined = tournament.join('\n');
  assert(joined.indexOf('\nCHARACTERS\n') >= 0 && joined.indexOf('\nOTHER DATASHEETS\n') >= 0, 'tournament: sections');
  assert(joined.indexOf('Spiritseer (80 Points)\n\u2022 Warlord\n') >= 0, 'tournament: warlord flag after unit line');
  assert(joined.indexOf('\u2022 Enhancements: Light of Clarity') >= 0, 'tournament: enhancement line');
  assert(joined.indexOf('Windriders (170 Points)\n\u2022 6x Windrider\n\u25e6 6x Close combat weapon\n\u25e6 6x Shuriken cannon') >= 0, 'tournament: model groups with summed wargear');
  assert(joined.indexOf('Wraithlord (125 Points)\n\u2022 2x Bright lance\n\u2022 2x Flamer\n\u2022 1x Ghostglaive') >= 0, 'tournament: single model wargear sorted alphabetically');
  ListRules.useFaction('adepta-sororitas');
  joined = PlaySheet.tournamentText(state).split('\r\n').join('\n');
  assert(joined.indexOf('\nATTACHED UNITS\n\nAttached unit 1\nCanoness (') >= 0, 'tournament: attached group starts with the leader');
  assert(joined.indexOf('\u2022 Attached as: Leader (Character)') >= 0 && joined.indexOf('\u2022 Attached as: Bodyguard (Battleline)') >= 0, 'tournament: attachment roles');
  assert(joined.indexOf('\nDEDICATED TRANSPORTS\n') >= 0, 'tournament: dedicated transports section');
  assert(joined.indexOf('Take and Hold\n') < 0 || joined.indexOf('Army of Faith (2 Detachment Points)\n') >= 0, 'tournament: disposition only with detachment line');

  // ---------- Force Disposition ----------

  var offered = ListRules.forceDispositions(state.detachments);
  assert(offered.length > 0, 'disposition: selected detachment offers one');
  state.forceDisposition = null;
  assert(contains(ListRules.rosterSummary(state).warnings, 'No Force Disposition selected.'), 'disposition: warning when missing');
  state.forceDisposition = offered[0];
  summary = ListRules.rosterSummary(state);
  for (i = 0; i < summary.warnings.length; i += 1) assert(summary.warnings[i].indexOf('Force Disposition') < 0, 'disposition: no warning when valid');
  joined = PlaySheet.tournamentText(state).split('\r\n');
  assert(joined[3] === offered[0], 'disposition: tournament line ' + joined[3]);
  assert(PlaySheet.exportText(state).indexOf('Force Disposition: ' + offered[0]) >= 0, 'disposition: in export');
  stored = ListRules.normalizeStored(state);
  assert(stored.state.forceDisposition === offered[0] && !stored.notices.length, 'disposition: stored round trip');
  var copied = ListRules.normalizeStored(state);
  copied.state.forceDisposition = 'Not A Disposition';
  copied = ListRules.normalizeStored(copied.state);
  assert(copied.state.forceDisposition === null && copied.notices[0].code === 'disposition-removed', 'disposition: unknown value removed');
  state.forceDisposition = null;

  var noDetachment = ListRules.fresh('adepta-sororitas');
  noDetachment.forceDisposition = offered[0];
  summary = ListRules.rosterSummary(noDetachment);
  var dispositionWarned = false;
  for (i = 0; i < summary.warnings.length; i += 1) if (summary.warnings[i].indexOf('is not offered') >= 0) dispositionWarned = true;
  assert(dispositionWarned, 'disposition: warning without an offering detachment');

  // ---------- Kriegsherr & Verbesserungen ----------

  var vahlState = ListRules.normalizeStored(state).state;
  vahlState.entries.push(entry('morvenn-vahl', 'entry-5'));
  assert(serialize(ListRules.warlordCandidates(vahlState)) === serialize(['entry-5']), 'warlord candidates: Supreme Commander only');
  var used = ListRules.availableEnhancements(vahlState, 0);
  vahlState.entries[0].enhancementId = used[0].id;
  vahlState.entries.push(entry('palatine', 'entry-6'));
  var others = ListRules.availableEnhancements(vahlState, 5);
  for (i = 0; i < others.length; i += 1) assert(others[i].id !== used[0].id, 'enhancements: one already taken is not offered again');
  assert(contains(ListRules.availableEnhancements(vahlState, 0), used[0]), 'enhancements: own choice stays available');

  // ---------- Punkte & Speicherformat: Randfälle ----------

  assert(ListRules.tierCost([[5, 10, 100, null, null]], 3, 1) === null, 'points: below every tier is unpriced');
  var edge = ListRules.normalizeStored(state);
  edge.state.detachments = ['army-of-faith', 'army-of-faith'];
  delete edge.state.entries[0].enhancementId;
  edge = ListRules.normalizeStored(edge.state);
  assert(edge && edge.state.detachments.length === 1, 'stored: duplicate detachment dropped');
  for (i = 0; i < edge.notices.length; i += 1) assert(edge.notices[i].code !== 'enhancement-removed', 'stored: missing enhancementId is no notice');

  // ---------- Gewählte Keywords nur mit ihrem Detachment ----------

  ListRules.useFaction('astra-militarum');
  var guard = ListRules.fresh('astra-militarum');
  guard.detachments = ['steel-hammer'];
  guard.entries = [entry('baneblade', 'entry-1')];
  guard.entries[0].keywords = ['Character'];
  guard.warlordId = 'entry-1';
  assert(!hasCode(ListRules.rosterSummary(guard), 'warlord-not-character'), 'keywords: Steel Hammer CHARACTER counts');
  guard.detachments = ['abhuman-auxiliaries'];
  assert(hasCode(ListRules.rosterSummary(guard), 'warlord-not-character'), 'keywords: CHARACTER lapses without Steel Hammer');
  assert(!contains(ListRules.warlordCandidates(guard), 'entry-1'), 'keywords: no warlord candidate without Steel Hammer');
  assert(ListRules.activeKeywords(ListRules.findUnit('baneblade'), guard.entries[0], guard.detachments).length === 0, 'keywords: inactive choice filtered');
  stored = ListRules.normalizeStored(guard);
  assert(stored.state.entries[0].keywords.length === 0 && stored.notices[0].code === 'keywords-reset', 'keywords: stale choice reset on load');
  ListRules.useFaction('adepta-sororitas');

  // ---------- Regeln je Einheit ----------

  var champions = ListRules.fresh('adepta-sororitas');
  champions.detachments = ['champions-of-faith'];
  champions.entries = [entry('canoness', 'entry-1'), entry('celestian-sacresants', 'entry-2'), entry('paragon-warsuits', 'entry-3')];
  champions.warlordId = 'entry-1';
  var byEntry = PlaySheet.rulesByEntry(champions);
  assert(contains(byEntry.units[1].applies, 'Stratagem BASTION OF FAITH (1 CP)') && !contains(byEntry.units[0].applies, 'Stratagem BASTION OF FAITH (1 CP)'), 'rules per unit: targeted stratagem');
  assert(contains(byEntry.general, 'Stratagem SHIELD OF DENIAL (1 CP)'), 'rules per unit: army-wide stratagem listed once');
  champions.detachments = ['sacred-champions'];
  byEntry = PlaySheet.rulesByEntry(champions);
  assert(contains(byEntry.units[1].mentioned, 'Detachment-Regel Holy Quest') && !contains(byEntry.units[0].mentioned, 'Detachment-Regel Holy Quest'), 'rules per unit: Celestian Sacresants named in Holy Quest');

  // ---------- Schadensrechner ----------

  function near(value, expected, tolerance, message) {
    assert(Math.abs(value - expected) <= tolerance, message + ': ' + value + ' vs ' + expected);
  }

  assert(DamageCalc.woundTarget(8, 4) === 2 && DamageCalc.woundTarget(5, 4) === 3 && DamageCalc.woundTarget(4, 4) === 4 &&
    DamageCalc.woundTarget(3, 4) === 5 && DamageCalc.woundTarget(2, 4) === 6, 'damage: wound table');
  assert(DamageCalc.diceMean(DamageCalc.parseDice('D6+1')) === 4.5 && DamageCalc.diceMean(DamageCalc.parseDice('2D3')) === 4 && DamageCalc.parseDice('N/A') === null, 'damage: dice parsing');
  var parsedAbilities = DamageCalc.parseAbilities(['Anti-Infantry 4+', 'Sustained Hits D3', 'Melta 2', 'Twin-linked']);
  assert(parsedAbilities.anti[0].keyword === 'Infantry' && parsedAbilities.anti[0].value === 4 && parsedAbilities.sustained.sides === 3 && parsedAbilities.melta.plus === 2 && parsedAbilities.twin, 'damage: abilities parsed');
  var bolter = { type: 'ranged', a: '1', skill: '3+', s: '4', ap: '0', d: '1', abilities: [] };
  var horde = { models: 100, t: 4, sv: 3, inv: null, w: 1, fnp: null };
  var plain = DamageCalc.simulate(bolter, horde, { count: 90 });
  near(plain.hits, 60, 0.5, 'damage: hits on 3+');
  near(plain.wounds, 30, 0.5, 'damage: wounds on 4+');
  near(plain.unsaved, 10, 0.4, 'damage: saves on 3+');
  near(plain.models, 10, 0.4, 'damage: models killed');
  var torrent = DamageCalc.simulate({ type: 'ranged', a: '1', skill: 'N/A', s: '4', ap: '0', d: '1', abilities: ['Torrent'] }, horde, { count: 30 });
  assert(torrent.hits === 30, 'damage: torrent always hits');
  var lethal = DamageCalc.simulate({ type: 'ranged', a: '1', skill: '3+', s: '4', ap: '0', d: '1', abilities: ['Lethal Hits'] }, horde, { count: 90 });
  near(lethal.wounds, 15 + 45 / 2, 0.6, 'damage: lethal hits auto-wound');
  var cover = DamageCalc.simulate(bolter, horde, { count: 90, cover: true });
  near(cover.hits, 45, 0.5, 'damage: cover worsens BS by 1');
  var melta = { type: 'ranged', a: '1', skill: '3+', s: '9', ap: '-4', d: 'D6', abilities: ['Melta 2'] };
  var tank = { models: 1, t: 10, sv: 3, inv: null, w: 100, fnp: null };
  var far = DamageCalc.simulate(melta, tank, { count: 30 });
  var close = DamageCalc.simulate(melta, tank, { count: 30, halfRange: true });
  near(close.damage - far.damage, close.unsaved * 2, 0.6, 'damage: melta adds 2 damage at half range');
  var dev = DamageCalc.simulate({ type: 'ranged', a: '1', skill: '2+', s: '4', ap: '0', d: '3', abilities: ['Devastating Wounds'] }, { models: 10, t: 4, sv: 2, inv: null, w: 2, fnp: null }, { count: 60 });
  assert(dev.mortal > 0 && dev.damage <= dev.models * 2 + 2, 'damage: devastating wounds as mortal wounds without spill-over');
  var group = DamageCalc.simulateGroup([{ weapon: bolter, count: 45 }, { weapon: melta, count: 3 }], horde, {});
  near(group.perWeapon[0].damage, 5, 0.4, 'damage group: first weapon');
  near(group.perWeapon[0].damage + group.perWeapon[1].damage, group.damage, 0.001, 'damage group: per-weapon damage adds up');
  near(group.attacks, 48, 0.001, 'damage group: attacks of all weapons');
  var pair = DamageCalc.simulateGroup([{ weapon: bolter, count: 1 }, { weapon: bolter, count: 1 }], { models: 1, t: 4, sv: 7, inv: null, w: 1, fnp: null }, {});
  assert(pair.damage <= 1 && pair.wiped > 0, 'damage group: no damage after the target is destroyed');

  // ---------- BattleScribe-Export ----------

  ListRules.useFaction('adepta-sororitas');
  var rosXml = PlaySheet.battleScribeXml(state);
  assert(rosXml.indexOf('gameSystemId="sys-352e-adc2-7639-d6a9"') > 0 && rosXml.indexOf('catalogueName="Imperium - Adepta Sororitas"') > 0, 'ros export: game system and catalogue');
  assert(rosXml.indexOf('typeName="Unit"') > 0 && rosXml.indexOf('typeName="Ranged Weapons"') > 0 && rosXml.indexOf('name="Warlord"') > 0, 'ros export: profiles and warlord');
  assert(rosXml.indexOf('[generierte Beschreibung') > 0, 'ros export: Sororitas texts are generated and labelled');
  ListRules.useFaction('space-wolves');
  assert(PlaySheet.battleScribeXml(wolves).indexOf('[generierte Beschreibung') > 0, 'ros export: generated texts are labelled');
  ListRules.useFaction('adepta-sororitas');

  if (typeof WScript !== 'undefined') WScript.Echo('Passed ' + assertions + ' assertions.');
}());
