import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {accepts, countdownTarget, enemyIntent, Game, seededRandom, slotRules} from '../game.mjs';
import {cards, characters} from '../content.mjs';
import {foes} from '../encounters.mjs';

function run(seed = 'test') { return new Game(seededRandom(seed)); }

test('every playable card has a distinct WebP illustration', () => {
  const hashes = new Map();
  for (const [key, card] of Object.entries(cards)) {
    const art = readFileSync(new URL('../assets/cards/' + key + '.webp',import.meta.url));
    assert.equal(art.toString('ascii',8,12),'WEBP',card.name);
    const hash = createHash('sha256').update(art).digest('hex');
    assert.ok(!hashes.has(hash),card.name + ' shares artwork with ' + hashes.get(hash));
    hashes.set(hash,card.name);
  }
});

test('every enemy, alternate form and playable character has a distinct WebP portrait', () => {
  const hashes = new Set();
  for (const key of [...Object.keys(foes),...Object.keys(characters)]) {
    const portrait = readFileSync(new URL('../assets/' + key + '.webp',import.meta.url));
    assert.equal(portrait.toString('ascii',8,12),'WEBP',key);
    const hash = createHash('sha256').update(portrait).digest('hex');
    assert.ok(!hashes.has(hash),key + ' shares a portrait');
    hashes.add(hash);
  }
});

function equip(game, key, up = false, index = 0) {
  const original = game.makeCard(key,up);
  game.deck.push(original);
  game.battle.draw.push(original);
  game.fill(index);
  return game.battle.hand[index];
}

function dice(game, ...values) {
  game.battle.dice = [];
  return values.map(value => game.addDie(value));
}

test('runs open on the map with the starter deck and deal six slots in the first fight', () => {
  const game = run();
  assert.equal(game.phase,'map');
  assert.equal(game.map.turn,0);
  assert.deepEqual(game.deck.map(card => card.key),[...Array(4).fill('strike'),...Array(4).fill('defend'),'bash']);
  game.startBattle('sludge');
  assert.equal(game.battle.hand.filter(Boolean).length,6);
  assert.equal(game.battle.dice.length,3);
  assert.equal(game.battle.rerolls,1);
});

test('matching sockets keep their committed die through End Turn', () => {
  for (const [rule, yes, no] of [['O',3,2],['E',4,3],['4+',4,3],['3-',3,4],['6',6,5]]) {
    assert.equal(accepts(rule,yes),true);
    assert.equal(accepts(rule,no),false);
  }
  const game = run();
  game.startBattle('sludge');
  const angry = equip(game,'angry',true);
  const [first, mismatch] = dice(game,2,3);
  assert.equal(game.placeDie(first.id,0,0),true);
  assert.equal(game.placeDie(mismatch.id,0,1),false);
  assert.equal(game.ready(angry),false);
  assert.equal(game.placeDie(first.id,1,0),false);
  assert.equal(game.reroll(first.id),false);
  game.endTurn();
  assert.equal(game.battle.hand[0],angry);
  assert.equal(angry.sockets[0][0],first);
  assert.ok(!game.battle.dice.includes(first));
  const [second] = dice(game,2);
  assert.equal(game.placeDie(second.id,0,1),true);
  assert.equal(game.play(0),true);
  assert.notEqual(game.battle.hand[0].id,angry.id);
  assert.equal(game.battle.dice.length,0);
  assert.equal(game.battle.exhaust[0].id,angry.id);
  const after = game.battle.hand.map(card => card.id);
  game.endTurn();
  assert.deepEqual(game.battle.hand.map(card => card.id),after);
  assert.equal(game.battle.strength,3);
});

test('countdown advances on commitment and keeps the die across turns with Chemical X', () => {
  const game = run();
  game.addRelic('chemical');
  game.startBattle('sludge');
  const boulder = equip(game,'boulder');
  const [die] = dice(game,4);
  game.placeDie(die.id,0,0);
  assert.equal(game.remaining(boulder),4);
  game.endTurn();
  assert.equal(game.remaining(boulder),4);
  assert.deepEqual(boulder.sockets[0],[die]);
  const [overflow] = dice(game,5);
  game.placeDie(overflow.id,0,0);
  assert.equal(game.ready(boulder),true);
  game.play(0);
  assert.equal(game.battle.dice.length,0);
  assert.equal(game.battle.enemies[0].weak,1);
  assert.equal(game.battle.enemies[0].vulnerable,1);
});

