import assert from 'node:assert/strict';
import test from 'node:test';
import {BOSS_TURNS,CENTER,createCampaign,explorationDistance,frontier,visibleTile} from '../campaign-map.mjs';
import {cards,characters,events} from '../content.mjs';
import {eldritchEncounters,eldritchFoes} from '../eldritch-catalogue.mjs';
import {encounterPools,encounters} from '../encounters.mjs';
import {Game,enemyIntent,seededRandom} from '../game.mjs';
import {ordinaryRelics,relics} from '../relics.mjs';

const run = (seed = 'campaign',character = 'knight') => new Game(seededRandom(seed),character);
const accessible = game => game.map.tiles.filter(tile => frontier(game.map).has(tile.id));

function finishFight(game) {
  for (const foe of game.battle.enemies) foe.hp = 0;
  assert.ok(game.clearBattleIfDone());
}

function finishRoom(game) {
  if (game.phase === 'battle') finishFight(game);
  if (game.phase === 'event') game.takeEvent(game.event.options.find(option => game.canEvent(option[2]))[2]);
  if (game.phase === 'choice') game.choose(game.choice.options[0]?.id ?? game.choice.options[0]);
  if (game.phase === 'battle') finishFight(game);
  if (game.phase === 'reward') game.leaveRewards();
  if (game.phase === 'shop') game.leaveShop();
  if (game.phase === 'treasure') game.takeTreasure();
  if (game.phase === 'camp') game.camp(true);
  assert.ok(['map','victory'].includes(game.phase));
}

test('Reedmark board is reproducible, connected, and reveals only the expected tiles', () => {
  assert.deepEqual(createCampaign(914),createCampaign(914));
  assert.notDeepEqual(createCampaign(914).tiles,createCampaign(913).tiles);
  for (let seed = 0; seed < 50; seed++) {
    const map = createCampaign(seed);
    const counts = {};
    for (const tile of map.tiles) (counts[tile.kind] ??= []).push(tile);
    assert.deepEqual(Object.fromEntries(Object.entries(counts).map(([key,tiles]) => [key,tiles.length])),
      {center:1,normal:54,event:38,elite:12,camp:10,shop:6,mountain:6});
    assert.equal(explorationDistance(map).size,121);
    const reachable = frontier(map);
    assert.equal(reachable.size,6);
    for (const tile of map.tiles) {
      const expected = tile.id === CENTER ? 'cleared' : reachable.has(tile.id) ||
        ['elite','camp','shop','mountain'].includes(tile.kind) ? tile.kind : 'unknown';
      assert.equal(visibleTile(tile,reachable),expected);
      if (tile.kind === 'mountain') assert.ok(!reachable.has(tile.id));
    }
  }
});

test('one board spans three waves and three boss turns, with four easy fights per act', () => {
  const game = run();
  const board = game.map;
  const routeRng = seededRandom('route');
  const bosses = [];
  const waves = [];
  const normals = [[],[],[]];
  while (game.phase !== 'victory') {
    assert.equal(game.map,board);
    assert.equal(game.explore(CENTER),false);
    assert.equal(game.explore(board.tiles.find(tile => tile.kind === 'mountain').id),false);
    if (game.bossReady) {
      const position = board.last;
      assert.equal(game.explore(accessible(game)[0].id),false);
      assert.ok(game.startBoss());
      bosses.push(board.turn);
      assert.equal(board.last,position);
      assert.ok(board.tiles.every(tile => tile.chest === undefined));
      assert.equal(game.openingDice,3);
      game.hp = 3;
      finishFight(game);
      if (board.turn < 48) {
        assert.equal(game.hp,game.maxHp);
        assert.equal(game.openingDice,3);
        assert.equal(game.rewardRelic,undefined);
        assert.equal(game.takeRewardRelic(),false);
        assert.equal(game.rewardCards.length,3);
        assert.ok(game.rewardCards.every(key => cards[key].rarity === 'rare'));
      }
      finishRoom(game);
      continue;
    }
    assert.equal(game.startBoss(),false);
    if ([4,20,36].includes(board.turn)) {
      const distance = explorationDistance(board);
      const chests = board.tiles.filter(tile => tile.chest !== undefined);
      assert.ok(chests.length > 0 && chests.length <= 3);
      for (const tile of chests) {
        assert.equal(tile.chest,waves.length);
        assert.ok(['normal','event'].includes(tile.kind));
        assert.ok(distance.get(tile.id) >= 3 && distance.get(tile.id) <= 5);
        assert.equal(visibleTile(tile,frontier(board)),'treasure');
      }
      waves.push(board.turn+1);
    }
    const tiles = accessible(game);
    const normal = tiles.filter(tile => tile.kind === 'normal' && tile.chest === undefined);
    const options = normal.length ? normal : tiles;
    const tile = options[Math.floor(routeRng()*options.length)];
    assert.ok(game.explore(tile.id));
    if (game.phase === 'battle' && game.battle.kind === 'normal') normals[game.act-1].push(encounters[game.battle.encounter].tier);
    assert.equal(game.explore(tile.id),false);
    finishRoom(game);
  }
  assert.deepEqual(bosses,BOSS_TURNS);
  assert.deepEqual(waves,[5,21,37]);
  assert.deepEqual(board.tiles.filter(tile => tile.visited).length,46);
  for (const tiers of normals) {
    assert.ok(tiers.length >= 5);
    assert.deepEqual(tiers.slice(0,4),Array(4).fill('easy'));
    assert.ok(tiers.slice(4).every(tier => tier === 'hard'));
  }
});

