// How long after our last pulse one could still be on its way back
const ECHO_WINDOW_MS = 300
// How much the delay of a returning pulse can vary, Bluetooth being the worst
const MAX_ECHO_DELAY_MS = 50
const COMPARED_PULSES = 24
const COMPARISON_LIFETIME_MS = 30000
const REMEMBERED_PULSES = 128

/**
 * Tells our own clock coming back, through a device that repeats it or a virtual
 * cable, from a clock that a device keeps itself. Port names cannot settle it: a
 * device can do either, and an echo can return through another port.
 *
 * An echo has one pulse for every one we send. A separate clock gains or loses
 * pulses against ours, and keeps doing so, unless both run at the same tempo.
 */
export const createMIDIClockEchoDetector = () => {
	let sent = [], sentCount = 0
	const sources = new Map()
	const echoes = new Set()

	const getLastSentAt = () => sent.length ? sent[sent.length - 1] : -Infinity
	const wasSendingAt = at => at - getLastSentAt() <= ECHO_WINDOW_MS

	const countSentBy = at => {
		let later = 0
		while (later < sent.length && sent[sent.length - 1 - later] > at) later++
		return sentCount - later
	}

	// More pulses than can be on their way back at once
	const getTolerance = () => {
		const period = (getLastSentAt() - sent[0]) / Math.max(1, sent.length - 1)
		return 2 + Math.ceil(MAX_ECHO_DELAY_MS / Math.max(8, period))
	}

	const forget = source => {
		sources.delete(source)
		echoes.delete(source)
	}

	return {
		wasSendingAt,
		forget,
		reset() {
			sent = []
			sources.clear()
			echoes.clear()
		},
		/** @param {Number} at when a pulse was sent, in milliseconds */
		recordSent(at) {
			if (!wasSendingAt(at)) {
				sent = []
				for (const [source, { isIndependent }] of sources) if (!isIndependent) sources.delete(source)
			}
			sent.push(at)
			sentCount++
			if (sent.length > REMEMBERED_PULSES) sent.shift()
		},
		/** The source has its own clock, unless it was already caught repeating ours */
		trust(source) {
			if (!echoes.has(source)) sources.set(source, { isIndependent: true })
		},
		/** The source went quiet when we did */
		markEcho(source) {
			forget(source)
			echoes.add(source)
		},
		/** Take in a pulse from a source, and say whether it could still be ours */
		isEcho(source, at) {
			if (!wasSendingAt(at)) {
				forget(source)
				return false
			}
			if (echoes.has(source)) return true
			let state = sources.get(source)
			if (!state) {
				state = { isIndependent: false, received: 0, lead: -Infinity, comparedLead: null, comparedAt: 0, drift: 0 }
				sources.set(source, state)
			}
			if (state.isIndependent) return false

			// Pulses still on their way only ever lower the lead, so keep the highest
			state.received++
			state.lead = Math.max(state.lead, state.received - countSentBy(at))
			if (state.received % COMPARED_PULSES) return true
			const { lead } = state
			state.lead = -Infinity
			const change = lead - state.comparedLead
			const isStale = state.comparedLead === null || at - state.comparedAt > COMPARISON_LIFETIME_MS
			if (!isStale && Math.abs(change) < getTolerance()) return true
			// Echoes that were held up fall behind too, but then they catch up again
			state.isIndependent = !isStale && state.drift === Math.sign(change)
			state.drift = isStale ? 0 : Math.sign(change)
			state.comparedLead = lead
			state.comparedAt = at
			return !state.isIndependent
		},
	}
}