test('split preserves positive pip totals and only loose dice can be rerolled', () => {
  const game = run();
  game.startBattle('sludge');
  equip(game,'splitter',true);
  equip(game,'defend',false,1);
  const [one, five] = dice(game,1,5);
  assert.equal(game.placeDie(one.id,0,0),false);
  assert.equal(game.placeDie(five.id,0,0),true);
  game.play(0);
  assert.deepEqual(game.battle.dice.map(die => die.value),[1,2,3]);
  assert.equal(game.battle.rerolls,2);
  game.placeDie(one.id,1,0);
  game.battle.powers.calculus = 1;
  assert.equal(game.reroll(one.id),false);
  assert.equal(game.battle.rerolls,2);
  assert.ok(game.reroll(game.battle.dice[0].id));
  assert.equal(game.battle.rerolls,1);
  assert.equal(game.battle.tempStrength,1);
  assert.deepEqual(game.battle.hand[1].sockets[0],[one]);
});

test('Reset waits for selection, then discards the card with its committed dice', () => {
  const game = run();
  game.startBattle('sludge');
  equip(game,'reset');
  const victim = equip(game,'defend',false,1);
  const [cost, committed] = dice(game,2,3);
  game.placeDie(cost.id,0,0);
  game.placeDie(committed.id,1,0);
  game.play(0);
  assert.equal(game.endTurn(),false);
  assert.equal(game.confirmDiscard(),false);
  assert.equal(game.toggleDiscard(1),true);
  assert.equal(game.confirmDiscard(),true);
  assert.equal(game.battle.pending,null);
  assert.equal(game.findDie(committed.id),null);
  assert.notEqual(game.battle.hand[1].id,victim.id);
});

test('standard combat rarity offsets change on generated offers, not on shop or event rolls', () => {
  const game = run();
  game.rng = () => 0;
  const first = game.reward('normal');
  assert.deepEqual(first.map(key => cards[key].rarity),['uncommon','uncommon','uncommon']);
  assert.equal(game.rareOffset,-2);
  game.stockShop();
  game.reward('event');
  assert.equal(game.rareOffset,-2);
  const next = game.reward('normal');
  assert.equal(cards[next[0]].rarity,'rare');
  assert.equal(game.rareOffset,-3);
});

test('Spider Queen cycles Sap and can win the run', () => {
  const game = run();
  game.startBattle('spider-queen');
  const queen = game.battle.enemies[0];
  for (let i = 0; i < 4; i++) game.endTurn();
  assert.equal(enemyIntent(queen).sap,1);
  game.endTurn();
  assert.equal(queen.strength,1);
  assert.equal(game.battle.strength,-1);
  assert.equal(game.battle.dexterity,-1);
  game.hp = 1;
  queen.next = 1;
  game.endTurn();
  assert.equal(game.phase,'defeat');
  assert.equal(game.hp,0);
});

const warriorKeys = Object.values(characters.warrior.pool).flat();

function warriorBattle(...specs) {
  const game = new Game(seededRandom('warrior-rules'),'warrior');
  game.deck = specs.map(([key, up]) => game.makeCard(key,up));
  game.startBattle('sludge');
  const enemy = game.battle.enemies[0];
  enemy.hp = 100;
  enemy.maxHp = 100;
  return {game, battle:game.battle, enemy};
}

function cast(game, index, ...faces) {
  let socket = 0;
  for (const die of dice(game,...faces)) {
    const hand = game.battle.hand[index];
    const countdown = countdownTarget(hand,socket);
    assert.equal(game.placeDie(die.id,index,socket),true,cards[hand.key].name);
    if (!countdown || game.remaining(hand,socket) === 0) socket++;
  }
  assert.equal(game.play(index),true);
}

