import {mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {parseArgs} from 'node:util';
import {PlaySession, gameSpec} from './playtest-game.mjs';
import {summarizeMetrics} from './playtest-metrics.mjs';
import {replayEngine, sourceRevision} from './playtest-results.mjs';

const help = `Usage: node tools/playtest.mjs <command>
  play --seed SEED [--fixture FILE] [--stats JSON] [--trace FILE] [--metrics FILE]
  metrics FILE [--out FILE]
  replay TRACE [--browser] [--viewport desktop|mobile] [--evidence DIR]
See docs/playtest.md for the interactive protocol and fixtures.`;

const commandOptions = {
  play:['seed', 'fixture', 'stats', 'trace', 'metrics'],
  metrics:['out'],
  replay:['browser', 'viewport', 'evidence'],
};
const flags = new Set(['browser']);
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

function settings(json = '{}') {
  const value = JSON.parse(json);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object for --stats');
  return value;
}

async function play(options) {
  if (options.seed?.length !== 1) throw new Error('play requires exactly one --seed');
  requireSeparatePaths(options.trace, options.metrics, options.fixture);
  const fixture = options.fixture ? await parseJson(options.fixture) : null;
  if (options.fixture && (!fixture || typeof fixture !== 'object' || Array.isArray(fixture) ||
      typeof fixture.encounter !== 'string')) {
    throw new Error('A fixture needs an encounter and optional HP, deck, or relics');
  }
  const spec = gameSpec(options.seed[0], settings(options.stats), fixture);
  const session = new PlaySession(spec, sourceRevision(), !!options.metrics);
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
      const record = session.metricsRecord(result);
      await writeMetrics(options.metrics, [record]);
    }
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === 'help') {
    process.stdout.write(help + '\n');
    return;
  }
  if (['batch','scenario','compare'].includes(command)) {
    throw new Error('Automated play and legacy comparisons are retired. Use play with explicit actions, and --fixture for matchups.');
  }
  if (!Object.hasOwn(commandOptions, command)) throw new Error('Unknown command ' + command);
  if (args.includes('--help')) {
    process.stdout.write(help + '\n');
    return;
  }
  const {values, positionals} = parseArgs({args, allowPositionals:true, options:Object.fromEntries(
    commandOptions[command].map(key => [key, {type:flags.has(key) ? 'boolean' : 'string', multiple:key === 'seed'}]),
  )});
  const expected = command === 'play' ? 0 : 1;
  if (positionals.length !== expected) throw new Error('See --help for ' + command + ' arguments');
  if (command === 'play') return play(values);
  if (command === 'metrics') {
    requireSeparatePaths(positionals[0], values.out);
    return output(values.out, summarizeMetrics(await readFile(positionals[0], 'utf8')));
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
