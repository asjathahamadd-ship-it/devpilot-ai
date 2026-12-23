/** Retakes the pictures in docs/screenshots. Start the app first, then run: npm run screenshots */
import { chromium } from '@playwright/test';

const url = process.env.APP_URL ?? 'http://127.0.0.1:8787';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

const desktop = { viewport: { width: 1280, height: 900 } };
const shots = [
  ['home', '/', desktop],
  ['home-dark', '/', { ...desktop, colorScheme: 'dark' }],
  ['errors', '/errors', desktop],
  ['explain', '/explain', desktop],
  ['diff', '/diff', desktop],
  [
    'errors-phone',
    '/errors',
    { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true },
  ],
] as const;

for (const [name, path, options] of shots) {
  const page = await browser.newPage(options);
  await page.goto(url + path);
  if (path !== '/') await page.getByRole('button', { name: 'Try an example' }).first().click();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: name.endsWith('phone') });
  await page.close();
}
await browser.close();
