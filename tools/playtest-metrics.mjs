import {BOSS_TURNS} from '../campaign-map.mjs';
import {characters} from '../content.mjs';
import {variant} from './playtest-variant.mjs';

export const metricsSchema = 2;
export const metricsDriver = 'direct-cli';
const cardSnapshot = ({id, key, up}) => ({id, key, up});
const expansionCards = new Set([
  'bellows-guard','furnace-pin','raking-cut','sure-footing','close-the-gap','true-edge','coil-clamp','quench-plate',
  'crimp-and-draw','calibrated-grip','temper-cycle','ground-lance','calibration-press','guardbreak-forge',
  'iron-shelter','furnace-relay','sidewall','rivet-jab','anvil-feint','backstep','tension-bar','return-spring',
  'heat-shield','chisel-burst','weight-shift','sledge-barrage','forged-mantle','pressure-release',
  'locksmiths-brace','piston-engine','redline',
]);
const sixPayoffs = new Set(['furnace-pin','temper-cycle','chisel-burst','anvil-drop','furnace-guard','hammer','layered-plate',
  'loaded-forge','scissors','sundering-strike','tempered-edge','whirlwind']);
const snapshot = game => ({
  act:game.act, mapTurn:game.map.turn, hp:game.hp, maxHp:game.maxHp, gold:game.gold,
  deck:game.deck.map(cardSnapshot), relics:[...game.relics],
});

// Array identity tracks the lifetime of each offer. The engine replaces the
// array on a draft reroll and reuses cached event options when reopened.
export class OfferMetrics {
  #seenOffers = new WeakMap();
  #seenCasts = new Set();
  #eventOffers = new Set();
  #battleEffects = new WeakMap();
  offers = [];
  firstPlays = [];
  cardEffects = [];

