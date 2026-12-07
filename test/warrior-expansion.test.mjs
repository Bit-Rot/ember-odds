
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
  const index = game.battle.hand.findIndex(card => card?.key === key);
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
