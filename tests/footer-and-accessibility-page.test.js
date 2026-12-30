import { renderFile } from 'pug'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { extractLatestVersion, fetchChangelogText, parseChangelogSections } from '../source/pwa/changes-core.js'

const { getLocale, createTranslator } = require('../source/locales/catalogue.cjs')
const registry = require('../source/locales/registry.json')
const pkg = require('../package.json')
const locals = {
	getLocale, createTranslator, defaultLocale: registry.defaultLocale,
	t: createTranslator(registry.defaultLocale),
	supportedLocales: registry.locales.filter(locale => locale.enabled),
	package: pkg, guideFiles: [],
	instrumentNames: [], instruments: '',
}
const sourceRoot = resolve('source')
const renderPage = filename => {
	document.documentElement.innerHTML = renderFile(resolve(sourceRoot, filename), {
		...locals, basedir: sourceRoot,
	})
}

describe('footer branding and layout', () => {
	test.each([
		'index.pug',
		'xmas.pug',
		'allstars.pug',
		'dmlab.pug',
		'jfk.pug',
		'magical-adventure.pug',
		'massig.pug',
		'purplestars.pug',
		'rix.pug',
	])('%s shows designerzen once, keeps accessibility report out of the footer and renders current version', filename => {
		renderPage(filename)
		const footer = document.getElementById('foot')
		expect(footer).not.toBeNull()
		const brandText = footer.querySelector('.link-brand').textContent
		expect(brandText.match(/designerzen/gi)).toHaveLength(1)
		expect(footer.textContent).not.toMatch(/Accessibility & reporting barriers/i)
		expect(footer.querySelector('#version').textContent.trim()).toBe(`V ${pkg.version}`)
	})
})

describe('accessibility & inclusion section and page', () => {
	test('index.pug includes a dedicated accessibility & inclusion section linking to the guide and barrier reporting', () => {
		renderPage('index.pug')
		const section = document.getElementById('accessibility-inclusion')
		expect(section).not.toBeNull()
		expect(section.getAttribute('aria-labelledby')).toBe('accessibility-inclusion-title')
		expect(section.querySelector('a[href="./accessibility.pug"]')).not.toBeNull()
		expect(section.querySelector('a[href*="template=accessibility.yml"]')).not.toBeNull()
		expect(section.querySelector('a[href*="ACCESSIBILITY.md"]')).not.toBeNull()
	})

	test('accessibility.pug renders with site navigation, skip link, honest status and valid local links', () => {
		renderPage('accessibility.pug')
		const main = document.querySelector('main#accessibility-page')
		expect(main).not.toBeNull()
		expect(document.getElementById(main.getAttribute('aria-labelledby'))).not.toBeNull()
		expect(document.querySelector('a.a11y-skip-link').getAttribute('href')).toBe('#accessibility-guide')
		expect(document.querySelector('.page-nav a[href="./accessibility.pug"]').getAttribute('aria-current')).toBe('page')
		expect(main.querySelector('a[href*="template=accessibility.yml"]')).not.toBeNull()
		expect(main.querySelector('a[href*="ACCESSIBILITY.md"]')).not.toBeNull()
		for (const link of main.querySelectorAll('a[href^="."]')) {
			const file = link.getAttribute('href').split('#')[0]
			expect(existsSync(resolve(sourceRoot, file))).toBe(true)
		}
		expect(pkg.targets.web.source).toContain('source/accessibility.pug')
	})

	test('privacy.pug renders with site navigation, skip link, clear on-device & GDPR disclosures and valid local links', () => {
		renderPage('privacy.pug')
		const main = document.querySelector('main#privacy-page')
		expect(main).not.toBeNull()
		expect(document.getElementById(main.getAttribute('aria-labelledby'))).not.toBeNull()
		expect(document.querySelector('a.a11y-skip-link').getAttribute('href')).toBe('#privacy-policy')
		expect(document.querySelector('.page-nav a[href="./privacy.pug"]').getAttribute('aria-current')).toBe('page')
		expect(main.textContent).toMatch(/no camera footage/i)
		expect(main.textContent).toMatch(/UK GDPR/i)
		expect(main.textContent).toMatch(/localStorage/i)
		expect(main.querySelector('table.privacy-table caption')).not.toBeNull()
		for (const link of main.querySelectorAll('a[href^="."]')) {
			const file = link.getAttribute('href').split('#')[0]
			expect(existsSync(resolve(sourceRoot, file))).toBe(true)
		}
		expect(pkg.targets.web.source).toContain('source/privacy.pug')
	})

	test('index.pug links to privacy.pug from the footer and About dialog', () => {
		renderPage('index.pug')
		expect(document.querySelector('#foot a.link-privacy[href="privacy.pug"]')).not.toBeNull()
		expect(document.querySelector('#fund a.link-privacy[href="privacy.pug"]')).not.toBeNull()
	})
})

describe('upgrade changelog loading and version sync', () => {
	test('source/version.js matches package.json version', () => {
		const versionSource = readFileSync(resolve(sourceRoot, 'version.js'), 'utf8')
		expect(versionSource).toContain(`export const VERSION="${pkg.version}";`)
	})

	test('fetchChangelogText prefers live changelog and extracts the newest version', async () => {
		const liveHtml = '<section data-version="0.61.60"><h4>0.61.60 (2026-12-14)</h4><ul><li>New fix</li></ul></section>'
		const fallbackHtml = '<section data-version="0.61.59"><h4>0.61.59 (2026-12-13)</h4><ul><li>Older</li></ul></section>'
		const fetchImpl = jest.fn(async url => ({
			ok: true,
			text: async () => url === './changelog.html' ? liveHtml : fallbackHtml,
		}))

		const loaded = await fetchChangelogText({ fallbackUrl: '/bundled-changelog.html', fetchImpl })
		expect(fetchImpl).toHaveBeenCalledWith('./changelog.html', { cache: 'no-cache' })
		expect(extractLatestVersion(loaded)).toBe('0.61.60')
		expect(parseChangelogSections('<html><body><main>Not a changelog</main></body></html>')).toBe('')
	})

	test('fetchChangelogText falls back to bundled changelog when offline', async () => {
		const fallbackHtml = '<section data-version="0.61.59"><h4>0.61.59 (2026-12-13)</h4><ul><li>Offline notes</li></ul></section>'
		const fetchImpl = jest.fn(async url => {
			if (url === './changelog.html') throw new Error('offline')
			return { ok: true, text: async () => fallbackHtml }
		})

		const loaded = await fetchChangelogText({ fallbackUrl: '/bundled-changelog.html', fetchImpl })
		expect(extractLatestVersion(loaded)).toBe('0.61.59')
	})
})
