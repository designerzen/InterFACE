import { DEFAULT_EYE_INSTRUMENT_GESTURE_OPTIONS } from '../settings/options.gestures.js'

const positive = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback
const resolveOptions = options => {
	const defaults = DEFAULT_EYE_INSTRUMENT_GESTURE_OPTIONS
	const resolved = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, positive(options?.[key], value)]))
	resolved.maxHoldMs = Math.max(resolved.minHoldMs, resolved.maxHoldMs)
	return resolved
}

// Freeze the clamped duration at gesture start so changing tempo cannot trigger early.
export const eyeInstrumentHoldMs = (barMs, options) => {
	const { holdBars, minHoldMs, maxHoldMs, fallbackBarMs } = resolveOptions(options)
	return Math.max(minHoldMs, Math.min(maxHoldMs, positive(barMs, fallbackBarMs) * holdBars))
}

// Only preset changes need this much certainty. Keep ordinary blinks available
// to expressions and other controls, including trackers with only boolean flags.
const clearEyeState = (closed, score) => Number.isFinite(score) &&
	(closed ? score >= 0.8 && score <= 1 : score >= 0 && score <= 0.4)

export default class EyeInstrumentGesture {
	reset() {
		this.pose = null
		this.startedAt = null
		this.openSince = null
		this.armedUntil = -Infinity
		this.frameTime = null
		this.lastSeenAt = null
	}

	constructor(options = {}) {
		this.options = resolveOptions(options)
		this.reset()
	}

	update(prediction, now, barMs, blocked = false) {
		const frameTime = prediction?.time ?? prediction?.timestamp
		if (!prediction || !Number.isFinite(now) || blocked ||
			typeof prediction.leftEyeClosed !== 'boolean' || typeof prediction.rightEyeClosed !== 'boolean' ||
			(frameTime != null && (!Number.isFinite(frameTime) || (this.frameTime != null && frameTime <= this.frameTime)))) {
			this.reset()
			return null
		}
		if (this.lastSeenAt != null && (now - this.lastSeenAt > this.options.maxTrackingGapMs || now < this.lastSeenAt)) {
			this.reset()
		}
		this.lastSeenAt = now
		this.frameTime = frameTime
		const {leftEyeClosed:left, rightEyeClosed:right, leftEyeClosedBy, rightEyeClosedBy} = prediction
		const clear = (leftEyeClosedBy === undefined && rightEyeClosedBy === undefined) ||
			(clearEyeState(left, leftEyeClosedBy) && clearEyeState(right, rightEyeClosedBy))
		if (clear && !left && !right) {
			this.pose = null
			this.openSince ??= now
			if (now - this.openSince >= this.options.openMs) {
				// Allow a short transition through partially closed eyelids.
				this.armedUntil = now + this.options.maxTrackingGapMs
			}
			return null
		}
		this.openSince = null
		if (!clear) {
			this.pose = null
			return null
		}
		const pose = left && right ? 'random' : left ? 'previous' : 'next'
		if (pose !== this.pose) {
			this.pose = null
			if (now > this.armedUntil) return null
			this.pose = pose
			this.startedAt = now
			this.duration = eyeInstrumentHoldMs(barMs, this.options)
			return null
		}
		if (now - this.startedAt < this.duration) return null
		this.reset()
		return pose
	}
}
