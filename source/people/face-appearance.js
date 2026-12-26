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
	const cx0 = clamp(xMin, 0, 1)
	const cx1 = clamp(xMax, 0, 1)
	const cy0 = clamp(yMin, 0, 1)
	const cy1 = clamp(yMax, 0, 1)
	for (let i = 0; i < BAND_DIM; i++) out[offset + i] = 0
	// Skip bands that fall off the edge of the frame instead of sampling a 1-px border at full weight
	if (cx1 - cx0 < 0.02 || cy1 - cy0 < 0.02) return false

	const x0 = clamp(Math.floor(cx0 * width), 0, width - 1)
	const x1 = clamp(Math.ceil(cx1 * width), x0 + 1, width)
	const y0 = clamp(Math.floor(cy0 * height), 0, height - 1)
	const y1 = clamp(Math.ceil(cy1 * height), y0 + 1, height)
	const stepX = Math.max(1, (x1 - x0) >> 3)
	const stepY = Math.max(1, (y1 - y0) >> 3)

	let count = 0
	for (let y = y0; y < y1; y += stepY) {
		const row = y * width * 4
		for (let x = x0; x < x1; x += stepX) {
			const idx = row + (x << 2)
			const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2]
			const luma = (0.299 * r + 0.587 * g + 0.114 * b) * (1 / 255)
			const cb = 0.5 + (-0.168736 * r - 0.331264 * g + 0.5 * b) * (1 / 255)
			const cr = 0.5 + (0.5 * r - 0.418688 * g - 0.081312 * b) * (1 / 255)
			// Natural skin, hair and indoor colours cluster in [0.25, 0.75]; zooming the
			// chroma bins onto that range uses all 4 bins instead of wasting the outer two
			const cbBin = (clamp((cb - 0.25) * 2, 0, 0.999) * CHROMA_BINS) | 0
			const crBin = (clamp((cr - 0.25) * 2, 0, 0.999) * CHROMA_BINS) | 0
			out[offset + cbBin] += 1
			out[offset + CHROMA_BINS + crBin] += 1
			out[offset + CHROMA_BINS * 2 + ((clamp(luma, 0, 0.999) * LUMA_BINS) | 0)] += 0.5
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
	const rawXMin = Math.min(box.xMin, box.xMax)
	const rawXMax = Math.max(box.xMin, box.xMax)
	const yMin = Math.min(box.yMin, box.yMax)
	const yMax = Math.max(box.yMin, box.yMax)
	const rawW = rawXMax - rawXMin
	const h = yMax - yMin
	if (!Number.isFinite(rawW) || !Number.isFinite(h) || rawW <= 0.01 || h <= 0.01) return null

	// Prevent yaw head-turns from pinching the face/hair crop into a thin strip
	const cx = (rawXMin + rawXMax) * 0.5
	const w = Math.max(rawW, h * 0.68)
	const xMin = clamp(cx - w * 0.5, 0, 1)
	const xMax = clamp(cx + w * 0.5, 0, 1)
	const f = floatScratch
	f.fill(0)

	const hasHair = sampleBand(rgba, width, height, cx - w * 0.42, yMin - h * 0.32, cx + w * 0.42, yMin + h * 0.08, f, 0, 0.95)
	const hasFace = sampleBand(rgba, width, height, xMin + w * 0.12, yMin + h * 0.14, xMax - w * 0.12, yMin + h * 0.78, f, BAND_DIM, 1.05)
	const hasTorso = sampleBand(rgba, width, height, cx - w * 0.72, yMax + h * 0.25, cx + w * 0.72, yMax + h * 1.05, f, BAND_DIM * 2, 0.90)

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
	let lastSource = null
	let lastSrcW = 0
	let lastSrcH = 0
	let lastTime = -1
	let lastMediaTime = -1
	let cachedRgba = null
	let cachedW = 0
	let cachedH = 0
	// Reusable ring of Int8Array outputs sized to MAX_SLOTS (16 concurrent faces per frame)
	const outPool = Array.from({ length: 16 }, () => new Int8Array(COMPACT_APPEARANCE_DIM))
	let poolIdx = 0

	const ensurePixels = now => {
		const source = typeof getSource === 'function' ? getSource() : getSource
		if (!source) return false
		if (typeof source.readyState === 'number' && source.readyState < 2) return false
		const srcW = source.videoWidth || source.naturalWidth || source.displayWidth || source.width || 0
		const srcH = source.videoHeight || source.naturalHeight || source.displayHeight || source.height || 0
		if (!srcW || !srcH) return false
		const mediaTime = typeof source.currentTime === 'number' ? source.currentTime : -1
		const sameSource = source === lastSource && srcW === lastSrcW && srcH === lastSrcH
		if (cachedRgba && sameSource && (now === lastTime || (mediaTime >= 0 && mediaTime === lastMediaTime))) {
			return true
		}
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
			lastSource = source
			lastSrcW = srcW
			lastSrcH = srcH
			lastTime = now
			lastMediaTime = mediaTime
			return true
		} catch {
			return false
		}
	}

	const sampler = (prediction, now, outInt8 = null) => {
		if (!prediction?.box || !ensurePixels(now)) return null
		const out = outInt8 ?? outPool[poolIdx++ & 15]
		return extractCompactAppearance(cachedRgba, cachedW, cachedH, prediction.box, out)
	}
	sampler.reset = () => {
		lastSource = null
		lastSrcW = 0
		lastSrcH = 0
		lastTime = -1
		lastMediaTime = -1
		cachedRgba = null
		cachedW = 0
		cachedH = 0
	}
	return sampler
}
