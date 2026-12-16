import { cancelPercussionAutomation } from './percussion-articulation.js'
import { createPercussionSources } from './percussion-sources.js'
import { ZERO } from '../audio-constants.js'
import {createQueue, chokeGains} from '../synthesizers'

// Hihat presets live in their own file - re-export everything for
// backwards compatibility with existing imports.
export {
	DEFAULT_OPEN_HIHAT,
	DEFAULT_CLOSED_HIHAT,
	CLOSED_HIHAT_TINY,
	CLOSED_HIHAT_808,
	CLOSED_HIHAT_909,
	CLOSED_HIHAT_606,
	CLOSED_HIHAT_505,
	CLOSED_HIHAT_CASIO_RZ1,
	CLOSED_HIHAT_KORG_DDD1,
	CLOSED_HIHAT_KORG_KR55,
	CLOSED_HIHAT_CR78,
	CLOSED_HIHAT_707,
	CLOSED_HIHAT_LINNDRUM,
	CLOSED_HIHAT_BOSS_DR55,
	CLOSED_HIHAT_OBERHEIM_DMX,
	CLOSED_HIHAT_DRUMTRAKS,
	CLOSED_HIHAT_SP1200,
	CLOSED_HIHAT_YAMAHA_RX5,
	CLOSED_HIHAT_ALESIS_HR16,
	CLOSED_HIHAT_SIMMONS_SDSV,
	CLOSED_HIHAT_TIGHT,
	CLOSED_HIHAT_METALLIC,
	CLOSED_HIHAT_LOFI,
	CLOSED_HIHAT_TRAP,
	CLOSED_HIHAT_HOUSE,
	CLOSED_HIHAT_TECHNO,
	CLOSED_HIHAT_GLASS,
	CLOSED_HIHAT_DARK,
	CLOSED_HIHAT_CHATTERY,
	OPEN_HIHAT_TINY,
	OPEN_HIHAT_SHORT,
	OPEN_HIHAT_808,
	OPEN_HIHAT_909,
	OPEN_HIHAT_606,
	OPEN_HIHAT_505,
	OPEN_HIHAT_CASIO_RZ1,
	OPEN_HIHAT_KORG_DDD1,
	OPEN_HIHAT_KORG_KR55,
	OPEN_HIHAT_CR78,
	OPEN_HIHAT_707,
	OPEN_HIHAT_LINNDRUM,
	OPEN_HIHAT_BOSS_DR55,
	OPEN_HIHAT_OBERHEIM_DMX,
	OPEN_HIHAT_DRUMTRAKS,
	OPEN_HIHAT_SP1200,
	OPEN_HIHAT_YAMAHA_RX5,
	OPEN_HIHAT_ALESIS_HR16,
	OPEN_HIHAT_SIMMONS_SDSV,
	OPEN_HIHAT_LONG,
	OPEN_HIHAT_SIZZLE,
	OPEN_HIHAT_HOUSE,
	OPEN_HIHAT_TECHNO,
	OPEN_HIHAT_TRAP,
	OPEN_HIHAT_DISTORTED,
	OPEN_HIHAT_SHIMMER,
	OPEN_HIHAT_LOFI,
	OPEN_HIHAT_DARK,
	OPEN_HIHAT_CRASH,
	OPEN_HIHAT_CRASH_WARM,
	OPEN_HIHAT_CRASH_THIN,
	OPEN_HIHAT_CRASH_DARK,
	OPEN_HIHAT_CRASH_SUSPENDED,
	OPEN_HIHAT_RIDE,
	OPEN_HIHAT_SPLASH,
	OPEN_HIHAT_CHINA,
	PRESET_HIHATS,
	PRESET_HIHATS_CLOSED,
	PRESET_HIHATS_OPEN,
	getRandomHihatPreset,
	getRandomClosedHihatPreset,
	getRandomOpenHihatPreset,
	getHihatPair,
	getHihatPresets,
} from './hihat-presets.js'

import { DEFAULT_CLOSED_HIHAT } from './hihat-presets.js'
import { getVelocityEnvelopeLevels, getVelocityTone } from './percussion-envelope.js'
import { getPercussionNoiseBuffer } from './percussion-noise.js'
import { createCymbal } from './cymbal.js'

/**
 * 
 * Create an instance of the hi-hat instrument
 * @returns {Function} trigger start method
 */
const MAX_NOISE_VOICES = 4

