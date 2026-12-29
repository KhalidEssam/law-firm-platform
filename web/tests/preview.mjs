import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'chrome',
});
try {
  const page = await browser.newPage({ baseURL: 'http://127.0.0.1:3011' });
  await mkdir('test-results', { recursive: true });
  for (const locale of ['en', 'ar']) {
    await page.goto('/');
    if (locale === 'ar') {
      await page.locator('.locale').click();
      await page.waitForSelector('html[lang=ar]');
    }
    for (const width of [1440, 390, 820]) {
      await page.setViewportSize({
        width,
        height: width === 390 ? 844 : 900,
      });
      await page.evaluate(() => document.fonts.ready);
      await page
        .locator('.hero')
        .evaluate((hero) =>
          Promise.all(
            hero
              .getAnimations({ subtree: true })
              .map((animation) => animation.finished),
          ),
        );
      await page.screenshot({
        path: 'test-results/' + locale + width + '.png',
      });
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const slug of ['services', 'help', 'memberships']) {
      await page.goto('/' + slug);
      await page.locator('.page-copy').waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const width of [1280, 390]) {
        await page.setViewportSize({
          width,
          height: width === 390 ? 844 : 900,
        });
        await page.screenshot({
          path: 'test-results/' + locale + width + '-' + slug + '.png',
          fullPage: true,
        });
      }
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
  console.log(await page.locator('main').innerText());
} finally {
  await browser.close();
}
