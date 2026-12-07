import { expect, test } from '@playwright/test'
import { live, signIn } from './helpers'

// Pixel comparisons against committed baselines for screens whose content is fixed.
// Update baselines on purpose with: npx playwright test visual --update-snapshots

test('sign-in screen', async ({ page }) => {
  test.skip(!live, 'local runs have no sign-in screen')
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page).toHaveScreenshot('sign-in.png')
  await page.getByRole('button', { name: 'New here? Create an account' }).click()
  await expect(page).toHaveScreenshot('sign-up.png')
})

test('new site form', async ({ page }) => {
  await signIn(page)
  await page.goto('/sites/new')
  await expect(page.getByRole('heading', { name: 'New site' })).toBeVisible()
  // The sidebar lists the account's sites and the header its name; both vary.
  await expect(page.locator('main')).toHaveScreenshot('new-site.png', { mask: [page.locator('header')] })
})
