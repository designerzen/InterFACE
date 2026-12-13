import { createMIDIStatusEntries, enableMIDI, renderMIDIDeviceMonitor, setupMIDIMenu, setMIDIControls } from '../source/dom/ui.midi.js'
import { isDigitCMPSRPort } from '../source/hardware/digit/cmpsr.js'

jest.mock('../source/dom/tooltips.js', () => ({ setToast: jest.fn() }))

// The device catalogue is a static file; these tests run without it
globalThis.fetch ??= jest.fn(() => Promise.reject(new Error('offline')))

describe('MIDI HUD status entries', () => {
	test('lists every person sharing a single MIDI output', () => {
		const people = [
			{ name: 'Ada', playerNumber: 0, midiChannel: 'all' },
			{ name: 'Grace', playerNumber: 1, midiChannel: 'all' },
			{ name: 'Max', playerNumber: 2, midiChannel: 'all' },
		]
		const output = {
			id: 'synth-out',
			name: 'Stage Synth',
			manufacturer: 'Acme',
			state: 'connected',
			connection: 'open',
		}

		const [entry] = createMIDIStatusEntries(people, [output], [], 'all')
		const personConnections = entry.tooltipDetails.slice(-3)

		expect(entry.id).toBe('midi-output-synth-out')
		expect(entry.detail).toBe('Output · Channel 1, Channel 2, Channel 3 · 3 people')
		expect(personConnections).toEqual([
			{ label: 'Ada', value: 'Ada → Stage Synth · Channel 1' },
			{ label: 'Grace', value: 'Grace → Stage Synth · Channel 2' },
			{ label: 'Max', value: 'Max → Stage Synth · Channel 3' },
		])
	})

	test('shows dedicated outputs, fallback routing, inputs, and every channel', () => {
		const people = [
			{ name: 'One', playerNumber: 0, midiChannel: 0 },
			{ name: 'Two', playerNumber: 1, midiChannel: 1 },
			{ name: 'Three', playerNumber: 2, midiChannel: 2 },
		]
		const outputs = [
			{ id: 'out-a', name: 'Synth A' },
			{ id: 'out-b', name: 'Synth B' },
		]
		const inputs = [{ id: 'in-a', name: 'Keys', manufacturer: 'Acme' }]

		const entries = createMIDIStatusEntries(people, outputs, inputs, 'all')
		const [input, outputA, outputB] = entries

		expect(input.id).toBe('midi-input-in-a')
		expect(input.tooltipDetails).toEqual(expect.arrayContaining([
			{ label: 'Channels', value: 'All channels (1–16)' },
			// New inputs are observed without playing until given a mode
			{ label: 'Plays', value: 'Monitor only' },
		]))
		expect(outputA.tooltipDetails).toEqual(expect.arrayContaining([
			{ label: 'One', value: 'One → Synth A · Channel 1' },
			{ label: 'Three', value: 'Three → Synth A · Channel 3' },
		]))
		expect(outputB.tooltipDetails).toEqual(expect.arrayContaining([
			{ label: 'Two', value: 'Two → Synth B · Channel 2' },
		]))
	})

	test('detects DIGIT CMPSR MIDI identifiers and announces availability', () => {
		const cmpsrInput = {
			id: 'digit-cmpsr-midi-in',
			name: 'CMPSR MIDI 1',
			manufacturer: 'Digit Music',
		}
		const [entry] = createMIDIStatusEntries([], [], [cmpsrInput])

		expect(isDigitCMPSRPort(cmpsrInput)).toBe(true)
		expect(isDigitCMPSRPort({ id: 'bluetooth-midi', name: 'Digit Composer' })).toBe(true)
		expect(isDigitCMPSRPort({ id: 'other', name: 'Stage Synth', manufacturer: 'Digitone' })).toBe(false)
		expect(entry.label).toBe('DIGIT CMPSR')
		expect(entry.detail).toContain('Available · Input')
		expect(entry.tooltipDetails).toContainEqual({ label: 'Device', value: 'DIGIT CMPSR' })
	})
})

