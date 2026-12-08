# Direct agent playtesting

Use Node 22 from the repo root. Balance evaluation defaults to **Ember Lite,
Warrior, and zero permanent progression**. Omit `--stats` and record the seed
and revision. Playing and advancing the run can still earn experience, draft
cards, and unlock run rewards.

**Auto Battle, Auto Turn, and Win Fight are human controls.** Agents select
each action from the current CLI observation. Automation may transport those
choices, collect telemetry, and replay a saved direct trace. Game automation,
combat solvers, and scripted decision policies cannot supply agent balance
evidence. A fixed, scripted rules test verifies a specific contract and does
not evaluate difficulty. See the [evidence record](playtest-evidence.md).

## Start a campaign

```sh
node tools/playtest.mjs play --seed warrior-direct-01   --trace out/playtest/agent.json --metrics out/playtest/agent.jsonl
```

Read the first JSON response. It includes `seq`, the visible `state`, and
legal action IDs in `actions`. Send one JSON request per input line and read
the reply before choosing again. Use the current response's sequence and an
action it lists. Card actions use card instance IDs. Blind dice hide their
faces, and the interface hides upcoming draws and unexplored room details.

| Request | Result |
| --- | --- |
| `{"op":"state"}` | Refresh the observation and legal actions. |
| `{"op":"act","seq":0,"action":"explore:1,0"}` | Take the listed action if available. |
| `{"op":"inspect","kind":"card","key":"strike"}` | Read a card's rules, sockets, and upgrade. |
| `{"op":"inspect","kind":"map"}` | Read the map with the player's fog of war. |
| `{"op":"quit"}` | Save the trace and metrics and exit. Closing stdin also saves. |

Record the pilot identity, final phase, and the alternatives behind any
finding. Do not count partial campaigns as losses. Ember Lite exposes
`--stats` for specific progression-UI tests. Keep those runs out of the
zero-progression cohort.

## Play a single matchup

Save one explicit setup in a JSON file. Use the same seed and equal deck
sizes for the setups being compared, and have the agent play both. A deck
entry can be a card key or an object with `key` and `up`.

```json
{
  "encounter": "parish-latched-crossing",
  "hp": 30,
  "deck": ["strike", "strike", "defend", "defend", "bump", "sundering-strike", "wide-arc"],
  "relics": []
}
```

```sh
node tools/playtest.mjs play --seed group-01 --fixture out/playtest/setup.json   --trace out/playtest/group-01.json --metrics out/playtest/group-01.jsonl
```

## Replay and summarize

```sh
node tools/playtest.mjs replay out/playtest/agent.json
node tools/playtest.mjs replay out/playtest/agent.json --browser --viewport mobile
node tools/playtest.mjs metrics out/playtest/agent.jsonl
```

The engine can replay campaign and fixture traces. Chromium replay supports
campaign traces and uses `CHROME_BIN` and `PLAYWRIGHT_CORE` as in the browser
tests. It checks the recorded actions against the visible game state.
Keep the trace and metrics together with the source revision and pilot’s
decision notes. Current traces and metrics use schema 2 and the
`direct-cli` driver. The driver identifies the interface. The pilot notes
and test procedure establish who chose the actions. Older data cannot
establish this because delegated turns were written as individual moves.

Metrics retain offers and decisions, the first cast attempt of each
card copy, fight HP and outcomes, and recorded Warrior triggers and
realized effects. Group by seed, revision, progression, and fixture.
For a draft comparison, preserve the state and full offer before the choice
and record the other legal action, including passing when available.