  #effects(battle) {
    let effects = this.#battleEffects.get(battle);
    if (!effects) {
      effects = {turn:battle.turn, blockSources:new Set(), convertedDice:new Map()};
      this.#battleEffects.set(battle,effects);
    }
    if (effects.turn !== battle.turn) {
      effects.turn = battle.turn;
      effects.blockSources.clear();
    }
    return effects;
  }

  gainedBlock(game,key) {
    this.#effects(game.battle).blockSources.add(key);
  }

  resolvedCard(game,hand,activation,fight,step) {
    const {key} = hand;
    const {battle} = game;
    const record = {key, up:!!activation.up, step, act:fight.act, mapTurn:fight.mapTurn,
      encounter:fight.encounter, battleTurn:battle.turn};
    const effects = this.#effects(battle);
    if (key === 'hot-rivet') effects.convertedDice.set(activation.input.id,key);
    else if (key === 'locksmiths-brace') effects.convertedDice.set(activation.secondInput.id,key);
    else if (key === 'set-stance') {
      record.bonus = activation.stanceBonus;
      record.enablers = [...effects.blockSources];
    } else if (key === 'wide-arc') record.targets = battle.enemies.filter(enemy => enemy.hp > 0).length;
    else if (key === 'signal-hammer') record.bonus = battle.countdownsCompleted > 0;
    else if (key === 'second-spark' || key === 'salvage-guard') record.rerollsUsed = battle.rerollsUsed ?? 0;
    else if (key === 'clockwork-clamp') {
      const project = battle.rerollsUsed > 0 && game.closestCountdown();
      record.project = project ? {card:project.card.key, remaining:project.remaining} : null;
    } else if (['shield-hook','forge-tongs','counterweight'].includes(key)) record.blockSpent = activation.spentBlock ?? 0;
    else if (key === 'follow-through') record.bonus = !!battle.usedSix;
    else if (!['fuse-strike','workbench','hilt-check','safe-roll','pressure-bell','catch-tray','riposte'].includes(key) &&
        !sixPayoffs.has(key) && !expansionCards.has(key)) return;
    if (sixPayoffs.has(key)) {
      const sixes = hand.sockets.flat().filter(die => die.value === 6);
      record.sixes = sixes.length;
      record.conversionSources = sixes.map(die => effects.convertedDice.get(die.id)).filter(Boolean);
      record.fromHotRivet = record.conversionSources.includes('hot-rivet');
    }
    this.cardEffects.push(record);
    if (expansionCards.has(key) || key === 'whirlwind') {
      record.faces = hand.sockets.flat().map(die => die.value);
      record.blockSpent = activation.spentBlock ?? 0;
      record.tempStrengthGranted = 0;
      record.strengthGranted = 0;
      record.hits = 0;
      record.targetHpLost = 0;
      record.countdownPips = 0;
      record.countdownsCompleted = 0;
      return record;
    }
  }

  expansionTrigger(game,key,step,effect) {
    this.cardEffects.push({key,trigger:true,step,act:game.act,mapTurn:game.map.turn,
      encounter:game.battle.encounter,battleTurn:game.battle.turn,...effect});
  }

  workbenchChoice(game,discarded,drawn,step) {
    this.cardEffects.push({key:'workbench',choice:discarded ? 'discard' : 'skip',discarded,drawn,step,
      act:game.act,mapTurn:game.map.turn,encounter:game.battle.encounter,battleTurn:game.battle.turn});
  }

  retaliation(game,attacker,step) {
    this.cardEffects.push({key:'riposte',trigger:true,attacker,baseDamage:game.battle.powers.riposte,
      blockLeft:game.battle.block,step,
      act:game.act,mapTurn:game.map.turn,encounter:game.battle.encounter,battleTurn:game.battle.turn});
  }

  #offer(game, source, identity, options) {
    if (!options.length) return;
    let offer = this.#seenOffers.get(identity);
    if (!offer) {
      offer = {id:this.offers.length + 1, source, ...snapshot(game), options, choices:[]};
      this.#seenOffers.set(identity, offer);
      this.offers.push(offer);
      if (source === 'event') this.#eventOffers.add(offer);
    }
    return offer;
  }

  observe(game, step) {
    if (game.phase === 'reward') {
      const source = game.battle.kind === 'boss' ? 'boss' : 'combat';
      this.#offer(game, source, game.rewardCards, game.rewardCards.map(key => ({key})));
      const draft = game.levelUpReward;
      if (draft?.options) this.#offer(game, 'draft', draft.options, draft.options.map(key => ({key})));
    }
    if (game.phase === 'shop') {
      const options = game.shop.options.filter(item => item.kind === 'card').map(item => ({
        key:item.key, price:item.price, eligible:game.canShop(item.key),
      }));
      const offer = this.#offer(game, 'shop', game.shop.options, options);
      // Gold changes can unlock another option, even within the same visit.
      if (offer) for (const option of offer.options) {
        option.eligible ||= options.some(current => current.key === option.key && current.eligible);
      }
    }
    if (game.phase === 'choice' && game.choice.origin === 'event' && game.choice.mode === 'new') {
      const {options, cost, up} = game.choice;
      this.#offer(game, 'event', options, options.map(key => ({key, hpCost:cost, up})));
    } else if (game.phase !== 'event' && !(game.phase === 'choice' && game.choice.origin === 'event') &&
        this.#eventOffers.size) {
      for (const offer of this.#eventOffers) {
        if (!offer.choices.some(choice => choice.action === 'take')) offer.choices.push({action:'pass', step});
      }
      this.#eventOffers.clear();
    }
  }

  prepareChoice(game, [action, key], step) {
    let identity;
    let decision;
    if (action === 'reward' || (action === 'leave-rewards' && !game.rewardCard)) {
      identity = game.rewardCards;
      decision = action === 'reward' ? 'take' : 'pass';
    } else if (['take-level-up', 'skip-level-up', 'reroll-level-up', 'banish-level-up'].includes(action)) {
      identity = game.levelUpReward?.options;
      decision = action === 'banish-level-up' ? 'ban' : action.split('-')[0];
    } else if (action === 'shop' || action === 'leave-shop') {
      identity = game.shop.options;
      if (action === 'leave-shop') decision = 'leave';
      else if (identity.some(item => item.kind === 'card' && item.key === key)) decision = 'take';
    } else if (game.phase === 'choice' && game.choice.mode === 'new') {
      identity = game.choice.options;
      if (action === 'choose-key') decision = 'take';
      if (action === 'cancel-choice') decision = 'cancel';
    }
    const offer = this.#seenOffers.get(identity);
    if (offer && decision) {
      const choice = {action:decision, key, step, hp:game.hp, gold:game.gold};
      return () => offer.choices.push(choice);
    }
  }

  cardPlayed(card, fight, battleTurn, step) {
    if (this.#seenCasts.has(card.id)) return;
    this.#seenCasts.add(card.id);
    this.firstPlays.push({...cardSnapshot(card), step, act:fight.act, mapTurn:fight.mapTurn,
      encounter:fight.encounter, battleTurn});
  }
}

export function metricsRecord({spec, revision, result, detail}) {
  const {seed, character, stats, fixture} = spec;
  const poolSizes = Object.fromEntries(Object.entries(characters[character].pool)
    .map(([rarity, keys]) => [rarity, keys.length]));
  const phase = result.outcome;
  const outcome = phase === 'error' || ['victory', 'defeat', 'escaped'].includes(phase) ? phase : 'stopped';
  return {schema:metricsSchema, driver:metricsDriver, variant, kind:fixture ? 'fixture' : 'campaign', seed, revision, character,
    stats, poolSizes, fixture, outcome, endPhase:phase, mapTurn:result.mapTurn,
    hp:result.hp, level:result.level, failure:result.failure, fights:result.fights,
    offers:detail?.offers ?? [], firstPlays:detail?.firstPlays ?? [], cardEffects:detail?.cardEffects ?? []};
}

