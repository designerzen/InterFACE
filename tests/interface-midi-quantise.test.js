jest.mock('webmidi', () => ({
	WebMidi: {
		inputs: [],
		outputs: [],
	},
}))

jest.mock('../source/audio/instrumentMediators/mediator.person-webmidi.js', () => ({
	getActiveMIDINotesForPerson: jest.fn(() => new Map()),
	isMIDINoteActive: jest.fn(() => false),
}))

jest.mock('../source/audio/midi/midi-echo-guard.js', () => ({
	isMIDIDebugEnabled: jest.fn(() => false),
	isRecentMIDIOutputEcho: jest.fn(() => null),
	recordMIDIInputNote: jest.fn(),
	forgetMIDIInputNotes: jest.fn(),
	logMIDIDebug: jest.fn(),
	sendGuardedMIDIOutput: jest.fn(() => true),
}))

jest.mock('../source/models/emoji-to-music.js', () => ({
	getMusicalDetailsFromEmoji: jest.fn(noteNumber => [{
		noteNumber: noteNumber + 4,
		velocity: 1,
	}]),
}))

import { WebMidi } from 'webmidi'
import { observeMIDIInputs } from '../source/interface-midi.js'
import { recordMIDIInputNote, sendGuardedMIDIOutput } from '../source/audio/midi/midi-echo-guard.js'
import { getMIDIDeviceIntegration, INTEGRATION_HARMONISE, INTEGRATION_MONITOR, INTEGRATION_NOTES, INTEGRATION_ROOT, setMIDIDeviceIntegration, setMIDINotesSetKeyByDefault } from '../source/audio/midi/midi-device-integration.js'

const createInput = id => {
	const listeners = new Map()
	return {
		id,
		name: id,
		manufacturer: 'Test',
		addListener: jest.fn((type, listener) => listeners.set(type, listener)),
		removeListener: jest.fn(),
		emit(type, event) {
			listeners.get(type)?.(event)
		},
	}
}

const createNoteEvent = (number, value=0.8, timestamp=1234.5) => ({
	type: 'noteon',
	timestamp,
	note: {
		number,
		identifier: `note-${number}`,
	},
	value,
	velocity: value,
	message: {
		type: 'noteon',
		data: [0x90, number, Math.round(value * 127)],
		dataBytes: [number, Math.round(value * 127)],
	},
})

const createPerson = playerNumber => ({
	playerNumber,
	emoticon: '🙂',
	noteVelocity: 0.7,
	addEventListener: jest.fn(),
	setMIDIRootNoteOverride: jest.fn(),
	clearMIDIRootNoteOverride: jest.fn(),
	activeInstrument: {
		noteOn: jest.fn(),
		noteOff: jest.fn(),
	},
})

const createHarness = (id, integration = { mode: INTEGRATION_HARMONISE }, extraState = []) => {
	const input = createInput(id)
	if (integration) setMIDIDeviceIntegration(input, integration)
	const person = {
		playerNumber: 0,
		emoticon: '🙂',
		noteVelocity: 0.7,
		addEventListener: jest.fn(),
		setMIDIRootNoteOverride: jest.fn(),
		clearMIDIRootNoteOverride: jest.fn(),
	}
	const globalChordPlayer = {
		chordOn: jest.fn(),
		chordOff: jest.fn(),
	}
	const pendingCallbacks = []
	const pendingCancels = []
	const scheduleMIDIInput = jest.fn(callback => {
		const cancel = jest.fn()
		pendingCallbacks.push(callback)
		pendingCancels.push(cancel)
		return cancel
	})
	const enabledState = new Set(['midiInput', 'midiOnboard', ...extraState])
	const stateMachine = {
		get: jest.fn(key => enabledState.has(key)),
	}

	WebMidi.inputs.length = 0
	WebMidi.outputs.length = 0
	WebMidi.inputs.push(input)

	const people = [person, createPerson(1), createPerson(2)]
	const options = {
		stateMachine,
		personManager: {
			people,
			getSelectedPerson: jest.fn(() => person),
			getActivePerson: jest.fn(() => person),
		},
		globalChordPlayer,
		clock: {},
		startBackgroundPercussion: jest.fn(),
		stopBackgroundPercussion: jest.fn(),
		toggleBackgroundPercussion: jest.fn(),
		scheduleMIDIInput,
		playMIDIDrum: jest.fn(),
	}
	observeMIDIInputs(options)

	return {
		enabledState,
		globalChordPlayer,
		input,
		options,
		people,
		pendingCallbacks,
		pendingCancels,
		person,
		scheduleMIDIInput,
	}
}

