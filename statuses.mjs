export const statuses = {
  cursed: {name:'Cursed', target:'card', mark:'✦', text:'This card has a 50% chance to fizzle when cast. Committed dice are spent.'},
  cardBurn: {name:'Card Burn', target:'card', mark:'♨', text:'Take 2 damage when you play this card.'},
  stunned: {name:'Stunned', target:'card', mark:'⚡', text:'Spend any die in the overlay socket to unlock this card.'},
  frozen: {name:'Frozen', target:'die', mark:'❄', text:'This die was turned into a visible 1. Reroll to clear Frozen.'},
  blind: {name:'Blind', target:'die', mark:'?', text:'Pips are hidden. An attempted commitment that fails the socket rule discards the card and its committed dice.'},
  dieBurn: {name:'Die Burn', target:'die', mark:'♨', text:'Take 2 damage when you commit this die. Block absorbs it first.'},
  ghost: {name:'Ghost', target:'die', mark:'◇', text:'Committing this die to a card gives it Exhaust for this combat, even through a reshuffle.'},
};
