jest.mock('../source/storage/session-midi-output.js', () => ({ recordMIDIOutput: jest.fn() }))

import { isRecentMIDIOutputEcho, sendGuardedMIDIOutput } from '../source/audio/midi/midi-echo-guard.js'
import { isSameMIDIRoute } from '../source/audio/midi/midi-routing.js'
import PersonEyebrowEffects from '../source/audio/effects/person-eyebrows.js'
import { createMusicFactoryPlayer } from '../source/audio/music-factory-player.js'

const parameter = () => ({ value:0, setTargetAtTime:jest.fn() })
const node = () => ({
	connect:jest.fn(), disconnect:jest.fn(),
	gain:parameter(), frequency:parameter(), Q:parameter(), pan:parameter(),
	threshold:parameter(), ratio:parameter(), delayTime:parameter(),
})

test('matching an incoming event does not change the keys remembered for its note', () => {
	const output = { id:'cache-out', name:'Cache', playNote:jest.fn() }
	expect(sendGuardedMIDIOutput(output, 'playNote', 60, undefined, 'test')).toBe(true)

	expect(isRecentMIDIOutputEcho({ note:61, message:{ dataBytes:[60] } }, 'noteon')).not.toBeNull()
	expect(isRecentMIDIOutputEcho({ note:61 }, 'noteon')).toBeNull()
})

test('a MIDI route only changes when its ports or channel change', () => {
	const a = {}, b = {}
	const route = { outputs:[a], options:{ channels:2 } }

	expect(isSameMIDIRoute(route, [a], { channels:2 })).toBe(true)
	expect(isSameMIDIRoute(route, [b], { channels:2 })).toBe(false)
	expect(isSameMIDIRoute(route, [a, b], { channels:2 })).toBe(false)
	expect(isSameMIDIRoute(route, [a], { channels:3 })).toBe(false)
	expect(isSameMIDIRoute(route, [a], {})).toBe(false)
	expect(isSameMIDIRoute({ outputs:[], options:{} }, [], { channels:1 })).toBe(false)
})

test('eyebrow effects are only automated when the amount or the effects change', () => {
	const context = {
		sampleRate:8000, currentTime:0,
		createGain:node, createBiquadFilter:node, createDynamicsCompressor:node,
	}
	const effects = new PersonEyebrowEffects(context)
	const options = { eyebrowLowPass:true }

	effects.update({ eyebrowsRaisedBy:0.5 }, options)
	effects.update({ eyebrowsRaisedBy:0.5 }, options)
	expect(effects.filter.frequency.setTargetAtTime).toHaveBeenCalledTimes(1)
	effects.update({ eyebrowsRaisedBy:0.7 }, options)
	expect(effects.filter.frequency.setTargetAtTime).toHaveBeenCalledTimes(2)

	// rebuilt nodes need the current amount even though it has not moved
	effects.update({ eyebrowsRaisedBy:0.7 }, { ...options, eyebrowCompression:true })
	expect(effects.filter.frequency.setTargetAtTime).toHaveBeenCalledTimes(1)
	expect(effects.compressor.ratio.setTargetAtTime).toHaveBeenCalledTimes(1)
})

test('music factory expression is only automated when a player changes, leaves or returns', () => {
	const gains = []
	const context = {
		currentTime:1,
		createGain:() => { const gain = node(); gains.push(gain); return gain },
		createBiquadFilter:node,
		createStereoPanner:node,
	}
	const player = createMusicFactoryPlayer(context, {}, jest.fn())
	const member = { id:0, energy:1, brightness:0.5, pan:0 }

	player.express([member])
	player.express([member])
	const level = gains[1].gain.setTargetAtTime
	expect(level.mock.calls).toEqual([[1, 1, 0.04]])

	player.express([])
	player.express([])
	player.express([member])
	expect(level.mock.calls.map(([value]) => value)).toEqual([1, 0, 1])

	expect(() => player.express([{ ...member, energy:NaN }])).not.toThrow()
	expect(level).toHaveBeenCalledTimes(3)
	player.destroy()
})

describe('audio worklets', () => {
	const processors = {}
	beforeAll(() => {
		globalThis.AudioWorkletProcessor = class {}
		globalThis.registerProcessor = (name, processor) => { processors[name] = processor }
		require('../source/audio/processors/bit-crush-processor.js')
		require('../source/audio/processors/passthrough-processor.js')
	})
	afterAll(() => {
		delete globalThis.AudioWorkletProcessor
		delete globalThis.registerProcessor
	})

	test('bit crusher passes sound when its rate parameter is constant', () => {
		const crusher = new processors['bit-crusher-processor']()
		const output = new Float32Array(128)
		crusher.process([[new Float32Array(128).fill(0.5)]], [[output]], { bitDepth:[12], frequencyReduction:[1] })
		expect(output[127]).toBeCloseTo(0.5)
	})

	test('passthrough survives having nothing connected', () => {
		const passthrough = new processors['passthrough-processor']()
		expect(passthrough.process([[]], [[new Float32Array(128)]])).toBe(true)
	})
})
