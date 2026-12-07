import {mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {parseArgs} from 'node:util';
import {PlaySession, gameSpec} from './playtest-game.mjs';
import {summarizeMetrics} from './playtest-metrics.mjs';
import {compareBatches, compareScenarios, makeReport, replayEngine, runJobs, sourceRevision} from './playtest-results.mjs';

const help = `Usage: node tools/playtest.mjs <command>
  play --seed SEED [--stats JSON] [--trace FILE] [--metrics FILE]
  batch --seed SEED [--seed SEED ...] [--policy conservative|aggressive] [--stats JSON]
        [--jobs N] [--limit N] [--out FILE] [--keep-traces] [--trace-dir DIR] [--metrics FILE]
  scenario FILE [--jobs N] [--limit N] [--out FILE] [--keep-traces] [--trace-dir DIR] [--metrics FILE]
  metrics FILE [--out FILE]
  compare BASELINE CANDIDATE [--out FILE]
  replay TRACE [--browser] [--viewport desktop|mobile] [--evidence DIR]
See docs/playtest.md for the interactive protocol and fixtures.`;

const commandOptions = {
  play:['seed', 'stats', 'trace', 'metrics'],
  batch:['seed', 'stats', 'policy', 'jobs', 'limit', 'out', 'keep-traces', 'trace-dir', 'metrics'],
  scenario:['jobs', 'limit', 'out', 'keep-traces', 'trace-dir', 'metrics'],
  metrics:['out'],
  compare:['out'],
  replay:['browser', 'viewport', 'evidence'],
};
const flags = new Set(['keep-traces', 'browser']);
const parseJson = async path => JSON.parse(await readFile(path, 'utf8'));
const emit = data => process.stdout.write(JSON.stringify(data) + '\n');

async function writeJson(path, value) {
  const target = resolve(path);
  await mkdir(dirname(target), {recursive:true});
  await writeFile(target, JSON.stringify(value, null, 2) + '\n');
}

async function writeMetrics(path, records) {
  const target = resolve(path);
  await mkdir(dirname(target), {recursive:true});
  await writeFile(target, records.map(record => JSON.stringify(record)).join('\n') + '\n');
}

function requireSeparatePaths(...paths) {
  const targets = paths.filter(Boolean).map(path => resolve(path));
  const comparable = process.platform === 'win32' ? targets.map(path => path.toLowerCase()) : targets;
  if (new Set(comparable).size < targets.length) throw new Error('Metrics, trace and report files require separate paths');
}

async function output(path, value) {
  if (path) await writeJson(path, value);
  emit(value);
}

async function tracePath(directory, prefix) {
  await mkdir(directory, {recursive:true});
  return resolve(await mkdtemp(resolve(directory, prefix + '-')), 'trace.json');
}

function positiveInt(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > max) throw new Error('Invalid limit ' + value);
  return number;
}

function settings(json = '{}') {
  const value = JSON.parse(json);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object for --stats');
  return value;
}

function seeds(values) {
  if (!Array.isArray(values) || !values.length ||
      values.some(value => typeof value !== 'string' || !value.trim()) || new Set(values).size !== values.length) {
    throw new Error('Supply a list of distinct nonempty string seeds');
  }
  return values;
}

async function play(options) {
  if (options.seed?.length !== 1) throw new Error('play requires exactly one --seed');
  requireSeparatePaths(options.trace, options.metrics);
  const session = new PlaySession(gameSpec(options.seed[0], settings(options.stats)), sourceRevision(), !!options.metrics);
  const input = createInterface({input:process.stdin, crlfDelay:Infinity});
  emit(session.state());
  try {
    for await (const line of input) {
      let request;
      try {
        request = JSON.parse(line);
        if (!request || typeof request !== 'object') throw new Error('Expected a request object');
        if (request.op === 'quit') break;
        if (request.op === 'state') emit(session.state());
        else if (request.op === 'inspect') emit({detail:session.inspect(request)});
        else if (request.op === 'act') emit(session.act(request.action, request.seq));
        else throw new Error('Unknown operation');
      } catch (error) {
        if (session.attempt || request?.op === 'act') {
          session.trace.failure = {message:error.message, stack:error.stack, step:session.serial, attempt:session.attempt};
          const trace = options.trace ?? await tracePath('out/playtest/traces', 'interactive');
          await writeJson(trace, session.trace);
          emit({error:'engine-error', message:error.message, seq:session.serial, trace});
          process.exitCode = 1;
          break;
        }
        emit({error:'invalid-request', message:error.message});
      }
    }
  } finally {
    input.close();
    if (options.trace && !session.trace.failure) await writeJson(options.trace, session.trace);
    if (options.metrics) {
      const result = session.result(session.trace.failure);
      const record = session.metricsRecord({label:'interactive', policy:'agent', combat:'mixed'}, result);
      await writeMetrics(options.metrics, [record]);
    }
  }
}

