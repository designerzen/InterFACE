jest.mock('webmidi', () => ({
	WebMidi: {
		inputs: [],
		outputs: [],
		addListener: jest.fn(),
		removeListener: jest.fn(),
	},
}))

jest.mock('../source/audio/midi/midi-echo-guard.js', () => ({
	dispatchMIDIActivity: jest.fn(),
	isMIDIDebugEnabled: jest.fn(() => false),
	isRecentMIDIOutputEcho: jest.fn(() => null),
	recordMIDIInputNote: jest.fn(),
	forgetMIDIInputNotes: jest.fn(),
	logMIDIDebug: jest.fn(),
	sendGuardedMIDIOutput: jest.fn(() => true),
}))

import { renderFile } from 'pug'
import { resolve } from 'node:path'
import { WebMidi } from 'webmidi'
import { observeMIDIInputs } from '../source/interface-midi.js'
import { setupMIDICC } from '../source/interface-midi-cc.js'
import { getMIDIDeviceIntegration, INTEGRATION_MONITOR, INTEGRATION_NOTES, setMIDIDeviceIntegration } from '../source/audio/midi/midi-device-integration.js'
import { compilePortNamePattern, findMIDIDeviceProfile, loadMIDIDeviceCatalogue } from '../source/audio/midi/midi-device-profiles.js'
import {
	cancelCMPSRMIDILearn,
	createCMPSRJoystickState,
	describeDigitCMPSRCC,
	getCMPSRSettings,
	resetCMPSRSettings,
	setCMPSRSettings,
	shapeCMPSRVelocity,
	startCMPSRMIDILearn,
} from '../source/hardware/digit/cmpsr.js'
import { setupMIDIMenu, renderMIDIDeviceMonitor } from '../source/dom/ui.midi.js'

const createMIDIInput = (id, name, manufacturer = 'Digit Music') => {
	const listeners = new Map()
	return {
		id,
		name,
		manufacturer,
		state: 'connected',
		addListener: jest.fn((type, listener) => {
			if (!listeners.has(type)) listeners.set(type, new Set())
			listeners.get(type).add(listener)
		}),
		removeListener: jest.fn((type, listener) => {
			listeners.get(type)?.delete(listener)
		}),
		emit(type, event) {
			for (const listener of listeners.get(type) ?? []) listener(event)
		},
	}
}

const createNoteEvent = (number, value = 0.8, type = 'noteon', channel = 1) => ({
	type,
	timestamp: 100,
	note: { number, identifier: `note-${number}` },
	value,
	velocity: value,
	message: {
		type,
		channel,
		data: [type === 'noteon' ? 0x90 : 0x80, number, Math.round(value * 127)],
		dataBytes: [number, Math.round(value * 127)],
	},
})

const createCCEvent = (cc, rawValue, channel = 1) => ({
	type: 'controlchange',
	controller: { number: cc },
	rawValue,
	value: rawValue / 127,
	message: {
		type: 'controlchange',
		channel,
		data: [0xb0 | (channel - 1), cc, rawValue],
		dataBytes: [cc, rawValue],
	},
})

afterEach(() => {
	WebMidi.inputs.length = 0
	WebMidi.outputs.length = 0
	document.body.innerHTML = ''
	localStorage.clear()
	cancelCMPSRMIDILearn()
	resetCMPSRSettings()
})

