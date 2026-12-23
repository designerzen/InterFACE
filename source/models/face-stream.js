// Tracks camera frames as they reach the worker, without waiting for the page
// to ask for each one. The page may be busy, so a result is only sent once the
// last one has been read, and a newer result replaces one still waiting.
const REFRESH_TOLERANCE_MS = 4
// Nobody is reading the results: the tab is hidden, or the page has stopped
const PAUSE_AFTER_MS = 1000
// Too old to play by the time the page is reading again
const STALE_AFTER_MS = 150

export const epochNow = () => performance.timeOrigin + performance.now()

/**
 * @param {Object} config
 * @param {Function} config.track async frame => ({ message, transfer }) or null when nothing new
 * @param {Function} config.send (message, transfer) => void
 * @param {Function} config.recycle called with the message of a result that was never sent
 */
export const createFrameStream = ({ id, readable, mediaTime = 0, interval = 0, track, send, recycle, now = epochNow }) => {
	const reader = readable.getReader()
	let stopped = false
	let latest = null
	let busy = false
	let timer = null
	let startedAt = -Infinity
	let unread = null
	let held = null
	let firstTimestamp = null

	const stop = () => {
		if (stopped) return
		stopped = true
		clearTimeout(timer)
		latest?.close()
		latest = held = null
		reader.cancel().catch(() => {})
	}

	const post = result => {
		result.message.postedAt = unread = now()
		send(result.message, result.transfer)
	}

	const deliver = result => {
		if (unread === null) return post(result)
		if (held) recycle?.(held.message)
		held = { ...result, at: now() }
	}

	const next = async () => {
		if (stopped || busy || !latest || timer !== null) return
		if (unread !== null && now() - unread > PAUSE_AFTER_MS) return
		const wait = startedAt + interval - REFRESH_TOLERANCE_MS - now()
		if (wait > 0) {
			// Keep the frame, or a newer one, until it is due
			timer = setTimeout(() => { timer = null; void next() }, wait)
			return
		}
		const frame = latest
		latest = null
		busy = true
		startedAt = now()
		try {
			const result = await track(frame)
			if (result && !stopped) deliver(result)
		} catch (error) {
			if (!stopped) deliver({ message: { stream: id, error: String(error?.message || error) }, transfer: [] })
		} finally {
			frame.close()
			busy = false
			void next()
		}
	}

	const pump = async () => {
		try {
			while (!stopped) {
				const { value: frame, done } = await reader.read()
				if (done) break
				if (stopped) { frame.close(); break }
				// Phones can deliver sideways frames, which only the video element turns upright
				if (frame.rotation) {
					frame.close()
					break
				}
				firstTimestamp ??= frame.timestamp
				// Same clock as video.currentTime, so gestures timed in seconds carry on
				frame.currentTime = mediaTime + (frame.timestamp - firstTimestamp) / 1e6
				latest?.close()
				latest = frame
				void next()
			}
		} catch {
			// The camera went away
		}
		if (!stopped) {
			stop()
			send({ stream: id, ended: true }, [])
		}
	}
	void pump()

	return {
		id,
		stop,
		setInterval(ms) { interval = ms },
		/** The page has read the last result. */
		read() {
			unread = null
			const waiting = held
			held = null
			if (waiting && now() - waiting.at <= STALE_AFTER_MS) post(waiting)
			else if (waiting) recycle?.(waiting.message)
			void next()
		}
	}
}
