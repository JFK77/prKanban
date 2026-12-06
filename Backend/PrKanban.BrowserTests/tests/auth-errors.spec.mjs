import { test, expect } from '@playwright/test';

test('session verification failures are shown instead of treated as logout', async ({ page }) => {
  await page.route('**/api/v1/auth/user', route => route.fulfill({
    status: 503, contentType: 'application/problem+json',
    body: JSON.stringify({ title: 'Unavailable' })
  }));
  await page.goto('/');
  await expect(page.getByText('Die Anmeldung konnte nicht geprüft werden. Bitte erneut versuchen.')).toBeVisible();
});
