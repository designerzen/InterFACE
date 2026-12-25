/**
 * Lightweight on-demand appearance sampler for live face identity persistence.
 * Samples an 80x60 micro-canvas into a 46-byte Int8Array (hair, face, upper-torso
 * YCbCr histograms + 4x4 zero-mean face luminance patch) ONLY when the matcher
 * actually requests it (new face, re-entry, crossing, or ~1.5s background refresh).
 */

const CHROMA_BINS = 4
const LUMA_BINS = 2
const BAND_DIM = CHROMA_BINS * 2 + LUMA_BINS // 10
const PATCH_GRID = 4 // 16
export const COMPACT_APPEARANCE_DIM = BAND_DIM * 3 + PATCH_GRID * PATCH_GRID // 46

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v)
const floatScratch = new Float32Array(COMPACT_APPEARANCE_DIM)
const patchScratch = new Float32Array(PATCH_GRID * PATCH_GRID)

const sampleBand = (rgba, width, height, xMin, yMin, xMax, yMax, out, offset, weight) => {
	const x0 = clamp(Math.floor(xMin * width), 0, width - 1)
	const x1 = clamp(Math.ceil(xMax * width), x0 + 1, width)
	const y0 = clamp(Math.floor(yMin * height), 0, height - 1)
	const y1 = clamp(Math.ceil(yMax * height), y0 + 1, height)
	const stepX = Math.max(1, (x1 - x0) >> 3)
	const stepY = Math.max(1, (y1 - y0) >> 3)

	for (let i = 0; i < BAND_DIM; i++) out[offset + i] = 0
	let count = 0
	for (let y = y0; y < y1; y += stepY) {
		const row = y * width * 4
		for (let x = x0; x < x1; x += stepX) {
			const idx = row + (x << 2)
			const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2]
			const luma = (0.299 * r + 0.587 * g + 0.114 * b) * (1 / 255)
			const cb = clamp(0.5 + (-0.168736 * r - 0.331264 * g + 0.5 * b) * (1 / 255), 0, 0.999)
			const cr = clamp(0.5 + (0.5 * r - 0.418688 * g - 0.081312 * b) * (1 / 255), 0, 0.999)
			out[offset + ((cb * CHROMA_BINS) | 0)] += 1
			out[offset + CHROMA_BINS + ((cr * CHROMA_BINS) | 0)] += 1
			out[offset + CHROMA_BINS * 2 + ((luma * LUMA_BINS) | 0)] += 0.5
			count++
		}
	}
	if (count === 0) return false
	let normSq = 0
	for (let i = 0; i < BAND_DIM; i++) {
		const v = out[offset + i] / count
		out[offset + i] = v
		normSq += v * v
	}
	const norm = Math.sqrt(normSq)
	if (norm > 1e-7) {
		const s = weight / norm
		for (let i = 0; i < BAND_DIM; i++) out[offset + i] *= s
	}
	return true
}

