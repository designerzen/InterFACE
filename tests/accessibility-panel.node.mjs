import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const pug = require('pug')
const sass = require('sass')

const { getLocale, createTranslator } = require('../source/locales/catalogue.cjs')
const registry = require('../source/locales/registry.json')
const pkg = require('../package.json')
const locals = {
	getLocale,
	createTranslator,
	defaultLocale: registry.defaultLocale,
	t: createTranslator(registry.defaultLocale),
	supportedLocales: registry.locales.filter(locale => locale.enabled),
	package: pkg,
	guideFiles: [],
	instrumentNames: [],
	instruments: '',
}

const css = sass.compile('source/index.scss', { logger: sass.Logger.silent }).css
const sourceRoot = resolve('source')
const indexHtml = pug.renderFile(resolve(sourceRoot, 'index.pug'), { ...locals, basedir: sourceRoot })

const bundle = await build({
	entryPoints: ['source/theme/theme.js'],
	bundle: true,
	format: 'esm',
	write: false,
})
const themeBundleJs = bundle.outputFiles[0].text

const server = createServer((request, response) => {
	const url = new URL(request.url, 'http://127.0.0.1')
	if (url.pathname === '/theme-bundle.js') {
		response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
		response.end(themeBundleJs)
		return
	}
	const siteTheme = url.searchParams.get('siteTheme') || 'theme-default'
	const loaded = url.searchParams.get('loaded') === '1'
	const stripped = indexHtml
		.replace(/<link[^>]+href="index\.scss"[^>]*>/gi, `<style>${css}</style>`)
		.replace(/<script\b[^>]*src="[^"]+"[^>]*><\/script>/gi, '')
		.replace(/<html([^>]*)>/i, `<html$1 class="${loaded ? 'interface loaded' : 'interface loading'}">`)
	const boot = `<script type="module">
		import { setupAppearanceControls } from '/theme-bundle.js'
		const fakeState = new Map([['theme', ${JSON.stringify(siteTheme)}], ['photoSensitive', false]])
		const listeners = new Set()
		window.stateMachine = {
			get: k => fakeState.get(k),
			set: (k, v) => { fakeState.set(k, v); listeners.forEach(fn => fn(k, v)) },
			addEventListener: fn => listeners.add(fn),
		}
		window.appearance = setupAppearanceControls({ stateMachine: window.stateMachine, siteDefaultTheme: ${JSON.stringify(siteTheme)} })
	</script>`
	response.setHeader('Content-Type', 'text/html; charset=utf-8')
	response.end(stripped.replace('</body>', `${boot}</body>`))
})

await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
const baseUrl = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' })

