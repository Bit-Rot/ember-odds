import {createHash} from 'node:crypto';
import {autoBattle, autoTurn} from '../combat-ai.mjs';
import {BOSS_TURNS, actAt, frontier, visibleTile} from '../campaign-map.mjs';
import {cards, characters} from '../content.mjs';
import {encounters} from '../encounters.mjs';
import {enemyIntentKinds} from '../enemy-rules.mjs';
import {Game, canUpgrade, countdownCost, enemyIntent, seededRandom, slotRules} from '../game.mjs';
import {relics} from '../relics.mjs';
import {campaignMove} from './playtest-policy.mjs';
import {OfferMetrics, metricsRecord} from './playtest-metrics.mjs';
import {startingStats, variant} from './playtest-variant.mjs';

export const schema = 1;
export const isTerminal = game => ['victory', 'defeat'].includes(game.phase);
export const actionId = move => move.join(':');
const combatPhase = game => game.phase === 'battle' || game.phase === 'reward';
const visibleEnemies = battle => battle.enemies.filter(enemy =>
  enemy.hp > 0 || enemy.revive || enemy.fuse || enemy.form);
const handIndex = (game, cardId) => game.battle.hand.findIndex(card => card?.id === cardId);

export function gameSpec(seed, stats = {}, fixture = null) {
  if (typeof seed !== 'string' || !seed.length) throw new Error('Use a nonempty string seed');
  return {seed, character:'warrior', stats:startingStats(stats), fixture};
}

export function legalMoves(game) {
  const moves = [];
  switch (game.phase) {
    case 'battle': {
      const {dice, enemies, hand, pending, rerolls} = game.battle;
      for (const enemy of enemies) {
        if (enemy.hp > 0) moves.push(['target', enemy.id]);
      }
      if (pending) {
        for (const index of pending.candidates) {
          if (hand[index] && (pending.selected.has(index) || pending.max === 1 ||
              pending.selected.size < pending.max)) moves.push(['discard', hand[index].id]);
        }
        if (pending.kind === 'workbench') {
          if (pending.selected.size) moves.push(['confirm-discard']);
          moves.push(['skip-discard']);
        } else if (pending.selected.size >= pending.min) moves.push(['confirm-discard']);
        break;
      }
      for (const [index, card] of hand.entries()) {
        if (!card || card.obstruction) continue;
        if (game.ready(card)) moves.push(['play', card.id]);
        for (const die of dice) {
          for (let socket = -1; socket < card.sockets.length; socket++) {
            if (game.canPlace(die.id, index, socket)) moves.push(['place', die.id, card.id, socket]);
          }
        }
      }
      if (rerolls) moves.push(...dice.map(die => ['reroll', die.id]));
      moves.push(['end-turn']);
      break;
    }
    case 'map':
      if (game.bossReady) return [['boss']];
      return [...frontier(game.map)].map(id => ['explore', id]);
    case 'reward': {
      if (game.rewardGold && !game.rewardGoldClaimed) moves.push(['reward-gold']);
      if (game.rewardRelic && !game.has(game.rewardRelic)) moves.push(['reward-relic']);
      if (!game.rewardCard) moves.push(...game.rewardCards.map(key => ['reward', key]));
      const draft = game.levelUpReward;
      if (!draft) moves.push(['leave-rewards']);
      else if (!draft.options) moves.push(['open-level-up-cards']);
      else {
        moves.push(...draft.options.map(key => ['take-level-up', key]));
        if (game.stats.skips) moves.push(['skip-level-up']);
        if (game.stats.rerolls) moves.push(['reroll-level-up']);
        if (game.canBanishLevelUp) moves.push(...draft.options.map(key => ['banish-level-up', key]));
      }
      break;
    }
    case 'event':
      return game.event.options.filter(([, , key]) => game.canEvent(key)).map(([, , key]) => ['event', key]);
    case 'shop':
      return [...game.shop.options.map(item => item.key), 'remove'].filter(key => game.canShop(key))
        .map(key => ['shop', key]).concat([['leave-shop']]);
    case 'choice': {
      const {origin, mode, options, cost} = game.choice;
      if ((origin !== 'shop' || game.canShop('remove')) && (origin !== 'event' || cost < game.hp)) {
        moves.push(...options.map(option => typeof option === 'string' ?
          ['choose-key', option] : ['choose-id', option.id]));
      }
      moves.push(['cancel-choice']);
      break;
    }
    case 'treasure': return [['treasure']];
    case 'camp': return game.deck.some(canUpgrade) ? [['camp', 'rest'], ['camp', 'upgrade']] : [['camp', 'rest']];
  }
  return moves;
}

