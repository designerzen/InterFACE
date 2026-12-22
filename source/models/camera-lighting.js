// Deliberately independent of the shareable application state and URL.
export const LIGHTING_KEY = 'photosynth.camera-lighting.v1'
export const neutral = Object.freeze({ lightness:0, contrast:0, shadows:0, highlights:0 })
export const presets = {
	neutral,
	dim:{ lightness:15, contrast:5, shadows:65, highlights:0 },
	bright:{ lightness:-12, contrast:5, shadows:0, highlights:-65 },
	backlit:{ lightness:0, contrast:0, shadows:60, highlights:-40 }
}

export const parseLighting = text => {
	const data = JSON.parse(text)
	const keys = Object.keys(neutral)
	if (!data || Object.keys(data).length !== keys.length ||
		keys.some(key => !Number.isInteger(data[key]) || Math.abs(data[key]) > 100)) {
		throw new Error('Invalid camera lighting settings')
	}
	return data
}

export const lighting = { ...neutral }
export const tones = new Uint8Array(256)
export let adjusted = false
export let lightingVersion = 0
export const applyLighting = values => {
	Object.assign(lighting, values)
	adjusted = Object.keys(neutral).some(key => lighting[key] !== 0)
	lightingVersion++
	const { lightness, contrast, shadows, highlights } = lighting
	for (let i = 0; i < 256; i++) {
		const x = i / 255
		// Localised tone curves preserve black and white at neutral exposure.
		const curve = x + x * (1 - x) * ((1 - x) * shadows + x * highlights) / 100
		const value = (curve - .5) * (1 + contrast / 100) + .5 + lightness / 200
		tones[i] = Math.round(255 * Math.max(0, Math.min(1, value)))
	}
}
applyLighting(neutral)

export const adjustPixels = pixels => {
	if (!adjusted) return
	for (let i = 0; i < pixels.length; i += 4) {
		pixels[i] = tones[pixels[i]]
		pixels[i+1] = tones[pixels[i+1]]
		pixels[i+2] = tones[pixels[i+2]]
	}
}

export const matchLightingPreset = (values = lighting) => {
	for (const [name, preset] of Object.entries(presets)) {
		if (Object.keys(neutral).every(key => values[key] === preset[key])) return name
	}
	return null
}

/**
 * Compute real-time luminance distribution and exposure status from RGBA pixels.
 * Samples every `stride` pixels so it stays sub-millisecond inside rAF previews.
 * @param {Uint8ClampedArray} pixels
 * @param {number} [bins=24]
 * @param {number} [stride=4]
 */
export const analyseLuminance = (pixels, bins = 24, stride = 4) => {
	const histogram = new Uint32Array(bins)
	const step = Math.max(1, stride) * 4
	let samples = 0
	let sum = 0
	let dark = 0
	let bright = 0
	let min = 255
	let max = 0
	for (let i = 0; i < pixels.length; i += step) {
		// Fast Rec.709 integer approximation (0..255)
		const lum = (pixels[i] * 54 + pixels[i + 1] * 183 + pixels[i + 2] * 19) >> 8
		const bin = Math.min(bins - 1, (lum * bins) >> 8)
		histogram[bin]++
		sum += lum
		if (lum <= 16) dark++
		if (lum >= 240) bright++
		if (lum < min) min = lum
		if (lum > max) max = lum
		samples++
	}
	if (!samples) {
		return { histogram, maxBin: 0, mean: 0, darkRatio: 0, brightRatio: 0, range: 0, state: 'idle', label: 'Waiting for camera' }
	}
	let maxBin = 0
	for (let i = 0; i < bins; i++) if (histogram[i] > maxBin) maxBin = histogram[i]
	const mean = Math.round((sum / samples / 255) * 100)
	const darkRatio = dark / samples
	const brightRatio = bright / samples
	const range = max - min
	let state = 'good'
	let label = 'Balanced exposure'
	if (darkRatio > 0.22 && brightRatio > 0.16) {
		state = 'warn'
		label = 'High glare and deep shadows — try Backlit'
	} else if (mean < 28 || darkRatio > 0.35) {
		state = 'warn'
		label = 'Dark image — raise Shadows or Lightness'
	} else if (mean > 78 || brightRatio > 0.22) {
		state = 'warn'
		label = 'Very bright — lower Highlights or Lightness'
	} else if (range < 90) {
		state = 'caution'
		label = 'Flat image — raise Contrast'
	}
	return { histogram, maxBin, mean, darkRatio, brightRatio, range, state, label }
}
