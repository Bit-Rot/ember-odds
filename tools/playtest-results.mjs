import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {PlaySession, actionId, legalMoves, playDriver, schema} from './playtest-game.mjs';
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

export function checkTrace(trace) {
  if (trace?.schema !== schema || trace.driver !== playDriver) {
    throw new Error('Only current direct CLI traces are supported. Legacy traces may contain human-assist input.');
  }
  if (trace.variant !== variant || !Array.isArray(trace.steps)) {
    throw new Error('Unsupported trace format or game variant');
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
