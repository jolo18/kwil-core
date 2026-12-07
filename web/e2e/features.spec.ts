import { expect, test, type Page } from '@playwright/test'
import { createSite, live, shot, signIn, SLOW } from './helpers'

// Feature walkthroughs on one fresh site: the library, sources, settings and branding, the
// knowledge graph and the organization page. Each step saves a screenshot.

let siteId = ''
const name = `Featurely ${Date.now().toString(36)}`

async function open(page: Page, path: string) {
  await signIn(page)
  await page.goto(`/sites/${siteId}${path}`)
}

test.describe.configure({ mode: 'serial' })

test('create a site and see the first-post checklist', async ({ page }, info) => {
  await signIn(page)
  siteId = await createSite(page, name)
  await page.goto(`/sites/${siteId}`)
  await expect(page.getByText('Getting to your first post')).toBeVisible()
  await expect(page.getByText('0 of 8 core questions answered.')).toBeVisible()
  await shot(page, info, 'overview-new-site')
})

test('library: add, edit and restore an entry by hand', async ({ page }, info) => {
  await open(page, '/library')
  await page.getByRole('button', { name: 'Add entry' }).click()
  await page.getByLabel('Type', { exact: true }).selectOption('fact')
  await page.getByLabel('Entry', { exact: true }).fill('The Pro plan costs $49 a month and includes unlimited invoices.')
  await shot(page, info, 'add-entry-dialog')
  await page.getByRole('dialog').getByRole('button', { name: 'Add entry' }).click()
  await expect(page.getByText(/Added E\d+/)).toBeVisible()
  const entry = page.getByTestId('entry').filter({ hasText: '$49 a month' })
  await expect(entry).toBeVisible()
  await expect(entry).toContainText('You')

  await entry.getByText('$49 a month').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Edit' }).click()
  await dialog.getByRole('textbox').fill('The Pro plan costs $59 a month and includes unlimited invoices.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText('$59 a month').first()).toBeVisible()
  await shot(page, info, 'entry-history')
  await dialog.getByRole('button', { name: 'Restore' }).last().click()
  await expect(page.getByText('Reverted')).toBeVisible()
  await expect(dialog.locator('p.text-base')).toContainText('$49 a month')

  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Site profile' }).click()
  await expect(page.locator('pre')).toContainText(name)
  await shot(page, info, 'site-profile')
})

test('sources: an uploaded document becomes library entries', async ({ page }, info) => {
  await open(page, '/sources')
  await shot(page, info, 'sources')
  await page.getByLabel('Upload files').setInputFiles({
    name: 'product-notes.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('The Team plan includes automatic payment reminders for every client and unlimited invoices each month.\n'),
  })
  await expect(page.getByText('Uploaded. Kwil is reading the files now.')).toBeVisible()
  await expect(page.getByText('processed')).toBeVisible({ timeout: SLOW })
  await shot(page, info, 'upload-processed')
  await page.goto(`/sites/${siteId}/library?tab=all`)
  await expect(page.getByTestId('entry').filter({ hasText: /payment reminders/i }).first()).toBeVisible({ timeout: SLOW })
  await shot(page, info, 'entries-from-upload')
})

test('settings: budget, cadence and review mode save', async ({ page }, info) => {
  await open(page, '/settings')
  await shot(page, info, 'settings-general')
  await page.getByRole('tab', { name: 'Writing and budget' }).click()
  await page.getByLabel('Posts per week').selectOption('5')
  await page.getByLabel('Monthly AI budget (USD)').fill('12')
  await page.getByRole('switch', { name: 'Publish automatically' }).click()
  await shot(page, info, 'settings-writing')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved')).toBeVisible()
  await page.reload()
  await page.getByRole('tab', { name: 'Writing and budget' }).click()
  await expect(page.getByLabel('Posts per week')).toHaveValue('5')
  await expect(page.getByLabel('Monthly AI budget (USD)')).toHaveValue('12')
  await expect(page.getByRole('switch', { name: 'Publish automatically' })).toBeChecked()
})

test('blog: branding and a fixed page show on the hosted blog', async ({ page }, info) => {
  await open(page, '/settings')
  await page.getByRole('tab', { name: 'Blog' }).click()
  await page.getByRole('textbox', { name: 'Primary colour' }).fill('#e11d48')
  await page.getByLabel('Font').selectOption('serif')
  await page.getByLabel('Footer text').fill('Made with care by Featurely')
  await page.getByRole('button', { name: 'Save branding' }).click()
  await expect(page.getByText('Branding saved')).toBeVisible()
  await page.getByPlaceholder('Page title, e.g. About').fill('About')
  await page.getByPlaceholder('Page content in Markdown').fill('We build invoicing for agencies.\n\n## Contact\n\nSay hello any time.')
  await page.getByRole('button', { name: 'Add page' }).click()
  await expect(page.getByText('Page added')).toBeVisible()
  await shot(page, info, 'settings-blog', true)

  const blogUrl = await page.getByRole('link', { name: /localhost|run\.app/ }).first().getAttribute('href')
  await page.goto(blogUrl!)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(page.getByText('Made with care by Featurely')).toBeVisible()
  const styles = await page.locator('style').first().textContent()
  expect(styles).toContain('--p:#e11d48')
  expect(styles).toContain('Georgia')
  await shot(page, info, 'blog-branded-home', true)
  await page.getByRole('link', { name: 'About' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'About' })).toBeVisible()
  await expect(page.getByText('We build invoicing for agencies.')).toBeVisible()
  await shot(page, info, 'blog-about-page', true)
})

test('graph: approved entries appear as entities', async ({ page }, info) => {
  await open(page, '/graph')
  await expect(page.getByText(name).first()).toBeVisible({ timeout: SLOW })
  await shot(page, info, 'graph')
})

test('domains: adding a custom domain shows the DNS record to create', async ({ page }, info) => {
  await open(page, '/settings')
  await page.getByRole('tab', { name: 'Domains' }).click()
  const host = `blog-${Date.now().toString(36)}.example.com`
  await page.getByRole('textbox', { name: 'Domain' }).fill(host)
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByText(host).first()).toBeVisible()
  await expect(page.getByText(/CNAME/)).toBeVisible()
  await shot(page, info, 'domain-added')
  await page.getByRole('button', { name: 'Remove domain' }).click()
  await expect(page.getByText('Domain removed')).toBeVisible()
})

test('organization: rename and see members', async ({ page }, info) => {
  test.skip(!live, 'the organization page is for Supabase sign-in')
  await signIn(page)
  await page.getByRole('link', { name: 'Organization and members' }).click()
  await expect(page.getByRole('heading', { name: 'Organization' })).toBeVisible()
  await expect(page.getByTestId('member').first()).toContainText('(you)')
  await page.getByLabel('Name').fill(`Kwil E2E Agency ${Date.now().toString(36)}`)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Name saved')).toBeVisible()
  await page.getByLabel('Member email').fill('nobody-yet@kwil.test')
  await page.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByText(/ask them to sign in to Kwil once/)).toBeVisible()
  await shot(page, info, 'organization')
})

test('sign-in: a wrong password is refused, signing out returns to the form', async ({ page }, info) => {
  test.skip(!live, 'local runs use the development login')
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await shot(page, info, 'sign-in')
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL!)
  await page.getByLabel('Password').fill('definitely-not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText(/invalid/i)
  await shot(page, info, 'sign-in-error')
  await signIn(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})