test('Warrior starters, rewards, shops, events and transforms use their own pool', () => {
  const game = new Game(seededRandom('warrior-pool'),'warrior');
  assert.equal(game.phase,'map');
  assert.deepEqual(game.deck.map(card => card.key),[
    ...Array(4).fill('strike'),...Array(4).fill('defend'),'bump','sundering-strike',
  ]);
  assert.deepEqual(Object.values(game.pool).map(tier => tier.length),[14,20,15]);
  assert.equal(new Set(warriorKeys).size,49);
  for (const key of ['small-shield','spiked-shield']) assert.equal(cards[key],undefined);
  const knightOffers = Object.values(characters.knight.pool).flat();
  const retired = [
    'battering-ram','blight','broadsword','candle','chocolate-cookie','claw','crescent-moon-blade',
    'dagger','detonator','fireworks','iron-shield','kite-shield','lightning-rod','nail-bat','pea-shooter',
    'polar-star','quarterstaff','rusty-sword','sine-wave','singularity','snake-eye-charm','thick-skin','toxic-ooze',
  ];
  for (const key of [...retired,'boomerang','boxing-gloves','sword','target-shield','bump','sundering-strike']) {
    assert.ok(!warriorKeys.includes(key),key);
    assert.ok(!knightOffers.includes(key),key);
  }
  assert.deepEqual(knightOffers.filter(key => warriorKeys.includes(key)).sort(),['dash','hammer','quick','shields','whirlwind']);
  const inPool = keys => assert.ok(keys.every(key => warriorKeys.includes(key)));
  for (const source of ['normal','elite','event']) {
    inPool(game.reward(source));
    for (const forced of ['common','uncommon','rare']) inPool(game.reward(source,forced));
  }
  game.stockShop();
  inPool(game.shop.options.filter(item => item.kind === 'card').map(item => item.key));
  for (const action of ['event-uncommon','event-common','event-reward']) {
    game.phase = 'event';
    game.event = {options:[['Choose a card','',action]]};
    game.eventOffers = new Map();
    assert.equal(game.takeEvent(action),true);
    inPool(game.choice.options);
    assert.equal(game.cancelChoice(),true);
  }
  game.phase = 'event';
  game.event = {options:[['Transform','','event-transform']]};
  game.eventOffers = new Map();
  assert.equal(game.takeEvent('event-transform'),true);
  assert.equal(game.choose(game.deck[0].id),true);
  inPool([game.deck[0].key]);
});

test('all kept Warrior cards and upgrades resolve a gameplay effect', () => {
  for (const key of warriorKeys) {
    for (const up of [false,true]) {
      const {game,battle,enemy} = warriorBattle([key,up]);
      const hand = battle.hand[0];
      battle.block = 3;
      enemy.poison = 2;
      game.hp = 20;
      if (key === 'polar-star' && !up) battle.turn = 2;
      battle.rodCharge.set(hand.id,4);
      battle.ratchetCharge.set(hand.id,4);
      const faces = slotRules(hand).flatMap((rule,index) => {
        const target = countdownTarget(hand,index);
        return target ? Array(Math.ceil(target/6)).fill(6) : [[1,4,3,2,5,6].find(value => accepts(rule,value))];
      });
      dice(game);
      const state = () => [
        game.hp, enemy.hp, enemy.poison, battle.block, battle.dice.length,
        battle.fury, battle.reduce, battle.survive, battle.rodCharge.get(hand.id),
        battle.rerolls,battle.plating,...Object.values(battle.powers),
      ];
      const before = state();
      cast(game,0,...faces);
      assert.notDeepEqual(state(),before,key+(up ? '+' : ''));
      assert.ok(battle.dice.every(die => die.value >= 1 && die.value <= 6),key);
    }
  }
});

test('upgrading Battle Axe at camp raises its maximum accepted die from 4 to 5', () => {
  for (const [up,limit] of [[false,4],[true,5]]) {
    const game = new Game(seededRandom('battle-axe-upgrade'),'warrior');
    const axe = game.makeCard('battle-axe');
    game.deck = [axe];
    if (up) {
      game.phase = 'camp';
      assert.ok(game.camp(false));
      assert.ok(game.choose(axe.id));
    }

    game.startBattle('sludge');
    const enemy = game.battle.enemies[0];
    const hp = enemy.hp;
    const inputs = dice(game,1,2,3,4,5,6);
    assert.deepEqual(inputs.filter(die => game.canPlace(die.id,0,0)).map(die => die.value),
      up ? [1,2,3,4,5] : [1,2,3,4]);
    cast(game,0,limit);
    assert.equal(enemy.hp,hp - 2 * limit);
  }
});

