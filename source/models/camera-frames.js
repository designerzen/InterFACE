// Each callback marks the latest frame available. A busy engine never queues camera frames.
export const watchCamera = video => {
	if (!video?.requestVideoFrameCallback) return () => true
	let pending = true
	let delivered = 0
	let lastStream = video.srcObject
	const advance = () => {
		pending = true
		video.requestVideoFrameCallback(advance)
	}
	video.requestVideoFrameCallback(advance)
	return () => {
		const now = performance.now()
		if (!pending && lastStream === video.srcObject && now - delivered < 250) return false
		// A stalled callback (e.g. a backgrounded preview) may still have video.
		pending = false
		lastStream = video.srcObject
		delivered = now
		return true
	}
}

const IDLE_AFTER_MS = 5000
// Display refreshes land a little early or late
const REFRESH_TOLERANCE_MS = 4

/** Shortest time between two tracked camera frames, in milliseconds. */
export const getTrackingInterval = ({ qualityLevel = 0, players = 0, idleMs = 0 }) => {
	// Nobody in view: look for a player ten times a second
	if (players === 0 && idleMs >= IDLE_AFTER_MS) return 100
	// Sustained frame drops or audio underruns: leave headroom to recover
	if (qualityLevel >= 2) return 50
	// A 60fps camera is too much for several faces or a machine that is struggling
	if (qualityLevel === 1 || players > 1) return 33
	return 0
}

// The interval is checked first: asking for the camera frame uses it up, and a
// frame that arrives early should be tracked a refresh later, not thrown away.
export const createTrackingGate = () => {
	let last = -Infinity
	return (now, interval, takeFrame) => {
		if (now - last < interval - REFRESH_TOLERANCE_MS || !takeFrame()) return false
		last = now
		return true
	}
}
