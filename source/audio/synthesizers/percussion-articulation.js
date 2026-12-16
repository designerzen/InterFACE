// Lightweight perceptual approximations, not numerical circuit simulations.
// Membrane tension / pitch relaxation: Marogna, Avanzini & Bank, DAFx 2010:
// https://home.mit.bme.hu/~bank/publist/dafx10drum.pdf
// Separate excitation and resonance: Werner, Abel & Smith, DAFx 2014:
// https://pureadmin.qub.ac.uk/ws/portalfiles/portal/124500900/dafx14_kurt_james_werner_a_physically_informed_ci.pdf
import { ZERO } from '../audio-constants.js'

export const percussionFrequency = (context, value) => Math.min((context.sampleRate || 48000) * 0.45, Math.max(20, value))

export const partialDecay = (options, index, fallback=1) =>
	Math.min(1, Math.max(0.03, Number(options.partialDecayRatios?.[index] ?? fallback)))

// Hold the active decay curve up to `time` instead of deleting it: lookahead
// scheduling cancels future events while the previous strike is still ringing,
// and bare cancelScheduledValues snaps the gain back up to its previous peak.
export const cancelPercussionAutomation = (parameter, time) => {
	if (!parameter) return
	if (typeof parameter.cancelAndHoldAtTime === 'function') parameter.cancelAndHoldAtTime(time)
	else parameter.cancelScheduledValues(time)
}

// Detune automation gives breath/friction movement without allocating an LFO
// or keeping one running after the instrument has fallen silent.
export const schedulePercussionVibrato = (parameter, options, time, endAt) => {
	if (!parameter) return
	cancelPercussionAutomation(parameter, time)
	parameter.setValueAtTime(0, time)
	const depth = Math.min(80, Math.max(0, Number(options.vibratoDepth) || 0))
	if (!depth) return
	const rate = Math.min(14, Math.max(1, Number(options.vibratoRate) || 5))
	const start = Math.min(endAt, time + Math.max(0.01, Number(options.vibratoDelay) || 0.03))
	const step = Math.max(1 / 120, (endAt - start) / 96)
	for (let at=start; at<endAt; at+=step) {
		const onset = Math.min(1, (at - start) / 0.04)
		const release = Math.min(1, (endAt - at) / 0.02)
		parameter.linearRampToValueAtTime(depth * onset * release * Math.sin(2 * Math.PI * rate * (at - start)), at)
	}
	parameter.linearRampToValueAtTime(0, endAt)
}

export const schedulePercussionNoise = (parameter, peak, time, endAt, attack=0.001) => {
	cancelPercussionAutomation(parameter, time)
	parameter.setValueAtTime(ZERO, time)
	const attackAt = Math.min(endAt, time + Math.max(0.0002, attack))
	parameter.exponentialRampToValueAtTime(Math.max(ZERO, peak), attackAt)
	parameter.exponentialRampToValueAtTime(ZERO, endAt)
}
