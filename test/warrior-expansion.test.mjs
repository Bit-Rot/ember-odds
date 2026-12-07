
import assert from 'node:assert/strict';
import test from 'node:test';
import {cards, characters} from '../content.mjs';
import {Game, seededRandom} from '../game.mjs';
import {gameSpec, PlaySession} from '../tools/playtest-game.mjs';

function fight(encounter, ...keys) {
  const game = new Game(seededRandom('warrior-expansion'),'warrior');
  game.deck = keys.map(key => game.makeCard(key.replace(/\+$/,''),key.endsWith('+')));
  game.startBattle(encounter);
  game.battle.dice = [];
  for (const enemy of game.battle.enemies) {
    enemy.hp = enemy.maxHp = 100;
    enemy.block = 0;
  }
  return game;
}

function indexOf(game,key) {
  const upgraded = key.endsWith('+');
  const name = upgraded ? key.slice(0,-1) : key;
  const index = game.battle.hand.findIndex(card => card?.key === name && (!upgraded || card.up));
  assert.ok(index >= 0, key + ' should be in hand');
  return index;
}

function cast(game,key,...faces) {
  const index = indexOf(game,key);
  for (let i = 0; i < faces.length; i++) {
    const face = faces[i];
    assert.ok(game.placeDie(game.addDie(face).id,index,i),key + ' should accept ' + face);
  }
  assert.ok(game.play(index),key + ' should resolve');
}

function countdown(game,key,...faces) {
  const index = indexOf(game,key);
  for (const face of faces) assert.ok(game.placeDie(game.addDie(face).id,index,0));
}

function assertPool(keys, rarity) {
  for (const key of keys) {
    assert.equal(cards[key].rarity,rarity,key);
    assert.ok(characters.warrior.pool[rarity].includes(key),key);
    assert.ok(!Object.values(characters.knight.pool).flat().includes(key),key);
  }
}

test('Strength and early Sixes cards are offered only to Warrior', () => {
  assertPool(['bellows-guard','furnace-pin'],'common');
  assertPool(['raking-cut'],'uncommon');
});

test('Bellows Guard primes separate Raking Cut hits on one target and expires next turn', () => {
  for (const up of [false,true]) {
    const suffix = up ? '+' : '';
    const game = fight('shingle-pack','bellows-guard'+suffix,'raking-cut'+suffix);
    const {battle} = game;
    const target = battle.enemies.find(enemy => enemy.id === battle.target);
    const [other] = battle.enemies.filter(enemy => enemy.id !== battle.target);
    target.block = 4;
    battle.strength = 1;
    cast(game,'bellows-guard',1);
    assert.equal(battle.tempStrength,1);
    assert.equal(battle.block,up ? 5 : 3);
    cast(game,'raking-cut',2);
    assert.equal(target.hp,100 - (2 * (up ? 5 : 4) - 4));
    assert.equal(other.hp,100);
    assert.equal(battle.block,up ? 7 : 5);
    assert.ok(game.endTurn());
    assert.equal(battle.tempStrength,0);
    assert.equal(battle.strength,1);
  }
});

test('Furnace Pin turns a converted six into damage and Block and enables Set Stance', () => {
  const game = fight('sludge','hot-rivet','furnace-pin+','set-stance');
  cast(game,'hot-rivet',5);
  game.battle.block = 0;
  game.battle.cardBlockGained = false;
  const [six] = game.battle.dice;
  assert.equal(six.value,6);
  const pin = indexOf(game,'furnace-pin');
  assert.ok(game.placeDie(six.id,pin,0));
  assert.ok(game.play(pin));
  assert.equal(game.battle.enemies[0].hp,93);
  assert.equal(game.battle.block,5);
  cast(game,'set-stance',1);
  assert.equal(game.battle.block,13);
  const withoutSix = fight('sludge','furnace-pin');
  cast(withoutSix,'furnace-pin',4);
  assert.equal(withoutSix.battle.enemies[0].hp,95);
  assert.equal(withoutSix.battle.block,0);
});


test('playtest metrics report the committed face, Strength and realized multi-hit damage', () => {
  const spec = gameSpec('warrior-expansion-metrics',{},{
    encounter:'gremlin',deck:['bellows-guard','raking-cut'],
  });
  const session = new PlaySession(spec,{commit:'test'},true);
  const {game} = session;
  game.battle.dice = [];
  cast(game,'bellows-guard',1);
  cast(game,'raking-cut',2);
  const effects = session.metricsRecord({label:'test',policy:'fixture',combat:'manual'},session.result()).cardEffects;
  const primer = effects.find(effect => effect.key === 'bellows-guard');
  const payoff = effects.find(effect => effect.key === 'raking-cut');
  assert.deepEqual(primer.faces,[1]);
  assert.equal(primer.tempStrengthGranted,1);
  assert.deepEqual(payoff.faces,[2]);
  assert.equal(payoff.hits,2);
  assert.equal(payoff.targetHpLost,6);
});

test('reroll riders use strongest pending floor and Strength once', () => {
  const game = fight('sludge','safe-roll+','sure-footing','calibrated-grip+','calibrated-grip');
  const {battle} = game;
  game.rng = () => 0;
  cast(game,'safe-roll',1);
  cast(game,'sure-footing',3);
  cast(game,'calibrated-grip+',2);
  cast(game,'calibrated-grip',2);
  assert.equal(battle.rerollFloor,4);
  assert.equal(battle.rerollStrength,2);
  const replacement = game.reroll(game.addDie(6).id);
  assert.equal(replacement.value,4);
  assert.equal(battle.tempStrength,2);
  assert.equal(battle.rerollFloor,0);
  assert.equal(battle.rerollStrength,0);
  assert.ok(game.endTurn());
  assert.equal(battle.tempStrength,0);
});

