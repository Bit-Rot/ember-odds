import {cards} from './content.mjs';
import {enemyHealth,foes} from './encounters.mjs';
import {accepts, countdownCost, enemyIntent, seededRandom, shuffled, slotRules, stackableFace} from './game.mjs';

const DEPTH = 3;
const WIDTH = 3;
const PLAN_LIMIT = 16;
const WIN_SCORE = 10000;
const EXIT_SCORE = 5000;
const face = die => die.statuses.includes('blind') ? 3 : die.value;
const signature = (die,slot) => [slot,face(die),...die.statuses].join(':');
const available = (game,die,index,slot,rule) => game.canPlace(die.id,index,slot) &&
  (!die.statuses.includes('blind') || rule === '*' || !!countdownCost(rule));

function uniqueDice(dice, slot) {
  const seen = new Set();
  return dice.filter(die => {
    const key = signature(die,slot);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function countdownPlans(game, index, rules, dice) {
  const hand = game.battle.hand[index];
  const unfinished = rules.map((rule,slot) => [slot,game.remaining(hand,slot)])
    .filter(([,left]) => left > 0);
  const plans = [];
  // Try both committing only one die and completing the countdown now.
  for (const [slot,left] of unfinished) {
    const choices = dice.filter(die => available(game,die,index,slot,rules[slot]));
    for (const first of uniqueDice(choices,slot)) {
      plans.push([[first,slot]]);
      const unused = dice.filter(die => die !== first);
      const completion = [[first,slot]];
      for (const [next,remaining] of unfinished) {
        let cost = next === slot ? left - game.chargeOf(first) : remaining;
        while (cost > 0 && unused.length) {
          // Prefer a clean die and the smallest die that can finish this socket.
          const fit = die => {
            const charge = game.chargeOf(die);
            return (die.statuses.includes('dieBurn') ? 30 : 0) +
              (charge >= cost ? charge - cost : 12 + cost - charge);
          };
          unused.sort((a,b) => fit(a) - fit(b));
          const die = unused.shift();
          cost -= game.chargeOf(die);
          completion.push([die,next]);
        }
      }
      if (completion.length > 1) plans.push(completion);
    }
  }
  return plans;
}

function socketPlans(game, index, rules, dice) {
  const hand = game.battle.hand[index];
  const empty = rules.flatMap((rule,slot) => hand.sockets[slot].length ? [] : [slot]);
  const choices = empty.map(slot => uniqueDice(dice.filter(die => available(game,die,index,slot,rules[slot])),slot));
  const plans = [];
  function fill(position, placements) {
    if (plans.length >= PLAN_LIMIT) return;
    if (position === empty.length) {
      if (placements.length) plans.push(placements);
      return;
    }
    const slot = empty[position];
    const matches = rules[slot] === '**' || rules[slot] === '***';
    for (const die of choices[position]) {
      if (placements.some(([used]) => used.id === die.id)) continue;
      if (matches && placements.some(([other]) => face(other) !== face(die))) continue;
      fill(position + 1,[...placements,[die,slot]]);
    }
  }
  fill(0,[]);
  if (plans.length || empty.length < 2) return plans;
  return choices.flatMap((group,i) => group.map(die => [[die,empty[i]]]));
}

function cardPlans(game, index, dice) {
  const hand = game.battle.hand[index];
  const rules = slotRules(hand);
  const plans = game.ready(hand) ? [[]] : [];
  if (game.freeCast(hand)) return plans;
  if (rules.some(countdownCost)) return plans.concat(countdownPlans(game,index,rules,dice));
  if (rules.some(stackableFace)) {
    const matches = dice.filter(die => available(game,die,index,0,rules[0]));
    const safe = matches.filter(die => !die.statuses.includes('dieBurn'));
    for (const [i] of safe.entries()) plans.push(safe.slice(0,i + 1).map(die => [die,0]));
    if (matches.length > safe.length) plans.push(matches.map(die => [die,0]));
    return plans;
  }
  return plans.concat(socketPlans(game,index,rules,dice));
}

function actions(game) {
  const {battle} = game;
  const dice = battle.dice.slice(0,8);
  const living = battle.enemies.filter(enemy => enemy.hp > 0);
  const seen = new Set();
  const result = [];
  for (const [index,hand] of battle.hand.entries()) {
    if (!hand || !game.canUse(hand)) continue;
    if (hand.statuses.includes('stunned')) {
      for (const die of uniqueDice(dice.filter(entry => !entry.statuses.includes('dieBurn')),-1)) {
        if (game.freeCast(hand) || dice.some(other => other !== die && !other.statuses.includes('blind') &&
            slotRules(hand).some(rule => accepts(rule,other.value)))) {
          result.push({index, placements:[[die.id,-1]], unlock:true});
        }
      }
      continue;
    }
    // Cards with distinct charges, statuses or commitments can play differently.
    const key = JSON.stringify([hand.key,hand.up,hand.dampened,hand.used,hand.statuses,hand.progress,
      hand.sockets, battle.reusableUses.get(hand.id),battle.rodCharge.get(hand.id),
      battle.ratchetCharge.get(hand.id),battle.ghostCards.has(hand.id)]);
    if (seen.has(key)) continue;
    seen.add(key);
    const targets = cards[hand.key].type === 'attack' || hand.key === 'blight'
      ? living.map(enemy => enemy.id) : [battle.target];
    const unique = new Set();
    for (const slots of cardPlans(game,index,dice)) {
      const use = slots.map(([die,slot]) => signature(die,slot)).join('|');
      if (unique.has(use)) continue;
      unique.add(use);
      const placements = slots.map(([die,slot]) => [die.id,slot]);
      for (const target of targets) {
        result.push({index,placements,target,cursed:hand.statuses.includes('cursed'),
          blind:slots.some(([die]) => die.statuses.includes('blind'))});
      }
    }
  }
  return result;
}

export function executeCombatPlan(game, plan, report) {
  const {battle} = game;
  const hand = battle.hand[plan.index];
  if (plan.target !== undefined && plan.target !== battle.target && game.targetEnemy(plan.target)) {
    report?.('target',plan.target);
  }
  let placed = false;
  for (const [id,slot] of plan.placements) {
    if (game.phase !== 'battle' || battle.hand[plan.index] !== hand || !game.placeDie(id,plan.index,slot)) break;
    placed = true;
    report?.('place',id,plan.index,slot);
  }
  if (!plan.unlock && game.phase === 'battle' && battle.hand[plan.index] === hand &&
      game.ready(hand) && game.play(plan.index)) {
    report?.('play',plan.index);
    return true;
  }
  return placed;
}

// These copies never advance the real RNG or inspect the real draw order or hidden pips.
// Deck and combat are cloned together because several piles reference the same card objects.
function fork(game, initial = false) {
  const {aiRng,...battle} = game.battle;
  const state = structuredClone({battle,deck:game.deck,levelUpRewards:game.levelUpRewards});
  const copy = Object.assign(Object.create(Object.getPrototypeOf(game)),game,state);
  const random = seededRandom('combat forecast:' + battle.turn + ':' + battle.casts);
  copy.rng = copy.enemyRng = copy.lootRng = copy.battle.aiRng = random;
  copy.advance = function () {
    this.phase = 'map';
    this.battle = null;
  };
  if (initial) {
    copy.battle.draw = shuffled(copy.battle.draw.sort((a,b) => a.id - b.id),random);
    for (const die of copy.battle.dice) {
      if (die.statuses.includes('blind')) die.value = face(die);
    }
  }
  return copy;
}

function forecastDamage(game) {
  const {battle} = game;
  let damage = 0;
  let piercing = 0;
  let retaliation = 0;
  for (const hand of battle.hand) {
    if (hand?.obstruction === 'infection') damage++;
    if (hand?.obstruction === 'cinders') damage += 1 + (battle.scorch ?? 0);
    if (hand?.key === 'nail-bat') piercing += 2;
  }
  for (const enemy of battle.enemies) {
    if (enemy.hp > 0) damage += enemy.constrict ?? 0;
  }
  for (const enemy of battle.enemies) {
    if (enemy.fuse && !enemy.fuseWait) damage += enemy.fuse;
    if (enemy.hp <= 0) continue;
    // Poison resolves before the enemy's attack. These foes can cap that damage or transform.
    if (enemy.poison >= enemy.hp && !enemy.powers.intangible && !enemy.powers.hardened &&
        !enemy.powers.capHit && !enemy.powers.slippery && !enemy.powers.stock && !foes[enemy.key].phase) continue;
    const intent = enemyIntent(enemy,battle);
    damage += (intent.damage ?? 0) * (intent.times ?? 1);
    if (battle.powers.riposte && !battle.riposteTriggered && !retaliation &&
        intent.damage > 0 && damage <= battle.block) {
      retaliation = Math.min(battle.powers.riposte,enemy.hp);
    }
  }
  return {taken:Math.max(0,damage - battle.block) + piercing, blockLeft:Math.max(0,battle.block - damage),retaliation};
}

const fullHealth = Object.fromEntries(Object.entries(foes).map(([key,foe]) => [key,enemyHealth(key,foe.hp[1])]));
const phaseHealth = new Map();

function followingHealth(key) {
  if (!key) return 0;
  if (phaseHealth.has(key)) return phaseHealth.get(key);
  let next = key;
  let health = 0;
  const seen = new Set();
  while (next && !seen.has(next)) {
    seen.add(next);
    health += fullHealth[next];
    next = foes[next].phase;
  }
  phaseHealth.set(key,health);
  return health;
}

function score(game, {healthWeight,offenseWeight,focusWeight}) {
  if (game.phase === 'defeat') return -WIN_SCORE;
  if (game.phase === 'reward' || game.phase === 'victory') return WIN_SCORE + game.hp;
  if (game.phase === 'map') return EXIT_SCORE + game.hp;
  const {battle} = game;
  const {taken:damage, blockLeft, retaliation} = forecastDamage(game);
  const lethal = damage >= game.hp && !battle.survive ? 180 : 0;
  let result = (game.hp - damage) * healthWeight - lethal;
  for (const enemy of battle.enemies) {
    // Count future forms as remaining work so triggering a transformation is not punished.
    const next = enemy.form ?? (enemy.hp > 0 || enemy.revive ? foes[enemy.key].phase : null);
    const revive = enemy.revive ? Math.min(enemy.powers.reattach ?? enemy.maxHp,enemy.maxHp) : 0;
    const stock = (enemy.powers.stock ?? 0) * fullHealth[enemy.key];
    const remaining = enemy.hp + followingHealth(next) + revive + stock;
    result -= offenseWeight * remaining + (remaining > 0 ? 5 : 0);
    result -= focusWeight * Math.sqrt(remaining);
    result += Math.min(enemy.hp,enemy.poison) * .85;
    if (enemy.hp > 0) result += Math.min(3,enemy.vulnerable) * .55;
  }
  result += battle.strength * 2 + battle.dexterity * 2 + battle.plating * 2.6 + battle.casts * .4;
  const {angry,calculus,echo,flint,loaded,shields,spillover,watchtower} = battle.powers;
  result += angry * 3.5 + calculus * 2.6 + echo * 2.5 + flint * 3.5 +
    loaded * 3 + spillover * 3.5 + watchtower * 2.5 + battle.fury * 2.1;
  if (shields) result += 2 + Math.min(25,blockLeft) * .45;
  if (battle.powers.pressureBell) result += 3.5;
  if (battle.powers.catchTray) result += 4.5;
  if (battle.powers.furnaceRelay) result += 3;
  if ((battle.powers.calibrationPress || battle.powers.pistonEngine) &&
      game.deck.some(card => slotRules(card).some(countdownCost))) {
    result += (battle.powers.calibrationPress ?? 0) * 1.2 + (battle.powers.pistonEngine ?? 0) * 1.8;
  }
  if (battle.rerolls && battle.rerollStrength) result += battle.rerollStrength * .65;
  if (battle.powers.riposte) result += 3.5 + retaliation * offenseWeight;
  if (battle.rerolls && battle.rerollFloor) result += (battle.rerollFloor - 1) * .65;
  if (battle.survive && damage < game.hp) result += 1.8;
  if (battle.pending) result += .5;
  for (const hand of battle.hand) {
    if (!hand || hand.obstruction || !game.canUse(hand)) continue;
    result += hand.progress.reduce((sum,x) => sum + x,0) * .32;
    result += hand.sockets.filter(dice => dice.length).length * .65;
  }
  return result;
}

function uncertaintyCost(game, action, value, weights) {
  if (!action.cursed && (!action.blind || value < WIN_SCORE)) return action.blind ? .7 : 0;
  const alternate = fork(game);
  if (action.cursed) alternate.rng = () => .25;
  if (action.blind) {
    for (const die of alternate.battle.dice) {
      if (die.statuses.includes('blind')) die.value = 1;
    }
  }
  executeCombatPlan(alternate,action);
  return Math.max(0,value - score(alternate,weights)) / 2;
}

export function planCombatAction(game) {
  if (!game.battle.hand.some(hand => hand && !hand.obstruction)) return null;
  const living = game.battle.enemies.filter(enemy => enemy.hp > 0);
  const deadline = Math.min(Infinity,...living.filter(enemy => enemy.powers.sandpit)
    .map(enemy => enemy.powers.sandpit));
  // Saving health matters less when a countdown will end the fight outright.
  const missingHp = 1 - game.hp / game.maxHp;
  const healthWeight = (living.length === 1 ? 1.05 + missingHp * .85 : .92 + missingHp * .4) *
    (Number.isFinite(deadline) ? Math.min(.55,deadline / 5) : 1);
  // Clearing one attacker in a group reduces damage for the rest of the fight.
  const offenseWeight = living.length === 1 ? .85 : 1.05 + (living.length - 1) * .15;
  const weights = {healthWeight,offenseWeight,focusWeight:living.length > 1 ? 2.1 : 0};
  const root = fork(game,true);
  const initial = score(root,weights);
  let frontier = [{game:root, risk:0}];
  let bestValue = initial + .12;
  let best = null;

  const horizon = Math.min(DEPTH,Math.max(2,root.battle.dice.length));
  for (let depth = 0; depth < horizon && frontier.length; depth++) {
    const next = [];
    for (const node of frontier) {
      for (const action of actions(node.game)) {
        const trial = fork(node.game);
        if (action.cursed) trial.rng = () => .75;
        if (!executeCombatPlan(trial,action)) continue;
        const value = score(trial,weights);
        const risk = node.risk + uncertaintyCost(node.game,action,value,weights);
        const first = node.first ?? action;
        const net = value - risk - depth * .08;
        if (net > bestValue) {
          best = first;
          bestValue = net;
        }
        if (trial.phase !== 'battle' || trial.battle.pending) continue;
        const reserve = trial.battle.dice.reduce((sum,die) => sum + 1.1 + face(die) * .1,0);
        const option = {game:trial, first, risk, rank:net + reserve + trial.battle.tempStrength * .35};
        next.push(option);
      }
    }
    if (bestValue >= WIN_SCORE) break;
    frontier = next.sort((a,b) => b.rank - a.rank).slice(0,WIDTH);
  }
  return best ? {...best, gain:bestValue - initial} : null;
}

export function rerollCandidate(game) {
  if (!game.battle.rerolls) return undefined;
  function utility(die) {
    if (die.statuses.includes('blind')) return -1;
    let value = die.value * .2;
    for (const [index,hand] of game.battle.hand.entries()) {
      if (!hand || !game.canUse(hand) || hand.statuses.includes('stunned')) continue;
      value += slotRules(hand).filter((rule,slot) => game.canPlace(die.id,index,slot)).length;
    }
    return value - (die.statuses.includes('frozen') ? 2 : 0);
  }
  return [...game.battle.dice].sort((a,b) => utility(a) - utility(b))[0];
}

export function spareLowDie(game, plan) {
  if (plan.gain >= EXIT_SCORE || !game.battle.rerolls) return undefined;
  const {dice,hand} = game.battle;
  const die = dice.find(entry => entry.value === 1 && !entry.statuses.includes('blind'));
  if (!die) return undefined;
  const reserved = hand.some((card,index) => card && game.canUse(card) &&
    slotRules(card).some((rule,slot) => {
      if (!game.canPlace(die.id,index,slot) || rule === '*' || countdownCost(rule)) return false;
      const matching = rule === '**' || rule === '***';
      if (matching && card.sockets.some(socket => socket.length)) return true;
      if (matching) {
        return dice.filter(other => !other.statuses.includes('blind') && other.value === 1).length >= rule.length;
      }
      return !dice.some(other => other.id !== die.id && !other.statuses.includes('blind') &&
        game.canPlace(other.id,index,slot));
    }));
  return reserved ? undefined : die;
}