test('Quick Strike and Dash take 4 or higher at both levels', () => {
  for (const up of [false,true]) {
    for (const key of ['quick','dash']) {
      const {game,battle,enemy} = warriorBattle([key,up]);
      const inputs = dice(game,1,2,3,4,5,6);
      const accepted = inputs.filter(die => game.canPlace(die.id,0,0)).map(die => die.value);
      assert.deepEqual(accepted,[4,5,6],key);
      cast(game,0,4);
      const amount = up ? 8 : 6;
      assert.equal(enemy.hp,key === 'quick' ? 100 - amount : 100);
      assert.equal(battle.block,key === 'dash' ? amount : 0);
      assert.equal(battle.rerolls,up ? 3 : 2);
    }
  }
});

test('both Bump versions accept 5 or less and return one die without rerolling', () => {
  for (const up of [false,true]) {
    for (const input of [1,2,3,4,5]) {
      const {game,battle,enemy} = warriorBattle(['bump',up]);
      const [wrong] = dice(game,6);
      assert.equal(game.placeDie(wrong.id,0,0),false);
      battle.powers.flint = 3;
      cast(game,0,input);
      assert.deepEqual(battle.dice.map(die => die.value),[Math.min(6,input + (up ? 2 : 1))]);
      assert.equal(battle.rerolls,1);
      assert.equal(enemy.hp,100);
    }
  }
});

test('upgraded Bump discards after its second cast or at end of turn after one cast', () => {
  const {game,battle} = warriorBattle(['bump',true]);
  const first = battle.hand[0];
  assert.ok(game.endTurn());
  assert.equal(battle.hand[0],first);

  cast(game,0,3);
  assert.equal(battle.hand[0],first);
  const [committed] = battle.dice;
  assert.ok(game.placeDie(committed.id,0,0));
  assert.ok(game.endTurn());
  const next = battle.hand[0];
  assert.notEqual(next,first);
  assert.equal(next.sockets[0].length,0);

  cast(game,0,3);
  assert.equal(battle.hand[0],next);
  assert.ok(game.placeDie(battle.dice[0].id,0,0));
  assert.ok(game.play(0));
  assert.notEqual(battle.hand[0],next);
  assert.equal(battle.hand[0].id,next.id);
  assert.equal(game.canPlace(battle.dice[0].id,0,0),false);
  assert.ok(game.endTurn());
  cast(game,0,5);
});

test('Sundering Strike deals face damage before applying its six-only Vulnerable', () => {
  for (const up of [false,true]) {
    for (const face of [1,5,6]) {
      const {game,enemy} = warriorBattle(['sundering-strike',up]);
      cast(game,0,face);
      assert.equal(enemy.hp,100-face);
      assert.equal(enemy.vulnerable,face === 6 ? 1+Number(up) : 0);
    }
  }
});

test('Buckler uses countdown four, and Copper Shield and Crystal Sword exhaust with their new multipliers', () => {
  for (const up of [false,true]) {
    const buckler = warriorBattle(['buckler',up]);
    assert.equal(buckler.game.remaining(buckler.battle.hand[0]),4);
    cast(buckler.game,0,1,3);
    assert.equal(buckler.battle.block,up ? 8 : 6);

    for (const face of [1,6]) {
      const copper = warriorBattle(['copper-shield',up]);
      cast(copper.game,0,face);
      assert.equal(copper.battle.block,face*(up ? 3 : 2));
      assert.deepEqual(copper.battle.exhaust.map(card => card.key),['copper-shield']);

      const crystal = warriorBattle(['crystal-sword',up]);
      cast(crystal.game,0,face);
      assert.equal(crystal.enemy.hp,100-face*(up ? 3 : 2));
      assert.deepEqual(crystal.battle.exhaust.map(card => card.key),['crystal-sword']);
    }
  }
});

test('Last Stand exhausts and its buff survives a turn before preventing one lethal loss', () => {
  for (const up of [false,true]) {
    const {game,battle} = warriorBattle(['last-stand',up],['last-stand',up]);
    const first = battle.hand[0];
    assert.equal(game.remaining(first),up ? 9 : 12);
    cast(game,0,6,up ? 3 : 6);
    assert.ok(battle.exhaust.some(card => card.id === first.id));
    assert.equal(battle.survive,true);
    cast(game,1,6,up ? 3 : 6);
    assert.equal(battle.exhaust.length,2);
    game.endTurn();
    assert.equal(battle.survive,true);
    game.damagePlayer(100,{piercing:true});
    assert.equal(game.hp,1);
    assert.equal(battle.survive,false);
    game.damagePlayer(1,{piercing:true});
    assert.equal(game.hp,0);
  }
});