describe('regex MIDI device profile matching', () => {
	test('compilePortNamePattern parses /pattern/flags strings and rejects plain names or invalid regex', () => {
		const pattern = compilePortNamePattern('/^cmpsr\\b/i')
		expect(pattern).toBeInstanceOf(RegExp)
		expect(pattern.test('CMPSR MIDI 1')).toBe(true)
		expect(compilePortNamePattern('CMPSR')).toBeNull()
		expect(compilePortNamePattern('/[unclosed/i')).toBeNull()
	})

	test('matches CMPSR variations via regex patterns and word boundaries without matching Digitone', async () => {
		const originalFetch = globalThis.fetch
		const devices = [
			{ id: 'digit-cmpsr', name: 'DIGIT CMPSR', manufacturer: 'Digit Music', ids: ['digit-cmpsr'], portNames: ['CMPSR', 'DIGIT CMPSR'], portNamePatterns: [], assets: {}, connections: [], controls: [], abilities: [], hardwareControls: [], documentation: [] },
			{ id: 'custom-regex', name: 'Custom Synth', manufacturer: 'Custom', ids: ['custom-regex'], portNames: ['/^custom\\s+synth\\s*mk\\d$/i'], portNamePatterns: [], assets: {}, connections: [], controls: [], abilities: [], hardwareControls: [], documentation: [] },
			{ id: 'short-model', name: 'MPK', manufacturer: 'Akai', ids: ['short-model'], portNames: ['MPK'], portNamePatterns: [], assets: {}, connections: [], controls: [], abilities: [], hardwareControls: [], documentation: [] },
			{ id: 'long-model', name: 'MPK mini 3', manufacturer: 'Akai', ids: ['long-model'], portNames: ['MPK mini 3'], portNamePatterns: [], assets: {}, connections: [], controls: [], abilities: [], hardwareControls: [], documentation: [] },
		]
		globalThis.fetch = jest.fn(async () => ({
			ok: true,
			json: async () => ({ version: '1.0.0', count: devices.length, devices }),
		}))
		try {
			await loadMIDIDeviceCatalogue()
			expect(findMIDIDeviceProfile({ id: 'usb-1', name: 'CMPSR MIDI 1', manufacturer: 'Digit Music' }, 'input'))
				.toMatchObject({ profile: expect.objectContaining({ id: 'digit-cmpsr' }), matchedBy: 'pattern' })
			expect(findMIDIDeviceProfile({ id: 'ble-1', name: 'Digit Composer', manufacturer: '' }, 'input'))
				.toMatchObject({ profile: expect.objectContaining({ id: 'digit-cmpsr' }), matchedBy: 'pattern' })
			expect(findMIDIDeviceProfile({ id: 'usb-2', name: 'Custom Synth MK2', manufacturer: '' }, 'input'))
				.toMatchObject({ profile: expect.objectContaining({ id: 'custom-regex' }), matchedBy: 'pattern' })
			// Longest word-boundary match beats shorter prefix
			expect(findMIDIDeviceProfile({ id: 'usb-3', name: 'MPK mini 3 IN', manufacturer: 'Akai' }, 'input'))
				.toMatchObject({ profile: expect.objectContaining({ id: 'long-model' }), matchedBy: 'pattern' })
			expect(findMIDIDeviceProfile({ id: 'usb-4', name: 'Stage Synth', manufacturer: 'Digitone' }, 'input'))
				.toMatchObject({ profile: null, matchedBy: 'unmatched' })
		} finally {
			globalThis.fetch = originalFetch
		}
	})
})

