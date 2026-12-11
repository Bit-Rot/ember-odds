import assert from 'node:assert/strict';
import test from 'node:test';
import {foes} from '../encounters.mjs';
import {Game,enemyIntent,seededRandom} from '../game.mjs';

function setup(key, relics = [], pools = [key]) {
  const game = new Game(seededRandom('effects'));
  game.deck = pools.map(entry => game.makeCard(entry));
  for (const relic of relics) game.addRelic(relic);
  game.startBattle('sludge');
  const battle = game.battle;
  battle.enemies[0].hp = 250;
  const index = battle.hand.findIndex(card => card?.key === key);
  return {game,battle,index,card:battle.hand[index],enemy:battle.enemies[0]};
}

test('status intents resolve after refill, freeze the highest ties in roll order and keep Blind off Frozen dice', () => {
  const {game,battle} = setup('strike',['opening','emberCore','forgeCore'],Array(7).fill('strike'));
  assert.equal(battle.dice.length,6);
  const {moves} = foes['mortar-abbot'];
  const moveIndex = moves.findIndex(move => move.status?.id === 'stunned');
  game.startBattle('mortar-abbot');
  const next = game.battle;
  next.enemies[0].next = moveIndex;
  next.waiting.add(0);
  next.exerted.push(game.deck.at(-1));
  next.hand[0] = null;
  const faces = [.99,.99,.8,0,0.34];
  game.rng = () => faces.shift() ?? 0;
  next.statusQueue.push({id:'blind',count:5},{id:'frozen',count:2},{id:'cursed',count:6});
  game.endTurn();
  assert.equal(next.hand.filter(Boolean).length,6);
  assert.ok(next.hand[0].statuses.includes('cursed'));
  assert.equal(next.hand.filter(card => card.statuses.includes('stunned')).length,3);
  assert.deepEqual(next.dice.map(die => die.value),[1,1,5,1,3]);
  assert.deepEqual(next.dice.map(die => die.statuses),[['frozen'],['frozen'],['blind'],['blind'],['blind']]);
  assert.deepEqual(next.statusQueue,[]);
});

test('Cursed spends a reusable card on fizzle, resolves on the other half, and expires on an unplayed card', () => {
  const {game,battle,index,card,enemy} = setup('dagger',[],['dagger','defend']);
  game.rng = () => .49;
  card.statuses.push('cursed');
  const die = game.addDie(2);
  const hp = enemy.hp;
  assert.ok(game.placeDie(die.id,index,0));
  assert.ok(game.play(index));
  assert.notEqual(battle.hand[index],card);
  assert.equal(game.findDie(die.id),null);
  assert.equal(enemy.hp,hp);
  const other = setup('dagger');
  other.game.rng = () => .5;
  other.card.statuses.push('cursed');
  assert.ok(other.game.placeDie(other.game.addDie(3).id,other.index,0));
  assert.ok(other.game.play(other.index));
  assert.equal(other.enemy.hp,247);
  assert.equal(other.battle.hand[other.index],other.card);
  const defend = battle.hand.find(hand => hand?.key === 'defend');
  defend.statuses.push('cursed');
  game.endTurn();
  assert.deepEqual(defend.statuses,[]);
});

test('card Burn and die Burn trigger on use, and a stun payment spends only the die', () => {
  const {game,battle,index,card,enemy} = setup('strike');
  card.statuses.push('stunned','cardBurn');
  const payment = game.addDie(4,['dieBurn','ghost','blind']);
  assert.equal(game.placeDie(payment.id,index,0),false);
  assert.ok(game.placeDie(payment.id,index,-1));
  assert.equal(game.hp,46);
  assert.equal(battle.hand[index],card);
  assert.deepEqual(card.statuses,['cardBurn']);
  assert.equal(battle.exhaust.length,0);
  assert.equal(game.findDie(payment.id),null);
  const attack = game.addDie(4,['dieBurn']);
  assert.ok(game.placeDie(attack.id,index,0));
  assert.equal(game.hp,44);
  assert.equal(game.reroll(attack.id),false);
  assert.ok(game.play(index));
  assert.equal(game.hp,42);
  assert.equal(enemy.hp,246);
});

test('Block absorbs Die Burn, while Card Burn still bypasses Block', () => {
  for (const [block,remainingBlock,hp] of [[1,0,47],[4,2,48]]) {
    const {game,battle,index,card} = setup('strike');
    battle.block = block;
    card.statuses.push('cardBurn');
    assert.ok(game.placeDie(game.addDie(4,['dieBurn']).id,index,0));
    assert.equal(game.hp,hp);
    assert.equal(battle.block,remainingBlock);
    assert.ok(game.play(index));
    assert.equal(game.hp,hp - 2);
    assert.equal(battle.block,remainingBlock);
  }
});

