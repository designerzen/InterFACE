import {
	sampleAmplitude,
	sampleVisualiserAudio as sampleAudiobusVisualiserAudio,
} from "audiobus/visualisation/AudioAnalysis.ts"

export { sampleAmplitude }

export let bufferLength
export let dataArray
export let timeDataArray

// The returned frame and its buffers are borrowed until the next sample.
export const sampleVisualiserAudio = (analyser, mode, recording = false) => {
	const frame = sampleAudiobusVisualiserAudio(analyser, mode, recording)
	if (frame.frequency) {
		dataArray = frame.frequency
		bufferLength = frame.length
	}
	if (frame.time) {
		timeDataArray = frame.time
	}
	return frame
}

/**
 * For bars graphs
 * update the frequency analyser and fetch EQ data in the Frequency Domain
 * fftSize *must* be a power of 2 number
 */
export const updateByteFrequencyData = (analyser, fftSize = 256) => {
	const frame = sampleAudiobusVisualiserAudio(analyser, { frequency: true, fftSize })
	dataArray = frame.frequency
	bufferLength = frame.length
	return dataArray
}

/**
 * For string based waveforms
 * update the frequency analyser and fetch EQ data in the Time Domain
 */
export const updateByteTimeDomainData = (analyser, fftSize = 2048) => {
	const frame = sampleAudiobusVisualiserAudio(analyser, { time: true, fftSize })
	timeDataArray = frame.time
	return timeDataArray
}

/**
 * Automatically Loop and update the frequency analyser and
 * fetch EQ data in the Frequency Domain
 */
export const monitor = analyser => {
	const result = requestAnimationFrame(monitor)
	analyser.getByteFrequencyData(dataArray)
	return result
}

/**
 * @param {AudioContext} audioContext
 * @param {Object} options
 */
export const setupAnalyser = (audioContext, options = {}) => {
	const analyser = audioContext.createAnalyser()
	analyser.minDecibels = -90
	analyser.maxDecibels = -10
	analyser.smoothingTimeConstant = options.smoothingTimeConstant ?? 0.8

	bufferLength = analyser.frequencyBinCount
	dataArray = new Uint8Array(bufferLength)
	return analyser
}
