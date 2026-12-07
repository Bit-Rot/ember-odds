const attack = 'attack';
const skill = 'skill';
const power = 'power';

const any = '*';
const odd = 'O';
const even = 'E';

function card(name, rarity, type, slots, text, upgraded, icon, upgradedSlots = slots) {
  return {name, rarity, type, slots, text, upgraded, icon, upgradedSlots};
}

function warriorCard(name, rarity, type, slots, text, icon, options = {}) {
  const {upgrade = text, upgradedSlots = slots, ...traits} = options;
  return {...card(name, rarity, type, slots, text, upgrade, icon, upgradedSlots), ...traits};
}

const warriorCards = {
  'sidewall': warriorCard('Sidewall','common',skill,[odd],'Gain 4 Block. On a 3, advance your closest unfinished Countdown by 2.','shield', {
    upgrade:'Gain 6 Block. On a 3, advance your closest unfinished Countdown by 2.',
  }),
  'rivet-jab': warriorCard('Rivet Jab','common',attack,['3+'],'Deal 5 damage. Gain 2 Block if you rerolled this turn.','blade', {
    upgrade:'Deal 7 damage. Gain 2 Block if you rerolled this turn.',
  }),
  'anvil-feint': warriorCard('Anvil Feint','uncommon',attack,[odd],'Deal 6 damage. Gain 3 Block if you completed a Countdown earlier this turn.','hammer', {
    upgrade:'Deal 8 damage. Gain 3 Block if you completed a Countdown earlier this turn.',
  }),
  'backstep': warriorCard('Backstep','uncommon',skill,['3-'],'Gain 5 Block. On a 1, gain 1 reroll.','shield', {
    upgrade:'Gain 7 Block. On a 1, gain 1 reroll.',
  }),
  'tension-bar': warriorCard('Tension Bar','uncommon',skill,['5+'],'If you have an unfinished Countdown, spend up to 4 Block in pairs. Advance your closest unfinished Countdown by the Block spent. Then gain 6 Block.','split', {
    upgrade:'If you have an unfinished Countdown, spend up to 4 Block in pairs. Advance your closest unfinished Countdown by the Block spent. Then gain 8 Block.',
  }),
  'return-spring': warriorCard('Return Spring','uncommon',skill,['4'],'Gain 4 Block. Return the die as a 2.','split', {
    upgrade:'Gain 6 Block. Return the die as a 2.',exert:true,
  }),
  'heat-shield': warriorCard('Heat Shield','uncommon',skill,[even],'Gain 5 Block, plus 3 if you have temporary Strength.','shield', {
    upgrade:'Gain 7 Block, plus 3 if you have temporary Strength.',
  }),
  'chisel-burst': warriorCard('Chisel Burst','uncommon',attack,['6'],'Deal 4 damage to ALL enemies. Gain 1 reroll.','hammer', {
    upgrade:'Deal 5 damage to ALL enemies. Gain 1 reroll.',
  }),
  'weight-shift': warriorCard('Weight Shift','uncommon',skill,['(7)'],'Gain 6 Block. Apply 1 Weak.','shield', {
    upgradedSlots:['(6)'],
  }),
  'sledge-barrage': warriorCard('Sledge Barrage','rare',attack,['5+',even],'Deal 5 damage three times. Exhaust.','hammer', {
    upgrade:'Deal 6 damage three times. Exhaust.',oncePerBattle:true,
  }),
  'forged-mantle': warriorCard('Forged Mantle','rare',skill,['(14)'],'Gain 3 Plating and 5 Block. Exhaust.','shield', {
    upgradedSlots:['(11)'],oncePerBattle:true,
  }),
  'pressure-release': warriorCard('Pressure Release','rare',attack,['(10)'],'Deal 7 damage to ALL enemies. Gain 1 reroll.','spark', {
    upgrade:'Deal 9 damage to ALL enemies. Gain 1 reroll.',upgradedSlots:['(8)'],
  }),
  'locksmiths-brace': warriorCard('Locksmith’s Brace','rare',skill,['5','2-'],'Gain 9 Block. Return the lower die as a 6.','hammer', {
    upgrade:'Gain 12 Block. Return the lower die as a 6.',exert:true,
  }),
  'piston-engine': warriorCard('Piston Engine','rare',skill,[even,even],'For the rest of combat, your first Countdown completion each turn grants 1 reroll and 1 Strength this turn. Exhaust.','split', {
    upgrade:'For the rest of combat, your first Countdown completion each turn grants 1 reroll and 2 Strength this turn. Exhaust.',oncePerBattle:true,
  }),
  'redline': warriorCard('Redline','rare',skill,[even,odd],'Gain 6 Block and 2 Strength this turn. Exhaust.','flame', {
    upgrade:'Gain 6 Block and 3 Strength this turn. Exhaust.',oncePerBattle:true,
  }),
  'sure-footing': warriorCard('Sure Footing','common',skill,['3-'],'Gain 4 Block. Your next reroll this turn has a minimum result of 2.','shield', {
    upgrade:'Gain 6 Block. Your next reroll this turn has a minimum result of 2.',
  }),
  'close-the-gap': warriorCard('Close the Gap','common',attack,['5-'],'Deal damage equal to the die’s value plus 1. Apply 1 Weak if you spent Block on a card earlier this turn.','blade', {
    upgrade:'Deal damage equal to the die’s value plus 3. Apply 1 Weak if you spent Block on a card earlier this turn.',
  }),
  'true-edge': warriorCard('True Edge','uncommon',attack,[odd],'Deal 5 damage. On a 3, apply 1 Vulnerable.','blade', {
    upgrade:'Deal 7 damage. On a 3, apply 1 Vulnerable.',
  }),
  'coil-clamp': warriorCard('Coil Clamp','uncommon',skill,['2-'],'Gain 3 Block. If an earlier card granted Block this turn, advance your closest unfinished Countdown by the die’s value.','split', {
    upgrade:'Gain 3 Block. If an earlier card granted Block this turn, advance your closest unfinished Countdown by the die’s value plus 1.',
  }),
  'quench-plate': warriorCard('Quench Plate','uncommon',skill,['4+'],'Gain 6 Block, plus 2 if you spent Block on a card earlier this turn.','shield', {
    upgrade:'Gain 8 Block, plus 2 if you spent Block on a card earlier this turn.',
  }),
  'crimp-and-draw': warriorCard('Crimp and Draw','uncommon',attack,['(6)'],'Deal 5 damage. Gain 1 reroll.','blade', {
    upgradedSlots:['(5)'],
  }),
  'calibrated-grip': warriorCard('Calibrated Grip','uncommon',skill,['2-'],'Gain 2 Block. Your next reroll this turn also grants 1 Strength this turn.','die', {
    upgrade:'Gain 2 Block. Your next reroll this turn also grants 2 Strength this turn.',
  }),
  'temper-cycle': warriorCard('Temper Cycle','uncommon',skill,['6'],'Gain 4 Block and 1 reroll. Advance your closest unfinished Countdown by 2.','split', {
    upgrade:'Gain 4 Block and 1 reroll. Advance your closest unfinished Countdown by 3.',
  }),
  'ground-lance': warriorCard('Ground Lance','uncommon',attack,['4+'],'Deal 7 damage. If you have temporary Strength, gain 3 Block.','blade', {
    upgrade:'Deal 9 damage. If you have temporary Strength, gain 3 Block.',
  }),
  'calibration-press': warriorCard('Calibration Press','rare',skill,[even,odd],'For the rest of combat, if your first reroll each turn changes the face, advance your closest unfinished Countdown by 2. Exhaust.','hammer', {
    upgrade:'For the rest of combat, if your first reroll each turn changes the face, advance your closest unfinished Countdown by 3. Exhaust.',oncePerBattle:true,
  }),
  'guardbreak-forge': warriorCard('Guardbreak Forge','rare',attack,[even,even],'Spend up to 4 Block. Deal 9 damage plus the Block spent. If you spent 4 Block, apply 2 Vulnerable.','hammer', {
    upgrade:'Spend up to 4 Block. Deal 12 damage plus the Block spent. If you spent 4 Block, apply 2 Vulnerable.',
  }),
  'iron-shelter': warriorCard('Iron Shelter','rare',skill,['5+'],'Gain 14 Block. If you have temporary Strength, gain 1 Reduce. Exhaust.','shield', {
    upgrade:'Gain 17 Block. If you have temporary Strength, gain 1 Reduce. Exhaust.',oncePerBattle:true,
  }),
  'furnace-relay': warriorCard('Furnace Relay','rare',skill,['(10)'],'For the rest of combat, after your first cast each turn that spends a six, gain 2 Block and 1 Strength this turn. Exhaust.','flame', {
    upgradedSlots:['(8)'],oncePerBattle:true,
  }),
  'bellows-guard': warriorCard('Bellows Guard','common',skill,['2-'],'Gain 3 Block and 1 Strength this turn.','shield', {
    upgrade:'Gain 5 Block and 1 Strength this turn.',
  }),
  'furnace-pin': warriorCard('Furnace Pin','common',attack,['4+'],'Deal 5 damage. On a 6, gain 5 Block.','blade', {
    upgrade:'Deal 7 damage. On a 6, gain 5 Block.',
  }),
  'raking-cut': warriorCard('Raking Cut','uncommon',attack,[even],'Deal 2 damage twice. On a 2, gain 2 Block.','blade', {
    upgrade:'Deal 3 damage twice. On a 2, gain 2 Block.',
  }),
  workbench: warriorCard('Workbench','uncommon',skill,['2-'],'Gain 3 Block. You may discard one other uncommitted card.','hammer', {
    upgradedSlots:['3-'],exert:true,detail:'Cards with committed dice or Countdown progress cannot be discarded.',
  }),
  'forge-tongs': warriorCard('Forge Tongs','uncommon',skill,['3-'],'Spend up to 2 Block. If you spent any, increase the die by that amount and return it. Then gain 3 Block.','hammer', {
    upgrade:'Spend up to 2 Block. If you spent any, increase the die by that amount and return it. Then gain 4 Block.',exert:true,
  }),
  'follow-through': warriorCard('Follow Through','uncommon',attack,['2-'],'Deal 4 damage. Deal 4 more if you played another card using a six this turn.','blade', {upgradedSlots:['3-']}),
  'hilt-check': warriorCard('Hilt Check','uncommon',attack,[even],'Deal 3 damage. Apply 1 Weak.','brokenSword', {upgrade:'Deal 5 damage. Apply 1 Weak.'}),
  'safe-roll': warriorCard('Safe Roll','uncommon',attack,[odd],'Deal 4 damage. Your next reroll this turn has a minimum result of 3.','die', {upgrade:'Deal 4 damage. Your next reroll this turn has a minimum result of 4.'}),
  counterweight: warriorCard('Counterweight','rare',skill,[even],'If you have at least 3 Block, spend 3 to gain 1 Strength. Then gain 5 Block.','shield', {
    upgrade:'If you have at least 3 Block, spend 3 to gain 1 Strength. Then gain 7 Block.',exert:true,
  }),
  'pressure-bell': warriorCard('Pressure Bell','rare',skill,['(8)'],'For the rest of combat, your first Countdown completion each turn applies 1 Vulnerable to your current target. Exhaust.','flame', {
    upgradedSlots:['(6)'],oncePerBattle:true,
  }),
  'catch-tray': warriorCard('Catch Tray','rare',skill,[even,odd],'For the rest of combat, your first reroll each turn also gives you a die showing 1. Exhaust.','die', {
    upgradedSlots:[even],oncePerBattle:true,
  }),
  'hot-rivet': warriorCard('Hot Rivet','common',skill,['5'],'Gain 2 Block. Return the die as a 6.','spark', {upgrade:'Gain 4 Block. Return the die as a 6.',exert:true}),
  'fuse-strike': warriorCard('Fuse Strike','common',attack,['(4)'],'Deal 6 damage.','flame', {upgrade:'Deal 8 damage.'}),
  'shield-hook': warriorCard('Shield Hook','common',attack,['3-'],'Spend up to 3 Block. Deal damage equal to the die’s value plus twice the Block spent.','shield', {upgradedSlots:['4-']}),
  'salvage-guard': warriorCard('Salvage Guard','common',skill,['2-'],'Gain 4 Block. Gain 2 more if you rerolled this turn.','shield', {upgradedSlots:['3-']}),
  'wide-arc': warriorCard('Wide Arc','common',attack,[even],'Deal 4 damage to all enemies.','wind', {upgrade:'Deal 5 damage to all enemies.'}),
  'tempered-edge': warriorCard('Tempered Edge','uncommon',attack,['4+'],'Deal 6 damage. On a 6, apply 1 Weak.','blade', {upgrade:'Deal 8 damage. On a 6, apply 1 Weak.'}),
  'signal-hammer': warriorCard('Signal Hammer','uncommon',attack,[odd],'Deal 4 damage. Deal 5 more if you completed a Countdown this turn.','hammer', {upgrade:'Deal 6 damage. Deal 5 more if you completed a Countdown this turn.'}),
  'set-stance': warriorCard('Set Stance','uncommon',skill,[odd],'Gain 4 Block. Gain 4 more if you gained Block from an earlier card play this turn.','shield', {upgrade:'Gain 6 Block. Gain 4 more if you gained Block from an earlier card play this turn.'}),
  riposte: warriorCard('Riposte','rare',skill,[even],'For the rest of combat, the first time each round you fully block an enemy attack, deal 6 damage to the attacker. Exhaust.','shield', {
    upgrade:'For the rest of combat, the first time each round you fully block an enemy attack, deal 8 damage to the attacker. Exhaust.', oncePerBattle:true,
  }),
  'second-spark': warriorCard('Second Spark','uncommon',attack,['3+'],'Deal 4 damage plus 2 per reroll used this turn, up to 4 bonus damage.','spark', {upgrade:'Deal 6 damage plus 2 per reroll used this turn, up to 4 bonus damage.'}),
  'clockwork-clamp': warriorCard('Clockwork Clamp','uncommon',attack,['2-'],'Deal 3 damage. If you rerolled this turn, advance your closest unfinished Countdown by 3.','split', {
    upgrade:'Deal 5 damage. If you rerolled this turn, advance your closest unfinished Countdown by 3.',
    detail:'Targets the socket with the fewest pips remaining, breaking ties from left to right.',
  }),
  bump: warriorCard('Bump','basic',skill,['5-'],'Increase the die by 1.','die', {upgrade:'Increase the die by 2, up to 6.',upgradedReusable:1}),
  'sundering-strike': warriorCard('Sundering Strike','basic',attack,[any],'Deal damage equal to the die’s value. On a 6, apply 1 Vulnerable.','blade', {upgrade:'Deal damage equal to the die’s value. On a 6, apply 2 Vulnerable.'}),
  'anvil-drop': warriorCard('Anvil Drop','rare',attack,['6','6'],'Deal 32 damage. Gain 6 Block.','hammer', {upgrade:'Deal 40 damage. Gain 6 Block.'}),
  brace: warriorCard('Brace','uncommon',skill,[even,even],'Double your current Block. Exhaust.','shield', {upgradedSlots:[even],oncePerBattle:true}),
  'echo-gear': warriorCard('Echo Gear','rare',skill,['(18)'],'For the rest of combat, committing a die to a countdown reduces another random unfinished countdown by the die’s value. Exhaust.','split', {upgradedSlots:['(12)'],oncePerBattle:true}),
  'flint-wheel': warriorCard('Flint Wheel','rare',skill,['**'],'For the rest of combat, whenever you reroll a die, deal 2 damage to the targeted enemy. Exhaust.','spark', {upgrade:'For the rest of combat, whenever you reroll a die, deal 3 damage to the targeted enemy. Exhaust.',oncePerBattle:true}),
  'furnace-guard': warriorCard('Furnace Guard','common',skill,['6'],'Gain 12 Block.','shield', {upgrade:'Gain 15 Block.'}),
  'guarded-cut': warriorCard('Guarded Cut','common',attack,['4+'],'Deal 5 damage. Cast for free while you have at least 10 Block.','blade', {upgrade:'Deal 7 damage. Cast for free while you have at least 10 Block.',exert:true}),
  'iron-charge': warriorCard('Iron Charge','uncommon',attack,['(10)'],'Deal 15 damage. Cast early by paying 1 Block per point remaining.','blade', {upgradedSlots:['(8)']}),
  'layered-plate': warriorCard('Layered Plate','rare',skill,['6','6'],'Gain 6 Plating. Exhaust.','shield', {upgradedSlots:['5+','5+'],oncePerBattle:true}),
  'loaded-forge': warriorCard('Loaded Forge','rare',skill,['6'],'For the rest of combat, gain 1 reroll whenever you cast using one or more sixes. Exhaust.','flame', {upgrade:'For the rest of combat, gain 2 rerolls whenever you cast using one or more sixes. Exhaust.',oncePerBattle:true}),
  'ratchet-guard': warriorCard('Ratchet Guard','uncommon',skill,[],'Gain X Block. Gains 1 Block every time you reroll.','shield', {upgrade:'Gain X Block. Gains 2 Block every time you reroll.',detail:'Starts at 0 and resets when cast.'}),
  shieldbreaker: warriorCard('Shieldbreaker','common',attack,[any],'Deal damage equal to the die’s value plus 2. Gain Block equal to the enemy Block this hit removed.','hammer', {upgrade:'Deal damage equal to the die’s value plus 4. Gain Block equal to the enemy Block this hit removed.'}),
  'siege-engine': warriorCard('Siege Engine','uncommon',attack,['(8)','(8)'],'Deal 12 damage. Gain 12 Block.','hammer', {upgradedSlots:['(6)','(6)']}),
  spillover: warriorCard('Spillover','rare',skill,['(10)'],'For the rest of combat, when a die overspends a countdown, deal damage to ALL enemies equal to the excess. Exhaust.','flame', {upgradedSlots:['(6)'],oncePerBattle:true}),
  watchtower: warriorCard('Watchtower','uncommon',skill,['(10)'],'For the rest of combat, gain 3 Block whenever you complete a countdown. Exhaust.','shield', {upgrade:'For the rest of combat, gain 4 Block whenever you complete a countdown. Exhaust.',oncePerBattle:true}),
  'battering-ram': warriorCard('Battering Ram', 'uncommon', attack, ['**'], 'Deal damage equal to twice your Block. Spend all your Block.', 'hammer', {upgradedSlots:[even]}),
  'battle-axe': warriorCard('Battle Axe', 'common', attack, ['4-'], 'Deal damage equal to twice the die’s value.', 'blade', {upgradedSlots:['5-']}),
  broadsword: warriorCard('Broadsword', 'common', attack, [any], 'Deal damage equal to the die’s value plus 2.', 'blade', {upgrade:'Deal damage equal to the die’s value plus 3.'}),
  buckler: warriorCard('Buckler','common',skill,['(4)'],'Gain 6 Block.','shield', {upgrade:'Gain 8 Block.'}),
  blight: warriorCard('Blight', 'rare', skill, ['(24)'], 'Double the enemy’s Poison.', 'sap', {upgradedSlots:['(18)']}),
  candle: warriorCard('Candle', 'uncommon', skill, ['2+'], 'Lose 1 HP. Decrease the die by 1.', 'flame', {upgrade:'Lose 1 HP. Increase the die by 1.', upgradedSlots:['5-'], exert:true, reusable:true}),
  'chocolate-cookie': warriorCard('Chocolate Cookie', 'rare', skill, ['(12)'], 'Gain 1 Fury to repeat your next cast’s effect.', 'fist', {upgradedSlots:['(9)']}),
  claw: warriorCard('Claw', 'common', attack, ['3-'], 'Deal damage equal to the die’s value. Apply 1 Poison.', 'blade', {upgradedSlots:['5-']}),
  'copper-shield': warriorCard('Copper Shield', 'rare', skill, [any], 'Gain Block equal to twice the die’s value. Exhaust.', 'shield', {upgrade:'Gain Block equal to triple the die’s value. Exhaust.', oncePerBattle:true}),
  'crescent-moon-blade': warriorCard('Crescent Moon Blade', 'uncommon', attack, [any], 'On even turns, deal damage equal to the die’s value. On odd turns, gain that much Block.', 'blade', {upgrade:'On even turns, deal damage equal to the die’s value plus 2. On odd turns, gain that much Block.'}),
  'crystal-sword': warriorCard('Crystal Sword','rare',attack,[any],'Deal damage equal to twice the die’s value. Exhaust.','blade', {upgrade:'Deal damage equal to triple the die’s value. Exhaust.',oncePerBattle:true}),
  dagger: warriorCard('Dagger', 'common', attack, ['3-'], 'Deal damage equal to the die’s value.', 'blade', {upgrade:'Deal damage equal to the die’s value plus 1.', reusable:true}),
  detonator: warriorCard('Detonator', 'uncommon', attack, [even], 'Deal damage equal to the enemy’s current Poison.', 'spark', {upgradedSlots:[any]}),
  fireworks: warriorCard('Fireworks', 'uncommon', attack, [even], 'Deal 1 damage per stack of status effects on the enemy.', 'spark', {upgrade:'Deal 2 damage per stack of status effects on the enemy.'}),
  'half-moon-charm': warriorCard('Half Moon Charm', 'uncommon', skill, ['(6)'], 'Gain a die showing 6.', 'die', {upgradedSlots:['(4)']}),
  'iron-shield': warriorCard('Iron Shield', 'common', skill, [any], 'Gain Block equal to the die’s value.', 'shield', {upgrade:'Gain Block equal to the die’s value plus 1.'}),
  'juggling-ball': warriorCard('Juggling Ball', 'uncommon', attack, ['3-'], 'Deal damage equal to the die’s value. Roll a die.', 'die', {upgradedSlots:['4-'], exert:true}),
  'kite-shield': warriorCard('Kite Shield', 'uncommon', skill, ['(14)'], 'Gain 8 Block.', 'shield', {upgradedSlots:['(10)']}),
  'last-stand': warriorCard('Last Stand', 'rare', skill, ['(12)'], 'Survive your next lethal hit or HP loss at 1 HP. This protection cannot stack. Exhaust.', 'heart', {upgradedSlots:['(9)'],oncePerBattle:true}),
  'lightning-rod': warriorCard('Lightning Rod', 'rare', attack, ['**'], 'While in hand, store HP lost. Deal damage equal to the stored amount, then clear it.', 'spark', {upgradedSlots:[even]}),
  'midnight-charm': warriorCard('Midnight Charm', 'rare', skill, ['(10)'], 'Gain two dice showing 6.', 'die', {upgradedSlots:['(5)'], exert:true}),
  'nail-bat': warriorCard('Nail Bat', 'uncommon', attack, [any], 'Deal damage equal to the die’s value plus 3. Lose 2 HP if in hand at the start of your turn.', 'hammer'),
  'pea-shooter': warriorCard('Pea Shooter', 'common', attack, ['(5)'], 'Deal 2 damage.', 'blade', {upgrade:'Deal 4 damage.', reusable:true}),
  'polar-star': warriorCard('Polar Star', 'uncommon', attack, ['5-'], 'Deal damage equal to twice the die’s value. Even turns only.', 'spark', {upgrade:'Deal damage equal to twice the die’s value. Odd turns only.'}),
  quarterstaff: warriorCard('Quarterstaff', 'common', attack, [even], 'Deal damage equal to the die’s value. On a 4, return the die.', 'blade', {upgradedSlots:[any], exert:true}),
  'rusty-sword': warriorCard('Rusty Sword', 'common', attack, ['5-'], 'Deal damage equal to the die’s value. Double it if below half HP.', 'blade'),
  scissors: warriorCard('Scissors','uncommon',attack,['6'],'Deal 6 damage. Split the die into two dice totaling 6.','split', {upgrade:'Deal 8 damage. Split the die into two dice totaling 6.',exert:true}),
  'shield-bash': warriorCard('Shield Bash','uncommon',attack,[even],'Deal damage equal to your current Block.','shield', {upgradedSlots:[any]}),
  'sine-wave': warriorCard('Sine Wave', 'uncommon', skill, ['**'], 'Increase the first die by 1. Decrease the second by 1. A 7 splits into a 6 and a 1. A 0 disappears.', 'split', {upgrade:'Increase both dice by 1. Each 7 splits into a 6 and a 1.', exert:true}),
  singularity: warriorCard('Singularity', 'uncommon', skill, ['3+'], 'Turn the die into a 1.', 'die', {upgradedSlots:['2+'], exert:true, reusable:true}),
  slingshot: warriorCard('Slingshot', 'common', attack, ['1'], 'Deal 1 damage. Roll a die.', 'blade', {upgradedSlots:['2-'], exert:true}),
  'snake-eye-charm': warriorCard('Snake Eye Charm', 'uncommon', skill, ['(6)'], 'Gain two dice showing 1.', 'die', {upgradedSlots:['(3)'], exert:true}),
  'thick-skin': warriorCard('Thick Skin', 'uncommon', skill, ['3-'], 'Gain Block equal to the die’s value. Return the die.', 'shield', {upgrade:'Gain Block equal to the die’s value. Gain 1 Reduce. Return the die.', exert:true}),
  'toxic-ooze': warriorCard('Toxic Ooze', 'common', attack, [any], 'Deal damage equal to the die’s value. On a 6, apply 2 Poison.', 'sap', {upgrade:'Deal damage equal to the die’s value. On a 6, apply 3 Poison.'}),
};

