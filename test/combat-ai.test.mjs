import assert from 'node:assert/strict';
import test from 'node:test';
import {autoBattle, autoTurn, playCombatStep} from '../combat-ai.mjs';
import {planCombatAction, rerollCandidate, spareLowDie} from '../combat-planner.mjs';
import {Game, seededRandom} from '../game.mjs';

function fight(key = 'sludge', character = 'knight') {
  const game = new Game(seededRandom('battle-controls'),character);
  assert.ok(game.startBattle(key));
  return game;
}

function setTurn(game, keys, faces) {
  game.deck = keys.map(key => game.makeCard(key));
  const {battle} = game;
  battle.draw = [];
  battle.discard = [];
  battle.hand = game.deck.map(card => {
    const hand = {...card,statuses:[]};
    game.clearSockets(hand);
    return hand;
  });
  battle.dice = [];
  for (const face of faces) game.addDie(face);
}

test('the planner blocks a lethal reply unless its dice can finish the fight first', () => {
  const defend = fight();
  defend.hp = 3;
  setTurn(defend,['strike','defend'],[6]);
  assert.equal(planCombatAction(defend).index,1);
  assert.equal(autoTurn(defend),'complete');
  assert.equal(defend.phase,'battle');
  assert.equal(defend.hp,3);

  const attack = fight();
  attack.hp = 3;
  attack.battle.enemies[0].hp = 10;
  setTurn(attack,['defend','strike','strike'],[5,5]);
  assert.equal(autoTurn(attack),'complete');
  assert.equal(attack.phase,'reward');
  assert.equal(attack.battle.turn,1);
  assert.equal(attack.hp,3);
});

test('the planner can target a lethal attacker instead of a weaker enemy that is buffing', () => {
  const game = fight('serpent-ring');
  game.hp = 4;
  const [bystander,attacker,firstFallen,secondFallen] = game.battle.enemies;
  Object.assign(bystander,{hp:3,next:3});
  Object.assign(attacker,{hp:6,next:1});
  firstFallen.hp = secondFallen.hp = 0;
  setTurn(game,['strike'],[6]);
  assert.equal(planCombatAction(game).target,attacker.id);
  assert.ok(playCombatStep(game));
  assert.equal(attacker.hp,0);
  assert.equal(bystander.hp,3);
});

test('planning does not change the live state or use hidden dice and draw order', () => {
  const game = fight();
  game.battle.dice[0].statuses.push('blind');
  game.battle.dice[0].value = 1;
  const {aiRng,...battle} = game.battle;
  const before = structuredClone(battle);
  const rngControl = fight();
  const plan = planCombatAction(game);
  assert.deepEqual(battle,before);
  assert.equal(game.rng(),rngControl.rng());
  game.battle.dice[0].value = 6;
  game.battle.draw.reverse();
  assert.deepEqual(planCombatAction(game),plan);
});

test('rerolling preserves a useful die even when it is first in the tray', () => {
  const game = fight();
  setTurn(game,['anvil-drop'],[6,2]);
  assert.equal(rerollCandidate(game),game.battle.dice[1]);
});

test('the planner can reroll an expendable one before playing but saves it for an exact socket', () => {
  const game = fight();
  setTurn(game,['strike','defend'],[1,5]);
  assert.equal(spareLowDie(game,planCombatAction(game)),game.battle.dice[0]);
  setTurn(game,['strike','slingshot'],[1,5]);
  assert.equal(spareLowDie(game,planCombatAction(game)),undefined);
});

test('the planner spends the smaller die to clear Stunned and keeps the die that can win', () => {
  const game = fight();
  game.battle.enemies[0].hp = 6;
  setTurn(game,['strike'],[6,1]);
  game.battle.hand[0].statuses.push('stunned');
  const die = game.battle.dice[1];
  assert.deepEqual(planCombatAction(game).placements,[[die.id,-1]]);
  assert.equal(autoTurn(game),'complete');
  assert.equal(game.phase,'reward');
});

test('the planner takes a certain lethal cast over a Cursed copy', () => {
  const game = fight();
  game.battle.enemies[0].hp = 6;
  setTurn(game,['strike','strike'],[6]);
  game.battle.hand[0].statuses.push('cursed');
  assert.equal(planCombatAction(game).index,1);
});

test('finishing an enemy form counts as progress toward defeating the encounter', () => {
  const game = fight('rivet-crew');
  for (const enemy of game.battle.enemies) enemy.hp = 1;
  game.battle.rerolls = 0;
  setTurn(game,['strike'],[1]);
  const plan = planCombatAction(game);
  assert.ok(plan);
  const target = game.battle.enemies.find(enemy => enemy.id === plan.target);
  const before = target.powers.stock;
  assert.ok(playCombatStep(game));
  assert.equal(target.powers.stock,before - 1);
  assert.ok(target.hp > 1);
});

test('Auto turn plays exactly one turn for either character and uses existing commitments', () => {
  for (const character of ['knight','warrior']) {
    const game = fight('sludge',character);
    const {battle} = game;
    battle.enemies[0].hp = battle.enemies[0].maxHp = 100;
    if (character === 'warrior') {
      const die = battle.dice[0];
      const strike = battle.hand.findIndex(card => card?.key === 'strike');
      assert.ok(game.placeDie(die.id,strike,0));
    }
    assert.equal(autoTurn(game),'complete');
    assert.equal(game.phase,'battle');
    assert.equal(battle.turn,2);
    assert.ok(battle.enemies[0].hp < 100);
  }
  const almostWon = fight();
  almostWon.battle.enemies[0].hp = 1;
  assert.equal(autoTurn(almostWon),'complete');
  assert.equal(almostWon.phase,'reward');
  assert.equal(almostWon.battle.turn,1);
});

