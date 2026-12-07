import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {PlaySession, actionId, legalMoves, schema} from './playtest-game.mjs';
import {metricsRecord} from './playtest-metrics.mjs';
import {variant} from './playtest-variant.mjs';

export function sourceRevision() {
  const cwd = new URL('../', import.meta.url);
  const hash = createHash('sha256');
  const files = ['.', 'tools'].flatMap(directory =>
    readdirSync(new URL(directory + '/', cwd)).filter(name => name.endsWith('.mjs'))
      .map(name => directory + '/' + name));
  for (const file of files.sort()) hash.update(file + '\0').update(readFileSync(new URL(file, cwd))).update('\0');
  const sourceHash = hash.digest('hex');
  const git = args => execFileSync('git', args, {cwd, stdio:['ignore', 'pipe', 'ignore']});
  try {
    const commit = git(['rev-parse', 'HEAD']).toString().trim();
    const changes = git(['diff', '--binary', 'HEAD', '--']);
    const dirty = git(['status', '--porcelain']).length > 0;
    return {commit, dirty, sourceHash, trackedDiff:changes.length ? createHash('sha256').update(changes).digest('hex') : null};
  } catch {
    return {commit:null, dirty:null, sourceHash, trackedDiff:null};
  }
}

function runOne({spec, label, policy, limit, combat, revision, keepTrace, collectMetrics}) {
  let session;
  let failure = null;
  try {
    session = new PlaySession(spec, revision, collectMetrics);
    session.run(policy, limit, combat);
  } catch (error) {
    failure = {message:error.message, stack:error.stack, step:session?.serial ?? 0, attempt:session?.attempt};
  }
  const result = session?.result(failure) ?? {
    seed:spec.seed, outcome:'error', mapTurn:null, hp:null, fights:[], cards:{}, relics:[],
    hpLost:0, hpRecovered:0, failure,
  };
  if (session && failure) session.trace.failure = failure;
  return {label, result, trace:(failure || keepTrace) ? session?.trace : undefined,
    ...(collectMetrics ? {metrics:metricsRecord({spec, revision, label, policy, combat, result,
      detail:session?.offerMetrics})} : {})};
}

if (!isMainThread && workerData?.playtestJobs) parentPort.postMessage(workerData.playtestJobs.map(runOne));

function runWorker(jobs) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {workerData:{playtestJobs:jobs}});
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code !== 0) reject(new Error('Playtest worker exited with code ' + code));
    });
  });
}

export async function runJobs(jobs, parallelism) {
  const count = Math.min(jobs.length, parallelism);
  if (count === 1) return jobs.map(runOne);
  const chunks = Array.from({length:count}, () => []);
  jobs.forEach((job, index) => chunks[index % count].push(job));
  const results = await Promise.all(chunks.map(runWorker));
  return jobs.map((_, index) => results[index % count][Math.floor(index / count)]);
}

const mean = (sum, count) => count ? Number((sum / count).toFixed(3)) : null;
const winRate = (wins, count) => mean(wins, count);
const increment = (counts, key) => counts.set(key, (counts.get(key) ?? 0) + 1);
const sortedEntries = counts => Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));

function countFight(rows, key, fight) {
  if (!rows.has(key)) {
    rows.set(key, {fights:0, completed:0, wins:0, escaped:0, turns:0, hpLost:0, hpRecovered:0});
  }
  const row = rows.get(key);
  row.fights++;
  if (!fight.outcome) return;
  row.completed++;
  row.wins += Number(fight.outcome === 'victory');
  row.escaped += Number(fight.outcome === 'escaped');
  for (const field of ['turns', 'hpLost', 'hpRecovered']) row[field] += fight[field];
}

function fightSummary(rows) {
  for (const row of rows.values()) {
    row.winRate = winRate(row.wins, row.completed);
    row.meanTurns = mean(row.turns, row.completed);
    row.meanHpLost = mean(row.hpLost, row.completed);
  }
  return sortedEntries(rows);
}

export function summarize(runs) {
  const outcomes = new Map();
  const encounters = new Map();
  const enemies = new Map();
  const cards = new Map();
  const relics = new Map();
  const totals = {hpLost:0, hpRecovered:0};
  for (const run of runs) {
    increment(outcomes, run.outcome);
    totals.hpLost += run.hpLost;
    totals.hpRecovered += run.hpRecovered;
    for (const [key, counts] of Object.entries(run.cards)) {
      if (!cards.has(key)) cards.set(key, {offered:0, picked:0, played:0, runSamples:0});
      const card = cards.get(key);
      for (const field of ['offered', 'picked', 'played']) card[field] += counts[field];
      card.runSamples++;
    }
    for (const fight of run.fights) {
      countFight(encounters, fight.encounter, fight);
      for (const key of fight.enemies ?? []) countFight(enemies, key, fight);
      for (const key of fight.relics) countFight(relics, key, fight);
    }
  }
  return {runs:runs.length, outcomes:sortedEntries(outcomes), ...totals, encounters:fightSummary(encounters),
    enemies:fightSummary(enemies), cards:sortedEntries(cards), relics:fightSummary(relics)};
}

