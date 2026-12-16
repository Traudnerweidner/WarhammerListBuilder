(function () {
  if (typeof document === 'undefined') return;

  var STORAGE_KEY = 'armeewerkstatt-v3';
  var LEGACY_STORAGE_KEY = 'sororitas-workshop-v1';
  var THEME_KEY = 'armeewerkstatt-theme';
  var LEGACY_THEME_KEY = 'sororitas-theme';
  var DEFAULT_FACTION = 'adepta-sororitas';
  var MAX_ENTRIES = ListRules.MAX_ENTRIES;
  var findUnit = ListRules.findUnit;

  var state = ListRules.fresh(DEFAULT_FACTION);
  var storageAvailable = true;
  var storageIssue = '';
  var storedProtected = false;
  var notices = [];
  var loading = false;
  var search = '';
  var showLegends = false;
  var roleFilter = 'all';
  var activeEntryId = null;
  var openModels = {};
  var showWargearRules = true;

  var catalogueGroups = [
    { id: 'support', label: 'Unterstützungscharaktere' },
    { id: 'characters', label: 'Charaktere & Kommando' },
    { id: 'battleline', label: 'Linientruppen' },
    { id: 'infantry', label: 'Infanterie & Spezialisten' },
    { id: 'flyers', label: 'Sprungtruppen & Flieger' },
    { id: 'mounted', label: 'Bikes, Kavallerie & Bestien' },
    { id: 'monsters', label: 'Monster' },
    { id: 'vehicles', label: 'Fahrzeuge & Feuerunterstützung' },
    { id: 'transports', label: 'Transport' },
    { id: 'fortifications', label: 'Befestigungen' },
    { id: 'other', label: 'Weitere Einheiten' }
  ];

  // ---------- Helpers ----------

  function get(id) { return document.getElementById(id); }

  function clear(element) { while (element.firstChild) element.removeChild(element.firstChild); }

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function button(text, className, handler) {
    var result = node('button', className, text);
    result.type = 'button';
    result.addEventListener('click', handler);
    return result;
  }

  function addOption(select, value, text, disabled) {
    var option = node('option', '', text);
    option.value = value;
    if (disabled) option.disabled = true;
    select.appendChild(option);
    return option;
  }

  function englishText(container, text, className) {
    if (!text) return;
    String(text).split('\n').forEach(function (part) {
      if (!part) return;
      var paragraph = node('p', className || '', part);
      paragraph.lang = 'en';
      container.appendChild(paragraph);
    });
  }

  function ruleText(container, text, label, className) {
    if (!text) return;
    if (!label) { englishText(container, text, className); return; }
    var block = node('div', 'generated-text' + (className ? ' ' + className : ''));
    block.appendChild(node('span', 'badge generated', label));
    var paragraph = node('p', '', text);
    paragraph.lang = 'en';
    block.appendChild(paragraph);
    container.appendChild(block);
  }

  function itemText(container, item, className) {
    if (!item) return;
    if (!item.text) { container.appendChild(node('p', 'muted', 'Kein Regeltext im Datensatz.')); return; }
    ruleText(container, item.text, PlaySheet.textLabel(item), className);
  }

  function validInteger(value, min, max) {
    return typeof value === 'number' && isFinite(value) && Math.floor(value) === value && value >= min && value <= max;
  }

  function copy(value) { return JSON.parse(JSON.stringify(value)); }

  function lowerKeywords(unit) {
    return unit.keywords.concat(unit.factionKeywords).map(function (word) { return String(word).toLowerCase(); });
  }

  function battleSize() {
    return state.battleSize ? ListRules.battleSizes[state.battleSize] : null;
  }

  function faction() { return ListRules.faction(); }

  function factionInfo(id) { return ListRules.factionInfo(id || state.factionId); }

  function factionName() {
    var info = factionInfo();
    return info ? info.name : String(state.factionId);
  }

  function displayName() {
    return state.name.trim() || 'Unbenannte Liste';
  }

  function slug(text) {
    var value = String(text).toLowerCase().replace(/\u00e4/g, 'ae').replace(/\u00f6/g, 'oe').replace(/\u00fc/g, 'ue').replace(/\u00df/g, 'ss');
    if (typeof value.normalize === 'function') value = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return value.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'liste';
  }

  function roleText(role) {
    return role === 'support' ? 'Support' : role === 'leader' ? 'Leader' : 'Zuordnung';
  }

  // ---------- Zustand ----------

  function findEntry(id) {
    for (var i = 0; i < state.entries.length; i++) if (state.entries[i].id === id) return state.entries[i];
    return null;
  }

  function entryPosition(entry) { return state.entries.indexOf(entry); }

  function resetView() {
    activeEntryId = null;
    openModels = {};
    groupCounts = {};
    damageUnit = null; damageRows = []; damageTargets = [];
    clear(get('roster'));
    var list = get('selection-list');
    if (list) clear(list);
    search = ''; roleFilter = 'all';
    get('search').value = ''; get('role-filter').value = 'all';
  }

  function nextEntryId() {
    var max = '0';
    function reserve(id) {
      if (!id) return;
      var number = id.slice(6);
      if (number.length > max.length || (number.length === max.length && number > max)) max = number;
    }
    reserve(state.warlordId);
    state.entries.forEach(function (entry) {
      reserve(entry.id);
      reserve(entry.attachedTo);
    });
    var digits = max.split('');
    var i = digits.length - 1;
    while (i >= 0 && digits[i] === '9') { digits[i] = '0'; i--; }
    if (i < 0) digits.unshift('1');
    else digits[i] = String(Number(digits[i]) + 1);
    return 'entry-' + digits.join('');
  }

  function save() {
    if (!storageAvailable) {
      get('save-status').textContent = storageIssue;
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      get('save-status').textContent = 'In diesem Browser gespeichert';
    } catch (error) {
      storageAvailable = false;
      storageIssue = 'Speicher nicht verfügbar. Liste zur Sicherung exportieren.';
      get('save-status').textContent = storageIssue;
    }
  }

  function readStored() {
    var raw = localStorage.getItem(STORAGE_KEY);
    var legacy = false;
    if (raw === null) {
      raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      legacy = raw !== null;
    }
    return raw === null ? null : { value: JSON.parse(raw), legacy: legacy };
  }

  function noticeText(notice) {
    var label = notice.entryId ? 'Eintrag #' + notice.entryId.slice(6) + (notice.unitId ? ' (' + ((findUnit(notice.unitId) || {}).name || notice.unitId) + ')' : '') : '';
    switch (notice.code) {
      case 'legacy': return 'Liste aus der bisherigen Sororitas-Version übernommen. Datenbasis ist jetzt 40kdc-data; die Ausrüstung aller Einheiten wurde auf die Standardausrüstung zurückgesetzt. Bitte prüfen.';
      case 'unit-removed': return label + ' entfernt: Datenblatt ist im Datensatz nicht (mehr) enthalten, z. B. Legends.';
      case 'size-reset': return label + ': Modellzahl ' + notice.models + ' ist nicht mehr zulässig und wurde zurückgesetzt.';
      case 'split-reset': return label + ': Modellaufteilung zurückgesetzt.';
      case 'loadout-reset': return label + ': Ausrüstung passte nicht mehr zum Datenblatt und wurde auf Standard zurückgesetzt.';
      case 'enhancement-removed': return label + ': Verbesserung nicht mehr verfügbar und entfernt.';
      case 'keywords-reset': return label + ': gewählte Keywords zurückgesetzt.';
      case 'attachment-removed': return label + ': Zuordnung entfernt, weil die Leibwache entfernt wurde.';
      case 'warlord-removed': return 'Kriegsherr entfernt, weil der Eintrag entfernt wurde.';
      case 'detachment-removed': return 'Detachment „' + notice.detachmentId + '“ nicht mehr verfügbar und entfernt.';
      case 'disposition-removed': return 'Force Disposition „' + notice.name + '“ ist unbekannt und wurde entfernt.';
      case 'import-disposition-unresolved': return 'Force Disposition „' + notice.name + '“ nicht gefunden und weggelassen.';
      case 'import-source': return 'Aus ' + notice.source + (notice.generatedBy ? ' (' + notice.generatedBy + ')' : '') + ' importiert. Punkte, Ausrüstungsregeln und Zuordnungen stammen jetzt aus 40kdc-data; bitte die Liste kurz prüfen.';
      case 'import-multi-force': return 'Die Datei enthält mehrere Kontingente (Forces). Alle Einheiten wurden der Hauptfraktion zugeordnet; Verbündete werden nicht unterstützt.';
      case 'import-detachment-unresolved': return 'Detachment „' + notice.name + '“ nicht gefunden und weggelassen.';
      case 'import-unit-unresolved': return 'Einheit „' + notice.name + '“ nicht gefunden und weggelassen (Legends, Verbündete oder abweichender Name).';
      case 'import-too-many': return 'Zu viele Einheiten; überzählige wurden weggelassen.';
      case 'import-size-reset': return label + ': ' + notice.models + ' Modelle sind laut Datensatz nicht zulässig; Standardgröße verwendet.';
      case 'import-loadout-default': return label + ': Ausrüstung ließ sich nicht abbilden und wurde auf Standard gesetzt. Bitte von Hand nachtragen.';
      case 'import-loadout-invalid': return label + ': übernommene Ausrüstung verletzt die Ausrüstungsregeln; siehe Listenprüfung.';
      case 'import-wargear-unresolved': return label + ': Ausrüstung nicht erkannt: ' + notice.name + '.';
      case 'import-enhancement-unresolved': return label + ': Verbesserung „' + notice.name + '“ nicht gefunden und weggelassen.';
      case 'import-multiple-warlords': return 'Mehrere Kriegsherren in der Datei; der erste wurde übernommen.';
      case 'import-attachment-inferred': return label + ': als Support automatisch einer passenden Leibwache zugeordnet (Datei enthielt keine Zuordnung).';
      case 'import-leaders-unassigned': return notice.count + ' Leader ohne Zuordnung in der Datei. Leader-Zuordnungen bitte in Schritt 3 wählen; BattleScribe speichert sie nicht.';
      case 'import-points-differ': return label + ': ' + notice.source + ' Pkt. in der Datei, ' + notice.points + ' Pkt. laut aktuellem Datensatz.';
      default: return notice.code;
    }
  }

  function renderNotices() {
    var root = get('storage-notices');
    clear(root);
    root.hidden = !notices.length;
    notices.forEach(function (notice) { root.appendChild(node('li', '', noticeText(notice))); });
  }

  // ---------- Fraktionsdaten laden ----------

  function loadFaction(id, done) {
    var info = ListRules.factionInfo(id);
    if (!info) { done(false); return; }
    if (ListRules.factionData(id)) { ListRules.useFaction(id); done(true); return; }
    var script = document.createElement('script');
    script.src = info.file;
    script.onload = function () { done(ListRules.useFaction(id)); };
    script.onerror = function () { done(false); };
    document.head.appendChild(script);
  }

  function setLoading(value, message) {
    loading = value;
    get('faction').disabled = value;
    document.documentElement.classList.toggle('is-loading', value);
    if (message) get('save-status').textContent = message;
  }

  function changeFaction(id) {
    if (id === state.factionId || loading) return;
    if ((state.entries.length || state.detachments.length) &&
        !window.confirm('Fraktion wechseln? Einheiten, Detachments und Kriegsherr dieser Liste werden entfernt. Zur Sicherung vorher exportieren.')) {
      get('faction').value = state.factionId;
      return;
    }
    setLoading(true, 'Lade Fraktionsdaten …');
    loadFaction(id, function (ok) {
      setLoading(false);
      if (!ok) {
        get('faction').value = state.factionId;
        ListRules.useFaction(state.factionId);
        get('save-status').textContent = 'Fraktionsdaten konnten nicht geladen werden.';
        return;
      }
      var previous = state;
      state = ListRules.fresh(id);
      state.name = previous.name;
      state.battleSize = previous.battleSize;
      state.budget = previous.budget;
      resetView();
      notices = [];
      renderAll();
      save();
    });
  }

  // ---------- Texte ----------

  function gearText(gear) { return PlaySheet.gearText(gear); }

  function priceText(price) {
    if (!price) return 'Punkte unbekannt';
    if (price.points === null) {
      var known = 0;
      ['base', 'wargear', 'enhancement'].forEach(function (field) { if (typeof price[field] === 'number') known += price[field]; });
      return 'Punkte unvollständig · ' + known + ' bekannt';
    }
    return price.points + ' Pkt.' + (price.wargear ? ' inkl. ' + price.wargear + ' Ausrüstung' : '') + (price.enhancement ? ' inkl. Verbesserung' : '') + (price.provisional ? ' (vorläufig)' : '');
  }

  function unitName(id) {
    var unit = findUnit(id);
    return unit ? unit.name : id;
  }

  function entryLabel(entry) {
    return 'Eintrag #' + entry.id.slice(6) + ' · ' + unitName(entry.unitId);
  }

  function referenceLabel(id) {
    var entry = findEntry(id);
    return entry ? entryLabel(entry) : 'Nicht verfügbarer Eintrag [' + id + ']';
  }

  function warlordText() {
    var entry = findEntry(state.warlordId);
    return 'Kriegsherr: ' + (entry ? entryLabel(entry) : state.warlordId ? referenceLabel(state.warlordId) : 'nicht ausgewählt');
  }

  function battleText() {
    if (state.battleSize === 'incursion') return 'Aufklärungsmission';
    if (state.battleSize === 'strike-force') return 'Einsatzverband';
    return 'Benutzerdefiniert';
  }

  function dpText(summary) {
    if (summary.dpLimit === null) return 'Detachment-Punkte: ' + summary.dp + ' DP · keine Standardgrenze';
    return 'Detachment-Punkte: ' + summary.dp + ' / ' + summary.dpLimit + ' DP' + (state.battleSize === 'incursion' ? ' (alternativ genau ein Detachment mit 3 DP)' : '');
  }

  function enhancementText(summary) {
    var size = battleSize();
    return 'Verbesserungen: ' + summary.enhancementCount + (size ? ' / ' + size.enhancements : ' · keine Standardgrenze');
  }

  function supremeCommander(unit) {
    return unit.rows.some(function (row) { return row.supreme && !row.cannotWarlord; });
  }

  function assignmentText(entry, summary) {
    var unit = findUnit(entry.unitId);
    var enhancement = entry.enhancementId ? ListRules.enhancement(entry.enhancementId) : null;
    var role = summary.roles[entryPosition(entry)];
    var parts = [];
    if (state.warlordId === entry.id) parts.push('KRIEGSHERR');
    else if (supremeCommander(unit)) parts.push('Supreme Commander · muss Kriegsherr sein');
    if (entry.enhancementId) parts.push('Verbesserung: ' + (enhancement ? enhancement.name + ' (' + enhancement.cost + ' Pkt.)' : entry.enhancementId));
    if (entry.attachedTo) parts.push(roleText(role) + ' von ' + referenceLabel(entry.attachedTo));
    var chosen = ListRules.activeKeywords(unit, entry, state.detachments);
    if (chosen.length) parts.push('Keywords: ' + chosen.join(', '));
    return parts.join(' · ');
  }

  function forceText(detachment) {
    return detachment.name + ' · ' + detachment.dp + ' DP' + (detachment.forceDispositions.length ? ' · ' + detachment.forceDispositions.join(' / ') : '');
  }

  function unitHint(unit) {
    if (unit.hint) return unit.hint;
    var parts = [];
    if (unit.attachmentRole) parts.push(roleText(unit.attachmentRole));
    if (unit.role === 'epic-hero') parts.push('Epic Hero');
    if (unit.transport) parts.push('Transport (' + unit.transport.capacity + ')');
    return parts.join(' · ');
  }

  function sizeText(unit) {
    var sizes = unit.sizes.map(function (size) { return size.models; });
    if (!sizes.length) return 'nicht aufstellbar';
    if (sizes.length === 1) return sizes[0] + (sizes[0] === 1 ? ' Modell' : ' Modelle');
    var contiguous = sizes[sizes.length - 1] - sizes[0] === sizes.length - 1;
    return (contiguous ? sizes[0] + '–' + sizes[sizes.length - 1] : sizes.join(' / ')) + ' Modelle';
  }

  // ---------- Katalog ----------

  function catalogueGroup(unit) {
    var keywords = lowerKeywords(unit);
    function has(word) { return keywords.indexOf(word) !== -1; }
    if (unit.attachmentRole === 'support') return 'support';
    if (unit.role === 'character' || unit.role === 'epic-hero' || has('character')) return 'characters';
    if (unit.role === 'battleline' || has('battleline')) return 'battleline';
    if (unit.role === 'dedicated-transport' || has('transport') || has('dedicated transport')) return 'transports';
    if (has('fortification')) return 'fortifications';
    if (has('vehicle') || has('walker')) return 'vehicles';
    if (has('monster')) return 'monsters';
    if (has('jump pack') || has('fly') || has('aircraft')) return 'flyers';
    if (has('mounted') || has('beast') || has('swarm') || has('cavalry')) return 'mounted';
    if (has('infantry')) return 'infantry';
    return 'other';
  }

  function repeatCount(unitId) {
    return state.entries.filter(function (entry) { return entry.unitId === unitId; }).length;
  }

  function searchableText(unit) {
    return [unit.name, unit.hint, unit.summary].concat(unit.keywords, unit.factionKeywords,
      unit.abilities.map(function (ability) { return ability.label; }),
      unit.weapons.map(function (weapon) { return weapon.name; })).join(' ').toLowerCase();
  }

  function addEntry(unit) {
    if (state.entries.length >= MAX_ENTRIES) { window.alert('Dieser Prototyp unterstützt bis zu ' + MAX_ENTRIES + ' Einträge.'); return; }
    activeEntryId = nextEntryId();
    forgetEntry(activeEntryId);
    state.entries.push(ListRules.newEntry(unit, activeEntryId));
    renderRoster(); save();
    var replacement = get('add-' + unit.id);
    if (replacement) replacement.focus({ preventScroll: true });
  }

  function catalogueCard(unit) {
    var card = node('article', 'unit-card');
    card.appendChild(node('h4', '', unit.name));
    card.appendChild(node('p', 'role-hint', unitHint(unit)));
    var preview = ListRules.newEntry(unit, 'entry-preview');
    var prices = ListRules.priceEntries({ entries: state.entries.concat([preview]), detachments: state.detachments });
    card.appendChild(node('p', '', 'Nächste Kopie: ' + priceText(prices[prices.length - 1])));
    var bottom = node('div', 'card-bottom');
    bottom.appendChild(node('span', '', sizeText(unit)));
    var count = repeatCount(unit.id);
    if (count) bottom.appendChild(node('span', 'badge', count + '× in der Liste'));
    if (unit.legends) bottom.appendChild(node('span', 'badge', 'LEGENDS'));
    var sheetButton = button('Datenblatt', 'quiet', function () { openDatacard(unit); });
    sheetButton.id = 'sheet-' + unit.id;
    sheetButton.setAttribute('aria-label', 'Datenblatt ' + unit.name + ' anzeigen');
    bottom.appendChild(sheetButton);
    var add = button('+ Hinzufügen', 'add', function () { addEntry(unit); });
    add.id = 'add-' + unit.id;
    add.setAttribute('aria-label', unit.name + ' hinzufügen · ' + count + ' bereits in der Liste');
    bottom.appendChild(add);
    card.appendChild(bottom);
    return card;
  }

  function renderRoleFilter() {
    var select = get('role-filter');
    clear(select);
    addOption(select, 'all', 'Alle Gruppen');
    catalogueGroups.forEach(function (group) { addOption(select, group.id, group.label); });
    select.value = roleFilter;
  }

  function renderCatalogue() {
    var root = get('catalogue'); clear(root);
    var count = 0;
    var data = faction();
    if (!data) return;
    catalogueGroups.forEach(function (group) {
      if (roleFilter !== 'all' && roleFilter !== group.id) return;
      var units = data.units.filter(function (unit) {
        var text = searchableText(unit) + ' ' + group.label.toLowerCase();
        return catalogueGroup(unit) === group.id && (showLegends || !unit.legends) && text.indexOf(search) !== -1;
      });
      if (!units.length) return;
      count += units.length;
      var section = node('section', 'catalogue-group');
      var heading = node('div', 'group-heading');
      var title = node('h3', '', group.label); title.id = 'group-' + group.id;
      section.setAttribute('aria-labelledby', title.id);
      heading.appendChild(title);
      heading.appendChild(node('span', '', String(units.length)));
      section.appendChild(heading);
      var grid = node('div', 'unit-grid');
      units.forEach(function (unit) { grid.appendChild(catalogueCard(unit)); });
      section.appendChild(grid);
      root.appendChild(section);
    });
    get('catalogue-count').textContent = count + ' Einheiten';
    if (!count) root.appendChild(node('p', 'muted', 'Keine Einheiten für diese Filter gefunden.'));
  }

  // ---------- Armeeliste ----------

  function revealDetail() {
    if (window.matchMedia('(max-width: 1100px)').matches) {
      get('roster-title').focus({ preventScroll: true });
      get('configuration-step').scrollIntoView({ block: 'start' });
    }
  }

  function selectEntry(id) {
    if (!findEntry(id)) return;
    activeEntryId = id;
    renderDetail(ListRules.rosterSummary(state));
    updateSelection();
    revealDetail();
  }

  function updateSelection() {
    state.entries.forEach(function (entry) {
      var select = get('select-' + entry.id);
      if (!select) return;
      var selected = entry.id === activeEntryId;
      select.setAttribute('aria-pressed', String(selected));
      select.className = 'entry-select' + (selected ? ' selected' : '');
    });
  }

  function forgetEntry(id) {
    delete openModels[id];
    Object.keys(groupCounts).forEach(function (key) { if (key.indexOf(id + '|') === 0) delete groupCounts[key]; });
  }

  function removeEntry(id) {
    var index = -1;
    state.entries.forEach(function (entry, i) { if (entry.id === id) index = i; });
    if (index === -1) return;
    var focused = document.activeElement;
    var restoreFocus = focused && (focused.id === 'remove-' + id || focused.id === 'select-' + id);
    state.entries.splice(index, 1);
    if (activeEntryId === id) activeEntryId = state.entries.length ? state.entries[Math.min(index, state.entries.length - 1)].id : null;
    if (state.warlordId === id) state.warlordId = null;
    state.entries.forEach(function (entry) { if (entry.attachedTo === id) entry.attachedTo = null; });
    renderRoster();
    forgetEntry(id);
    save();
    if (restoreFocus) {
      var next = get('select-' + activeEntryId) || get('selection-title');
      next.tabIndex = next.tagName === 'BUTTON' ? 0 : -1;
      next.focus({ preventScroll: true });
    }
  }

  function renderWarlord() {
    var select = get('warlord'); clear(select);
    addOption(select, '', 'Kriegsherrn auswählen');
    var selected = state.warlordId === null;
    var candidates = ListRules.warlordCandidates(state);
    state.entries.forEach(function (entry) {
      if (candidates.indexOf(entry.id) === -1) return;
      var unit = findUnit(entry.unitId);
      addOption(select, entry.id, entryLabel(entry) + (supremeCommander(unit) ? ' · Supreme Commander' : ''));
      if (entry.id === state.warlordId) selected = true;
    });
    if (!selected) addOption(select, state.warlordId, 'UNGÜLTIG · ' + referenceLabel(state.warlordId));
    select.value = state.warlordId || '';
  }

  function selectionItem(entry) {
    var item = node('li', 'selection-item');
    item.id = 'selection-' + entry.id;
    item.setAttribute('data-entry-id', entry.id);
    var select = button('', 'entry-select', function () { selectEntry(entry.id); });
    select.id = 'select-' + entry.id;
    select.setAttribute('aria-controls', 'roster');
    select.appendChild(node('strong'));
    select.appendChild(node('small'));
    select.appendChild(node('small', 'entry-status'));
    item.appendChild(select);
    var remove = button('Entfernen', 'remove quiet', function () { removeEntry(entry.id); });
    remove.id = 'remove-' + entry.id;
    remove.setAttribute('aria-label', entryLabel(entry) + ' entfernen');
    item.appendChild(remove);
    return item;
  }

  function renderSelection(summary) {
    var root = get('selection-summary');
    var total = get('selection-total');
    if (!total) {
      total = node('p'); total.id = 'selection-total'; root.appendChild(total);
      var list = node('ul', 'selection-list'); list.id = 'selection-list'; root.appendChild(list);
    }
    total.textContent = state.entries.length ? state.entries.length + ' Einheiten · ' + summary.total.known + ' Pkt.' + (summary.total.unknown ? ' · ' + summary.total.unknown + ' mit unbekannten Kosten' : '') : 'Noch keine Einheiten ausgewählt.';
    var listRoot = get('selection-list');
    Array.prototype.slice.call(listRoot.children).forEach(function (item) {
      if (!findEntry(item.getAttribute('data-entry-id'))) listRoot.removeChild(item);
    });
    state.entries.forEach(function (entry, index) {
      var unit = findUnit(entry.unitId);
      if (!get('selection-' + entry.id)) listRoot.appendChild(selectionItem(entry));
      get('remove-' + entry.id).setAttribute('aria-label', entryLabel(entry) + ' entfernen');
      var content = get('select-' + entry.id).children;
      content[0].textContent = (index + 1) + '. ' + unit.name;
      content[1].textContent = entry.models + (entry.models === 1 ? ' Modell · ' : ' Modelle · ') + priceText(summary.prices[index]);
      var enhancement = ListRules.enhancement(entry.enhancementId);
      var status = [];
      if (state.warlordId === entry.id) status.push('KRIEGSHERR');
      if (enhancement) status.push(enhancement.name);
      if (entry.attachedTo) status.push('→ #' + entry.attachedTo.slice(6));
      if (summary.loadouts[index] && !summary.loadouts[index].valid) status.push('Ausrüstung prüfen');
      content[2].textContent = status.join(' · ');
      content[2].hidden = !content[2].textContent;
    });
    updateSelection();
  }

  // ---------- Eintragsdetails ----------

  function renderEnhancement(entry, fields) {
    var index = entryPosition(entry);
    var eligible = ListRules.availableEnhancements(state, index);
    if (!eligible.length && !entry.enhancementId) return;
    var label = node('label', '', 'Verbesserung');
    var select = node('select'); select.id = 'enhancement-' + entry.id;
    addOption(select, '', 'Keine');
    var valid = entry.enhancementId === null;
    eligible.forEach(function (item) {
      addOption(select, item.id, item.name + ' · ' + item.cost + ' Pkt.' + (item.upgrade ? ' · Aufwertung' : '') + (!item.counts ? ' · ohne Platz' : ''));
      if (item.id === entry.enhancementId) valid = true;
    });
    if (!valid) {
      var current = ListRules.enhancement(entry.enhancementId);
      addOption(select, entry.enhancementId, 'UNGÜLTIG · ' + (current ? current.name + ' · ' + current.cost + ' Pkt.' : entry.enhancementId) + ' (Detachment oder Träger ungeeignet)');
    }
    select.value = entry.enhancementId || '';
    select.addEventListener('change', function () { entry.enhancementId = select.value || null; renderRoster(); save(); });
    label.appendChild(select); fields.appendChild(label);
  }

  function renderAttachment(entry, fields, summary) {
    var index = entryPosition(entry);
    var role = summary.roles[index];
    if (!role && !entry.attachedTo) return;
    var label = node('label', '', role ? roleText(role) + (role === 'support' ? ' · Zuordnung erforderlich' : ' · Zuordnung optional') : 'Zuordnung · ungültige Rolle');
    var select = node('select'); select.id = 'attachment-' + entry.id;
    addOption(select, '', role === 'support' ? 'Leibwache auswählen' : 'Keine');
    var valid = entry.attachedTo === null;
    ListRules.attachmentTargets(state, index).forEach(function (id) {
      addOption(select, id, entryLabel(findEntry(id)));
      if (id === entry.attachedTo) valid = true;
    });
    if (!valid) addOption(select, entry.attachedTo, 'UNGÜLTIG · ' + referenceLabel(entry.attachedTo));
    select.value = entry.attachedTo || '';
    select.addEventListener('change', function () { entry.attachedTo = select.value || null; renderRoster(); save(); });
    label.appendChild(select); fields.appendChild(label);
  }

  function renderKeywordChoices(entry, unit, fields) {
    ListRules.keywordChoices(unit, state.detachments).forEach(function (choice) {
      var label = node('label', '', choice.group.name + (choice.group.mandatory ? ' · Pflichtauswahl' : ' · optional'));
      var select = node('select'); select.id = 'keywords-' + entry.id + '-' + choice.group.id;
      addOption(select, '', 'Keine');
      var current = '';
      choice.keywords.forEach(function (keyword) {
        addOption(select, keyword, keyword);
        if (entry.keywords.indexOf(keyword) !== -1) current = keyword;
      });
      select.value = current;
      select.addEventListener('change', function () {
        entry.keywords = entry.keywords.filter(function (keyword) { return choice.keywords.indexOf(keyword) === -1; });
        if (select.value) entry.keywords.push(select.value);
        renderRoster(); save();
      });
      label.appendChild(select); fields.appendChild(label);
    });
  }

  function renderPoints(entry, fields, summary) {
    var price = summary.prices[entryPosition(entry)];
    var label = node('label', '', 'Grundpunkte (automatisch)');
    var points = node('input'); points.id = 'points-' + entry.id;
    points.type = 'text'; points.readOnly = true;
    points.value = price.base === null ? 'Unbekannt' : String(price.base) + (price.wargear ? ' + ' + price.wargear + ' Ausrüstung' : '');
    points.title = 'Punkte aus dem Datensatz; Verbesserungen kommen hinzu.';
    label.appendChild(points); fields.appendChild(label);
  }

  function splitText(unit, split) {
    return unit.loadout.rows.map(function (row, r) { return split.rows[r] ? split.rows[r] + '× ' + row.label : null; })
      .filter(function (text) { return text; }).join(', ');
  }

  function renderModelCount(entry, unit, fields) {
    var size = ListRules.sizeOf(unit, entry.models);
    if (unit.sizes.length > 1 || !size) {
      var label = node('label', '', 'Modelle');
      var select = node('select'); select.id = 'size-' + entry.id;
      if (!size) addOption(select, String(entry.models), 'UNGÜLTIG · ' + entry.models + ' Modelle');
      unit.sizes.forEach(function (option) { addOption(select, String(option.models), String(option.models)); });
      select.value = String(entry.models);
      select.addEventListener('change', function () {
        var models = Number(select.value);
        entry.loadout = ListRules.resizeLoadout(unit, models, 0, entry.loadout);
        entry.models = models;
        entry.split = 0;
        renderRoster(); save();
      });
      label.appendChild(select); fields.appendChild(label);
    }
    if (size && size.splits.length > 1) {
      var splitLabel = node('label', '', 'Modellaufteilung');
      var splitSelect = node('select'); splitSelect.id = 'split-' + entry.id;
      size.splits.forEach(function (split, index) { addOption(splitSelect, String(index), splitText(unit, split)); });
      splitSelect.value = String(entry.split);
      splitSelect.addEventListener('change', function () {
        var split = Number(splitSelect.value);
        entry.loadout = ListRules.resizeLoadout(unit, entry.models, split, entry.loadout);
        entry.split = split;
        renderRoster(); save();
      });
      splitLabel.appendChild(splitSelect); fields.appendChild(splitLabel);
    }
  }

  // ---------- Ausrüstung ----------

  function rememberEditors() {
    var card = get('roster').firstChild;
    if (!card || !findEntry(card.id)) return;
    var expanded = [];
    Array.prototype.forEach.call(card.querySelectorAll('details[data-models]'), function (details) {
      if (details.open) expanded = expanded.concat(details.getAttribute('data-models').split(','));
    });
    openModels[card.id] = expanded;
  }

  function itemsMap(items) {
    var map = {};
    items.forEach(function (item) { map[item[0]] = (map[item[0]] || 0) + item[1]; });
    return map;
  }

  function choiceLabel(unit, choice) {
    return choice.length ? gearText(PlaySheet.bundleGear(unit, itemsMap(choice))) : 'Keine';
  }

  function weaponType(unit, id) {
    for (var i = 0; i < unit.weapons.length; i++) if (unit.weapons[i].id === id) return unit.weapons[i].type;
    return 'gear';
  }

  function slotLabel(unit, slot) {
    var types = {};
    var optional = false;
    slot.choices.forEach(function (choice) {
      if (!choice.length) optional = true;
      choice.forEach(function (item) { types[weaponType(unit, item[0])] = true; });
    });
    var names = Object.keys(types);
    var label = names.length === 1 && names[0] === 'ranged' ? 'Fernkampfwaffe' : names.length === 1 && names[0] === 'melee' ? 'Nahkampfwaffe' : 'Ausrüstung';
    return label + (optional ? ' (optional)' : '');
  }

  function firstPicks(slot) {
    var picks = [];
    var used = {};
    var empty = -1;
    slot.choices.forEach(function (choice, index) { if (!choice.length && empty === -1) empty = index; });
    for (var p = 0; p < slot.picks; p++) {
      if (slot.repeats) { picks.push(0); continue; }
      var index = -1;
      for (var c = 0; c < slot.choices.length && index === -1; c++) {
        if (!used[c] || !slot.choices[c].length) index = c;
      }
      if (index === -1) index = empty;
      used[index] = true;
      picks.push(index);
    }
    return picks;
  }

  function pickForMode(unit, entry, r, mode) {
    var row = unit.loadout.rows[r];
    var defaults = ListRules.defaultLoadout(unit, entry.models, entry.split);
    if (mode === 'bare') return { mode: 'bare', picks: [] };
    for (var m = 0; defaults && m < defaults.rows[r].length; m++) {
      if (defaults.rows[r][m].mode === mode) return copy(defaults.rows[r][m]);
    }
    if (row.plain) return { mode: 'regular', picks: [] };
    return { mode: mode, picks: (mode === 'alternate' ? row.alternate : row.regular).map(firstPicks) };
  }

  function applyLoadout(entry, loadout) {
    entry.loadout = loadout;
    var summary = ListRules.rosterSummary(state);
    renderDetail(summary); renderSummary(summary); renderWarlord(); save();
  }

  function candidateValid(unit, entry, loadout) {
    return ListRules.checkLoadout(unit, entry.models, entry.split, loadout).valid;
  }

  function slotSelect(unit, entry, slot, id, value, currentValid, build) {
    var select = node('select'); select.id = id;
    slot.choices.forEach(function (choice, index) {
      var candidate = build(index);
      var allowed = index === value || (!!candidate && (!currentValid || candidateValid(unit, entry, candidate)));
      addOption(select, String(index), choiceLabel(unit, choice) + (allowed ? '' : ' (Limit)'), !allowed);
    });
    select.value = String(value);
    select.addEventListener('change', function () {
      var candidate = build(Number(select.value));
      if (candidate) applyLoadout(entry, candidate);
      else select.value = String(value);
    });
    return select;
  }

  function modesFor(row) {
    var modes = [];
    if (!row.plain || row.template.length) modes.push('regular');
    if (row.alternate.length) modes.push('alternate');
    if (row.bare > 0) modes.push('bare');
    return modes;
  }

  var MODE_LABELS = { regular: 'Standardoptionen', alternate: 'Alternative Ausrüstung', bare: 'Ohne Ausrüstung' };

  function pickEditor(unit, entry, r, indices, currentValid, title, idPrefix) {
    var row = unit.loadout.rows[r];
    var pick = entry.loadout.rows[r][indices[0]];
    var line = node('div', 'model-row slot-row');
    if (title) line.appendChild(node('span', 'model-row-title', title));
    function withPicks(change) {
      var candidate = copy(entry.loadout);
      for (var i = 0; i < indices.length; i++) candidate.rows[r][indices[i]] = change(candidate.rows[r][indices[i]]);
      return candidate;
    }
    var modes = modesFor(row);
    if (modes.length > 1) {
      var modeField = node('label', 'slot-select', 'Ausrüstungsart');
      var modeSelect = node('select'); modeSelect.id = idPrefix + '-mode';
      modes.forEach(function (mode) {
        var candidate = withPicks(function () { return pickForMode(unit, entry, r, mode); });
        var allowed = mode === pick.mode || !currentValid || candidateValid(unit, entry, candidate);
        addOption(modeSelect, mode, MODE_LABELS[mode] + (allowed ? '' : ' (Limit)'), !allowed);
      });
      modeSelect.value = pick.mode;
      modeSelect.addEventListener('change', function () {
        applyLoadout(entry, withPicks(function () { return pickForMode(unit, entry, r, modeSelect.value); }));
      });
      modeField.appendChild(modeSelect);
      line.appendChild(modeField);
    }
    if (pick.mode === 'bare' || row.plain) {
      line.appendChild(node('small', 'muted', pick.mode === 'bare' ? 'Ohne Ausrüstung.' : 'Feste Ausrüstung: ' + gearText(PlaySheet.bundleGear(unit, itemsMap(row.template)))));
      return line;
    }
    var slots = pick.mode === 'alternate' ? row.alternate : row.regular;
    slots.forEach(function (slot, s) {
      if (slot.choices.length < 2 && slot.picks <= 1) return;
      for (var p = 0; p < slot.picks; p++) {
        (function (p) {
          var field = node('label', 'slot-select', slotLabel(unit, slot) + (slot.picks > 1 ? ' ' + (p + 1) + '/' + slot.picks : ''));
          field.appendChild(slotSelect(unit, entry, slot, idPrefix + '-' + s + '-' + p, pick.picks[s][p], currentValid, function (choice) {
            var next = pick.picks[s].slice();
            next[p] = choice;
            if (!ListRules.validPicks(slot, next)) return null;
            return withPicks(function (current) {
              var changed = copy(current);
              changed.picks[s] = next.slice();
              return changed;
            });
          }));
          line.appendChild(field);
        }(p));
      }
    });
    return line;
  }

  var groupCounts = {};

  function groupEditor(unit, entry, r, group, currentValid) {
    var row = unit.loadout.rows[r];
    var key = entry.id + '|' + r + '|' + group.key;
    var total = group.indices.length;
    var count = Math.min(groupCounts[key] || total, total);
    var box = node('div', 'model-bulk');
    var numbers = function (list) { return list.map(function (m) { return m + 1; }).join(', '); };
    box.appendChild(node('span', 'model-row-title bulk-title', total > 1 ? 'Gruppe: ' + total + ' × ' + row.label + ' (Modelle ' + numbers(group.indices) + ')' : 'Modell ' + (group.indices[0] + 1) + ' · ' + row.label));
    if (total > 1) {
      var countField = node('label', 'slot-select bulk-count', 'Ändern für');
      var countSelect = node('select'); countSelect.id = 'gear-' + entry.id + '-' + r + '-g' + group.indices[0] + '-count';
      for (var n = total; n >= 1; n--) addOption(countSelect, String(n), n === total ? 'alle ' + total + ' Modelle' : n + (n === 1 ? ' Modell' : ' Modelle'));
      countSelect.value = String(count);
      countSelect.addEventListener('change', function () {
        groupCounts[key] = Number(countSelect.value);
        renderDetail(ListRules.rosterSummary(state));
      });
      countField.appendChild(countSelect);
      box.appendChild(countField);
      if (count < total) box.appendChild(node('small', 'muted', 'Betrifft ' + (count === 1 ? 'Modell ' : 'Modelle ') + numbers(group.indices.slice(0, count)) + '.'));
    }
    box.appendChild(pickEditor(unit, entry, r, group.indices.slice(0, count), currentValid, '', 'gear-' + entry.id + '-' + r + '-g' + group.indices[0]));
    return box;
  }

  function unitEditor(unit, entry, currentValid) {
    var block = node('div', 'model-group');
    block.appendChild(node('h5', '', 'Ausrüstung der Einheit'));
    var line = node('div', 'model-row slot-row');
    unit.loadout.unitSlots.forEach(function (slot, s) {
      for (var p = 0; p < slot.picks; p++) {
        (function (p) {
          var field = node('label', 'slot-select', slotLabel(unit, slot) + (slot.picks > 1 ? ' ' + (p + 1) + '/' + slot.picks : ''));
          field.appendChild(slotSelect(unit, entry, slot, 'gear-' + entry.id + '-u-' + s + '-' + p, entry.loadout.unit[s][p], currentValid, function (choice) {
            var candidate = copy(entry.loadout);
            candidate.unit[s][p] = choice;
            return ListRules.validPicks(slot, candidate.unit[s]) ? candidate : null;
          }));
          line.appendChild(field);
        }(p));
      }
    });
    block.appendChild(line);
    return block;
  }

  function configurable(row) {
    if (modesFor(row).length > 1) return true;
    if (row.plain) return false;
    return row.regular.some(function (slot) { return slot.choices.length > 1; });
  }

  function renderLimits(unit, checked, section) {
    if (!checked || !checked.structural) return;
    var items = [];
    checked.limits.forEach(function (limit) {
      if (!limit.ids.length) return;
      var owner = limit.row < 0 ? 'Einheit' : unit.loadout.rows[limit.row].label;
      items.push({ text: owner + ': begrenzt – ' + limit.ids.map(function (id) { return ListRules.itemName(unit, id); }).join(', '), ok: limit.holds });
    });
    checked.uniform.forEach(function (rule) {
      var set = unit.loadout.uniform[rule.index];
      var owner = set.row === null ? 'Einheit' : set.row;
      items.push({ text: owner + ': alle Modelle mit derselben Hauptwaffe', ok: rule.holds });
    });
    if (!items.length && checked.valid) return;
    var box = node('div', 'wargear-limits');
    box.appendChild(node('h5', '', 'Ausrüstungslimits je Einheit'));
    var list = node('ul');
    items.forEach(function (item) { list.appendChild(node('li', item.ok ? '' : 'over', item.text + (item.ok ? ' · eingehalten' : ' · überschritten'))); });
    checked.errors.forEach(function (message) {
      var item = node('li', 'over', message); item.lang = 'en'; list.appendChild(item);
    });
    box.appendChild(list);
    section.appendChild(box);
  }

  function renderLoadouts(entry, unit, card, summary) {
    var checked = summary.loadouts[entryPosition(entry)];
    var section = node('section', 'loadout-section');
    section.appendChild(node('h4', '', 'Modelle & Ausrüstung'));
    if (!checked || !checked.structural) {
      section.appendChild(node('p', 'muted', 'Ausrüstung ungültig. Modellzahl neu wählen, um die Standardausrüstung zu laden.'));
      card.appendChild(section);
      return;
    }
    renderLimits(unit, checked, section);
    if ((unit.wargearRules || []).length) {
      var rules = node('details');
      rules.open = showWargearRules;
      rules.addEventListener('toggle', function () { showWargearRules = rules.open; });
      rules.appendChild(node('summary', '', 'Ausrüstungsregeln (EN)'));
      var ruleList = node('ul');
      ruleList.lang = 'en';
      unit.wargearRules.forEach(function (text) { ruleList.appendChild(node('li', '', text)); });
      rules.appendChild(ruleList);
      section.appendChild(rules);
    }
    unit.loadout.rows.forEach(function (row, r) {
      var picks = entry.loadout.rows[r];
      if (!picks.length) return;
      var groups = [];
      picks.forEach(function (pick, m) {
        var key = JSON.stringify(pick);
        var group = null;
        groups.forEach(function (candidate) { if (candidate.key === key) group = candidate; });
        if (!group) { group = { key: key, indices: [], gear: PlaySheet.bundleGear(unit, checked.rows[r].bundles[m]) }; groups.push(group); }
        group.indices.push(m);
      });
      var block = node('div', 'model-group');
      block.appendChild(node('h5', '', picks.length + ' × ' + row.label));
      groups.forEach(function (group) {
        block.appendChild(node('p', 'gear-summary', group.indices.length + '× ' + gearText(group.gear)));
      });
      if (configurable(row)) {
        var details = node('details');
        var keys = picks.map(function (pick, m) { return r + ':' + m; });
        details.setAttribute('data-models', keys.join(','));
        details.open = keys.some(function (key) { return (openModels[entry.id] || []).indexOf(key) !== -1; });
        var toggle = node('summary', '', 'Ausrüstung ändern');
        toggle.setAttribute('aria-label', 'Ausrüstung ändern · ' + row.label);
        toggle.id = 'models-' + entry.id + '-' + r;
        details.appendChild(toggle);
        groups.forEach(function (group) { details.appendChild(groupEditor(unit, entry, r, group, checked.valid)); });
        if (groups.some(function (group) { return group.indices.length > 1; })) {
          var single = node('details', 'model-single');
          var singleKeys = keys.map(function (key) { return key + ':single'; });
          single.setAttribute('data-models', singleKeys.join(','));
          single.open = singleKeys.some(function (key) { return (openModels[entry.id] || []).indexOf(key) !== -1; });
          var singleToggle = node('summary', '', 'Einzeln bearbeiten');
          singleToggle.id = 'models-' + entry.id + '-' + r + '-single';
          single.appendChild(singleToggle);
          picks.forEach(function (pick, m) {
            single.appendChild(pickEditor(unit, entry, r, [m], checked.valid, 'Modell ' + (m + 1) + ' · ' + row.label, 'gear-' + entry.id + '-' + r + '-' + m));
          });
          details.appendChild(single);
        }
        block.appendChild(details);
      }
      section.appendChild(block);
    });
    if (unit.loadout.unitSlots.length) section.appendChild(unitEditor(unit, entry, checked.valid));
    card.appendChild(section);
  }

  // ---------- Regeln & Datenblatt ----------

  function openRule(term, isKeyword) {
    var entry = PlaySheet.termEntry(term, isKeyword);
    var dialog = get('rule-dialog');
    if (!entry || !dialog) return;
    dialog.classList.remove('datacard-dialog');
    get('rule-dialog-title').textContent = entry.term;
    var body = get('rule-dialog-body'); clear(body);
    if (entry.note) englishText(body, entry.note, 'rule-note');
    entry.items.forEach(function (item) {
      var block = node('section', 'rule-block');
      var head = node('div', 'rule-block-head');
      var title = node('h4', '', item.title); title.lang = 'en';
      head.appendChild(title);
      if (item.change) head.appendChild(node('span', 'badge change', 'Änderung 11. Edition'));
      block.appendChild(head);
      if (item.section) { var section = node('p', 'muted rule-section', item.section); section.lang = 'en'; block.appendChild(section); }
      englishText(block, item.text);
      englishText(block, item.correction, 'rule-note');
      if (item.list && item.list.length) {
        var list = node('ul'); list.lang = 'en';
        item.list.forEach(function (text) { list.appendChild(node('li', '', text)); });
        block.appendChild(list);
      }
      englishText(block, item.after, 'muted');
      if (item.anchor) {
        var link = node('a', 'rule-link', 'Im Regeltext anzeigen');
        link.href = '#' + item.anchor;
        link.addEventListener('click', function (event) {
          closeDialog(dialog);
          if (location.hash === '#' + item.anchor) { event.preventDefault(); showHashTarget(); }
        });
        block.appendChild(link);
      }
      body.appendChild(block);
    });
    get('rule-dialog-source').textContent = entry.source;
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  }

  function ruleTerm(term, isKeyword) {
    if (!PlaySheet.termEntry(term, isKeyword)) return document.createTextNode(term);
    var link = node('button', 'rule-term', term);
    link.type = 'button';
    link.lang = 'en';
    link.title = isKeyword ? 'Keyword-Erklärung anzeigen' : 'Regeltext anzeigen';
    link.addEventListener('click', function (event) { event.preventDefault(); event.stopPropagation(); openRule(term, isKeyword); });
    return link;
  }

  function termList(container, terms, separator, isKeyword) {
    terms.forEach(function (term, index) {
      if (index) container.appendChild(document.createTextNode(separator));
      container.appendChild(ruleTerm(term, isKeyword));
    });
    return container;
  }

  function termLine(container, label, terms, separator, className, isKeyword) {
    if (!terms.length) return;
    var line = node('p', className || '');
    line.lang = 'en';
    if (label) line.appendChild(document.createTextNode(label));
    termList(line, terms, separator, isKeyword);
    container.appendChild(line);
  }

  function profileTable(container, label, headers, rows) {
    var region = node('div', 'profile-table-region');
    region.tabIndex = 0;
    region.setAttribute('role', 'region');
    region.setAttribute('aria-label', label);
    var table = node('table', 'profile-table');
    table.appendChild(node('caption', '', label));
    var head = node('thead');
    var heading = node('tr');
    headers.forEach(function (text) {
      var cell = node('th'); cell.scope = 'col';
      cell.appendChild(ruleTerm(text));
      heading.appendChild(cell);
    });
    head.appendChild(heading); table.appendChild(head);
    var body = node('tbody');
    rows.forEach(function (values) {
      var row = node('tr');
      values.forEach(function (text, index) {
        var isList = Object.prototype.toString.call(text) === '[object Array]';
        var cell = node(index ? 'td' : 'th', '', isList ? undefined : text);
        if (isList) {
          if (text.length) termList(cell, text, ', ');
          else cell.textContent = '–';
        }
        if (!index) cell.scope = 'row';
        row.appendChild(cell);
      });
      body.appendChild(row);
    });
    table.appendChild(body); region.appendChild(table); container.appendChild(region);
  }

  var STATS = ['M', 'T', 'SV', 'W', 'LD', 'OC', 'INV'];

  function cardSection(card, title) {
    var section = node('section', 'datacard-section');
    if (title) section.appendChild(node('h5', 'datacard-label', title));
    card.appendChild(section);
    return section;
  }

  function cardStats(card, profiles) {
    if (!profiles.length) return;
    var table = node('table', 'datacard-stats');
    var head = node('tr');
    if (profiles.length > 1) head.appendChild(node('th', '', ''));
    STATS.forEach(function (stat) { var cell = node('th'); cell.scope = 'col'; cell.appendChild(ruleTerm(stat)); head.appendChild(cell); });
    var thead = node('thead'); thead.appendChild(head); table.appendChild(thead);
    var body = node('tbody');
    profiles.forEach(function (profile) {
      var row = node('tr');
      if (profiles.length > 1) { var name = node('th', 'datacard-model', profile.name); name.scope = 'row'; row.appendChild(name); }
      STATS.forEach(function (stat) { row.appendChild(node('td', '', profile.stats[stat])); });
      body.appendChild(row);
    });
    table.appendChild(body);
    card.appendChild(table);
    profiles.forEach(function (profile) { if (profile.notes) englishText(card, profile.name + ': ' + profile.notes, 'muted datacard-note'); });
  }

  function cardWeapons(card, weapons, counted) {
    ['ranged', 'melee'].forEach(function (type) {
      var list = weapons.filter(function (weapon) { return weapon.type === type; });
      if (!list.length) return;
      var section = cardSection(card, '');
      var table = node('table', 'datacard-weapons');
      var head = node('tr');
      [type === 'ranged' ? 'Fernkampfwaffen' : 'Nahkampfwaffen', 'Range', 'A', type === 'ranged' ? 'BS' : 'WS', 'S', 'AP', 'D'].forEach(function (text, index) {
        var cell = node('th'); cell.scope = 'col';
        cell.appendChild(index ? ruleTerm(text) : document.createTextNode(text));
        head.appendChild(cell);
      });
      var thead = node('thead'); thead.appendChild(head); table.appendChild(thead);
      var body = node('tbody');
      list.forEach(function (weapon) {
        weapon.profiles.forEach(function (profile) {
          var row = node('tr');
          var name = node('th'); name.scope = 'row';
          name.appendChild(node('span', 'datacard-weapon', (counted && weapon.count > 1 ? weapon.count + '× ' : '') + (weapon.profiles.length > 1 ? weapon.name + ' – ' + profile.name : weapon.name)));
          if (profile.abilities.length) {
            var tags = node('span', 'datacard-tags');
            tags.lang = 'en';
            termList(tags, profile.abilities, ', ');
            name.appendChild(tags);
          }
          row.appendChild(name);
          [profile.range, profile.a, profile.skill, profile.s, profile.ap, profile.d].forEach(function (value) { row.appendChild(node('td', '', value)); });
          body.appendChild(row);
        });
      });
      table.appendChild(body);
      section.appendChild(table);
    });
  }

  function cardAbilities(card, unit, abilities, specialRules) {
    var core = unit.abilities.filter(function (ability) { return ability.kind === 'core' && specialRules.indexOf(ability.label) !== -1; }).map(function (ability) { return ability.label; });
    var factionRules = unit.abilities.filter(function (ability) { return ability.kind === 'faction' && specialRules.indexOf(ability.label) !== -1; }).map(function (ability) { return ability.label; });
    if (!core.length && !factionRules.length && !abilities.length) return;
    var section = cardSection(card, 'Fähigkeiten');
    termLine(section, 'Kern: ', core, ', ', 'datacard-line');
    termLine(section, 'Fraktion: ', factionRules, ', ', 'datacard-line');
    abilities.forEach(function (ability) {
      var block = node('div', 'datacard-ability');
      var title = node('strong', '', ability.name + (ability.wargear ? ' (' + ListRules.itemName(unit, ability.wargear) + ')' : ''));
      title.lang = 'en';
      block.appendChild(title);
      itemText(block, ability);
      section.appendChild(block);
    });
  }

  function cardLoadout(card, unit, groups) {
    if (!groups.length) return;
    var section = cardSection(card, 'Ausrüstung');
    var list = node('ul', 'datacard-loadout');
    groups.forEach(function (group) { list.appendChild(node('li', '', group.count + '× ' + group.role + ': ' + gearText(group.gear))); });
    section.appendChild(list);
  }

  function pointsSummary(unit) {
    var first = unit.points.filter(function (tier) { return tier[3] === null || tier[3] === 1; });
    if (!first.length) return 'Punkte unbekannt';
    return first.map(function (tier) {
      return (tier[1] !== null ? tier[0] + '–' + tier[1] : tier[0]) + (tier[0] === 1 && tier[1] === null ? ' Modell: ' : ' Modelle: ') + tier[2] + ' Pkt.';
    }).join(' · ') + (unit.points.length > first.length ? ' (weitere Kopien teurer)' : '');
  }

  function defaultGroups(unit) {
    var models = ListRules.defaultSize(unit);
    var checked = ListRules.checkLoadout(unit, models, 0, ListRules.defaultLoadout(unit, models, 0));
    return PlaySheet.loadoutGroups(unit, checked);
  }

  function datacard(unit, sheet, applicable) {
    var card = node('article', 'datacard');
    var head = node('header', 'datacard-head');
    var title = node('div');
    title.appendChild(node('h4', 'datacard-name', unit.name));
    var meta = sheet ? sheet.modelCount + (sheet.modelCount === 1 ? ' Modell · ' : ' Modelle · ') + priceText(sheet.price) : sizeText(unit) + ' · ' + pointsSummary(unit);
    title.appendChild(node('p', 'datacard-meta', meta));
    head.appendChild(title);
    var badges = node('div', 'badges');
    if (sheet && sheet.warlord) badges.appendChild(node('span', 'badge', 'KRIEGSHERR'));
    if (unit.role === 'epic-hero') badges.appendChild(node('span', 'badge', 'EPIC HERO'));
    if (unit.attachmentRole) badges.appendChild(node('span', 'badge', roleText(unit.attachmentRole).toUpperCase()));
    if (unit.legends) badges.appendChild(node('span', 'badge', 'LEGENDS'));
    head.appendChild(badges);
    card.appendChild(head);
    if (sheet) {
      var flags = PlaySheet.sheetFlags(sheet).filter(function (flag) { return flag !== 'KRIEGSHERR'; });
      if (flags.length) card.appendChild(node('p', 'datacard-flags', flags.join(' · ')));
    }
    cardStats(card, sheet ? sheet.profiles : unit.profiles);
    cardWeapons(card, sheet ? sheet.weapons : unit.weapons, !!sheet);
    if (sheet && sheet.equipment.length) {
      card.appendChild(node('p', 'muted datacard-note', 'Ausrüstung ohne Waffenprofil: ' + sheet.equipment.map(function (item) { return (item.count > 1 ? item.count + '× ' : '') + item.name; }).join(', ')));
    }
    cardAbilities(card, unit, sheet ? sheet.abilities : unit.abilities.filter(function (ability) { return ability.kind === 'unit'; }),
      sheet ? sheet.specialRules : unit.abilities.filter(function (ability) { return ability.kind !== 'unit'; }).map(function (ability) { return ability.label; }));
    if (sheet && sheet.enhancement) {
      var enhancement = cardSection(card, 'Verbesserung: ' + sheet.enhancement.name);
      englishText(enhancement, sheet.enhancement.restriction, 'muted');
      itemText(enhancement, sheet.enhancement);
      englishText(enhancement, sheet.enhancement.note, 'rule-note');
    }
    cardLoadout(card, unit, sheet ? sheet.loadout : defaultGroups(unit));
    if (sheet) applicableRules(card, applicable, true);
    if (!sheet && unit.wargearRules.length) {
      var rules = cardSection(card, 'Ausrüstungsoptionen');
      var list = node('ul'); list.lang = 'en';
      unit.wargearRules.forEach(function (text) { list.appendChild(node('li', '', text)); });
      rules.appendChild(list);
    }
    var foot = node('footer', 'datacard-foot');
    var keywords = node('p', 'datacard-keywords');
    keywords.lang = 'en';
    keywords.appendChild(node('span', 'datacard-label', 'Keywords: '));
    termList(keywords, sheet ? sheet.keywords.filter(function (word) { return unit.factionKeywords.indexOf(word) === -1; }) : unit.keywords, ', ', true);
    foot.appendChild(keywords);
    var factionWords = node('p', 'datacard-keywords');
    factionWords.lang = 'en';
    factionWords.appendChild(node('span', 'datacard-label', 'Fraktion: '));
    termList(factionWords, unit.factionKeywords, ', ', true);
    foot.appendChild(factionWords);
    var lib = FACTION_LIBRARY.dataset;
    foot.appendChild(node('p', 'datacard-source', (unit.base ? 'Base ' + unit.base + ' · ' : '') + lib.name + ' v' + lib.version + ' · Stand ' + lib.effectiveDate));
    card.appendChild(foot);
    return card;
  }

  function openDatacard(unit) {
    var dialog = get('rule-dialog');
    get('rule-dialog-title').textContent = unit.name;
    var body = get('rule-dialog-body'); clear(body);
    body.appendChild(datacard(unit, null));
    get('rule-dialog-source').textContent = '';
    dialog.classList.add('datacard-dialog');
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  }

  function renderUnitRules(entry, unit, card) {
    var enhancement = ListRules.enhancement(entry.enhancementId);
    if (enhancement) {
      var chosen = node('section', 'unit-rules');
      chosen.appendChild(node('h5', '', 'Verbesserung: ' + enhancement.name));
      englishText(chosen, enhancement.restriction, 'muted');
      itemText(chosen, enhancement);
      englishText(chosen, enhancement.note, 'rule-note');
      card.appendChild(chosen);
    }
    var section = node('section', 'unit-rules');
    section.appendChild(node('h4', '', 'Datenblatt'));
    section.appendChild(datacard(unit, null));
    card.appendChild(section);
  }

  function restoreDetailFocus(pane, focusedId) {
    var focused = get(focusedId);
    focused.focus({ preventScroll: true });
    if (focusedId.indexOf('gear-') !== 0) return;
    var bounds = focused.getBoundingClientRect();
    if (window.matchMedia('(min-width: 1101px)').matches) {
      var paneBounds = pane.getBoundingClientRect();
      var top = paneBounds.top + pane.firstElementChild.offsetHeight + 16;
      if (bounds.top < top) pane.scrollTop += bounds.top - top;
      else if (bounds.bottom > paneBounds.bottom - 16) pane.scrollTop += bounds.bottom - paneBounds.bottom + 16;
    } else if (bounds.top < 100 || bounds.bottom > window.innerHeight) focused.scrollIntoView({ block: 'center' });
  }

  function renderDetail(summary) {
    var root = get('roster');
    var focusedId = document.activeElement && document.activeElement.id;
    var restoreFocus = root.contains(document.activeElement);
    var previousId = root.firstChild && root.firstChild.id;
    var pane = get('configuration-step');
    var scroll = pane.scrollTop;
    rememberEditors();
    clear(root);
    var entry = findEntry(activeEntryId);
    if (!entry) {
      var empty = node('div', 'empty');
      empty.appendChild(node('strong', '', 'Deine Liste ist noch leer.'));
      empty.appendChild(node('span', '', 'Füge links eine Einheit hinzu; ihre Details erscheinen hier.'));
      root.appendChild(empty);
      return;
    }
    var unit = findUnit(entry.unitId);
    var card = node('article', 'roster-card'); card.id = entry.id; card.tabIndex = -1;
    var heading = node('div', 'roster-heading');
    var title = node('div');
    title.appendChild(node('h4', '', entryLabel(entry)));
    title.appendChild(node('p', 'role-hint', unitHint(unit)));
    var cost = node('p'); cost.id = 'detail-cost'; title.appendChild(cost);
    heading.appendChild(title); card.appendChild(heading);
    var assignments = assignmentText(entry, summary);
    if (assignments) card.appendChild(node('p', 'entry-assignments', assignments));
    var fields = node('div', 'roster-fields');
    renderPoints(entry, fields, summary);
    renderModelCount(entry, unit, fields);
    renderEnhancement(entry, fields);
    renderAttachment(entry, fields, summary);
    renderKeywordChoices(entry, unit, fields);
    card.appendChild(fields);
    renderLoadouts(entry, unit, card, summary);
    renderUnitRules(entry, unit, card);
    root.appendChild(card);
    updateDetailPrice(summary);
    pane.scrollTop = previousId === entry.id ? scroll : 0;
    if (restoreFocus && previousId === entry.id && focusedId && get(focusedId)) restoreDetailFocus(pane, focusedId);
  }

  function updateDetailPrice(summary) {
    var entry = findEntry(activeEntryId);
    if (!entry || !get('detail-cost')) return;
    var price = summary.prices[entryPosition(entry)];
    get('detail-cost').textContent = entry.models + (entry.models === 1 ? ' Modell · ' : ' Modelle · ') + priceText(price);
  }

  // ---------- Prüfung & Export ----------

  function renderValidation(summary) {
    var checks = get('validation'); clear(checks);
    var errorsLabel = node('li', summary.errors.length ? 'error' : 'ok');
    errorsLabel.appendChild(node('strong', '', summary.errors.length ? 'Fehler: ' + summary.errors.length : 'Keine Fehler gefunden'));
    checks.appendChild(errorsLabel);
    summary.errors.forEach(function (message) { var item = node('li', 'error', message); item.lang = 'en'; checks.appendChild(item); });
    var warningsLabel = node('li');
    warningsLabel.appendChild(node('strong', '', 'Hinweise: ' + summary.warnings.length));
    checks.appendChild(warningsLabel);
    summary.warnings.forEach(function (message) { var item = node('li', '', message); item.lang = 'en'; checks.appendChild(item); });
  }

  function renderDisposition() {
    var select = get('force-disposition');
    var offered = ListRules.forceDispositions(state.detachments);
    clear(select);
    addOption(select, '', offered.length ? 'Force Disposition wählen' : 'Erst ein Detachment wählen');
    offered.forEach(function (name) { addOption(select, name, name); });
    if (state.forceDisposition && offered.indexOf(state.forceDisposition) === -1) {
      addOption(select, state.forceDisposition, 'UNGÜLTIG · ' + state.forceDisposition + ' (von keinem gewählten Detachment angeboten)');
    }
    select.value = state.forceDisposition || '';
    select.disabled = !offered.length && !state.forceDisposition;
  }

  function renderSummary(summary) {
    if (!faction()) return;
    renderDisposition();
    summary = summary || ListRules.rosterSummary(state);
    get('battle-summary').textContent = displayName() + ' · ' + factionName() + ' · ' + battleText();
    get('warlord-summary').textContent = warlordText();
    get('dp-total').textContent = dpText(summary);
    get('enhancement-total').textContent = enhancementText(summary);
    get('unit-count').textContent = state.entries.length + ' Einheiten';
    clear(get('points-total'));
    get('points-total').appendChild(document.createTextNode(summary.total.known + ' '));
    get('points-total').appendChild(node('small', '', '/ ' + state.budget + ' Pkt.'));
    get('points-note').textContent = summary.total.unknown ? 'Teilsumme · ' + summary.total.unknown + ' Einträge mit unbekannten Kosten.' : 'Inklusive Ausrüstung und Verbesserungen.';
    renderSelection(summary);
    updateDetailPrice(summary);
    var forces = get('selected-forces'); clear(forces);
    if (!state.detachments.length) forces.appendChild(node('li', '', 'Kein Detachment ausgewählt.'));
    faction().detachments.forEach(function (detachment) {
      if (state.detachments.indexOf(detachment.id) !== -1) forces.appendChild(node('li', '', forceText(detachment)));
    });
    if (state.detachments.length) forces.appendChild(node('li', '', 'Force Disposition: ' + (state.forceDisposition || 'nicht gewählt')));
    renderValidation(summary);
    updateDetachmentAvailability();
    renderTabStatus(summary);
  }

  function renderRoster() {
    if (!faction()) return;
    var cataloguePane = get('catalogue').parentNode;
    var catalogueScroll = cataloguePane.scrollTop;
    var windowScroll = window.pageYOffset;
    if (!findEntry(activeEntryId)) activeEntryId = state.entries.length ? state.entries[0].id : null;
    var summary = ListRules.rosterSummary(state);
    renderDetail(summary); renderWarlord(); renderSummary(summary); renderCatalogue();
    cataloguePane.scrollTop = catalogueScroll;
    if (window.pageYOffset !== windowScroll) window.scrollTo(window.pageXOffset, windowScroll);
  }

  var DATA_MARKER = '=== ARMEEWERKSTATT-DATEN (für den Import, bitte nicht verändern) ===';
  var MAX_IMPORT_BYTES = 2000000;
  var MAX_UNZIPPED_BYTES = 20000000;

  function exportList() {
    var text = PlaySheet.exportText(state) + '\r\n\r\n' + DATA_MARKER + '\r\n' + JSON.stringify(state) + '\r\n';
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var anchor = node('a'); anchor.href = url; anchor.download = slug(factionName()) + '-' + slug(displayName()) + '.txt';
    document.body.appendChild(anchor); anchor.click(); document.body.removeChild(anchor);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function exportTournament() {
    var blob = new Blob([PlaySheet.tournamentText(state)], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var anchor = node('a'); anchor.href = url; anchor.download = slug(factionName()) + '-' + slug(displayName()) + '-turnier.txt';
    document.body.appendChild(anchor); anchor.click(); document.body.removeChild(anchor);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  var CRC_TABLE = null;

  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        CRC_TABLE.push(c >>> 0);
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zipStored(name, data) {
    var nameBytes = new TextEncoder().encode(name);
    var crc = crc32(data);
    var local = new Uint8Array(30 + nameBytes.length + data.length);
    var central = new Uint8Array(46 + nameBytes.length);
    var end = new Uint8Array(22);
    function put(target, offset, value, size) {
      for (var i = 0; i < size; i++) target[offset + i] = (value >>> (8 * i)) & 0xff;
    }
    put(local, 0, 0x04034b50, 4); put(local, 4, 20, 2); put(local, 8, 0, 2);
    put(local, 14, crc, 4); put(local, 18, data.length, 4); put(local, 22, data.length, 4); put(local, 26, nameBytes.length, 2);
    local.set(nameBytes, 30); local.set(data, 30 + nameBytes.length);
    put(central, 0, 0x02014b50, 4); put(central, 4, 20, 2); put(central, 6, 20, 2); put(central, 10, 0, 2);
    put(central, 16, crc, 4); put(central, 20, data.length, 4); put(central, 24, data.length, 4); put(central, 28, nameBytes.length, 2);
    put(central, 42, 0, 4); central.set(nameBytes, 46);
    put(end, 0, 0x06054b50, 4); put(end, 8, 1, 2); put(end, 10, 1, 2); put(end, 12, central.length, 4); put(end, 16, local.length, 4);
    var result = new Uint8Array(local.length + central.length + end.length);
    result.set(local, 0); result.set(central, local.length); result.set(end, local.length + central.length);
    return result;
  }

  function exportRosz() {
    var base = slug(factionName()) + '-' + slug(displayName());
    var data = zipStored(base + '.ros', new TextEncoder().encode(PlaySheet.battleScribeXml(state)));
    var blob = new Blob([data], { type: 'application/zip' });
    var url = URL.createObjectURL(blob);
    var anchor = node('a'); anchor.href = url; anchor.download = base + '.rosz';
    document.body.appendChild(anchor); anchor.click(); document.body.removeChild(anchor);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    Array.prototype.forEach.call(document.querySelectorAll('.rosz-status'), function (element) {
      element.textContent = 'BattleScribe-Datei „' + base + '.rosz“ erstellt.';
    });
  }

  function tournamentStatus(message) {
    Array.prototype.forEach.call(document.querySelectorAll('.tournament-status'), function (element) { element.textContent = message; });
  }

  function copyFallback(text) {
    var area = node('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
    document.body.removeChild(area);
    if (ok) { tournamentStatus('Turnierliste in die Zwischenablage kopiert.'); return; }
    tournamentStatus('Automatisches Kopieren ist hier blockiert; Text im Fenster markieren und mit Strg+C kopieren.');
    var dialog = get('rule-dialog');
    dialog.classList.remove('datacard-dialog');
    get('rule-dialog-title').textContent = 'Turnierliste';
    var body = get('rule-dialog-body'); clear(body);
    var box = node('textarea', 'tournament-text');
    box.value = text;
    box.readOnly = true;
    box.rows = 24;
    body.appendChild(box);
    get('rule-dialog-source').textContent = '';
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    box.focus();
    box.select();
  }

  function copyTournament() {
    var text = PlaySheet.tournamentText(state);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { tournamentStatus('Turnierliste in die Zwischenablage kopiert.'); }, function () { copyFallback(text); });
    } else {
      copyFallback(text);
    }
  }

  function parseJson(source) {
    source = source.trim();
    if (source.charAt(0) !== '{') return null;
    try { return JSON.parse(source); } catch (error) { return null; }
  }

  function parseImport(text) {
    var source = String(text).replace(/^\uFEFF/, '');
    var index = source.lastIndexOf(DATA_MARKER);
    var value;
    if (index === -1) return parseJson(source);
    while (index !== -1) {
      value = parseJson(source.slice(index + DATA_MARKER.length));
      if (value) return value;
      index = index > 0 ? source.lastIndexOf(DATA_MARKER, index - 1) : -1;
    }
    return null;
  }

  function importStatus(message) {
    get('save-status').textContent = message;
    Array.prototype.forEach.call(document.querySelectorAll('.import-status'), function (element) { element.textContent = message; });
  }

  function applyImported(next, nextNotices, label) {
    state = next;
    notices = nextNotices;
    resetView();
    storageAvailable = true; storageIssue = ''; storedProtected = false;
    renderAll();
    save();
    importStatus((label ? label + ': ' : '') + 'Liste „' + displayName() + '“ (' + factionName() + ', ' + state.entries.length + ' Einheiten) importiert' +
      (notices.length ? '; ' + notices.length + ' Hinweis(e) siehe Schritt 1.' : '.'));
  }

  function confirmReplace() {
    if (state.entries.length || state.detachments.length) {
      return window.confirm('Aktuelle Liste durch die importierte Liste ersetzen? Zur Sicherung vorher exportieren.');
    }
    return !storedProtected ||
      window.confirm('Die gespeicherte Liste konnte nicht gelesen werden. Der Import überschreibt sie dauerhaft. Fortfahren?');
  }

  function importBusy() {
    if (!loading) return false;
    importStatus('Import nicht möglich: Fraktionsdaten werden noch geladen. Bitte kurz warten.');
    return true;
  }

  function importFailed(error) {
    ListRules.useFaction(state.factionId);
    importStatus('Import fehlgeschlagen: Die Datei konnte nicht verarbeitet werden' + (error && error.message ? ' (' + error.message + ')' : '') + '.');
  }

  function importForeign(tree, label) {
    if (importBusy()) return;
    var parsed = ListImport.parse(tree);
    var target = parsed ? ListImport.factionFor(parsed) : null;
    if (!parsed) { importStatus('Import fehlgeschlagen: Die ' + label + '-Datei enthält keine Armeeliste.'); return; }
    if (!target) {
      importStatus('Import fehlgeschlagen: Fraktion „' + (parsed.factionNames.join(', ') || 'unbekannt') + '“ ist in der Armeewerkstatt nicht verfügbar.');
      return;
    }
    if (!confirmReplace()) return;
    setLoading(true, 'Lade Fraktionsdaten …');
    loadFaction(target, function (ok) {
      setLoading(false);
      try {
        var built = ok ? ListImport.build(parsed, target) : null;
        if (!built) {
          ListRules.useFaction(state.factionId);
          importStatus(ok ? 'Import fehlgeschlagen: Die Liste konnte nicht übernommen werden.' : 'Import fehlgeschlagen: Fraktionsdaten konnten nicht geladen werden.');
          return;
        }
        applyImported(built.state, [{ code: 'import-source', source: label, generatedBy: parsed.generatedBy }].concat(built.notices), label);
      } catch (error) {
        importFailed(error);
      }
    });
  }

  // ---------- BattleScribe / NewRecruit ----------

  function xmlNode(element) {
    var result = {};
    var children = [];
    var textContent = '';
    var i;
    var j;
    var child;
    var grand;
    var all;
    var plural;
    for (i = 0; i < element.attributes.length; i++) {
      var attribute = element.attributes[i];
      result[attribute.name] = (attribute.name === 'number' || attribute.name === 'value') && attribute.value.trim() !== '' && isFinite(Number(attribute.value))
        ? Number(attribute.value) : attribute.value;
    }
    for (i = 0; i < element.childNodes.length; i++) {
      if (element.childNodes[i].nodeType === 1) children.push(element.childNodes[i]);
      else if (element.childNodes[i].nodeType === 3 || element.childNodes[i].nodeType === 4) textContent += element.childNodes[i].nodeValue;
    }
    if (textContent.trim()) result.$text = textContent.trim();
    for (i = 0; i < children.length; i++) {
      child = children[i];
      grand = [];
      for (j = 0; j < child.childNodes.length; j++) if (child.childNodes[j].nodeType === 1) grand.push(child.childNodes[j]);
      plural = child.localName;
      all = grand.length > 0;
      for (j = 0; j < grand.length; j++) {
        var name = grand[j].localName;
        if (!(plural === name + 's' || (/ies$/.test(plural) && /y$/.test(name) && plural.slice(0, -3) === name.slice(0, -1)))) all = false;
      }
      if (all) result[plural] = grand.map(xmlNode);
      else if (!grand.length && !child.attributes.length && /s$/.test(plural)) result[plural] = [];
      else result[plural] = xmlNode(child);
    }
    return result;
  }

  function rosToTree(xml) {
    var documentNode = new DOMParser().parseFromString(xml, 'application/xml');
    var root = documentNode.documentElement;
    if (!root || root.localName !== 'roster' || documentNode.getElementsByTagName('parsererror').length) return null;
    return { roster: xmlNode(root) };
  }

  function readUint(bytes, offset, size) {
    var value = 0;
    for (var i = size - 1; i >= 0; i--) value = value * 256 + bytes[offset + i];
    return value;
  }

  function inflate(data, done) {
    if (typeof DecompressionStream === 'undefined') { done(null); return; }
    try {
      var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      new Response(stream).arrayBuffer().then(function (buffer) { done(buffer.byteLength > MAX_UNZIPPED_BYTES ? null : new Uint8Array(buffer)); }, function () { done(null); });
    } catch (error) {
      done(null);
    }
  }

  function unzipFirst(bytes, done) {
    var end = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
      if (readUint(bytes, i, 4) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) { done(null); return; }
    var count = readUint(bytes, end + 10, 2);
    var offset = readUint(bytes, end + 16, 4);
    var chosen = null;
    for (var n = 0; n < count && offset + 46 <= bytes.length; n++) {
      if (readUint(bytes, offset, 4) !== 0x02014b50) break;
      var nameLength = readUint(bytes, offset + 28, 2);
      var entry = {
        method: readUint(bytes, offset + 10, 2),
        size: readUint(bytes, offset + 20, 4),
        unpacked: readUint(bytes, offset + 24, 4),
        local: readUint(bytes, offset + 42, 4),
        name: new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength))
      };
      if (!chosen || /\.ros$/i.test(entry.name)) chosen = entry;
      offset += 46 + nameLength + readUint(bytes, offset + 30, 2) + readUint(bytes, offset + 32, 2);
    }
    if (!chosen || chosen.unpacked > MAX_UNZIPPED_BYTES || readUint(bytes, chosen.local, 4) !== 0x04034b50) { done(null); return; }
    var start = chosen.local + 30 + readUint(bytes, chosen.local + 26, 2) + readUint(bytes, chosen.local + 28, 2);
    var data = bytes.subarray(start, start + chosen.size);
    if (chosen.method === 0) done(data);
    else if (chosen.method === 8) inflate(data, done);
    else done(null);
  }

  function importBytes(bytes) {
    if (bytes.length >= 4 && readUint(bytes, 0, 4) === 0x04034b50) {
      unzipFirst(bytes, function (inner) {
        importSafely(function () {
          if (!inner) { importStatus('Import fehlgeschlagen: Die .rosz-Datei konnte nicht entpackt werden. Bitte als .ros oder NewRecruit-JSON exportieren.'); return; }
          importText(new TextDecoder().decode(inner), 'BattleScribe');
        });
      });
      return;
    }
    importText(new TextDecoder().decode(bytes), null);
  }

  function importText(text, label) {
    if (importBusy()) return;
    var source = String(text).replace(/^\uFEFF/, '').trim();
    var tree;
    if (/^<\?xml|^<roster[\s>]/.test(source)) {
      tree = rosToTree(source);
      if (!tree) { importStatus('Import fehlgeschlagen: Die BattleScribe-Datei ist kein gültiges Roster.'); return; }
      importForeign(tree, label || 'BattleScribe');
      return;
    }
    var value = parseImport(source);
    if (value && (value.roster || value.forces)) { importForeign(value, 'NewRecruit'); return; }
    var target = value ? ListRules.storedFaction(value) : null;
    if (!value) { importStatus('Import fehlgeschlagen: In der Datei wurden keine Listendaten gefunden. Unterstützt: Armeewerkstatt-Export, BattleScribe (.ros/.rosz) und NewRecruit-JSON.'); return; }
    if (!target || !ListRules.factionInfo(target)) { importStatus('Import fehlgeschlagen: unbekannte Fraktion oder unbekanntes Format.'); return; }
    if (!confirmReplace()) return;
    setLoading(true, 'Lade Fraktionsdaten …');
    loadFaction(target, function (ok) {
      setLoading(false);
      try {
        if (!ok) {
          ListRules.useFaction(state.factionId);
          importStatus('Import fehlgeschlagen: Fraktionsdaten konnten nicht geladen werden.');
          return;
        }
        var normalized = ListRules.normalizeStored(value);
        if (!normalized) {
          ListRules.useFaction(state.factionId);
          importStatus('Import fehlgeschlagen: Die Listendaten sind ungültig oder beschädigt.');
          return;
        }
        applyImported(normalized.state, normalized.notices, null);
      } catch (error) {
        importFailed(error);
      }
    });
  }

  function importSafely(action) {
    try {
      action();
    } catch (error) {
      if (loading) setLoading(false);
      importFailed(error);
    }
  }

  function importFile(input) {
    var file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (importBusy()) return;
    if (file.size > MAX_IMPORT_BYTES) { importStatus('Import fehlgeschlagen: Die Datei ist zu groß.'); return; }
    var reader = new FileReader();
    reader.onload = function () { importSafely(function () { importBytes(new Uint8Array(reader.result)); }); };
    reader.onerror = function () { importStatus('Import fehlgeschlagen: Die Datei konnte nicht gelesen werden.'); };
    reader.readAsArrayBuffer(file);
  }

  // ---------- Detachments ----------

  function restrictionText(item) {
    var parts = [];
    if (item.datasheetGroups.length) parts.push('Nur: ' + item.datasheetGroups.map(function (group) { return unitName(group[0]); }).join(' / '));
    if (item.keywordGroups.length) {
      var groups = item.keywordGroups.filter(function (group) { return group.length; }).map(function (group) { return group.join(' + '); });
      if (groups.length) parts.push('Keywords: ' + groups.join(' oder '));
    }
    if (item.excluded.length) parts.push('nicht: ' + item.excluded.join(', '));
    if (item.nonCharacter) parts.push('auch ohne CHARACTER');
    if (item.epicHero) parts.push('auch für EPIC HERO');
    if (item.requiredWargear.length) parts.push('benötigt Ausrüstung');
    if (item.notWarlord) parts.push('Träger kann nicht Kriegsherr sein');
    return parts.join(' · ');
  }

  function enhancementNote(item) {
    var notes = [item.cost + ' Pkt.'];
    if (item.upgrade) notes.push('Aufwertung');
    if (item.maxTargets > 1) notes.push('bis zu ' + item.maxTargets + ' Kopien');
    if (!item.counts) notes.push('zählt nicht gegen das Verbesserungslimit');
    if (item.provisional) notes.push('Punkte vorläufig');
    var restriction = restrictionText(item);
    if (restriction) notes.push(restriction);
    return notes.join(' · ');
  }

  function stratagemNote(item) {
    var phases = item.phases.map(PlaySheet.phaseLabel).join(', ');
    var turn = item.turn === 'your-turn' ? 'eigener Zug' : item.turn === 'opponent-turn' ? 'gegnerischer Zug' : 'beide Züge';
    return item.cp + ' CP' + (phases ? ' · ' + phases : '') + ' · ' + turn;
  }

  function detachmentBlocker(detachment) {
    if (state.detachments.indexOf(detachment.id) !== -1) return '';
    var ids = state.detachments.concat([detachment.id]);
    var summary = ListRules.detachmentSummary(ids);
    var conflict = null;
    detachment.tags.forEach(function (tag) {
      faction().detachments.forEach(function (other) {
        if (!conflict && state.detachments.indexOf(other.id) !== -1 && other.tags.indexOf(tag) !== -1) conflict = { tag: tag, name: other.name };
      });
    });
    if (conflict) return 'Nicht kombinierbar mit ' + conflict.name + ' (beide ' + conflict.tag + ').';
    if (summary.errors.length) return 'Nicht wählbar: ' + summary.errors[0];
    var limit = ListRules.dpLimit(state.battleSize, ids, summary.dp);
    if (limit === null || summary.dp <= limit) return '';
    return 'Würde die DP-Grenze überschreiten (' + summary.dp + ' / ' + limit + ' DP).';
  }

  function updateDetachmentAvailability() {
    faction().detachments.forEach(function (detachment) {
      var input = get('detachment-' + detachment.id);
      var reason = get('detachment-reason-' + detachment.id);
      if (!input || !reason) return;
      var blocker = detachmentBlocker(detachment);
      input.disabled = !!blocker;
      reason.textContent = blocker;
      reason.hidden = !blocker;
      input.closest('.detachment').classList.toggle('blocked', !!blocker);
    });
  }

  function detachmentCard(detachment) {
    var card = node('article', 'detachment');
    var label = node('label');
    var input = node('input'); input.type = 'checkbox'; input.checked = state.detachments.indexOf(detachment.id) !== -1;
    input.id = 'detachment-' + detachment.id;
    input.addEventListener('change', function () {
      var index = state.detachments.indexOf(detachment.id);
      if (input.checked && index === -1) {
        if (detachmentBlocker(detachment)) { input.checked = false; updateDetachmentAvailability(); return; }
        state.detachments.push(detachment.id);
      }
      if (!input.checked && index !== -1) {
        state.detachments.splice(index, 1);
        state.entries.forEach(function (entry) { entry.keywords = ListRules.activeKeywords(findUnit(entry.unitId), entry, state.detachments); });
      }
      renderRoster(); save();
    });
    label.appendChild(input); label.appendChild(document.createTextNode(detachment.name + ' · ' + detachment.dp + ' DP'));
    card.appendChild(label);
    var reason = node('p', 'detachment-reason');
    reason.id = 'detachment-reason-' + detachment.id;
    reason.hidden = true;
    card.appendChild(reason);
    if (detachment.forceDispositions.length) card.appendChild(node('p', 'detachment-categories', detachment.forceDispositions.join(' / ')));
    var badges = node('div', 'badges');
    detachment.tags.forEach(function (tag) { badges.appendChild(node('span', 'badge', tag.toUpperCase())); });
    if (badges.children.length) card.appendChild(badges);
    var details = node('details');
    details.appendChild(node('summary', '', 'Details (EN)'));
    detachment.rules.forEach(function (rule) {
      var name = node('h4', '', rule.name); name.lang = 'en'; details.appendChild(name);
      itemText(details, rule);
    });
    var list = node('ul');
    detachment.enhancements.forEach(function (item) {
      var entry = node('li');
      var name = node('strong', '', item.name); name.lang = 'en'; entry.appendChild(name);
      entry.appendChild(node('small', '', ' ' + enhancementNote(item)));
      englishText(entry, item.restriction, 'muted');
      itemText(entry, item);
      englishText(entry, item.note, 'rule-note');
      list.appendChild(entry);
    });
    detachment.stratagems.forEach(function (item) {
      var entry = node('li');
      var name = node('strong', '', item.name); name.lang = 'en'; entry.appendChild(name);
      entry.appendChild(node('small', '', ' ' + stratagemNote(item)));
      itemText(entry, item);
      list.appendChild(entry);
    });
    details.appendChild(list);
    card.appendChild(details);
    return card;
  }

  function renderDetachments() {
    var root = get('detachments'); clear(root);
    faction().detachments.forEach(function (detachment) { root.appendChild(detachmentCard(detachment)); });
    updateDetachmentAvailability();
  }

  // ---------- Referenz ----------

  function renderCoreRules() {
    var root = get('core-rules'); clear(root);
    var rules = CORE_DATA.coreRules;
    if (!rules) return;
    get('core-rules-source').textContent = rules.source;
    rules.sections.forEach(function (section) {
      var details = node('details', 'core-section');
      var summary = node('summary', '', section.title); summary.lang = 'en';
      details.appendChild(summary);
      section.items.forEach(function (item) {
        var block = node('div', 'core-item');
        block.id = 'core-' + item.id;
        var head = node('div', 'rule-block-head');
        var title = node('h4', '', item.title); title.lang = 'en';
        head.appendChild(title);
        if (item.change) head.appendChild(node('span', 'badge change', 'Änderung 11. Edition'));
        block.appendChild(head);
        englishText(block, item.text);
        englishText(block, item.correction, 'rule-note');
        details.appendChild(block);
      });
      root.appendChild(details);
    });
  }

  function renderOfficialRules() {
    var root = get('official-rules'); clear(root);
    var rules = CORE_DATA.officialRules;
    if (!rules) return;
    get('official-rules-source').textContent = rules.source;
    rules.sections.forEach(function (section) {
      var details = node('details', 'core-section');
      var summary = node('summary', '', section.title); summary.lang = 'en';
      details.appendChild(summary);
      section.items.forEach(function (item) {
        var block = node('div', 'core-item');
        block.id = 'rule-' + item.id;
        var head = node('div', 'rule-block-head');
        var title = node('h4', '', item.title); title.lang = 'en';
        head.appendChild(title);
        head.appendChild(node('span', 'badge', item.ref));
        block.appendChild(head);
        englishText(block, item.text);
        details.appendChild(block);
      });
      root.appendChild(details);
    });
    var stratagems = node('details', 'core-section');
    var title = node('summary', '', 'Core Stratagems (' + (CORE_DATA.coreStratagems || []).length + ')'); title.lang = 'en';
    stratagems.appendChild(title);
    (CORE_DATA.coreStratagems || []).forEach(function (stratagem) {
      var block = node('div', 'core-item');
      var head = node('div', 'rule-block-head');
      var name = node('h4', '', stratagem.name); name.lang = 'en';
      head.appendChild(name);
      head.appendChild(node('span', 'badge', stratagem.cp + ' CP'));
      block.appendChild(head);
      englishText(block, stratagem.effect);
      stratagems.appendChild(block);
    });
    root.appendChild(stratagems);
  }

  function closeDialog(dialog) {
    if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  }

  function outsideDialog(dialog, event) {
    var box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  }

  function bindRuleDialog() {
    var dialog = get('rule-dialog');
    var pressedOutside = false;
    get('rule-dialog-close').addEventListener('click', function () { closeDialog(dialog); });
    dialog.addEventListener('mousedown', function (event) { pressedOutside = event.target === dialog && outsideDialog(dialog, event); });
    dialog.addEventListener('click', function (event) {
      var close = pressedOutside && event.target === dialog && outsideDialog(dialog, event);
      pressedOutside = false;
      if (close) closeDialog(dialog);
    });
  }

  function renderArmyRule() {
    var root = get('army-rule'); clear(root);
    var rules = faction().armyRules;
    get('faction-rule-title').textContent = rules.length ? 'Fraktionsregel: ' + rules.map(function (rule) { return rule.name; }).join(', ') : 'Fraktionsregel';
    if (!rules.length) root.appendChild(node('p', 'muted', 'Keine Fraktionsregel im Datensatz.'));
    rules.forEach(function (rule) {
      if (rules.length > 1) root.appendChild(node('h3', '', rule.name));
      if (rule.text) itemText(root, rule);
      else root.appendChild(node('p', 'muted', 'Kein Regeltext hinterlegt.'));
      rule.sections.forEach(function (section) {
        root.appendChild(node('h3', '', section.title));
        if (section.intro) root.appendChild(node('p', '', section.intro));
        var list = node('ul');
        section.items.forEach(function (text) { list.appendChild(node('li', '', text)); });
        root.appendChild(list);
        if (section.after) root.appendChild(node('p', '', section.after));
      });
    });
  }

  function tierText(tier, next) {
    var size = tier[1] !== null ? tier[0] + '–' + tier[1] : String(tier[0]);
    var copies = tier[3] === null ? '' : 'Kopie ' + tier[3] + (tier[4] === null ? '+' : tier[4] === tier[3] ? '' : '–' + tier[4]) + ' · ';
    return copies + size + (tier[0] === 1 && tier[1] === null ? ' Modell: ' : ' Modelle: ') + tier[2] + ' Pkt.';
  }

  function renderPricing() {
    var root = get('pricing-reference'); clear(root);
    var attachmentInfo = get('attachment-reference'); clear(attachmentInfo);
    var data = faction();
    get('pricing-count').textContent = data.units.length;
    data.units.forEach(function (unit) {
      var card = node('article', 'unit-card');
      card.appendChild(node('h3', '', unit.name));
      unit.points.forEach(function (tier) { card.appendChild(node('p', '', tierText(tier))); });
      unit.detachmentPoints.forEach(function (row) {
        var detachment = ListRules.findDetachment(row[0]);
        card.appendChild(node('p', '', (detachment ? detachment.name : row[0]) + ': ' + tierText(row.slice(1))));
      });
      unit.wargearCosts.forEach(function (cost) { card.appendChild(node('p', '', '+' + cost[1] + ' Pkt. je ' + ListRules.itemName(unit, cost[0]))); });
      if (unit.pointsProvisional) card.appendChild(node('p', 'muted', 'Punkte vorläufig.'));
      if (unit.attach) {
        var ids = unit.attach.ids.slice();
        unit.attach.groups.forEach(function (group) { group.ids.forEach(function (id) { if (ids.indexOf(id) === -1 && findUnit(id)) ids.push(id); }); });
        if (ids.length) card.appendChild(node('p', '', roleText(unit.attachmentRole) + ': ' + ids.map(unitName).join(', ') + (unit.attach.groups.length ? ' (teils bedingt)' : '')));
      }
      root.appendChild(card);
    });
    var leaders = data.units.filter(function (unit) { return unit.attachmentRole; }).length;
    attachmentInfo.appendChild(node('li', '', leaders + ' Einheiten mit Leader- oder Support-Rolle. Zuordnungen kommen aus dem Datensatz; bedingte Zuordnungen hängen von Armee und Detachment ab.'));
  }

  // ---------- Spielansicht ----------

  var activePhase = 'prebattle';
  var turnFilter = 'all';

  function badge(text, className) {
    return node('span', 'badge' + (className ? ' ' + className : ''), text);
  }

  function cheatItem(item) {
    var li = node('li', 'cheat-item');
    li.setAttribute('data-turn', item.turn);
    var head = node('div', 'cheat-head');
    var name = node('strong'); name.lang = 'en';
    name.appendChild(item.kind === 'core' ? ruleTerm(item.name) : document.createTextNode(item.name));
    head.appendChild(name);
    head.appendChild(badge(PlaySheet.KIND_LABELS[item.kind] + (item.cp !== null ? ' · ' + item.cp + ' CP' : ''), 'kind-' + item.kind));
    if (item.turn !== 'both') head.appendChild(badge(PlaySheet.TURN_LABELS[item.turn], 'turn-' + item.turn));
    li.appendChild(head);
    if (item.source) li.appendChild(node('p', 'cheat-source', item.source));
    if (item.targets) li.appendChild(node('p', 'cheat-targets', item.targets));
    if (item.text) ruleText(li, item.text, item.textLabel, 'cheat-text');
    else if (item.kind === 'core') li.appendChild(node('p', 'muted cheat-text', PlaySheet.glossaryEntry(item.name) ? 'Kernregel – Begriff anklicken für den Regeltext.' : 'Kernregel – Regeltext noch nicht in den Daten.'));
    return li;
  }

  function applyTurnFilter() {
    Array.prototype.forEach.call(document.querySelectorAll('#cheatsheet .cheat-item'), function (item) {
      var turn = item.getAttribute('data-turn');
      item.hidden = (turnFilter === 'own' && turn === 'opponent') || (turnFilter === 'opponent' && turn === 'own');
    });
    PlaySheet.PHASES.forEach(function (phase) {
      var panel = get('phase-' + phase.id);
      var phaseButton = get('phase-button-' + phase.id);
      if (!panel || !phaseButton) return;
      var visible = panel.querySelectorAll('.cheat-item:not([hidden])').length;
      panel.querySelector('.phase-empty').hidden = visible > 0;
      phaseButton.textContent = phase.label + ' (' + visible + ')';
    });
  }

  function showPhase(id) {
    activePhase = id;
    PlaySheet.PHASES.forEach(function (phase) {
      var panel = get('phase-' + phase.id);
      var phaseButton = get('phase-button-' + phase.id);
      if (panel) panel.hidden = phase.id !== id;
      if (phaseButton) phaseButton.setAttribute('aria-pressed', String(phase.id === id));
    });
  }

  function renderCheatsheet() {
    var phases = PlaySheet.cheatsheet(state);
    var nav = get('phase-nav'); clear(nav);
    var root = get('cheatsheet'); clear(root);
    phases.forEach(function (phase, index) {
      var phaseButton = button(phase.label, 'phase-button', function () { showPhase(phase.id); });
      phaseButton.id = 'phase-button-' + phase.id;
      nav.appendChild(phaseButton);
      var panel = node('section', 'phase-panel');
      panel.id = 'phase-' + phase.id;
      panel.appendChild(node('h3', '', phase.label));
      var list = node('ul', 'cheat-list');
      phase.items.forEach(function (item) { list.appendChild(cheatItem(item)); });
      panel.appendChild(list);
      panel.appendChild(node('p', 'muted phase-empty', 'Für diese Phase gibt es keine Einträge.'));
      var steps = node('div', 'phase-steps');
      if (index > 0) steps.appendChild(button('← ' + phases[index - 1].label, 'quiet', function () { showPhase(phases[index - 1].id); }));
      if (index < phases.length - 1) steps.appendChild(button(phases[index + 1].label + ' →', 'next-tab', function () { showPhase(phases[index + 1].id); }));
      panel.appendChild(steps);
      root.appendChild(panel);
    });
    showPhase(activePhase);
    applyTurnFilter();
  }

  function gameUnitCard(sheet, position, applicable) {
    var card = node('details', 'game-unit');
    var head = node('summary');
    head.appendChild(node('strong', '', position + '. ' + (sheet.unit ? sheet.unit.name : sheet.entry.unitId)));
    head.appendChild(node('span', 'game-unit-meta', ' · ' + sheet.modelCount + (sheet.modelCount === 1 ? ' Modell' : ' Modelle') + ' · ' + priceText(sheet.price) + (sheet.warlord ? ' · KRIEGSHERR' : '')));
    card.appendChild(head);
    var body = node('div', 'game-unit-body');
    var flags = PlaySheet.sheetFlags(sheet);
    if (flags.length) body.appendChild(node('p', 'entry-assignments', flags.join(' · ')));
    var loadout = node('ul', 'game-loadout');
    sheet.loadout.forEach(function (group) { loadout.appendChild(node('li', '', group.count + '× ' + group.role + ': ' + gearText(group.gear))); });
    body.appendChild(loadout);
    var profiles = PlaySheet.profileRows(sheet);
    if (profiles.length) profileTable(body, 'Profil', ['Modell'].concat(STATS), profiles);
    [['ranged', 'Fernkampfwaffen', 'BS'], ['melee', 'Nahkampfwaffen', 'WS']].forEach(function (kind) {
      var rows = PlaySheet.weaponRows(sheet, kind[0]).map(function (row) {
        return row.slice(0, 8).concat([row[8] === '-' ? [] : row[8].split(', ')]);
      });
      if (rows.length) profileTable(body, kind[1], ['Waffe', 'Anz.', 'Range', 'A', kind[2], 'S', 'AP', 'D', 'Abilities'], rows);
    });
    if (sheet.equipment.length) {
      body.appendChild(node('p', 'muted', 'Ausrüstung ohne Waffenprofil: ' + sheet.equipment.map(function (item) { return (item.count > 1 ? item.count + '× ' : '') + item.name; }).join(', ')));
    }
    if (sheet.abilities.length || sheet.enhancement) {
      body.appendChild(node('h5', '', 'Fähigkeiten (EN)'));
      var abilities = node('ul', 'game-abilities');
      abilities.lang = 'en';
      sheet.abilities.forEach(function (ability) {
        var item = node('li');
        item.appendChild(node('strong', '', ability.name));
        itemText(item, ability);
        abilities.appendChild(item);
      });
      if (sheet.enhancement) {
        var enhancement = node('li');
        var text = PlaySheet.enhancementText(sheet.enhancement);
        enhancement.appendChild(node('strong', '', 'Verbesserung ' + sheet.enhancement.name + (text ? ': ' : '')));
        if (text) enhancement.appendChild(document.createTextNode(text));
        abilities.appendChild(enhancement);
      }
      body.appendChild(abilities);
    }
    termLine(body, 'Sonderregeln: ', sheet.specialRules, ', ', 'muted');
    termLine(body, 'Keywords: ', sheet.keywords, ', ', 'keywords', true);
    applicableRules(body, applicable, false);
    card.appendChild(body);
    return card;
  }

  function applicableRules(container, applicable, datacardStyle) {
    if (!applicable || (!applicable.applies.length && !applicable.mentioned.length)) return;
    var section;
    if (datacardStyle) {
      section = cardSection(container, 'Passende Regeln');
      section.classList.add('applicable-rules');
    } else {
      section = node('section', 'applicable-rules');
      section.appendChild(node('h5', '', 'Passende Regeln'));
      container.appendChild(section);
    }
    if (applicable.applies.length) {
      var list = node('ul', 'applicable-list'); list.lang = 'en';
      applicable.applies.forEach(function (line) { list.appendChild(node('li', '', line)); });
      section.appendChild(list);
    }
    if (applicable.mentioned.length) {
      section.appendChild(node('p', 'muted applicable-note', 'Im Regeltext genannt (automatisch erkannt, Regeltext prüfen):'));
      var mentions = node('ul', 'applicable-list'); mentions.lang = 'en';
      applicable.mentioned.forEach(function (line) { mentions.appendChild(node('li', '', line)); });
      section.appendChild(mentions);
    }
  }

  function renderGameSummary(summary) {
    var root = get('game-summary'); clear(root);
    root.appendChild(node('h3', '', displayName() + ' · ' + factionName() + ' · ' + battleText()));
    root.appendChild(node('p', 'game-points', summary.total.known + ' / ' + state.budget + ' Pkt.' + (summary.total.unknown ? ' · ' + summary.total.unknown + ' Einträge mit unbekannten Kosten' : '')));
    var names = faction().detachments.filter(function (detachment) { return state.detachments.indexOf(detachment.id) !== -1; }).map(function (detachment) { return detachment.name; });
    root.appendChild(node('p', '', 'Detachments: ' + (names.length ? names.join(', ') : 'keine') + (state.forceDisposition ? ' · Force Disposition: ' + state.forceDisposition : '')));
    root.appendChild(node('p', '', warlordText()));
    var check = node('p', summary.errors.length ? 'game-errors' : 'game-ok');
    check.appendChild(document.createTextNode(summary.errors.length ? summary.errors.length + ' Fehler in der Listenprüfung' : 'Listenprüfung ohne Fehler'));
    var more = node('span', 'game-check-link', ' · ');
    var link = node('a', '', 'Details');
    link.href = '#review-step';
    more.appendChild(link);
    check.appendChild(more);
    root.appendChild(check);
  }

  function gameTerms() {
    var terms = PlaySheet.usedTerms(state);
    var card = node('details', 'game-unit game-terms');
    var head = node('summary');
    head.appendChild(node('strong', '', 'Begriffe in dieser Liste'));
    head.appendChild(node('span', 'game-unit-meta', ' · ' + terms.length + ' · Kurzreferenz Grundregeln, nicht offizieller Wortlaut'));
    card.appendChild(head);
    var body = node('div', 'game-unit-body');
    if (!terms.length) body.appendChild(node('p', 'muted', 'Keine erklärten Begriffe in dieser Liste.'));
    terms.forEach(function (entry) {
      var block = node('div', 'term-block');
      var title = node('h5'); title.appendChild(ruleTerm(entry.term)); block.appendChild(title);
      if (entry.note) englishText(block, entry.note, 'rule-note');
      entry.items.forEach(function (item) {
        var text = node('p'); text.lang = 'en';
        text.appendChild(node('strong', '', item.title + (item.change ? ' (11th-ed change)' : '') + ': '));
        text.appendChild(document.createTextNode(item.text + (item.list && item.list.length ? ' ' + item.list.join(', ') + '.' : '')));
        block.appendChild(text);
      });
      body.appendChild(block);
    });
    card.appendChild(body);
    return card;
  }

  var gameView = 'cards';

  // ---------- Schadensrechner ----------

  var DAMAGE_PRESETS = [
    { id: 'geq', label: 'Beispiel: leichte Infanterie (T3, 5+, W1) × 10', models: 10, t: 3, sv: 5, inv: null, w: 1, fnp: null },
    { id: 'meq', label: 'Beispiel: Space-Marine-Infanterie (T4, 3+, W2) × 5', models: 5, t: 4, sv: 3, inv: null, w: 2, fnp: null },
    { id: 'teq', label: 'Beispiel: Terminatoren (T5, 2+, 4++, W3) × 5', models: 5, t: 5, sv: 2, inv: 4, w: 3, fnp: null },
    { id: 'light-vehicle', label: 'Beispiel: leichtes Fahrzeug (T9, 3+, W10) × 1', models: 1, t: 9, sv: 3, inv: null, w: 10, fnp: null },
    { id: 'heavy-vehicle', label: 'Beispiel: schweres Fahrzeug (T12, 2+, W16) × 1', models: 1, t: 12, sv: 2, inv: null, w: 16, fnp: null },
    { id: 'monster', label: 'Beispiel: Monster (T10, 2+, 4++, W14) × 1', models: 1, t: 10, sv: 2, inv: 4, w: 14, fnp: null },
    { id: 'titanic', label: 'Beispiel: Titanic (T13, 2+, 5++, W24) × 1', models: 1, t: 13, sv: 2, inv: 5, w: 24, fnp: null }
  ];
  var MAX_DAMAGE_TARGETS = 4;
  var damageUnit = null;
  var damageRows = [];
  var damageTargets = [];

  function damageEntries() {
    return state.entries.filter(function (entry) { return !!findUnit(entry.unitId); });
  }

  function damagePresetList() {
    var summary = ListRules.rosterSummary(state);
    var list = DAMAGE_PRESETS.slice();
    damageEntries().forEach(function (entry) {
      var sheet = PlaySheet.entrySheet(state, entryPosition(entry), summary);
      var target = DamageCalc.profileTarget(sheet.profiles[0], sheet.modelCount);
      if (!target.t || !target.w) return;
      list.push({ id: 'entry:' + entry.id, label: 'Eigene Liste: ' + entryLabel(entry) + ' (T' + target.t + ', ' + (target.sv ? target.sv + '+' : '–') + (target.inv ? ', ' + target.inv + '++' : '') + ', W' + target.w + ') × ' + target.models,
        models: target.models, t: target.t, sv: target.sv, inv: target.inv, w: target.w, fnp: null });
    });
    return list;
  }

  function newTarget(presetId) {
    var preset = damagePresetList().filter(function (item) { return item.id === presetId; })[0] || DAMAGE_PRESETS[1];
    return { preset: preset.id, models: preset.models, t: preset.t, sv: preset.sv, inv: preset.inv, w: preset.w, fnp: preset.fnp, cover: false, anti: false, reduction: false };
  }

  function isPistol(profile) {
    return (profile.abilities || []).some(function (ability) { return /^(Pistol|Close-Quarters)$/i.test(ability); });
  }

  function bigModels(unit) {
    return unit.keywords.some(function (word) { return /^(Monster|Vehicle)$/i.test(word); });
  }

  function damageWeaponList(entry) {
    var sheet = PlaySheet.entrySheet(state, entryPosition(entry), ListRules.rosterSummary(state));
    return sheet.weapons.map(function (weapon) {
      return { id: weapon.id, name: weapon.name, type: weapon.type, count: weapon.count, profiles: weapon.profiles };
    });
  }

  function findWeapon(weapons, id) {
    return weapons.filter(function (weapon) { return weapon.id === id; })[0] || null;
  }

  function defaultRows(entry, mode) {
    var weapons = damageWeaponList(entry);
    var big = bigModels(findUnit(entry.unitId));
    var otherRanged = weapons.some(function (weapon) { return weapon.type === 'ranged' && !isPistol(weapon.profiles[0]); });
    return weapons.map(function (weapon) {
      var include = mode === 'ranged' ? weapon.type === 'ranged' && (big || !otherRanged || !isPistol(weapon.profiles[0])) : mode === 'melee' ? weapon.type === 'melee' : false;
      return { weaponId: weapon.id, profile: 0, count: weapon.count, target: include ? 0 : -1 };
    });
  }

  function usedElsewhere(row) {
    return damageRows.reduce(function (sum, other) { return other !== row && other.weaponId === row.weaponId ? sum + other.count : sum; }, 0);
  }

  function profileLine(weapon, profile) {
    return 'A ' + profile.a + ' · ' + (weapon.type === 'melee' ? 'WS ' : 'BS ') + profile.skill + ' · S ' + profile.s + ' · AP ' + profile.ap + ' · D ' + profile.d +
      (profile.range && weapon.type !== 'melee' ? ' · ' + profile.range : '') + ((profile.abilities || []).length ? ' · ' + profile.abilities.join(', ') : '');
  }

  function renderDamageWeapons() {
    var root = get('damage-weapons'); clear(root);
    var entry = findEntry(damageUnit);
    var weapons = entry ? damageWeaponList(entry) : [];
    if (!weapons.length) { root.appendChild(node('p', 'muted', 'Diese Einheit hat keine Waffe mit Profil.')); return; }
    var table = node('table', 'profile-table damage-weapon-table');
    var head = node('thead');
    var headRow = node('tr');
    ['Waffe', 'Profil', 'Anzahl', 'Ziel', ''].forEach(function (text) { var cell = node('th', '', text); cell.scope = 'col'; headRow.appendChild(cell); });
    head.appendChild(headRow); table.appendChild(head);
    var body = node('tbody');
    damageRows.forEach(function (row, index) {
      var weapon = findWeapon(weapons, row.weaponId);
      if (!weapon) return;
      var profile = weapon.profiles[row.profile] || weapon.profiles[0];
      var line = node('tr', row.target < 0 || !row.count ? 'is-idle' : '');
      var name = node('th');
      name.scope = 'row';
      name.lang = 'en';
      name.appendChild(node('span', 'damage-weapon-name', weapon.name));
      name.appendChild(node('small', 'muted damage-weapon-stats', (weapon.type === 'melee' ? 'Nahkampf · ' : 'Fernkampf · ') + profileLine(weapon, profile)));
      line.appendChild(name);
      var profileCell = node('td');
      if (weapon.profiles.length > 1) {
        var profileSelect = node('select'); profileSelect.id = 'damage-row-' + index + '-profile';
        profileSelect.setAttribute('aria-label', 'Profil ' + weapon.name);
        weapon.profiles.forEach(function (item, p) { addOption(profileSelect, String(p), item.name); });
        profileSelect.value = String(row.profile);
        profileSelect.addEventListener('change', function () { row.profile = Number(profileSelect.value); renderDamageWeapons(); calculateDamage(); });
        profileCell.appendChild(profileSelect);
      } else {
        profileCell.appendChild(node('span', 'muted', '–'));
      }
      line.appendChild(profileCell);
      var countCell = node('td');
      var count = node('input'); count.type = 'number'; count.min = '0'; count.step = '1'; count.id = 'damage-row-' + index + '-count';
      count.max = String(Math.max(0, weapon.count - usedElsewhere(row)));
      count.value = String(row.count);
      count.setAttribute('aria-label', 'Anzahl ' + weapon.name);
      count.addEventListener('change', function () {
        var value = Math.floor(Number(count.value));
        row.count = isFinite(value) ? Math.max(0, Math.min(weapon.count - usedElsewhere(row), value)) : 0;
        renderDamageWeapons(); calculateDamage();
      });
      countCell.appendChild(count);
      countCell.appendChild(node('small', 'muted', ' / ' + weapon.count));
      line.appendChild(countCell);
      var targetCell = node('td');
      var targetSelect = node('select'); targetSelect.id = 'damage-row-' + index + '-target';
      targetSelect.setAttribute('aria-label', 'Ziel für ' + weapon.name);
      addOption(targetSelect, '-1', 'nicht eingesetzt');
      damageTargets.forEach(function (target, t) { addOption(targetSelect, String(t), 'Ziel ' + (t + 1)); });
      targetSelect.value = String(row.target < damageTargets.length ? row.target : -1);
      targetSelect.addEventListener('change', function () { row.target = Number(targetSelect.value); renderDamageWeapons(); calculateDamage(); });
      targetCell.appendChild(targetSelect);
      line.appendChild(targetCell);
      var actions = node('td', 'damage-row-actions');
      if (weapon.count > 1 && row.count > 1) {
        actions.appendChild(button('Teilen', 'quiet', function () {
          var moved = Math.floor(row.count / 2);
          row.count -= moved;
          damageRows.splice(index + 1, 0, { weaponId: row.weaponId, profile: row.profile, count: moved, target: damageTargets.length > 1 ? (row.target + 1) % damageTargets.length : row.target });
          renderDamageWeapons(); calculateDamage();
        }));
      }
      if (damageRows.filter(function (other) { return other.weaponId === row.weaponId; }).length > 1) {
        var remove = button('✕', 'quiet', function () {
          var sibling = damageRows.filter(function (other) { return other !== row && other.weaponId === row.weaponId; })[0];
          if (sibling) sibling.count += row.count;
          damageRows.splice(index, 1);
          renderDamageWeapons(); calculateDamage();
        });
        remove.setAttribute('aria-label', 'Zeile ' + weapon.name + ' zusammenführen');
        actions.appendChild(remove);
      }
      line.appendChild(actions);
      body.appendChild(line);
    });
    table.appendChild(body);
    var region = node('div', 'profile-table-region');
    region.appendChild(table);
    root.appendChild(region);
    root.appendChild(node('p', 'muted damage-hint', '„Teilen“ verteilt eine Waffe auf mehrere Ziele oder Profile. Infanterie-Modelle nutzen entweder ihre Pistolen (Close-Quarters) oder ihre anderen Fernkampfwaffen; im Nahkampf kämpft jedes Modell mit einer Nahkampfwaffe.'));
  }

  function rollSelect(id, value, label) {
    var select = node('select'); select.id = id;
    select.setAttribute('aria-label', label);
    addOption(select, '', '–');
    [2, 3, 4, 5, 6].forEach(function (roll) { addOption(select, String(roll), roll + '+'); });
    select.value = value ? String(value) : '';
    return select;
  }

  function numberField(id, value, min, max) {
    var input = node('input'); input.id = id; input.type = 'number'; input.min = String(min); input.max = String(max); input.step = '1';
    input.value = value === null ? '' : String(value);
    return input;
  }

  function renderDamageTargets() {
    var root = get('damage-targets'); clear(root);
    var presets = damagePresetList();
    damageTargets.forEach(function (target, index) {
      var prefix = 'damage-t' + index + '-';
      var box = node('fieldset', 'damage-group damage-target');
      box.appendChild(node('legend', '', 'Ziel ' + (index + 1)));
      if (damageTargets.length > 1) {
        var remove = button('Ziel entfernen', 'quiet damage-target-remove', function () {
          damageTargets.splice(index, 1);
          damageRows.forEach(function (row) { if (row.target === index) row.target = -1; else if (row.target > index) row.target -= 1; });
          renderDamageTargets(); renderDamageWeapons(); calculateDamage();
        });
        box.appendChild(remove);
      }
      var presetLabel = node('label', '', 'Vorlage');
      var presetSelect = node('select'); presetSelect.id = prefix + 'preset';
      presets.forEach(function (preset) { addOption(presetSelect, preset.id, preset.label); });
      addOption(presetSelect, 'custom', 'Eigene Werte');
      presetSelect.value = presets.some(function (preset) { return preset.id === target.preset; }) ? target.preset : 'custom';
      presetSelect.addEventListener('change', function () {
        var keep = { cover: target.cover, anti: target.anti, reduction: target.reduction };
        if (presetSelect.value !== 'custom') damageTargets[index] = newTarget(presetSelect.value);
        else target.preset = 'custom';
        damageTargets[index].cover = keep.cover; damageTargets[index].anti = keep.anti; damageTargets[index].reduction = keep.reduction;
        renderDamageTargets(); calculateDamage();
      });
      presetLabel.appendChild(presetSelect);
      box.appendChild(presetLabel);
      var stats = node('div', 'damage-stats');
      [['models', 'Modelle', 1, 100], ['t', 'T', 1, 20], ['sv', 'SV'], ['inv', 'INV'], ['w', 'W', 1, 50], ['fnp', 'FNP']].forEach(function (field) {
        var label = node('label', '', field[1]);
        var control = field.length > 2 ? numberField(prefix + field[0], target[field[0]], field[2], field[3]) : rollSelect(prefix + field[0], target[field[0]], field[1]);
        control.addEventListener('change', function () {
          var value = control.value === '' ? null : Number(control.value);
          if (field.length > 2) value = value === null || !isFinite(value) ? null : Math.max(field[2], Math.min(field[3], Math.floor(value)));
          target[field[0]] = value;
          target.preset = 'custom';
          presetSelect.value = 'custom';
          calculateDamage();
        });
        label.appendChild(control);
        stats.appendChild(label);
      });
      box.appendChild(stats);
      [['cover', 'Ziel hat Deckung (BS −1, nur Fernkampf)'], ['anti', 'Ziel hat das Anti-Keyword der Waffen'], ['reduction', 'Ziel: Schaden −1']].forEach(function (toggle) {
        var label = node('label', 'toggle');
        var input = node('input'); input.type = 'checkbox'; input.id = prefix + toggle[0]; input.checked = !!target[toggle[0]];
        input.addEventListener('change', function () { target[toggle[0]] = input.checked; calculateDamage(); });
        label.appendChild(input);
        label.appendChild(document.createTextNode(' ' + toggle[1]));
        box.appendChild(label);
      });
      root.appendChild(box);
    });
    get('damage-add-target').disabled = damageTargets.length >= MAX_DAMAGE_TARGETS;
  }

  function renderDamage() {
    var unitSelect = get('damage-unit');
    var entries = damageEntries();
    clear(unitSelect);
    entries.forEach(function (entry) { addOption(unitSelect, entry.id, entryLabel(entry)); });
    if (!damageTargets.length) damageTargets.push(newTarget('meq'));
    if (!entries.length) {
      damageRows = [];
      clear(get('damage-weapons'));
      clear(get('damage-targets'));
      get('damage-result').textContent = 'Noch keine Einheiten in der Liste.';
      return;
    }
    var entry = findEntry(damageUnit);
    if (!entry || !findUnit(entry.unitId)) {
      damageUnit = entries[0].id;
      entry = entries[0];
      damageRows = defaultRows(entry, 'ranged');
    }
    var weapons = damageWeaponList(entry);
    damageRows = damageRows.filter(function (row) { return findWeapon(weapons, row.weaponId); });
    weapons.forEach(function (weapon) {
      if (!damageRows.some(function (row) { return row.weaponId === weapon.id; })) damageRows.push({ weaponId: weapon.id, profile: 0, count: weapon.count, target: -1 });
    });
    damageRows.forEach(function (row) {
      var weapon = findWeapon(weapons, row.weaponId);
      if (row.profile >= weapon.profiles.length) row.profile = 0;
      row.count = Math.max(0, Math.min(row.count, weapon.count - usedElsewhere(row)));
      if (row.target >= damageTargets.length) row.target = -1;
    });
    unitSelect.value = damageUnit;
    renderDamageWeapons();
    renderDamageTargets();
    calculateDamage();
  }

  function percent(value) {
    return Math.round(value * 100) + ' %';
  }

  function decimal(value) {
    return (Math.round(value * 10) / 10).toFixed(1).replace('.', ',');
  }

  function stepText(setup) {
    return (setup.abilities.torrent ? 'trifft automatisch (Torrent)' : 'trifft auf ' + setup.skill + '+' + (setup.hitMod ? ' (Mod ' + (setup.hitMod > 0 ? '+' : '') + setup.hitMod + ')' : '') + (setup.cover ? ', inkl. Deckung' : '') + (setup.critHit === 5 ? ', kritisch ab 5' : '')) +
      ', verwundet auf ' + setup.woundNeed + '+' + (setup.woundMod ? ' (Mod ' + (setup.woundMod > 0 ? '+' : '') + setup.woundMod + ')' : '') + (setup.critWound < 6 ? ', kritisch ab ' + setup.critWound + ' (Anti)' : '');
  }

  function bestOrder(list, target, options) {
    if (list.length < 2) return { list: list, result: DamageCalc.simulateGroup(list, target, options) };
    var byDamage = function (item) { return DamageCalc.diceMean(DamageCalc.parseDice(item.weapon.d)); };
    var best = null;
    [list.slice().sort(function (a, b) { return byDamage(b) - byDamage(a); }), list.slice().sort(function (a, b) { return byDamage(a) - byDamage(b); })].forEach(function (order) {
      var attempt = DamageCalc.simulateGroup(order, target, options);
      if (!best || (!attempt.error && (best.result.error || attempt.models > best.result.models + 0.005 ||
          (Math.abs(attempt.models - best.result.models) <= 0.005 && attempt.damage > best.result.damage)))) best = { list: order, result: attempt };
    });
    return best;
  }

  function resultTable(rows, className) {
    var table = node('table', 'profile-table damage-table' + (className ? ' ' + className : ''));
    var body = node('tbody');
    rows.forEach(function (row) {
      var line = node('tr');
      var head = node('th', '', row[0]); head.scope = 'row';
      line.appendChild(head);
      line.appendChild(node('td', '', row[1]));
      body.appendChild(line);
    });
    table.appendChild(body);
    return table;
  }

  function calculateDamage() {
    var root = get('damage-result'); clear(root);
    var entry = findEntry(damageUnit);
    if (!entry) return;
    var weapons = damageWeaponList(entry);
    var presets = damagePresetList();
    var common = {
      halfRange: get('damage-half').checked,
      stationary: get('damage-stationary').checked,
      charged: get('damage-charged').checked,
      lethalAuto: get('damage-lethal').checked,
      hitMod: Number(get('damage-hit-mod').value),
      woundMod: Number(get('damage-wound-mod').value),
      hitReroll: get('damage-hit-reroll').value,
      woundReroll: get('damage-wound-reroll').value,
      critHit: Number(get('damage-crit').value)
    };
    var anyAssigned = false;
    damageTargets.forEach(function (target, index) {
      var block = node('section', 'damage-target-result');
      var preset = presets.filter(function (item) { return item.id === target.preset; })[0];
      block.appendChild(node('h4', '', 'Ziel ' + (index + 1) + ': ' + (preset ? preset.label : 'eigene Werte (T' + (target.t || '?') + ', W' + (target.w || '?') + ') × ' + (target.models || '?'))));
      var list = [];
      damageRows.forEach(function (row) {
        var weapon = findWeapon(weapons, row.weaponId);
        if (!weapon || row.target !== index || row.count < 1) return;
        var profile = weapon.profiles[row.profile] || weapon.profiles[0];
        list.push({ count: row.count, weapon: { type: weapon.type, name: weapon.profiles.length > 1 ? weapon.name + ' – ' + profile.name : weapon.name,
          a: profile.a, skill: profile.skill, s: profile.s, ap: profile.ap, d: profile.d, abilities: profile.abilities || [] } });
      });
      if (!list.length) {
        block.appendChild(node('p', 'muted', 'Keine Waffen auf dieses Ziel eingeteilt.'));
        root.appendChild(block);
        return;
      }
      anyAssigned = true;
      var options = {};
      Object.keys(common).forEach(function (key) { options[key] = common[key]; });
      options.cover = target.cover;
      options.anti = target.anti;
      options.damageReduction = target.reduction;
      var unitTarget = { models: target.models, t: target.t, sv: target.sv, inv: target.inv, w: target.w, fnp: target.fnp };
      var best = bestOrder(list, unitTarget, options);
      var result = best.result;
      if (result.error) {
        block.appendChild(node('p', 'game-errors', result.error));
        root.appendChild(block);
        return;
      }
      block.appendChild(resultTable([
        ['Attacken', decimal(result.attacks)],
        ['Treffer', decimal(result.hits)],
        ['Wunden', decimal(result.wounds)],
        ['Nicht gerettete Wunden', decimal(result.unsaved)],
        ['Mortal Wounds (Devastating, nach FNP)', decimal(result.mortal)],
        ['Verursachter Schaden (ohne Überschuss)', decimal(result.damage)],
        ['Vernichtete Modelle', decimal(result.models) + ' von ' + target.models],
        ['Einheit vernichtet', percent(result.wiped)]
      ]));
      if (best.list.length > 1) {
        var split = node('table', 'profile-table damage-table damage-split');
        var splitHead = node('thead');
        var headRow = node('tr');
        ['Reihenfolge / Waffe', 'Anz.', 'Attacken', 'Schaden'].forEach(function (text) { var cell = node('th', '', text); cell.scope = 'col'; headRow.appendChild(cell); });
        splitHead.appendChild(headRow); split.appendChild(splitHead);
        var splitBody = node('tbody');
        result.perWeapon.forEach(function (item, position) {
          var row = node('tr');
          var name = node('th', '', (position + 1) + '. ' + item.name); name.scope = 'row'; name.lang = 'en';
          row.appendChild(name);
          row.appendChild(node('td', '', String(item.count)));
          row.appendChild(node('td', '', decimal(item.attacks)));
          row.appendChild(node('td', '', decimal(item.damage)));
          splitBody.appendChild(row);
        });
        split.appendChild(splitBody);
        block.appendChild(split);
      }
      if (target.models > 1) {
        var chances = [];
        for (var k = 1; k <= target.models; k++) if (result.atLeast[k] >= 0.005) chances.push('≥' + k + ': ' + percent(result.atLeast[k]));
        if (chances.length) block.appendChild(node('p', 'muted', 'Wahrscheinlichkeit, mindestens so viele Modelle zu vernichten: ' + chances.join(' · ')));
      }
      var notes = result.setups.map(function (setup, position) {
        return (best.list.length > 1 ? best.list[position].weapon.name + ': ' : '') + stepText(setup) + (setup.notes.length ? ' (' + setup.notes.join(' ') + ')' : '');
      });
      block.appendChild(node('p', 'muted', notes.join(' · ') + '.'));
      root.appendChild(block);
    });
    root.appendChild(node('p', 'muted', 'Durchschnitt aus ' + DamageCalc.ITERATIONS + ' simulierten Durchläufen je Ziel. ' + (anyAssigned ? 'Mehrere Waffen feuern nacheinander auf dasselbe Ziel, in der günstigeren Reihenfolge (Tabelle). ' : '') +
      'Schaden verfällt beim Tod eines Modells, Devastating Wounds treffen höchstens ein Modell je kritischer Wunde.'));
  }

  function bindDamage() {
    get('damage-iterations').textContent = String(DamageCalc.ITERATIONS);
    get('damage-unit').addEventListener('change', function () {
      damageUnit = get('damage-unit').value;
      var entry = findEntry(damageUnit);
      damageRows = entry ? defaultRows(entry, 'ranged') : [];
      renderDamage();
    });
    [['damage-all-ranged', 'ranged'], ['damage-all-melee', 'melee'], ['damage-none', 'none']].forEach(function (pair) {
      get(pair[0]).addEventListener('click', function () {
        var entry = findEntry(damageUnit);
        if (!entry) return;
        damageRows = defaultRows(entry, pair[1]);
        renderDamageWeapons(); calculateDamage();
      });
    });
    get('damage-add-target').addEventListener('click', function () {
      if (damageTargets.length >= MAX_DAMAGE_TARGETS) return;
      damageTargets.push(newTarget('meq'));
      renderDamageTargets(); renderDamageWeapons(); calculateDamage();
    });
    ['damage-half', 'damage-stationary', 'damage-charged', 'damage-lethal',
      'damage-hit-mod', 'damage-wound-mod', 'damage-hit-reroll', 'damage-wound-reroll', 'damage-crit'].forEach(function (id) {
      get(id).addEventListener('change', function () { calculateDamage(); });
    });
  }

  function renderGame() {
    var summary = ListRules.rosterSummary(state);
    renderGameSummary(summary);
    renderCheatsheet();
    renderDamage();
    var units = get('game-units'); clear(units);
    units.className = gameView === 'cards' ? 'datacard-grid' : '';
    get('game-expand').hidden = gameView === 'cards';
    get('game-collapse').hidden = gameView === 'cards';
    if (!state.entries.length) units.appendChild(node('p', 'muted', 'Noch keine Einheiten in der Liste.'));
    var applicable = PlaySheet.rulesByEntry(state);
    if (state.entries.length > 1 && applicable.general.length) {
      var general = node('p', 'game-general-rules');
      general.appendChild(node('strong', '', 'Für alle Einheiten: '));
      general.appendChild(document.createTextNode(applicable.general.join(', ')));
      units.appendChild(general);
    }
    state.entries.forEach(function (entry, index) {
      var sheet = PlaySheet.entrySheet(state, index, summary);
      units.appendChild(gameView === 'cards' && sheet.unit ? datacard(sheet.unit, sheet, applicable.units[index]) : gameUnitCard(sheet, index + 1, applicable.units[index]));
    });
    var terms = get('game-terms'); clear(terms);
    terms.appendChild(gameTerms());
  }

  function gameCards() {
    return document.querySelectorAll('#game-step details.game-unit');
  }

  function setAllUnitCards(open) {
    Array.prototype.forEach.call(gameCards(), function (card) { card.open = open; });
  }

  var printOpenState = null;

  function preparePrint() {
    var previous = Array.prototype.map.call(gameCards(), function (card) { return card.open; });
    renderGame();
    printOpenState = previous;
    setAllUnitCards(true);
  }

  var printTitle = null;

  function finishPrint() {
    if (printTitle !== null) { document.title = printTitle; printTitle = null; }
    if (!printOpenState) return;
    var cards = gameCards();
    Array.prototype.forEach.call(cards, function (card, index) { card.open = index < printOpenState.length ? printOpenState[index] : false; });
    printOpenState = null;
  }

  // ---------- Tabs ----------

  var TABS = ['list-settings', 'detachments-step', 'units-step', 'review-step', 'game-step', 'references'];
  var activeTab = TABS[0];

  function showTab(id, focusTab) {
    if (TABS.indexOf(id) === -1) id = TABS[0];
    activeTab = id;
    if (id === 'game-step' && faction()) renderGame();
    TABS.forEach(function (tabId) {
      var active = tabId === id;
      get(tabId).hidden = !active;
      var tab = get('tab-' + tabId);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    if (focusTab) get('tab-' + id).focus();
  }

  function openTab(id, focusTab) {
    showTab(id, focusTab);
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#' + activeTab);
    if (get(activeTab).getBoundingClientRect().top < 0) get(activeTab).scrollIntoView({ block: 'start' });
  }

  var REF_PANELS = ['ref-faction', 'ref-core', 'ref-playref', 'ref-sources'];
  var PLAYREF_PDF = 'referenz/cormorant-rules-reference.pdf';
  var playRefPage = 1;
  var playRefShownPage = 0;

  // Shows the bundled reference PDF in the "Spielreferenz" panel. The iframe is
  // created only when the panel is opened and recreated for a page jump, because
  // PDF viewers do not reliably react to a changed #page fragment.
  function renderPlayReference() {
    var viewer = get('playref-viewer');
    if (!viewer || get('ref-playref').hidden || playRefShownPage === playRefPage) return;
    clear(viewer);
    var frame = document.createElement('iframe');
    frame.title = 'Spielreferenz (PDF), Seite ' + playRefPage;
    frame.src = PLAYREF_PDF + '#page=' + playRefPage;
    viewer.appendChild(frame);
    get('playref-open').href = PLAYREF_PDF + '#page=' + playRefPage;
    playRefShownPage = playRefPage;
    Array.prototype.forEach.call(document.querySelectorAll('.playref-chapters [data-playref-page]'), function (button) {
      button.setAttribute('aria-pressed', String(Number(button.getAttribute('data-playref-page')) === playRefPage));
    });
  }

  function bindPlayReference() {
    document.addEventListener('click', function (event) {
      var trigger = event.target && event.target.closest ? event.target.closest('[data-playref-page]') : null;
      if (!trigger) return;
      playRefPage = Number(trigger.getAttribute('data-playref-page')) || 1;
      if (trigger.tagName === 'A') {
        // Open the panel directly instead of relying on hash navigation.
        event.preventDefault();
        openTab('references');
        showRefPanel('ref-playref');
        get('ref-playref').scrollIntoView({ block: 'start' });
      } else renderPlayReference();
    });
  }

  function showRefPanel(id, focusTab) {
    if (REF_PANELS.indexOf(id) === -1) id = REF_PANELS[0];
    REF_PANELS.forEach(function (panelId) {
      var active = panelId === id;
      get(panelId).hidden = !active;
      var tab = get(panelId.replace('ref-', 'ref-tab-'));
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    if (focusTab) get(id.replace('ref-', 'ref-tab-')).focus();
    if (id === 'ref-playref') renderPlayReference();
  }

  function bindRefTabs() {
    REF_PANELS.forEach(function (id, index) {
      var tab = get(id.replace('ref-', 'ref-tab-'));
      tab.addEventListener('click', function () { showRefPanel(id); });
      tab.addEventListener('keydown', function (event) {
        var next = null;
        if (event.key === 'ArrowRight') next = REF_PANELS[(index + 1) % REF_PANELS.length];
        else if (event.key === 'ArrowLeft') next = REF_PANELS[(index - 1 + REF_PANELS.length) % REF_PANELS.length];
        else if (event.key === 'Home') next = REF_PANELS[0];
        else if (event.key === 'End') next = REF_PANELS[REF_PANELS.length - 1];
        if (!next) return;
        event.preventDefault();
        showRefPanel(next, true);
      });
    });
  }

  function hashId() {
    if (location.hash.length <= 1) return '';
    try { return decodeURIComponent(location.hash.slice(1)); } catch (error) { return ''; }
  }

  function showHashTarget() {
    var id = hashId();
    var target = id ? get(id) : null;
    var panel = target && target.closest('[role="tabpanel"]:not(.ref-panel)');
    showTab(panel ? panel.id : TABS[0]);
    var refPanel = target && target.closest('.ref-panel');
    if (refPanel) showRefPanel(refPanel.id);
    var details = target && target.closest('details');
    if (details) details.open = true;
    if (target && target !== panel) target.scrollIntoView({ block: 'start' });
  }

  function bindTabs() {
    TABS.forEach(function (id, index) {
      var tab = get('tab-' + id);
      tab.addEventListener('click', function () { openTab(id); });
      tab.addEventListener('keydown', function (event) {
        var next = null;
        if (event.key === 'ArrowRight') next = TABS[(index + 1) % TABS.length];
        else if (event.key === 'ArrowLeft') next = TABS[(index - 1 + TABS.length) % TABS.length];
        else if (event.key === 'Home') next = TABS[0];
        else if (event.key === 'End') next = TABS[TABS.length - 1];
        if (!next) return;
        event.preventDefault();
        openTab(next, true);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.next-tab'), function (next) {
      next.addEventListener('click', function () { openTab(next.getAttribute('data-tab'), true); });
    });
    window.addEventListener('hashchange', showHashTarget);
    document.addEventListener('click', function (event) {
      var link = event.target && event.target.closest ? event.target.closest('a[href^="#"]') : null;
      if (!link || event.defaultPrevented || link.getAttribute('href') !== location.hash || location.hash.length <= 1) return;
      event.preventDefault();
      showHashTarget();
    });
  }

  function renderTabStatus(summary) {
    get('tab-status-detachments').textContent = summary.dp + (summary.dpLimit !== null ? '/' + summary.dpLimit : '') + ' DP';
    get('tab-status-units').textContent = String(state.entries.length);
    var status = get('tab-status-review');
    status.textContent = summary.total.known + '/' + state.budget + ' Pkt.' + (summary.errors.length ? ' · ' + summary.errors.length + ' Fehler' : ' · OK');
    status.className = 'tab-status' + (summary.errors.length ? ' has-errors' : ' is-ok');
  }

  // ---------- Farbschema ----------

  var THEMES = [
    { id: 'argent-shroud', name: 'Order of the Argent Shroud' },
    { id: 'martyred-lady', name: 'Order of Our Martyred Lady' },
    { id: 'bloody-rose', name: 'Order of the Bloody Rose' },
    { id: 'sacred-rose', name: 'Order of the Sacred Rose' },
    { id: 'valorous-heart', name: 'Order of the Valorous Heart' },
    { id: 'ebon-chalice', name: 'Order of the Ebon Chalice' }
  ];

  function findTheme(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return THEMES[0];
  }

  function applyTheme(id) {
    var theme = findTheme(id);
    document.documentElement.setAttribute('data-theme', theme.id);
    get('theme').value = theme.id;
    return theme.id;
  }

  function bindTheme() {
    var select = get('theme');
    THEMES.forEach(function (theme) { addOption(select, theme.id, theme.name.replace(/^Order of (the )?/, '')); });
    applyTheme(document.documentElement.getAttribute('data-theme'));
    select.addEventListener('change', function () {
      var id = applyTheme(select.value);
      try { localStorage.setItem(THEME_KEY, id); } catch (error) { return; }
    });
  }

  // ---------- Start ----------

  var ALLIANCES = ['Imperium', 'Chaos', 'Xenos'];

  function renderFactionPicker() {
    var select = get('faction');
    clear(select);
    ALLIANCES.forEach(function (alliance) {
      var group = node('optgroup');
      group.label = alliance;
      ListRules.factionIndex().forEach(function (info) {
        if (info.alliance !== alliance) return;
        var parent = info.parentId ? ListRules.factionInfo(info.parentId) : null;
        var option = node('option', '', info.name + (parent && parent.name ? ' (' + parent.name + ')' : ''));
        option.value = info.id;
        group.appendChild(option);
      });
      if (group.children.length) select.appendChild(group);
    });
    select.value = state.factionId;
  }

  var ART_FOLDER = 'bilder/';
  var PAGE_ART = {
    aeldari: { src: 'aeldari.jpg', position: 'center 30%', opacity: 0.38 },
    Chaos: { src: 'chaos.jpg', position: 'center 35%', opacity: 0.38 },
    fallback: { src: 'hive-city.jpg', position: 'center 45%', opacity: 0.6 }
  };

  function renderPageArt() {
    var image = get('page-art');
    var info = factionInfo();
    var art = PAGE_ART[state.factionId] || (info && PAGE_ART[info.alliance]) || PAGE_ART.fallback;
    var source = ART_FOLDER + art.src;
    image.parentNode.style.setProperty('--art-position', art.position);
    image.parentNode.style.setProperty('--art-opacity', String(art.opacity));
    if (image.getAttribute('data-source') === source) return;
    image.setAttribute('data-source', source);
    image.hidden = true;
    image.onload = function () { image.hidden = false; };
    image.onerror = function () { image.hidden = true; };
    image.src = source;
  }

  function renderFactionHeader() {
    var info = factionInfo();
    var data = faction();
    get('faction-eyebrow').textContent = (info ? info.alliance : '').toUpperCase() + ' / ' + factionName().toUpperCase();
    get('ref-tab-faction').firstChild.textContent = factionName() + ' ';
    get('faction-reference-intro').textContent = 'Regeln, die nur für die Fraktion ' + factionName() + ' gelten. Detachments mit Regeln, Verbesserungen und Stratagems findest du in Schritt 2.';
    var legends = data.units.filter(function (unit) { return unit.legends; }).length;
    get('legends-toggle').hidden = !legends;
    if (!legends) { showLegends = false; get('legends').checked = false; }
    get('faction-coverage').textContent = factionName() + ': ' + data.units.length + ' Datenblätter, ' + data.detachments.length + ' Detachments.';
    var textSource = (factionInfo() || {}).textSource;
    var coverage = get('text-coverage');
    clear(coverage);
    if (textSource) {
      coverage.appendChild(document.createTextNode('Für ' + factionName() + ' stehen englische Regeltexte aus '));
      var sourceLink = node('a', '', textSource.title);
      sourceLink.href = textSource.url;
      sourceLink.rel = 'noopener';
      coverage.appendChild(sourceLink);
      coverage.appendChild(document.createTextNode('. ' + textSource.note));
    } else {
      coverage.textContent = 'Für ' + factionName() + ' stehen automatisch aus 40kdc-data generierte englische Beschreibungen; sie sind als „generierte Beschreibung“ markiert und kein offizieller Wortlaut.';
    }
    document.title = factionName() + ' | Armeewerkstatt';
  }

  function renderSources() {
    var lib = FACTION_LIBRARY.dataset;
    get('dataset-label').textContent = lib.name + ' v' + lib.version + ' · ' + lib.edition + ' Edition · Stand ' + lib.effectiveDate + ' (' + lib.label + ')';
    get('faction-count').textContent = String(ListRules.factionIndex().length);
  }

  function renderSettings() {
    get('faction').value = state.factionId;
    get('list-name').value = state.name;
    get('battle-size').value = state.battleSize || 'custom';
    get('budget').value = state.budget;
    get('budget').readOnly = state.battleSize !== null;
  }

  function renderAll() {
    renderFactionHeader();
    renderPageArt();
    renderSettings();
    renderNotices();
    renderRoster();
    renderDetachments();
    renderPricing();
    renderArmyRule();
    if (activeTab === 'game-step') renderGame();
  }

  function bindControls() {
    get('faction').addEventListener('change', function () { changeFaction(get('faction').value); });
    get('force-disposition').addEventListener('change', function () { state.forceDisposition = get('force-disposition').value || null; renderSummary(); save(); });
    get('list-name').addEventListener('input', function () { state.name = get('list-name').value; renderSummary(); save(); });
    get('battle-size').addEventListener('change', function () {
      state.battleSize = get('battle-size').value === 'custom' ? null : get('battle-size').value;
      if (state.battleSize) state.budget = ListRules.battleSizes[state.battleSize].points;
      renderSettings(); renderRoster(); save();
    });
    get('budget').addEventListener('change', function () {
      if (state.battleSize !== null) { renderSettings(); return; }
      var value = Number(get('budget').value);
      if (!validInteger(value, 1, 100000)) { get('budget').value = state.budget; return; }
      state.budget = value; renderSummary(); save();
    });
    get('warlord').addEventListener('change', function () { state.warlordId = get('warlord').value || null; renderRoster(); save(); });
    get('search').addEventListener('input', function () { search = get('search').value.toLowerCase().trim(); renderCatalogue(); });
    get('role-filter').addEventListener('change', function () { roleFilter = get('role-filter').value; renderCatalogue(); });
    get('legends').addEventListener('change', function () { showLegends = get('legends').checked; renderCatalogue(); });
    function onAll(selector, handler) {
      Array.prototype.forEach.call(document.querySelectorAll(selector), function (element) { element.addEventListener('click', handler); });
    }
    function chooseImport() { get('import-file').click(); }
    function printList() {
      if (printTitle === null) printTitle = document.title;
      document.title = displayName() + ' — ' + factionName();
      window.print();
    }
    onAll('.list-export', exportList);
    onAll('.list-import', chooseImport);
    onAll('.list-print', printList);
    onAll('.tournament-export', exportTournament);
    onAll('.tournament-copy', copyTournament);
    onAll('.rosz-export', exportRosz);
    get('import-file').addEventListener('change', function () { importFile(get('import-file')); });
    get('import').addEventListener('click', chooseImport);
    window.addEventListener('beforeprint', preparePrint);
    window.addEventListener('afterprint', finishPrint);
    get('turn-filter').addEventListener('change', function () { turnFilter = get('turn-filter').value; applyTurnFilter(); });
    get('game-expand').addEventListener('click', function () { setAllUnitCards(true); });
    get('game-collapse').addEventListener('click', function () { setAllUnitCards(false); });
    get('game-view').addEventListener('change', function () { gameView = get('game-view').value; renderGame(); });
    get('new-list').addEventListener('click', function () {
      if (loading || !faction()) { get('save-status').textContent = 'Fraktionsdaten werden noch geladen …'; return; }
      if (!window.confirm('Gespeicherte Liste durch einen leeren Entwurf ersetzen? Zur Sicherung vorher exportieren.')) return;
      resetView();
      notices = [];
      state = ListRules.fresh(state.factionId); storageAvailable = true; storageIssue = ''; storedProtected = false;
      showLegends = false;
      get('legends').checked = false;
      renderAll(); save();
    });
  }

  function boot() {
    var stored = null;
    var target = DEFAULT_FACTION;
    var status = 'Neuer Entwurf · Änderungen werden in diesem Browser gespeichert';
    try {
      stored = readStored();
    } catch (error) {
      storageAvailable = false;
      storedProtected = true;
      storageIssue = 'Gespeicherte Liste ungültig oder nicht lesbar; Original bleibt unverändert. „Neue Liste“ ersetzt den Speicher.';
    }
    if (stored) {
      target = ListRules.storedFaction(stored.value);
      if (!target || !ListRules.factionInfo(target)) {
        storageAvailable = false;
        storedProtected = true;
        storageIssue = 'Gespeicherte Liste gehört zu einer unbekannten Fraktion; Original bleibt unverändert. „Neue Liste“ ersetzt den Speicher.';
        stored = null;
        target = DEFAULT_FACTION;
      }
    }
    state = ListRules.fresh(target);
    renderFactionPicker();
    setLoading(true, 'Lade Fraktionsdaten …');
    loadFaction(target, function (ok) {
      setLoading(false);
      if (!ok) {
        get('save-status').textContent = 'Fraktionsdaten konnten nicht geladen werden (' + target + ').';
        return;
      }
      if (stored) {
        var normalized = ListRules.normalizeStored(stored.value);
        if (normalized) {
          state = normalized.state;
          notices = normalized.notices;
          status = stored.legacy ? 'Liste aus der Vorversion übernommen; die nächste Änderung speichert im neuen Format.' : 'Gespeicherte Liste wiederhergestellt';
        } else {
          storageAvailable = false;
          storedProtected = true;
          storageIssue = 'Gespeicherte Liste ungültig oder nicht lesbar; Original bleibt unverändert. „Neue Liste“ ersetzt den Speicher.';
        }
      }
      renderAll();
      get('save-status').textContent = storageAvailable ? status : storageIssue;
      showHashTarget();
    });
  }

  renderRoleFilter();
  renderSources();
  bindControls();
  bindTheme();
  bindTabs();
  bindRuleDialog();
  bindDamage();
  bindRefTabs();
  bindPlayReference();
  renderCoreRules();
  renderOfficialRules();
  boot();
}());
