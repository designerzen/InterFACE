import { cancelPercussionAutomation } from './percussion-articulation.js'
import { createPercussionSources } from './percussion-sources.js'
import { ZERO } from '../audio-constants.js'
import { chokeGains } from '../synthesizers'
import { DEFAULT_SCRAPE_OPTIONS } from './scrape-presets.js'

export * from './scrape-presets.js'

const noiseBuffers = new WeakMap()
const getNoiseBuffer = context => {
	let buffer = noiseBuffers.get(context)
	if (buffer) return buffer
	buffer = context.createBuffer(1, context.sampleRate, context.sampleRate)
	const data = buffer.getChannelData(0)
	let value = 0
	for (let index=0; index<data.length; index++) {
		if (index % 5 === 0) value = Math.random() * 2 - 1
		data[index] = value
	}
	noiseBuffers.set(context, buffer)
	return buffer
}

/** Repeated filtered-noise ridges with a quiet resonant body for guiros and jawbones. */
export const createScrape = (context, output) => {
	let noise = context.createBufferSource()
	const bandpass = context.createBiquadFilter()
	const highpass = context.createBiquadFilter()
	const scrapeGain = context.createGain()
	let body = context.createOscillator()
	const bodyGain = context.createGain()
	noise.buffer = getNoiseBuffer(context)
	noise.loop = true
	bandpass.type = 'bandpass'
	highpass.type = 'highpass'
	body.type = 'triangle'
	noise.connect(bandpass)
	bandpass.connect(highpass)
	highpass.connect(scrapeGain)
	body.connect(bodyGain)
	scrapeGain.connect(output)
	bodyGain.connect(output)

	const sources = createPercussionSources(context, [noise, body], [[bandpass], [bodyGain]])

	const scrape = (hitOptions=DEFAULT_SCRAPE_OPTIONS) => {
		const options = { ...DEFAULT_SCRAPE_OPTIONS, ...hitOptions }
		const time = Math.max(context.currentTime, options.triggerAt > 0 ? options.triggerAt : context.currentTime + ZERO)
		const endAt = time + Math.max(0.04, options.length)
		const peak = Math.max(ZERO, options.velocity * options.outputGain)
		;[noise, body] = sources.start(time, endAt)
		bandpass.frequency.setValueAtTime(Math.max(100, options.bandpass), time)
		bandpass.Q.setValueAtTime(Math.max(0.1, options.bandpassQ), time)
		highpass.frequency.setValueAtTime(Math.max(20, options.highpass), time)
		body.type = options.bodyType ?? "triangle"
		body.frequency.setValueAtTime(Math.max(40, options.bodyFrequency), time)
		cancelPercussionAutomation(scrapeGain.gain, time)
		scrapeGain.gain.setValueAtTime(ZERO, time)
		const strokes = Math.min(48, Math.max(1, Math.round(options.strokes)))
		for (let index=0; index<strokes; index++) {
			const progress = index / Math.max(1, strokes - 1)
			const spacingScale = 1 + (options.spacingCurve ?? 0) * progress
			const jitter = (Math.random() * 2 - 1) * (options.strokeJitter ?? 0) * options.spacing
			const strokeAt = Math.min(endAt - 0.004, Math.max(time, time + index * options.spacing * spacingScale + jitter))
			scrapeGain.gain.setValueAtTime(peak * (1 - index / (strokes * 1.45)), strokeAt)
			scrapeGain.gain.exponentialRampToValueAtTime(ZERO, Math.min(endAt, strokeAt + (options.strokeDecay ?? 0.012)))
		}
		cancelPercussionAutomation(bodyGain.gain, time)
		bodyGain.gain.setValueAtTime(peak * options.bodyLevel, time)
		bodyGain.gain.exponentialRampToValueAtTime(ZERO, endAt)
		return options
	}
	scrape.cancel = () => {
		sources.stop()
		const now=context.currentTime; scrapeGain.gain.cancelScheduledValues(now); scrapeGain.gain.setValueAtTime(ZERO, now); bodyGain.gain.cancelScheduledValues(now); bodyGain.gain.setValueAtTime(ZERO, now) }
	scrape.choke = (duration, at) => {
		sources.stop(Math.max(0.001, duration ?? 0.005), at)
		chokeGains(context, [scrapeGain.gain, bodyGain.gain], duration, at)
	}
	return scrape
}
