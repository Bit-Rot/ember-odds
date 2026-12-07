import assert from 'node:assert/strict';
import test from 'node:test';
import {PlaySession, gameSpec} from '../tools/playtest-game.mjs';
import {OfferMetrics, summarizeMetrics} from '../tools/playtest-metrics.mjs';
import {replayEngine, runJobs, summarize} from '../tools/playtest-results.mjs';
import {variant} from '../tools/playtest-variant.mjs';

function act(session, id) {
  const {actions, seq} = session.state();
  assert.ok(actions.includes(id), 'Missing action ' + id);
  return session.act(id, seq);
}

function enterFight(session) {
  const {state, actions} = session.state();
  const tile = state.map.find(([id, kind]) => kind === 'normal' && actions.includes('explore:' + id));
  assert.ok(tile, 'Expected a reachable fight in the opening');
  assert.equal(act(session, 'explore:' + tile[0]).state.phase, 'battle');
}

test('agent moves and delegated combat produce a replayable trace', () => {
  const session = new PlaySession(gameSpec('ember-18'), null);
  const opening = session.state();
  assert.deepEqual(session.act('win-fight', 0), {error:'invalid-action', seq:0});
  assert.deepEqual(session.act(opening.actions[0], 1), {error:'stale-state', seq:0});
  assert.deepEqual(session.state(), opening);
  assert.equal(session.trace.steps.length, 0);
  enterFight(session);
  const place = session.state().actions.find(id => id.startsWith('place:'));
  act(session, place);
  act(session, 'auto-turn');
  if (session.game.phase === 'battle') act(session, 'auto-battle');
  assert.equal(session.game.phase, 'reward');
  assert.ok(session.metrics.fights[0].turns > 0);
  assert.ok(Object.values(session.metrics.cards).some(card => card.played > 0));
  assert.equal(replayEngine(session.trace).ok, true);
  const altered = structuredClone(session.trace);
  altered.steps[1].digest = 'deliberate mismatch';
  const replay = replayEngine(altered);
  assert.equal(replay.ok, false);
  assert.equal(replay.step, 2);
});

test('observations expose player information and omit hidden rolls and future state', () => {
  const session = new PlaySession(gameSpec('ember-18'), null);
  const map = session.inspect({kind:'map'});
  assert.ok(map.some(([, kind]) => kind === 'unknown'));
  assert.equal(map.length, session.game.map.tiles.length);
  assert.equal(session.state().state.eventStream, undefined);
  enterFight(session);
  const hidden = session.game.battle.dice[0];
  hidden.statuses.push('blind');
  const {state:{battle}} = session.state();
  assert.deepEqual(battle.loose[0], {id:hidden.id, face:null, statuses:['blind']});
  assert.equal(battle.draw, undefined);
  for (const enemy of battle.enemies) {
    assert.ok(Object.keys(enemy.intent).every(key => ['damage', 'hits', 'kinds', 'wait'].includes(key)));
    assert.equal(enemy.next, undefined);
  }
  assert.equal(session.inspect({kind:'card', key:'strike'}).name, 'Strike');
  assert.throws(() => session.inspect({kind:'relic', key:'spark'}), /not available/);
});

test('batch traces and results are deterministic across worker counts', async () => {
  const jobs = ['ember-3', 'pilot-5'].map(seed => ({
    label:'campaign', spec:gameSpec(seed), revision:null, policy:'conservative', limit:7000, keepTrace:true,
  }));
  const serial = await runJobs(jobs, 1);
  assert.deepEqual(await runJobs(jobs, 2), serial);
  const instrumented = jobs.map(job => ({...job, collectMetrics:true}));
  const collected = await runJobs(instrumented, 1);
  assert.deepEqual(await runJobs(instrumented, 2), collected);
  assert.deepEqual(collected.map(({metrics, ...run}) => run), serial);
  const report = summarizeMetrics(collected.map(({metrics}) => JSON.stringify(metrics)).join('\n'));
  assert.equal(report.runs, 2);
  assert.equal(report.groups[0].actReach[1], 2);
  assert.ok(report.groups[0].cards.some(row => row.picked > 0 && row.picked <= row.resolvedEligible));
  assert.ok(collected[0].metrics.firstPlays.length > 0);
  assert.equal(new Set(collected[0].metrics.firstPlays.map(card => card.id)).size,
    collected[0].metrics.firstPlays.length);
  assert.ok(serial.every(({result}) => ['victory', 'defeat'].includes(result.outcome)));
  assert.ok(serial.every(({trace}) => replayEngine(trace).ok));
  const bosses = serial[0].result.fights.filter(fight => fight.kind === 'boss');
  assert.deepEqual(bosses.map(fight => fight.act), [1, 2, 3]);
});