function readScenario(config) {
  if (!config || typeof config !== 'object' || typeof config.encounter !== 'string') {
    throw new Error('A scenario needs an encounter');
  }
  const {encounter, hp, maxHp, deck, relics} = config;
  const setups = config.setups;
  if (!setups || typeof setups !== 'object' || Array.isArray(setups) || Object.keys(setups).length !== 2) {
    throw new Error('A scenario needs exactly two named setups');
  }
  return Object.entries(setups).map(([label, setup]) => {
    if (!setup || typeof setup !== 'object' || Array.isArray(setup)) throw new Error('Invalid setup ' + label);
    const combat = setup.combat ?? 'auto';
    if (!['auto', 'greedy'].includes(combat)) throw new Error('Unknown combat policy ' + combat);
    const fixture = {encounter, hp, maxHp, deck, relics};
    for (const field of Object.keys(fixture)) {
      if (Object.hasOwn(setup, field)) fixture[field] = setup[field];
    }
    const {expect = {}} = setup;
    if (!expect || typeof expect !== 'object' || Array.isArray(expect) ||
        Object.entries(expect).some(([key, value]) => key === 'outcome' ?
          !['victory', 'defeat', 'escaped'].includes(value) :
          !['maxTurns', 'minRemainingHp'].includes(key) || !Number.isSafeInteger(value) || value < 0)) {
      throw new Error('Invalid assertions for ' + label);
    }
    return {label, fixture, combat, expect};
  });
}

function assertScenario(result, expected) {
  const failures = [];
  if (expected.outcome && result.outcome !== expected.outcome) {
    failures.push('Expected ' + expected.outcome + ', got ' + result.outcome);
  }
  if (expected.maxTurns !== undefined && !(result.fights[0]?.turns <= expected.maxTurns)) {
    failures.push('Expected at most ' + expected.maxTurns + ' turns');
  }
  if (expected.minRemainingHp !== undefined && !(result.hp >= expected.minRemainingHp)) {
    failures.push('Expected at least ' + expected.minRemainingHp + ' HP remaining');
  }
  return failures;
}

async function runPanel(kind, options, file) {
  requireSeparatePaths(options.out, options.metrics, file);
  const revision = sourceRevision();
  const jobs = positiveInt(options.jobs, 1, 32);
  const limit = positiveInt(options.limit, 7000);
  const policy = options.policy ?? 'conservative';
  if (!['conservative', 'aggressive'].includes(policy)) throw new Error('Unknown route policy ' + policy);
  const config = file ? await parseJson(file) : null;
  const setups = file ? readScenario(config) : [{label:'campaign', fixture:null, combat:'auto', expect:{}}];
  const seedList = seeds(config ? config.seeds : options.seed);
  const stats = config?.stats ?? settings(options.stats);
  const keepTrace = options['keep-traces'] || !!config;
  const work = setups.flatMap(setup => seedList.map(seed => ({
    ...setup, spec:gameSpec(seed, stats, setup.fixture), revision, limit, policy, keepTrace,
    collectMetrics:!!options.metrics,
  })));
  const results = await runJobs(work, jobs);
  const traceDir = options['trace-dir'] ?? (options.out ? options.out + '.traces' : 'out/playtest/traces');
  for (const [index, row] of results.entries()) {
    const assertions = config ? assertScenario(row.result, work[index].expect) : [];
    if (assertions.length) row.result.assertionFailures = assertions;
    if (row.trace && (row.result.failure || options['keep-traces'] || assertions.length)) {
      // Add a unique suffix so repeated runs keep the evidence for earlier reports.
      row.result.trace = await tracePath(traceDir, String(index + 1));
      await writeJson(row.result.trace, row.trace);
    }
  }
  const spec = work[0].spec;
  const report = makeReport(kind, {
    policy, limit, character:spec.character, stats:spec.stats,
    ...(config ? {setups:Object.fromEntries(setups.map(({label, ...setup}) => [label, setup]))} : {}),
  }, results, revision);
  if (config) report.comparison = compareScenarios(report, setups.map(setup => setup.label));
  if (options.metrics) await writeMetrics(options.metrics, results.map(row => row.metrics));
  await output(options.out, report);
  if (results.some(row => row.result.failure || row.result.assertionFailures)) process.exitCode = 1;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === 'help') {
    process.stdout.write(help + '\n');
    return;
  }
  if (!Object.hasOwn(commandOptions, command)) throw new Error('Unknown command ' + command);
  if (args.includes('--help')) {
    process.stdout.write(help + '\n');
    return;
  }
  const {values, positionals} = parseArgs({args, allowPositionals:true, options:Object.fromEntries(
    commandOptions[command].map(key => [key, {type:flags.has(key) ? 'boolean' : 'string', multiple:key === 'seed'}]),
  )});
  const expected = {play:0, batch:0, scenario:1, metrics:1, compare:2, replay:1}[command];
  if (positionals.length !== expected) throw new Error('See --help for ' + command + ' arguments');
  if (command === 'play') return play(values);
  if (command === 'batch' || command === 'scenario') return runPanel(command, values, positionals[0]);
  if (command === 'metrics') {
    requireSeparatePaths(positionals[0], values.out);
    return output(values.out, summarizeMetrics(await readFile(positionals[0], 'utf8')));
  }
  if (command === 'compare') {
    const [baseline, candidate] = await Promise.all(positionals.map(parseJson));
    return output(values.out, compareBatches(baseline, candidate));
  }
  const trace = await parseJson(positionals[0]);
  let result;
  if (values.browser) {
    const {replayBrowser} = await import('./playtest-browser.mjs');
    result = await replayBrowser(trace, {
      viewport:values.viewport ?? 'desktop',
      evidence:resolve(values.evidence ?? positionals[0] + '.browser-evidence'),
    });
  } else result = replayEngine(trace);
  emit(result);
  if (!result.ok) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  emit({error:error.message});
  process.exitCode = 1;
}
