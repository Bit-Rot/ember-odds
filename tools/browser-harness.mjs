import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {extname} from 'node:path';

const require = createRequire(import.meta.url);
const mime = {'.html':'text/html', '.css':'text/css', '.mjs':'text/javascript', '.webp':'image/webp', '.png':'image/png'};
const root = new URL('../', import.meta.url);

export async function openHarness() {
  const {chromium} = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://localhost').pathname;
      const file = new URL('.' + (path === '/' ? '/index.html' : path), root);
      const type = mime[extname(file.pathname)];
      if (!file.href.startsWith(root.href) || !type) throw new Error('Not a static asset');
      const contents = await readFile(file);
      response.writeHead(200, {'content-type':type}).end(contents);
    } catch {
      response.writeHead(404).end();
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
  } catch (error) {
    await browser.close();
    throw error;
  }
  return {browser, server, base:'http://127.0.0.1:' + server.address().port + '/'};
}

export const action = (page, key, value = '') =>
  page.locator('[data-action=' + JSON.stringify(key) + '][data-value=' + JSON.stringify(String(value)) + ']');
export const die = (page, id) => page.locator('[data-die=' + JSON.stringify(String(id)) + ']');
export const phase = page => page.locator('#room').getAttribute('data-phase');
export const activate = (page, locator) => page.viewportSize().width < 600 ? locator.tap() : locator.click();
