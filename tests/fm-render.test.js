import { readFileSync } from 'fs'
import { FMVoice } from '../source/audio/instruments/fm-engine.js'
import { FM_FACTORY_PRESETS } from '../source/audio/instruments/presets/dx7.js'

const source = readFileSync('source/audio/instruments/worklets/fm.worklet.js', 'utf8')

// A fixed performance: a plain voice, a noise voice, and one using drive,
// tremolo, vibrato and feedback, with a chord, a bend and releases
const render = () => {
	const clock = { time:0 }
	const Processor = new Function('FMVoice', 'AudioWorkletProcessor', 'sampleRate', 'clock', source
		.replace(/^import .*$/gm, '').replace(/\bcurrentTime\b/g, 'clock.time')
		.replace(/registerProcessor\([^\n]+/, 'return FMProcessor'))(FMVoice, class { port = {} }, 48000, clock)
	const processor = new Processor()
	const send = data => processor.port.onmessage({ data })
	const patches = [
		FM_FACTORY_PRESETS[0],
		FM_FACTORY_PRESETS[122],
		{ ...FM_FACTORY_PRESETS[30], drive:2.5, tremolo:{ rate:6, depth:0.5 }, pitchDepth:40, lfoDelay:0, feedback:6 }
	]
	patches.forEach((patch, part) => {
		send({ type:'patch', part, patch })
		for (const [index, note] of [48, 55, 64].entries()) {
			send({ type:'on', part, note, velocity:0.8, time:index * 0.004 })
			send({ type:'off', part, note, time:0.08 + index * 0.01 })
		}
		send({ type:'bend', part, value:1.5, time:0.03 })
	})
	const outputs = patches.map(() => [new Float32Array(128), new Float32Array(128)])
	const totals = patches.map(() => ({ sum:0, energy:0 }))
	let block = 0
	const run = blocks => {
		for (let i = 0; i < blocks; i++, block++) {
			clock.time = block * 128 / 48000
			processor.process([], outputs)
		}
	}
	for (let i = 0; i < 100; i++) {
		run(1)
		outputs.forEach(([left, right], part) => {
			expect(right).toEqual(left)
			for (const sample of left) {
				totals[part].sum += sample
				totals[part].energy += sample * sample
			}
		})
	}
	return { totals, processor, run }
}

// Recorded from the renderer before its sample loop was optimised
const EXPECTED = [
	{ sum:3.084147680820491, energy:37.067974602263455 },
	{ sum:-0.028527154817890477, energy:0.33054023511772856 },
	{ sum:6.782981264781892, energy:18.735731217085927 }
]

// Rendering voices in spans adds them up in a different order, which moves
// float rounding by parts per million: allow that, and nothing audible
const expectSameAudio = (actual, expected) =>
	expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-5 + 1e-6 * Math.abs(expected))

test('renders the same audio for the same performance', () => {
	const { totals } = render()
	totals.forEach(({ sum, energy }, part) => {
		expect(energy).toBeGreaterThan(0.1)
		expectSameAudio(sum, EXPECTED[part].sum)
		expectSameAudio(energy, EXPECTED[part].energy)
	})
})

test('drops each voice, then its part, once the release has finished', () => {
	const { processor, run } = render()
	run(2000)
	expect(processor.activeParts.size).toBe(0)
	for (const part of processor.parts.values()) expect(part.voices.size).toBe(0)
})