test('Blind fails immediately on a mismatched commit, spending the card and its locked dice', () => {
  const {game,battle,index,card,enemy} = setup('sine-wave');
  const first = game.addDie(2);
  const blind = game.addDie(6,['blind','ghost','dieBurn']);
  assert.ok(game.placeDie(first.id,index,0));
  assert.ok(game.canPlace(blind.id,index,1));
  assert.ok(game.placeDie(blind.id,index,1));
  assert.equal(game.hp,46);
  assert.equal(enemy.hp,250);
  assert.match(battle.line,/Blind/);
  assert.equal(game.findDie(blind.id),null);
  assert.equal(game.findDie(first.id),null);
  assert.ok(battle.ghostCards.has(card.id));
  assert.equal(battle.exhaust.length,0);
  assert.equal(game.play(index),false);

  const match = setup('sine-wave');
  assert.ok(match.game.placeDie(match.game.addDie(4,['blind']).id,match.index,0));
  assert.ok(match.game.placeDie(match.game.addDie(4).id,match.index,1));
  assert.ok(match.game.play(match.index));
  assert.equal(match.battle.exerted[0].key,'sine-wave');
  assert.ok(match.battle.waiting.has(match.index));
});

test('countdown commitment reveals Blind progress and marks Ghost across turns', () => {
  const {game,index,card,battle,enemy} = setup('boulder',['chemical']);
  assert.ok(game.placeDie(game.addDie(1,['blind']).id,index,0));
  assert.equal(game.remaining(card),7);
  assert.equal(game.play(index),false);
  assert.ok(game.placeDie(game.addDie(4,['dieBurn','ghost']).id,index,0));
  assert.equal(game.hp,46);
  const incoming = enemyIntent(enemy,battle).damage;
  game.endTurn();
  assert.equal(game.hp,46 - incoming);
  assert.equal(battle.exhaust.length,0);
  assert.equal(game.remaining(card),1);
  assert.equal(card.sockets[0].length,2);
  assert.ok(game.placeDie(game.addDie(2).id,index,0));
  assert.ok(game.play(index));
  assert.equal(battle.exhaust[0],card);
  assert.equal(enemy.hp,244);
});

test('Ghost marks one card copy through discard and redraw and exhausts it on cast', () => {
  const {game,battle,index,card} = setup('strike',[],['strike','reset']);
  game.rng = () => .999;
  const ghost = game.addDie(6,['ghost']);
  assert.ok(game.placeDie(ghost.id,index,0));
  const reset = battle.hand.findIndex(hand => hand?.key === 'reset');
  assert.ok(game.placeDie(game.addDie(2).id,reset,0));
  assert.ok(game.play(reset));
  assert.ok(game.toggleDiscard(index));
  assert.ok(game.confirmDiscard());
  assert.equal(game.findDie(ghost.id),null);
  assert.equal(battle.exhaust.length,0);
  const redrawn = battle.hand.findIndex(hand => hand?.id === card.id);
  assert.notEqual(redrawn,-1);
  assert.notEqual(battle.hand[redrawn],card);
  assert.ok(game.placeDie(game.addDie(3).id,redrawn,0));
  assert.ok(game.play(redrawn));
  assert.deepEqual(battle.exhaust.map(hand => hand.id),[card.id]);
});

test('reroll preserves non-Frozen effects and the satchel carries only loose dice', () => {
  const {game,battle,index} = setup('strike',['reserve']);
  battle.dice = [];
  const frozen = game.addDie(1,['frozen','dieBurn','ghost']);
  game.rng = () => .9;
  const rerolled = game.reroll(frozen.id);
  assert.equal(rerolled.value,6);
  assert.deepEqual(rerolled.statuses,['dieBurn','ghost']);
  assert.equal(game.hp,48);
  const blind = game.addDie(4,['blind']);
  assert.ok(game.placeDie(blind.id,index,0));
  assert.equal(game.reroll(blind.id),false);
  game.addDie(3);
  const incoming = enemyIntent(battle.enemies[0],battle).damage;
  game.endTurn();
  assert.deepEqual(battle.dice.slice(3).map(die => [die.value,die.statuses]),[[6,[]],[3,[]]]);
  assert.equal(battle.hand[index].sockets[0][0],blind);
  assert.equal(game.hp,48 - incoming);
});