function uiFor(game, move) {
  const [name, value, cardId, socket] = move;
  if (name === 'place') return [['die', value], ['slot', handIndex(game, cardId) + ',' + socket]];
  if (name === 'reroll') return [['die', value], ['reroll']];
  if (name === 'play' || name === 'discard') return [[name, handIndex(game, value)]];
  return [move];
}

// GUI-only inputs (e.g. selecting a die or opening the regular reward picker) are
// expanded by browser replay. These operations all change the game model.
export function applyMove(game, [name, value, cardId, socket]) {
  switch (name) {
    case 'place': return game.placeDie(value, handIndex(game, cardId), socket);
    case 'reroll': return game.reroll(value);
    case 'target': return game.targetEnemy(value);
    case 'play': return game.play(handIndex(game, value));
    case 'discard': return game.toggleDiscard(handIndex(game, value));
    case 'confirm-discard': return game.confirmDiscard();
    case 'skip-discard': return game.confirmDiscard(true);
    case 'end-turn': return game.endTurn();
    case 'explore': return game.explore(value);
    case 'boss': return game.startBoss();
    case 'reward-gold': return game.takeRewardGold();
    case 'reward-relic': return game.takeRewardRelic();
    case 'reward': return game.takeReward(value);
    case 'open-level-up-cards': return game.openLevelUpReward();
    case 'take-level-up':
    case 'skip-level-up':
    case 'banish-level-up': {
      const accepted = name === 'take-level-up' ? game.takeLevelUpCard(value) :
        name === 'skip-level-up' ? game.skipLevelUp() : game.banishLevelUpCard(value);
      if (accepted) game.openLevelUpReward();
      return accepted;
    }
    case 'reroll-level-up': return game.rerollLevelUp();
    case 'leave-rewards': return game.leaveRewards();
    case 'event': return game.takeEvent(value);
    case 'shop': return game.takeWare(value);
    case 'leave-shop': return game.leaveShop();
    case 'choose-id':
    case 'choose-key': return game.choose(value);
    case 'cancel-choice': return game.cancelChoice();
    case 'treasure': return game.takeTreasure();
    case 'camp': return game.camp(value === 'rest');
    default: throw new Error('Unknown move ' + name);
  }
}

const deckCard = ({id, key, up}) => ({id, key, up});
const visibleDie = ({id, value, statuses}) => ({id, face:statuses.includes('blind') ? null : value, statuses});

