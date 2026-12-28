import { readFileSync } from 'node:fs'
import pug from 'pug'
import { setupControlsList } from '../source/dom/controls-list.js'
import { setupSettingsScreen } from '../source/dom/ui.settings.js'
import { SETTINGS_TABS } from '../source/settings/settings-screen.js'

describe('Expanded controls view', () => {
	let controls
	beforeEach(() => {
		document.documentElement.className = 'loaded'
		document.body.innerHTML = `
			<main><menu id="control-panel">
				<header class="controls-list-header" hidden><h1 id="controls-list-title">All controls</h1></header>
				<section class="controls-list-section" id="controls-list-music" hidden></section>
				<button type="button" class="controls-list-footer" hidden data-controls-list-close>Close the list of controls</button>
				<div id="shared-controls" class="controls">
					<button id="button-controls-list" aria-expanded="false" aria-label="View controls as a list" hidden><span class="controls-view-caption">View: List</span></button>
					<label id="beats-label" style="--controls-list-order:10;--controls-list-section:beats">Beats<input id="beats" type="checkbox"></label>
					<label id="key-label" style="--controls-list-order:3;--controls-list-section:music">Key<select id="key"><option>C</option><option>D</option></select></label>
					<div class="folder-menu"><a class="folder-link" href="#folder-tempo">Tempo</a><menu id="folder-tempo"><input id="bpm" value="120"></menu></div>
					<button id="button-share">Share</button><label>Fullscreen<input id="button-fullscreen" type="checkbox"></label>
				</div>
			</menu><button id="outside">Outside</button><div id="already-inert" inert></div></main>`
		jest.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{ width: 100, height: 50 }])
		window.matchMedia = jest.fn(() => ({ matches: false }))
		window.scrollTo = jest.fn()
		Object.defineProperty(window, 'CSS', { configurable: true, value: { supports: jest.fn(() => true) } })
		controls = setupControlsList(document)
	})
	afterEach(() => {
		controls.close()
		delete document.startViewTransition
		jest.restoreAllMocks()
	})

	test('preserves existing nodes, parents, state and listeners across opening and closing', () => {
		const key = document.getElementById('key')
		const parent = key.parentElement
		const listener = jest.fn()
		key.addEventListener('change', listener)
		key.value = 'D'
		const markup = document.getElementById('shared-controls').innerHTML
		controls.open()
		expect(document.getElementById('control-panel').getAttribute('aria-modal')).toBe('true')
		key.dispatchEvent(new Event('change', { bubbles: true }))
		controls.close()
		expect(document.getElementById('key')).toBe(key)
		expect(key.parentElement).toBe(parent)
		expect(key.value).toBe('D')
		expect(listener).toHaveBeenCalledTimes(1)
		expect(document.getElementById('shared-controls').innerHTML).toBe(markup)
		expect(document.getElementById('control-panel').hasAttribute('role')).toBe(false)
	})

	test('restores focus and pre-existing inert state on Escape', () => {
		const launcher = document.getElementById('button-controls-list')
		launcher.focus()
		controls.open()
		expect(document.activeElement.id).toBe('button-controls-list')
		expect(document.getElementById('outside').hasAttribute('inert')).toBe(true)
		document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
		expect(document.activeElement).toBe(launcher)
		expect(document.getElementById('outside').hasAttribute('inert')).toBe(false)
		expect(document.getElementById('already-inert').hasAttribute('inert')).toBe(true)
	})

	test('tabs in section order and wraps between the view button and the chevron bar', () => {
		controls.open()
		const tab = shiftKey => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }))
		tab(false)
		expect(document.activeElement.id).toBe('key')
		document.getElementById('button-controls-list').focus()
		tab(true)
		expect(document.activeElement.matches('[data-controls-list-close]')).toBe(true)
		tab(true)
		expect(document.activeElement.id).toBe('button-fullscreen')
		tab(false)
		tab(false)
		expect(document.activeElement.id).toBe('button-controls-list')
	})

	test('the chevron bar along the bottom closes the list, or the open folder first', () => {
		const bar = document.querySelector('[data-controls-list-close]')
		const launcher = document.getElementById('button-controls-list')
		launcher.focus()
		controls.open()
		expect(bar.hidden).toBe(false)
		controls.openFolder('folder-tempo')
		bar.click()
		expect(controls.isOpen).toBe(true)
		expect(document.querySelector('.folder-menu').classList.contains('controls-list-folder-open')).toBe(false)
		bar.click()
		expect(controls.isOpen).toBe(false)
		expect(bar.hidden).toBe(true)
		expect(document.activeElement).toBe(launcher)
	})

	test('expands folders without changing the URL and restores their original attributes', () => {
		const link = document.querySelector('.folder-link')
		const hash = window.location.hash
		controls.open()
		link.click()
		expect(link.parentElement.classList.contains('controls-list-folder-open')).toBe(true)
		expect(link.getAttribute('aria-expanded')).toBe('true')
		expect(window.location.hash).toBe(hash)
		controls.close()
		expect(link.hasAttribute('aria-expanded')).toBe(false)
		expect(link.parentElement.classList.contains('controls-list-folder-open')).toBe(false)
	})

	test.each(['system', 'app'])('skips transitions for %s reduced motion', preference => {
		document.startViewTransition = jest.fn()
		if (preference === 'system') window.matchMedia.mockReturnValue({ matches: true })
		else document.documentElement.classList.add('a11y-reduce-motion')
		controls.open()
		expect(document.startViewTransition).not.toHaveBeenCalled()
		expect(document.getElementById('control-panel').classList.contains('controls-list-open')).toBe(true)
	})

	test('setup is idempotent', () => {
		expect(setupControlsList(document)).toBe(controls)
		document.getElementById('button-controls-list').click()
		expect(document.getElementById('control-panel').classList.contains('controls-list-open')).toBe(true)
	})

	test('restores the page when returning to player selection', async () => {
		controls.open()
		document.documentElement.classList.add('player-selection')
		await Promise.resolve()
		expect(document.getElementById('control-panel').classList.contains('controls-list-open')).toBe(false)
		expect(document.getElementById('outside').hasAttribute('inert')).toBe(false)
	})

	test('shows current select values only while expanded', () => {
		controls.open()
		const key = document.getElementById('key')
		expect(key.parentElement.dataset.controlsListValue).toBe('C')
		expect(key.parentElement.querySelector('.controls-list-value').getAttribute('aria-hidden')).toBe('true')
		key.value = 'D'
		key.dispatchEvent(new Event('change', { bubbles: true }))
		expect(key.parentElement.dataset.controlsListValue).toBe('D')
		expect(key.parentElement.querySelector('.controls-list-value').textContent).toBe('D')
		controls.close()
		expect(key.parentElement.hasAttribute('data-controls-list-value')).toBe(false)
		expect(key.parentElement.querySelector('.controls-list-value')).toBeNull()
	})

	test('honours closing during an active view transition', async () => {
		const skipTransition = jest.fn()
		document.startViewTransition = jest.fn(update => {
			update()
			return { skipTransition, finished: Promise.resolve() }
		})
		controls.open()
		controls.close()
		await new Promise(resolve => setTimeout(resolve, 0))
		expect(skipTransition).toHaveBeenCalled()
		expect(document.getElementById('control-panel').classList.contains('controls-list-open')).toBe(false)
		expect(document.documentElement.classList.contains('controls-list-transition')).toBe(false)
	})

	test('restores the compact scroll position captured before transition snapshots', async () => {
		const panel = document.getElementById('control-panel')
		panel.scrollTop = 12
		document.startViewTransition = jest.fn(update => {
			panel.scrollTop = 40
			update()
			return { skipTransition: jest.fn(), finished: Promise.resolve() }
		})
		controls.open()
		controls.close()
		await new Promise(resolve => setTimeout(resolve, 0))
		expect(panel.scrollTop).toBe(12)
	})

	test('keeps modal dialogs interactive on top of the list and coordinates with Settings', () => {
		document.body.innerHTML = `
			<main><menu id="control-panel">
				<header class="controls-list-header" hidden><h1 id="controls-list-title">All controls</h1></header>
				<section class="controls-list-section" id="controls-list-music" hidden></section>
				<button type="button" class="controls-list-footer" hidden data-controls-list-close>Close the list of controls</button>
				<div id="shared-controls" class="controls">
					<button id="button-controls-list" aria-expanded="false" hidden><span class="controls-view-caption">View: List</span></button>
					<label id="key-label" style="--controls-list-order:3;--controls-list-section:music">Key<select id="select-key"><option value="C">C</option><option value="D">D</option></select></label>
					<button id="button-share">Share</button><label>Fullscreen<input id="button-fullscreen" type="checkbox"></label>
				</div>
				<section id="settings" class="controls">
					<button id="button-open-settings" type="button" data-open-settings>All settings</button>
					<div id="control-panel-engine" class="folder-menu">
						<a class="folder-link" href="#folder-engine">Engine</a>
						<menu class="folder-content" id="folder-engine"><fieldset id="engine-settings"><legend>Engine</legend></fieldset><a class="folder-return" href="#control-panel">Return</a></menu>
					</div>
				</section>
			</menu><button id="outside">Outside</button></main>
			<dialog id="settings-dialog">
				<input id="settings-search" type="search">
				<p id="settings-search-summary"></p>
				<div class="settings-tabs" role="tablist"></div>
				<div class="settings-panels"><p class="settings-empty" hidden></p></div>
				<p id="settings-changes"></p>
				<p id="settings-status"></p>
				<button type="button" data-settings-undo-all hidden>Undo all changes</button>
				<button type="button" data-settings-close>Done</button>
			</dialog>
		`
		const dialog = document.getElementById('settings-dialog')
		dialog.showModal = jest.fn(() => { dialog.open = true })
		dialog.close = jest.fn(() => {
			dialog.open = false
			dialog.dispatchEvent(new Event('close'))
		})
		controls = setupControlsList(document)
		const settings = setupSettingsScreen({
			document,
			tabs: [{
				id: 'music',
				label: 'Music',
				sections: [
					{ id: 'music-basics', title: 'Basics', items: [{ control: 'select-key', label: 'Key' }] },
					{ id: 'music-engine', title: 'Engine', host: 'engine-settings', container: 'control-panel-engine' },
				],
			}],
		})

		controls.open()
		expect(document.getElementById('outside').hasAttribute('inert')).toBe(true)
		expect(dialog.hasAttribute('inert')).toBe(false)

		// Opening Settings while a list folder is open closes the folder first and keeps list open underneath.
		expect(controls.openFolder('#folder-engine')).toBe(true)
		expect(document.getElementById('control-panel-engine').classList.contains('controls-list-folder-open')).toBe(true)

		document.getElementById('button-open-settings').click()
		expect(dialog.open).toBe(true)
		expect(document.getElementById('control-panel').classList.contains('controls-list-open')).toBe(true)
		expect(document.getElementById('control-panel-engine').classList.contains('controls-list-folder-open')).toBe(false)
		expect(dialog.contains(document.getElementById('engine-settings'))).toBe(true)

		// Changes made in Settings update the List view value when Settings closes.
		const proxy = document.getElementById('setting-select-key')
		proxy.value = 'D'
		proxy.dispatchEvent(new Event('change'))
		settings.close()
		expect(document.getElementById('control-panel-engine').contains(document.getElementById('engine-settings'))).toBe(true)
		expect(document.getElementById('select-key').parentElement.dataset.controlsListValue).toBe('D')
	})

	test('dismisses other compact folders when opening a folder in Grid view or switching to List view', () => {
		document.body.innerHTML = `
			<main><menu id="control-panel">
				<header class="controls-list-header" hidden><h1 id="controls-list-title">All controls</h1></header>
				<div id="shared-controls" class="controls">
					<button id="button-controls-list" aria-expanded="false" hidden><span class="controls-view-caption">View: List</span></button>
					<div id="control-panel-tempo" class="folder-menu open"><a class="folder-link" href="#folder-tempo" aria-expanded="true">Tempo</a><menu class="folder-content" id="folder-tempo"></menu></div>
					<div id="control-panel-volume" class="folder-menu"><a class="folder-link" href="#folder-volume">Volume</a><menu class="folder-content" id="folder-volume"></menu></div>
				</div>
			</menu></main>
		`
		controls = setupControlsList(document)
		const tempo = document.getElementById('control-panel-tempo')
		const volume = document.getElementById('control-panel-volume')

		volume.querySelector('.folder-link').click()
		expect(tempo.classList.contains('open')).toBe(false)

		volume.classList.add('open')
		controls.open()
		expect(volume.classList.contains('open')).toBe(false)
	})

	test('every control in control-panel.pug is mapped in controls-list.scss and Mouth Repeats has icon and Settings parity', () => {
		const scss = readFileSync('source/assets/styles/sections/controls-list.scss', 'utf8')
		const sharedStyles = readFileSync('source/assets/styles/gadgets/button-shared-controls.scss', 'utf8')
		const sectionsBlock = scss.match(/\$sections:\s*\(([\s\S]*?)\);/)?.[1] ?? ''
		const mappedSelectors = [...sectionsBlock.matchAll(/'([^']+)'/g)].map(([, selector]) => selector)
		expect(mappedSelectors.length).toBeGreaterThan(0)

		const excludedSelectors = [
			'.sr-only',
			'.button-close',
			'label[for="button-settings"]',
			'#button-controls-list',
			'#button-share',
			'label[for="button-fullscreen"]',
			'legend',
			'#network-timing-summary',
			'dialog',
		]

		const { createTranslator } = require('../source/locales/catalogue.cjs')
		const container = document.createElement('div')
		container.innerHTML = pug.renderFile('source/partials/control-panel.pug', { t: createTranslator('en') })

		const unmapped = []
		for (const groupSelector of ['#shared-controls', '#settings', '#percussion-settings', '#transport']) {
			const group = container.querySelector(groupSelector)
			expect(group).not.toBeNull()
			for (const child of group.children) {
				if (child.hasAttribute('hidden')) continue
				if (excludedSelectors.some(selector => child.matches(selector))) continue
				if (mappedSelectors.some(selector => child.matches(selector))) continue
				unmapped.push(`${groupSelector} > ${child.tagName.toLowerCase()}${child.id ? `#${child.id}` : ''}${child.getAttribute('for') ? `[for="${child.getAttribute('for')}"]` : ''}`)
			}
		}

		expect(unmapped).toEqual([])
		expect(sharedStyles).toMatch(/label\[for="button-mouth-repeat-rate"\][\s\S]*?--bg:\s*url\(/)
		const settingsControlIds = SETTINGS_TABS.flatMap(tab => tab.sections.flatMap(section => (section.items ?? []).map(item => item.control)))
		expect(settingsControlIds).toContain('button-mouth-repeat-rate')
	})
})
