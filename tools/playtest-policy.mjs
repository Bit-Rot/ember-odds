import {explorationDistance, frontier} from '../campaign-map.mjs';
import {cardPriority} from '../combat-ai.mjs';
import {canUpgrade} from '../game.mjs';
import {variant} from './playtest-variant.mjs';

const preferred = keys => [...keys].sort((a, b) => cardPriority(b) - cardPriority(a))[0];
const relicRanks = {spark:40, iron:30, tendon:30, reserve:22, windfall:35, dice:14, rhythm:14, thorns:19, volley:18};

function route(game, aggressive) {
  if (game.bossReady) return ['boss'];
  const reachable = frontier(game.map);
  const tiles = game.map.tiles.filter(tile => reachable.has(tile.id));
  const treasure = game.map.tiles.filter(tile => tile.chest !== undefined);
  const distance = explorationDistance(game.map);
  function tileScore(tile) {
    if (tile.chest !== undefined) return 80;
    if (tile.kind === 'camp') return game.hp <= game.maxHp - game.restAmount() ? 90 : 28;
    if (tile.kind === 'shop') return game.gold >= 50 ? 45 : 2;
    if (tile.kind === 'event') return 16 + (game.hp < 25 ? 7 : 0);
    if (tile.kind === 'elite') {
      if (aggressive && game.hp > 29) return 53;
      return game.hp > 37 && game.deck.filter(card => card.up).length > 5 ? 14 : -8;
    }
    if (aggressive && game.hp > 21) return 38;
    return game.normalFights[game.act - 1] < 4 && game.hp > 28 ? 20 : 7;
  }
  function score(tile) {
    const expanded = explorationDistance({
      tiles:game.map.tiles.map(other => other === tile ? {...other, visited:true} : other),
    });
    return tileScore(tile) + treasure.filter(other => expanded.get(other.id) < distance.get(other.id)).length * 3;
  }
  const best = tiles.map(tile => ({tile, score:score(tile)})).sort((a, b) => b.score - a.score)[0];
  return best && ['explore', best.tile.id];
}

export function campaignMove(game, aggressive) {
  switch (game.phase) {
    case 'map': return route(game, aggressive);
    case 'reward': {
      if (game.rewardGold && !game.rewardGoldClaimed) return ['reward-gold'];
      if (game.rewardRelic && !game.has(game.rewardRelic)) return ['reward-relic'];
      if (!game.rewardCard && game.rewardCards.length) {
        const key = preferred(game.rewardCards);
        if (variant === 'ember-lite' || game.battle.kind === 'boss' || cardPriority(key) >= 10) {
          return ['reward', key];
        }
      }
      const draft = game.levelUpReward;
      if (draft?.options?.length) return ['take-level-up', preferred(draft.options)];
      if (draft) return ['open-level-up-cards'];
      return ['leave-rewards'];
    }
    case 'event': {
      const options = game.event.options.map(option => option[2]).filter(key => game.canEvent(key));
      const key = [
        ...(game.hp < game.maxHp - 8 ? ['heal', 'small-heal', 'vent-heal'] : []),
        'event-upgrade', 'event-relic', 'event-uncommon', 'event-double', 'event-reward', 'event-common',
        'event-remove', 'heal', 'small-heal', 'vent-heal', 'leave',
      ].find(key => options.includes(key)) ?? options[0];
      return key && ['event', key];
    }
    case 'shop': {
      const score = item => (item.kind === 'card' ? cardPriority(item.key, 2) : (relicRanks[item.key] ?? 13)) -
        item.price / 50;
      const items = game.shop.options.filter(item => game.canShop(item.key));
      const available = items.sort((a, b) => score(b) - score(a)).find(item => score(item) > 7)?.key ??
        (game.deck.length > 15 && game.canShop('remove') ? 'remove' : null);
      return available ? ['shop', available] : ['leave-shop'];
    }
    case 'choice': {
      const {mode, options} = game.choice;
      if (!options.length) return ['cancel-choice'];
      if (mode === 'new') return ['choose-key', preferred(options)];
      if (mode === 'relic') return ['choose-key', options[0]];
      const target = options.find(card => card.key === (mode === 'upgrade' ? 'strike' : 'defend')) ?? options[0];
      return ['choose-id', target.id];
    }
    case 'treasure': return ['treasure'];
    case 'camp': return ['camp', game.hp <= game.maxHp - 9 || !game.deck.some(canUpgrade) ? 'rest' : 'upgrade'];
    default: return undefined;
  }
}