function battleObservation(game) {
  const {battle} = game;
  const {encounter, kind, turn, target, block, rerolls, pending} = battle;
  return {
    encounter, kind, turn, target, block, rerolls,
    rerollFloor:battle.rerollFloor || undefined,
    rerollStrength:battle.rerollStrength || undefined,
    usedSix:battle.hand.some(card => card?.key === 'follow-through') ? !!battle.usedSix : undefined,
    setStanceReady:battle.hand.some(card => card?.key === 'set-stance') ? !!battle.cardBlockGained : undefined,
    player:{strength:battle.strength + battle.tempStrength, tempStrength:battle.tempStrength || undefined,
      dexterity:battle.dexterity + battle.tempDexterity,
      weak:battle.weak, thorns:battle.thorns, plating:battle.plating, fury:battle.fury,
      reduce:battle.reduce, survive:battle.survive, powers:battle.powers, afflictions:battle.afflictions},
    loose:battle.dice.map(visibleDie), drawCount:battle.draw.length, discardCount:battle.discard.length,
    exhaustCount:battle.exhaust.length, notice:battle.notice,
    enemies:visibleEnemies(battle).map(enemy => {
      const move = enemyIntent(enemy, battle);
      return {
        id:enemy.id, key:enemy.key, hp:enemy.hp, maxHp:enemy.maxHp, block:enemy.block, strength:enemy.strength,
        weak:enemy.weak, vulnerable:enemy.vulnerable, poison:enemy.poison, powers:enemy.powers,
        intent:{damage:move.damage, hits:move.times, kinds:[...enemyIntentKinds(move)], wait:move.wait},
      };
    }),
    hand:battle.hand.map(card => {
      if (!card || card.obstruction) return card && {id:card.id, obstruction:card.obstruction};
      return {
        ...deckCard(card), dampened:card.dampened, statuses:card.statuses, ready:game.ready(card),
        charge:card.key === 'lightning-rod' ? battle.rodCharge.get(card.id) ?? 0 : undefined,
        ratchetBlock:card.key === 'ratchet-guard' ? game.ratchetBlock(card) : undefined,
        castBlockCost:game.castBlockCost(card), freeCast:game.freeCast(card),
        slots:slotRules(card).map((rule, index) => ({
          rule, remaining:countdownCost(rule) ? game.remaining(card, index) : undefined,
          dice:card.sockets[index].map(visibleDie),
        })),
      };
    }),
    discard:pending && {
      kind:pending.kind,
      min:pending.min, max:pending.max, selected:[...pending.selected].map(index => battle.hand[index]?.id),
    },
  };
}

export function observe(game) {
  const {phase, hp, maxHp, gold, act, bossDeadline, level, xp} = game;
  const state = {phase, hp, maxHp, gold, act, mapTurn:game.map.turn, bossDeadline, level, xp,
    nextLevelXp:game.nextLevelXp, deck:game.deck.map(deckCard), relics:[...game.relics]};
  if (combatPhase(game)) state.battle = battleObservation(game);
  switch (phase) {
    case 'map': {
      const reachable = frontier(game.map);
      state.map = game.map.tiles.filter(tile => reachable.has(tile.id) || !tile.visited &&
        (tile.chest !== undefined || ['elite', 'camp', 'shop'].includes(tile.kind)))
        .map(tile => [tile.id, visibleTile(tile, reachable)]);
      break;
    }
    case 'reward':
      state.reward = {gold:game.rewardGold, goldClaimed:game.rewardGoldClaimed, relic:game.rewardRelic,
        combatCards:game.rewardCards, cardClaimed:game.rewardCard, levelUps:game.levelUpRewards?.length,
        draft:game.levelUpReward && {level:game.levelUpReward.level, options:game.levelUpReward.options},
        charges:game.stats && {skips:game.stats.skips, bans:game.stats.bans, rerolls:game.stats.rerolls},
        skipXp:game.skipXp};
      break;
    case 'event': state.event = game.event; break;
    case 'shop': state.shop = {...game.shop, removalPrice:game.removalPrice}; break;
    case 'choice': state.choice = game.choice; break;
    case 'treasure': state.treasure = game.treasure; break;
    case 'camp': state.restHp = Math.min(game.restAmount(), game.maxHp - game.hp); break;
  }
  return state;
}

function checkpoint(game) {
  const {phase, hp, maxHp, gold, map, deck, level, xp, nextLevelXp} = game;
  const checkpoint = {phase, hp, maxHp, gold, mapTurn:map.turn, deckSize:deck.length,
    relicCount:game.relics.length, levelProgress:level ? [level, xp, nextLevelXp] : null};
  if (combatPhase(game)) {
    const {battle} = game;
    checkpoint.turn = battle.turn;
    checkpoint.dice = battle.dice.map(die => [die.id, visibleDie(die).face]).sort(([a], [b]) => a - b);
    checkpoint.enemies = visibleEnemies(battle).map(enemy => [enemy.id, enemy.hp, enemy.id === battle.target]);
  }
  return checkpoint;
}