describe('DIGIT CMPSR musical behaviour, Smart Sustain, pitch bend & button CCs', () => {
	const createPerson = () => ({
		playerNumber: 0,
		emoticon: '🙂',
		noteVelocity: 0.8,
		stereoNode: { pan: { value: 0 }, context: { currentTime: 0 } },
		gainNode: { gain: { value: 1 }, context: { currentTime: 0 } },
		activeInstrument: {
			noteOn: jest.fn(),
			noteOff: jest.fn(),
			pitchBend: jest.fn(),
			aftertouch: jest.fn(),
			loadNextPreset: jest.fn(),
			loadPreviousPreset: jest.fn(),
		},
	})

	const mountCMPSR = (name = 'CMPSR MIDI 1') => {
		const input = createMIDIInput('cmpsr-in', name, 'Digit Music')
		WebMidi.inputs.push(input)
		const person = createPerson()
		const stateMachine = { get: jest.fn(key => ['midiInput', 'midiOnboard'].includes(key)) }
		const options = {
			stateMachine,
			personManager: {
				people: [person],
				getSelectedPerson: () => person,
				getActivePerson: () => person,
			},
			globalChordPlayer: { chordOn: jest.fn(), chordOff: jest.fn() },
			clock: {},
			startBackgroundPercussion: jest.fn(),
			stopBackgroundPercussion: jest.fn(),
			toggleBackgroundPercussion: jest.fn(),
		}
		observeMIDIInputs(options)
		return { input, person, options }
	}

	test('auto-configures DIGIT CMPSR to Play its notes and lifts gentle flick velocities', () => {
		const { input, person } = mountCMPSR('CMPSR Auto')
		expect(getMIDIDeviceIntegration(input).mode).toBe(INTEGRATION_NOTES)

		// Capture-realistic gentle velocity (6/127 ≈ 0.047)
		const gentle = 6 / 127
		input.emit('noteon', createNoteEvent(60, gentle))
		expect(person.activeInstrument.noteOn).toHaveBeenCalledWith(60, shapeCMPSRVelocity(gentle, 0.35))
		expect(person.activeInstrument.noteOn.mock.calls[0][1]).toBeGreaterThan(0.35)

		// User can still switch it to Monitor only and that choice sticks
		setMIDIDeviceIntegration(input, { mode: INTEGRATION_MONITOR })
		person.activeInstrument.noteOn.mockClear()
		input.emit('noteon', createNoteEvent(62, 0.8))
		expect(person.activeInstrument.noteOn).not.toHaveBeenCalled()
	})

	test('honours Smart Sustain (CC 64) sequence so chords ring until next CC 64 = 0', () => {
		const { input, person } = mountCMPSR('CMPSR Sustain')
		// CMPSR captured sequence: CC 64 = 0 → Note On chord → CC 64 = 127 → Note Off on release → next CC 64 = 0
		input.emit('controlchange', createCCEvent(64, 0))
		input.emit('noteon', createNoteEvent(60, 0.5))
		input.emit('noteon', createNoteEvent(64, 0.5))
		input.emit('controlchange', createCCEvent(64, 127))

		input.emit('noteoff', createNoteEvent(60, 0, 'noteoff'))
		input.emit('noteoff', createNoteEvent(64, 0, 'noteoff'))
		expect(person.activeInstrument.noteOff).not.toHaveBeenCalled()

		// Next chord starts with CC 64 = 0, releasing the held chord
		input.emit('controlchange', createCCEvent(64, 0))
		expect(person.activeInstrument.noteOff).toHaveBeenCalledWith(60, expect.any(Number))
		expect(person.activeInstrument.noteOff).toHaveBeenCalledWith(64, expect.any(Number))
	})

	test('modulates pitch bend by default from Blue (CC 102) and Green/Red (CC 111–118) plus stereo pan on X-axis', () => {
		const { input, person, options } = mountCMPSR('CMPSR Joystick')
		// Blue mode CC 102
		input.emit('controlchange', createCCEvent(102, 127))
		expect(person.activeInstrument.pitchBend).toHaveBeenLastCalledWith(1)
		input.emit('controlchange', createCCEvent(102, 0))
		expect(person.activeInstrument.pitchBend).toHaveBeenLastCalledWith(0)

		// Directional mode: Down (CC 115) bends pitch down; Right (CC 113) pans right
		input.emit('controlchange', createCCEvent(115, 127))
		expect(person.activeInstrument.pitchBend).toHaveBeenLastCalledWith(-1)
		input.emit('controlchange', createCCEvent(115, 0))
		input.emit('controlchange', createCCEvent(113, 127))
		expect(person.stereoNode.pan.value).toBeCloseTo(1, 2)

		// Unplugging resets pitch bend and pan back to neutral
		WebMidi.inputs.length = 0
		observeMIDIInputs(options)
		expect(person.activeInstrument.pitchBend).toHaveBeenLastCalledWith(0)
		expect(person.stereoNode.pan.value).toBe(0)
	})

	test('learns Pad CC bindings and triggers PhotoSYNTH software controls on rising edge', () => {
		document.body.innerHTML = '<input id="button-percussion" type="checkbox">'
		const beats = document.getElementById('button-percussion')
		const { input, person } = mountCMPSR('CMPSR Pads')

		// Learn CC 21 onto Pad 1 (default action: toggle-percussion)
		startCMPSRMIDILearn('pad-1', 'Pad 1')
		input.emit('controlchange', createCCEvent(21, 127))
		expect(getCMPSRSettings().buttonBindings[0].cc).toBe(21)

		// Pressing Pad 1 toggles Beats once (release 0 does not re-trigger)
		input.emit('controlchange', createCCEvent(21, 0))
		expect(beats.checked).toBe(false)
		input.emit('controlchange', createCCEvent(21, 127))
		expect(beats.checked).toBe(true)
		input.emit('controlchange', createCCEvent(21, 127))
		expect(beats.checked).toBe(true)
		input.emit('controlchange', createCCEvent(21, 0))
		expect(beats.checked).toBe(true)

		// Bind Pad 2 (CC 22) to next-instrument
		setCMPSRSettings({
			buttonBindings: [
				{ id: 'pad-1', label: 'Pad 1', cc: 21, action: 'toggle-percussion' },
				{ id: 'pad-2', label: 'Pad 2', cc: 22, action: 'next-instrument' },
			],
		})
		input.emit('controlchange', createCCEvent(22, 127))
		expect(person.activeInstrument.loadNextPreset).toHaveBeenCalledTimes(1)
	})

	test('guards global MIDI CC app controls so CMPSR Smart Sustain (CC 64) never mutes PhotoSYNTH', () => {
		document.body.innerHTML = '<input id="button-mute" type="checkbox">'
		const mute = document.getElementById('button-mute')
		const callbacks = new Set()
		const values = new Map([['midi', true], ['midiCC', true], ['midiCCChannel', 1], ['muted', false]])
		const state = {
			get: key => values.get(key),
			set: jest.fn((key, value) => { values.set(key, value); callbacks.forEach(cb => cb(key, value)) }),
			addEventListener: cb => callbacks.add(cb),
			removeEventListener: cb => callbacks.delete(cb),
		}
		mute.onclick = event => state.set('muted', event.target.checked)
		const cmpsr = createMIDIInput('cmpsr-cc-guard', 'DIGIT CMPSR', 'Digit Music')
		WebMidi.inputs.push(cmpsr)
		const dispose = setupMIDICC({ stateMachine: state })
		try {
			cmpsr.emit('controlchange', createCCEvent(64, 127, 1))
			expect(state.get('muted')).toBe(false)
		} finally {
			dispose()
		}
	})

	test('joystick helper handles Yellow mode centred CCs and plain-language CC descriptions', () => {
		const joy = createCMPSRJoystickState()
		const settings = { ...getCMPSRSettings(), yellowXCC: 103, yellowYCC: 104 }
		const res = joy.update(104, 127, settings)
		expect(res.handled).toBe(true)
		expect(res.mode).toBe('yellow')
		expect(res.y).toBeCloseTo(1, 2)
		expect(describeDigitCMPSRCC(64, 127)).toContain('Smart sustain ON')
		expect(describeDigitCMPSRCC(102, 80)).toContain('CC 102')
		expect(describeDigitCMPSRCC(111, 100)).toContain('Up')
	})
})

