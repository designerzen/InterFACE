// A 60fps camera halves the wait between a movement and its sample. It also
// halves the longest exposure and doubles the tracking work, so it is only used
// in good light with GPU tracking in a worker, and is given up if the machine
// struggles. Changing rate can freeze the picture briefly, so each camera is
// raised at most once and lowered at most once.
const HIGH_RATE = 60
const NORMAL_RATE = 30
// Mean luminance, 0-255. The gap keeps a room on the edge from switching.
const BRIGHT = 70
const DIM = 45
const DIM_SAMPLES = 3
const STRAINED_MS = 10000

export const createCameraRate = ({ now = () => performance.now() } = {}) => {
	let track = null
	let state = 'new'
	let dimSamples = 0
	let strainedSince = null

	const apply = frameRate => {
		const { width, height } = track.getSettings()
		// Exact sizes: a camera that is only fast at another size stays as it is
		return track.applyConstraints({
			...track.getConstraints(),
			width: { exact: width }, height: { exact: height }, frameRate: { ideal: frameRate }
		}).catch(error => console.info('Camera kept its frame rate', error?.name ?? error))
	}

	const canRaise = () => (track.getCapabilities?.().frameRate?.max ?? 0) >= 50 &&
		(track.getSettings().frameRate ?? HIGH_RATE) < 50

	return {
		get state() { return state },
		/** Call with every tracking result. */
		update({ track: next, worker, accelerator, brightness, qualityLevel = 0 }) {
			if (next !== track) {
				track = next
				state = 'new'
				dimSamples = 0
				strainedSince = null
			}
			if (!track?.applyConstraints || track.readyState === 'ended') return
			if (state === 'new') {
				if (!Number.isFinite(brightness)) return
				if (!worker || accelerator !== 'webgpu' || brightness < BRIGHT || qualityLevel > 0) return
				state = canRaise() ? 'raised' : 'settled'
				if (state === 'raised') void apply(HIGH_RATE)
				return
			}
			if (state !== 'raised') return
			if (Number.isFinite(brightness)) dimSamples = brightness < DIM ? dimSamples + 1 : 0
			strainedSince = qualityLevel >= 2 ? strainedSince ?? now() : null
			const strained = strainedSince !== null && now() - strainedSince >= STRAINED_MS
			if (worker && dimSamples < DIM_SAMPLES && !strained) return
			state = 'settled'
			void apply(NORMAL_RATE)
		},
		/** Respect a rate picked by hand, and keep the current one through other adjustments. */
		withRate(constraints, target) {
			if (constraints.frameRate) {
				track = target
				state = 'manual'
				return constraints
			}
			if (constraints.advanced) {
				const { frameRate } = target.getConstraints?.() ?? {}
				return frameRate ? { ...constraints, frameRate } : constraints
			}
			// Back to automatic
			if (track === target) state = 'new'
			return constraints
		}
	}
}