test('Exert keeps both the card and its slot out of circulation until the next turn', () => {
  const {game,battle} = warriorBattle(['quarterstaff'],['strike']);
  const exertIndex = battle.hand.findIndex(hand => hand?.key === 'quarterstaff');
  const strikeIndex = 1 - exertIndex;
  const exertId = battle.hand[exertIndex].id;
  cast(game,exertIndex,2);
  assert.equal(battle.dice.length,0);
  assert.deepEqual(battle.exerted.map(card => card.id),[exertId]);
  assert.equal(battle.hand[exertIndex],null);
  assert.equal(battle.waiting.has(exertIndex),true);
  cast(game,strikeIndex,1);
  assert.equal(battle.hand[strikeIndex].key,'strike');
  assert.equal(battle.hand[exertIndex],null);
  game.endTurn();
  assert.equal(battle.waiting.size,0);
  assert.equal(battle.exerted.length,0);
  assert.equal(battle.hand[exertIndex].id,exertId);
});

test('Reusable cards keep their slot, reset consumed countdowns and leave at end of turn', () => {
  const {game,battle,enemy} = warriorBattle(['pea-shooter'],['candle']);
  const gunIndex = battle.hand.findIndex(hand => hand?.key === 'pea-shooter');
  const candleIndex = 1 - gunIndex;
  const gun = battle.hand[gunIndex];
  const candle = battle.hand[candleIndex];
  cast(game,gunIndex,5);
  assert.equal(battle.hand[gunIndex],gun);
  assert.equal(game.remaining(gun),5);
  cast(game,gunIndex,6);
  assert.equal(enemy.hp,96);
  cast(game,candleIndex,4);
  assert.equal(battle.hand[candleIndex],candle);
  assert.deepEqual(battle.dice.map(die => die.value),[3]);
  assert.ok(game.placeDie(battle.dice[0].id,candleIndex,0));
  assert.ok(game.play(candleIndex));
  assert.deepEqual(battle.dice.map(die => die.value),[2]);
  assert.equal(battle.exerted.length,0);
  game.endTurn();
  assert.equal(gun.used,true);
  assert.notEqual(battle.hand[gunIndex],gun);
  assert.notEqual(battle.hand[candleIndex],candle);
  assert.equal(battle.hand.filter(Boolean).length,2);
});

test('Poison stacks, feeds other cards and skips the turn of a killed enemy', () => {
  const {game,battle,enemy} = warriorBattle(['claw'],['toxic-ooze',true],['blight',true],['detonator'],['fireworks']);
  const castKey = (key,...faces) => cast(game,battle.hand.findIndex(hand => hand?.key === key),...faces);
  castKey('claw',3);
  castKey('toxic-ooze',6);
  assert.equal(enemy.poison,4);
  castKey('blight',6,6,6);
  assert.equal(enemy.poison,8);
  castKey('detonator',2);
  assert.equal(enemy.hp,83);
  assert.equal(enemy.poison,8);
  Object.assign(enemy,{block:3, strength:2, weak:1, vulnerable:0});
  castKey('fireworks',2);
  assert.equal(enemy.hp,72);
  enemy.block = 20;
  game.endTurn();
  assert.equal(enemy.hp,64);
  assert.equal(enemy.poison,7);
  const playerHp = game.hp;
  enemy.hp = 7;
  enemy.block = 20;
  const enemyMove = enemy.next;
  game.endTurn();
  assert.equal(enemy.hp,0);
  assert.equal(enemy.poison,6);
  assert.equal(enemy.next,enemyMove);
  assert.equal(game.hp,playerHp);
  assert.equal(game.phase,'reward');
});