test('an action cap and a paired single-fight fixture leave replayable evidence', async () => {
  const limited = {
    label:'campaign', spec:gameSpec('ember-18'), revision:null, policy:'conservative', limit:3,
  };
  const [failed] = await runJobs([limited], 1);
  assert.equal(failed.result.outcome, 'error');
  assert.match(failed.result.failure.message, /Action limit/);
  assert.equal(failed.trace.steps.length, 3);
  assert.equal(replayEngine(failed.trace).reproducedPrefix, true);

  const pair = [[], ['iron']].map((relics, index) => ({
    ...limited, limit:7000, label:String(index), keepTrace:true,
    spec:gameSpec('fixture-1', {}, {encounter:'gremlin', hp:32, relics}),
  }));
  for (const {result, trace} of await runJobs(pair, 2)) {
    assert.equal(result.fights.length, 1);
    assert.equal(result.fights[0].startHp, 32);
    assert.equal(result.fights[0].outcome, result.outcome);
    assert.equal(summarize([result]).enemies.gremlin.completed, 1);
    assert.equal(replayEngine(trace).ok, true);
  }
});

test('the variant exposes its combat rewards and starting settings', () => {
  if (variant === 'ember-odds') {
    assert.throws(() => gameSpec('ember-18', {growth:20}), /Ember Lite/);
    const session = new PlaySession(gameSpec('ember-18'), null, true);
    enterFight(session);
    let reward = act(session, 'auto-battle');
    assert.equal(reward.state.phase, 'reward');
    reward = act(session, reward.actions.find(id => id.startsWith('reward:')));
    assert.equal(reward.state.deck.length, 11);
    assert.equal(session.offerMetrics.offers[0].source, 'combat');
    assert.equal(session.offerMetrics.offers[0].choices[0].action, 'take');
    assert.equal(replayEngine(session.trace).ok, true);
    return;
  }
  const stats = {growth:20, maxHpBonus:5, skips:2, rerolls:2, bans:2};
  const session = new PlaySession(gameSpec('ember-18', stats), null, true);
  assert.equal(session.state().state.hp, 53);
  enterFight(session);
  assert.equal(act(session, 'auto-battle').state.phase, 'reward');
  act(session, 'open-level-up-cards');
  assert.equal(act(session, 'reroll-level-up').state.reward.charges.rerolls, 1);
  assert.equal(act(session, 'skip-level-up').state.reward.charges.skips, 1);
  const ban = session.state().actions.find(id => id.startsWith('banish-level-up:'));
  assert.equal(act(session, ban).state.reward.charges.bans, 1);
  const take = session.state().actions.find(id => id.startsWith('take-level-up:'));
  assert.equal(act(session, take).state.deck.length, 11);
  const offers = session.offerMetrics.offers;
  assert.equal(offers.length, 4);
  assert.deepEqual(offers.map(offer => offer.choices[0].action), ['reroll', 'skip', 'ban', 'take']);
  assert.ok(offers.every(offer => offer.source === 'draft' && offer.deck.length === 10));
  assert.equal(replayEngine(session.trace).ok, true);
});

test('reopening a cached event offer preserves its identity and prior deck', () => {
  const metrics = new OfferMetrics();
  const choice = {origin:'event', mode:'new', options:['quick', 'dash'], cost:6, up:true};
  const game = {phase:'choice', choice, act:1, map:{turn:2}, hp:40, maxHp:48, gold:99,
    deck:[{id:1, key:'strike', up:false}], relics:[]};
  metrics.observe(game, 0);
  metrics.prepareChoice(game, ['cancel-choice'], 1)();
  game.phase = 'event';
  metrics.observe(game, 1);
  game.phase = 'choice';
  game.choice = {...choice};
  metrics.observe(game, 2);
  const take = metrics.prepareChoice(game, ['choose-key', 'dash'], 3);
  game.phase = 'map';
  game.hp -= 6;
  game.deck.push({id:2, key:'dash', up:true});
  take();
  metrics.observe(game, 3);
  const [offer] = metrics.offers;
  assert.equal(metrics.offers.length, 1);
  assert.equal(offer.deck.length, 1);
  assert.deepEqual(offer.choices.map(choice => [choice.action, choice.hp]), [['cancel', 40], ['take', 40]]);
  assert.deepEqual(offer.options[1], {key:'dash', hpCost:6, up:true});
});

test('shop counts distinguish ineligible cards from unresolved offers', () => {
  const detail = new OfferMetrics();
  const game = {phase:'shop', act:1, map:{turn:1}, hp:48, maxHp:48, gold:99, deck:[], relics:[],
    shop:{options:[{kind:'card', key:'quick', price:50}, {kind:'card', key:'dash', price:50},
      {kind:'card', key:'brace', price:150}]},
    canShop(key) { return this.shop.options.some(item => item.key === key && item.price <= this.gold); }};
  detail.observe(game, 0);
  const take = detail.prepareChoice(game, ['shop', 'quick'], 1);
  game.gold -= 50;
  take();
  detail.observe(game, 1);
  const run = {schema:1, variant, kind:'campaign', outcome:'stopped', mapTurn:1, offers:detail.offers, fights:[]};
  const {groups:[group]} = summarizeMetrics(JSON.stringify(run));
  assert.equal(group.winRate, null);
  const [quick, dash, brace] = group.cards;
  assert.equal(quick.picked, 1);
  assert.equal(dash.unresolved, 1);
  assert.equal(brace.eligible, 0);
  assert.equal(brace.pickRate, null);
  assert.throws(() => summarizeMetrics('{'), /line 1/);
});
