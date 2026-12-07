import assert from 'node:assert/strict';
import {frontier} from '../campaign-map.mjs';
import {cards,characters} from '../content.mjs';
import {Game,canUpgrade,enemyIntent,seededRandom} from '../game.mjs';
import {icon} from '../icons.mjs';
import {playthrough} from './pilot.mjs';

import {action, activate, die, openHarness, phase} from '../tools/browser-harness.mjs';

const {browser, server, base:localBase} = await openHarness();
const base = process.env.EMBER_ODDS_URL ?? localBase;
const errors = [];
const capture = (page,name) => process.env.EMBER_ODDS_EVIDENCE ?
  page.screenshot({path:process.env.EMBER_ODDS_EVIDENCE + '/' + name + '.png'}) : undefined;

async function open(seed,width,height,character = 'knight') {
  const page = await browser.newPage({viewport:{width,height},hasTouch:width < 600,reducedMotion:'reduce'});
  page.on('pageerror',error => errors.push(error.message));
  page.on('response',response => {
    if (response.status() >= 400 && response.url().startsWith(base)) errors.push(response.status() + ' ' + response.url());
  });
  // Keep the existing Ember Knight combat coverage in a test-only session.
  if (character === 'knight') {
    await page.route('**/content.mjs',async route => {
      const response = await route.fetch();
      assert.ok(response.ok());
      await route.fulfill({contentType:'text/javascript',
        body:await response.text() + '\ncharacters.knight.disabled = false;\n'});
    });
  }
  await page.goto(base + '?seed=' + encodeURIComponent(seed));
  await page.getByRole('heading',{name:'Choose a character'}).waitFor();
  assert.equal(await phase(page),'character-select');
  if (character) {
    await activate(page,action(page,'character',character));
    assert.equal(await phase(page),'map');
    assert.equal(await page.getByRole('heading',{name:'Campaign map'}).count(),1);
    const deckSize = characters[character].starters.length;
    assert.equal(await page.getByRole('button',{name:'Deck, ' + deckSize + ' cards'}).count(),1);
  }
  return page;
}


async function buyCard(page,opening,shop,key) {
  await activate(page,action(page,'explore',opening));
  await activate(page,action(page,'event','leave'));
  await activate(page,action(page,'explore',shop));
  await activate(page,action(page,'shop',key));
  await activate(page,action(page,'leave-shop'));
}

function warriorShopFight(key, matches, preferredSeed) {
  function reachableTiles(game, kind) {
    const reach = frontier(game.map);
    return game.map.tiles.filter(tile => reach.has(tile.id) && tile.kind === kind);
  }
  const start = seed => new Game(seededRandom(seed),'warrior');
  function visit(seed,event,shop) {
    const game = start(seed);
    if (!game.explore(event) || !game.takeEvent('leave')) return;
    if (shop) {
      if (!game.explore(shop) || !game.takeWare(key)) return;
      game.leaveShop();
    }
    return game;
  }
  const seeds = Array.from({length:4000},(_,i) => 'browser-warrior-shop-' + i);
  if (preferredSeed) seeds.unshift(preferredSeed);
  for (const seed of seeds) {
    for (const event of reachableTiles(start(seed),'event')) {
      const beforeShop = visit(seed,event.id);
      if (!beforeShop) continue;
      for (const shop of reachableTiles(beforeShop,'shop')) {
        const beforeFight = visit(seed,event.id,shop.id);
        if (!beforeFight) continue;
        for (const fight of reachableTiles(beforeFight,'normal')) {
          const game = visit(seed,event.id,shop.id);
          if (!game.explore(fight.id) || game.phase !== 'battle') continue;
          const index = game.battle.hand.findIndex(card => card?.key === key);
          if (index >= 0 && matches(game,index)) return {seed,event:event.id,shop:shop.id,fight:fight.id,key};
        }
      }
    }
  }
  throw new Error('No browser shop fight for ' + key);
}

const warriorAnvilFight = () => warriorShopFight('anvil-drop',(game,index) => {
  const die = game.battle.dice.find(item => item.value === 6);
  if (!die || !game.placeDie(die.id,index,0)) return false;
  game.endTurn();
  return game.phase === 'battle' && game.battle.hand[index]?.sockets[0].some(item => item.id === die.id) &&
    game.battle.dice.some(item => item.value === 6);
},'browser-warrior-shop-1776');

function fightFixture(label, matches) {
  for (let i = 0; i < 200; i++) {
    const seed = 'browser-fight-' + i;
    const game = new Game(seededRandom(seed));
    const reach = frontier(game.map);
    const tile = game.map.tiles.find(tile => reach.has(tile.id) && tile.kind === 'normal');
    game.explore(tile.id);
    for (let wait = 0; wait < 4 && game.phase === 'battle'; wait++) {
      if (game.battle.enemies.some(enemy => matches(enemy,enemyIntent(enemy)))) {
        return {seed,game,tile,wait};
      }
      game.endTurn();
    }
  }
  throw new Error('No browser fixture for ' + label);
}

function shopFixture() {
  for (let i = 0; i < 200; i++) {
    const seed = 'browser-shop-' + i;
    const game = new Game(seededRandom(seed));
    const reachable = frontier(game.map);
    const opening = game.map.tiles.find(tile => reachable.has(tile.id) && tile.kind === 'event');
    game.explore(opening.id);
    const option = game.event.options.find(([, , key]) => ['leave','heal','small-heal','vent-heal','event-double'].includes(key));
    if (!option) continue;
    game.takeEvent(option[2]);
    const reach = frontier(game.map);
    const shop = game.map.tiles.find(tile => reach.has(tile.id) && tile.kind === 'shop');
    if (!shop) continue;
    game.explore(shop.id);
    return {seed,game,opening,option:option[2],shop};
  }
  throw new Error('No nearby shop fixture');
}