describe('DIGIT CMPSR inside MIDI panel & accessible hardware page', () => {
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

	test('MIDI panel includes DIGIT CMPSR controls, bindings and status badge', () => {
		document.body.innerHTML = renderFile(resolve('source/partials/control-panel.pug'), { ...locals, basedir: resolve('source') })
		setupMIDIMenu()
		expect(document.getElementById('midi-cmpsr-settings')).not.toBeNull()
		expect(document.getElementById('midi-cmpsr-joystick-target').value).toBe('pitchbend')
		expect(document.getElementById('midi-cmpsr-sustain').checked).toBe(true)
		expect(document.querySelectorAll('.midi-cmpsr-binding-row')).toHaveLength(2)

		document.getElementById('midi-cmpsr-add-binding').click()
		expect(document.querySelectorAll('.midi-cmpsr-binding-row')).toHaveLength(3)

		renderMIDIDeviceMonitor([], [], [{ id: 'c1', name: 'CMPSR', manufacturer: 'Digit Music' }])
		expect(document.getElementById('midi-cmpsr-status').textContent).toBe('Connected')
		expect(document.getElementById('midi-cmpsr-status').dataset.connected).toBe('true')
	})

	test('accessibility.pug lists DIGIT CMPSR and Arcana Strum with company, product and setup links', () => {
		document.documentElement.innerHTML = renderFile(resolve('source/accessibility.pug'), { ...locals, basedir: resolve('source') })
		const heading = document.getElementById('accessible-hardware')
		expect(heading).not.toBeNull()
		expect(document.querySelector('a[href="https://www.digitmusic.co.uk/"]')).not.toBeNull()
		expect(document.querySelector('a[href="https://www.digitmusic.co.uk/cmpsr/"]')).not.toBeNull()
		expect(document.querySelector('a[href="./integration-digit-cmpsr.pug"]')).not.toBeNull()
		expect(document.querySelector('a[href="https://arcanainstruments.com/"]')).not.toBeNull()
		expect(document.querySelector('a[href="https://arcanainstruments.com/product/arcana-instrument/"]')).not.toBeNull()
		expect(document.querySelector('a[href="./integration-arcana-strum.pug"]')).not.toBeNull()
	})
})
