import { expect, type Page, type TestInfo } from '@playwright/test'
import { mkdirSync } from 'node:fs'

export const live = process.env.E2E_TARGET === 'live'
/** How long to wait for background work: real models and queued jobs are slow. */
export const SLOW = live || process.env.E2E_SLOW ? 4 * 60_000 : 45_000

let counter = 0
/** Saves a named, numbered screenshot under e2e-artifacts/<local|live>/screens/<project>/<test>/. */
export async function shot(page: Page, info: TestInfo, name: string, fullPage = false) {
  const dir = `e2e-artifacts/${live ? 'live' : 'local'}/screens/${info.project.name}/${info.titlePath[1]?.replace(/[^a-z0-9]+/gi, '-').toLowerCase() ?? 'misc'}`
  mkdirSync(dir, { recursive: true })
  counter += 1
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${dir}/${String(counter).padStart(2, '0')}-${name}.png`, fullPage })
}

/** Signs in on the live stack; a no-op with the local development login. */
export async function signIn(page: Page) {
  await page.goto('/')
  if (!live) return
  const email = process.env.E2E_EMAIL
  const password = process.env.E2E_PASSWORD
  if (!email || !password) throw new Error('Set E2E_EMAIL and E2E_PASSWORD in web/.env.e2e.local')
  const heading = page.getByRole('heading', { name: 'Sign in' })
  const inbox = page.getByRole('heading', { name: 'Inbox' })
  await expect(heading.or(inbox)).toBeVisible()
  if (await inbox.isVisible()) return
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(inbox).toBeVisible()
}

export const answers: Record<string, string> = {
  Product: 'Ledgerly sends invoices automatically when a project milestone is marked done. Agencies stop chasing payments by email because reminders go out on a schedule. Invoices sync to accounting software within a minute.',
  Audience: 'Small agencies with five to fifty people who bill clients by project. The agency owner usually does invoicing at night and hates every minute of it.',
  'Pain points': 'Customers tell us invoicing takes their agencies a full day every month. Late payments are the biggest cash flow problem for small agencies.',
  Positioning: 'Ledgerly is the invoicing tool for agencies that bill by milestone, not by the hour.',
  Opinions: 'We think time tracking is the wrong basis for agency invoicing. Agencies should bill for outcomes and milestones, never for hours.',
  Competitors: 'Buyers compare us with FreshBooks and Harvest for agency invoicing. Unlike Harvest, Ledgerly does not require time tracking before agencies can send invoices.',
  Stories: 'One design agency cut their invoicing time from eight hours to forty minutes a month after switching to Ledgerly.',
  Avoid: 'Never call the product cheap or promise guaranteed payment times to agency customers.',
}

/** Creates a site and returns its id (from the URL of the interview page). */
export async function createSite(page: Page, name: string) {
  await page.goto('/sites/new')
  await page.getByLabel('Product or company name').fill(name)
  await page.getByLabel('What it does').fill('Milestone invoicing for agencies.')
  await page.getByLabel("Who it's for").fill('Small agencies, 5 to 50 people')
  await page.getByRole('button', { name: 'Create site and start the interview' }).click()
  await expect(page.getByRole('heading', { name: 'Interview' })).toBeVisible()
  return /sites\/([0-9a-f-]+)\//.exec(page.url())![1]
}

/** Answers every open interview question, follow-ups included. */
export async function answerInterview(page: Page) {
  for (let i = 0; i < 24; i++) {
    const form = page.getByTestId('question').first()
    const done = page.getByText('All questions answered')
    await expect(form.or(done)).toBeVisible({ timeout: SLOW })
    if (await done.isVisible()) return
    const badge = ((await form.locator('span').first().textContent()) ?? '').trim()
    const answer = answers[badge] ?? 'A concrete example: one agency owner stopped losing a full day every month to invoicing after switching, and now sends every invoice the moment a milestone is approved.'
    await form.getByRole('textbox').fill(answer)
    await form.getByRole('button', { name: 'Save answer' }).click()
    await expect(page.getByText('Answer saved').first()).toBeVisible()
    await page.waitForTimeout(live ? 1500 : 400)
  }
  await expect(page.getByText('All questions answered')).toBeVisible({ timeout: SLOW })
}
