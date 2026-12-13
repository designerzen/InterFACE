// Keep numbers only: retaining predictions or DOM nodes here would distort a
// long-session memory investigation. Heap readings are Chromium-only and are
// evidence of a change, not proof that garbage collection caused a stall.
export const createFrameStallMonitor = ({
	now = () => performance.now(),
	heap = () => performance.memory?.usedJSHeapSize ?? null,
	visible = () => document.visibilityState !== 'hidden',
	onStall = sample => console.warn('PhotoSYNTH frame stall', sample),
	// Optional watchdog for visible displays. Never count recovery ticks as paints.
	onGap = null,
	thresholdMs = 500,
	capacity = 32,
} = {}) => {
	const stalls = []
	const graceMs = 150
	let timer = null, due = 0, controlTicks = 0, maxTimerLagMs = 0
	let lastWarning = -Infinity
	const arm = delay => {
		due = now() + delay
		timer = setTimeout(check, delay)
	}
	const check = () => {
		timer = null
		if (lastFrameAt === null || !visible()) return
		const at = now()
		maxTimerLagMs = Math.max(maxTimerLagMs, at - due)
		const remaining = graceMs - (at - lastFrameAt)
		if (remaining > 0) {
			arm(remaining)
			return
		}
		// A paused or destroyed display disarms until its next real frame.
		if (onGap() === false) return
		controlTicks++
		if (lastFrameAt !== null) arm(1000 / 30)
	}
	let lastFrameAt = null, lastCameraTime = null, lastHeapAt = -Infinity
	let heapBytes = null, inferenceMs = 0, renderMs = 0
	return {
		get stalls() { return stalls.map(sample => ({ ...sample })) },
		reset() {
			clearTimeout(timer)
			timer = lastFrameAt = lastCameraTime = null
			controlTicks = maxTimerLagMs = 0
			lastWarning = -Infinity
		},
		phase(name, duration) {
			if (name === 'inference') inferenceMs = duration
			if (name === 'render') renderMs = duration
		},
		beginFrame(cameraTime) {
			const at = now()
			if (!visible()) {
				this.reset()
				return
			}
			const gapMs = lastFrameAt === null ? 0 : at - lastFrameAt
			if (gapMs >= thresholdMs) {
				const currentHeap = heap()
				if (timer !== null) maxTimerLagMs = Math.max(maxTimerLagMs, at - due)
				const sample = {
					at, gapMs, inferenceMs, renderMs, controlTicks, maxTimerLagMs,
					cameraAdvanced:cameraTime !== lastCameraTime,
					heapBeforeBytes:heapBytes, heapAfterBytes:currentHeap,
				}
				if (stalls.length >= capacity) stalls.shift()
				stalls.push(sample)
				// Keep every sample in history without flooding an open console.
				if (at - lastWarning >= 5000) {
					lastWarning = at
					onStall({ ...sample })
				}
			}
			if (at - lastHeapAt >= 1000) {
				heapBytes = heap()
				lastHeapAt = at
			}
			controlTicks = maxTimerLagMs = 0
			lastFrameAt = at
			if (onGap && timer === null) arm(graceMs)
			lastCameraTime = cameraTime
			inferenceMs = renderMs = 0
		},
	}
}
