# Agent instructions

- Balance testing uses Ember Lite at zero permanent progression by default.
  Use Ember Odds or a different progression preset only when the task needs
  that comparison. Record the settings and source revision.
- Agents play through `node tools/playtest.mjs play` and choose individual
  actions from player-visible CLI responses. Auto Battle, Auto Turn, and
  Win Fight are human controls. Never use them for agent play, balance
  evaluation, data collection, or selecting actions indirectly through
  the combat planner.
- Helpers may transport explicitly chosen actions, collect telemetry, and
  replay direct traces. Automated decision policies and historical
  delegated data cannot count as agent balance evidence. Keep fixed code
  tests and balance findings distinct. Document the pilots, seeds,
  progression, revision, and important alternative choices.
- Follow [the CLI workflow](docs/playtest.md) and check the [evidence
  record](docs/playtest-evidence.md) before citing archived results.
