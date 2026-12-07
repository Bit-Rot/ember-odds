import assert from 'node:assert/strict';
import test from 'node:test';
import {cards, characters} from '../content.mjs';
import {foes} from '../encounters.mjs';
import {Game, canUpgrade, enemyIntent, seededRandom} from '../game.mjs';
import {PlaySession, gameSpec} from '../tools/playtest-game.mjs';
import {replayEngine} from '../tools/playtest-results.mjs';

const commons = ['hot-rivet','fuse-strike','shield-hook','salvage-guard','wide-arc'];
const uncommons = ['tempered-edge','signal-hammer','set-stance','second-spark','clockwork-clamp'];

function arrange(game, names) {
  game.deck = names.map(key => game.makeCard(key.replace(/\+$/,''),key.endsWith('+')));
  game.battle.hand.fill(null);
  game.battle.draw = [...game.deck].reverse();
  for (let index = 0; index < game.deck.length; index++) game.fill(index);
  for (const enemy of game.battle.enemies) {
    enemy.hp = enemy.maxHp = 200;
    enemy.block = 0;
  }
}

function fight(names, encounter = 'sludge') {
  const game = new Game(seededRandom('wave-one'),'warrior');
  game.startBattle(encounter);
  arrange(game,names);
  return game;
}

const at = (game, key) => game.battle.hand.findIndex(card => card?.key === key);

function cast(game, key, value, socket = 0) {
  const index = at(game,key);
  if (value !== undefined) assert.ok(game.placeDie(game.addDie(value).id,index,socket),key + ' socket');
  assert.ok(game.play(index),key + ' cast');
}

test('wave one adds five commons and five uncommons to Warrior only', () => {
  const {pool, starters} = characters.warrior;
  assert.deepEqual(Object.values(pool).map(list => list.length),[14,20,15]);
  assert.deepEqual(Object.values(pool).flat().length,new Set(Object.values(pool).flat()).size);
  for (const [rarity, keys] of [['common',commons],['uncommon',uncommons]]) {
    for (const key of keys) {
      assert.equal(cards[key].rarity,rarity);
      assert.ok(pool[rarity].includes(key));
      assert.ok(canUpgrade({key}));
      assert.ok(!starters.includes(key));
      assert.ok(!Object.values(characters.knight.pool).flat().includes(key));
    }
  }
});

test('Hot Rivet returns the converted die and Exerts, then Tempered Edge rewards the six', () => {
  for (const up of [false,true]) {
    const suffix = up ? '+' : '';
    const game = fight(['hot-rivet' + suffix,'tempered-edge' + suffix]);
    const die = game.addDie(5,['frozen']);
    assert.equal(game.canPlace(game.addDie(4).id,0,0),false);
    assert.ok(game.placeDie(die.id,0,0));
    assert.ok(game.play(0));
    assert.equal(game.battle.block,up ? 4 : 2);
    assert.equal(game.battle.waiting.has(0),true);
    assert.ok(game.battle.dice.includes(die));
    assert.equal(die.value,6);
    assert.deepEqual(die.statuses,['frozen']);
    assert.ok(game.placeDie(die.id,1,0));
    assert.ok(game.play(1));
    assert.equal(game.battle.enemies[0].hp,up ? 192 : 194);
    assert.equal(game.battle.enemies[0].weak,1);
  }
  const game = fight(['tempered-edge']);
  cast(game,'tempered-edge',4);
  assert.equal(game.battle.enemies[0].weak,0);
});

