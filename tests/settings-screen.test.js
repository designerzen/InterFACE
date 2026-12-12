import { setupSettingsScreen, openSettingsScreen, SETTINGS_PANEL_SHOWN } from '../source/dom/ui.settings.js'
import { SETTINGS_TABS } from '../source/settings/settings-screen.js'

const DIALOG = `
	<dialog id="settings-dialog">
		<input id="settings-search" type="search">
		<p id="settings-search-summary"></p>
		<div class="settings-tabs" role="tablist"></div>
		<div class="settings-panels"><p class="settings-empty" hidden></p></div>
		<p id="settings-changes"></p>
		<p id="settings-status"></p>
		<button type="button" data-settings-undo-all hidden>Undo all changes</button>
		<button type="button" class="button-close" data-settings-close aria-label="Close Settings"></button>
		<button type="button" class="settings-return" data-settings-close>Close Settings</button>
	</dialog>
`

const OPTIONS = `
	<section id="settings">
		<button id="button-open-settings" type="button" data-open-settings>All settings</button>
		<label for="button-metronome">Metronome <input id="button-metronome" type="checkbox"></label>
		<label for="select-key">Key
			<select id="select-key"><option value="C">C</option><option value="D">D</option></select>
		</label>
		<label for="mtv-strength">Strength
			<input id="mtv-strength" type="range" min="0" max="100" step="1" value="50">
			<output id="mtv-strength-value" for="mtv-strength">50%</output>
		</label>
		<label for="button-overlay">Overlay <input id="button-overlay" type="checkbox"></label>
		<label for="button-meshes">Faces <input id="button-meshes" type="checkbox"></label>
		<label hidden for="button-automate">Automate <input id="button-automate" type="checkbox"></label>
		<label data-advanced-mode-only for="select-display">Display
			<select id="select-display"><option value="2d">2D</option></select>
		</label>
		<button id="button-keyboard-guide" type="button" aria-haspopup="dialog">Keyboard guide</button>
		<div id="control-panel-engine" class="folder-menu">
			<menu class="folder-content"><fieldset id="engine-settings"><legend>Engine</legend><label>Reverb room <select id="engine-room"></select></label></fieldset></menu>
		</div>
	</section>
`

const TABS = [
	{ id: 'music', label: 'Music', summary: 'Key and timing', sections: [
		{ id: 'music-basics', title: 'Basics', items: [
			{ control: 'select-key', label: 'Key', keywords: ['tonic'] },
			{ control: 'button-metronome', label: 'Metronome', description: 'A steady click.' },
			{ control: 'missing-control', label: 'Not in this page' },
		] },
	] },
	{ id: 'visuals', label: 'Visuals', sections: [
		{ id: 'visuals-overlays', title: 'Overlays', items: [
			{ control: 'button-overlay', label: 'Overlay' },
			{ control: 'button-meshes', label: 'Face mesh', requires: { control: 'button-overlay', text: 'Turn on Overlay first.' } },
			{ control: 'mtv-strength', label: 'MTV strength' },
			{ control: 'button-automate', label: 'Automation' },
			{ control: 'select-display', label: 'Display renderer' },
			{ control: 'button-keyboard-guide', label: 'Keyboard guide', description: 'See every key.' },
		] },
		{ id: 'visuals-engine', title: 'Voice engine', keywords: ['synth'], host: 'engine-settings', container: 'control-panel-engine' },
	] },
]

const setup = ({ tabs = TABS } = {}) => {
	document.documentElement.className = ''
	document.body.innerHTML = OPTIONS + DIALOG
	const dialog = document.getElementById('settings-dialog')
	dialog.showModal = jest.fn(() => { dialog.open = true })
	dialog.close = jest.fn(() => {
		dialog.open = false
		dialog.dispatchEvent(new Event('close'))
	})
	const metronome = document.getElementById('button-metronome')
	const metronomeClicks = jest.fn()
	metronome.addEventListener('click', metronomeClicks)
	const key = document.getElementById('select-key')
	key.onchange = jest.fn()
	const strength = document.getElementById('mtv-strength')
	strength.addEventListener('input', () => { document.getElementById('mtv-strength-value').textContent = `${strength.value}%` })
	const screen = setupSettingsScreen({ tabs })
	return { dialog, screen, metronome, metronomeClicks, key, strength }
}

const row = id => document.querySelector(`[data-setting="${id}"]`)