function inspectCard(key) {
  const {name, text, upgraded, slots, upgradedSlots, type, rarity, detail, ...traits} = cards[key];
  delete traits.icon;
  return {key, name, text, upgraded, slots, upgradedSlots, type, rarity, detail, traits};
}

const tracking = new WeakMap();
class RecordedGame extends Game {
  confirmDiscard(skip = false) {
    const run = tracking.get(this);
    const pending = this.battle?.pending;
    const collect = pending?.kind === 'workbench' && run?.offerMetrics;
    const slot = collect && !skip ? [...pending.selected][0] : undefined;
    const key = slot === undefined ? undefined : this.battle.hand[slot]?.key;
    const accepted = super.confirmDiscard(skip);
    if (accepted && collect) {
      collect.workbenchChoice(this,key,this.battle.hand[slot]?.key,run.serial + 1);
    }
    return accepted;
  }

  resolveCard(hand, index, activation, repeated) {
    const run = tracking.get(this);
    if (run && !repeated) {
      run.castEffect = run.offerMetrics?.resolvedCard(this,hand,activation,run.activeFight,run.serial + 1);
    }
    const battle = this.battle;
    const blockBefore = battle.block;
    const tempStrengthBefore = battle.tempStrength;
    const strengthBefore = battle.strength;
    const effect = run?.castEffect;
    if (effect) run.resolvingEffect = effect;
    try {
      super.resolveCard(hand,index,activation,repeated);
    } finally {
      if (effect) delete run.resolvingEffect;
    }
    if (effect) {
      effect.tempStrengthGranted += Math.max(0,battle.tempStrength - tempStrengthBefore);
      effect.strengthGranted += Math.max(0,battle.strength - strengthBefore);
    }
    if (battle.block > blockBefore) run?.offerMetrics?.gainedBlock(this,hand.key);
  }

  damageEnemy(enemy, damage, attack = false) {
    const effect = tracking.get(this)?.resolvingEffect;
    if (effect && attack && enemy?.hp > 0) effect.hits++;
    return super.damageEnemy(enemy,damage,attack);
  }

  loseEnemyHp(enemy, amount) {
    const lost = super.loseEnemyHp(enemy,amount);
    const effect = tracking.get(this)?.resolvingEffect;
    if (effect) effect.targetHpLost += lost;
    return lost;
  }

  advanceCountdown(hand,index,amount) {
    const battle = this.battle;
    const before = hand.progress[index];
    const completed = battle.countdownsCompleted ?? 0;
    const piston = battle.pistonTriggered;
    super.advanceCountdown(hand,index,amount);
    const run = tracking.get(this);
    const effect = run?.resolvingEffect;
    if (effect) {
      effect.countdownPips += hand.progress[index] - before;
      effect.countdownsCompleted += (battle.countdownsCompleted ?? 0) - completed;
    }
    if (!piston && battle.pistonTriggered) {
      run?.offerMetrics?.expansionTrigger(this,'piston-engine',run.serial + 1,{
        project:hand.key,tempStrengthGranted:battle.powers.pistonEngine,rerollsGranted:1,
      });
    }
  }

  reroll(id) {
    const battle = this.battle;
    const run = tracking.get(this);
    if (!battle || !run?.offerMetrics) return super.reroll(id);
    const face = battle.dice.find(die => die.id === id)?.value;
    const tempStrengthGranted = battle.rerollStrength;
    const project = battle.powers.calibrationPress && !battle.pressTriggered && this.closestCountdown();
    const replacement = super.reroll(id);
    if (replacement && tempStrengthGranted) {
      run.offerMetrics.expansionTrigger(this,'calibrated-grip',run.serial + 1,{tempStrengthGranted});
    }
    if (replacement && project && replacement.value !== face) {
      run.offerMetrics.expansionTrigger(this,'calibration-press',run.serial + 1,{
        project:project.card.key,countdownPips:Math.min(project.remaining,battle.powers.calibrationPress),
      });
    }
    return replacement;
  }

  riposte(enemy) {
    const attacker = enemy.key;
    super.riposte(enemy);
    const run = tracking.get(this);
    run?.offerMetrics?.retaliation(this,attacker,run.serial + 1);
  }