async function noHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => [...document.querySelectorAll('body *')].filter(element => {
    const rect = element.getBoundingClientRect();
    return rect.width && rect.right > innerWidth + 1 && !element.closest('.campaign-viewport');
  }).slice(0,12).map(element => [element.tagName,element.className,element.getBoundingClientRect().right]));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),page.viewportSize().width,JSON.stringify(overflow));
}

async function drag(page,from,to,during = async () => {}) {
  const box = await from.boundingBox();
  const destination = await to.boundingBox();
  assert.ok(box && destination);
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(destination.x+destination.width/2,destination.y+destination.height/2,{steps:8});
  await during();
  await page.mouse.up();
}

async function checkGalleryPool(dialog,character) {
  const {starters,pool} = characters[character];
  const groups = [['Starter',starters],['Common',pool.common],['Uncommon',pool.uncommon],['Rare',pool.rare]];
  const cardKeys = scope => scope.locator('[data-card-key]').evaluateAll(nodes => nodes.map(node => node.dataset.cardKey));
  assert.deepEqual(await dialog.getByRole('heading',{level:3}).allTextContents(),groups.map(([label]) => label));
  for (const [index,[,keys]] of groups.entries()) {
    const group = dialog.locator('.gallery-group').nth(index);
    const expected = [...new Set(keys)].sort((first,second) => cards[first].name.localeCompare(cards[second].name));
    assert.deepEqual(await cardKeys(group),expected);
  }
  const all = await cardKeys(dialog);
  assert.equal(all.length,new Set([...starters,...Object.values(pool).flat()]).size);
  assert.equal(await dialog.locator('[data-card-key="strike"]').count(),1);
  assert.equal(await dialog.locator('[data-card-key="defend"]').count(),1);
}

