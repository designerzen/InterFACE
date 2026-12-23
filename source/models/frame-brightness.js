const SAMPLE_SIZE = 16
const SAMPLE_INTERVAL_MS = 2000

/** Average luminance (0-255) of a video frame every couple of seconds, otherwise undefined. */
export const createBrightnessSampler = () => {
	let context
	let sampledAt = -Infinity
	return (frame, now = performance.now()) => {
		if (now - sampledAt < SAMPLE_INTERVAL_MS) return undefined
		sampledAt = now
		try {
			context ??= new OffscreenCanvas(SAMPLE_SIZE, SAMPLE_SIZE).getContext('2d', { willReadFrequently: true })
			context.drawImage(frame, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
			const { data } = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
			let sum = 0
			for (let i = 0; i < data.length; i += 4) sum += data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722
			return sum / (data.length / 4)
		} catch {
			return undefined
		}
	}
}
