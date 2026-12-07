import { expect, test } from '@playwright/test'
import { answerInterview, createSite, live, shot, signIn, SLOW } from './helpers'

// The main path, through the real UI: create a site, answer the interview, approve the
// library, topic map and calendar, draft, review in the editor, publish, and read the post on
// the hosted blog. On the live stack this runs against real sign-in, Supabase and OpenRouter.

test('from interview to a published post on the hosted blog', async ({ page }, info) => {
  const name = `Ledgerly ${Date.now().toString(36)}`
  await signIn(page)
  await shot(page, info, 'inbox')

  await createSite(page, name)
  await shot(page, info, 'interview-open')
  await answerInterview(page)
  await shot(page, info, 'interview-answered')

  // Approve the proposed library entries.
  await page.getByRole('link', { name: 'Review proposed entries' }).click()
  await expect(page.getByTestId('entry').first()).toBeVisible({ timeout: SLOW })
  // Let extraction for the remaining answers finish before approving everything.
  await expect(page.getByTestId('jobs-running')).toBeHidden({ timeout: SLOW })
  await page.reload()
  await expect(page.getByTestId('entry').first()).toBeVisible({ timeout: SLOW })
  await shot(page, info, 'library-proposed')
  await page.getByRole('button', { name: /Approve all/ }).click()
  await expect(page.getByText(/Approved \d+ entries/)).toBeVisible({ timeout: SLOW })
  await page.getByRole('tab', { name: 'Approved' }).click()
  await expect(page.getByTestId('entry').first()).toBeVisible()
  await shot(page, info, 'library-approved')

  // Propose and approve the topic map.
  await page.getByRole('link', { name: 'Topic map' }).click()
  await page.getByRole('button', { name: /Propose a topic map|Propose from my library/ }).first().click()
  await expect(page.getByTestId('topic').first()).toBeVisible({ timeout: SLOW })
  await shot(page, info, 'topics-proposed')
  await page.getByRole('button', { name: /Approve all \d+/ }).click()
  await expect(page.getByText(/Approved \d+ topics/)).toBeVisible()

  // Plan and approve the calendar, then draft the first piece now.
  await page.getByRole('link', { name: 'Calendar' }).click()
  await page.getByRole('button', { name: /Plan the next three weeks|Plan next weeks/ }).first().click()
  await expect(page.getByTestId('piece').first()).toBeVisible({ timeout: SLOW })
  await shot(page, info, 'calendar-proposed')
  await page.getByRole('button', { name: /Approve \d+ planned/ }).click()
  await expect(page.getByText(/Approved \d+ pieces/)).toBeVisible()
  await page.getByTestId('piece').first().getByRole('button', { name: 'Draft now' }).click()
  const openDraft = page.getByTestId('piece').first().getByRole('link', { name: 'Open draft' })
  await expect(openDraft).toBeVisible({ timeout: 2 * SLOW })
  await shot(page, info, 'calendar-drafted')
  await openDraft.click()

  // Review in the editor: citations show as chips and the structure checks run.
  const editor = page.getByRole('textbox', { name: 'Post body' })
  await expect(editor).toBeVisible()
  await expect(editor.locator('.citation-chip').first()).toBeVisible()
  await expect(page.getByTestId('findings')).toContainText('cite a library entry')
  const title = await page.getByLabel('Title', { exact: true }).inputValue()
  await shot(page, info, 'editor', true)
  await editor.locator('.citation-chip').first().click()
  await shot(page, info, 'editor-citation-focused')

  // Approve for immediate publishing.
  const now = new Date(Date.now() - 60_000)
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  await page.getByLabel('Publish at (optional)').fill(local)
  await page.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText(/Approved\. Publishes/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'View live' })).toBeVisible({ timeout: SLOW })
  await shot(page, info, 'post-published')

  // The hosted blog serves it without citation markers.
  const url = await page.getByRole('link', { name: 'View live' }).getAttribute('href')
  expect(url).toBeTruthy()
  if (live) expect(url).toContain('/b/')
  const resp = await page.goto(url!)
  expect(resp?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  expect(await page.content()).not.toContain('[[E')
  await shot(page, info, 'blog-post', true)
  await page.locator('a.logo').click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ledgerly')
  await shot(page, info, 'blog-home', true)
})
