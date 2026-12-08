import {statuses} from './statuses.mjs';

export const enemyPowers = {
  artifact:['Ward','Negates an incoming debuff per stack.'],
  asleep:['Asleep','Wakes on HP loss or when the timer ends.'],
  dampen:['Dampening','Your card upgrades are suppressed until this foe is defeated.'],
  burrowed:['Burrowed','Keeps Block. Breaking the Block interrupts its next move.'],
  curl:['Curl Up','Gains Block the first time it is hurt.'],
  crabRage:['Rage','Gains Strength and Block when its partner falls.'],
  enrage:['Enrage','Gains Strength when you cast a Skill.'],
  flutter:['Flutter','Takes half attack damage. Attack hits remove stacks. Losing the last stack interrupts its move.'],
  hardened:['Hard Shell','Caps total HP loss each player turn.'],
  hive:['Hive','An attack hit puts a temporary obstruction in your draw pile.'],
  hatched:['Hatched','The hatchling attacks each turn.'],
  imbalance:['Off Balance','Blocking every hit of its move interrupts its next attack.'],
  intangible:['Intangible','Limits damage and HP loss to 1 per instance.'],
  minion:['Minion','Leaves when its leader is defeated.'],
  plating:['Plating','Gains Block each turn. Plating wears away over time.'],
  ravenous:['Ravenous','Gains Strength and loses its next move when an ally dies.'],
  reattach:['Reattach','Returns after two enemy turns while another segment survives.'],
  illusion:['Illusion','Reappears on the next enemy turn while its summoner survives.'],
  ritual:['Ritual','Gains Strength at the end of its turn.'],
  capHit:['Chitin','Caps each instance of damage or HP loss.'],
  skittish:['Skittish','Gains Block when first attacked each turn.'],
  slippery:['Slippery','The next HP losses are reduced to 1.'],
  slow:['Slow','Takes more damage from attacks for each card cast this turn.'],
  soar:['Soaring','Takes half damage from attacks until it lands.'],
  steam:['Steam','On defeat, explodes at the end of your next turn.'],
  stock:['Stock','A reserve takes its place when it falls.'],
  suck:['Siphon','Gains Strength when an attack makes you lose HP.'],
  thorns:['Thorns','Deals damage back when hit by an attack.'],
  vigor:['Vigor','Adds damage to its next attack.'],
  rampart:['Rampart','Gives its partner Block at the start of your turn.'],
  plow:['Break Point','Loses its Strength and is interrupted below half HP.'],
  shriek:['Break Point','Its next move is interrupted below half HP.'],
  shrinkAura:['Shrinking','Your attacks deal 30% less damage while this foe is alive.'],
  nemesis:['Phase Shift','Becomes Intangible after alternating enemy turns.'],
  woundOnHit:['Barbs','Adds an obstruction when an attack makes you lose HP.'],
  slumber:['Slumber','Wakes after a set number of turns or hits that cost HP.'],
  hex:['Hex','Unspent cards are exhausted at the end of your turn.'],
  galvanic:['Galvanic','Casting a Power while this foe lives costs HP.'],
  vital:['Tainted Skills','Casting a Skill adds damage to incoming enemy attacks until your next turn.'],
  infestation:['Infested','Summons a parasite when defeated.'],
  countdown:['Escape Artist','The foe plans to escape.'],
  thievery:['Thievery','Can steal gold until it is defeated.'],
  flank:['Flanking','Its attacks hit harder while you target its partner.'],
  paperCuts:['Paper Cuts','Unblocked attacks reduce your maximum HP.'],
  sandpit:['Sinkhole','Defeat this foe before the countdown ends.'],
  intensity:['Intensity','The next decay attack affects more dice.'],
};

export const obstructions = {
  debris:['Debris','Occupies a hand slot for this turn, then goes to your discard pile.'],
  cinders:['Cinders','Deals damage at the end of your turn, then goes to your discard pile.'],
  infection:['Infection','Deals 1 damage at the end of your turn, then goes to your discard pile.'],
  hex:['Hexed Scrawl','Occupies a hand slot for this turn, then disappears.'],
};

export const playerPowers = {
  frail:['Frail','Cards grant 25% less Block.'],
  vulnerable:['Vulnerable','Enemy attacks deal 50% more damage.'],
  ringing:['Ringing','Limits the number of cards you can cast each turn.'],
  smog:['Smog','Limits the number of Skills you can cast each turn.'],
  tender:['Tender','Casting a card reduces your Strength and Dexterity for this turn.'],
  bound:['Bound','The next cards drawn each turn need a die to unlock.'],
  tainted:['Tainted','Enemy attacks deal extra damage until your next turn.'],
};

const effectIntentKinds = {
  allyBlock:'block',
  bound:'card-status', curse:'card-status', dampen:'card-status', damageOverTime:'card-status',
  hex:'card-status', infection:'card-status', stealCard:'card-status', taint:'card-status',
  constrict:'debuff', sandpit:'debuff', shrink:'debuff', shrinkAura:'debuff', shrinkHit:'debuff',
  stealDexterity:'debuff', stealGold:'debuff', stealStrength:'debuff',
  clearSoar:null,
  detonate:'detonate', escape:'escape',
};

const pressureConditions = {
  guarded: {text:'if this enemy keeps any Block', active:enemy => enemy.block > 0},
  rerolled: {text:'if you rerolled a die this turn', active:(_,battle) => (battle?.rerollsUsed ?? 0) > 0},
  unused: {text:'if you leave a loose die unused', active:(_,battle) => (battle?.dice.length ?? 0) > 0},
};