try {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
	const page = await context.newPage()
	const errors = []
	page.on('pageerror', error => errors.push(error.message))

	// 1. Default site loads with rich preview options and clickable sticky warning
	await page.goto(baseUrl)
	await page.waitForFunction(() => window.appearance)

	assert.equal(await page.locator('#accessibility-panel').count(), 0, 'legacy hidden dialog must be removed')
	assert.equal(await page.locator('#accessibility-tab').count(), 0, 'legacy hidden tab must be removed')

	// Sticky warning links to #accessibility-inclusion
	const warningHref = await page.locator('p.warning a.warning-link').getAttribute('href')
	assert.equal(warningHref, '#accessibility-inclusion')
	await page.locator('p.warning a.warning-link').click()
	assert.equal(await page.evaluate(() => document.activeElement?.id), 'accessibility-inclusion')

	// Rich preview thumbnails exist inside theme and preset selects
	assert.ok((await page.locator('#home-select-theme option img.option-thumbnail').count()) >= 15)
	assert.ok((await page.locator('#home-accessibility-preset option img.option-thumbnail').count()) >= 10)
	assert.equal(await page.locator('#home-select-theme').inputValue(), 'theme-default')
	assert.equal(await page.locator('#select-theme').inputValue(), 'theme-default')

	// 2. Selecting High Contrast Dark keeps #control-panel transparent over #stage!
	await page.locator('#toggle-high-contrast').check()
	assert.equal(await page.locator('#home-select-theme').inputValue(), 'theme-high-contrast')
	assert.equal(await page.locator('#select-theme').inputValue(), 'theme-high-contrast')
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('theme-high-contrast')), true)
	assert.equal(await page.evaluate(() => document.body.classList.contains('theme-high-contrast')), true)

	const controlPanelBg = await page.evaluate(() => getComputedStyle(document.getElementById('control-panel')).backgroundColor)
	assert.equal(controlPanelBg, 'rgba(0, 0, 0, 0)', '#control-panel must stay transparent over #stage in High Contrast Dark')

	// Integration cards, status pills, badges and accordion header must all have high contrast (never white-on-white)
	const integrationCheck = await page.evaluate(() => {
		const card = document.querySelector('#integration details.integration-card')
		const cardTitle = card?.querySelector('.hardware-summary-name')
		const pill = document.querySelector('#integration .integration-connected')
		const setupBadge = card?.querySelector('.integration-setup-badge')
		const statusBadge = card?.querySelector('.integration-status-badge')
		const accordionSummary = document.querySelector('#integration details.accordion[open] > summary')
		return {
			cardBg: getComputedStyle(card).backgroundColor,
			cardInk: getComputedStyle(cardTitle).color,
			pillBg: getComputedStyle(pill).backgroundColor,
			pillInk: getComputedStyle(pill).color,
			setupBg: getComputedStyle(setupBadge).backgroundColor,
			setupInk: getComputedStyle(setupBadge).color,
			statusBg: getComputedStyle(statusBadge).backgroundColor,
			statusInk: getComputedStyle(statusBadge).color,
			accordionBg: getComputedStyle(accordionSummary).backgroundColor,
			accordionInk: getComputedStyle(accordionSummary).color,
		}
	})
	assert.notEqual(integrationCheck.cardBg, integrationCheck.cardInk, 'Integration card text must contrast with card background')
	assert.notEqual(integrationCheck.pillBg, integrationCheck.pillInk, 'Connected status pill text must contrast with its background')
	assert.notEqual(integrationCheck.setupBg, integrationCheck.setupInk, 'Setup badge text must contrast with its background')
	assert.notEqual(integrationCheck.statusBg, integrationCheck.statusInk, 'Status badge text must contrast with its background')
	assert.equal(integrationCheck.accordionBg, 'rgb(255, 255, 0)', 'Open accordion summary should use High Contrast yellow')
	assert.equal(integrationCheck.accordionInk, 'rgb(0, 0, 0)', 'Open accordion summary should use black ink on yellow')

	// Fatal error dialog backdrop & button in High Contrast Dark must never flood yellow or render low-contrast text
	const errorDialogCheck = await page.evaluate(() => {
		document.documentElement.classList.add('failure')
		const dialog = document.getElementById('errors')
		dialog.classList.add('fatal')
		dialog.showModal()
		const btn = dialog.querySelector('.reload-app')
		const result = {
			dialogBg: getComputedStyle(dialog).backgroundColor,
			dialogInk: getComputedStyle(dialog).color,
			btnBg: getComputedStyle(btn).backgroundColor,
			btnInk: getComputedStyle(btn).color,
			backdropBg: getComputedStyle(dialog, '::backdrop').backgroundColor,
		}
		dialog.close()
		dialog.classList.remove('fatal')
		document.documentElement.classList.remove('failure')
		return result
	})
	assert.notEqual(errorDialogCheck.dialogBg, errorDialogCheck.dialogInk, 'Error dialog text must contrast with background')
	assert.notEqual(errorDialogCheck.btnBg, errorDialogCheck.btnInk, 'Error dialog button text must contrast with background')
	assert.notEqual(errorDialogCheck.backdropBg, 'rgb(255, 255, 0)', 'Error dialog backdrop must not flood screen in pure yellow')

	// High Contrast Light also keeps #control-panel transparent
	await page.selectOption('#home-select-theme', 'theme-high-contrast-light')
	const controlPanelBgLight = await page.evaluate(() => getComputedStyle(document.getElementById('control-panel')).backgroundColor)
	assert.equal(controlPanelBgLight, 'rgba(0, 0, 0, 0)', '#control-panel must stay transparent over #stage in High Contrast Light')

	// Focusing #select-theme must NOT teleport it to position: fixed
	const selectPosition = await page.evaluate(() => {
		const el = document.getElementById('select-theme')
		el.focus()
		return getComputedStyle(el).position
	})
	assert.notEqual(selectPosition, 'fixed', '#select-theme must never detach to position: fixed on focus')

	// 3. Disability presets apply coordinated :root tokens & classes and persist across reload
	await page.selectOption('#home-accessibility-preset', 'dyslexia')
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('theme-sepia')), true)
	assert.equal(await page.evaluate(() => document.documentElement.dataset.font), 'dyslexic')
	assert.equal(await page.evaluate(() => document.documentElement.dataset.textSize), '125')
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('a11y-textSpacing')), true)

	await page.selectOption('#home-accessibility-preset', 'motor-switch')
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('a11y-disableShortcuts')), true)
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('a11y-disableEyeGestures')), true)
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('a11y-largeTargets')), true)
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('a11y-strongFocus')), true)

	await page.selectOption('#home-accessibility-preset', 'photosensitive')
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('a11y-photoSensitive')), true)
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('a11y-reduce-motion')), true)
	assert.equal(await page.evaluate(() => window.stateMachine.get('photoSensitive')), true)

	// Reload persists preferences
	await page.reload()
	await page.waitForFunction(() => window.appearance)
	assert.equal(await page.locator('#home-accessibility-preset').inputValue(), 'photosensitive')
	assert.equal(await page.locator('#toggle-photo-sensitive').isChecked(), true)
	assert.equal(await page.locator('#toggle-reduce-motion').isChecked(), true)

	// Reset via Standard preset
	await page.selectOption('#home-accessibility-preset', 'default')
	assert.equal(await page.locator('#home-select-theme').inputValue(), 'theme-default')
	assert.equal(await page.locator('#toggle-photo-sensitive').isChecked(), false)

	// 4. Custom edition sites select their custom theme in the dropdown by default
	await page.evaluate(() => localStorage.clear())
	await page.goto(`${baseUrl}/?siteTheme=theme-rix`)
	await page.waitForFunction(() => window.appearance)
	assert.equal(await page.locator('#home-select-theme').inputValue(), 'theme-rix')
	assert.equal(await page.locator('#select-theme').inputValue(), 'theme-rix')
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains('theme-rix')), true)

	await page.goto(`${baseUrl}/?siteTheme=theme-xmas`)
	await page.waitForFunction(() => window.appearance)
	assert.equal(await page.locator('#home-select-theme').inputValue(), 'theme-xmas')
	assert.equal(await page.locator('#select-theme').inputValue(), 'theme-xmas')

	// 5. 200% text size + wider spacing + large targets reflow cleanly on narrow mobile viewports
	await page.setViewportSize({ width: 320, height: 568 })
	await page.selectOption('#home-select-text-size', '200')
	await page.locator('.accessibility-more > summary').click()
	await page.locator('#toggle-text-spacing').check()
	await page.locator('#toggle-large-targets').check()
	assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '32px')
	const narrowOverflow = await page.evaluate(() => {
		const el = document.getElementById('accessibility-inclusion')
		return el.scrollWidth <= el.clientWidth + 2
	})
	assert.equal(narrowOverflow, true, '#accessibility-inclusion must not overflow horizontally at 320px / 200% text')

	assert.deepEqual(errors, [])
	console.log('Accessibility & theme browser checks passed: rich select previews, custom edition defaults, transparent High Contrast stage, sticky warning scroll, all disability presets, persistence, and 200% text reflow at 320px.')
} finally {
	await browser.close()
	server.close()
}
