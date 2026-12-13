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
export const applyLighting = values => {
	Object.assign(lighting, values)
	adjusted = Object.keys(neutral).some(key => lighting[key] !== 0)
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
