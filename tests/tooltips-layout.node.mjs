import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { compile } from 'sass'

test('loaded app keeps hover and keyboard tooltips beside their control', async () => {
	const css = compile('source/index.scss').css
	const script = readFileSync('source/dom/tooltips.js', 'utf8').replace(/export const /g, 'const ')
	const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true })
	try {
		const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
		await page.setContent(`<html class="loaded"><body><main>
			<button id="fixture-button" aria-label="Share this with your friends">Share</button>
			<p id="toast" role="tooltip" popover="manual" hidden></p>
		</main></body></html>`)
		await page.addStyleTag({ content: css })
		await page.addStyleTag({ content: `main { position: fixed; inset: 0; }
			#fixture-button { position: fixed; right: 40px; bottom: 40px; }` })
		await page.addScriptTag({ content: `${script}\naddTooltip(document.getElementById('fixture-button'));` })
		const button = page.locator('#fixture-button')
		const toast = page.locator('#toast')
		for (const activation of ['hover', 'focus']) {
			if (activation === 'hover') await button.hover()
			else {
				await page.mouse.move(0, 0)
				await button.focus()
			}
			await toast.waitFor({ state: 'visible' })
			// Let any loaded-app hover transition finish before checking placement.
			await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
			await toast.evaluate(async el => { await Promise.all(el.getAnimations().map(animation => animation.finished)) })
			const tip = await toast.boundingBox()
			const control = await button.boundingBox()
			assert.ok(tip.x > 640, `${activation}: tooltip stays near the control on the right`)
			assert.ok(tip.y > 450 && tip.y + tip.height < control.y, `${activation}: tooltip stays above the bottom control`)
			assert.ok(tip.x + tip.width <= 1280, `${activation}: tooltip stays inside the viewport`)
		}
		await page.keyboard.press('Escape')
		await toast.waitFor({ state: 'hidden' })
		assert.equal(await toast.isVisible(), false)
	} finally {
		await browser.close()
	}
})