  damagePlayer(...args) {
    const before = this.hp;
    const value = super.damagePlayer(...args);
    const run = tracking.get(this);
    if (run) run.hpLost += before - this.hp;
    return value;
  }

  heal(amount) {
    const before = this.hp;
    super.heal(amount);
    const run = tracking.get(this);
    if (run) run.hpRecovered += this.hp - before;
  }

  startBattle(key) {
    const run = tracking.get(this);
    if (run) run.enterFight(this, key);
    return super.startBattle(key);
  }

  play(index) {
    const card = this.battle?.hand[index];
    const turn = this.battle?.turn;
    const relay = this.battle?.relayTriggered;
    const played = super.play(index);
    const run = tracking.get(this);
    if (played && run) {
      run.cardPlayed(card, turn);
      if (!relay && this.battle.relayTriggered) {
        run.offerMetrics?.expansionTrigger(this,'furnace-relay',run.serial + 1,{
          cast:card.key,tempStrengthGranted:1,
        });
      }
    }
    return played;
  }
}

function setFixture(game, fixture) {
  const {encounter, deck, relics:equipment = [], hp, maxHp} = fixture;
  if (!Object.hasOwn(encounters, encounter)) throw new Error('Unknown encounter ' + encounter);
  if (deck !== undefined) {
    if (!Array.isArray(deck) || !deck.length) throw new Error('Fixture deck must be a nonempty array');
    game.deck = deck.map(entry => {
      const {key, up = false} = typeof entry === 'string' ? {key:entry} : entry;
      if (!Object.hasOwn(cards, key) || typeof up !== 'boolean') throw new Error('Invalid fixture card ' + key);
      return game.makeCard(key, up);
    });
  }
  if (!Array.isArray(equipment)) throw new Error('Fixture relics must be an array');
  for (const key of equipment) {
    if (!Object.hasOwn(relics, key) || !game.addRelic(key)) throw new Error('Invalid or duplicate fixture relic ' + key);
  }
  if (maxHp !== undefined) {
    if (!Number.isSafeInteger(maxHp) || maxHp < 1) throw new Error('Invalid fixture maxHp');
    game.maxHp = maxHp;
  }
  const startingHp = hp ?? game.maxHp;
  if (!Number.isSafeInteger(startingHp) || startingHp < 1 || startingHp > game.maxHp) {
    throw new Error('Fixture hp must be between 1 and maxHp');
  }
  game.hp = startingHp;
  const {act, tier} = encounters[encounter];
  if (act > 0) game.map.turn = tier === 'boss' ? BOSS_TURNS[act - 1] : (BOSS_TURNS[act - 2] ?? 0) + 1;
  const run = tracking.get(game);
  run.lastHp = startingHp;
  game.startBattle(encounter);
}

const digest = game => createHash('sha256').update(JSON.stringify(observe(game))).digest('hex');

function greedyMove(game) {
  const moves = legalMoves(game);
  const find = name => moves.find(move => move[0] === name);
  const attack = id => cards[game.battle.hand[handIndex(game, id)].key].type === 'attack';
  if (game.battle.pending) return find('confirm-discard') ?? find('discard') ?? find('skip-discard');
  return moves.find(([name, id]) => name === 'play' && attack(id)) ?? find('play') ??
    moves.find(([name, , cardId]) => name === 'place' && attack(cardId)) ??
    find('place') ?? find('reroll') ?? find('end-turn');
}

export class PlaySession {
  constructor(spec, revision, collectMetrics = false) {
    if (!Object.hasOwn(characters, spec.character) || characters[spec.character].disabled) {
      throw new Error('This character is unavailable for new runs');
    }
    this.game = new RecordedGame(seededRandom(spec.seed), spec.character, spec.stats);
    this.trace = {schema, variant, revision, spec, steps:[]};
    this.metrics = {fights:[], cards:{}, hpLost:0, hpRecovered:0};
    this.offerMetrics = collectMetrics ? new OfferMetrics() : null;
    this.offers = new WeakSet();
    this.serial = 0;
    this.hpLost = this.hpRecovered = 0;
    this.lastHp = this.game.hp;
    tracking.set(this.game, this);
    if (spec.fixture) setFixture(this.game, spec.fixture);
    this.updateMetrics();
    this.offerMetrics?.observe(this.game, 0);
    this.sync();
    this.trace.initial = {visible:checkpoint(this.game), digest:digest(this.game)};
  }