describe('MIDI device monitor', () => {
	test('presets update real options, diagram and custom status', () => {
		document.body.innerHTML = '<div id="midi-monitor-devices"></div>'
		const people = ['Ada', 'Grace'].map((name, playerNumber) => ({name, playerNumber, options:{}, stopAllNotes:jest.fn()}))
		const outputs = [{id:'a', name:'Synth A'}, {id:'b', name:'Synth B'}]
		renderMIDIDeviceMonitor(people, outputs, [{id:'in', name:'Keyboard'}])
		setupMIDIMenu()
		expect(document.querySelector('.midi-map-input').textContent).toContain('Keyboard')
		expect(document.querySelector('[data-midi-preset="auto"]').getAttribute('aria-pressed')).toBe('true')
		document.querySelector('[data-midi-preset="shared"]').click()
		expect(people.map(person => person.options)).toEqual([{midiDevice:'a', midiPort:'1'}, {midiDevice:'a', midiPort:'2'}])
		const shared = document.querySelector('[data-midi-shared-device]')
		shared.value = 'b'
		shared.dispatchEvent(new Event('change', {bubbles:true}))
		expect(people.every(person => person.options.midiDevice === 'b')).toBe(true)
		expect(document.querySelector('[data-midi-map-person="1"]').textContent).toContain('Channel 2')
		expect(document.querySelector('[data-midi-map-person="1"]').textContent).toContain('Synth B')
		document.querySelector('[data-midi-preset="dedicated"]').click()
		expect(people.map(person => person.options)).toEqual([{midiDevice:'a', midiPort:'all'}, {midiDevice:'b', midiPort:'all'}])
		document.querySelector('[data-midi-preset="broadcast"]').click()
		expect(people.map(person => person.options)).toEqual([{midiDevice:'all', midiPort:'1'}, {midiDevice:'all', midiPort:'2'}])
		expect(document.querySelectorAll('[data-midi-map-person="0"] .midi-map-targets .midi-map-node')).toHaveLength(2)
		const details = document.querySelector('[data-midi-details]')
		details.open = true
		const channel = document.querySelector('[data-midi-person="0"] [data-midi-option="midiPort"]')
		channel.value = '7'
		channel.dispatchEvent(new Event('change', {bubbles:true}))
		expect(document.querySelector('[data-midi-details]').open).toBe(true)
		expect(document.querySelector('.midi-preset-status').textContent).toContain('Custom routing')
		document.querySelector('[data-midi-preset="auto"]').click()
		expect(people.every(person => person.options.midiDevice === 'auto' && person.options.midiPort === 'auto')).toBe(true)
	})

	test('unavailable presets are disabled and the map explains missing outputs', () => {
		document.body.innerHTML = '<div id="midi-monitor-devices"></div>'
		const people = [{name:'Ada', options:{midiDevice:'missing'}}, {name:'Grace', options:{midiDevice:'none'}}]
		renderMIDIDeviceMonitor(people, [{id:'a', name:'Synth A'}], [])
		expect(document.querySelector('[data-midi-preset="dedicated"]').disabled).toBe(true)
		expect(document.querySelector('[data-midi-map-person="0"]').textContent).toContain('Selected device disconnected')
		expect(document.querySelector('[data-midi-map-person="1"]').textContent).toContain('MIDI output off')
		renderMIDIDeviceMonitor(people, [], [])
		expect(document.querySelectorAll('[data-midi-preset]')).toHaveLength(0)
		expect(document.querySelector('.midi-connection-map')).toBeNull()
	})

	test('automatic routes are visible and manual channels survive device changes', () => {
		document.body.innerHTML = '<p id="midi-monitor-empty">Connect MIDI devices - zero devices found</p><p id="midi-routing-summary"></p><div id="midi-monitor-devices"></div>'
		const people = [{name:'Ada', playerNumber:0, options:{}}, {name:'Grace', playerNumber:1, options:{midiPort:'7'}}]
		const outputs = [{id:'a', name:'Synth A'}, {id:'b', name:'Synth B'}]
		renderMIDIDeviceMonitor(people, outputs.slice(0, 1), [])
		expect(document.querySelector('[data-midi-port-id="a"]').textContent).toContain('Ada → Synth A · Channel 1')
		expect(document.querySelector('[data-midi-port-id="a"]').textContent).toContain('Grace → Synth A · Channel 7')
		renderMIDIDeviceMonitor(people, outputs, [])
		expect(document.querySelector('[data-midi-port-id="a"]').textContent).toContain('Ada → Synth A · All channels (1–16)')
		expect(document.querySelector('[data-midi-port-id="b"]').textContent).toContain('Grace → Synth B · Channel 7')
		renderMIDIDeviceMonitor(people, [], [])
		expect(document.getElementById('midi-monitor-empty').hidden).toBe(false)
		expect(document.querySelectorAll('.midi-device-card')).toHaveLength(0)
	})

	test('waits for the catalogue and skips devices unplugged during lookup', async () => {
		jest.useFakeTimers()
		const originalFetch = globalThis.fetch
		try {
			document.body.innerHTML = ''
			let resolveCatalogue
			globalThis.fetch = jest.fn(() => new Promise(resolve => { resolveCatalogue = resolve }))
			let enable
			jest.isolateModules(() => { enable = require('../source/dom/ui.midi.js').enableMIDI })
			const input = { id: 'port-1', name: 'USB 01' }
			const manager = { inputs: [input], outputs: [], enable: jest.fn().mockResolvedValue([{}]) }
			const feedback = jest.fn()
			await enable(null, manager, [], [], feedback)
			const update = manager.enable.mock.calls[0][1]
			await jest.advanceTimersByTimeAsync(400)
			update([], [])
			const profile = { id: 'keys', ids: [], portNames: ['USB 01'], name: 'Studio Keys', description: 'Keyboard & pad controller' }
			resolveCatalogue({ ok: true, json: async () => ({ devices: [profile] }) })
			await jest.advanceTimersByTimeAsync(400)
			expect(feedback).not.toHaveBeenCalled()
			update([], [input])
			await jest.advanceTimersByTimeAsync(400)
			expect(feedback).toHaveBeenCalledWith('MIDI connected · Studio Keys — Keyboard &amp; pad controller', 0, 'midi')
		} finally {
			globalThis.fetch = originalFetch
			jest.useRealTimers()
		}
	})

	test('device bursts update one button without interrupting play or opening guides', async () => {
		jest.useFakeTimers()
		try {
			document.body.innerHTML = '<button>Play</button><a href="#folder-midi">MIDI<span class="midi-available-count"></span></a><div id="midi-monitor-devices"></div>'
			const play = document.querySelector('button')
			play.focus()
			const link = document.querySelector('a')
			const badge = link.querySelector('span')
			const feedback = jest.fn()
			const manager = { inputs: [], outputs: [], enable: jest.fn().mockResolvedValue([{}]) }
			await setMIDIControls(manager, [], [], { autoConnect: true }, feedback)
			const update = manager.enable.mock.calls[0][1]
			const keys = { id: 'in', name: 'Keys' }
			const output = { id: 'out', name: 'Keys' }
			update([output], [keys])
			expect(link.getAttribute('aria-label')).toContain('1 MIDI device available · Keys')
			expect(badge.textContent).toBe('1')
			update([output], [keys, { name: 'Pads' }, { name: 'Bus 1' }, { name: 'Bus 2' }])
			expect(badge.textContent).toBe('4')
			expect(feedback).not.toHaveBeenCalled()
			await jest.advanceTimersByTimeAsync(400)
			expect(feedback).toHaveBeenCalledWith('4 MIDI devices connected', 0, 'midi')
			expect(document.activeElement).toBe(play)
			expect(document.querySelector('dialog')).toBeNull()
			expect(feedback).toHaveBeenCalledTimes(1)
			expect(document.querySelector('[data-midi-guide]')).toBeTruthy()
			update([], [{ ...keys, state: 'disconnected' }])
			await jest.advanceTimersByTimeAsync(400)
			expect(badge.hidden).toBe(true)
			expect(feedback).toHaveBeenCalledTimes(1)
			update([], [keys])
			await jest.advanceTimersByTimeAsync(400)
			expect(feedback).toHaveBeenLastCalledWith('MIDI connected · Keys', 0, 'midi')
			update([output], [keys])
			await jest.advanceTimersByTimeAsync(400)
			expect(feedback).toHaveBeenCalledTimes(2)
			update([output], [keys, { id: 'pads', name: 'Pads & <Keys>' }])
			await jest.advanceTimersByTimeAsync(400)
			expect(feedback).toHaveBeenLastCalledWith('MIDI connected · Pads &amp; &lt;Keys&gt;', 0, 'midi')
			update([], [])
		} finally {
			jest.useRealTimers()
		}
	})

	test('enable toggle uses the device monitor and clears routes on disable', async () => {
		document.body.innerHTML = '<main></main><input id="toggle-midi" type="checkbox"><p id="midi-monitor-empty"></p><div id="midi-monitor-devices"></div>'
		const output = {id:'a', name:'Synth'}
		const person = {playerNumber:0, options:{}, setMIDI:jest.fn(), stopAllNotes:jest.fn()}
		const manager = {inputs:[], outputs:[output], enable:jest.fn().mockResolvedValue([{}]), disable:jest.fn()}
		await setMIDIControls(manager, [], [person], jest.fn())
		const toggle = document.getElementById('toggle-midi')
		toggle.checked = true
		await toggle.onchange()
		expect(manager.enable).toHaveBeenCalledTimes(1)
		expect(person.setMIDI).toHaveBeenCalledWith(output, 1)
		toggle.checked = false
		await toggle.onchange()
		expect(manager.disable).toHaveBeenCalledTimes(1)
		expect(document.querySelectorAll('.midi-device-card')).toHaveLength(0)
	})

	test('handles a raw MIDI anchor when no devices are connected', async () => {
		document.body.innerHTML = `
			<main></main>
			<a id="midi-button" class="connected"></a>
			<fieldset id="midi-panel" hidden></fieldset>
			<fieldset id="no-midi-devices" hidden></fieldset>
			<label for="waiting-for-midi-devices"></label>
			<div><select id="midi-inputs"></select></div>
			<p id="no-midi-inputs"></p>
			<div><select id="midi-outputs"></select></div>
			<p id="no-midi-outputs"></p>
		`
		const midiButton = document.getElementById('midi-button')
		const midiManager = {
			inputs: [],
			outputs: [],
			enable: jest.fn().mockResolvedValue([]),
		}

		await expect(enableMIDI(midiButton, midiManager, [], [], jest.fn())).resolves.toEqual([])
		expect(midiButton.classList.contains('connected')).toBe(false)
	})

	test('shows connected ports as cards and routes multiple people from an output card', () => {
		document.body.innerHTML = `
			<p id="midi-monitor-empty">No MIDI devices connected.</p>
			<div id="midi-monitor-devices"></div>
		`
		const controls = document.createElement('div')
		controls.innerHTML = '<select data-person-option="midiDevice"><option value="auto">Auto</option><option value="out-b">Synth B</option></select><select data-person-option="midiPort"><option value="auto">Auto</option><option value="4">Channel 4</option></select>'
		const people = ['Ada', 'Grace'].map((name, playerNumber) => {
			const person = { name, playerNumber, options:{ midiDevice:'auto', midiPort:'auto' }, controls }
			person.setPanelOption = jest.fn((option, value) => { person.options[option] = value })
			return person
		})
		const inputs = [{ id:'in-a', name:'Keyboard In' }]
		const outputs = [{ id:'out-a', name:'Synth A' }, { id:'out-b', name:'Synth B' }]

		renderMIDIDeviceMonitor(people, outputs, inputs)
		setupMIDIMenu(people)

		expect(document.querySelectorAll('.midi-device-card')).toHaveLength(3)
		expect(document.getElementById('midi-monitor-empty').hidden).toBe(true)

		people.forEach((person, personIndex) => {
			const device = document.querySelector(`[data-midi-person="${personIndex}"] [data-midi-option="midiDevice"]`)
			device.value = 'out-b'
			device.dispatchEvent(new Event('change', { bubbles:true }))
		})
		expect(people.map(person => person.options.midiDevice)).toEqual(['out-b', 'out-b'])
		expect(document.querySelector('[data-midi-port-id="out-b"]').textContent).toContain('Ada')
		expect(document.querySelector('[data-midi-port-id="out-b"]').textContent).toContain('Grace')
		people.forEach((person, personIndex) => {
			const channel = document.querySelector(`[data-midi-person="${personIndex}"] [data-midi-option="midiPort"]`)
			channel.value = '4'
			channel.dispatchEvent(new Event('change', { bubbles:true }))
		})

		expect(people.map(person => person.options.midiPort)).toEqual(['4', '4'])
		expect(controls.querySelector('[data-person-option="midiDevice"]').value).toBe('out-b')
		expect(controls.querySelector('[data-person-option="midiPort"]').value).toBe('4')
	})

	test('switches MIDI tabs, updates device count badge, and nudges stepper inputs', () => {
		document.body.innerHTML = `
			<div id="control-panel-midi" class="folder-menu">
				<a href="#folder-midi">MIDI</a>
				<menu id="folder-midi">
					<header>
						<span id="midi-device-count" data-connected="false">0 devices</span>
						<input id="toggle-midi" type="checkbox">
						<button id="midi-cc-open" type="button">CC codes</button>
					</header>
					<div id="midi-tabs" class="tabs">
						<div class="tabs-list" role="tablist">
							<button id="midi-devices-tab" role="tab" aria-selected="true" aria-controls="midi-devices-tabpanel">Devices</button>
							<button id="midi-controls-tab" role="tab" aria-selected="false" aria-controls="midi-controls-tabpanel" tabindex="-1">Expression</button>
						</div>
						<div class="midi-panel-scroll">
							<fieldset id="midi-panel">
								<div id="midi-devices-tabpanel" role="tabpanel">
									<div id="midi-monitor-empty"><button type="button" data-midi-enable-cta>Enable</button></div>
									<div id="midi-monitor-devices"></div>
								</div>
								<div id="midi-controls-tabpanel" role="tabpanel" hidden>
									<button type="button" data-midi-step-target="midi-cc-channel" data-midi-step="-1">−</button>
									<input id="midi-cc-channel" type="number" min="1" max="16" value="16">
									<button type="button" data-midi-step-target="midi-cc-channel" data-midi-step="1">+</button>
								</div>
							</fieldset>
						</div>
					</div>
				</menu>
			</div>`
		setupMIDIMenu()
		document.getElementById('midi-controls-tab').click()
		expect(document.getElementById('midi-devices-tabpanel').hidden).toBe(true)
		expect(document.getElementById('midi-controls-tabpanel').hidden).toBe(false)

		const channel = document.getElementById('midi-cc-channel')
		const onChange = jest.fn()
		channel.addEventListener('change', onChange)
		document.querySelector('[data-midi-step="1"]').click()
		expect(channel.value).toBe('16')
		document.querySelector('[data-midi-step="-1"]').click()
		expect(channel.value).toBe('15')
		expect(onChange).toHaveBeenCalledTimes(2)

		renderMIDIDeviceMonitor([], [{ id: 'out-1', name: 'Synth' }], [])
		const badge = document.getElementById('midi-device-count')
		expect(badge.textContent).toBe('1 device')
		expect(badge.dataset.connected).toBe('true')
	})

	test('input cards expose an input channel selector including all channels and 1–16', () => {
		document.body.innerHTML = '<div id="midi-monitor-devices"></div>'
		const people = [{ name: 'Ada', playerNumber: 0, options: {} }]
		const inputs = [{ id: 'in-ch', name: 'Controller' }]
		renderMIDIDeviceMonitor(people, [], inputs)
		setupMIDIMenu()

		const select = document.querySelector('[data-midi-port-id="in-ch"] [data-midi-integration-channel]')
		expect(select).not.toBeNull()
		expect(select.value).toBe('all')
		select.value = '5'
		select.dispatchEvent(new Event('change', { bubbles: true }))

		expect(document.querySelector('[data-midi-port-id="in-ch"] [data-midi-integration-channel]').value).toBe('5')
		expect(document.querySelector('.midi-map-input').textContent).toContain('Channel 5')
	})

	test('MIDI panel opens and closes via close button, return link, and Escape with focus restoration', () => {
		document.body.innerHTML = `
			<menu id="control-panel">
				<div id="control-panel-midi" class="folder-menu">
					<a class="folder-link" href="#folder-midi" aria-expanded="false">MIDI</a>
					<menu id="folder-midi" class="folder-content settings-folder">
						<div id="midi-tabs" class="tabs">
							<header class="midi-panel-header">
								<button type="button" data-midi-close aria-label="Close MIDI panel"></button>
							</header>
							<div class="tabs-list" role="tablist">
								<button id="midi-devices-tab" role="tab" aria-selected="true" aria-controls="midi-devices-tabpanel">Devices</button>
							</div>
							<fieldset id="midi-panel">
								<div id="midi-devices-tabpanel" role="tabpanel"><div id="midi-monitor-devices"></div></div>
							</fieldset>
						</div>
						<a class="folder-return" href="#control-panel">Return</a>
					</menu>
				</div>
			</menu>`
		setupMIDIMenu()
		const folder = document.getElementById('control-panel-midi')
		const link = folder.querySelector('.folder-link')
		const closeBtn = folder.querySelector('[data-midi-close]')
		const returnLink = folder.querySelector('.folder-return')

		expect(folder.classList.contains('midi-dismissed')).toBe(true)

		link.click()
		expect(folder.classList.contains('open')).toBe(true)
		expect(folder.classList.contains('midi-dismissed')).toBe(false)
		expect(link.getAttribute('aria-expanded')).toBe('true')

		closeBtn.click()
		expect(folder.classList.contains('open')).toBe(false)
		expect(folder.classList.contains('midi-dismissed')).toBe(true)
		expect(link.getAttribute('aria-expanded')).toBe('false')
		expect(document.activeElement).toBe(link)

		link.click()
		folder.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
		expect(folder.classList.contains('open')).toBe(false)
		expect(folder.classList.contains('midi-dismissed')).toBe(true)
		expect(document.activeElement).toBe(link)

		link.click()
		returnLink.click()
		expect(folder.classList.contains('open')).toBe(false)
		expect(folder.classList.contains('midi-dismissed')).toBe(true)
		expect(document.activeElement).toBe(link)
	})
})
