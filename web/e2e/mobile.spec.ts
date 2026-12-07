import { expect, test } from '@playwright/test'
import { shot, signIn } from './helpers'

// The inbox and navigation on a phone.

test('inbox and menu work on a phone', async ({ page }, info) => {
  await signIn(page)
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible()
  await shot(page, info, 'inbox')
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect(page.getByRole('link', { name: 'New site' })).toBeVisible()
  await shot(page, info, 'menu')
  await page.getByRole('link', { name: 'New site' }).click()
  await expect(page.getByRole('heading', { name: 'New site' })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, 'no sideways scrolling').toBeLessThanOrEqual(0)
  await shot(page, info, 'new-site')
})
