import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const pug = require('pug')
const sass = require('sass')

const ROOT = process.cwd()
const MIME = {
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.json': 'application/json; charset=utf-8',
	'.png': 'image/png',
	'.css': 'text/css; charset=utf-8',
}

const { createTranslator } = require('../source/locales/catalogue.cjs')
const t = createTranslator('en')
const css = sass.compile('source/index.scss', { logger: sass.Logger.silent }).css
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const controlPanelHTML = pug.renderFile('source/partials/control-panel.pug', { package: pkg, t })
const dialogsHTML = pug.renderFile('source/partials/dialogs.pug', { package: pkg, t })

const contrastFromCss = (fg, bg) => {
	const parse = color => {
		const srgb = color.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i)
		if (srgb) return [Number(srgb[1]), Number(srgb[2]), Number(srgb[3])]
		const rgb = color.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/i)
		if (rgb) return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255]
		throw new Error(`Unsupported computed colour format: ${color}`)
	}
	const lum = rgb => {
		const [r, g, b] = rgb.map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
		return 0.2126 * r + 0.7152 * g + 0.0722 * b
	}
	const l1 = lum(parse(fg))
	const l2 = lum(parse(bg))
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

test('MIDI panel is closable, scrollable, and AAA accessible; MIDI device guide has clean radios and visible Start playing button', async () => {
	const server = createServer((req, res) => {
		const cleanUrl = (req.url || '/').split('?')[0]
		if (cleanUrl === '/' || cleanUrl === '/index.html') {
			res.setHeader('Content-Type', 'text/html; charset=utf-8')
			res.end(`<!doctype html>
<html class="loaded">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>${css}</style>
<script type="importmap">{"imports":{"webmidi":"/node_modules/webmidi/dist/esm/webmidi.esm.js"}}</script>
</head>
<body>
<main id="app">
	${controlPanelHTML}
	<p id="toast" role="tooltip" popover="manual" hidden></p>
</main>
${dialogsHTML}
<script type="module">
import { setupMIDIMenu, renderMIDIDeviceMonitor } from '/source/dom/ui.midi.js'
import { showMIDIDeviceGuide } from '/source/dom/ui.midi-device-guide.js'
import { addTooltip } from "/source/dom/tooltips.js"
addTooltip(document.querySelector('[href="#folder-midi"]'))
setupMIDIMenu()
window.renderMIDIDeviceMonitor = renderMIDIDeviceMonitor
window.showMIDIDeviceGuide = showMIDIDeviceGuide
window.midiReady = true
</script>
</body>
</html>`)
			return
		}
		const filePath = resolve(ROOT, cleanUrl.replace(/^\/+/, ''))
		if (!filePath.startsWith(ROOT) || !existsSync(filePath)) {
			res.statusCode = 404
			res.end('Not found')
			return
		}
		res.setHeader('Content-Type', MIME[extname(filePath)] || 'application/octet-stream')
		res.end(readFileSync(filePath))
	})

	await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
	const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' })
	try {
		const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
		const errors = []
		page.on('pageerror', error => errors.push(error.message))
		await page.goto(`http://127.0.0.1:${server.address().port}/`)
		await page.waitForFunction(() => window.midiReady === true)

		const midiLink = page.locator('a.folder-link[href="#folder-midi"]')
		const midiFolder = page.locator('#folder-midi')
		const midiPanel = page.locator('#midi-panel')
		const closeBtn = page.locator('#folder-midi [data-midi-close]')
		const returnLink = page.locator('#folder-midi > a.folder-return')

		// Starts dismissed
		assert.equal(await midiFolder.isVisible(), false, 'MIDI panel starts closed')

		// Populate with enough connected devices to require scrolling
		await page.evaluate(() => {
			const people = [
				{ name: 'Ada', playerNumber: 0, options: {} },
				{ name: 'Grace', playerNumber: 1, options: {} },
				{ name: 'Max', playerNumber: 2, options: {} },
			]
			const inputs = [
				{ id: 'in-1', name: 'MPK mini 3', manufacturer: 'Akai', state: 'connected', connection: 'open' },
				{ id: 'in-2', name: 'Launchkey Mini', manufacturer: 'Novation', state: 'connected', connection: 'open' },
			]
			const outputs = [
				{ id: 'out-1', name: 'MPK mini 3', manufacturer: 'Akai', state: 'connected', connection: 'open' },
				{ id: 'out-2', name: 'Hydrasynth', manufacturer: 'ASM', state: 'connected', connection: 'open' },
				{ id: 'out-3', name: 'Volca FM', manufacturer: 'Korg', state: 'connected', connection: 'open' },
			]
			window.renderMIDIDeviceMonitor(people, outputs, inputs)
		})

		const count = midiLink.locator('.midi-available-count')
		assert.equal(await count.textContent(), '4')
		assert.ok(await count.isVisible(), 'Device count is visible with the drawer closed')
		await midiLink.hover()
		await page.locator('#toast').waitFor({ state: 'visible', timeout: 3000 })
		assert.match(await page.locator('#toast').textContent(), /4 MIDI devices available/)

		// 1. Open MIDI panel and verify close via top-right close button, bottom return bar, and Escape
		await midiLink.click()
		await midiFolder.waitFor({ state: 'visible' })
		assert.equal(await midiLink.getAttribute('aria-expanded'), 'true')

		// Expand both accordions so the panel overflows vertically
		await page.locator('[data-midi-details] > summary').click()
		await page.locator('[data-midi-device-details] > summary').click()

		const scrollMetrics = await midiPanel.evaluate(el => {
			const before = el.scrollTop
			el.scrollTop = 300
			return {
				scrollHeight: el.scrollHeight,
				clientHeight: el.clientHeight,
				before,
				after: el.scrollTop,
			}
		})
		assert.ok(scrollMetrics.scrollHeight > scrollMetrics.clientHeight, `MIDI panel overflows (${scrollMetrics.scrollHeight} > ${scrollMetrics.clientHeight})`)
		assert.ok(scrollMetrics.after > 0, `MIDI panel actually scrolled (scrollTop=${scrollMetrics.after})`)

		// Header, tabs, and return bar stay pinned inside viewport while scrolled
		const headerBox = await page.locator('.midi-panel-header').boundingBox()
		const returnBox = await returnLink.boundingBox()
		assert.ok(headerBox && headerBox.y >= 0 && headerBox.y < 100, 'Header stays pinned at top')
		assert.ok(returnBox && returnBox.y + returnBox.height <= 801 && returnBox.height >= 44, 'Bottom return bar stays pinned and >= 44px')

		// Close via top-right close button
		const closeBox = await closeBtn.boundingBox()
		assert.ok(closeBox && closeBox.width >= 44 && closeBox.height >= 44, 'Close button meets 44x44 AAA target size')
		await closeBtn.click()
		await midiFolder.waitFor({ state: 'hidden' })
		assert.equal(await midiLink.getAttribute('aria-expanded'), 'false')
		assert.equal(await midiLink.evaluate(el => el === document.activeElement), true, 'Focus returns to MIDI folder link on close')

		// Re-open and close via Escape
		await midiLink.click()
		await midiFolder.waitFor({ state: 'visible' })
		await page.keyboard.press('Escape')
		await midiFolder.waitFor({ state: 'hidden' })
		assert.equal(await midiLink.evaluate(el => el === document.activeElement), true, 'Focus returns to MIDI folder link on Escape')

		// Re-open and close via bottom folder-return bar
		await midiLink.click()
		await midiFolder.waitFor({ state: 'visible' })
		await returnLink.click()
		await midiFolder.waitFor({ state: 'hidden' })

		// Re-open and check Expression & CC tab controls
		await midiLink.click()
		await midiFolder.waitFor({ state: 'visible' })
		await page.locator('#midi-controls-tab').click()
		const ccChannelInput = page.locator('#midi-cc-channel')
		const ccInputStyle = await ccChannelInput.evaluate(el => {
			const cs = getComputedStyle(el)
			return { opacity: cs.opacity, fontSize: parseFloat(cs.fontSize), height: el.getBoundingClientRect().height }
		})
		assert.equal(ccInputStyle.opacity, '1', 'Number input is visible')
		assert.ok(ccInputStyle.fontSize <= 22, `Number input font size is sane (${ccInputStyle.fontSize}px, not 300%)`)
		assert.ok(ccInputStyle.height >= 44, `Number input meets 44px AAA height (${ccInputStyle.height}px)`)

		const switchStyle = await page.locator('#toggle-midi').evaluate(el => {
			const cs = getComputedStyle(el)
			const r = el.getBoundingClientRect()
			return { opacity: cs.opacity, width: r.width, height: r.height }
		})
		assert.equal(switchStyle.opacity, '1', 'MIDI switch is visible')
		assert.ok(switchStyle.width < 120 && switchStyle.height >= 24, `MIDI switch has clean pill size (${switchStyle.width}x${switchStyle.height})`)

		// 2. Test MIDI Device Guide Dialog
		await page.evaluate(() => {
			const input = { id: 'strum-in', name: 'Arcana Strum', manufacturer: 'Arcana' }
			const output = { id: 'strum-out', name: 'Arcana Strum', manufacturer: 'Arcana' }
			const people = [
				{ name: 'Ada', playerNumber: 0 },
				{ name: 'Grace', playerNumber: 1 },
			]
			window.showMIDIDeviceGuide({ profile: null, input, output, signature: 'arcana:strum' }, people)
		})

		const guideDialog = page.locator('dialog.midi-device-guide')
		await guideDialog.waitFor({ state: 'visible' })
		// Measure touch targets after the opening scale animation finishes.
		await guideDialog.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
		assert.equal(await guideDialog.evaluate(el => el.matches(':modal')), true, 'Device guide opens as modal')

		// Start playing, Monitor only, and MIDI settings buttons must ALL exist, be visible, opaque, inside viewport, and >= 44px!
		for (const selector of ['button[value="save"]', 'button[value="monitor"]', '[data-midi-guide-settings]']) {
			const btn = guideDialog.locator(selector)
			assert.equal(await btn.isVisible(), true, `${selector} is visible`)
			const info = await btn.evaluate(el => {
				const cs = getComputedStyle(el)
				const r = el.getBoundingClientRect()
				return { opacity: cs.opacity, position: cs.position, width: r.width, height: r.height, top: r.top, bottom: r.bottom, color: cs.color, background: cs.backgroundColor }
			})
			assert.equal(info.opacity, '1', `${selector} opacity is 1 (not hidden by dialog.scss)`)
			assert.equal(info.position, 'static', `${selector} is in normal layout flow`)
			assert.ok(info.height >= 44 && info.width >= 44, `${selector} meets 44x44 AAA target size (${info.width}x${info.height})`)
			assert.ok(info.top >= 0 && info.bottom <= 800, `${selector} is inside the viewport`)
			if (selector === 'button[value="save"]') {
				const ratio = contrastFromCss(info.color, info.background)
				assert.ok(ratio >= 7, `Primary button contrast meets WCAG AAA >= 7:1 (got ${ratio.toFixed(2)}:1)`)
			}
		}

		// Radio inputs must be crisp ~22px circles inside >= 44px option cards (NOT giant 48px blobs!)
		const radioMetrics = await guideDialog.locator('input.midi-radio').first().evaluate(el => {
			const r = el.getBoundingClientRect()
			const card = el.closest('.midi-choice-card').getBoundingClientRect()
			return { width: r.width, height: r.height, cardHeight: card.height }
		})
		assert.ok(radioMetrics.width <= 26 && radioMetrics.height <= 26, `Radio circle is crisp (${radioMetrics.width}x${radioMetrics.height}, not 48px blob)`)
		assert.ok(radioMetrics.cardHeight >= 44, `Radio option card meets 44px AAA touch target (${radioMetrics.cardHeight}px)`)

		// Checkbox inputs must be crisp ~22px squares inside >= 44px chips/rows
		const checkboxMetrics = await guideDialog.locator('input.midi-checkbox').first().evaluate(el => {
			const r = el.getBoundingClientRect()
			const chip = el.closest('label').getBoundingClientRect()
			return { width: r.width, height: r.height, labelHeight: chip.height }
		})
		assert.ok(checkboxMetrics.width <= 26 && checkboxMetrics.height <= 26, `Checkbox is crisp (${checkboxMetrics.width}x${checkboxMetrics.height})`)
		assert.ok(checkboxMetrics.labelHeight >= 44, `Checkbox label meets 44px AAA touch target (${checkboxMetrics.labelHeight}px)`)

		// Check AAA contrast on dialog intro text and muted descriptions
		const dialogContrast = await guideDialog.evaluate(() => {
			const bg = getComputedStyle(document.querySelector('dialog.midi-device-guide')).backgroundColor
			const intro = getComputedStyle(document.querySelector('#midi-device-guide-description')).color
			const surface = getComputedStyle(document.querySelector('.midi-choice-card')).backgroundColor
			const desc = getComputedStyle(document.querySelector('.midi-choice-desc')).color
			return { bg, intro, surface, desc }
		})
		assert.ok(contrastFromCss(dialogContrast.intro, dialogContrast.bg) >= 7, 'Dialog intro text meets WCAG AAA >= 7:1')
		assert.ok(contrastFromCss(dialogContrast.desc, dialogContrast.surface) >= 7, 'Dialog muted descriptions meet WCAG AAA >= 7:1')

		// Selecting "Monitor only" radio disables the "Play for" fieldset; switching back re-enables it
		await guideDialog.locator('input[name="midi-guide-mode"][value="monitor"]').check()
		assert.equal(await guideDialog.locator('.midi-device-guide-people').evaluate(el => el.disabled), true, 'Play for disables in Monitor only mode')
		await guideDialog.locator('input[name="midi-guide-mode"][value="notes"]').check()
		assert.equal(await guideDialog.locator('.midi-device-guide-people').evaluate(el => el.disabled), false, 'Play for re-enables in playing modes')

		// Check narrow / phone viewport (390x640): no horizontal overflow & footer actions stay visible
		await page.setViewportSize({ width: 390, height: 640 })
		const narrowMetrics = await guideDialog.evaluate(el => {
			const actions = el.querySelector('.midi-dialog-actions').getBoundingClientRect()
			const body = el.querySelector('.midi-dialog-body')
			return {
				dialogOverflowX: el.scrollWidth > el.clientWidth + 2,
				actionsBottom: actions.bottom,
				bodyScrollable: body.scrollHeight >= body.clientHeight,
			}
		})
		assert.equal(narrowMetrics.dialogOverflowX, false, 'Device guide has no horizontal overflow on 390px viewport')
		assert.ok(narrowMetrics.actionsBottom <= 641, `Footer actions stay visible on 390x640 viewport (bottom=${narrowMetrics.actionsBottom})`)

		// Clicking Start playing closes dialog
		await guideDialog.locator('button[value="save"]').click()
		await guideDialog.waitFor({ state: 'hidden' })

		// 3. Test MIDI CC reference dialog
		await page.setViewportSize({ width: 1280, height: 800 })
		await page.evaluate(() => document.getElementById('midi-cc-dialog').showModal())
		const ccDialog = page.locator('#midi-cc-dialog')
		await ccDialog.waitFor({ state: 'visible' })
		const ccClose = ccDialog.locator('.button-close')
		assert.equal(await ccClose.isVisible(), true, 'MIDI CC close button is visible')
		await ccClose.click()
		await ccDialog.waitFor({ state: 'hidden' })

		assert.deepEqual(errors, [], `No page errors: ${errors.join('; ')}`)
	} finally {
		await browser.close()
		server.close()
	}
})
