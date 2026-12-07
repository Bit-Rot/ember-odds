import {executeCombatPlan, planCombatAction, rerollCandidate, spareLowDie} from './combat-planner.mjs';

const priorities = {
  whirlwind:13,jab:17,uppercut:14,hammer:12,balanced:12,quick:11,sand:10,
  splitter:7,dash:6,increment:5,lucky:5,rapid:5,boulder:4,immolate:4,
  angry:17,calculus:8,shields:8,impervious:8,reset:2,
  broadsword:21,'battle-axe':19,slingshot:9,'lightning-rod':17,scissors:18,
  'battering-ram':16,'half-moon-charm':12,'midnight-charm':20,'crystal-sword':19,
  'rusty-sword':14,'copper-shield':14,'thick-skin':13,'juggling-ball':16,
  'anvil-drop':14, 'flint-wheel':15, 'furnace-guard':13,
  'loaded-forge':16, 'ratchet-guard':15, 'siege-engine':13, 'iron-charge':15,
  'guarded-cut':15, watchtower:15, 'echo-gear':13, spillover:13, shieldbreaker:15,
  'hot-rivet':13, 'fuse-strike':14, 'shield-hook':13, 'salvage-guard':12, 'wide-arc':14,
  'tempered-edge':15, 'signal-hammer':12, 'set-stance':12, 'second-spark':14, 'clockwork-clamp':11,
  workbench:11, 'forge-tongs':13, 'follow-through':13, 'hilt-check':13, 'safe-roll':12,
  'bellows-guard':12, 'furnace-pin':15, 'raking-cut':14,
  'sure-footing':11, 'close-the-gap':12, 'true-edge':13, 'coil-clamp':12,
  'quench-plate':13, 'crimp-and-draw':13, 'calibrated-grip':12, 'temper-cycle':12, 'ground-lance':13,
  'calibration-press':12, 'guardbreak-forge':15, 'iron-shelter':15, 'furnace-relay':15,
  sidewall:12, 'rivet-jab':13, 'anvil-feint':13, backstep:14, 'tension-bar':12, 'return-spring':14,
  'heat-shield':12, 'chisel-burst':13, 'weight-shift':12, 'sledge-barrage':16, 'forged-mantle':15,
  'pressure-release':15, 'locksmiths-brace':15, 'piston-engine':14, redline:15,
  counterweight:16, 'pressure-bell':15, 'catch-tray':16, riposte:16,
  brace:15, 'layered-plate':19, quarterstaff:15,'iron-shield':9,claw:16,'toxic-ooze':17,'nail-bat':0,
};

export function cardPriority(key, fallback = 3) {
  return priorities[key] ?? fallback;
}

const MAX_DECISIONS = 64;
const MAX_TURNS = 100;

function finishTurn(game, report) {
  if (!game.endTurn()) return false;
  report?.('end-turn');
  return true;
}

function chooseDiscard(game, report) {
  const {pending, hand} = game.battle;
  if (pending.kind === 'workbench' && !pending.selected.size) {
    const {draw, discard} = game.battle;
    const byPriority = (a,b) => cardPriority(hand[a].key) - cardPriority(hand[b].key);
    const index = pending.candidates.filter(i => hand[i]).sort(byPriority)[0];
    if (!draw.length && !discard.length || index === undefined) {
      if (!game.confirmDiscard(true)) return false;
      report?.('skip-discard');
      return true;
    }
    if (!game.toggleDiscard(index)) return false;
    report?.('discard',index);
  }
  if (pending.selected.size < Math.max(1,pending.min)) {
    const available = pending.candidates.filter(index => hand[index] && !pending.selected.has(index));
    const index = available.find(i => hand[i].key === 'defend') ?? available[0];
    if (index !== undefined && pending.selected.size < pending.max && game.toggleDiscard(index)) {
      report?.('discard',index);
      if (pending.selected.size < pending.min) return true;
    }
  }
  if (!game.confirmDiscard()) return false;
  report?.('confirm-discard');
  return true;
}

export function playCombatStep(game, report) {
  if (game.phase !== 'battle') return false;
  if (game.battle.pending) return chooseDiscard(game,report);
  if (!game.battle.enemies.some(enemy => enemy.hp > 0)) return finishTurn(game,report);
  const plan = planCombatAction(game);
  const spare = plan && spareLowDie(game,plan);
  if (spare && game.reroll(spare.id)) {
    report?.('reroll',spare.id);
    return true;
  }
  if (plan?.gain >= .6 && executeCombatPlan(game,plan,report)) return true;
  const die = rerollCandidate(game);
  if (die && game.reroll(die.id)) {
    report?.('reroll',die.id);
    return true;
  }
  if (plan && executeCombatPlan(game,plan,report)) return true;
  return finishTurn(game,report);
}

export function autoTurn(game, report) {
  if (game.phase !== 'battle') return 'complete';
  const {battle} = game;
  const turn = battle.turn;
  for (let decision = 0; decision < MAX_DECISIONS; decision++) {
    if (!playCombatStep(game,report)) return 'stalled';
    if (game.phase !== 'battle' || battle.turn !== turn) return 'complete';
  }
  return finishTurn(game,report) ? 'complete' : 'stalled';
}

export function autoBattle(game, report) {
  for (let turn = 0; turn < MAX_TURNS && game.phase === 'battle'; turn++) {
    if (autoTurn(game,report) === 'stalled') return 'stalled';
  }
  return game.phase === 'battle' ? 'limit' : 'complete';
}