  enterFight(game, encounter) {
    const {tier} = encounters[encounter];
    const kind = ['easy', 'hard'].includes(tier) ? 'normal' : tier;
    this.activeFight = {encounter, kind, tier, act:actAt(game.map.turn), mapTurn:game.map.turn,
      startHp:game.hp, relics:[...game.relics], enemies:[], hpLost:0, hpRecovered:0};
    this.metrics.fights.push(this.activeFight);
  }

  cardCounter(key, field) {
    const counts = this.metrics.cards[key] ??= {offered:0, picked:0, played:0};
    counts[field]++;
  }

  cardPlayed(card, turn) {
    this.cardCounter(card.key, 'played');
    this.offerMetrics?.cardPlayed(card, this.activeFight, turn, this.serial + 1);
  }

  countOffers(source, keys = source) {
    if (!source || this.offers.has(source)) return;
    this.offers.add(source);
    for (const key of keys) this.cardCounter(key, 'offered');
  }

  updateMetrics() {
    const {game, metrics, activeFight} = this;
    // Capture direct HP changes (e.g. event costs and changes to max HP) as
    // well as damage and heals that cancel each other within one action.
    const residual = game.hp - this.lastHp - this.hpRecovered + this.hpLost;
    const hpLost = this.hpLost + Math.max(0, -residual);
    const hpRecovered = this.hpRecovered + Math.max(0, residual);
    metrics.hpLost += hpLost;
    metrics.hpRecovered += hpRecovered;
    if (activeFight) {
      const enemies = game.battle?.enemies.map(enemy => enemy.key) ?? [];
      activeFight.enemies = [...new Set([...activeFight.enemies, ...enemies])];
      Object.assign(activeFight, {turns:game.battle?.turn ?? activeFight.turns ?? 0, remainingHp:game.hp,
        hpLost:activeFight.hpLost + hpLost, hpRecovered:activeFight.hpRecovered + hpRecovered});
      if (game.phase !== 'battle') {
        activeFight.outcome = game.phase === 'map' ? 'escaped' : game.phase === 'defeat' ? 'defeat' : 'victory';
        this.activeFight = null;
      }
    }
    this.hpLost = this.hpRecovered = 0;
    this.lastHp = game.hp;
    if (game.phase === 'reward') {
      this.countOffers(game.rewardCards);
      this.countOffers(game.levelUpReward?.options);
    }
    if (game.phase === 'shop') {
      this.countOffers(game.shop.options, game.shop.options.filter(item => item.kind === 'card').map(item => item.key));
    }
    if (game.phase === 'choice' && game.choice.mode === 'new') this.countOffers(game.choice.options);
  }

  sync() {
    this.handIds = this.game.battle?.hand.map(card => card?.id);
  }

  state() {
    const actions = legalMoves(this.game).map(actionId);
    if (this.game.phase === 'battle') actions.push('auto-turn', 'auto-battle');
    return {seq:this.serial, state:observe(this.game), actions};
  }

  inspect(request) {
    if (request.kind === 'map') {
      const reachable = frontier(this.game.map);
      return this.game.map.tiles.map(tile => [tile.id, visibleTile(tile, reachable)]);
    }
    if (request.kind === 'card') {
      const {key} = request;
      const {starters, pool} = characters[this.game.character];
      const gallery = [...starters, ...Object.values(pool).flat()];
      if (Object.hasOwn(cards, key) && (gallery.includes(key) || this.game.deck.some(card => card.key === key))) {
        return inspectCard(key);
      }
    }
    if (request.kind === 'relic' && Object.hasOwn(relics, request.key)) {
      const {game} = this;
      const visible = [game.rewardRelic, game.treasure, ...game.relics];
      if (game.phase === 'shop') visible.push(...game.shop.options.filter(item => item.kind === 'relic').map(item => item.key));
      if (game.phase === 'choice' && game.choice.mode === 'relic') visible.push(...game.choice.options);
      if (visible.includes(request.key)) return relics[request.key];
    }
    throw new Error('That card or relic is not available to inspect');
  }