test('Fury repeats effects while spending dice, Block and stored charge once', () => {
  const {game,battle,enemy} = warriorBattle(['chocolate-cookie'],['battering-ram'],['lightning-rod',true],['quarterstaff']);
  const find = key => battle.hand.findIndex(hand => hand?.key === key);
  cast(game,find('chocolate-cookie'),6,6);
  assert.equal(battle.fury,1);
  battle.block = 5;
  cast(game,find('battering-ram'),2,2);
  assert.equal(enemy.hp,80);
  assert.equal(battle.block,0);
  assert.equal(battle.fury,0);
  const rodIndex = find('lightning-rod');
  const rodId = battle.hand[rodIndex].id;
  game.damagePlayer(7);
  assert.equal(battle.rodCharge.get(rodId),7);
  battle.fury = 1;
  cast(game,rodIndex,2);
  assert.equal(enemy.hp,66);
  assert.equal(battle.rodCharge.get(rodId),undefined);
  battle.fury = 1;
  const staffIndex = find('quarterstaff');
  const [die] = dice(game,4);
  game.placeDie(die.id,staffIndex,0);
  assert.ok(game.play(staffIndex));
  assert.deepEqual(battle.dice.map(die => die.value),[4,4]);
  assert.equal(battle.dice[0],die);
  assert.notEqual(battle.dice[1].id,die.id);
  assert.equal(battle.waiting.size,1);
});

test('Reduce, Last Stand and Nail Bat apply at the proper point in the turn', () => {
  const {game,battle} = warriorBattle(['thick-skin',true],['last-stand',true],['nail-bat']);
  assert.equal(game.hp,46);
  cast(game,battle.hand.findIndex(hand => hand?.key === 'thick-skin'),1);
  const incoming = enemyIntent(battle.enemies[0],battle).damage;
  game.endTurn();
  assert.equal(game.hp,46 - (incoming - 1) - 2);
  assert.equal(battle.reduce,0);
  cast(game,battle.hand.findIndex(hand => hand?.key === 'last-stand'),6,3);
  assert.equal(battle.survive,true);
  game.damagePlayer(100,{piercing:true});
  assert.equal(game.hp,1);
  assert.equal(battle.survive,false);
});

test('Strike and Defend use the committed face and add two after an upgrade', () => {
  for (const up of [false,true]) {
    for (const face of [1,6]) {
      const {game,battle,enemy} = warriorBattle(['strike',up],['defend',up]);
      cast(game,battle.hand.findIndex(hand => hand?.key === 'strike'),face);
      cast(game,battle.hand.findIndex(hand => hand?.key === 'defend'),face);
      assert.equal(100-enemy.hp,face+2*Number(up));
      assert.equal(battle.block,face+2*Number(up));
    }
  }
});

test('Polar Star respects turn parity', () => {
  const {game,battle} = warriorBattle(['polar-star'],['polar-star',true]);
  const find = up => battle.hand.findIndex(hand => hand?.key === 'polar-star' && hand.up === up);
  const [die] = dice(game,4);
  assert.equal(game.canPlace(die.id,find(false),0),false);
  assert.equal(game.canPlace(die.id,find(true),0),true);
  game.endTurn();
  const [next] = dice(game,4);
  assert.equal(game.canPlace(next.id,find(false),0),true);
  assert.equal(game.canPlace(next.id,find(true),0),false);
});

test('upgrading Sine Wave at a campfire changes both dice, including 1 and 6', () => {
  for (const [face,base,upgraded] of [
    [1,[2],[2,2]], [3,[4,2],[4,4]], [6,[6,1,5],[6,1,6,1]],
  ]) {
    for (const up of [false,true]) {
      const game = new Game(seededRandom('sine-wave-camp'),'warrior');
      const wave = game.makeCard('sine-wave');
      game.deck = [wave];
      if (up) {
        game.phase = 'camp';
        assert.ok(game.camp(false));
        assert.ok(game.choose(wave.id));
      }
      game.startBattle('sludge');
      assert.equal(game.battle.hand[0].up,up);
      cast(game,0,face,face);
      assert.deepEqual(game.battle.dice.map(die => die.value),up ? upgraded : base);
      assert.ok(game.battle.waiting.has(0));
    }
  }
});

test('Half Moon Charm refills its slot immediately with either version', () => {
  for (const up of [false,true]) {
    const {game,battle} = warriorBattle(['half-moon-charm',up],['strike']);
    const index = battle.hand.findIndex(hand => hand?.key === 'half-moon-charm');
    const charm = battle.hand[index];
    assert.equal(game.remaining(charm),up ? 4 : 6);
    cast(game,index,up ? 4 : 6);
    assert.deepEqual(battle.dice.map(die => die.value),[6]);
    assert.equal(battle.waiting.has(index),false);
    assert.equal(battle.exerted.length,0);
    assert.ok(battle.hand[index]);
    assert.notEqual(battle.hand[index],charm);
  }
});

