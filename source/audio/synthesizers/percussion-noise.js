// White noise is generated once per audio context and shared by every voice,
// rather than per hit or per voice instance.
const createNoiseCache = seconds => {
	const buffers = new WeakMap()
	return audioContext => {
		let buffer = buffers.get(audioContext)
		if (buffer) return buffer
		buffer = audioContext.createBuffer(1, Math.ceil(audioContext.sampleRate * seconds), audioContext.sampleRate)
		const data = buffer.getChannelData(0)
		for (let index=0; index<data.length; index++) data[index] = Math.random() * 2 - 1
		buffers.set(audioContext, buffer)
		return buffer
	}
}

// A four-second source avoids audible short-loop repetition
export const getPercussionNoiseBuffer = createNoiseCache(4)

// One second is enough for short bursts and heavily filtered breath noise
export const getShortNoiseBuffer = createNoiseCache(1)
