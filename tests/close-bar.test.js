/**
 * Full-screen panels close from a chevron bar along the bottom of the screen,
 * near the thumbs on touch screens (source/assets/styles/gadgets/_close-bar.scss).
 * A panel may also have a close button elsewhere, but never instead of the bar.
 */
import { readFileSync } from 'node:fs'
import pug from 'pug'
import catalogue from '../source/locales/catalogue.cjs'

const t = catalogue.createTranslator('en')

const render = path => {
	const container = document.createElement('div')
	container.innerHTML = pug.renderFile(path, { package: { version: 'test' }, t })
	return container
}
const usesBar = path => /@include close-bar\.bar;/.test(readFileSync(path, 'utf8'))

describe('bottom chevron close bar', () => {
	test('every drawer has a bottom chevron bar and a top-right close button', () => {
		const panel = render('source/partials/control-panel.pug')
		const drawers = [...panel.querySelectorAll('.folder-content')]
		expect(drawers.length).toBeGreaterThan(0)
		const missingReturn = drawers.filter(drawer => !drawer.querySelector(':scope > a.folder-return')).map(drawer => drawer.id)
		const missingTopClose = drawers.filter(drawer => !drawer.querySelector('.button-close')).map(drawer => drawer.id)
		expect(missingReturn).toEqual([])
		expect(missingTopClose).toEqual([])
		expect(usesBar('source/assets/styles/sections/panel-engine.scss')).toBe(true)
		expect(usesBar('source/assets/styles/sections/panel-volume.scss')).toBe(true)
	})

	test('the bottom chevron close bar does not animate', () => {
		expect(readFileSync('source/assets/styles/gadgets/_close-bar.scss', 'utf8')).not.toMatch(/animation:\s*Pulse/i)
		expect(readFileSync('source/assets/styles/gadgets/folder.scss', 'utf8')).not.toMatch(/animation:\s*Pulse/i)
	})

	test('panels reuse the single canonical slider style from inputs-range.scss', () => {
		for (const file of [
			'source/assets/styles/sections/panel-engine.scss',
			'source/assets/styles/gadgets/settings-dialog.scss',
			'source/assets/styles/sections/panel-camera.scss',
			'source/assets/styles/sections/panel-midi.scss',
		]) {
			const scss = readFileSync(file, 'utf8')
			expect(scss).not.toMatch(/::-webkit-slider-thumb|::-moz-range-thumb|::-webkit-slider-runnable-track/)
		}
	})

	test('the list of controls closes from a chevron bar and a top-right close button', () => {
		const panel = render('source/partials/control-panel.pug')
		const bar = panel.querySelector('button.controls-list-footer[data-controls-list-close]')
		const topClose = panel.querySelector('button.controls-list-close.button-close[data-controls-list-close]')
		expect(bar).not.toBeNull()
		expect(topClose).not.toBeNull()
		expect(bar.textContent.trim()).not.toBe('')
		expect(usesBar('source/assets/styles/sections/controls-list.scss')).toBe(true)
	})

	test('Settings ends in a chevron bar below its footer', () => {
		const dialogs = render('source/partials/dialogs.pug')
		const shell = dialogs.querySelector('#settings-dialog .settings-shell')
		expect(shell.lastElementChild.matches('button.settings-return[data-settings-close]')).toBe(true)
		expect(shell.lastElementChild.textContent.trim()).toBe('Close Settings')
		expect(shell.querySelector('.settings-header .button-close[data-settings-close]')).not.toBeNull()
		expect(usesBar('source/assets/styles/gadgets/settings-dialog.scss')).toBe(true)
	})
})