export const cards = {
  strike: card('Strike', 'basic', attack, [any], 'Deal damage equal to the die’s value.', 'Deal damage equal to the die’s value plus 2.', 'blade'),
  defend: card('Defend', 'basic', skill, [any], 'Gain Block equal to the die’s value.', 'Gain Block equal to the die’s value plus 2.', 'shield'),
  bash: card('Bash', 'basic', attack, ['4+'], 'Deal 6 damage. Apply 2 Vulnerable.', 'Deal 8 damage. Apply 3 Vulnerable.', 'hammer'),
  splitter: card('Splitter', 'common', skill, ['2+'], 'Split the die into two dice totaling its value.', 'Split the die into two dice totaling its value. Gain 1 reroll.', 'split'),
  hammer: card('Hammer Time', 'common', attack, ['6'], 'Deal 12 damage.', 'Deal 15 damage.', 'hammer'),
  sand: card('Pocket Sand', 'common', skill, [any], 'Gain 2 Block. Roll a die.', 'Gain 4 Block. Roll a die.', 'spark'),
  balanced: card('Balanced Strike', 'common', attack, [even], 'Deal 3 damage. Gain 3 Block.', 'Deal 5 damage. Gain 5 Block.', 'shield'),
  lucky: card('Lucky Day', 'common', skill, [any], 'Roll a die.', 'Roll a die. Gain 1 reroll.', 'die'),
  uppercut: card('Uppercut', 'common', attack, [odd], 'Deal 1 damage 3 times.', 'Deal 1 damage 4 times.', 'fist'),
  jab: card('Jab Jab…', 'common', attack, [any], 'Deal 3 damage. Gain 2 Strength this turn.', 'Deal 5 damage. Gain 3 Strength this turn.', 'fist'),
  quick: card('Quick Strike', 'common', attack, ['4+'], 'Deal 6 damage. Gain 1 reroll.', 'Deal 8 damage. Gain 2 rerolls.', 'blade'),
  dash: card('Dash', 'common', skill, ['4+'], 'Gain 6 Block. Gain 1 reroll.', 'Gain 8 Block. Gain 2 rerolls.', 'wind'),
  immolate: card('Immolate', 'common', attack, ['(5)'], 'Lose 1 HP. Deal 5 damage to all enemies.', 'Lose 1 HP. Deal 7 damage to all enemies.', 'flame'),
  increment: card('Increment', 'common', skill, ['4-'], 'Increase the die by 1.', 'Increase the die by 1.', 'die', ['5-']),
  whirlwind: {...card('Whirlwind','uncommon',attack,['6*'],'Deal 6 damage X times to ALL enemies.','Deal 7 damage X times to ALL enemies.','wind'), detail:'X is the number of committed sixes.'},
  reset: card('Reset', 'uncommon', skill, [even], 'Discard 1 other card. Roll a die.', 'Discard up to 2 other cards. Roll a die.', 'split'),
  rapid: card('Rapid Fire', 'uncommon', attack, [any, any], 'Deal 2 damage 5 times.', 'Deal 3 damage 5 times.', 'spark'),
  boulder: card('Pocket Boulder', 'uncommon', attack, ['(10)'], 'Deal 8 damage. Apply 1 Weak and 1 Vulnerable.', 'Deal 12 damage. Apply 1 Weak and 1 Vulnerable.', 'hammer'),
  angry: card('So Angry', 'rare', power, ['**'], 'Gain 2 Strength at the start of each turn.', 'Gain 3 Strength at the start of each turn.', 'flame'),
  shields: {...card('Shields Up','rare',skill,[even,even],'For the rest of combat, Block carries over between turns. Exhaust.','For the rest of combat, Block carries over between turns. Exhaust.','shield',[even]),oncePerBattle:true},
  impervious: card('Impervious', 'rare', skill, ['6'], 'Gain 30 Block. Exhaust.', 'Gain 40 Block. Exhaust.', 'shield'),
  calculus: card('Calculus', 'rare', power, ['(6)'], 'Gain 1 Strength this turn whenever you reroll.', 'Gain 2 Strength this turn whenever you reroll.', 'die'),
  ...warriorCards,
};