const createLiveHihat = (audioContext, output) => {

	const noiseVoices = []
    const gainNode = audioContext.createGain()
	gainNode.gain.value = ZERO
    const {ratios, fundamental, bandpass, highpass, type} = DEFAULT_CLOSED_HIHAT

    const bandpassFilter = audioContext.createBiquadFilter()
    bandpassFilter.type = "bandpass"
    bandpassFilter.frequency.value = bandpass

    const highpassFilter = audioContext.createBiquadFilter()
    highpassFilter.type = "highpass"
    highpassFilter.frequency.value = highpass

	const lowpassFilter = audioContext.createBiquadFilter()
	lowpassFilter.type = "lowpass"
	lowpassFilter.frequency.value = DEFAULT_CLOSED_HIHAT.lowpass
	lowpassFilter.Q.value = 0.45

	// Metallic oscillators sum strongly; retain presence without allowing dense
	// rolls to multiply into a clipped burst at the percussion bus.
	const SATURATE = 1.35
	const createNoiseVoice = () => {
		const highpass = audioContext.createBiquadFilter()
		const lowpass = audioContext.createBiquadFilter()
		const gain = audioContext.createGain()
		highpass.type = 'highpass'
		lowpass.type = 'lowpass'
		lowpass.Q.value = 0.35
		highpass.connect(lowpass)
		lowpass.connect(gain)
		gain.connect(output)
		const voice = { highpass, lowpass, gain, source:null, availableAt:0 }
		noiseVoices.push(voice)
		return voice
	}
	const reserveNoiseVoice = time => {
		const available = noiseVoices.find(voice => voice.availableAt <= time)
		if (available) return available
		if (noiseVoices.length < MAX_NOISE_VOICES) return createNoiseVoice()
		const oldest = noiseVoices.reduce((first, voice) => voice.availableAt < first.availableAt ? voice : first)
		oldest.source?.stop?.(time)
		return oldest
	}

    let oscillators = ratios.map((ratio) => {
        const oscillator = audioContext.createOscillator()
        oscillator.type = type
		oscillator.frequency.value = fundamental * ratio
		oscillator.connect(bandpassFilter)
		// oscillator.start(audioContext.currentTime)
		// console.info("Oscillator",oscillator.frequency.value,{oscillator, bandpassFilter})
		return oscillator
    })

	bandpassFilter.connect(highpassFilter)
	highpassFilter.connect(lowpassFilter)
	lowpassFilter.connect(gainNode)
	gainNode.connect(output)
	
	const sources = createPercussionSources(audioContext, oscillators, oscillators.map(() => [bandpassFilter]))

	const hihat = ( options=DEFAULT_CLOSED_HIHAT )=>{

		options = Object.assign({},DEFAULT_CLOSED_HIHAT,options)
		const brightness = getVelocityTone(options)
		const safeFrequency = value => Math.min(audioContext.sampleRate * 0.45, Math.max(20, value * brightness))

		const requestedTime = Number(options.triggerAt)
		const time = Number.isFinite(requestedTime) && requestedTime > 0
			? Math.max(audioContext.currentTime, requestedTime)
			: audioContext.currentTime + ZERO

		oscillators = sources.start(time, time + options.length)
		
		cancelPercussionAutomation(bandpassFilter.frequency, time)
		bandpassFilter.frequency.setValueAtTime(safeFrequency(options.bandpass), time)
		cancelPercussionAutomation(bandpassFilter.Q, time)
		bandpassFilter.Q.setValueAtTime(options.bandpassQ, time)

		// high pass filter
		cancelPercussionAutomation(highpassFilter.frequency, time)
		highpassFilter.frequency.setValueAtTime(safeFrequency(options.highpass), time)

		// Remove the brittle top octave while retaining the metallic band.
		const safeLowpass = safeFrequency(options.lowpass)
		cancelPercussionAutomation(lowpassFilter.frequency, time)
		lowpassFilter.frequency.setValueAtTime(safeLowpass, time)
		if (options.lowpassEnd) lowpassFilter.frequency.exponentialRampToValueAtTime(safeFrequency(options.lowpassEnd), time + options.length)
	
		// clear anything from previous plays
		oscillators.forEach((oscillator, i) => {
			const ratio = options.ratios[i] ?? DEFAULT_CLOSED_HIHAT.ratios[i]
			oscillator.type = options.type
			cancelPercussionAutomation(oscillator.frequency, time)
			oscillator.frequency.setValueAtTime(options.fundamental * ratio, time)
		})
			// console.info("hat", {isRunning, options, time, oscillators})
	
		// set new ADSR envelopes
		const levels = getVelocityEnvelopeLevels(options, SATURATE * options.metallicGain)
		cancelPercussionAutomation(gainNode.gain, time)
		gainNode.gain.setValueAtTime( ZERO, time)
		const endAt = time + options.length
		const attackAt = Math.min(endAt, time + options.attack)
		const decayAt = Math.min(endAt, attackAt + options.decay)
		const releaseAt = Math.max(decayAt, endAt - options.release)
		gainNode.gain.exponentialRampToValueAtTime(Math.max(ZERO, levels.peak), attackAt)
		gainNode.gain.linearRampToValueAtTime(levels.sustain, decayAt)
		gainNode.gain.linearRampToValueAtTime(levels.sustain, releaseAt)
		gainNode.gain.linearRampToValueAtTime( ZERO, time + options.length)

		if (options.noiseGain > 0) {
			const noiseVoice = reserveNoiseVoice(time)
			const noise = audioContext.createBufferSource()
			const noiseHighpass = noiseVoice.highpass
			const noiseLowpass = noiseVoice.lowpass
			const noiseGain = noiseVoice.gain
			const noisePeak = options.velocity * options.noiseGain
			const noiseSustain = noisePeak * options.sustain
			const noiseAttackEnd = time + options.noiseAttack
			const noiseDecayEnd = Math.min(time + options.length - options.release, noiseAttackEnd + options.noiseDecay)

			noise.buffer = getPercussionNoiseBuffer(audioContext)
			noise.loop = true
			noiseHighpass.frequency.setValueAtTime(safeFrequency(options.noiseHighpass), time)
			noiseLowpass.frequency.setValueAtTime(
				safeFrequency(options.noiseLowpass), time
			)
			cancelPercussionAutomation(noiseGain.gain, time)
			noiseGain.gain.setValueAtTime(ZERO, time)
			noiseGain.gain.linearRampToValueAtTime(noisePeak, noiseAttackEnd)
			noiseGain.gain.linearRampToValueAtTime(noiseSustain, noiseDecayEnd)
			noiseGain.gain.linearRampToValueAtTime(ZERO, time + options.length)

			noise.connect(noiseHighpass)
			noise.start(time, Math.random() * 4)
			noise.stop?.(time + options.length)
			noise.onended = () => noise.disconnect?.()
			noiseVoice.source = noise
			noiseVoice.availableAt = time + options.length
		}

		return options
	}
	hihat.cancel = () => {
		sources.stop()
		const now = audioContext.currentTime
		gainNode.gain.cancelScheduledValues(now)
		gainNode.gain.setValueAtTime(ZERO, now)
		for (const voice of noiseVoices) {
			voice.gain.gain.cancelScheduledValues(now)
			voice.gain.gain.setValueAtTime(ZERO, now)
		}
	}
	hihat.choke = (duration, chokeAt) => {
		sources.stop(Math.max(0.001, duration ?? 0.005), chokeAt)
		chokeGains(audioContext, [gainNode.gain, ...noiseVoices.map(voice => voice.gain.gain)], duration, chokeAt)
	}
	return hihat
}

// Cymbal-only instruments never allocate or run the six live hat oscillators.
export const createHihat = (audioContext, output) => {
	let liveHihat
	const cymbal = createCymbal(audioContext, output)
	const hihat = (hitOptions=DEFAULT_CLOSED_HIHAT) => {
		const options = { ...DEFAULT_CLOSED_HIHAT, ...hitOptions }
		if (options.cymbal) {
			const result = cymbal(options)
			if (result !== false) return result
		}
		liveHihat ??= createLiveHihat(audioContext, output)
		return liveHihat(options)
	}
	hihat.prepare = options => {
		if (options.cymbal) cymbal.prepare({ ...DEFAULT_CLOSED_HIHAT, ...options })
	}
	hihat.cancel = () => {
		liveHihat?.cancel()
		cymbal.cancel()
	}
	hihat.choke = (duration, chokeAt) => {
		liveHihat?.choke(duration, chokeAt)
		cymbal.choke(duration, chokeAt)
	}
	return hihat
}

export const createHihats = (audioContext, output , quantity=3) => createQueue(audioContext, output , createHihat, quantity)