test('Shield Hook spends actual Block once through Fury', () => {
  const game = fight(['shield-hook+','set-stance+']);
  game.battle.block = 1;
  game.battle.fury = 1;
  cast(game,'shield-hook',4);
  assert.equal(game.battle.enemies[0].hp,188);
  assert.equal(game.battle.block,0);
  cast(game,'set-stance',1);
  assert.equal(game.battle.block,6);
  const capped = fight(['shield-hook']);
  capped.battle.block = 7;
  cast(capped,'shield-hook',3);
  assert.equal(capped.battle.block,4);
  assert.equal(capped.battle.enemies[0].hp,191);

  const charge = fight(['iron-charge','set-stance']);
  charge.advanceCountdown(charge.battle.hand[0],0,9);
  charge.battle.block = 1;
  cast(charge,'iron-charge');
  assert.equal(charge.battle.block,0);
  assert.equal(charge.battle.cardBlockGained,false);
  cast(charge,'set-stance',1);
  assert.equal(charge.battle.block,4);
});

test('Set Stance counts earlier Block card plays through spending and resets each turn', () => {
  const game = fight(['defend','shield-hook','set-stance+']);
  cast(game,'defend',2);
  cast(game,'shield-hook',1);
  assert.equal(game.battle.block,0);
  cast(game,'set-stance',1);
  assert.equal(game.battle.block,10);
  game.battle.powers.shields = true;
  game.startTurn();
  assert.equal(game.battle.block,10);
  assert.equal(game.battle.cardBlockGained,false);
  game.battle.fury = 1;
  cast(game,'set-stance',1);
  assert.equal(game.battle.block,22);
});

test('Fuse Strike activates Signal Hammer at completion and the bonus resets next turn', () => {
  const game = fight(['fuse-strike+','signal-hammer+','signal-hammer']);
  const fuse = game.battle.hand[0];
  assert.ok(game.placeDie(game.addDie(1).id,0,0));
  assert.equal(game.battle.countdownsCompleted,0);
  assert.ok(game.placeDie(game.addDie(3).id,0,0));
  assert.equal(game.battle.countdownsCompleted,1);
  game.advanceCountdown(fuse,0,3);
  assert.equal(game.battle.countdownsCompleted,1);
  cast(game,'signal-hammer',1);
  assert.equal(game.battle.enemies[0].hp,189);
  cast(game,'fuse-strike');
  assert.equal(game.battle.enemies[0].hp,181);
  game.startTurn();
  assert.equal(game.battle.countdownsCompleted,0);
  cast(game,'signal-hammer',1);
  assert.equal(game.battle.enemies[0].hp,175);
});

test('reroll payoffs count used rerolls and cap attack damage at two rerolls', () => {
  const game = fight(['salvage-guard+','second-spark+','second-spark']);
  game.battle.rerolls = 4;
  cast(game,'salvage-guard',3);
  assert.equal(game.battle.block,4);
  for (let i = 0; i < 3; i++) assert.ok(game.reroll(game.battle.dice[0].id));
  assert.equal(game.battle.rerollsUsed,3);
  cast(game,'second-spark',3);
  assert.equal(game.battle.enemies[0].hp,190);
  game.startTurn();
  assert.equal(game.battle.rerollsUsed,0);
  assert.ok(game.reroll(game.battle.dice[0].id));
  cast(game,'second-spark',3);
  assert.equal(game.battle.enemies[0].hp,182);
  const guard = fight(['salvage-guard']);
  assert.ok(guard.reroll(guard.battle.dice[0].id));
  cast(guard,'salvage-guard',2);
  assert.equal(guard.battle.block,6);
});

test('Clockwork Clamp advances the leftmost shortest Countdown without triggering die commits', () => {
  const game = fight(['clockwork-clamp+','siege-engine','fuse-strike']);
  const [,siege,fuse] = game.battle.hand;
  game.advanceCountdown(siege,0,6);
  game.advanceCountdown(siege,1,6);
  game.advanceCountdown(fuse,0,2);
  Object.assign(game.battle.powers,{watchtower:3,echo:1,spillover:1});
  assert.ok(game.reroll(game.battle.dice[0].id));
  cast(game,'clockwork-clamp',1);
  assert.deepEqual(siege.progress,[8,6]);
  assert.deepEqual(fuse.progress,[2]);
  assert.equal(game.battle.enemies[0].hp,195);
  assert.equal(game.battle.countdownsCompleted,1);
  assert.equal(game.battle.block,3);
});