describe('quantised MIDI input', () => {
	test('a repeated note-on retriggers the pending note', () => {
		const harness = createHarness('quantised-retrigger')
		const event = createNoteEvent(60)

		harness.input.emit('noteon', event)
		harness.input.emit('noteon', event)

		expect(harness.scheduleMIDIInput).toHaveBeenCalledTimes(2)
		expect(harness.scheduleMIDIInput).toHaveBeenCalledWith(
			expect.any(Function),
			event.timestamp
		)
		expect(harness.pendingCancels[0]).toHaveBeenCalledTimes(1)

		harness.pendingCallbacks[0]()
		expect(harness.globalChordPlayer.chordOn).not.toHaveBeenCalled()
		harness.pendingCallbacks[1]()
		expect(harness.globalChordPlayer.chordOn).toHaveBeenCalledTimes(1)
	})

	test('remembers every note a device plays, even when only monitored', () => {
		const harness = createHarness('remembered-notes', null)
		harness.input.emit('noteon', createNoteEvent(64))
		harness.input.emit('noteoff', { ...createNoteEvent(64, 0), type: 'noteoff' })

		expect(recordMIDIInputNote).toHaveBeenCalledWith(harness.input, 64, true)
		expect(recordMIDIInputNote).toHaveBeenCalledWith(harness.input, 64, false)
	})

	test('cancels a pending note when note-off arrives before the grid boundary', () => {
		const harness = createHarness('quantised-cancellation')
		const noteOn = createNoteEvent(61)

		harness.input.emit('noteon', noteOn)
		harness.input.emit('noteoff', {
			...createNoteEvent(61, 0),
			type: 'noteoff',
			message: {
				...noteOn.message,
				type: 'noteoff',
				data: [0x80, 61, 0],
			},
		})

		expect(harness.pendingCancels[0]).toHaveBeenCalledTimes(1)

		harness.pendingCallbacks[0]()
		expect(harness.globalChordPlayer.chordOn).not.toHaveBeenCalled()
		expect(harness.globalChordPlayer.chordOff).not.toHaveBeenCalled()
	})

	test('starts on the scheduled boundary and releases immediately afterwards', () => {
		const harness = createHarness('quantised-release')
		const noteOn = createNoteEvent(62)

		harness.input.emit('noteon', noteOn)
		harness.pendingCallbacks[0]()
		harness.input.emit('noteoff', {
			...createNoteEvent(62, 0),
			type: 'noteoff',
			message: {
				...noteOn.message,
				type: 'noteoff',
				data: [0x80, 62, 0],
			},
		})

		expect(harness.globalChordPlayer.chordOn).toHaveBeenCalledTimes(1)
		expect(harness.globalChordPlayer.chordOff).toHaveBeenCalledTimes(1)
	})
})

