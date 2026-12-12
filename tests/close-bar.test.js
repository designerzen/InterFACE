/**
 * Full-screen panels close from a chevron bar along the bottom of the screen,
 * near the thumbs on touch screens (source/assets/styles/gadgets/_close-bar.scss).
 * A panel may also have a close button elsewhere, but never instead of the bar.
 */
import { readFileSync } from 'node:fs'
import pug from 'pug'

const render = path => {
	const container = document.createElement('div')
	container.innerHTML = pug.renderFile(path, { package: { version: 'test' } })
	return container
}
const usesBar = path => /@include close-bar\.bar;/.test(readFileSync(path, 'utf8'))

describe('bottom chevron close bar', () => {
	test('every Options drawer ends in a chevron bar', () => {
		const panel = render('source/partials/control-panel.pug')
		const drawers = [...panel.querySelectorAll('.folder-content')]
		expect(drawers.length).toBeGreaterThan(0)
		const missing = drawers.filter(drawer => !drawer.querySelector(':scope > a.folder-return')).map(drawer => drawer.id)
		expect(missing).toEqual([])
		expect(usesBar('source/assets/styles/sections/panel-engine.scss')).toBe(true)
	})

	test('the list of controls closes from a chevron bar', () => {
		const panel = render('source/partials/control-panel.pug')
		const bar = panel.querySelector('button.controls-list-footer[data-controls-list-close]')
		expect(bar).not.toBeNull()
		expect(bar.textContent.trim()).not.toBe('')
		expect(usesBar('source/assets/styles/sections/controls-list.scss')).toBe(true)
	})

	test('Settings ends in a chevron bar below its footer', () => {
		const dialogs = render('source/partials/dialogs.pug')
		const shell = dialogs.querySelector('#settings-dialog .settings-shell')
		expect(shell.lastElementChild.matches('button.settings-return[data-settings-close]')).toBe(true)
		expect(shell.lastElementChild.textContent.trim()).toBe('Close Settings')
		expect(usesBar('source/assets/styles/gadgets/settings-dialog.scss')).toBe(true)
	})
})