test('elite and event fights leave the normal count untouched and all bags are independent', () => {
  const first = run('independent');
  const second = run('independent');
  const act = first.encounterStreams[0];
  first.bagDraw(act.elite);
  first.bagDraw(act.hard);
  first.bagDraw(act.boss);
  first.bagDraw(first.eventStream);
  assert.equal(first.bagDraw(act.easy),second.bagDraw(second.encounterStreams[0].easy));
  for (const encounter of ['serpent-ring','foundry-duel']) {
    const before = [...first.normalFights];
    assert.ok(first.startBattle(encounter));
    finishFight(first);
    assert.ok(first.leaveRewards());
    assert.deepEqual(first.normalFights,before);
  }
});

test('gold, optional cards, relics and exhausted treasure resolve once', () => {
  const game = run();
  assert.equal(game.gold,99);
  game.addRelic('bounty');
  game.startBattle('sludge');
  finishFight(game);
  assert.ok(game.rewardGold >= 15 && game.rewardGold <= 25);
  assert.equal(game.rewardCards.length,3);
  assert.equal(new Set(game.rewardCards).size,3);
  assert.equal(game.rewardRelic,undefined);
  assert.equal(game.gold,99);
  assert.equal(game.takeRewardRelic(),false);
  assert.equal(game.takeReward('invalid'),false);
  const key = game.rewardCards[0];
  assert.ok(game.takeReward(key));
  assert.deepEqual(game.deck.at(-1),{id:game.id,key,up:false});
  assert.equal(game.takeReward(game.rewardCards[1]),false);
  assert.equal(game.phase,'reward');
  assert.ok(game.takeRewardGold());
  assert.equal(game.takeRewardGold(),false);
  const gold = 99 + game.rewardGold;
  assert.equal(game.gold,gold);
  assert.ok(game.leaveRewards());

  game.startBattle('serpent-ring');
  game.dropRelic = () => 'windfall';
  finishFight(game);
  assert.ok(game.rewardGold >= 30 && game.rewardGold <= 40);
  assert.equal(game.gold,gold);
  assert.equal(game.has('windfall'),false);
  assert.ok(game.takeRewardRelic());
  assert.equal(game.takeRewardRelic(),false);
  assert.equal(game.gold,gold+150);
  assert.equal(game.relics.length,2);
  assert.ok(game.leaveRewards());
  assert.equal(game.takeRewardGold(),false);
  assert.equal(game.gold,gold+150);
  delete game.dropRelic;

  for (const relic of ordinaryRelics) game.addRelic(relic);
  game.startBattle('serpent-ring');
  finishFight(game);
  assert.equal(game.rewardRelic,undefined);
  assert.ok(game.leaveRewards());
  const tile = accessible(game).find(tile => tile.kind === 'normal' || tile.kind === 'event');
  tile.chest = 0;
  assert.ok(game.explore(tile.id));
  assert.equal(game.phase,'treasure');
  assert.equal(game.treasure,undefined);
  assert.ok(game.takeTreasure());
  assert.equal(game.takeTreasure(),false);
});

test('treasure uses Reedmark thresholds and falls back when a rarity is exhausted', () => {
  for (const [wave,threshold] of [80,70,60].entries()) {
    const game = run();
    for (const [roll,rarity] of [[(threshold-.1)/100,'common'],[threshold/100,'uncommon'],[.999,'uncommon']]) {
      game.lootRng = () => roll;
      assert.equal(relics[game.dropRelic('treasure',wave)].rarity,rarity);
    }
  }
  const game = run();
  for (const key of ordinaryRelics.filter(key => relics[key].rarity !== 'rare')) game.addRelic(key);
  assert.equal(relics[game.dropRelic('treasure',0)].rarity,'rare');
});

