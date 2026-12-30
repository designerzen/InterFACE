// Standard MIDI Clock is 24 pulses per quarter note (PPQN).
export const MIDI_PPQN = 24

const MIN_BPM = 20
const MAX_BPM = 300
// Weighs roughly the last two beats: steady against jitter, still quick to follow
const TRACKING_PULSES = 48
const RECENT_INTERVALS = 6
const TEMPO_JUMP = 0.06
const TEMPO_AGREEMENT = 0.03
// The clock can set the tempo after this many pulses, and is steady enough to
// show to people after the second
const SETTLED_PULSES = 4
const STEADY_PULSES = 8

const median = values => {
	const sorted = [...values].sort((a, b) => a - b)
	const middle = sorted.length >> 1
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * Follows a stream of clock pulses, estimating where each one really belongs and
 * how far apart they are. Every pulse fits a straight line through the ones
 * before it, so a pulse that turns up late moves the beat very little.
 */
export const createMIDIPulseTracker = () => {
	let count = 0, period = 0, pulseAt = 0, lastAt = 0, strayPulses = 0
	let intervals = []

	const reset = () => {
		count = 0
		period = 0
		pulseAt = 0
		lastAt = 0
		strayPulses = 0
		intervals = []
	}

	// Several even intervals at a new speed are a tempo change. Uneven ones are
	// late deliveries, whose average still matches the real tempo.
	const findTempoJump = () => {
		if (intervals.length < RECENT_INTERVALS) return null
		const mean = intervals.reduce((sum, value) => sum + value, 0) / intervals.length
		const agrees = Math.abs(median(intervals) - mean) <= mean * TEMPO_AGREEMENT
		return agrees && Math.abs(mean - period) > period * TEMPO_JUMP ? mean : null
	}

	return {
		reset,
		/** @param {Number} at when the pulse arrived, in milliseconds */
		track(at) {
			count++
			if (count === 1) {
				pulseAt = lastAt = at
				return
			}
			intervals.push(at - lastAt)
			if (intervals.length > RECENT_INTERVALS) intervals.shift()
			lastAt = at

			const expectedAt = pulseAt + period
			const error = at - expectedAt
			const weight = Math.min(count, TRACKING_PULSES)
			// Growing least-squares gains, held once the window is full
			const phaseGain = 2 * (2 * weight - 1) / (weight * (weight + 1))
			const periodGain = 6 / (weight * (weight + 1))
			const limit = count > SETTLED_PULSES ? period : Infinity
			const correction = Math.max(-limit, Math.min(limit, error))
			strayPulses = count > SETTLED_PULSES && Math.abs(error) > period ? strayPulses + 1 : 0
			pulseAt = expectedAt + phaseGain * correction
			period += periodGain * correction

			const jumpedTo = count > RECENT_INTERVALS ? findTempoJump() : null
			if (jumpedTo) {
				period = jumpedTo
				pulseAt = at
				count = RECENT_INTERVALS
				strayPulses = 0
			} else if (strayPulses >= RECENT_INTERVALS) {
				// Same tempo from a new place, such as after a pause in the pulses
				pulseAt = at
				strayPulses = 0
			}
		},
		/** Where the latest pulse belongs, in milliseconds */
		get pulseAt() { return pulseAt },
		get isSettled() { return count >= SETTLED_PULSES },
		get isSteady() { return count >= STEADY_PULSES },
		get bpm() {
			if (count < SETTLED_PULSES || !(period > 0)) return null
			return Math.max(MIN_BPM, Math.min(MAX_BPM, 60000 / (period * MIDI_PPQN)))
		},
	}
}