const ratio = (n, d) => d ? Number((n / d).toFixed(4)) : null;
const values = map => [...map.values()];
function getRow(map, key, initial) {
  if (!map.has(key)) map.set(key, initial);
  return map.get(key);
}

function countRun(group, run) {
  group.outcomes[run.outcome] = (group.outcomes[run.outcome] ?? 0) + 1;
  if (run.kind === 'campaign' && run.mapTurn !== null) {
    for (const act of [1, 2, 3]) {
      const reached = act === 1 || run.mapTurn > BOSS_TURNS[act - 2] ||
        run.fights.some(fight => fight.act === act - 1 && fight.kind === 'boss' && fight.outcome === 'victory');
      group.actReach[act] += Number(reached);
    }
  }
  for (const fight of run.fights) {
    const row = getRow(group.fights, fight.encounter, {encounter:fight.encounter, entries:0, wins:0,
      defeats:0, escapes:0, incomplete:0, turns:0, entryHp:0, hpLost:0, hpRecovered:0});
    row.entries++;
    row.entryHp += fight.startHp;
    if (!fight.outcome) row.incomplete++;
    else {
      row.wins += Number(fight.outcome === 'victory');
      row.defeats += Number(fight.outcome === 'defeat');
      row.escapes += Number(fight.outcome === 'escaped');
      for (const field of ['turns', 'hpLost', 'hpRecovered']) row[field] += fight[field];
    }
  }
  for (const offer of run.offers) {
    for (const {key, eligible} of offer.options) {
      const row = getRow(group.cards, [offer.act, offer.source, key].join('/'),
        {act:offer.act, source:offer.source, card:key, offered:0, eligible:0, picked:0,
          passed:0, rerolled:0, banned:0, unresolved:0});
      const taken = offer.choices.some(choice => choice.action === 'take' && key === choice.key);
      const ended = offer.choices.at(-1)?.action;
      row.offered++;
      row.eligible += Number(eligible !== false);
      row.picked += Number(taken);
      if (taken || eligible === false) continue;
      if (ended === 'reroll') row.rerolled++;
      else if (ended === 'ban' && offer.choices.at(-1).key === key) row.banned++;
      else if (ended === 'leave' || (offer.source !== 'shop' && ['take', 'pass', 'skip', 'ban'].includes(ended))) {
        row.passed++;
      }
      else row.unresolved++;
    }
  }
}

export function summarizeMetrics(text) {
  const groups = new Map();
  let runs = 0;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let run;
    try {
      run = JSON.parse(line);
    } catch (error) {
      throw new Error('Invalid metrics JSON at line ' + (index + 1), {cause:error});
    }
    if (run?.schema !== metricsSchema || run.driver !== metricsDriver) {
      throw new Error('Only current direct CLI metrics are supported at line ' + (index + 1));
    }
    if (!['ember-lite', 'ember-odds'].includes(run.variant) ||
        !['campaign', 'fixture'].includes(run.kind) || !Array.isArray(run.fights) || !Array.isArray(run.offers)) {
      throw new Error('Invalid or unsupported metrics record at line ' + (index + 1));
    }
    const {variant, kind, driver, character, stats, revision, poolSizes, fixture} = run;
    const cohort = {variant, kind, driver, character, stats, revision, poolSizes, fixture};
    const group = getRow(groups, JSON.stringify(cohort), {cohort, runs:0, outcomes:{victory:0, defeat:0,
      escaped:0, stopped:0, error:0}, actReach:kind === 'campaign' ? {1:0, 2:0, 3:0} : null,
      fights:new Map(), cards:new Map()});
    group.runs++;
    runs++;
    countRun(group, run);
  }
  if (!runs) throw new Error('Metrics file contains no runs');
  return {schema:metricsSchema, runs, groups:values(groups).map(group => {
    const {victory, defeat, escaped} = group.outcomes;
    return {...group, winRate:ratio(victory, victory + defeat + escaped),
      fights:values(group.fights).map(row => ({...row, winRate:ratio(row.wins, row.entries - row.incomplete)})),
      cards:values(group.cards).map(row => ({...row,
        resolvedEligible:row.eligible - row.unresolved,
        pickRate:ratio(row.picked, row.eligible - row.unresolved)})),
    };
  })};
}
