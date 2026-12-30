jest.mock('webmidi', () => ({ WebMidi:{ inputs:[], outputs:[] } }))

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

import { WebMidi } from 'webmidi'
import { observeMIDIInputs } from '../source/interface-midi.js'
import { resetMIDIClockSync } from '../source/audio/midi/midi-clock-sync.js'
import { INTEGRATION_HARMONISE, setMIDIDeviceIntegration } from '../source/audio/midi/midi-device-integration.js'

const observe = id => {
	const listeners = new Map()
	const input = {
		id, name:id, manufacturer:'Test',
		addListener:(type, listener) => listeners.set(type, listener),
		removeListener(){}
	}
	setMIDIDeviceIntegration(input, { mode:INTEGRATION_HARMONISE })
	WebMidi.inputs.length = 0
	WebMidi.inputs.push(input)
	const options = {
		stateMachine:{ get:key => key === 'midiInput' },
		personManager:{ people:[], getSelectedPerson:() => null, getActivePerson:() => null },
		clock:{ bypass:jest.fn(), externalTrigger:jest.fn() },
		startBackgroundPercussion:jest.fn(),
		stopBackgroundPercussion:jest.fn(),
		toggleBackgroundPercussion:jest.fn(),
	}
	observeMIDIInputs(options)
	const send = (type, data, count, timestamp) => {
		for (let i = 0; i < count; i++) listeners.get('midimessage')({ type:'midimessage', timestamp, message:{ type, data, dataBytes:data.slice(1) } })
	}
	return { options, send }
}

const suppressed = () => globalThis.__photosynthMIDIDebug?.totals.suppressed ?? 0

beforeEach(() => {
	resetMIDIClockSync()
	jest.spyOn(performance, 'now').mockReturnValue(1000)
})
afterEach(() => jest.restoreAllMocks())

test('external clock and transport are never treated as a feedback loop', () => {
	const { options, send } = observe('fast-clock')
	const before = suppressed()

	send('clock', [0xf8], 200)
	send('start', [0xfa], 30)
	send('continue', [0xfb], 30)
	send('stop', [0xfc], 30)
	send('activesensing', [0xfe], 30)
	send('reset', [0xff], 30)

	expect(options.clock.externalTrigger).toHaveBeenCalledTimes(200)
	// Both start (30) and continue (30) idempotently start/resume percussion without toggling it off.
	expect(options.startBackgroundPercussion).toHaveBeenCalledTimes(60)
	expect(options.toggleBackgroundPercussion).not.toHaveBeenCalled()
	expect(options.stopBackgroundPercussion).toHaveBeenCalledTimes(30)
	expect(suppressed()).toBe(before)
})

test.each([
	['controlchange', [0xb0, 1, 64]],
	['songposition', [0xf2, 0, 0]],
])('a flood of identical %s messages is still suppressed', (type, data) => {
	const { send } = observe(`looping-${type}`)
	const before = suppressed()

	send(type, data, 30)

	expect(suppressed() - before).toBe(7)
})

test('external clock is timed from when each pulse arrived, not when it was handled', () => {
	const { options, send } = observe('late-clock')
	options.clock.audioTimeSeconds = 5

	send('clock', [0xf8], 1, 980)

	expect(options.clock.externalTrigger.mock.calls[0][2].scheduledContextTimeSeconds).toBeCloseTo(4.98)
})
