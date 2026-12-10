import OscillatorInstrument from '../source/audio/instruments/instrument.oscillator.js'
import DualOscillatorInstrument from '../source/audio/instruments/instrument.dual-oscillator.js'
import TripleOscillatorInstrument from '../source/audio/instruments/instrument.triple-oscillator.js'
import MonotronInstrument from '../source/audio/instruments/instrument.monotron.js'
import { noteNumberToFrequency } from '../source/audio/tuning/frequencies.js'

const parameter = (value = 0) => {
	const param = { value, cancelScheduledValues:jest.fn() }
	for (const method of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime']) {
		param[method] = jest.fn(target => {
			if (!Number.isFinite(target)) throw new TypeError('AudioParam value must be finite')
			param.value = target
		})
	}
	return param
}
const node = () => ({ gain:parameter(), frequency:parameter(440), detune:parameter(), Q:parameter(), connect:next => next, disconnect(){}, start(){}, stop(){} })
const context = { currentTime:1, createGain:node, createBiquadFilter:node, resume(){} }

beforeAll(() => {
	global.OscillatorNode = class { constructor(){ return node() } }
	global.BiquadFilterNode = class { constructor(){ return node() } }
})

const NOTE = 69
const base = noteNumberToFrequency(NOTE)
const semitones = amount => base * 2 ** (amount / 12)

const create = async Instrument => {
	const instrument = new Instrument(context)
	await instrument.create()
	await instrument.noteOn(NOTE, 1)
	return instrument
}

const oscillators = [
	['oscillator', OscillatorInstrument, instrument => [[instrument.oscillator, 1]]],
	['dual oscillator', DualOscillatorInstrument, instrument => [[instrument.oscillator, 1], [instrument.oscillator2, 1]]],
	['triple oscillator', TripleOscillatorInstrument, instrument => [[instrument.oscillator, 1], [instrument.oscillator2, 1], [instrument.oscillator3, 0.5]]],
	['monotron', MonotronInstrument, instrument => [[instrument.vco, 1]]]
]

describe.each(oscillators)('%s pitch bend', (name, Instrument, voices) => {
	const expectPitch = (instrument, frequency) => {
		for (const [oscillator, ratio] of voices(instrument)) expect(oscillator.frequency.value).toBeCloseTo(frequency * ratio, 6)
	}

	test('maps -1..1 to two semitones either side of the playing note', async () => {
		const instrument = await create(Instrument)
		for (const [amount, offset] of [[1, 2], [0.5, 1], [-1, -2], [0, 0]]) {
			instrument.pitchBend(amount)
			expectPitch(instrument, semitones(offset))
		}
	})

	test('clamps large amounts and ignores values that are not numbers', async () => {
		const instrument = await create(Instrument)
		instrument.pitchBend(440)
		expectPitch(instrument, semitones(2))
		for (const value of [NaN, undefined, Infinity]) expect(() => instrument.pitchBend(value)).not.toThrow()
		expectPitch(instrument, semitones(2))
		instrument.pitchBend(-440)
		expectPitch(instrument, semitones(-2))
	})

	test('keeps the bend on the next note until it is reset', async () => {
		const instrument = new Instrument(context)
		await instrument.create()
		instrument.pitchBend(1)
		await instrument.noteOn(NOTE, 1)
		expectPitch(instrument, semitones(2))
		instrument.pitchBend(0)
		expectPitch(instrument, base)
	})
})
