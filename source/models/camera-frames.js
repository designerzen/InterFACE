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