function rarityPool(keys) {
  return Object.fromEntries(['common', 'uncommon', 'rare'].map(rarity => [
    rarity, keys.filter(key => cards[key].rarity === rarity),
  ]));
}

const retiredWarriorOffers = new Set([
  'battering-ram','blight','broadsword','candle','chocolate-cookie','claw',
  'crescent-moon-blade','dagger','detonator','fireworks','iron-shield','kite-shield',
  'lightning-rod','nail-bat','pea-shooter','polar-star','quarterstaff','rusty-sword',
  'sine-wave','singularity','snake-eye-charm','thick-skin','toxic-ooze',
]);

export const pool = rarityPool(Object.keys(cards).filter(key => !Object.hasOwn(warriorCards,key)));

export const characters = {
  knight: {
    name:'Ember Knight', icon:'flame', disabled:true,
    starters:['strike','strike','strike','strike','defend','defend','defend','defend','bash'],
    pool,
  },
  warrior: {
    name:'Warrior', icon:'shield',
    starters:['strike','strike','strike','strike','defend','defend','defend','defend','bump','sundering-strike'],
    pool:rarityPool([...Object.keys(warriorCards).filter(key => !retiredWarriorOffers.has(key)),
      'quick','dash','hammer','whirlwind','shields']),
  },
};

