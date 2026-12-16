import { cancelPercussionAutomation, partialDecay, percussionFrequency } from './percussion-articulation.js'
import { createPercussionSources } from './percussion-sources.js'
import { ZERO } from '../audio-constants.js'
import {createQueue, chokeGains} from '../synthesizers'

// Clack presets live in their own file - re-export for backwards compat
export {
	DEFAULT_CLACK_OPTIONS,
	PRESET_TICK_CLACK,
	PRESET_METRONOME_CLACK,
	PRESET_HARD_CLACK,
	PRESET_SOFT_CLACK,
	PRESET_TIGHT_CLACK,
	PRESET_WIDE_CLACK,
	PRESET_RIM_CLACK,
	PRESET_STICK_CLACK,
	PRESET_CROSS_STICK,
	PRESET_CLAVE_CLACK,
	PRESET_WOODBLOCK_CLACK,
	PRESET_CASTANET_CLACK,
	PRESET_SIDE_STICK,
	PRESET_LOFI_CLACK,
	PRESET_DISTORTED_CLACK,
	PRESET_LOW_CLACK,
	PRESET_HIGH_CLACK,
	PRESET_PERC_CLACK,
	PRESET_GLITCH_CLACK,
	PRESET_CLACKS,
	getRandomClackPreset,
	getClackPresets,
} from './clack-presets.js'

import { DEFAULT_CLACK_OPTIONS, getClackOutputLevel } from './clack-presets.js'

/**
 * Create an instance of the clack instrument
 * @returns {Function} trigger start method
 */
export const createClack = (audioContext, output ) => {

	const gainNode = audioContext.createGain()
 
    const bandpass = audioContext.createBiquadFilter()
    bandpass.type = "bandpass"
    bandpass.frequency.value = DEFAULT_CLACK_OPTIONS.bandpass
    bandpass.Q.value = DEFAULT_CLACK_OPTIONS.bandpassQ

    const highpass = audioContext.createBiquadFilter()
    highpass.type = "highpass"
    highpass.frequency.value = DEFAULT_CLACK_OPTIONS.highpass

	const fundamental = 1
    const baseRatios = DEFAULT_CLACK_OPTIONS.ratios

    const partialGains = baseRatios.map(() => audioContext.createGain())
    let oscillators = baseRatios.map((ratio, index) => {
        const oscillator = audioContext.createOscillator()
        oscillator.type = "triangle"
		oscillator.frequency.value = fundamental * ratio
		oscillator.connect(partialGains[index])
		partialGains[index].connect(bandpass)
		return oscillator
    })

	bandpass.connect(highpass)
    highpass.connect(gainNode)
	gainNode.connect(output)
	
	const sources = createPercussionSources(audioContext, oscillators, partialGains.map(gain => [gain]))

	const clack = ( options=DEFAULT_CLACK_OPTIONS)=>{
		
		options = Object.assign({},DEFAULT_CLACK_OPTIONS,options)
	
		const requestedTime = Number(options.triggerAt)
		const time = Number.isFinite(requestedTime) && requestedTime > 0
			? Math.max(requestedTime, audioContext.currentTime)
			: audioContext.currentTime + ZERO
			
		oscillators = sources.start(time, time + options.length)
		cancelPercussionAutomation(gainNode.gain, time)
		gainNode.gain.setValueAtTime(getClackOutputLevel(options), time)
		// honour bandpass / highpass tweaks if present
		if (options.bandpass !== undefined) bandpass.frequency.setValueAtTime(percussionFrequency(audioContext, options.bandpass), time)
		if (options.bandpassQ !== undefined) bandpass.Q.value = options.bandpassQ
		if (options.highpass !== undefined) highpass.frequency.setValueAtTime(percussionFrequency(audioContext, options.highpass), time)

		// Set each resonance independently; the master envelope was reset above.
		const ratios = options.ratios || baseRatios
		oscillators.forEach( (oscillator,i) =>{ 
			const ratio = ratios[i] !== undefined ? ratios[i] : baseRatios[i]
			cancelPercussionAutomation(oscillator.frequency, time) 
			oscillator.type = options.waveform ?? 'triangle'
			oscillator.frequency.setValueAtTime(percussionFrequency(audioContext, (options.octave || 1) * ratio), time)
			const gain = partialGains[i].gain
			cancelPercussionAutomation(gain, time)
			gain.setValueAtTime(Math.max(ZERO, options.partialLevels?.[i] ?? 1), time)
			if (options.partialDecayRatios) gain.exponentialRampToValueAtTime(ZERO, time + options.length * partialDecay(options, i))
		})
		
		// Let the modes provide their own decay instead of damping them twice.
		if (options.partialDecayRatios) gainNode.gain.setValueAtTime(getClackOutputLevel(options), Math.max(time, time + options.length - 0.003))
		gainNode.gain.exponentialRampToValueAtTime(ZERO, time + options.length)

		return options
	}
	clack.cancel = () => {
		sources.stop()
		const now = audioContext.currentTime
		gainNode.gain.cancelScheduledValues(now)
		gainNode.gain.setValueAtTime(ZERO, now)
	}
	clack.choke = (duration, chokeAt) => {
		sources.stop(Math.max(0.001, duration ?? 0.005), chokeAt)
		chokeGains(audioContext, [gainNode.gain], duration, chokeAt)
	}
	return clack
}

export const createClacks = (audioContext, output , quantity=2) => createQueue(audioContext, output, createClack, quantity)
