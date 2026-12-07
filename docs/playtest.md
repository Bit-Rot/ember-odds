# Agent playtesting

Run from the repo root with Node 22. Headless play uses the same engine as the game and has no extra dependencies. All command results are JSON, and failures set a nonzero exit code. Use a seed from a batch report to reproduce the same campaign on the same source revision.

## Play a run interactively

```sh
node tools/playtest.mjs play --seed ember-18 --trace out/playtest/agent.json
```

Keep the process open and write one JSON object per line to stdin. Read the initial response before sending commands. It contains `seq`, the visible `state`, and legal action IDs in `actions`. Reuse only the IDs returned for the current sequence. Card actions refer to card instance IDs and die actions to die IDs. An invalid or stale submission returns an error and the current sequence without consuming a move.

| Request | Result |
| --- | --- |
| `{"op":"state"}` | Refresh the observation and legal actions. |
| `{"op":"act","seq":0,"action":"explore:1,0"}` | Take a listed action and return the next observation. |
| `{"op":"act","seq":1,"action":"auto-turn"}` | Let the combat AI play the current turn. |
| `{"op":"act","seq":1,"action":"auto-battle"}` | Let the combat AI resolve the rest of combat. |
| `{"op":"inspect","kind":"card","key":"strike"}` | Look up a card's rules, sockets, and upgrade. |
| `{"op":"inspect","kind":"relic","key":"iron"}` | Inspect a relic currently visible in the run. |
| `{"op":"inspect","kind":"map"}` | Get the full map using the player's fog of war. |
| `{"op":"quit"}` | End the session and save the trace. Closing stdin also saves it. |

Start by delegating combat and choosing the route, upgrades, and rewards yourself. Take over individual combat actions when investigating the AI or a specific interaction. The CLI starts as Warrior. Ember Lite accepts `--stats` with a JSON object such as `{"growth":20,"maxHpBonus":5}`. Use the same values offered by the Progression screen. Ember Odds uses its standard starting stats.

## Run a batch or compare revisions

```sh
node tools/playtest.mjs batch --seed ember-18 --seed ember-20 --jobs 2 --out out/playtest/candidate.json
node tools/playtest.mjs compare out/playtest/baseline.json out/playtest/candidate.json
```

Generate the baseline with the same command and settings from a second checkout. Use `--policy aggressive` to sample more fights and elites. Workers start each seed independently. Reports identify the Git commit, local source fingerprint, character, starting stats, and route policy. Pairing uses only shared seeds and reports any missing seeds.

The report includes each run and aggregates by encounter, individual enemy, card, and equipped relic. Card plays count accepted cast attempts, including Cursed fizzles. Offers count each newly presented set of shop, event, combat, or level-up cards. Picks count direct selections and purchases. HP loss and recovery include combat damage, healing, and direct changes such as event costs. Fight win rates use completed encounters as their denominator. Escapes and incomplete attempts have separate counts. Enemy and relic rates describe fights where that enemy or relic was present. Use a fixture to test whether changing a relic or card explains an observed difference.

Failures retain a trace and a stack when available. Use `--keep-traces` for successful runs or rerun a selected seed with that flag.

## Collect choice and combat metrics

```sh
node tools/playtest.mjs batch --seed ember-18 --seed pilot-5 --jobs 2 --metrics out/playtest/runs.jsonl
node tools/playtest.mjs metrics out/playtest/runs.jsonl --out out/playtest/metrics.json
```

The `--metrics` option also works with `play` and `scenario`. Each JSON Lines record describes one run and includes its source fingerprint, starting stats and pool sizes, fight outcomes, offer snapshots, and the first cast attempt of each card copy. The file is written when the command finishes, including partial runs that stop or report an engine error.

The report groups results by game, revision, progression, and pilot. Scenario fixtures are grouped by setup. Card rows separate drafts, combat rewards, boss rewards, shops, and events by act. A reopened event offer keeps its original identity. A draft reroll closes the original offer and creates a new one. For shop cards, eligibility means the player could buy the card at some point during that visit. Pick rate divides picks by resolved eligible offers. Ineligible appearances and unfinished decisions have their own counts.

To reproduce the expansion baseline from either checkout, run this command.

```sh
node tools/playtest-baseline.mjs --jobs 10 --out out/playtest/baseline-30
```

It runs the 96 discovery seeds and 64 held-out seeds using both route policies. Ember Lite runs zero and maximum progression, and Ember Odds uses its standard rules. Each cohort gets raw JSON Lines, a metrics summary, and a batch report that can be used with `compare` after a gameplay change. The manifest records the exact seed lists and outcomes. Use a separate output directory for each later pool revision.

The runner saves every cohort and returns a nonzero exit code when a pilot hits a safety limit or throws an error. The corresponding `*-failures.json` contains the failure and partial trace for each affected seed. Win rates use completed games as the denominator.

The Warrior expansion also records input faces, Block spent, hits, enemy HP lost,
Countdown pips advanced, and Strength gained during a cast. Installations and
their later triggers have separate entries. Each trigger lists the effect that
resolved, such as a Countdown advanced by Calibration Press. Converted sixes
retain their source in the log when a payoff accepts the die.

## Test one matchup

Save a fixture such as this one as `out/playtest/forge-seal.json`.

```json
{
  "encounter": "gremlin",
  "seeds": ["matchup-1", "matchup-2", "matchup-3"],
  "hp": 32,
  "setups": {
    "starter": {"expect": {"outcome": "victory"}},
    "forgeSeal": {"relics": ["iron"], "expect": {"outcome": "victory", "maxTurns": 12}}
  }
}
```

```sh
node tools/playtest.mjs scenario out/playtest/forge-seal.json --jobs 2 --out out/playtest/forge-seal-results.json
```

Supply exactly two named setups. Each can override `encounter`, `hp`, `maxHp`, `deck`, and `relics` from the fixture. A deck uses card keys or objects such as `{"key":"strike","up":true}`. Select `"combat":"greedy"` for a simple attack-first policy, or use the default `"auto"` for the game's combat AI. Optional `expect` fields include `outcome`, `maxTurns`, and `minRemainingHp`. Assertions apply to every seed and retain a trace on failure. Use the result as evidence for that matchup and starting setup.

## Replay a trace

```sh
node tools/playtest.mjs replay out/playtest/agent.json
node tools/playtest.mjs replay out/playtest/agent.json --browser --viewport mobile
```

Engine replay covers campaign and fixture traces. The browser option supports campaign traces and uses `playwright-core` and Chromium, with the same `PLAYWRIGHT_CORE` and `CHROME_BIN` settings as the browser tests. It starts a local server and a fresh browser profile, enters any progression settings through the UI, and replays resolved moves through actual controls. The default viewport is desktop. On a mismatch, examine the first failing action, browser errors, and screenshot in the returned evidence directory. Use `--evidence` to choose where to store them. A partial trace replays the completed prefix and retains the original failure details for follow-up.