test('Wide Arc hits all living enemies once with an even die', () => {
  for (const up of [false,true]) {
    const game = fight([up ? 'wide-arc+' : 'wide-arc'],'shingle-pack');
    assert.equal(game.canPlace(game.addDie(1).id,0,0),false);
    cast(game,'wide-arc',2);
    assert.deepEqual(game.battle.enemies.map(enemy => enemy.hp),Array(3).fill(up ? 195 : 196));
  }
});

test('playtest metrics attribute Set Stance bonuses and converted sixes to their sources', () => {
  const spec = gameSpec('wave-metrics',{},{
    encounter:'sludge', deck:['hot-rivet','sundering-strike','shield-hook','set-stance'],
  });
  const session = new PlaySession(spec,null,true);
  const {game} = session;
  arrange(game,spec.fixture.deck);
  game.battle.block = 2;
  cast(game,'shield-hook',1);
  cast(game,'hot-rivet',5);
  cast(game,'set-stance',1);
  const six = game.battle.dice.at(-1);
  const index = at(game,'sundering-strike');
  assert.ok(game.placeDie(six.id,index,0));
  assert.ok(game.play(index));
  const {cardEffects} = session.metricsRecord({label:'wave-fixture'},session.result());
  assert.equal(cardEffects.find(card => card.key === 'shield-hook').blockSpent,2);
  const stance = cardEffects.find(card => card.key === 'set-stance');
  assert.equal(stance.bonus,true);
  assert.deepEqual(stance.enablers,['hot-rivet']);
  assert.equal(cardEffects.find(card => card.key === 'sundering-strike').fromHotRivet,true);
});

test('wave two cards enter only the Warrior offer pool and are upgradeable', () => {
  const expansion = {uncommon:['workbench','forge-tongs','follow-through','hilt-check','safe-roll'],
    rare:['counterweight','pressure-bell','catch-tray']};
  for (const [rarity, keys] of Object.entries(expansion)) {
    for (const key of keys) {
      assert.equal(cards[key].rarity,rarity);
      assert.ok(characters.warrior.pool[rarity].includes(key));
      assert.ok(!characters.knight.pool[rarity].includes(key));
      assert.ok(!characters.warrior.starters.includes(key));
      assert.ok(canUpgrade({key}));
    }
  }
});

test('Workbench protects commitments, replaces one card, and can skip the discard', () => {
  for (const skip of [false,true]) {
    const game = fight(['workbench+','fuse-strike','defend']);
    const spare = game.makeCard('strike');
    game.deck.push(spare);
    game.battle.draw.push(spare);
    game.advanceCountdown(game.battle.hand[1],0,1);
    const dice = game.battle.dice.length;
    cast(game,'workbench',3);
    assert.equal(game.battle.block,3);
    assert.equal(game.battle.dice.length,dice);
    assert.ok(game.battle.waiting.has(0));
    assert.deepEqual(game.battle.pending.candidates,[2]);
    assert.equal(game.toggleDiscard(1),false);
    assert.equal(game.confirmDiscard(),false);
    assert.ok(game.toggleDiscard(2));
    assert.ok(game.confirmDiscard(skip));
    assert.equal(game.battle.pending,null);
    assert.equal(game.battle.dice.length,dice);
    assert.equal(game.battle.hand[2].key,skip ? 'defend' : 'strike');
  }
  const committed = fight(['workbench','defend']);
  assert.ok(committed.placeDie(committed.addDie(2).id,1,0));
  cast(committed,'workbench',1);
  assert.equal(committed.battle.pending,null);
});