test('Auto turn completes pending discards and keeps choices the player already selected', () => {
  const game = fight();
  const {battle} = game;
  battle.pending = {candidates:[0,1], selected:new Set([0]), min:1, max:1};
  const actions = [];
  assert.ok(playCombatStep(game,action => actions.push(action)));
  assert.deepEqual(actions,['confirm-discard']);
  assert.equal(battle.pending,null);

  battle.pending = {candidates:[0,1], selected:new Set(), min:1, max:1};
  battle.enemies[0].hp = 100;
  assert.equal(autoTurn(game),'complete');
  assert.equal(game.phase,'battle');
  assert.equal(battle.turn,2);
  assert.equal(battle.pending,null);
});

test('Auto battle stops on victory, defeat, or escape and does not claim rewards', () => {
  const winner = fight();
  assert.equal(autoBattle(winner),'complete');
  assert.equal(winner.phase,'reward');
  assert.equal(winner.rewardCards.length,3);
  assert.equal(winner.rewardCard,null);
  assert.equal(winner.gold,99);
  assert.equal(winner.rewardGoldClaimed,false);
  assert.equal(winner.deck.length,9);
  assert.ok(winner.takeRewardGold());
  assert.equal(winner.takeRewardGold(),false);

  const loser = fight();
  loser.hp = 1;
  loser.battle.dice = [];
  loser.battle.enemies[0].hp = 100;
  loser.battle.enemies[0].strength = 100;
  assert.equal(autoBattle(loser),'complete');
  assert.equal(loser.phase,'defeat');
  assert.equal(loser.rewardCards,undefined);

  const escaped = fight();
  Object.assign(escaped.battle.enemies[0],{hp:0,escaped:true});
  assert.equal(autoBattle(escaped),'complete');
  assert.equal(escaped.phase,'map');
  assert.equal(escaped.rewardCards,undefined);
});

test('automation hands control back when a discard cannot finish or the decision budgets are reached', () => {
  const stalled = fight();
  stalled.battle.pending = {candidates:[], selected:new Set(), min:1, max:1};
  assert.equal(autoBattle(stalled),'stalled');
  assert.equal(stalled.phase,'battle');
  assert.equal(stalled.battle.turn,1);

  const busy = fight();
  busy.battle.hand.fill(null);
  let decisions = 0;
  busy.reroll = () => { decisions++; return busy.battle.dice[0]; };
  assert.equal(autoTurn(busy),'complete');
  assert.equal(decisions,64);
  assert.equal(busy.battle.turn,2);

  const endless = fight();
  endless.battle.hand.fill(null);
  endless.enemyTurn = () => {};
  assert.equal(autoBattle(endless),'limit');
  assert.equal(endless.phase,'battle');
  assert.equal(endless.battle.turn,101);
  assert.equal(endless.rewardCards,undefined);
});

test('Win fight applies normal, elite, and event rewards exactly once', () => {
  for (const key of ['sludge','serpent-ring','foundry-duel']) {
    const game = fight(key);
    game.hp = 20;
    const {battle} = game;
    battle.pending = {candidates:[0], selected:new Set(), min:1, max:1};
    Object.assign(battle.enemies[0],{stolenGold:7,revive:1,fuse:1,form:'ignored'});
    if (battle.enemies.length > 1) Object.assign(battle.enemies[1],{hp:0,escaped:true,stolenGold:4});
    assert.ok(game.winFight());
    assert.equal(game.phase,'reward');
    assert.equal(game.hp,20);
    assert.equal(game.rewardCards.length,3);
    assert.equal(game.gold,106);
    assert.equal(battle.pending,null);
    assert.ok(battle.enemies.every(enemy => !enemy.hp && !enemy.revive && !enemy.fuse && !enemy.form));
    const {rewardCards, rewardGold, rewardRelic} = game;
    assert.equal(game.winFight(),false);
    assert.equal(game.rewardCards,rewardCards);
    assert.equal(game.rewardGold,rewardGold);
    assert.equal(game.rewardRelic,rewardRelic);
    assert.equal(game.gold,106);
    assert.equal(!!game.rewardRelic,battle.kind === 'elite');
    assert.ok(game.takeRewardGold());
    assert.equal(game.takeRewardGold(),false);
  }
});

test('Win fight clears boss phases and routes through the usual act rewards or campaign victory', () => {
  for (const [turn,relic] of [[16,'emberCore'],[32,'forgeCore'],[48,undefined]]) {
    const game = new Game(seededRandom('boss-controls'));
    game.map.turn = turn - 1;
    assert.ok(game.startBoss());
    game.hp = 10;
    Object.assign(game.battle.enemies[0],{hp:0,form:'ignored',fuse:1});
    assert.ok(game.winFight());
    assert.equal(game.rewardRelic,relic);
    if (turn < 48) {
      assert.equal(game.phase,'reward');
      assert.equal(game.hp,game.maxHp);
      assert.equal(game.rewardCards.length,3);
    } else {
      assert.equal(game.phase,'victory');
      assert.equal(game.rewardCards,undefined);
    }
    assert.equal(game.winFight(),false);
  }
});