export function makeReport(kind, settings, results, revision) {
  const groups = Object.fromEntries([...new Set(results.map(row => row.label))].map(label => {
    const runs = results.filter(row => row.label === label).map(row => row.result);
    return [label, {summary:summarize(runs), runs}];
  }));
  return {schema, kind, variant, revision, settings, groups};
}

function pairRuns(before, after) {
  const old = new Map(before.map(run => [run.seed, run]));
  const pairs = [];
  const unpairedCandidate = [];
  for (const run of after) {
    const baseline = old.get(run.seed);
    if (!baseline) {
      unpairedCandidate.push(run.seed);
      continue;
    }
    old.delete(run.seed);
    const comparable = !baseline.failure && !run.failure;
    const diff = key => comparable ? (run[key] ?? 0) - (baseline[key] ?? 0) : null;
    const turns = fights => fights.reduce((sum, fight) => sum + (fight.turns ?? 0), 0);
    pairs.push({seed:run.seed, before:baseline.outcome, after:run.outcome,
      hpLost:diff('hpLost'), hpRecovered:diff('hpRecovered'), hp:diff('hp'), mapTurn:diff('mapTurn'),
      level:baseline.level === undefined || run.level === undefined ? null : diff('level'),
      fights:comparable ? run.fights.length - baseline.fights.length : null,
      turns:comparable ? turns(run.fights) - turns(baseline.fights) : null});
  }
  const meanDelta = {};
  for (const field of ['hpLost', 'hpRecovered', 'hp', 'mapTurn', 'level', 'fights', 'turns']) {
    const measured = pairs.map(pair => pair[field]).filter(Number.isFinite);
    meanDelta[field] = mean(measured.reduce((sum, value) => sum + value, 0), measured.length);
  }
  return {pairs, unpairedBaseline:[...old.keys()], unpairedCandidate, meanDelta,
    replaySeeds:pairs.filter(pair => pair.before !== pair.after || pair.hpLost || pair.hpRecovered ||
      pair.turns || pair.hp || pair.fights || pair.level)
      .sort((a, b) => Number(b.before !== b.after) - Number(a.before !== a.after) ||
        Math.abs(b.hpLost ?? 0) - Math.abs(a.hpLost ?? 0)).map(pair => pair.seed)};
}

export const compareScenarios = (report, [a, b]) => pairRuns(report.groups[a].runs, report.groups[b].runs);

export function compareBatches(baseline, candidate) {
  if (baseline.kind !== 'batch' || candidate.kind !== 'batch' ||
      baseline.variant !== candidate.variant || baseline.variant !== variant ||
      baseline.schema !== schema || candidate.schema !== schema ||
      !isDeepStrictEqual(baseline.settings, candidate.settings)) {
    throw new Error('Compare requires batch reports for this game with matching policy and starting settings');
  }
  return {
    schema, kind:'comparison', variant, baseline:baseline.revision, candidate:candidate.revision,
    ...pairRuns(baseline.groups.campaign.runs, candidate.groups.campaign.runs),
  };
}

export function checkTrace(trace) {
  if (trace.schema !== schema || trace.variant !== variant || !Array.isArray(trace.steps)) {
    throw new Error('Unsupported trace schema or game variant');
  }
}

export function replayEngine(trace) {
  checkTrace(trace);
  let session;
  let step = 0;
  try {
    session = new PlaySession(trace.spec, trace.revision);
    if (!isDeepStrictEqual(session.trace.initial, trace.initial)) throw new Error('Initial state diverged');
    for (const expected of trace.steps) {
      step++;
      const legal = legalMoves(session.game).find(move => actionId(move) === actionId(expected.move));
      if (!legal || !isDeepStrictEqual(legal, expected.move)) throw new Error('Action is no longer legal');
      session.execute(expected.move);
      if (!isDeepStrictEqual(session.trace.steps.at(-1), expected)) throw new Error('Checkpoint diverged');
    }
  } catch (error) {
    return {ok:false, step, message:error.message, move:trace.steps[step - 1]?.move,
      expected:step ? trace.steps[step - 1]?.visible : trace.initial?.visible,
      actual:step ? session?.trace.steps[step - 1]?.visible : session?.trace.initial.visible,
      expectedDigest:step ? trace.steps[step - 1]?.digest : trace.initial?.digest,
      actualDigest:step ? session?.trace.steps[step - 1]?.digest : session?.trace.initial.digest};
  }
  return {ok:true, steps:step, outcome:session.result().outcome, reproducedPrefix:!!trace.failure};
}
