import { setupCommandPalette } from '../source/dom/command-palette.js'

const setupDOM = () => {
	document.body.innerHTML = `
		<button id="button-command-palette">Commands</button>
		<dialog id="command-palette">
			<form method="dialog">
				<input id="command-palette-search">
				<div id="command-palette-results"></div>
				<p class="command-palette-empty" hidden></p>
			</form>
		</dialog>
		<dialog id="help"></dialog>
		<input id="button-settings" type="checkbox">
		<select id="select-camera"><option>Camera</option></select>
		<select id="select-percussion-preset"><option>Random</option></select>
		<input id="volume-input-range" type="range">
		<input id="tempo-input-text" type="number">
		<input id="button-record-audio" type="checkbox">
		<input id="toggle-midi" type="checkbox">
		<fieldset id="face-buttons"></fieldset>
		<input id="button-percussion" type="checkbox">
		<input id="button-quantise" type="checkbox">
		<input id="button-metronome" type="checkbox">
		<input id="button-disco" type="checkbox">
		<input id="button-spectrogram" type="checkbox">
		<input id="button-mute" type="checkbox">
		<input id="button-fullscreen" type="checkbox">
	`
	const dialog = document.getElementById('command-palette')
	dialog.showModal = jest.fn(() => { dialog.open = true })
	dialog.close = jest.fn(() => {
		dialog.open = false
		dialog.dispatchEvent(new Event('close'))
	})
	document.getElementById('help').showModal = jest.fn()
	return dialog
}

describe('command palette', () => {
	test('opens from Ctrl+K and lists navigation and toggle actions', () => {
		const dialog = setupDOM()
		setupCommandPalette(document)

		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))

		expect(dialog.showModal).toHaveBeenCalledTimes(1)
		expect(document.getElementById('command-palette-results').textContent).toContain('Open Settings')
		expect(document.getElementById('command-palette-results').textContent).toContain('Turn on Beats')
		expect(document.getElementById('command-palette-results').textContent).toContain('Turn off Beats')
		expect(document.getElementById('command-palette-results').textContent).toContain('B · F1 mode (toggle)')
	})

	test('filters commands and runs the selected control through its native click', () => {
		setupDOM()
		setupCommandPalette(document)
		document.getElementById('button-command-palette').click()
		const input = document.getElementById('command-palette-search')
		const percussion = document.getElementById('button-percussion')
		const clickListener = jest.fn()
		percussion.addEventListener('click', clickListener)

		input.value = 'turn on percussion'
		input.dispatchEvent(new Event('input', { bubbles: true }))
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

		expect(percussion.checked).toBe(true)
		expect(clickListener).toHaveBeenCalledTimes(1)
	})

	test('uses arrow keys to select another matching command', () => {
		setupDOM()
		setupCommandPalette(document)
		document.getElementById('button-command-palette').click()
		const input = document.getElementById('command-palette-search')

		input.value = 'beats'
		input.dispatchEvent(new Event('input', { bubbles: true }))
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))

		const selected = document.querySelector('[role="option"][aria-selected="true"]')
		expect(selected.textContent).toContain('Turn on Beats')
	})

	test('opens the percussion panel before focusing its preset selector', () => {
		setupDOM()
		const { commands } = setupCommandPalette(document)
		const settings = document.getElementById('button-settings')
		const percussion = document.getElementById('button-percussion')
		settings.checked = true

		commands.find(command => command.label === 'Open Beats and Drumkit').run()

		expect(settings.checked).toBe(false)
		expect(percussion.checked).toBe(true)
		expect(window.location.hash).toBe('#percussion-settings')
	})

	test('switches between list and grid views and opens folders in whichever view is active', () => {
		setupDOM()
		const panel = document.createElement('menu')
		panel.id = 'control-panel'
		panel.innerHTML = `
			<div id="shared-controls">
				<div id="control-panel-tempo" class="folder-menu"><a class="folder-link" href="#folder-tempo">Tempo</a><menu id="folder-tempo"></menu></div>
			</div>
			<section id="settings">
				<div id="control-panel-engine" class="folder-menu engine-dismissed"><a class="folder-link" href="#folder-engine">Engine</a><menu id="folder-engine"><select id="select-voice-engine"></select></menu></div>
			</section>
		`
		const closeSettings = jest.fn()
		const settingsDialog = document.createElement('dialog')
		settingsDialog.id = 'settings-dialog'
		settingsDialog.settingsScreen = { close: closeSettings }
		document.body.append(panel, settingsDialog)

		let listOpen = false
		const openFolder = jest.fn(() => true)
		panel.controlsList = {
			open: jest.fn(() => { listOpen = true; panel.classList.add('controls-list-open') }),
			close: jest.fn(() => { listOpen = false; panel.classList.remove('controls-list-open') }),
			get isOpen() { return listOpen },
			openFolder,
			closeFolder: jest.fn(),
		}

		const { commands } = setupCommandPalette(document)
		const toList = commands.find(command => command.label === 'View controls as a list')
		const toGrid = commands.find(command => command.label === 'View controls as a grid')

		expect(toList.isDisabled()).toBe(false)
		expect(toGrid.isDisabled()).toBe(true)

		// In Grid view, opening Engine closes Settings dialog, opens Options, and removes dismissed state.
		commands.find(command => command.label === 'Open Engine settings').run()
		expect(closeSettings).toHaveBeenCalled()
		expect(document.getElementById('button-settings').checked).toBe(true)
		expect(document.getElementById('control-panel-engine').classList.contains('open')).toBe(true)
		expect(document.getElementById('control-panel-engine').classList.contains('engine-dismissed')).toBe(false)

		// Switching to List view enables grid toggle and routes folder commands into List view.
		toList.run()
		expect(listOpen).toBe(true)
		expect(toList.isDisabled()).toBe(true)
		expect(toGrid.isDisabled()).toBe(false)

		commands.find(command => command.label === 'Open Tempo controls').run()
		expect(openFolder).toHaveBeenCalledWith('folder-tempo')

		toGrid.run()
		expect(listOpen).toBe(false)
	})
})