test('Workbench Skip is available and replayable through the playtest protocol', () => {
  let session, bench, die;
  for (let i = 0; i < 20; i++) {
    session = new PlaySession(gameSpec('bench-' + i,{},{
      encounter:'sludge',deck:['workbench','defend','strike','strike','strike','strike','strike'],
    }),null,true);
    bench = session.game.battle.hand.find(card => card?.key === 'workbench');
    die = session.game.battle.dice.find(item => item.value <= 2);
    if (bench && die) break;
  }
  assert.ok(bench && die);
  const act = id => {
    const reply = session.act(id,session.serial);
    assert.equal(reply.error,undefined);
    return reply;
  };
  act('place:' + die.id + ':' + bench.id + ':0');
  const {actions} = act('play:' + bench.id);
  assert.ok(actions.includes('skip-discard'));
  assert.ok(!actions.includes('confirm-discard'));
  act('skip-discard');
  const {cardEffects} = session.metricsRecord({label:'skip'},session.result());
  assert.ok(cardEffects.some(card => card.key === 'workbench' && card.choice === 'skip'));
  assert.ok(replayEngine(session.trace).ok);
});

test('Forge Tongs pays before granting Block and makes a returned die usable for Set Stance', () => {
  const game = fight(['forge-tongs+','set-stance']);
  game.battle.block = 1;
  const die = game.addDie(2);
  assert.ok(game.placeDie(die.id,at(game,'forge-tongs'),0));
  assert.ok(game.play(at(game,'forge-tongs')));
  assert.equal(game.battle.block,4);
  assert.ok(game.battle.cardBlockGained);
  assert.equal(die.value,3);
  assert.ok(game.battle.dice.includes(die));
  assert.ok(game.placeDie(die.id,at(game,'set-stance'),0));
  assert.ok(game.play(at(game,'set-stance')));
  assert.equal(game.battle.block,12);
  const noBlock = fight(['forge-tongs']);
  const count = noBlock.battle.dice.length;
  cast(noBlock,'forge-tongs',2);
  assert.equal(noBlock.battle.block,3);
  assert.equal(noBlock.battle.dice.length,count);
});

test('Follow Through uses earlier successful sixes and Hilt Check weakens on a two', () => {
  const game = fight(['follow-through+','hammer','hilt-check+']);
  cast(game,'follow-through',3);
  assert.equal(game.battle.enemies[0].hp,196);
  cast(game,'hammer',6);
  cast(game,'follow-through',1);
  assert.equal(game.battle.enemies[0].hp,176);
  cast(game,'hilt-check',2);
  assert.equal(game.battle.enemies[0].hp,171);
  assert.equal(game.battle.enemies[0].weak,1);
  game.startTurn();
  assert.equal(game.battle.usedSix,false);
});

test('Safe Roll consumes its floor once and Catch Tray supplies one die per turn', () => {
  const game = fight(['catch-tray','safe-roll+']);
  const tray = at(game,'catch-tray');
  assert.ok(game.placeDie(game.addDie(2).id,tray,0));
  assert.ok(game.placeDie(game.addDie(3).id,tray,1));
  assert.ok(game.play(tray));
  cast(game,'safe-roll',1);
  game.battle.rerolls = 2;
  game.rng = () => 0;
  const count = game.battle.dice.length;
  assert.equal(game.reroll(game.battle.dice[0].id).value,4);
  assert.equal(game.battle.dice.length,count + 1);
  assert.equal(game.battle.dice.at(-1).value,1);
  assert.equal(game.reroll(game.battle.dice[0].id).value,1);
  assert.equal(game.battle.dice.length,count + 1);
  game.startTurn();
  assert.equal(game.battle.rerollFloor,0);
  assert.equal(game.battle.trayTriggered,false);
});