  record(move, inputs) {
    const {game} = this;
    this.updateMetrics();
    this.sync();
    this.serial++;
    this.offerMetrics?.observe(game, this.serial);
    this.trace.steps.push({move, inputs, visible:checkpoint(game), digest:digest(game)});
    this.attempt = null;
    if (this.limit && !isTerminal(game) && this.serial >= this.limit &&
        (!this.trace.spec.fixture || game.phase === 'battle')) {
      throw new Error('Action limit reached (' + this.limit + ')');
    }
  }

  execute(move) {
    const {game} = this;
    this.attempt = move;
    const inputs = uiFor(game, move);
    const recordChoice = this.offerMetrics?.prepareChoice(game, move, this.serial + 1);
    const [name, key] = move;
    const acquisition = ['reward', 'take-level-up'].includes(name) ||
      (name === 'shop' && game.shop.options.some(item => item.kind === 'card' && item.key === key)) ||
      (name === 'choose-key' && game.choice.mode === 'new');
    if (!applyMove(game, move)) throw new Error('Game rejected legal action ' + actionId(move));
    recordChoice?.();
    if (acquisition) this.cardCounter(key, 'picked');
    this.record(move, inputs);
  }

  delegate(action) {
    this.attempt = [action];
    const report = (name, value, index, socket) => {
      let move = value === undefined ? [name] : [name, value];
      let inputs = [move];
      if (name === 'place') {
        move = [name, value, this.handIds[index], socket];
        inputs = [['die', value], ['slot', index + ',' + socket]];
      } else if (name === 'play' || name === 'discard') {
        move = [name, this.handIds[value]];
      } else if (name === 'reroll') {
        inputs = [['die', value], ['reroll']];
      }
      this.record(move, inputs);
      this.attempt = [action];
    };
    const result = (action === 'auto-turn' ? autoTurn : autoBattle)(this.game, report);
    if (result !== 'complete') throw new Error(action + ' ' + result);
    this.attempt = null;
  }

  act(id, seq) {
    if (seq !== this.serial) return {error:'stale-state', seq:this.serial};
    if (this.game.phase === 'battle' && ['auto-turn', 'auto-battle'].includes(id)) {
      this.delegate(id);
      return this.state();
    }
    const move = legalMoves(this.game).find(candidate => actionId(candidate) === id);
    if (!move) return {error:'invalid-action', seq:this.serial};
    this.execute(move);
    return this.state();
  }

  run(policy, limit, combat = 'auto') {
    const {game} = this;
    this.limit = limit;
    while (!isTerminal(game) && (!this.trace.spec.fixture || game.phase === 'battle')) {
      if (game.phase === 'battle' && combat === 'auto') this.delegate('auto-battle');
      else {
        const move = game.phase === 'battle' ? greedyMove(game) : campaignMove(game, policy === 'aggressive');
        if (!move || !legalMoves(game).some(legal => actionId(legal) === actionId(move))) {
          throw new Error('Policy stalled in ' + game.phase + ' at ' + JSON.stringify(move));
        }
        this.execute(move);
      }
    }
  }

  result(failure = null) {
    const {game, trace, metrics} = this;
    const outcome = failure ? 'error' : trace.spec.fixture ?
      (metrics.fights[0]?.outcome ?? 'in-progress') : game.phase;
    return {seed:trace.spec.seed, outcome, mapTurn:game.map.turn, hp:game.hp, level:game.level,
      relics:game.relics, ...metrics, failure};
  }

  metricsRecord({label, policy, combat}, result) {
    return metricsRecord({spec:this.trace.spec, revision:this.trace.revision, label, policy, combat,
      result, detail:this.offerMetrics});
  }
}