test('shops stock character cards at price bounds and commit gold, removal and relic pickup once', () => {
  for (const character of Object.keys(characters)) {
    const game = run('shop',character);
    game.phase = 'shop';
    game.stockShop();
    const stock = game.shop.options;
    assert.equal(new Set(stock.map(item => item.key)).size,8);
    const cardStock = stock.filter(item => item.kind === 'card');
    assert.equal(cardStock.length,5);
    assert.equal(cardStock.filter(item => item.sale).length,1);
    assert.deepEqual(cardStock.slice(0,4).map(item => cards[item.key].type),['attack','attack','skill','skill']);
    assert.equal(cards[cardStock[4].key].type === 'power',character === 'knight');
    for (const item of stock) {
      const data = item.kind === 'card' ? cards : relics;
      const index = ['common','uncommon','rare'].indexOf(data[item.key].rarity);
      const variance = item.kind === 'card' ? .05 : .15;
      const base = (item.kind === 'card' ? [50,75,150] : [175,225,275])[index];
      const low = Math.round(base*(1-variance));
      const high = Math.round(base*(1+variance));
      assert.ok(item.price >= (item.sale ? Math.round(low/2) : low));
      assert.ok(item.price <= (item.sale ? Math.round(high/2) : high));
    }
    const offer = cardStock.find(item => item.sale);
    game.gold = offer.price-1;
    assert.equal(game.takeWare(offer.key),false);
    assert.equal(offer.sold,undefined);
    game.gold = offer.price;
    assert.ok(game.takeWare(offer.key));
    assert.equal(game.deck.at(-1).key,offer.key);
    assert.equal(game.gold,0);
    assert.equal(game.takeWare(offer.key),false);
    assert.equal(game.takeWare('remove'),false);
    game.gold = 100;
    const before = game.deck.length;
    assert.ok(game.takeWare('remove'));
    assert.ok(game.cancelChoice());
    assert.equal(game.gold,100);
    assert.equal(game.deck.length,before);
    assert.ok(game.takeWare('remove'));
    game.gold = 74;
    assert.equal(game.choose(game.deck[0].id),false);
    game.gold = 100;
    assert.ok(game.choose(game.deck[0].id));
    assert.equal(game.deck.length,before-1);
    assert.equal(game.gold,25);
    assert.equal(game.removalPrice,100);
    assert.equal(game.takeWare('remove'),false);
    assert.equal(game.choose(game.deck[0].id),false);

    game.relics = ordinaryRelics.filter(key => key !== 'windfall');
    game.stockShop();
    assert.deepEqual(game.shop.options.filter(item => item.kind === 'relic').map(item => item.key),['windfall']);
    const coin = game.shop.options.at(-1);
    game.gold = coin.price;
    assert.ok(game.takeWare(coin.key));
    assert.equal(game.gold,150);
    assert.equal(game.takeWare(coin.key),false);
    game.stockShop();
    assert.equal(game.shop.options.length,5);
    assert.ok(game.takeWare('remove'));
  }
});

test('all 90 Eldritch encounters are present in independent seeded bags or offered by an event, and all hostile units resolve', () => {
  const game = run('coverage');
  const reachable = new Set();
  for (const [index,tiers] of encounterPools.entries()) {
    assert.deepEqual(Object.fromEntries(Object.entries(tiers).map(([tier,keys]) => [tier,keys.length])),
      {easy:6,hard:14,elite:5,boss:3});
    for (const [tier,keys] of Object.entries(tiers)) {
      assert.ok(keys.every(key => eldritchEncounters[key]?.act === index + 1 && eldritchEncounters[key].tier === tier));
      const stream = game.encounterStreams[index][tier];
      const drawn = new Set(keys.map(() => game.bagDraw(stream)));
      assert.deepEqual(drawn,new Set(keys));
      for (const key of drawn) reachable.add(key);
    }
  }
  const eventEncounters = new Map(events.flatMap(event => event.options.filter(option => option[2].startsWith('fight:'))
    .map(option => [option[2].slice(6),event])));
  assert.equal(eventEncounters.size,6);
  for (const [key,event] of eventEncounters) assert.equal(event.act,eldritchEncounters[key]?.act,key);
  assert.deepEqual(new Set([...reachable,...eventEncounters.keys()]),new Set(Object.keys(eldritchEncounters)));
  assert.equal(Object.keys(eldritchEncounters).length,90);
  assert.equal(Object.keys(eldritchFoes).length,115);
  const observed = new Set();
  for (const key of Object.keys(eldritchEncounters)) {
    game.maxHp = game.hp = 10000;
    game.relics = [];
    const event = eventEncounters.get(key);
    if (event) {
      game.phase = 'event';
      game.event = event;
      assert.ok(game.takeEvent('fight:' + key));
    } else {
      assert.ok(game.startBattle(key));
    }
    const battle = game.battle;
    battle.enemies.forEach(enemy => observed.add(enemy.key));
    for (let turn = 0; turn < 6 && game.phase === 'battle'; turn++) {
      for (const enemy of battle.enemies) if (enemy.hp > 0) assert.ok(enemyIntent(enemy,battle).label || enemy.form,enemy.key);
      assert.ok(game.endTurn(),key);
      battle.enemies.forEach(enemy => observed.add(enemy.key));
    }
    if (game.phase !== 'battle') {
      assert.equal(game.phase,'map',key);
      continue;
    }
    for (const enemy of battle.enemies) {
      while (enemy.hp > 0 && eldritchFoes[enemy.key].phase) {
        game.loseEnemyHp(enemy,enemy.hp);
        if (enemy.form) game.enemyTurn(enemy);
        assert.ok(enemy.hp > 0);
        observed.add(enemy.key);
      }
    }
    finishFight(game);
    assert.equal(game.phase,'reward');
    game.leaveRewards();
  }
  assert.deepEqual(observed,new Set(Object.keys(eldritchFoes)));
});
