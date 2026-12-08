import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PlaySession, gameSpec} from '../tools/playtest-game.mjs';
import {OfferMetrics, metricsDriver, metricsSchema, summarizeMetrics} from '../tools/playtest-metrics.mjs';
import {replayEngine} from '../tools/playtest-results.mjs';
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

test('direct actions replay and human assistance is rejected even during combat', () => {
  const session = new PlaySession(gameSpec('ember-18'), null);
  const opening = session.state();
  assert.deepEqual(session.act('win-fight', 0), {error:'invalid-action', seq:0});
  assert.deepEqual(session.act(opening.actions[0], 1), {error:'stale-state', seq:0});
  assert.deepEqual(session.state(), opening);
  assert.equal(session.trace.steps.length, 0);
  enterFight(session);
  const inCombat = session.state();
  for (const action of ['auto-turn','auto-battle','win-fight']) {
    assert.ok(!inCombat.actions.includes(action));
    assert.deepEqual(session.act(action, inCombat.seq), {error:'invalid-action', seq:inCombat.seq});
    assert.deepEqual(session.state(), inCombat);
  }
  const {loose, hand} = inCombat.state.battle;
  const strike = hand.find(card => card?.key === 'strike');
  act(session, 'place:' + loose[0].id + ':' + strike.id + ':0');
  act(session, 'play:' + strike.id);
  assert.ok(session.metrics.cards.strike.played);
  assert.equal(replayEngine(session.trace).ok, true);

  const altered = structuredClone(session.trace);
  altered.steps[1].digest = 'deliberate mismatch';
  const replay = replayEngine(altered);
  assert.equal(replay.ok, false);
  assert.equal(replay.step, 2);
  const legacy = {...session.trace, schema:1};
  assert.throws(() => replayEngine(legacy), /Only current direct CLI traces/);
});

test('manual fixtures start at the specified health with zero permanent progression by default', () => {
  const session = new PlaySession(gameSpec('fixture-1', {}, {
    encounter:'gremlin', hp:32, deck:['strike','defend'],
  }), null, true);
  const {state} = session.state();
  assert.equal(state.phase, 'battle');
  assert.equal(state.hp, 32);
  assert.equal(state.maxHp, 48);
  assert.ok(Object.values(session.trace.spec.stats).every(value => value === 0));
  const record = session.metricsRecord(session.result());
  assert.equal(record.driver, metricsDriver);
  assert.equal(record.fights[0].encounter, 'gremlin');
  assert.equal(record.outcome, 'stopped');
  assert.equal(replayEngine(session.trace).ok, true);
  assert.throws(() => summarizeMetrics(JSON.stringify({...record, schema:1, combat:'mixed'})),
    /Only current direct CLI metrics/);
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
    const visible = ['damage','hits','kinds','wait','label','block','status','details','pressure'];
    assert.ok(Object.keys(enemy.intent).every(key => visible.includes(key)));
    assert.equal(typeof enemy.intent.label, 'string');
    assert.equal(enemy.next, undefined);
  }
  assert.equal(session.inspect({kind:'card', key:'strike'}).name, 'Strike');
  assert.throws(() => session.inspect({kind:'relic', key:'spark'}), /not available/);
});

function finishRewardFixture(session) {
  // Unit-test rewards with an explicit one-hit target.
  const {game} = session;
  for (const enemy of game.battle.enemies) enemy.hp = Number(enemy.id === game.battle.target);
  const {state:{battle}} = session.state();
  const strike = battle.hand.find(card => card?.key === 'strike');
  act(session, 'place:' + battle.loose[0].id + ':' + strike.id + ':0');
  return act(session, 'play:' + strike.id);
}

test('the variant exposes its combat rewards and starting settings', () => {
  if (variant === 'ember-odds') {
    assert.throws(() => gameSpec('ember-18', {growth:20}), /Ember Lite/);
    const session = new PlaySession(gameSpec('ember-18'), null, true);
    enterFight(session);
    let reward = finishRewardFixture(session);
    assert.equal(reward.state.phase, 'reward');
    reward = act(session, reward.actions.find(id => id.startsWith('reward:')));
    assert.equal(reward.state.deck.length, 11);
    assert.equal(session.offerMetrics.offers[0].source, 'combat');
    assert.equal(session.offerMetrics.offers[0].choices[0].action, 'take');
    return;
  }
  const stats = {growth:20, maxHpBonus:5, skips:2, rerolls:2, bans:2};
  const session = new PlaySession(gameSpec('ember-18', stats), null, true);
  assert.equal(session.state().state.hp, 53);
  enterFight(session);
  assert.equal(finishRewardFixture(session).state.phase, 'reward');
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
  const run = {schema:metricsSchema, driver:metricsDriver, variant, kind:'campaign', outcome:'stopped', mapTurn:1, offers:detail.offers, fights:[]};
  const {groups:[group]} = summarizeMetrics(JSON.stringify(run));
  assert.equal(group.winRate, null);
  const [quick, dash, brace] = group.cards;
  assert.equal(quick.picked, 1);
  assert.equal(dash.unresolved, 1);
  assert.equal(brace.eligible, 0);
  assert.equal(brace.pickRate, null);
  assert.throws(() => summarizeMetrics('{'), /line 1/);
});

test('the CLI records explicit fixture actions and refuses retired autonomous commands', () => {
  const directory = mkdtempSync(join(tmpdir(),'ember-direct-'));
  try {
    const fixture = join(directory,'fight.json');
    const traceFile = join(directory,'trace.json');
    const statsFile = join(directory,'metrics.jsonl');
    writeFileSync(fixture,JSON.stringify({encounter:'gremlin',hp:23,deck:['strike']}));
    const cli = fileURLToPath(new URL('../tools/playtest.mjs',import.meta.url));
    const run = (args,input) => spawnSync(process.execPath,[cli,...args],{input,encoding:'utf8'});
    const retired = run(['batch']);
    assert.equal(retired.status,1);
    assert.match(JSON.parse(retired.stdout).error,/Automated play and legacy comparisons are retired/);
    const replies = run(['play','--seed','direct-cli','--fixture',fixture,'--trace',traceFile,'--metrics',statsFile],
      [
        {op:'act',seq:0,action:'auto-turn'},{op:'act',seq:0,action:'auto-battle'},
        {op:'act',seq:0,action:'win-fight'},{op:'act',seq:0,action:'end-turn'},{op:'quit'},
      ].map(JSON.stringify).join('\n')+'\n');
    assert.equal(replies.status,0,replies.stdout);
    const [opening,...actions] = replies.stdout.trim().split('\n').map(JSON.parse);
    assert.equal(opening.state.hp,23);
    assert.equal(opening.state.maxHp,48);
    assert.ok(actions.slice(0,3).every(reply => reply.error === 'invalid-action' && reply.seq === 0));
    assert.equal(actions.at(-1).seq,1);
    const trace = JSON.parse(readFileSync(traceFile,'utf8'));
    assert.equal(trace.driver,'direct-cli');
    assert.deepEqual(trace.steps.map(step => step.move),[['end-turn']]);
    assert.equal(replayEngine(trace).ok,true);
    const data = JSON.parse(readFileSync(statsFile,'utf8'));
    assert.equal(data.driver,metricsDriver);
    assert.equal(data.kind,'fixture');
    assert.equal(data.outcome,'stopped');
  } finally {
    rmSync(directory,{recursive:true,force:true});
  }
});
