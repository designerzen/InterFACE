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

test('integration cards link every guide and preserve connection controls without long instructions', () => {
	renderPage('index.pug')
	const integration = document.getElementById('integration')
	expect(integration.querySelectorAll('.integration-list > details')).toHaveLength(11)
	expect(integration.querySelector('ol')).toBeNull()
	for (const filename of guidePages) {
		expect(integration.querySelector(`a[href="./${filename}"]`)).not.toBeNull()
		expect(locals.package.targets.web.source).toContain(`source/${filename}`)
	}
	expect(locals.package.targets.web.source).toContain('source/integrations.pug')
	expect(integration.querySelectorAll('a[download]')).toHaveLength(2)
	expect(integration.querySelector('#picade-plasma-test-btn').type).toBe('button')
	expect(integration.querySelector('#picade-plasma-config-btn').getAttribute('href')).toBe('./test.picade-plasma.pug')
	expect(integration.querySelector('#looking-glass-preparation').getAttribute('role')).toBe('status')
	for (const summary of integration.querySelectorAll('summary')) {
		expect(summary.querySelector('a, button, input')).toBeNull()
	}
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
	expect(main.querySelector('button')).toBeNull()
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