test('Pressure Bell applies Vulnerable once a turn and Counterweight needs prior Block', () => {
  const game = fight(['pressure-bell+','buckler','fuse-strike','counterweight+']);
  assert.ok(game.placeDie(game.addDie(6).id,at(game,'pressure-bell'),0));
  assert.ok(game.play(at(game,'pressure-bell')));
  game.advanceCountdown(game.battle.hand[at(game,'buckler')],0,4);
  game.advanceCountdown(game.battle.hand[at(game,'fuse-strike')],0,4);
  assert.equal(game.battle.enemies[0].vulnerable,1);
  cast(game,'counterweight',2);
  assert.equal(game.battle.block,7);
  assert.equal(game.battle.strength,0);
  game.startTurn();
  game.advanceCountdown(game.battle.hand[at(game,'buckler')],0,4);
  assert.equal(game.battle.bellTriggered,false);
  const fuse = game.battle.hand[at(game,'fuse-strike')];
  game.clearSockets(fuse);
  game.advanceCountdown(fuse,0,4);
  assert.equal(game.battle.bellTriggered,true);
  assert.equal(game.battle.enemies[0].vulnerable,2);
  game.battle.block = 3;
  cast(game,'counterweight',2);
  assert.equal(game.battle.block,7);
  assert.equal(game.battle.strength,1);
});

test('Riposte requires every hit to be blocked and retaliates once per round across copies', () => {
  const game = fight(['riposte+','riposte'],'sneak-crew');
  const {battle} = game;
  assert.ok(characters.warrior.pool.rare.includes('riposte'));
  assert.ok(!characters.knight.pool.rare.includes('riposte'));
  assert.ok(canUpgrade({key:'riposte'}));
  cast(game,'riposte',2);
  cast(game,'riposte',4);
  assert.equal(battle.powers.riposte,8);
  assert.deepEqual(battle.exhaust.map(card => card.key),['riposte','riposte']);
  const [gremlin,other] = battle.enemies;
  const multiHit = foes[gremlin.key].moves.findIndex(move => move.times > 1);
  assert.ok(multiHit >= 0);
  gremlin.next = multiHit;
  const intent = enemyIntent(gremlin,battle);
  const incoming = intent.damage * intent.times;
  battle.block = incoming - 1;
  game.enemyTurn(gremlin);
  assert.equal(game.hp,game.maxHp - 1);
  assert.equal(gremlin.hp,200);
  assert.equal(battle.riposteTriggered,false);

  gremlin.next = multiHit;
  other.next = foes[other.key].moves.findIndex(move => move.damage > 0);
  const second = enemyIntent(other,battle);
  battle.block = incoming + second.damage * (second.times ?? 1);
  game.enemyTurn(gremlin);
  assert.equal(gremlin.hp,192);
  game.enemyTurn(other);
  assert.equal(other.hp,200);
  assert.equal(battle.block,0);
  assert.equal(game.hp,game.maxHp - 1);

  game.startTurn();
  assert.equal(battle.riposteTriggered,false);
  gremlin.next = multiHit;
  gremlin.strength = -100;
  assert.equal(enemyIntent(gremlin,battle).damage,0);
  game.enemyTurn(gremlin);
  assert.equal(battle.riposteTriggered,false);
  gremlin.next = multiHit;
  gremlin.strength = 0;
  gremlin.hp = 8;
  battle.block = incoming;
  game.enemyTurn(gremlin);
  assert.equal(gremlin.hp,0);
  assert.equal(battle.riposteTriggered,true);
});

test('Riposte can finish a fight during end turn and records the trigger', () => {
  const session = new PlaySession(gameSpec('riposte-metrics',{},{
    encounter:'gremlin',deck:['riposte','defend'],
  }),null,true);
  const {game} = session;
  const {battle} = game;
  const [enemy] = battle.enemies;
  cast(game,'riposte',2);
  enemy.next = foes[enemy.key].moves.findIndex(move => move.damage > 0);
  enemy.hp = 6;
  const intent = enemyIntent(enemy,battle);
  battle.block = intent.damage * (intent.times ?? 1);
  const result = session.act('end-turn',session.serial);
  assert.equal(result.state.phase,'reward');
  const {cardEffects} = session.metricsRecord({label:'riposte'},session.result());
  const trigger = cardEffects.find(record => record.trigger);
  assert.equal(trigger.key,'riposte');
  assert.equal(trigger.attacker,'gremlin');
  assert.equal(trigger.baseDamage,6);
  assert.equal(trigger.blockLeft,0);
});
