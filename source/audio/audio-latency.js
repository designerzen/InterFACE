// The audioLatency option trades delay for stability. A larger output buffer
// gives the audio thread more slack when the camera, tracking and visuals
// compete for the CPU, at the cost of a slightly later sound.
export const AUDIO_LATENCY_NAMES = ['interactive', 'balanced', 'playback']
export const DEFAULT_AUDIO_LATENCY = 'playback'
// 'stable' asks for more headroom than 'playback' on slow machines
export const AUDIO_LATENCY_STABLE_SECONDS = 0.1

/**
 * Turn the audioLatency option into an AudioContext latencyHint
 * @param {String|Number} value a latency name, 'stable', or seconds
 * @returns {String|Number} latencyHint
 */
export const resolveAudioLatencyHint = value => {
	if (AUDIO_LATENCY_NAMES.includes(value)) return value
	if (value === 'stable') return AUDIO_LATENCY_STABLE_SECONDS
	const seconds = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
	if (value !== '' && Number.isFinite(seconds) && seconds > 0) return Math.min(0.5, Math.max(0.005, seconds))
	return DEFAULT_AUDIO_LATENCY
}
