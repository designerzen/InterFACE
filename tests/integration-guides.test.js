import { renderFile } from 'pug'
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const { getLocale, createTranslator } = require('../source/locales/catalogue.cjs')
const registry = require('../source/locales/registry.json')
const locals = {
	getLocale, createTranslator, defaultLocale: registry.defaultLocale,
	t: createTranslator(registry.defaultLocale),
	supportedLocales: registry.locales.filter(locale => locale.enabled),
	package: require('../package.json'), guideFiles: [],
	instrumentNames: [], instruments: '',
}
const sourceRoot = resolve('source')
const renderPage = filename => {
	document.documentElement.innerHTML = renderFile(resolve(sourceRoot, filename), {
		...locals, basedir: sourceRoot,
	})
}

const guidePages = readdirSync(sourceRoot).filter(file => /^integration-.+\.pug$/.test(file))

test('the index lists every device open, with closed cards that show steps, a tester and the full guide', () => {
	renderPage('index.pug')
	const integration = document.getElementById('integration')
	const cards = integration.querySelectorAll('.integration-list > details.integration-card')
	expect(cards).toHaveLength(guidePages.length)
	// Both groups are open so every device can be seen at a glance; each card starts closed
	expect(integration.querySelector('#integration-hardware').open).toBe(true)
	expect(integration.querySelector('#integration-software').open).toBe(true)
	expect(integration.querySelector('[data-connected-summary]').getAttribute('role')).toBe('status')
	for (const card of cards) {
		expect(card.open).toBe(false)
		const summary = card.querySelector('summary')
		expect(summary.querySelector('img')).not.toBeNull()
		expect(summary.querySelector('small').textContent.trim()).not.toBe('')
		expect(summary.querySelector('.integration-setup-badge').textContent.trim()).not.toBe('')
		expect(summary.querySelector('a, button, input')).toBeNull()
		expect(card.querySelectorAll('.integration-steps > li').length).toBeGreaterThan(1)
		expect(card.querySelector(`.integration-guide-link a[href="./integration-${card.id}.pug"]`).textContent).toMatch(/^See the full/)
		const tester = card.querySelector('device-connection')
		if (tester) {
			expect(summary.querySelector('[data-device-status]')).not.toBeNull()
			expect(tester.querySelector('[data-connect]').type).toBe('button')
			expect(tester.querySelector('[role="status"] [data-status-text]')).not.toBeNull()
			expect(tester.querySelector('output[data-output]')).not.toBeNull()
		}
	}
	for (const filename of guidePages) {
		expect(locals.package.targets.web.source).toContain(`source/${filename}`)
	}
	expect(locals.package.targets.web.source).toContain('source/integrations.pug')
	expect(integration.querySelectorAll('a[download]')).toHaveLength(2)
	expect(integration.querySelector('#picade-plasma-config-btn').getAttribute('href')).toBe('./test.picade-plasma.pug')
	expect(integration.querySelector('#looking-glass-preparation').getAttribute('role')).toBe('status')
	expect(integration.querySelectorAll('#cosmo-dots .cosmo-note-dot[data-key]')).toHaveLength(9)
})

test('devices that connect by themselves or need permission can be tested; OpenDAW has nothing to connect', () => {
	renderPage('index.pug')
	const driverOf = id => document.querySelector(`#${id} device-connection`)?.dataset.driver
	expect(driverOf('gamepads')).toBe('gamepad')
	expect(driverOf('cameras')).toBe('camera')
	expect(driverOf('midi-instruments')).toBe('midi-in')
	expect(driverOf('cosmo-dots')).toBe('cosmo')
	expect(driverOf('opendaw')).toBeUndefined()
	expect(document.querySelector('#cosmo-dots summary .integration-setup-badge').textContent).toBe('Needs setup')
	expect(document.querySelector('#gamepads summary .integration-setup-badge').textContent).toBe('Plug & play')
})

test.each(['integrations.pug', ...guidePages])('%s renders with existing styles, return navigation and valid local guide links', filename => {
	renderPage(filename)
	const main = document.querySelector('main')
	expect(document.querySelectorAll('main')).toHaveLength(1)
	expect(document.getElementById(main.getAttribute('aria-labelledby'))).not.toBeNull()
	// The light card used by the app; .connections would grey out every photo
	const card = main.querySelector('section#integration.mixed-content')
	expect(card).not.toBeNull()
	expect(card.classList).not.toContain('connections')
	expect(document.querySelector('a.a11y-skip-link').getAttribute('href')).toBe('#integration')
	expect(document.querySelector('nav a[href="./index.pug#integration"]')).not.toBeNull()
	expect(document.querySelector('link[rel="stylesheet"]').getAttribute('href')).toBe('index.scss')
	expect(document.querySelector('style')).toBeNull()
	// Only the connection tester has controls; the guide itself is reading material
	for (const button of main.querySelectorAll('button')) expect(button.closest('device-connection')).not.toBeNull()
	for (const link of main.querySelectorAll('a[href^="."]')) {
		const file = link.getAttribute('href').split('#')[0]
		expect(existsSync(resolve(sourceRoot, file))).toBe(true)
	}
	for (const image of main.querySelectorAll('img')) {
		expect(image.hasAttribute('alt')).toBe(true)
		expect(existsSync(resolve(sourceRoot, image.getAttribute('src')))).toBe(true)
	}
})

test('the overview shows every integration as an image card linking to its guide', () => {
	renderPage('integrations.pug')
	const cards = document.querySelectorAll('.integration-list > details')
	expect(cards).toHaveLength(guidePages.length)
	for (const card of cards) {
		expect(card.querySelector('summary img')).not.toBeNull()
		expect(card.querySelector(`a[href="./integration-${card.id}.pug"]`)).not.toBeNull()
	}
})