async function checkGallery(width,height) {
  const seed = 'browser-gallery';
  const startingCharacter = width === 320 ? 'warrior' : width === 390 ? null : 'knight';
  const page = await open(seed,width,height,startingCharacter);
  const menu = page.locator('#run-menu summary');
  const openButton = page.getByRole('button',{name:'Card Gallery',exact:true});
  const desktop = width >= 600;
  if (desktop) {
    const model = new Game(seededRandom(seed));
    const reach = frontier(model.map);
    const tile = model.map.tiles.find(entry => reach.has(entry.id) && entry.kind === 'normal');
    await action(page,'explore',tile.id).click();
    await page.locator('.dice-tray .die').first().press('Enter');
    assert.equal(await page.locator('.die.selected').count(),1);
  }

  const run = await page.locator('#room').innerHTML();
  const hud = await page.locator('#hud-stats').innerHTML();
  await (desktop ? menu.press('Enter') : menu.tap());
  assert.deepEqual(await page.locator('.run-menu-panel button').allTextContents(),['Card Gallery','Reset run']);
  await (desktop ? openButton.press('Enter') : openButton.tap());
  const dialog = page.getByRole('dialog',{name:'Card Gallery'});
  const character = dialog.getByRole('radiogroup',{name:'Character'});
  const radio = key => character.getByRole('radio',{name:characters[key].name});
  const characterButton = key => character.getByText(characters[key].name,{exact:true});
  const toggle = dialog.getByRole('checkbox',{name:'Show upgrades'});
  const close = dialog.getByRole('button',{name:'Close'});
  const scroller = dialog.getByRole('region',{name:'Cards'});
  await dialog.waitFor();
  const activeCharacter = startingCharacter ?? 'knight';
  assert.equal(await character.getByRole('radio',{checked:true}).count(),1);
  assert.equal(await radio(activeCharacter).isChecked(),true);
  assert.equal(await toggle.isChecked(),false);
  assert.equal(await radio(activeCharacter).evaluate(node => node === document.activeElement),true);
  const knightBox = await characterButton('knight').boundingBox();
  const warriorBox = await characterButton('warrior').boundingBox();
  assert.equal(knightBox.y,warriorBox.y);
  assert.ok(knightBox.x + knightBox.width <= warriorBox.x);
  await checkGalleryPool(dialog,activeCharacter);
  if (desktop) await page.keyboard.press('ArrowRight');
  else if (activeCharacter !== 'warrior') await characterButton('warrior').tap();
  assert.equal(await radio('warrior').isChecked(),true);
  assert.equal(await radio('knight').isChecked(),false);
  await checkGalleryPool(dialog,'warrior');
  const galleryImageSizes = await scroller.locator('img').evaluateAll(images =>
    Promise.all(images.map(async image => {
      await image.decode();
      return image.naturalWidth > 0 && image.naturalHeight > 0;
    })));
  assert.equal(galleryImageSizes.length,84);
  assert.ok(galleryImageSizes.every(Boolean));
  const bellows = scroller.locator('[data-card-key="bellows-guard"]');
  assert.match(await bellows.locator('.card-text').innerText(),/Gain 3 Block and 1 Strength this turn/);
  const piston = scroller.locator('[data-card-key="piston-engine"]');
  assert.match(await piston.locator('.card-text').innerText(),/1 reroll and 1 Strength this turn/);

  const strike = dialog.locator('[data-card-key="strike"]');
  const starter = key => dialog.locator('.gallery-group').first().locator('[data-card-key="' + key + '"]');
  const bump = starter('bump');
  const sundering = starter('sundering-strike');
  for (const retired of ['battering-ram','kite-shield','sine-wave','small-shield','spiked-shield']) {
    assert.equal(await dialog.locator('[data-card-key="' + retired + '"]').count(),0);
  }
  const whirlwind = dialog.locator('[data-card-key="whirlwind"]');
  const shieldbreaker = dialog.locator('[data-card-key="shieldbreaker"]');
  const battleAxe = dialog.locator('[data-card-key="battle-axe"]');
  for (const key of ['quick','dash']) {
    assert.deepEqual(await dialog.locator('[data-card-key="' + key + '"] .preview-slots .sr-only').allTextContents(),['4 or higher']);
  }
  assert.match(await strike.locator('.card-text').innerText(),/equal to the die’s value\./);
  assert.match(await whirlwind.locator('.card-text').innerText(),/Deal 6 damage X times to ALL enemies.*committed sixes/s);
  assert.match(await shieldbreaker.locator('.card-text').innerText(),/die’s value plus 2/);
  assert.deepEqual(await battleAxe.locator('.preview-slots .sr-only').allTextContents(),['4 or lower']);
  assert.deepEqual(await bump.locator('.preview-slots .sr-only').allTextContents(),['5 or lower']);
  assert.match(await bump.locator('.card-text').innerText(),/Increase the die by 1/);
  assert.match(await sundering.locator('.card-text').innerText(),/1 Vulnerable/);
  for (const card of [bump,sundering]) {
    assert.equal(await card.locator('img').evaluate(node => node.decode().then(() => node.naturalWidth > 0)),true);
  }

  if (desktop) {
    await page.keyboard.press('Tab');
    assert.equal(await scroller.evaluate(node => node === document.activeElement),true);
    await page.keyboard.press('Tab');
    assert.equal(await toggle.evaluate(node => node === document.activeElement),true);
    await page.keyboard.press('Space');
  } else {
    await toggle.tap();
  }
  assert.equal(await toggle.isChecked(),true);
  assert.match(await bellows.locator('.card-text').innerText(),/Gain 5 Block and 1 Strength this turn/);
  assert.match(await piston.locator('.card-text').innerText(),/1 reroll and 2 Strength this turn/);
  assert.match(await strike.locator('.card-text').innerText(),/plus 2/);
  assert.match(await whirlwind.locator('.card-text').innerText(),/Deal 7 damage X times to ALL enemies.*committed sixes/s);
  assert.match(await shieldbreaker.locator('.card-text').innerText(),/die’s value plus 4/);
  assert.deepEqual(await bump.locator('.preview-slots .sr-only').allTextContents(),['5 or lower']);
  assert.equal(await bump.getByText('Reusable 1',{exact:true}).count(),1);
  assert.match(await bump.locator('.card-text').innerText(),/Increase the die by 2/);
  assert.match(await sundering.locator('.card-text').innerText(),/2 Vulnerable/);
  assert.equal(await battleAxe.locator('.card-name sup').count(),1);
  assert.deepEqual(await battleAxe.locator('.preview-slots .sr-only').allTextContents(),['5 or lower']);
  await activate(page,characterButton('knight'));
  assert.equal(await toggle.isChecked(),true);
  await checkGalleryPool(dialog,'knight');
  assert.equal(await bump.count(),0);
  assert.equal(await sundering.count(),0);
  assert.match(await strike.locator('.card-text').innerText(),/plus 2/);
  await activate(page,characterButton('warrior'));
  await capture(page,'card-gallery-' + width);

  await noHorizontalOverflow(page);
  assert.equal(await scroller.evaluate(node => node.scrollWidth <= node.clientWidth),true);
  const upgradeLabel = dialog.getByText('Show upgrades',{exact:true});
  const footer = await upgradeLabel.boundingBox();
  const cardsBox = await scroller.boundingBox();
  const dialogBox = await dialog.boundingBox();
  assert.ok(footer.y >= cardsBox.y + cardsBox.height && footer.y + footer.height <= height);
  assert.ok(footer.x - dialogBox.x < 25);
  if (desktop) {
    await toggle.focus();
    await page.keyboard.press('Tab');
    assert.equal(await close.evaluate(node => node === document.activeElement),true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await toggle.evaluate(node => node === document.activeElement),true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await scroller.evaluate(node => node === document.activeElement),true);
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => document.querySelector('#gallery-cards').scrollTop > 0);
  } else {
    const rect = await scroller.boundingBox();
    const input = await page.context().newCDPSession(page);
    const x = Math.round(rect.x + rect.width/2);
    const y = Math.round(rect.y + rect.height*0.75);
    await input.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for (let step = 1; step <= 8; step++) {
      const nextY = Math.round(y - step*rect.height/16);
      await input.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:nextY}]});
    }
    // Hold the last point so the close tap happens after a normal pan, without a fling.
    await new Promise(resolve => setTimeout(resolve,140));
    await input.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.waitForFunction(() => document.querySelector('#gallery-cards').scrollTop > 0,null,{timeout:5000});
    await input.detach();
  }
  assert.deepEqual(await upgradeLabel.boundingBox(),footer);
  const closeBox = await close.boundingBox();
  assert.ok(closeBox.y >= 0 && closeBox.y + closeBox.height <= height);
  if (desktop) await page.keyboard.press('Escape');
  else await close.tap();
  await dialog.waitFor({state:'hidden',timeout:5000});
  await page.waitForFunction(() => document.activeElement === document.querySelector('#run-menu summary'));
  assert.equal(await page.locator('#room').innerHTML(),run);
  assert.equal(await page.locator('#hud-stats').innerHTML(),hud);

  await activate(page,menu);
  await activate(page,openButton);
  assert.equal(await radio(activeCharacter).isChecked(),true);
  assert.equal(await toggle.isChecked(),false);
  assert.equal(await scroller.evaluate(node => node.scrollTop),0);
  await page.close();
}