describe('settings screen', () => {
	afterEach(() => {
		document.getElementById('settings-dialog')?.settingsScreen?.close()
		jest.useRealTimers()
	})

	test('builds a tab and panel per category and skips controls that are not on the page', () => {
		setup()
		const tabs = [...document.querySelectorAll('[role="tab"]')]
		expect(tabs.map(tab => tab.querySelector('.settings-tab-label').textContent)).toEqual(['Music', 'Visuals'])
		expect(tabs[0].getAttribute('aria-controls')).toBe('settings-panel-music')
		expect(document.querySelectorAll('[role="tabpanel"]')).toHaveLength(2)
		expect(row('select-key')).not.toBeNull()
		expect(row('missing-control')).toBeNull()
	})

	test('the full layout builds without errors when only some controls exist', () => {
		setup({ tabs: SETTINGS_TABS })
		expect(document.querySelectorAll('[role="tab"]')).toHaveLength(SETTINGS_TABS.length)
		expect(row('button-metronome')).not.toBeNull()
	})

	test('a launcher opens the dialog on the requested tab and the bottom chevron bar closes it', () => {
		const { dialog } = setup()
		document.getElementById('button-open-settings').click()
		expect(dialog.showModal).toHaveBeenCalled()
		expect(dialog.open).toBe(true)
		dialog.querySelector('.settings-return').click()
		expect(dialog.open).toBe(false)
		document.getElementById('button-open-settings').click()
		dialog.querySelector('.button-close').click()
		expect(dialog.open).toBe(false)
		expect(openSettingsScreen({ tab: 'visuals' })).toBe(true)
		expect(document.getElementById('settings-tab-visuals').getAttribute('aria-selected')).toBe('true')
		expect(document.getElementById('settings-panel-visuals').hidden).toBe(false)
		expect(document.getElementById('settings-panel-music').hidden).toBe(true)
	})

	test('a switch drives the original checkbox through its click handler and reports the result', () => {
		const { screen, metronome, metronomeClicks } = setup()
		screen.open({ tab: 'music' })
		const proxy = document.getElementById('setting-button-metronome')
		expect(proxy.getAttribute('role')).toBe('switch')
		proxy.checked = true
		proxy.dispatchEvent(new Event('change'))
		expect(metronomeClicks).toHaveBeenCalledTimes(1)
		expect(metronome.checked).toBe(true)
		expect(document.getElementById('settings-status').textContent).toBe('Metronome: On')
		expect(row('button-metronome').classList.contains('is-changed')).toBe(true)
		expect(document.getElementById('settings-changes').textContent).toBe('1 setting changed since you opened Settings.')
	})

	test('changes made elsewhere in the app show up while the dialog is open', () => {
		jest.useFakeTimers()
		const { screen, metronome } = setup()
		screen.open({ tab: 'music' })
		metronome.checked = true
		jest.advanceTimersByTime(300)
		expect(document.getElementById('setting-button-metronome').checked).toBe(true)
	})

	test('a select copies the original options and fires its change handler', () => {
		const { screen, key } = setup()
		screen.open({ tab: 'music' })
		const proxy = document.getElementById('setting-select-key')
		expect([...proxy.options].map(option => option.value)).toEqual(['C', 'D'])
		proxy.value = 'D'
		proxy.dispatchEvent(new Event('change'))
		expect(key.value).toBe('D')
		expect(key.onchange).toHaveBeenCalled()
		expect(document.getElementById('settings-status').textContent).toBe('Key: D')
	})

	test('a slider forwards input and shows the value the app reports', () => {
		const { screen, strength } = setup()
		screen.open({ tab: 'visuals' })
		const proxy = document.getElementById('setting-mtv-strength')
		expect(proxy.max).toBe('100')
		proxy.value = '80'
		proxy.dispatchEvent(new Event('input'))
		expect(strength.value).toBe('80')
		expect(row('mtv-strength').querySelector('.settings-row-value').textContent).toBe('80%')
		expect(proxy.getAttribute('aria-valuetext')).toBe('80%')
	})

	test('mirrors availability: hidden, expert-only and blocked settings', () => {
		const { screen } = setup()
		document.documentElement.classList.add('beginner')
		screen.open({ tab: 'visuals' })
		expect(row('button-automate').hidden).toBe(true)
		expect(row('select-display').hidden).toBe(true)
		const note = document.querySelector('#settings-panel-visuals .settings-expert-note')
		expect(note.hidden).toBe(false)
		expect(note.textContent).toContain('1 more setting is available in Expert mode.')
		const meshes = document.getElementById('setting-button-meshes')
		expect(meshes.disabled).toBe(true)
		expect(row('button-meshes').querySelector('.settings-row-note').textContent).toBe('Turn on Overlay first.')
		document.getElementById('setting-button-overlay').click()
		expect(meshes.disabled).toBe(false)
	})

	test('search filters across tabs, counts matches and explains when nothing matches', () => {
		const { screen } = setup()
		screen.open({ tab: 'music' })
		const search = document.getElementById('settings-search')
		search.value = 'tonic'
		search.dispatchEvent(new Event('input'))
		expect(row('select-key').hidden).toBe(false)
		expect(row('button-metronome').hidden).toBe(true)
		expect(document.getElementById('settings-panel-visuals').hidden).toBe(true)
		expect(document.getElementById('settings-search-summary').textContent).toBe('1 setting matches')
		search.value = 'reverb'
		search.dispatchEvent(new Event('input'))
		expect(document.getElementById('settings-panel-visuals').hidden).toBe(false)
		expect(document.getElementById('settings-tab-visuals').querySelector('.settings-tab-count').textContent).toBe('1')
		search.value = 'zzz'
		search.dispatchEvent(new Event('input'))
		const empty = document.querySelector('.settings-empty')
		expect(empty.hidden).toBe(false)
		expect(empty.textContent).toContain('No settings match “zzz”')
	})

	test('borrows a panel while open, tells it when it is shown, and returns it on close', () => {
		const { screen } = setup()
		const engine = document.getElementById('engine-settings')
		const folder = document.getElementById('control-panel-engine')
		const shown = jest.fn()
		engine.addEventListener(SETTINGS_PANEL_SHOWN, shown)
		screen.open({ tab: 'visuals' })
		expect(document.getElementById('settings-dialog').contains(engine)).toBe(true)
		expect(shown).toHaveBeenCalled()
		folder.classList.add('open')
		screen.close()
		expect(folder.contains(engine)).toBe(true)
		expect(folder.classList.contains('open')).toBe(false)
	})

	test('Undo puts a setting back to its value when Settings opened', () => {
		const { screen, metronome } = setup()
		screen.open({ tab: 'music' })
		const proxy = document.getElementById('setting-button-metronome')
		proxy.checked = true
		proxy.dispatchEvent(new Event('change'))
		row('button-metronome').querySelector('.settings-row-undo').click()
		expect(metronome.checked).toBe(false)
		expect(row('button-metronome').classList.contains('is-changed')).toBe(false)
	})

	test('arrow keys move between tabs', () => {
		const { screen } = setup()
		screen.open({ tab: 'music' })
		const first = document.getElementById('settings-tab-music')
		first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
		expect(document.getElementById('settings-tab-visuals').getAttribute('aria-selected')).toBe('true')
		expect(document.activeElement.id).toBe('settings-tab-visuals')
	})

	test('actions click the original button', () => {
		const { screen } = setup()
		const guide = jest.fn()
		document.getElementById('button-keyboard-guide').addEventListener('click', guide)
		screen.open({ tab: 'visuals' })
		const proxy = document.getElementById('setting-button-keyboard-guide')
		expect(proxy.textContent).toBe('Open')
		proxy.click()
		expect(guide).toHaveBeenCalled()
	})

	test('a requirement can depend on a select value', () => {
		const { screen, key } = setup({ tabs: [{ id: 'music', label: 'Music', sections: [{ id: 'm', title: 'M', items: [
			{ control: 'select-display', label: 'Display', showHidden: true, requires: { control: 'select-key', when: select => select.value !== 'C', text: 'Choose a key first.' } },
		] }] }] })
		screen.open({ tab: 'music' })
		const proxy = document.getElementById('setting-select-display')
		expect(proxy.disabled).toBe(true)
		expect(row('select-display').querySelector('.settings-row-note').textContent).toBe('Choose a key first.')
		key.value = 'D'
		screen.refresh()
		expect(proxy.disabled).toBe(false)
	})

	test('an empty select is disabled with an explanation', () => {
		const { screen } = setup()
		document.getElementById('select-key').replaceChildren()
		screen.open({ tab: 'music' })
		expect(document.getElementById('setting-select-key').disabled).toBe(true)
		expect(row('select-key').querySelector('.settings-row-note').textContent).toContain('Nothing to choose from yet')
	})
})
