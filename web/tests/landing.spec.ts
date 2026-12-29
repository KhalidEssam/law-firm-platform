import { test, expect } from '@playwright/test';

for (const lang of ['en', 'ar']) {
  test(
    'landing service choices and portal steps in ' + lang,
    async ({ page }) => {
      const rtl = lang === 'ar';
      await page.setViewportSize({ width: rtl ? 320 : 390, height: 800 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      if (rtl) await page.locator('.locale').click();
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('.invitation h1')).toHaveCSS(
        'animation-name',
        'none',
      );
      await page.locator('.explore').click();
      await expect(page).toHaveURL(/#services$/);
      await expect(page.locator('.river')).toHaveCSS('transform', 'none');

      const choices = page.locator('.service-guide');
      await expect(choices.getByRole('link')).toHaveCount(0);
      await choices.getByRole('button').first().focus();
      await page.keyboard.press('Tab');
      await expect(choices.getByRole('button').nth(1)).toBeFocused();
      for (const slug of [
        'consultations',
        'legal-opinions',
        'litigation',
        'calls',
      ]) {
        const button = choices.locator('#select-' + slug);
        await button.press('Enter');
        await expect(button).toHaveAttribute('aria-expanded', 'true');
        await expect(choices.getByRole('region')).toHaveCount(1);
        await page.keyboard.press('Tab');
        const link = choices.getByRole('link');
        await expect(link).toBeFocused();
        await expect(link).toHaveAttribute('href', '/' + slug);
        await expect(link).toBeInViewport();
      }
      await choices.locator('#select-calls').press('Space');
      await expect(choices.getByRole('region')).toHaveCount(0);

      const guide = page.locator('.walkthrough');
      const step = guide.getByRole('heading');
      const next = guide.getByRole('button', {
        name: rtl ? 'الخطوة التالية' : 'Next step',
      });
      await next.scrollIntoViewIfNeeded();
      const y = (await next.boundingBox())?.y;
      for (const title of rtl
        ? ['تابع المحادثة', 'ارجع إلى التفاصيل في أي وقت', 'اشرح مسألتك']
        : [
            'Follow the conversation',
            'Keep the details together',
            'Describe your matter',
          ]) {
        await next.click();
        await expect(step).toHaveText(title);
        expect((await next.boundingBox())?.y).toBe(y);
      }
      await guide
        .getByRole('button', { name: rtl ? 'الخطوة السابقة' : 'Previous step' })
        .click();
      await expect(step).toHaveText(
        rtl ? 'ارجع إلى التفاصيل في أي وقت' : 'Keep the details together',
      );
      await expect(page.locator('.plan-note .text-link')).toHaveAttribute(
        'href',
        '/memberships',
      );
      await page.locator('.journey .text-link').click();
      await expect(page).toHaveURL(/\/sign-in$/);
    },
  );
}

test('animated landing choices open the selected service', async ({ page }) => {
  await page.goto('/');
  await page.locator('.explore').click();
  // A premature Playwright click can interrupt the native anchor scroll.
  await expect
    .poll(() =>
      page
        .locator('#services')
        .evaluate((section) => Math.abs(section.getBoundingClientRect().top)),
    )
    .toBeLessThanOrEqual(1);
  await page.locator('#select-legal-opinions').click();
  const opinion = page.getByRole('link', { name: 'Request a legal opinion' });
  await expect(opinion).toBeInViewport();
  await opinion.click();
  await expect(page).toHaveURL('/legal-opinions');
  await expect(page.locator('main .action')).toHaveAttribute(
    'href',
    '/sign-in?service=legal-opinions',
  );
});
