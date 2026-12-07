import { expect, test } from '@playwright/test'
import { expectSoundPage, ui } from './support'

test.describe('legal pages', () => {
  test('the legal notice identifies the owner with the series data @no-js', async ({ page }) => {
    expect((await page.goto('/aviso-legal/'))?.status()).toBe(200)
    const owner = page.locator('section', {
      has: page.getByRole('heading', { name: ui.legal.ownerHeading }),
    })
    for (const label of Object.values(ui.legal.ownerLabels) as string[])
      await expect(owner.getByText(label, { exact: true })).toBeVisible()
    await expect(owner.locator('dd')).toHaveCount(4)
    await expectSoundPage(page, '/aviso-legal/')
  })

  test('the privacy page names the real tool, the retention period and no cookies @no-js', async ({
    page,
  }) => {
    expect((await page.goto('/privacidad/'))?.status()).toBe(200)
    const main = page.getByRole('main')
    await expect(main).toContainText('Umami')
    await expect(main).toContainText('25 meses')
    await expect(main).toContainText(/no usa cookies propias/i)
    // El reproductor de los Shorts (spec 010), que se carga de YouTube al pulsarlo.
    await expect(main).toContainText('YouTube')
    await expectSoundPage(page, '/privacidad/')
  })

  test('the footer links lead to both legal pages @no-js', async ({ page }) => {
    for (const { label, href } of ui.footer.legalLinks) {
      await page.goto('/')
      await page.getByRole('contentinfo').getByRole('link', { name: label }).click()
      await expect(page).toHaveURL(href)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    }
  })
})
