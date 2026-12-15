var DamageCalc = (function () {
  var ITERATIONS = 5000;

  function trim(value) {
    return String(value).replace(/^\s+|\s+$/g, '');
  }

  function parseDice(value) {
    var text = trim(value === null || typeof value === 'undefined' ? '' : value).toUpperCase().replace(/\s+/g, '');
    var match = /^(\d*)D(\d+)(?:\+(\d+))?$/.exec(text);
    if (match) return { dice: match[1] ? Number(match[1]) : 1, sides: Number(match[2]), plus: match[3] ? Number(match[3]) : 0 };
    if (/^\d+$/.test(text)) return { dice: 0, sides: 0, plus: Number(text) };
    return null;
  }

  function diceText(dice) {
    if (!dice) return '-';
    if (!dice.dice) return String(dice.plus);
    return (dice.dice > 1 ? dice.dice : '') + 'D' + dice.sides + (dice.plus ? '+' + dice.plus : '');
  }

  function diceMean(dice) {
    return dice ? dice.dice * (dice.sides + 1) / 2 + dice.plus : 0;
  }

  function parseRoll(value) {
    var match = /^(\d)\+$/.exec(trim(value === null || typeof value === 'undefined' ? '' : value));
    return match ? Number(match[1]) : null;
  }

  function parseNumber(value) {
    var match = /^-?\d+$/.exec(trim(value === null || typeof value === 'undefined' ? '' : value));
    return match ? Number(match[0]) : null;
  }

  function parseAbilities(list) {
    var result = { sustained: null, lethal: false, devastating: false, twin: false, torrent: false, anti: [], melta: null,
      rapid: null, blast: null, heavy: false, lance: false, ignoresCover: false, psychic: false, indirect: false };
    var text;
    var match;
    var i;
    for (i = 0; i < (list || []).length; i += 1) {
      text = trim(list[i]);
      if ((match = /^Sustained Hits\s+(\S+)$/i.exec(text))) result.sustained = parseDice(match[1]);
      else if (/^Lethal Hits$/i.test(text)) result.lethal = true;
      else if (/^Devastating Wounds$/i.test(text)) result.devastating = true;
      else if (/^Twin[- ]linked$/i.test(text)) result.twin = true;
      else if (/^Torrent$/i.test(text)) result.torrent = true;
      else if ((match = /^Anti-(.+?)\s+(\d)\+$/i.exec(text))) result.anti.push({ keyword: match[1], value: Number(match[2]) });
      else if ((match = /^Melta\s+(\S+)$/i.exec(text))) result.melta = parseDice(match[1]);
      else if ((match = /^Rapid Fire\s+(\S+)$/i.exec(text))) result.rapid = parseDice(match[1]);
      else if ((match = /^Blast(?:\s+(\d+))?$/i.exec(text))) result.blast = match[1] ? Number(match[1]) : 1;
      else if (/^Heavy$/i.test(text)) result.heavy = true;
      else if (/^Lance$/i.test(text)) result.lance = true;
      else if (/^Ignores Cover$/i.test(text)) result.ignoresCover = true;
      else if (/^Psychic$/i.test(text)) result.psychic = true;
      else if (/^Indirect Fire$/i.test(text)) result.indirect = true;
    }
    return result;
  }

  function woundTarget(strength, toughness) {
    if (strength >= toughness * 2) return 2;
    if (strength > toughness) return 3;
    if (strength === toughness) return 4;
    if (strength * 2 <= toughness) return 6;
    return 5;
  }

  function clamp(value) {
    return value > 1 ? 1 : value < -1 ? -1 : value;
  }

  function random(seed) {
    var state = seed || 20261202;
    return function () {
      state = (state * 16807) % 2147483647;
      return (state - 1) / 2147483646;
    };
  }

  function d6(rng) {
    return Math.floor(rng() * 6) + 1;
  }

  function roll(dice, rng) {
    var total;
    var i;
    if (!dice) return 0;
    total = dice.plus;
    for (i = 0; i < dice.dice; i += 1) total += Math.floor(rng() * dice.sides) + 1;
    return total;
  }

  function setup(weapon, target, options) {
    var abilities = parseAbilities(weapon.abilities);
    var ranged = weapon.type !== 'melee';
    var skill = parseRoll(weapon.skill);
    var strength = parseNumber(weapon.s);
    var ap = parseNumber(weapon.ap);
    var attacks = parseDice(weapon.a);
    var damage = parseDice(weapon.d);
    var critWound = 6;
    var hitMod = Number(options.hitMod) || 0;
    var cover = ranged && (options.cover || abilities.indirect) && !abilities.ignoresCover;
    var i;
    var notes = [];
    if (!attacks || !damage || strength === null) return { error: 'Waffenprofil unvollst\u00e4ndig (A, S oder D fehlt).' };
    if (!abilities.torrent && skill === null) return { error: 'Waffe hat keinen BS/WS-Wert.' };
    if (ap === null) ap = 0;
    if (abilities.heavy && ranged && options.stationary) hitMod += 1;
    if (abilities.psychic) {
      if (hitMod < 0) hitMod = 0;
      if (cover) notes.push('Psychic: Deckung ignoriert.');
      cover = false;
    }
    for (i = 0; i < abilities.anti.length; i += 1) {
      if (options.anti && abilities.anti[i].value < critWound) critWound = abilities.anti[i].value;
    }
    if (abilities.lance && options.charged) notes.push('Lance: +1 auf den Verwundungswurf.');
    return {
      abilities: abilities,
      ranged: ranged,
      skill: skill === null ? null : skill + (cover ? 1 : 0),
      strength: strength,
      ap: ap,
      attacks: attacks,
      damage: damage,
      hitMod: clamp(hitMod),
      woundMod: clamp((Number(options.woundMod) || 0) + (abilities.lance && options.charged ? 1 : 0)),
      woundNeed: woundTarget(strength, target.t),
      critHit: options.critHit === 5 ? 5 : 6,
      critWound: critWound,
      hitReroll: abilities.indirect ? 'none' : options.hitReroll || 'none',
      woundReroll: abilities.twin ? 'failed' : options.woundReroll || 'none',
      indirectFloor: abilities.indirect ? (options.stationary ? 4 : 6) : 1,
      cover: cover,
      notes: notes
    };
  }

  function hitRoll(s, rng) {
    function once() {
      var r = d6(rng);
      var crit = r >= s.critHit && r >= s.indirectFloor;
      var success = r !== 1 && r >= s.indirectFloor && (crit || r + s.hitMod >= s.skill);
      return { r: r, success: success, crit: crit };
    }
    var result = once();
    if (!result.success && (s.hitReroll === 'failed' || (s.hitReroll === 'ones' && result.r === 1))) result = once();
    return result;
  }

  function woundRoll(s, rng) {
    function once() {
      var r = d6(rng);
      var crit = r >= s.critWound;
      var success = r !== 1 && (crit || r + s.woundMod >= s.woundNeed);
      return { r: r, success: success, crit: crit };
    }
    var result = once();
    if (!result.success && (s.woundReroll === 'failed' || (s.woundReroll === 'ones' && result.r === 1))) result = once();
    return result;
  }

  function saved(s, target, rng) {
    var r = d6(rng);
    if (r === 1) return false;
    if (target.inv !== null && r >= target.inv) return true;
    return target.sv !== null && r + s.ap >= target.sv;
  }

  function damageRoll(s, target, options, rng, mortal) {
    var value = roll(s.damage, rng) + (s.abilities.melta && options.halfRange ? roll(s.abilities.melta, rng) : 0);
    var lost = 0;
    var i;
    if (!mortal && options.damageReduction && value > 1) value -= 1;
    if (target.fnp === null) return value;
    for (i = 0; i < value; i += 1) if (d6(rng) < target.fnp) lost += 1;
    return lost;
  }

  function simulate(weapon, target, options) {
    return simulateGroup([{ weapon: weapon, count: options.count }], target, options);
  }

  function setupInfo(s) {
    return {
      skill: s.skill,
      hitMod: s.hitMod,
      woundNeed: s.woundNeed,
      woundMod: s.woundMod,
      critHit: s.critHit,
      critWound: s.critWound,
      cover: s.cover,
      abilities: s.abilities,
      notes: s.notes,
      attacks: diceText(s.attacks),
      damage: diceText(s.damage)
    };
  }

  function simulateGroup(list, target, options) {
    var setups = [];
    var rng = random(options.seed);
    var iterations = options.iterations || ITERATIONS;
    var models;
    var totals = { attacks: 0, hits: 0, wounds: 0, unsaved: 0, mortal: 0, damage: 0, models: 0, wiped: 0 };
    var perWeapon = [];
    var killed = [];
    var health;
    var current;
    var attacks;
    var count;
    var hit;
    var wound;
    var hitsToWound;
    var autoWounds;
    var normal;
    var packets;
    var dealt;
    var amount;
    var dead;
    var s;
    var n;
    var g;
    var a;
    var h;
    var k;
    var p;
    if (!target || !target.t || !target.w) return { error: 'Zielprofil unvollst\u00e4ndig (T und W n\u00f6tig).' };
    if (!list || !list.length) return { error: 'Keine Waffe ausgew\u00e4hlt.' };
    models = Math.max(1, Number(target.models) || 1);
    for (g = 0; g < list.length; g += 1) {
      s = setup(list[g].weapon, target, options);
      if (s.error) return { error: (list[g].weapon.name ? list[g].weapon.name + ': ' : '') + s.error };
      s.count = Math.max(1, Number(list[g].count) || 1);
      setups.push(s);
      perWeapon.push({ name: list[g].weapon.name || '', count: s.count, attacks: 0, damage: 0 });
    }
    for (k = 0; k <= models; k += 1) killed.push(0);
    for (n = 0; n < iterations; n += 1) {
      health = [];
      for (k = 0; k < models; k += 1) health.push(target.w);
      current = 0;
      dealt = 0;
      dead = 0;
      for (g = 0; g < setups.length; g += 1) {
        s = setups[g];
        count = s.count;
        attacks = 0;
        amount = dealt;
        for (a = 0; a < count; a += 1) {
          attacks += roll(s.attacks, rng);
          if (s.abilities.blast) attacks += Math.floor(models / 5) * s.abilities.blast;
          if (s.abilities.rapid && options.halfRange) attacks += roll(s.abilities.rapid, rng);
        }
        hitsToWound = 0;
        autoWounds = 0;
        for (a = 0; a < attacks; a += 1) {
          if (s.abilities.torrent) {
            hitsToWound += 1;
            continue;
          }
          hit = hitRoll(s, rng);
          if (!hit.success) continue;
          if (hit.crit && s.abilities.sustained) hitsToWound += roll(s.abilities.sustained, rng);
          if (hit.crit && s.abilities.lethal && options.lethalAuto !== false) autoWounds += 1;
          else hitsToWound += 1;
        }
        normal = autoWounds;
        packets = [];
        for (h = 0; h < hitsToWound; h += 1) {
          wound = woundRoll(s, rng);
          if (!wound.success) continue;
          if (wound.crit && s.abilities.devastating) packets.push(damageRoll(s, target, options, rng, true));
          else normal += 1;
        }
        totals.attacks += attacks;
        perWeapon[g].attacks += attacks;
        totals.hits += hitsToWound + autoWounds;
        totals.wounds += normal + packets.length;
        for (h = 0; h < normal && current < models; h += 1) {
          if (saved(s, target, rng)) continue;
          totals.unsaved += 1;
          p = Math.min(damageRoll(s, target, options, rng), health[current]);
          health[current] -= p;
          dealt += p;
          if (health[current] <= 0) {
            dead += 1;
            current += 1;
          }
        }
        for (p = 0; p < packets.length; p += 1) totals.mortal += packets[p];
        for (p = 0; p < packets.length && current < models; p += 1) {
          k = Math.min(packets[p], health[current]);
          health[current] -= k;
          dealt += k;
          if (health[current] <= 0) {
            dead += 1;
            current += 1;
          }
        }
        perWeapon[g].damage += dealt - amount;
      }
      totals.damage += dealt;
      totals.models += dead;
      if (dead >= models) totals.wiped += 1;
      killed[dead] += 1;
    }
    for (k = models - 1; k >= 0; k -= 1) killed[k] += killed[k + 1];
    for (k = 0; k <= models; k += 1) killed[k] = killed[k] / iterations;
    for (g = 0; g < perWeapon.length; g += 1) {
      perWeapon[g].attacks = perWeapon[g].attacks / iterations;
      perWeapon[g].damage = perWeapon[g].damage / iterations;
    }
    return {
      iterations: iterations,
      attacks: totals.attacks / iterations,
      hits: totals.hits / iterations,
      wounds: totals.wounds / iterations,
      unsaved: totals.unsaved / iterations,
      mortal: totals.mortal / iterations,
      damage: totals.damage / iterations,
      models: totals.models / iterations,
      wiped: totals.wiped / iterations,
      atLeast: killed,
      perWeapon: perWeapon,
      setup: setupInfo(setups[0]),
      setups: (function () {
        var infos = [];
        var i;
        for (i = 0; i < setups.length; i += 1) infos.push(setupInfo(setups[i]));
        return infos;
      }())
    };
  }

  function profileTarget(profile, models) {
    var stats = profile && profile.stats ? profile.stats : {};
    return {
      models: models || 1,
      t: parseNumber(stats.T),
      sv: parseRoll(stats.SV),
      inv: parseRoll(stats.INV),
      w: parseNumber(stats.W),
      fnp: null
    };
  }

  return {
    ITERATIONS: ITERATIONS,
    parseDice: parseDice,
    diceMean: diceMean,
    parseRoll: parseRoll,
    parseAbilities: parseAbilities,
    woundTarget: woundTarget,
    simulate: simulate,
    simulateGroup: simulateGroup,
    profileTarget: profileTarget
  };
}());
