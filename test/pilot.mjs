import {explorationDistance, frontier} from '../campaign-map.mjs';
import {Game, canUpgrade, seededRandom} from '../game.mjs';
import {autoBattle, cardPriority} from '../combat-ai.mjs';

function preferred(keys) {
  return [...keys].sort((a,b) => cardPriority(b) - cardPriority(a))[0];
}

export function playthrough(seed,character = 'knight',{aggressive = false} = {}) {
  const game = new Game(seededRandom(seed),character);
  const actions = [];
  function click(action,value = '') { actions.push({action,value:String(value)}); }
  function recordCombat(action,value,index,slot) {
    if (action === 'place') {
      click('die',value);
      click('slot',index + ',' + slot);
    } else if (action === 'reroll') {
      click('die',value);
      click('reroll');
    } else {
      click(action,value);
    }
  }
  const fought = [];
  for (let step = 0; step < 7000; step++) {
    if (game.phase === 'victory' || game.phase === 'defeat') return {game,actions,fought};
    if (game.phase === 'battle') {
      const {battle} = game;
      fought.push({turn:game.map.turn,encounter:battle.encounter,kind:battle.kind,openingDice:game.openingDice});
      if (autoBattle(game,recordCombat) !== 'complete') return {game,actions,fought};
    } else if (game.phase === 'map') {
      if (game.bossReady) {
        game.startBoss();
        click('boss');
        continue;
      }
      const reachable = frontier(game.map);
      const tiles = game.map.tiles.filter(tile => reachable.has(tile.id));
      const treasure = game.map.tiles.filter(tile => tile.chest !== undefined);
      function tileScore(tile) {
        if (tile.chest !== undefined) return 80;
        if (tile.kind === 'camp') return game.hp <= game.maxHp - game.restAmount() ? 90 : 28;
        if (tile.kind === 'shop') return game.gold >= 50 ? 45 : 2;
        if (tile.kind === 'event') return 16 + (game.hp < 25 ? 7 : 0);
        if (tile.kind === 'elite') return aggressive && game.hp > 29 ? 53 : game.hp > 37 && game.deck.filter(card => card.up).length > 5 ? 14 : -8;
        return aggressive && game.hp > 21 ? 38 : game.normalFights[game.act-1] < 4 && game.hp > 28 ? 20 : 7;
      }
      const distance = explorationDistance(game.map);
      const score = tile => {
        const expanded = explorationDistance({tiles:game.map.tiles.map(other => other === tile ? {...other,visited:true} : other)});
        return tileScore(tile) + treasure.filter(other => expanded.get(other.id) < distance.get(other.id)).length * 3;
      };
      const tile = tiles.map(tile => ({tile,score:score(tile)})).sort((a,b) => b.score-a.score)[0].tile;
      game.explore(tile.id);
      click('explore',tile.id);
    } else if (game.phase === 'reward') {
      if (game.takeRewardGold()) click('reward-gold');
      if (game.takeRewardRelic()) click('reward-relic');
      const key = preferred(game.rewardCards);
      if (game.battle.kind === 'boss' || cardPriority(key) >= 10) {
        game.takeReward(key);
        click('open-reward-cards');
        click('reward',key);
      }
      game.leaveRewards();
      click('leave-rewards');
    } else if (game.phase === 'event') {
      const options = game.event.options.map(option => option[2]).filter(key => game.canEvent(key));
      const key = [
        ...(game.hp < game.maxHp-8 ? ['heal','small-heal','vent-heal'] : []),
        'event-upgrade','event-relic','event-uncommon','event-double','event-reward','event-common','event-remove',
        'heal','small-heal','vent-heal','leave',
      ].find(key => options.includes(key)) ?? options[0];
      game.takeEvent(key);
      click('event',key);
    } else if (game.phase === 'shop') {
      const items = game.shop.options.filter(item => game.canShop(item.key));
      const relicRanks = {spark:40,iron:30,tendon:30,reserve:22,windfall:35,dice:14,rhythm:14,thorns:19,volley:18};
      const score = item => (item.kind === 'card' ? cardPriority(item.key,2) : (relicRanks[item.key] ?? 13)) -
        item.price / 50;
      const available = items.sort((a,b) => score(b)-score(a)).find(item => score(item) > 7)?.key ??
        (game.deck.length > 15 && game.canShop('remove') ? 'remove' : null);
      if (available) {
        game.takeWare(available);
        click('shop',available);
      } else {
        game.leaveShop();
        click('leave-shop');
      }
    } else if (game.phase === 'choice') {
      const {mode,options} = game.choice;
      const target = mode === 'new' ? preferred(options) : mode === 'relic' ? options[0] :
        (options.find(card => card.key === (mode === 'upgrade' ? 'strike' : 'defend')) || options[0]).id;
      game.choose(target);
      click(typeof target === 'number' ? 'choose-id' : 'choose-key',target);
    } else if (game.phase === 'treasure') {
      game.takeTreasure();
      click('treasure');
    } else if (game.phase === 'camp') {
      const rest = game.hp <= game.maxHp - 9 || !game.deck.some(canUpgrade);
      game.camp(rest);
      click('camp',rest ? 'rest' : 'upgrade');
    }
  }
  throw new Error('Pilot did not finish the campaign');
}