export const events = [
  {name:'The Toll Furnace', text:'An iron furnace still burns. A card lies beyond its mouth.',
    options:[['Reach in','Lose 6 HP. Choose an upgraded uncommon.', 'event-uncommon'], ['Pass by','', 'leave']]},
  {name:'An Ashen Cistern', text:'A basin holds rainwater beneath a blanket of ash.',
    options:[['Drink','Heal 12 HP.', 'heal'], ['Search the drain','Choose a common card.', 'event-common']]},
  {name:'The Hungry Mold', text:'Two halves of a casting mold chatter in the draft.',
    options:[['Feed it','Transform one card.', 'event-transform'], ['Pass by','', 'leave']]},
  {name:'A Hammer in the Wall', text:'A smith’s hammer hangs from a chain bolted into cracked stone.',
    options:[['Use the hammer','Upgrade one card.', 'event-upgrade'], ['Break the chain','Lose 3 HP. Upgrade two random cards.', 'event-double']]},
  {name:'The Thin Bridge', text:'An old bridge sags over the warm dark.',
    options:[['Lighten your pack','Remove one card.', 'event-remove'], ['Take the stairs','Heal 7 HP.', 'small-heal']]},
  {name:'The Silent Broker', text:'A masked broker places three objects on a slab.',
    options:[['Make a trade','Lose 5 HP. Choose a relic.', 'event-relic'], ['Pass by','', 'leave']]},
  {name:'Cinders in the Wall', text:'Three etched cards turn in the heat above a cracked vent.',
    options:[['Take a card','Choose a card.', 'event-reward'], ['Seal the vent','Heal 8 HP.', 'vent-heal']]},
];

const challenge = (name,text,options) => ({name,text,options:[
  ...options.map(([label,key]) => [label,'Enter combat.','fight:' + key]),
  ['Walk away','','leave'],
]});

events.push(
  challenge('The Kiln Trials','Three cold urns stand beneath a row of levers.',[
    ['Light the practice kiln','practice-kiln'],['Light the trial kiln','trial-kiln'],['Light the judgment kiln','judgment-kiln'],
  ]),
  challenge('The Hanging Loom','Something in the tangled cords tugs from the other side.',[['Cut the cords','thread-leech']]),
  challenge('A Counterfeit Seal','The vendor’s gilded wares carry the same crooked stamp.',[['Confront the vendor','gilt-swindler']]),
  challenge('The Soot Banner','A silent challenger drives a charred banner into the path.',[['Accept the challenge','soot-challenger']]),
  challenge('The Foundry Contest','Two bell makers have barred the way with their test pieces.',[['Enter the ring','foundry-duel']]),
  challenge('The Cold Gallery','A curator steps out from behind a row of unlit lanterns.',[['Pass the threshold','unlit-curator']]),
);