try {
  {
    const page = await open('disabled-knight',390,844,null);
    const knight = action(page,'character','knight');
    assert.ok(await knight.isDisabled());
    // Bypassing the native button guard must not start a run.
    await knight.evaluate(button => {
      button.disabled = false;
      button.click();
      button.disabled = true;
    });
    assert.equal(await phase(page),'character-select');
    await activate(page,action(page,'character','warrior'));
    assert.equal(await phase(page),'map');
    await page.close();
  }
  for (const [width,height] of [[1280,720],[320,568]]) {
    const seed = 'battle-controls';
    const model = new Game(seededRandom(seed));
    const reachable = frontier(model.map);
    const tile = model.map.tiles.find(entry => entry.kind === 'normal' && reachable.has(entry.id));
    const page = await open(seed,width,height);
    const go = (key,value) => activate(page,action(page,key,value));
    assert.equal(await page.getByRole('group',{name:'Battle assistance'}).count(),0);
    await go('explore',tile.id);
    const controls = page.getByRole('group',{name:'Battle assistance'});
    assert.deepEqual(await controls.getByRole('button').allTextContents(),['Auto turn','Auto battle','Win fight']);
    await noHorizontalOverflow(page);
    await capture(page,'battle-assist-' + width);
    await go('auto-turn');
    assert.equal(await phase(page),'battle');
    assert.match(await page.locator('.turn-label').innerText(),/^Turn 2/);
    await go('auto-battle');
    assert.equal(await phase(page),'reward');
    assert.equal(await page.locator('.gold').innerText(),'99');
    assert.equal(await controls.count(),0);
    assert.ok(await action(page,'open-reward-cards').isEnabled());
    await go('open-reward-cards');
    assert.equal(await page.getByRole('dialog',{name:'Choose a card'}).locator('[data-action="reward"]').count(),3);
    await page.close();

    const shortcut = await open(seed,width,height);
    await activate(shortcut,action(shortcut,'explore',tile.id));
    await activate(shortcut,action(shortcut,'win-fight'));
    assert.equal(await phase(shortcut),'reward');
    assert.equal(await shortcut.locator('.health b').innerText(),'48');
    assert.ok(await action(shortcut,'open-reward-cards').isEnabled());
    await activate(shortcut,action(shortcut,'reward-gold'));
    assert.ok(await action(shortcut,'reward-gold').isDisabled());
    await shortcut.close();
  }

  {
    const page = await open('browser-merc-0',390,844);
    await action(page,'explore','1,-1').tap();
    const gremlin = page.getByRole('button',{name:'Target Gremlin'});
    assert.match(await gremlin.getAttribute('aria-description'),/^Attack [0-9]+ × 2\. Debuff$/);
    assert.equal(await gremlin.locator('[data-intent="debuff"]').getAttribute('title'),'Debuff');
    await action(page,'inspect','statuses').tap();
    assert.match(await page.locator('.power-guide').innerText(),/Thievery/);
    await action(page,'close-inspect').tap();
    assert.equal(await page.locator('.gold').innerText(),'99');
    await action(page,'end-turn').tap();
    assert.equal(await page.locator('.gold').innerText(),'96');
    await action(page,'end-turn').tap();
    const weak = page.locator('.player .unit-stats [title="Weak"]');
    assert.equal(await weak.locator('path').getAttribute('d'),icon('brokenSword').match(/<path d="([^"]+)"/)[1]);
    await noHorizontalOverflow(page);
    await page.close();
  }
  {
    const {seed,game,tile,wait} = fightFixture('Mud Skipper buff', (enemy,move) => enemy.key === 'mud-skipper' && move.status?.id === 'frozen');
    for (const [width,height] of [[1280,720],[320,568]]) {
      const page = await open(seed,width,height,null);
      const chooseWarrior = action(page,'character','warrior');
      assert.equal(await chooseWarrior.locator('img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)),true);
      await activate(page,chooseWarrior);
      await activate(page,action(page,'explore',tile.id));
      for (let turn = 0; turn < wait; turn++) await activate(page,action(page,'end-turn'));
      const mud = game.battle.enemies.find(enemy => enemyIntent(enemy).status?.id === 'frozen');
      const enemy = action(page,'target',mud.id);
      assert.equal(await enemy.getAttribute('aria-description'),'Buff. Dice status');
      assert.deepEqual(await enemy.locator('.intent .stat').evaluateAll(nodes => nodes.map(node => node.title)),['Buff','Dice status']);
      assert.equal(await enemy.locator('.intent').innerText(),'');
      for (const portrait of [page.locator('.player img'),enemy.locator('img')]) {
        assert.equal(await portrait.evaluate(img => img.decode().then(() => img.naturalWidth > 0)),true);
      }
      await activate(page,action(page,'inspect','statuses'));
      assert.ok(!(await page.locator('#inspect').innerText()).includes('Thorns'));
      await activate(page,action(page,'close-inspect'));
      await activate(page,action(page,'end-turn'));
      assert.ok(await enemy.locator('.unit-stats [title="Thorns. Deals damage back when hit by an attack."]').count());
      await noHorizontalOverflow(page);
      await capture(page,'mud-skipper-' + width);
      await page.close();
    }
  }

  {
    const {seed,tile,wait} = fightFixture('Block', (enemy,move) => move.block);
    const page = await open(seed,320,568);
    await activate(page,action(page,'explore',tile.id));
    for (let turn = 0; turn < wait; turn++) await activate(page,action(page,'end-turn'));
    const block = page.locator('[data-intent="block"]').first();
    assert.equal(await block.innerText(),'');
    assert.equal(await block.getAttribute('title'),'Block');
    const description = await block.locator('xpath=ancestor::button').getAttribute('aria-description');
    assert.match(description,/(^|\. )Block(\.|$)/);
    await noHorizontalOverflow(page);
    await page.close();
  }

  for (const [width,height] of [[1280,720],[390,844],[320,568]]) await checkGallery(width,height);

  for (const [width,height] of [[1280,720],[390,844],[320,568]]) {
    const {seed,game,opening,option,shop} = shopFixture();
    const page = await open(seed,width,height);
    assert.equal(await page.locator('.campaign-hex').count(),127);
    assert.equal(await page.locator('.campaign-hex[data-kind="mountain"]').count(),6);
    assert.equal(await page.locator('button.campaign-hex').count(),6);
    assert.match(await page.locator('.campaign-hex[data-current]').innerText(),/Start\s+Cleared/);
    const board = page.locator('.campaign-board');
    assert.equal(await board.evaluate(node => node.style.getPropertyValue('--hex-size')),'62px');
    await activate(page,page.getByRole('button',{name:'Zoom in'}));
    assert.equal(await board.evaluate(node => node.style.getPropertyValue('--hex-size')),'74px');
    if (width < 600) {
      const viewport = page.locator('.campaign-viewport');
      await viewport.evaluate(node => { node.scrollLeft = 0; node.scrollTop = 0; });
      await page.getByRole('button',{name:'Center on your position'}).tap();
      const center = await viewport.boundingBox();
      const position = await page.locator('.campaign-hex[data-current]').boundingBox();
      assert.ok(Math.abs(center.x + center.width/2 - position.x - position.width/2) <= 1);
    }
    await activate(page,page.getByRole('button',{name:'Zoom out'}));
    assert.equal(await page.locator('.gold').innerText(),'99');
    assert.match(await page.locator('#trail').innerText(),/Boss at turn 16/);
    await noHorizontalOverflow(page);
    await capture(page,'map-' + width);
    if (width === 1280) await action(page,'explore',opening.id).press('Enter');
    else await action(page,'explore',opening.id).tap();
    await activate(page,action(page,'event',option));
    await activate(page,action(page,'explore',shop.id));
    assert.equal(await page.locator('.priced-card').count(),5);
    const sale = game.shop.options.find(item => item.sale);
    assert.match(await action(page,'shop',sale.key).innerText(),/Half price/);
    await noHorizontalOverflow(page);
    await capture(page,'shop-' + width);
    await activate(page,action(page,'shop','remove'));
    assert.match(await page.locator('.scene-heading').innerText(),/75 gold/);
    await activate(page,action(page,'cancel-choice'));
    assert.equal(await page.locator('.gold').innerText(),'99');
    await activate(page,action(page,'shop',sale.key));
    assert.equal(await page.locator('.gold').innerText(),String(99-sale.price));
    assert.equal(await action(page,'shop',sale.key).isEnabled(),false);
    await activate(page,action(page,'leave-shop'));
    assert.equal(await phase(page),'map');
    if (width === 320) {
      await page.locator('#run-menu summary').tap();
      await noHorizontalOverflow(page);
      await page.getByRole('button',{name:'Reset run'}).tap();
      assert.equal(await phase(page),'character-select');
      assert.equal(await page.locator('#hud-stats').isVisible(),false);
      assert.equal(await page.locator('#trail').isVisible(),false);
      assert.equal(await page.locator('.campaign-board').count(),0);
      await action(page,'character','warrior').tap();
      assert.equal(await phase(page),'map');
      assert.equal(await page.locator('.gold').innerText(),'99');
      assert.equal(await page.getByRole('button',{name:'Deck, 10 cards'}).count(),1);
      assert.match(await page.locator('#trail').innerText(),/ACT I\s+Map turn 0\s+Boss at turn 16/);
      assert.equal(await page.locator('button.campaign-hex').count(),6);
      assert.equal(await page.locator('.campaign-hex[data-current]').getAttribute('data-tile'),'0,0');
    }
    await page.close();
  }

  for (const [width,height] of [[1280,720],[390,844]]) {
    const page = await open('archetype-check-1805',width,height);
    await buyCard(page,'1,-1','1,-2','boulder');
    await activate(page,action(page,'explore','1,0'));
    for (let turn = 0; turn < 2; turn++) await activate(page,action(page,'end-turn'));
    const diceStatus = page.locator('[data-intent="dice-status"]').first();
    assert.equal(await diceStatus.innerText(),'');
    assert.equal(await diceStatus.getAttribute('title'),'Dice status');
    assert.ok((await diceStatus.locator('.glyph').boundingBox()).width >= 20);
    await activate(page,action(page,'end-turn'));
    const boulder = page.locator('[data-hand]').filter({has:page.getByText('Pocket Boulder',{exact:true})});
    const index = await boulder.getAttribute('data-hand');
    const blindId = await page.getByRole('button',{name:'Blind die',exact:true}).first().getAttribute('data-die');
    const hidden = die(page,blindId);
    assert.equal(await hidden.getAttribute('aria-label'),'Blind die');
    assert.equal(await hidden.locator('i').count(),0);
    const slot = action(page,'slot',index + ',0');
    assert.equal(await slot.innerText(),'(10)');
    const size = await slot.boundingBox();
    assert.ok(size.width >= (width < 600 ? 43 : 50));
    if (width === 1280) {
      await drag(page,hidden,slot,async () => {
        assert.equal(await page.locator('.die-ghost').count(),1);
        assert.equal(await page.locator('.die-ghost i').count(),0);
        assert.equal(await page.locator('.die-ghost').getAttribute('aria-label'),'Blind die');
      });
    } else {
      await hidden.tap();
      await slot.tap();
    }
    const committed = boulder.locator('[data-locked-die="' + blindId + '"]');
    assert.equal(await hidden.count(),0);
    assert.match(await committed.getAttribute('aria-label'),/^Die [1-6], committed$/);
    const face = Number((await committed.getAttribute('aria-label')).match(/\d/)[0]);
    const remaining = 10 - face;
    assert.equal(await slot.innerText(),'(' + remaining + ')');
    assert.equal(await slot.getAttribute('aria-label'),'Countdown 10, ' + remaining + ' remaining, 1 committed');
    assert.equal(await action(page,'play',String(index)).isEnabled(),false);
    await activate(page,action(page,'end-turn'));
    assert.equal(await committed.count(),1);
    assert.equal(await slot.innerText(),'(' + remaining + ')');
    await noHorizontalOverflow(page);
    await capture(page,'blind-countdown-' + width);
    await activate(page,action(page,'inspect','statuses'));
    assert.equal(await page.locator('.status-guide:not(.power-guide) dt').count(),7);
    assert.match(await page.locator('.status-guide .effect-blind').innerText(),/Pips are hidden/);
    await activate(page,action(page,'close-inspect'));
    assert.equal(await committed.count(),1);
    if (width === 1280) {
      const menu = page.locator('#run-menu summary');
      const reset = page.getByRole('button',{name:'Reset run'});
      await menu.press('Enter');
      assert.equal(await reset.isVisible(),true);
      await page.keyboard.press('Tab');
      const galleryEntry = page.getByRole('button',{name:'Card Gallery',exact:true});
      assert.equal(await galleryEntry.evaluate(button => button === document.activeElement),true);
      await page.keyboard.press('Tab');
      assert.equal(await reset.evaluate(button => button === document.activeElement),true);
      await page.keyboard.press('Escape');
      assert.equal(await reset.isVisible(),false);
      assert.equal(await menu.evaluate(summary => summary === document.activeElement),true);
      await menu.press('Enter');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      assert.equal(await phase(page),'character-select');
      assert.equal(await page.locator('[data-die]').count(),0);
      assert.equal(await page.getByRole('heading',{name:'Choose a character'}).evaluate(heading => heading === document.activeElement),true);
    }
    await page.close();
  }

  {
    const {seed,game,tile,wait} = fightFixture('Stunned', (enemy,move) => move.status?.id === 'stunned');
    const phone = await open(seed,390,844);
    await action(phone,'explore',tile.id).tap();
    for (let turn = 0; turn < wait; turn++) await action(phone,'end-turn').tap();
    assert.equal(await phone.locator('[data-intent="card-status"]').first().getAttribute('title'),'Card status');
    await action(phone,'end-turn').tap();
    game.endTurn();
    const index = game.battle.hand.findIndex(card => card.statuses.includes('stunned'));
    const socket = action(phone,'slot',index + ',-1');
    await action(phone,'status-detail',String(index)).tap();
    assert.match(await phone.locator('.status-guide').innerText(),/overlay socket/);
    await action(phone,'close-inspect').tap();
    await capture(phone,'stunned-390');
    const payment = game.battle.dice[0];
    await die(phone,payment.id).tap();
    await socket.tap();
    assert.equal(await socket.count(),0);
    assert.equal(await die(phone,payment.id).count(),0);
    assert.ok(await action(phone,'slot',index + ',0').count());
    await phone.close();
  }

  // Reach an early camp, then play both starter cards in the next battle.
  for (const [up,width,height] of [[false,1280,720],[true,390,844]]) {
    const page = await open('starter-check-62',width,height,'warrior');
    const click = (key,value) => activate(page,action(page,key,value));
    const card = name => page.locator('[data-hand]').filter({has:page.locator('.card-name').getByText(name,{exact:false})});
    const loose = value => page.locator('.dice-tray').getByRole('button',{name:'Die ' + value,exact:true}).first();
    await click('explore','1,0');
    await click('event','leave');
    await click('explore','1,1');
    await click('camp',up ? 'upgrade' : 'rest');
    if (up) {
      const preview = page.getByRole('checkbox',{name:'Show upgrades'});
      const choice = page.getByRole('button',{name:/Bump/});
      assert.equal(await preview.isChecked(),false);
      assert.deepEqual(await choice.locator('.preview-slots .sr-only').allTextContents(),['5 or lower']);
      await activate(page,preview);
      assert.equal(await preview.isChecked(),true);
      assert.deepEqual(await choice.locator('.preview-slots .sr-only').allTextContents(),['5 or lower']);
      assert.equal(await choice.getByText('Reusable 1',{exact:true}).count(),1);
      await noHorizontalOverflow(page);
      await capture(page,'upgrade-picker-' + width);
      await activate(page,preview);
      assert.deepEqual(await choice.locator('.preview-slots .sr-only').allTextContents(),['5 or lower']);
      await activate(page,preview);
      await click('cancel-choice');
      await click('camp','upgrade');
      assert.equal(await preview.isChecked(),false);
      await activate(page,choice);
    }
    await click('explore','2,0');

    const bump = card('Bump');
    const bumpIndex = await bump.getAttribute('data-hand');
    assert.equal(await bump.locator('.card-name sup').count(),Number(up));
    const rerolls = await action(page,'reroll').innerText();
    await activate(page,loose(up ? 3 : 4));
    await click('slot',bumpIndex + ',0');
    await click('play',bumpIndex);
    const faces = await page.locator('.dice-tray .die').evaluateAll(dice => dice.map(die => die.querySelectorAll('i').length));
    assert.deepEqual(faces,up ? [4,6,5] : [6,3,5]);
    if (up) {
      assert.equal(await bump.getByText('Reusable 1',{exact:true}).count(),1);
      await activate(page,loose(5));
      await click('slot',bumpIndex + ',0');
      await click('play',bumpIndex);
      assert.equal(await bump.count(),0);
    }
    assert.equal(await action(page,'reroll').innerText(),rerolls);

    const strikeIndex = await card('Sundering Strike').getAttribute('data-hand');
    await activate(page,loose(6));
    await click('slot',strikeIndex + ',0');
    await click('play',strikeIndex);
    assert.equal(await page.locator('[aria-label="Vulnerable 1"]').count(),1);
    await page.close();
  }

  {
    const {seed,event,shop,fight,key} = warriorShopFight('hot-rivet',game =>
      game.battle.dice.some(die => die.value === 5) &&
      game.battle.hand.some(card => card?.key === 'sundering-strike'));
    const page = await open(seed,390,844,'warrior');
    await buyCard(page,event,shop,key);
    await activate(page,action(page,'explore',fight));
    const index = name => page.locator('[data-hand]').filter({has:page.getByText(name,{exact:true})})
      .getAttribute('data-hand');
    const rivet = await index('Hot Rivet');
    const strike = await index('Sundering Strike');
    const five = page.locator('.dice-tray').getByRole('button',{name:'Die 5',exact:true}).first();
    const id = await five.getAttribute('data-die');
    const click = (key,value) => activate(page,action(page,key,value));
    await activate(page,five);
    await click('slot',rivet + ',0');
    await click('play',rivet);
    assert.equal(await die(page,id).getAttribute('aria-label'),'Die 6');
    assert.equal(await page.locator('[data-waiting="' + rivet + '"]').count(),1);
    await activate(page,die(page,id));
    await click('slot',strike + ',0');
    await click('play',strike);
    assert.equal(await page.locator('[aria-label="Vulnerable 1"]').count(),1);
    await page.close();
  }

  {
    const {seed,event,shop,fight,key} = warriorShopFight('riposte',game =>
      game.battle.dice.some(die => die.value % 2 === 0));
    const page = await open(seed,1280,720,'warrior');
    await buyCard(page,event,shop,key);
    await activate(page,action(page,'explore',fight));
    const card = page.locator('[data-hand]').filter({has:page.getByText('Riposte',{exact:true})});
    const index = await card.getAttribute('data-hand');
    await card.locator('img').evaluate(image => image.decode());
    const die = page.locator('.dice-tray').getByRole('button',{name:/^Die [246]$/}).first();
    await activate(page,die);
    await activate(page,action(page,'slot',index + ',0'));
    await activate(page,action(page,'play',index));
    assert.equal(await page.locator('[aria-label="Riposte 6"]').count(),1);
    await page.close();
  }

  for (const [skip,width,height] of [[false,1280,720],[true,390,844]]) {
    const {seed,event,shop,fight,key} = warriorShopFight('workbench',game =>
      game.battle.dice.some(die => die.value <= 2));
    const page = await open(seed,width,height,'warrior');
    await buyCard(page,event,shop,key);
    await activate(page,action(page,'explore',fight));
    const card = page.locator('[data-hand]').filter({has:page.getByText('Workbench',{exact:true})});
    const index = await card.getAttribute('data-hand');
    const die = page.locator('.dice-tray').getByRole('button',{name:/^Die [12]$/}).first();
    await activate(page,die);
    await activate(page,action(page,'slot',index + ',0'));
    await activate(page,action(page,'play',index));
    const confirm = action(page,'confirm-discard');
    const count = page.locator('[title="Discard pile"] b');
    const discarded = Number(await count.textContent());
    assert.ok(await confirm.isDisabled());
    assert.equal(await page.locator('[data-waiting="' + index + '"]').count(),1);
    const candidate = page.locator('button[data-action="discard"]:enabled').first();
    await activate(page,candidate);
    assert.equal(await candidate.getAttribute('aria-pressed'),'true');
    await activate(page,skip ? action(page,'skip-discard') : confirm);
    assert.equal(Number(await count.textContent()),discarded + Number(!skip));
    assert.equal(await action(page,'skip-discard').count(),0);
    await noHorizontalOverflow(page);
    await page.close();
  }

  for (const config of [
    {seed:'archetype-check-84',character:'knight',key:'whirlwind',event:'0,-1',shop:'-1,-1',fight:'1,0',width:1280,height:720},
    {...warriorAnvilFight(),character:'warrior',width:390,height:844},
  ]) {
    const {seed,character,key,event,shop,fight,width,height} = config;
    const page = await open(seed,width,height,character);
    await buyCard(page,event,shop,key);
    await activate(page,action(page,'explore',fight));
    const card = page.locator('[data-hand]').filter({has:page.getByText(cards[key].name,{exact:true})});
    const index = await card.getAttribute('data-hand');
    const slot = action(page,'slot',index + ',0');
    assert.equal(await slot.innerText(),key === 'whirlwind' ? '6 ×' : '6');
    const loose = page.locator('.dice-tray').getByRole('button',{name:'Die 6',exact:true}).first();
    const firstId = await loose.getAttribute('data-die');
    if (width === 1280) {
      await loose.press('Enter');
      await slot.press('Enter');
    } else {
      await loose.tap();
      await slot.tap();
    }
    assert.equal(await die(page,firstId).count(),0);
    const locked = card.locator('[data-locked-die="' + firstId + '"]');
    assert.equal(await locked.count(),1);
    await activate(page,action(page,'end-turn'));
    assert.equal(await locked.count(),1);
    const roll = action(page,'reroll');
    const originalCharges = await roll.innerText();
    if (width === 1280) {
      await drag(page,locked,roll);
      assert.equal(await page.locator('.die-ghost').count(),0);
      assert.match(await card.locator('.card-text').innerText(),/Deal 6 damage 1 time to ALL enemies/);
    } else {
      const rect = await locked.boundingBox();
      await page.touchscreen.tap(rect.x + rect.width/2,rect.y + rect.height/2);
      await roll.tap();
      assert.equal(await action(page,'play',index).isEnabled(),false);
    }
    assert.equal(await roll.innerText(),originalCharges);
    assert.equal(await locked.count(),1);
    await activate(page,loose);
    await activate(page,action(page,'slot',index + ',' + (key === 'whirlwind' ? '0' : '1')));
    assert.equal(await card.locator('[data-locked-die]').count(),2);
    if (key === 'whirlwind') assert.match(await card.locator('.card-text').innerText(),/Deal 6 damage 2 times to ALL enemies/);
    await noHorizontalOverflow(page);
    await capture(page,'locked-' + key + '-' + width);
    await activate(page,action(page,'play',index));
    assert.equal(await locked.count(),0);
    await page.close();
  }

  for (const [character,seed,width,height] of [['knight','ember-10',1280,720],['warrior','ember-3',390,844]]) {
    const complete = await open(seed,width,height,character);
    const {game,actions} = playthrough(seed,character);
    assert.equal(game.phase,'victory');
    const phases = new Set();
    const bosses = [];
    const rewards = complete.getByRole('dialog',{name:/Spoils|Act cleared/});
    const picker = complete.getByRole('dialog',{name:'Choose a card'});
    const checkedRewards = new Set();
    for (const step of actions) {
      const {action:kind,value} = step;
      const element = kind === 'die' ? die(complete,value) : action(complete,kind,value);
      const claim = kind === 'reward-gold' || kind === 'reward-relic';
      const checkAction = !checkedRewards.has(kind) && (claim || kind === 'open-reward-cards' || kind === 'reward');
      const stats = {'reward-gold':'.gold','reward-relic':'[data-value="relic"]',reward:'[data-value="deck"]'};
      const stat = stats[kind] && complete.locator('#hud-stats ' + stats[kind] + ' b');
      let expected;
      if (checkAction && stat) {
        const increase = kind === 'reward-gold' ? parseInt(await element.innerText(),10) : 1;
        expected = Number(await stat.innerText()) + increase;
      }
      if (checkAction && claim) {
        assert.equal(await rewards.isVisible(),true);
        const positions = await rewards.locator('.offer').evaluateAll(rows => rows.map(row => row.offsetTop));
        assert.ok(positions.every((y,index) => index === 0 || y > positions[index-1]));
      }
      try {
        if (checkAction) await activate(complete,element);
        else await element.evaluate(button => {
          if (button.disabled) throw new Error('Action disabled');
          button.click();
        },undefined,{timeout:1800});
      } catch (error) {
        throw new Error(character + ' replay failed at ' + JSON.stringify(step) + ' in ' + await phase(complete),{cause:error});
      }
      if (checkAction) {
        checkedRewards.add(kind);
        if (stat) assert.equal(Number(await stat.innerText()),expected);
        if (claim) assert.equal(await element.isDisabled(),true);
        if (step.action === 'open-reward-cards') {
          assert.equal(await picker.isVisible(),true);
          await noHorizontalOverflow(complete);
          const cardsInPicker = picker.locator('[data-action="reward"]');
          assert.equal(await cardsInPicker.count(),3);
          const checkbox = picker.getByRole('checkbox',{name:'Show upgrades'});
          assert.equal(await checkbox.isChecked(),false);
          const keys = await cardsInPicker.evaluateAll(nodes => nodes.map(node => node.dataset.value));
          const baseText = await cardsInPicker.allTextContents();
          await activate(complete,checkbox);
          assert.equal(await checkbox.isChecked(),true);
          assert.equal(await picker.locator('.card.upgraded').count(),keys.filter(key => canUpgrade({key})).length);
          assert.notDeepEqual(await cardsInPicker.allTextContents(),baseText);
          await capture(complete,'reward-cards-' + width);
          if (width < 600) await activate(complete,picker.getByRole('button',{name:'Back'}));
          else await checkbox.press('Escape');
          assert.equal(await picker.isVisible(),false);
          assert.equal(await rewards.isVisible(),true);
          assert.equal(await element.evaluate(button => button === document.activeElement),true);
          await activate(complete,element);
          assert.equal(await checkbox.isChecked(),false);
          assert.deepEqual(await cardsInPicker.allTextContents(),baseText);
          await activate(complete,checkbox);
        }
        if (step.action === 'reward') {
          assert.equal(await picker.isVisible(),false);
          assert.equal(await rewards.isVisible(),true);
          assert.equal(await action(complete,'open-reward-cards').isDisabled(),true);
        }
      }
      const current = await phase(complete);
      phases.add(current);
      if (step.action === 'boss') {
        const progress = await complete.locator('#trail').innerText();
        bosses.push(Number(progress.match(/Map turn (\d+)/)[1]));
        await capture(complete,character + '-boss-' + bosses.at(-1));
      }
    }
    for (const state of ['map','battle','reward','event','shop','choice','treasure','camp','victory']) assert.ok(phases.has(state),state);
    assert.deepEqual(bosses,[16,32,48]);
    assert.equal(checkedRewards.size,4);
    assert.equal(await complete.getByRole('heading',{name:'Campaign cleared'}).count(),1);
    await capture(complete,character + '-victory');
    await activate(complete,action(complete,'restart'));
    assert.equal(await phase(complete),'character-select');
    await activate(complete,action(complete,'character',character));
    assert.equal(await phase(complete),'map');
    await complete.close();
  }

  assert.deepEqual(errors,[]);
  console.log('Chromium passed battle assistance, combat portraits, enemy intents, reward claims, card upgrades, desktop and mobile layouts, keyboard and touch controls, locked dice, and both full campaigns.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
