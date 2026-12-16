import { cancelPercussionAutomation, partialDecay, percussionFrequency } from './percussion-articulation.js'
import { createPercussionSources } from './percussion-sources.js'
import { ZERO } from '../audio-constants.js'
import { chokeGains } from '../synthesizers'
import { getVelocityEnvelopeLevels } from './percussion-envelope.js'
import { DEFAULT_TRIANGLE_OPTIONS } from './triangle-presets.js'
import { generateRoomImpulse } from '../effects/reverb-spaces.js'

export * from './triangle-presets.js'

const reverbImpulses = new WeakMap()

// A very short, bright shimmer rather than a room
const getTriangleReverbImpulse = audioContext => {
	let impulse = reverbImpulses.get(audioContext)
	if (impulse) return impulse
	impulse = generateRoomImpulse(audioContext, { length:0.18, tone:0.6, preDelay:0 })
	reverbImpulses.set(audioContext, impulse)
	return impulse
}

// One shimmer return per output: its settings never vary per hit, and an
// idle convolver still convolves the near-silent tail of every running voice.
const reverbReturns = new WeakMap()
const getTriangleReverbReturn = (audioContext, output) => {
	let returns = reverbReturns.get(audioContext)
	if (!returns) { returns = new WeakMap(); reverbReturns.set(audioContext, returns) }
	let input = returns.get(output)
	if (input) return input
	input = audioContext.createDelay(0.03)
	const convolver = audioContext.createConvolver()
	const reverbHighpass = audioContext.createBiquadFilter()
	const reverbWet = audioContext.createGain()
	input.delayTime.value = 0.006
	convolver.buffer = getTriangleReverbImpulse(audioContext)
	convolver.normalize = true
	reverbHighpass.type = "highpass"
	reverbHighpass.frequency.value = 2800
	reverbHighpass.Q.value = 0.45
	reverbWet.gain.value = 0.3
	input.connect(convolver)
	convolver.connect(reverbHighpass)
	reverbHighpass.connect(reverbWet)
	reverbWet.connect(output)
	returns.set(output, input)
	return input
}

const centsRatio = cents => 2 ** (cents / 1200)

/** Inharmonic modal bank for struck-metal triangle sounds, including open and hand-muted decays. */
export const createTriangle = (audioContext, output, random=Math.random) => {
	const highpass = audioContext.createBiquadFilter()
	const envelope = audioContext.createGain()
	const reverbSend = audioContext.createGain()
	let oscillators = DEFAULT_TRIANGLE_OPTIONS.partialRatios.map(() => audioContext.createOscillator())
	const partialGains = oscillators.map(() => audioContext.createGain())
	highpass.type = "highpass"

	oscillators.forEach((oscillator, index) => {
		oscillator.type = "sine"
		oscillator.connect(partialGains[index])
		partialGains[index].connect(highpass)
	})
	highpass.connect(envelope)
	envelope.connect(output)
	envelope.connect(reverbSend)
	reverbSend.connect(getTriangleReverbReturn(audioContext, output))

	const sources = createPercussionSources(audioContext, oscillators, partialGains.map(gain => [gain]))

	const triangle = (hitOptions=DEFAULT_TRIANGLE_OPTIONS) => {
		const options = { ...DEFAULT_TRIANGLE_OPTIONS, ...hitOptions }
		const requestedTime = options.triggerAt > 0 ? options.triggerAt : audioContext.currentTime + ZERO
		const time = Math.max(audioContext.currentTime, requestedTime)
		const vary = amount => (random() * 2 - 1) * amount
		const frequency = options.frequency * centsRatio(vary(options.pitchVariation))
		const length = Math.max(0.025, options.length * (1 + vary(options.lengthVariation)))
		const endAt = time + length
		const attackAt = Math.min(endAt, time + Math.max(0.0002, options.attack))
		const decayAt = Math.min(endAt, attackAt + Math.max(0.002, options.decay))
		const levels = getVelocityEnvelopeLevels(options, options.outputGain)

		oscillators = sources.start(time, endAt)
		oscillators.forEach((oscillator, index) => {
			const ratio = options.partialRatios[index] ?? DEFAULT_TRIANGLE_OPTIONS.partialRatios[index]
			const variedRatio = ratio * centsRatio(vary(options.modeVariation))
			const level = frequency * variedRatio >= audioContext.sampleRate * 0.45 ? ZERO : (options.partialLevels[index] ?? 0) * (1 + vary(options.levelVariation))
			oscillator.frequency.setValueAtTime(percussionFrequency(audioContext, frequency * variedRatio), time)
			const partialGain = partialGains[index].gain
			const partialEndAt = time + length * partialDecay(options, index, Math.max(0.45, 0.86 - index * 0.09))
			cancelPercussionAutomation(partialGain, time)
			partialGain.setValueAtTime(Math.max(ZERO, level), time)
			partialGain.exponentialRampToValueAtTime(ZERO, partialEndAt)
		})
		highpass.frequency.setValueAtTime(Math.max(20, options.highpass), time)
		reverbSend.gain.setValueAtTime(Math.max(0, Math.min(0.5, options.reverb)), time)
		cancelPercussionAutomation(envelope.gain, time)
		envelope.gain.setValueAtTime(ZERO, time)
		envelope.gain.exponentialRampToValueAtTime(Math.max(ZERO, levels.peak), attackAt)
		envelope.gain.exponentialRampToValueAtTime(Math.max(ZERO, levels.sustain), decayAt)
		envelope.gain.exponentialRampToValueAtTime(ZERO, endAt)
		return { ...options, frequency, length }
	}

	triangle.cancel = () => {
		sources.stop()
		const now = audioContext.currentTime
		envelope.gain.cancelScheduledValues(now)
		envelope.gain.setValueAtTime(ZERO, now)
	}
	triangle.choke = (duration, chokeAt) => {
		sources.stop(Math.max(0.001, duration ?? 0.005), chokeAt)
		chokeGains(audioContext, [envelope.gain], duration, chokeAt)
	}
	return triangle
}