test('Whirlwind can be upgraded at a campfire in either character’s pool', () => {
  for (const character of Object.keys(characters)) {
    const game = new Game(seededRandom('whirlwind-upgrade'),character);
    const wave = game.makeCard('whirlwind');
    game.deck = [wave];
    game.phase = 'camp';
    assert.ok(game.camp(false));
    assert.ok(game.choose(wave.id));
    game.startBattle('sludge');
    const hand = game.battle.hand[0];
    assert.ok(game.placeDie(game.addDie(6).id,0,0));
    assert.equal(game.whirlwindHits(hand),1);
    const enemy = game.battle.enemies[0];
    const hp = enemy.hp;
    assert.ok(game.play(0));
    assert.equal(enemy.hp,hp-7);
  }
});

test('Anvil Drop uses sixes committed on different turns and Whirlwind hits each enemy once per stacked six', () => {
  for (const up of [false,true]) {
    const {game,battle,enemy} = warriorBattle(['anvil-drop',up],['whirlwind',up]);
    const other = game.makeEnemy('sludge',1);
    other.hp = 100;
    other.maxHp = 100;
    battle.enemies.push(other);
    const anvil = battle.hand.findIndex(hand => hand?.key === 'anvil-drop');
    const wave = battle.hand.findIndex(hand => hand?.key === 'whirlwind');
    const [first,stack,wrong] = dice(game,6,6,5);
    assert.ok(game.placeDie(first.id,anvil,0));
    assert.ok(game.placeDie(stack.id,wave,0));
    assert.equal(game.placeDie(wrong.id,wave,0),false);
    assert.equal(game.reroll(first.id),false);
    assert.equal(game.play(anvil),false);
    assert.equal(game.whirlwindHits(battle.hand[wave]),1);
    game.endTurn();
    assert.equal(battle.hand[anvil].sockets[0][0],first);
    assert.equal(battle.hand[wave].sockets[0][0],stack);
    const [last,second,third] = dice(game,6,6,6);
    assert.ok(game.placeDie(last.id,anvil,1));
    assert.ok(game.placeDie(second.id,wave,0));
    assert.ok(game.placeDie(third.id,wave,0));
    battle.weak = 0;
    assert.ok(game.play(anvil));
    assert.equal(enemy.hp,up ? 60 : 68);
    assert.equal(battle.block,6);
    battle.strength = 2;
    other.powers.capHit = 5;
    other.block = 4;
    assert.equal(game.whirlwindHits(battle.hand[wave]),3);
    assert.ok(game.play(wave));
    assert.equal(other.hp,89);
    assert.equal(other.block,0);
    assert.equal(enemy.hp,up ? 33 : 44);
  }
});

test('reroll payoffs distinguish spending a reroll from generating a new die', () => {
  for (const up of [false,true]) {
    const {game,battle,enemy} = warriorBattle(['flint-wheel',up],['ratchet-guard',up],
      ['loaded-forge',up],['slingshot',up],['furnace-guard',up]);
    const index = key => battle.hand.findIndex(hand => hand?.key === key);
    cast(game,index('ratchet-guard'));
    const ratchet = battle.hand[index('ratchet-guard')];
    assert.equal(battle.block,0);
    cast(game,index('flint-wheel'),2,2);
    cast(game,index('loaded-forge'),6);
    assert.equal(battle.rerolls,1);
    cast(game,index('slingshot'),up ? 2 : 1);
    assert.equal(enemy.hp,99);
    assert.equal(game.ratchetBlock(ratchet),0);
    assert.equal(battle.dice.length,1);
    assert.ok(game.reroll(battle.dice[0].id));
    assert.equal(enemy.hp,up ? 96 : 97);
    assert.equal(game.ratchetBlock(ratchet),up ? 2 : 1);
    cast(game,index('ratchet-guard'));
    assert.equal(battle.block,up ? 2 : 1);
    assert.equal(game.ratchetBlock(ratchet),0);
    cast(game,index('furnace-guard'),6);
    assert.equal(battle.block,up ? 17 : 13);
    assert.equal(battle.rerolls,up ? 2 : 1);
    assert.ok(battle.exhaust.some(card => card.key === 'loaded-forge'));
    assert.ok(battle.exhaust.some(card => card.key === 'flint-wheel'));
  }
});