describe('device integrations', () => {
	const immediate = callback => {
		callback()
		return jest.fn()
	}

	test('plays notes automatically for a newly connected controller, and stays silent when overridden to monitor only', () => {
		const autoHarness = createHarness('unconfigured-controller', null)
		autoHarness.input.emit('noteon', createNoteEvent(60))
		expect(autoHarness.scheduleMIDIInput).toHaveBeenCalledTimes(1)

		const monitorHarness = createHarness('monitored-device', { mode: INTEGRATION_MONITOR })
		monitorHarness.input.emit('noteon', createNoteEvent(60))

		expect(monitorHarness.scheduleMIDIInput).not.toHaveBeenCalled()
		expect(monitorHarness.globalChordPlayer.chordOn).not.toHaveBeenCalled()
		expect(sendGuardedMIDIOutput).not.toHaveBeenCalled()
	})

	test('defaults dedicated clock/sync ports to monitor only for notes', () => {
		const clockHarness = createHarness('DAW MIDI Clock', null)
		clockHarness.input.emit('noteon', createNoteEvent(60))

		expect(clockHarness.scheduleMIDIInput).not.toHaveBeenCalled()
	})

	test("plays the device's own notes for each chosen person, onboard only", () => {
		const harness = createHarness('strum-notes', { mode: INTEGRATION_NOTES, people: [1, 2] })
		harness.scheduleMIDIInput.mockImplementation(immediate)

		harness.input.emit('noteon', createNoteEvent(52, 0.5))
		const [, second, third] = harness.people
		expect(second.activeInstrument.noteOn).toHaveBeenCalledWith(52, 0.5)
		expect(third.activeInstrument.noteOn).toHaveBeenCalledWith(52, 0.5)
		expect(harness.person.setMIDIRootNoteOverride).not.toHaveBeenCalled()
		expect(sendGuardedMIDIOutput).not.toHaveBeenCalled()

		harness.input.emit('noteoff', { ...createNoteEvent(52, 0), type: 'noteoff' })
		expect(second.activeInstrument.noteOff).toHaveBeenCalledWith(52, 0.5)
		expect(third.activeInstrument.noteOff).toHaveBeenCalledWith(52, 0.5)
	})

	test('releases held notes when the device is unplugged', () => {
		const harness = createHarness('unplugged-device', { mode: INTEGRATION_NOTES, people: [1] })
		harness.scheduleMIDIInput.mockImplementation(immediate)
		harness.input.emit('noteon', createNoteEvent(55))

		WebMidi.inputs.length = 0
		observeMIDIInputs(harness.options)

		expect(harness.people[1].activeInstrument.noteOff).toHaveBeenCalledWith(55, 0.8)
		expect(harness.input.removeListener).toHaveBeenCalledWith('noteon', expect.any(Function))
	})

	test('changing how a device plays releases its held notes', () => {
		const harness = createHarness('reconfigured-device', { mode: INTEGRATION_NOTES, people: [1] })
		harness.scheduleMIDIInput.mockImplementation(immediate)
		harness.input.emit('noteon', createNoteEvent(57))

		setMIDIDeviceIntegration(harness.input, { mode: INTEGRATION_NOTES, people: [2] })

		expect(harness.people[1].activeInstrument.noteOff).toHaveBeenCalledWith(57, 0.8)
	})

	test("does not hand a departed person's device to someone else", () => {
		const harness = createHarness('departed-person', { mode: INTEGRATION_NOTES, people: [7] })
		harness.scheduleMIDIInput.mockImplementation(immediate)
		harness.input.emit('noteon', createNoteEvent(59))

		expect(harness.scheduleMIDIInput).not.toHaveBeenCalled()
	})

	test('midiSympathiser pipes incoming MIDI notes into the first active person as root and records held notes', () => {
		const harness = createHarness('sympathiser-device', null, ['midiSympathiser'])
		harness.scheduleMIDIInput.mockImplementation(immediate)

		harness.input.emit('noteon', createNoteEvent(60, 0.75))
		expect(recordMIDIInputNote).toHaveBeenCalledWith(harness.input, 60, true)
		expect(harness.person.setMIDIRootNoteOverride).toHaveBeenCalledWith(60, 0.75)

		harness.input.emit('noteoff', { ...createNoteEvent(60, 0), type: 'noteoff' })
		expect(recordMIDIInputNote).toHaveBeenCalledWith(harness.input, 60, false)
		expect(harness.person.clearMIDIRootNoteOverride).toHaveBeenCalledWith(60)
	})

	test('MIDI Sympathiser shows in what a device does, but never overrules a choice of Monitor only', () => {
		const automatic = createHarness('sympathiser-shown', null, ['midiSympathiser'])
		expect(getMIDIDeviceIntegration(automatic.input).mode).toBe(INTEGRATION_ROOT)

		const monitored = createHarness('sympathiser-monitored', { mode: INTEGRATION_MONITOR }, ['midiSympathiser'])
		monitored.scheduleMIDIInput.mockImplementation(immediate)
		monitored.input.emit('noteon', createNoteEvent(60))
		expect(monitored.person.setMIDIRootNoteOverride).not.toHaveBeenCalled()

		setMIDINotesSetKeyByDefault(false)
		expect(getMIDIDeviceIntegration(automatic.input).mode).toBe(INTEGRATION_NOTES)
	})

	test('switching MIDI Sympathiser releases held notes', () => {
		const harness = createHarness('sympathiser-switched', null)
		harness.scheduleMIDIInput.mockImplementation(immediate)
		harness.person.activeInstrument = { noteOn: jest.fn(), noteOff: jest.fn() }
		harness.input.emit('noteon', createNoteEvent(60))
		expect(harness.person.activeInstrument.noteOn).toHaveBeenCalled()

		setMIDINotesSetKeyByDefault(true)
		expect(harness.person.activeInstrument.noteOff).toHaveBeenCalledWith(60, 0.8)
		setMIDINotesSetKeyByDefault(false)
	})

	test('a passed on note is stopped even if passing on is switched off while it is held', () => {
		const harness = createHarness('relay-switched', { mode: INTEGRATION_NOTES, people: [1] }, ['midiRelay'])
		harness.scheduleMIDIInput.mockImplementation(immediate)
		WebMidi.outputs.push({ id: 'relay-out', name: 'Relay Synth' })
		const sent = method => sendGuardedMIDIOutput.mock.calls.filter(([, name, note]) => name === method && note === 65)

		harness.input.emit('noteon', createNoteEvent(65))
		expect(sent('playNote')).toHaveLength(1)
		harness.enabledState.delete('midiRelay')
		harness.input.emit('noteoff', { ...createNoteEvent(65, 0), type: 'noteoff' })
		expect(sent('stopNote')).toHaveLength(1)
	})

	describe('channel 10', () => {
		const drumEvent = number => {
			const event = createNoteEvent(number, 0.6)
			event.message.channel = 10
			return event
		}

		test('plays the drum kit, not pitches', () => {
			const harness = createHarness('drum-machine', { mode: INTEGRATION_NOTES, people: [1] })
			harness.scheduleMIDIInput.mockImplementation(immediate)
			harness.input.emit('noteon', drumEvent(38))
			harness.input.emit('noteoff', { ...drumEvent(38), type: 'noteoff' })
			harness.input.emit('noteon', drumEvent(12))

			expect(harness.options.playMIDIDrum.mock.calls).toEqual([[{ part: 'snare', open: false }, 0.6]])
			expect(harness.scheduleMIDIInput).toHaveBeenCalledWith(expect.any(Function), 1234.5)
			expect(harness.people[1].activeInstrument.noteOn).not.toHaveBeenCalled()
		})

		test('plays pitches when drums are switched off for the device', () => {
			const harness = createHarness('channel-10-keys', { mode: INTEGRATION_NOTES, people: [1], drums: false })
			harness.scheduleMIDIInput.mockImplementation(immediate)
			harness.input.emit('noteon', drumEvent(38))

			expect(harness.options.playMIDIDrum).not.toHaveBeenCalled()
			expect(harness.people[1].activeInstrument.noteOn).toHaveBeenCalledWith(38, 0.6)
		})

		test('stays silent when only monitored', () => {
			const harness = createHarness('monitored-drums', { mode: INTEGRATION_MONITOR })
			harness.input.emit('noteon', drumEvent(38))
			expect(harness.scheduleMIDIInput).not.toHaveBeenCalled()
		})
	})

	test.each(['Launchkey MK3 DAW Port', 'Platform M+ MCU', 'X-Touch HUI'])('ignores button presses from %s', name => {
		expect(getMIDIDeviceIntegration({ name }).mode).toBe(INTEGRATION_MONITOR)
	})

	test('respects a per-device input channel filter when configured', () => {
		const harness = createHarness('channel-filtered', { mode: INTEGRATION_NOTES, people: [1], channel: 3 })
		harness.scheduleMIDIInput.mockImplementation(immediate)

		const ch1 = createNoteEvent(64, 0.6)
		ch1.message.channel = 1
		harness.input.emit('noteon', ch1)
		expect(harness.people[1].activeInstrument.noteOn).not.toHaveBeenCalled()

		const ch3 = createNoteEvent(64, 0.6)
		ch3.message.channel = 3
		harness.input.emit('noteon', ch3)
		expect(harness.people[1].activeInstrument.noteOn).toHaveBeenCalledWith(64, 0.6)
	})
})
