import {Game, seededRandom} from '../game.mjs';
import {autoBattle} from '../combat-ai.mjs';
import {applyMove} from '../tools/playtest-game.mjs';
import {campaignMove} from '../tools/playtest-policy.mjs';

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
    } else {
      const move = campaignMove(game,aggressive);
      if (!move || !applyMove(game,move)) break;
      if (move[0] === 'reward') click('open-reward-cards');
      click(...move);
    }
  }
  throw new Error('Pilot did not finish the campaign');
}