test('Echo Gear can advance the second Siege Engine socket and Watchtower pays once per countdown', () => {
  for (const up of [false,true]) {
    const {game,battle,enemy} = warriorBattle(['echo-gear',up],['watchtower',up],['spillover',up],['siege-engine',up]);
    const index = key => battle.hand.findIndex(hand => hand?.key === key);
    cast(game,index('watchtower'),4,6);
    cast(game,index('spillover'),...(up ? [6] : [4,6]));
    cast(game,index('echo-gear'),...(up ? [6,6] : [6,6,6]));
    const priorBlock = battle.block;
    const siege = battle.hand[index('siege-engine')];
    assert.ok(game.placeDie(game.addDie(6).id,index('siege-engine'),0));
    assert.equal(game.remaining(siege,0),up ? 0 : 2);
    assert.equal(game.remaining(siege,1),up ? 0 : 2);
    assert.equal(game.ready(siege),up);
    if (!up) assert.ok(game.placeDie(game.addDie(6).id,index('siege-engine'),0));
    assert.equal(battle.block,priorBlock + (up ? 8 : 6));
    assert.equal(enemy.hp,up ? 100 : 96);
    assert.ok(game.play(index('siege-engine')));
    assert.equal(enemy.hp,up ? 88 : 84);
    assert.equal(battle.block,priorBlock + (up ? 20 : 18));
  }
});

test('Spillover uses effective countdown pips with Chemical X and damages every enemy', () => {
  const {game,battle,enemy} = warriorBattle(['spillover',true],['boulder']);
  const other = game.makeEnemy('sludge',1);
  other.hp = 100;
  other.maxHp = 100;
  battle.enemies.push(other);
  game.addRelic('chemical');
  const index = key => battle.hand.findIndex(hand => hand?.key === key);
  cast(game,index('spillover'),4);
  assert.ok(game.placeDie(game.addDie(6).id,index('boulder'),0));
  assert.ok(game.placeDie(game.addDie(6).id,index('boulder'),0));
  assert.equal(enemy.hp,94);
  assert.equal(other.hp,94);
});

test('Shieldbreaker adds to the die’s value and gains Block from the amount removed', () => {
  for (const up of [false,true]) {
    for (const [face,enemyBlock] of [[1,7],[6,3]]) {
      const {game,battle,enemy} = warriorBattle(['shieldbreaker',up]);
      enemy.block = enemyBlock;
      cast(game,0,face);
      const damage = face + (up ? 4 : 2);
      const removed = Math.min(enemyBlock,damage);
      assert.equal(enemy.hp,100 - damage + removed);
      assert.equal(enemy.block,enemyBlock - removed);
      assert.equal(battle.block,removed);
    }
  }
});

test('Block payoffs debit exact Block, capture the block removed by a hit and keep free Cut on Exert', () => {
  const {game,battle,enemy} = warriorBattle(['iron-charge',true],['guarded-cut',true],['shieldbreaker',true],
    ['shield-bash',true],['brace',true],['shields',true]);
  const index = key => battle.hand.findIndex(hand => hand?.key === key);
  battle.block = 7;
  assert.equal(game.play(index('iron-charge')),false);
  assert.ok(game.placeDie(game.addDie(3).id,index('iron-charge'),0));
  battle.powers.watchtower = 4;
  assert.ok(game.play(index('iron-charge')));
  assert.equal(enemy.hp,85);
  assert.equal(battle.block,6);
  cast(game,index('brace'),2);
  cast(game,index('shield-bash'),1);
  assert.equal(enemy.hp,73);
  assert.equal(battle.block,12);
  const cut = index('guarded-cut');
  assert.ok(game.play(cut));
  assert.equal(enemy.hp,66);
  assert.equal(battle.block,12);
  assert.ok(battle.waiting.has(cut));
  assert.equal(game.play(cut),false);
  enemy.powers.skittish = 3;
  enemy.attacked = false;
  enemy.block = 5;
  cast(game,index('shieldbreaker'),1);
  assert.equal(enemy.block,3);
  assert.equal(enemy.hp,66);
  assert.equal(battle.block,17);
  cast(game,index('shields'),2);
  game.endTurn();
  assert.ok(battle.block > 0);
});