export const extractCompactAppearance = (rgba, width, height, box, outInt8 = null) => {
	if (!rgba || !box || width < 4 || height < 4) return null
	const xMin = Math.min(box.xMin, box.xMax)
	const xMax = Math.max(box.xMin, box.xMax)
	const yMin = Math.min(box.yMin, box.yMax)
	const yMax = Math.max(box.yMin, box.yMax)
	const w = xMax - xMin
	const h = yMax - yMin
	if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0.01 || h <= 0.01) return null

	const cx = (xMin + xMax) * 0.5
	const f = floatScratch
	f.fill(0)

	const hasHair = sampleBand(rgba, width, height, clamp(cx - w * 0.42, 0, 1), clamp(yMin - h * 0.32, 0, 1), clamp(cx + w * 0.42, 0, 1), clamp(yMin + h * 0.08, 0, 1), f, 0, 0.85)
	const hasFace = sampleBand(rgba, width, height, clamp(xMin + w * 0.12, 0, 1), clamp(yMin + h * 0.14, 0, 1), clamp(xMax - w * 0.12, 0, 1), clamp(yMin + h * 0.78, 0, 1), f, BAND_DIM, 0.90)
	const hasTorso = sampleBand(rgba, width, height, clamp(cx - w * 0.72, 0, 1), clamp(yMax + h * 0.25, 0, 1), clamp(cx + w * 0.72, 0, 1), clamp(yMax + h * 1.05, 0, 1), f, BAND_DIM * 2, 1.25)

	const fx0 = clamp(xMin + w * 0.12, 0, 1)
	const fy0 = clamp(yMin + h * 0.14, 0, 1)
	const fw = clamp(xMax - w * 0.12, 0, 1) - fx0
	const fh = clamp(yMin + h * 0.78, 0, 1) - fy0
	if (fw > 0.005 && fh > 0.005) {
		let sum = 0, k = 0
		for (let gy = 0; gy < PATCH_GRID; gy++) {
			const py = Math.floor(clamp(fy0 + ((gy + 0.5) / PATCH_GRID) * fh, 0, 0.999) * height)
			const row = py * width * 4
			for (let gx = 0; gx < PATCH_GRID; gx++) {
				const px = Math.floor(clamp(fx0 + ((gx + 0.5) / PATCH_GRID) * fw, 0, 0.999) * width)
				const idx = row + (px << 2)
				const l = (0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]) * (1 / 255)
				patchScratch[k++] = l
				sum += l
			}
		}
		const mean = sum / 16
		let vSum = 0
		for (let i = 0; i < 16; i++) {
			const d = patchScratch[i] - mean
			patchScratch[i] = d
			vSum += d * d
		}
		const pNorm = Math.sqrt(vSum)
		if (pNorm > 1e-5) {
			const ps = 0.75 / pNorm
			const base = BAND_DIM * 3
			for (let i = 0; i < 16; i++) f[base + i] = patchScratch[i] * ps
		}
	}

	if (!hasHair && !hasFace && !hasTorso) return null
	let maxAbs = 0
	for (let i = 0; i < COMPACT_APPEARANCE_DIM; i++) {
		const a = Math.abs(f[i])
		if (a > maxAbs) maxAbs = a
	}
	if (maxAbs < 1e-7) return null

	const target = outInt8 ?? new Int8Array(COMPACT_APPEARANCE_DIM)
	const inv = 127 / maxAbs
	for (let i = 0; i < COMPACT_APPEARANCE_DIM; i++) {
		target[i] = Math.round(clamp(f[i] * inv, -127, 127))
	}
	return target
}

/**
 * Creates a reusable 80x60 micro-canvas sampler tied to a video/image source getter.
 * Caches decoded RGBA per frame timestamp so multi-face slow paths only drawImage once.
 */
export const createLiveAppearanceSampler = (getSource, sampleWidth = 80) => {
	let canvas = null
	let context = null
	let lastTime = -1
	let lastMediaTime = -1
	let cachedRgba = null
	let cachedW = 0
	let cachedH = 0
	// Small reusable ring of Int8Array outputs (up to 4 concurrent faces in one call)
	const outPool = Array.from({ length: 8 }, () => new Int8Array(COMPACT_APPEARANCE_DIM))
	let poolIdx = 0

	const ensurePixels = now => {
		const source = typeof getSource === 'function' ? getSource() : getSource
		if (!source) return false
		if (typeof source.readyState === 'number' && source.readyState < 2) return false
		const mediaTime = typeof source.currentTime === 'number' ? source.currentTime : -1
		if (cachedRgba && (now === lastTime || (mediaTime >= 0 && mediaTime === lastMediaTime))) {
			return true
		}
		const srcW = source.videoWidth || source.naturalWidth || source.displayWidth || source.width || 0
		const srcH = source.videoHeight || source.naturalHeight || source.displayHeight || source.height || 0
		if (!srcW || !srcH) return false
		const w = Math.min(sampleWidth, srcW)
		const h = Math.max(8, Math.round((srcH / srcW) * w))
		if (!canvas) {
			canvas = typeof OffscreenCanvas === 'function'
				? new OffscreenCanvas(w, h)
				: (typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : null)
			context = canvas?.getContext?.('2d', { willReadFrequently: true, alpha: false }) ?? null
		}
		if (!context) return false
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w
			canvas.height = h
		}
		try {
			context.drawImage(source, 0, 0, w, h)
			cachedRgba = context.getImageData(0, 0, w, h).data
			cachedW = w
			cachedH = h
			lastTime = now
			lastMediaTime = mediaTime
			return true
		} catch {
			return false
		}
	}

	return (prediction, now) => {
		if (!prediction?.box || !ensurePixels(now)) return null
		const out = outPool[poolIdx++ & 7]
		return extractCompactAppearance(cachedRgba, cachedW, cachedH, prediction.box, out)
	}
}
