import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {gameSpec} from './playtest-game.mjs';
import {summarizeMetrics} from './playtest-metrics.mjs';
import {makeReport, runJobs, sourceRevision} from './playtest-results.mjs';
import {statsOptions, variant} from './playtest-variant.mjs';

const {values} = parseArgs({options:{out:{type:'string'}, jobs:{type:'string', default:'8'}}});
const jobs = Number(values.jobs);
if (!Number.isInteger(jobs) || jobs < 1 || jobs > 32) throw new Error('--jobs must be between 1 and 32');
const directory = values.out ?? 'out/playtest/baseline-30';
const revision = sourceRevision();
const panels = {
  discovery:Array.from({length:96}, (_, i) => 'warrior-balance-2026-' + i),
  holdout:Array.from({length:64}, (_, i) => 'warrior-holdout-2026-' + i),
};
const presets = Object.keys(statsOptions).length ? {
  zero:{},
  full:Object.fromEntries(Object.entries(statsOptions).map(([name, {steps}]) => [name, steps.at(-1)])),
} : {standard:{}};
const outcomes = [];
await mkdir(directory, {recursive:true});

async function json(name, value) {
  await writeFile(join(directory, name + '.json'), JSON.stringify(value, null, 2) + '\n');
}

for (const [panel, seeds] of Object.entries(panels)) {
  for (const policy of ['conservative', 'aggressive']) {
    for (const [preset, stats] of Object.entries(presets)) {
      const name = [panel, policy, preset].join('-');
      const work = seeds.map(seed => ({spec:gameSpec(seed, stats), revision, label:'campaign', policy,
        combat:'auto', limit:7000, collectMetrics:true}));
      const results = await runJobs(work, jobs);
      const failures = results.filter(row => row.result.failure);
      const metrics = results.map(row => JSON.stringify(row.metrics)).join('\n') + '\n';
      const spec = work[0].spec;
      await writeFile(join(directory, name + '.jsonl'), metrics);
      await json(name + '-metrics', summarizeMetrics(metrics));
      await json(name, makeReport('batch', {
        policy, limit:work[0].limit, character:spec.character, stats:spec.stats,
      }, results, revision));
      if (failures.length) {
        await json(name + '-failures', failures);
        process.exitCode = 1;
      }
      const summary = {panel, policy, preset, runs:seeds.length,
        wins:results.filter(row => row.result.outcome === 'victory').length, errors:failures.length};
      outcomes.push(summary);
      console.log(JSON.stringify(summary));
    }
  }
}
await json('manifest', {variant, revision, panels, outcomes});