test('Calibration Press uses the strongest copy and a same-face first roll uses the turn trigger', () => {
  const game = fight('sludge','calibration-press+','calibration-press','half-moon-charm');
  const {battle} = game;
  const project = battle.hand[indexOf(game,'half-moon-charm')];
  cast(game,'calibration-press',2,1);
  cast(game,'calibration-press',2,1);
  assert.equal(battle.powers.calibrationPress,3);
  game.rng = () => 0;
  battle.rerolls = 2;
  assert.equal(game.reroll(game.addDie(1).id).value,1);
  assert.ok(game.reroll(game.addDie(2).id));
  assert.equal(project.progress[0],0);
  assert.ok(game.endTurn());
  assert.ok(game.reroll(game.addDie(2).id));
  assert.equal(project.progress[0],3);
});

test('Furnace Relay does not trigger on its installation or more than once per turn', () => {
  const game = fight('sludge','furnace-relay','hammer','furnace-pin','strike');
  const {battle} = game;
  countdown(game,'furnace-relay',6,4);
  cast(game,'furnace-relay');
  assert.equal(battle.tempStrength,0);
  assert.equal(battle.block,0);
  cast(game,'hammer',6);
  assert.equal(battle.enemies[0].hp,88);
  assert.equal(battle.tempStrength,1);
  assert.equal(battle.block,2);
  cast(game,'furnace-pin',6);
  assert.equal(battle.enemies[0].hp,82);
  assert.equal(battle.tempStrength,1);
  assert.equal(battle.block,7);
  assert.ok(game.endTurn());
  assert.equal(battle.relayTriggered,false);
  cast(game,'strike',6);
  assert.equal(battle.tempStrength,1);
  assert.equal(battle.block,2);
});

test('Guardbreak Forge pays once under Fury and signals prior Block spending', () => {
  const game = fight('sludge','guardbreak-forge','close-the-gap','quench-plate');
  const {battle} = game;
  battle.block = 7;
  battle.fury = 1;
  cast(game,'guardbreak-forge',2,4);
  assert.equal(battle.block,3);
  assert.equal(battle.enemies[0].hp,68);
  assert.equal(battle.enemies[0].vulnerable,4);
  cast(game,'close-the-gap',3);
  assert.equal(battle.enemies[0].weak,1);
  cast(game,'quench-plate',4);
  assert.equal(battle.block,11);
});

test('Piston Engine pays only the strongest copy per turn, including indirect countdown advances', () => {
  const game = fight('sludge','piston-engine+','piston-engine','tension-bar','buckler','fuse-strike');
  const {battle} = game;
  cast(game,'piston-engine+',2,4);
  cast(game,'piston-engine',2,4);
  assert.equal(battle.rerolls,1);
  assert.equal(battle.tempStrength,0);
  battle.block = 5;
  battle.fury = 1;
  cast(game,'tension-bar',5);
  assert.equal(battle.block,13);
  assert.equal(battle.tempStrength,2);
  assert.equal(battle.rerolls,2);
  const unfinished = game.closestCountdown();
  assert.ok(unfinished);
  game.advanceCountdown(unfinished.card,unfinished.socket,unfinished.remaining);
  assert.equal(battle.rerolls,2);
  assert.equal(battle.tempStrength,2);
  assert.ok(game.endTurn());
  assert.equal(battle.pistonTriggered,false);
  assert.equal(battle.tempStrength,0);
});

test('Tension Bar keeps Block without a project and cannot spend an odd remainder', () => {
  const noProject = fight('sludge','tension-bar+');
  noProject.battle.block = 4;
  cast(noProject,'tension-bar',5);
  assert.equal(noProject.battle.block,12);
  assert.equal(noProject.battle.cardBlockSpent,false);
  const game = fight('sludge','tension-bar','fuse-strike');
  game.battle.block = 1;
  const project = game.closestCountdown();
  cast(game,'tension-bar',5);
  assert.equal(game.battle.block,7);
  assert.equal(project.card.progress[0],0);
});

test('Exert conversions return the right committed die and keep its identity', () => {
  for (const [key,faces,shown, block] of [
    ['locksmiths-brace+',[5,1],6,12],['return-spring+',[4],2,6],
  ]) {
    const game = fight('sludge',key,'strike');
    const index = indexOf(game,key);
    const dice = faces.map(face => game.addDie(face));
    for (let socket = 0; socket < dice.length; socket++) {
      assert.ok(game.placeDie(dice[socket].id,index,socket));
    }
    assert.ok(game.play(index));
    assert.equal(game.battle.block,block);
    assert.deepEqual(game.battle.dice,[{...dice.at(-1),value:shown}]);
    assert.ok(game.battle.waiting.has(index));
  }
});

test('Whirlwind uses temporary and lasting Strength on every stacked hit against every live target', () => {
  const game = fight('shingle-pack','whirlwind','redline');
  const {battle} = game;
  battle.strength = 1;
  const whirl = indexOf(game,'whirlwind');
  assert.ok(game.placeDie(game.addDie(6).id,whirl,0));
  assert.ok(game.endTurn());
  for (const key of ['redline','whirlwind']) battle.hand[indexOf(game,key)].statuses = [];
  for (const enemy of battle.enemies) enemy.block = 0;
  battle.weak = 0;
  cast(game,'redline',2,1);
  assert.equal(battle.tempStrength,2);
  assert.ok(game.placeDie(game.addDie(6).id,whirl,0));
  const hpBefore = battle.enemies.map(enemy => enemy.hp);
  assert.ok(game.play(whirl));
  assert.deepEqual(battle.enemies.map((enemy,i) => hpBefore[i] - enemy.hp),[18,18,18]);
});
