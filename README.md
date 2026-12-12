# Ember Odds

A three-act dice deckbuilding roguelike. [Play on GitHub Pages](https://bit-rot.github.io/ember-odds/).

## Run locally

Serve this directory with any static HTTP server. For example, use
`python -m http.server 8080` and open `http://localhost:8080`. Add
`?seed=ember` to the URL for a repeatable run.

Reloading or choosing **Reset run** in the game menu returns to character selection. Runs stay in memory.

## Campaign

- Choose Warrior to start a run. Ember Knight is disabled for new runs and remains in the Card Gallery.
- The Warrior starts with four Strikes, four Defends, one Bump, and one Sundering Strike and gains cards from a separate pool. See the [Warrior card record](docs/warrior-cards.md) for the kept cards, removals, and upgrade placeholders.
- Strike deals damage and Defend grants Block equal to the die spent. Each upgrade adds 2 to that effect.
- Both characters start at 48 HP. Explore any unvisited passable hex bordering explored territory. One radius-six board holds 54 fights, 38 events, 12 elites, 10 campfires, six shops, and six impassable mountains. Fight and event types appear as you reach them. Services, elites, mountains, and treasure are visible from afar.
- Treasure appears on turns 5, 21, and 37, three to five traversable steps from explored territory. Each wave offers a common relic 80%, 70%, or 60% of the time, respectively. The other rolls favor uncommon relics, with another rarity available when a tier is exhausted.
- Bosses take turns 16, 32, and 48. Entering a boss fight clears unclaimed treasure and keeps your map position. The first two victories heal you fully and offer a rare card from three choices. The final boss ends the campaign.
- The first four normal fights per act use the easy bag. Subsequent normal fights use the hard bag. Elites and event fights leave that count alone. See the [encounter design brief](docs/eldritch-design.md).
- The Flooded Parish, Archive of Impossible Witnesses, and Shore of the Absent Moon each have their own encounter pools. The [Eldritch catalogue](docs/eldritch-encounters.md) describes the original roster, including boss phases, support units, and optional event fights.
- Each new foe uses its authored HP and attack values. Its intent reflects current buffs and debuffs, including the temporary Strength some enemies gain when you reroll.

## Rewards and shops

- Claim combat rewards one at a time from the victory dialog. Selecting **Card reward** opens a card picker with a **Show upgrades** checkbox for previewing each card’s upgrade. **Continue** returns to the map and leaves any unclaimed rewards behind.
- Start with 99 gold. Normal victories offer 10–20 gold and an optional card from three choices. Elite victories offer 25–35 gold, a card choice with elite rarity odds, and an unowned relic while supplies last. Common/uncommon/rare card odds start at 60/37/3 for normal fights and 50/40/10 for elites, before the existing rare offset.
- Shops stock five distinct character cards, one at half price, and up to three unowned relics. Card bases are 50/75/150 gold with ±5% variance. Relic bases are 175/225/275 gold with ±15% variance. Elite and shop relics use common/uncommon/rare odds of 55/30/15 before stock fallback. Deck removal costs 75 gold plus 25 per previous paid removal, once per shop. Cancelling costs no gold.
- Campfires offer one card upgrade or healing for 30% of maximum HP, rounded down before relic bonuses. Toggle **Show upgrades** in the upgrade picker to preview the changes. The relic panel describes acquired relics.

## Card Gallery

Open **Card Gallery** from the game menu to browse a character's starter and
draftable cards. Use **Show upgrades** to preview upgraded rules and sockets.

## Battle controls

These controls are for human play. Agents use the [direct CLI](docs/playtest.md).

**Auto turn** plays the rest of your current turn and resolves the enemy response. **Auto battle** resolves the fight immediately. **Win fight** ends it in a victory. You still choose which rewards to claim. If the AI reaches its safety limit, control returns to you.

The AI compares short sequences of legal plays. It checks for a finishing combination before committing dice to Block, weighs the enemy’s next move, and saves restricted dice for cards that need them. Planning uses simulated rolls for hidden outcomes.

## Combat statuses

Enemy intents show attack damage, hit count, and Block amounts. Icons identify buffs,
debuffs, and whether an upcoming status affects cards or dice. Enemies with
**Strength on Reroll** gain 2 Strength per die you reroll. **Lose Strength** tracks
how much Strength they lose after their turn. Active effects show their details on
the affected unit, card, or die.

Enemy status intents apply on the next player turn. **Cursed** can fizzle a cast, **Card Burn** costs 2 HP on play, and **Stunned** takes a die to unlock. **Frozen** turns the highest rolled dice into visible ones. **Blind** hides pips and spends the die and card immediately when the socket rule fails. **Die Burn** deals 2 damage when committed, which Block can absorb. **Ghost** gives that card copy Exhaust for the rest of combat, including after a reshuffle. Rerolls clear Frozen and retain other die statuses.

Select or drag a loose die to commit it to a socket. Committed dice stay in the card through End Turn. Only loose dice can be rerolled. Countdown progress applies immediately, and the final die can overspend. A Stackable socket accepts any number of dice of the shown face. Open **Statuses** in combat for the descriptions.

## Edit enemies and encounters

This checkout publishes a [copy of the enemy JSON](content/enemies.json). Edit
the source in Ember Lite, then run its compiler with `--mirror` and the path to
this checkout to update the JSON and game module together. Copy any new
portraits into `assets`.
[Enemy source and authoring commands](https://github.com/Bit-Rot/ember-lite#edit-enemies-and-encounters)

## Validate

The [direct playtesting CLI](docs/playtest.md) supports interactive campaigns,
single-fight fixtures, telemetry, and replay through Chromium. Agents choose
each action. Balance evaluation defaults to Ember Lite with all permanent
progression settings at zero.

Run `node --test test/*.test.mjs` for rules, encounters, relics, and the CLI.
The browser check in `test/browser.mjs` uses Node 18 or newer, `playwright-core@1.56.1`,
and a local Chromium installation referenced by `CHROME_BIN`. It starts its own
server. Set `PLAYWRIGHT_CORE` to the absolute module path if needed. Set
`EMBER_ODDS_EVIDENCE` to an existing directory to retain screenshots.

## References

- [Reedmark Five campaign map](https://github.com/Bit-Rot/reedmark-five/blob/d4bd48b3e378d682bbe0572449e209067c7ee78d/src/campaign-map.ts)
- [Reedmark Five map visuals](https://github.com/Bit-Rot/reedmark-five/blob/d4bd48b3e378d682bbe0572449e209067c7ee78d/src/campaign.css)
- [Spire Codex merchant pricing](https://spire-codex.com/merchant)
- [Versioned relic data](https://github.com/ptrlrd/spire-codex/blob/c31d99db33204a97fd4ca2ff9ebf222160adb3cb/data/eng/relics.json)
- [Mega Crit’s Blitz announcement](https://steamcommunity.com/games/2868840/announcements/detail/708914333639245838)
- [Spire Codex card rarity reference](https://spire-codex.com/mechanics/card-rarity)
- [Terry Cavanagh’s Jester design diary](https://distractionware.com/blog/2019/02/design-diary-the-jester/)
- [Dicey Dungeons equipment reference](https://wiki.diceydungeons.com/doku.php?id=equipment)