export function encounterPressure(move,enemy,battle) {
  if (!move.conditional) return undefined;
  const {kind,bonus} = move.conditional;
  const {text,active} = pressureConditions[kind];
  return {bonus, text:'+' + bonus + ' damage per hit ' + text, active:active(enemy,battle)};
}

export function intentDetails(move) {
  const groups = {};
  if (move.block) groups.block = 'Gain ' + move.block + ' Block';
  if (move.status) {
    const status = statuses[move.status.id];
    const kind = status.target === 'card' ? 'card-status' : 'dice-status';
    const target = status.target === 'card' ? (move.status.count === 1 ? 'card' : 'cards') :
      (move.status.count === 1 ? 'die' : 'dice');
    groups[kind] = status.name + ' on ' + move.status.count + ' ' + target + ' next turn';
  }
  const add = (group,text) => { groups[group] = [groups[group],text].filter(Boolean).join('. '); };
  for (const [effect,amount] of move.effects ?? []) {
    if (effect === 'allyBlock') add('block','Give allies ' + amount + ' Block');
    if (effect === 'allyStrength') add('buff','Give allies ' + amount + ' Strength');
    if (effect === 'heal') add('buff','Heal ' + amount + ' HP');
    if (effect === 'clearSoar') add('buff','Land and lose Soaring');
    if (effect === 'taint') add('card-status','Put ' + amount + ' Debris in your deck');
    if (effect === 'frail') add('debuff','Apply ' + amount + ' Frail');
    if (effect === 'vulnerable') add('debuff','Apply ' + amount + ' Vulnerable');
  }
  if (move.strength) add('buff','Gain ' + move.strength + ' Strength');
  if (move.weak) add('debuff','Apply ' + move.weak + ' Weak');
  return groups;
}

export function enemyIntentKinds(move) {
  const kinds = new Set();
  if (move.block) kinds.add('block');
  if (move.strength) kinds.add('buff');
  if (move.weak || move.sap) kinds.add('debuff');
  if (move.status) kinds.add(statuses[move.status.id].target === 'card' ? 'card-status' : 'dice-status');
  for (const [id,amount,detail] of move.effects ?? []) {
    const kind = Object.hasOwn(effectIntentKinds,id) ? effectIntentKinds[id] :
      Object.hasOwn(playerPowers,id) ? 'debuff' : 'buff';
    if (kind) kinds.add(kind);
    if (id === 'clearSoar' && move.label) kinds.add('buff');
    if ((id === 'intensify' && amount) || (id === 'sandpit' && detail !== 'substituted')) {
      kinds.add('card-status');
    }
  }
  if (move.summon) kinds.add('summon');
  if (move.transform) kinds.add('transform');
  return kinds;
}

function checkCondition(game,enemy,condition) {
  const [kind,key] = condition.split(':');
  switch (kind) {
    case 'capacity': return game.battle.enemies.filter(foe => foe.hp > 0).length < 4;
    case 'room': return game.battle.enemies.filter(foe => foe.hp > 0).length < Number(key);
    case 'ally': return game.battle.enemies.some(foe => foe !== enemy && foe.hp > 0 && (!key || foe.key === key));
    case 'underHalf': return 2 * enemy.hp < enemy.maxHp && !enemy.history.includes(key);
    case 'usedLess': return enemy.history.filter(move => move === key).length < 3;
    case 'awake': return !enemy.powers.asleep && !enemy.powers.slumber;
    case 'canSummon': return !enemy.summoned && !enemy.parent && game.battle.enemies.filter(foe => foe.hp > 0).length < 4;
    default: throw new Error('Unrecognized enemy condition ' + condition);
  }
}

export function chooseMove(game,enemy,profile,step) {
  let choice = step;
  while (profile.branches?.[choice]) {
    const branch = profile.branches[choice];
    if (!Array.isArray(branch)) {
      choice = checkCondition(game,enemy,branch.if) ? branch.then : branch.else;
      continue;
    }
    const candidates = branch.filter(([id,weight,limit]) => {
      if (!weight || (limit === 0 && enemy.history.includes(id))) return false;
      return !limit || !enemy.history.slice(-limit).every(move => move === id) || enemy.history.length < limit;
    });
    const options = candidates.length ? candidates : branch;
    let pick = game.battle.aiRng() * options.reduce((sum,[,weight]) => sum + weight,0);
    choice = (options.find(([,weight]) => (pick -= weight) < 0) ?? options.at(-1))[0];
  }
  const index = profile.moves.findIndex(move => move.id === choice);
  if (index < 0) throw new Error('Unknown enemy move ' + enemy.key + '/' + choice);
  return index;
}

export function initializeMove(game,enemy,profile) {
  if (!profile.open) return;
  const aloneNibbit = enemy.key === 'shingle-rat' && game.battle.enemies.length === 1;
  const opener = aloneNibbit ? 'BUTT' :
    Array.isArray(profile.open) ? profile.open[enemy.slot % profile.open.length] : profile.open;
  enemy.next = chooseMove(game,enemy,profile,opener);
}

export function advanceMove(game,enemy,profile,move) {
  if (!profile.open) {
    enemy.next = (enemy.next + 1) % profile.moves.length;
    return;
  }
  enemy.history.push(move.id);
  enemy.next = chooseMove(game,enemy,profile,move.next ?? move.id);
}
