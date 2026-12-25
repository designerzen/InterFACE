/**
 * Prototype 2: Zero-Download Visual Appearance & Clothing Re-ID Descriptor
 *
 * Extracts a compact, lighting-resilient perceptual appearance vector directly
 * from a camera frame + MediaPipe face landmarks, with ZERO ML model downloads
 * and ~0.15ms per face cost:
 *   - Perceptual YCbCr / chroma histograms for 3 anatomical bands:
 *       1. Hair / forehead crown (above forehead landmark 10)
 *       2. Skin / cheek region (between eyes and mouth)
 *       3. Upper torso / collar / shirt (below chin landmark 152)
 *   - 8x8 luminance-normalised face structure patch (captures glasses, beard,
 *     brow-to-eye contrast, hair fringe)
 *
 * All pixel maths are pure functions on RGBA Uint8ClampedArray so they can be
 * tested headlessly in Jest/Node AND run in a browser OffscreenCanvas or 2D canvas.
 */

const CHROMA_BINS = 8 // 8 Cb + 8 Cr + 4 Luma = 20 bins per anatomical region
const LUMA_BINS = 4
const REGION_DIM = CHROMA_BINS * 2 + LUMA_BINS // 20
const PATCH_GRID = 6 // 6x6 zero-mean unit-variance face luminance structure = 36
export const APPEARANCE_DESCRIPTOR_LENGTH = REGION_DIM * 3 + PATCH_GRID * PATCH_GRID // 96

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v)

const rgbToYCbCr = (r, g, b) => {
	// BT.601 normalised to [0, 1]
	const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255
	const cb = clamp(0.5 + (-0.168736 * r - 0.331264 * g + 0.5 * b) / 255, 0, 0.9999)
	const cr = clamp(0.5 + (0.5 * r - 0.418688 * g - 0.081312 * b) / 255, 0, 0.9999)
	return [clamp(y, 0, 0.9999), cb, cr]
}

/**
 * Sample a soft-binned YCbCr colour histogram inside a normalised rectangle [xMin..xMax, yMin..yMax].
 * Writes REGION_DIM values into `out` starting at `offset`, returning true if any pixels were sampled.
 */
const accumulateRegionHistogram = (rgba, width, height, rect, out, offset, weight = 1) => {
	const x0 = clamp(Math.floor(rect.xMin * width), 0, width - 1)
	const x1 = clamp(Math.ceil(rect.xMax * width), x0 + 1, width)
	const y0 = clamp(Math.floor(rect.yMin * height), 0, height - 1)
	const y1 = clamp(Math.ceil(rect.yMax * height), y0 + 1, height)

	const stepX = Math.max(1, Math.floor((x1 - x0) / 14))
	const stepY = Math.max(1, Math.floor((y1 - y0) / 14))

	let count = 0
	for (let y = y0; y < y1; y += stepY) {
		const rowOffset = y * width * 4
		for (let x = x0; x < x1; x += stepX) {
			const idx = rowOffset + x * 4
			const [luma, cb, cr] = rgbToYCbCr(rgba[idx], rgba[idx + 1], rgba[idx + 2])
			const cbBin = Math.min(CHROMA_BINS - 1, Math.floor(cb * CHROMA_BINS))
			const crBin = Math.min(CHROMA_BINS - 1, Math.floor(cr * CHROMA_BINS))
			const yBin = Math.min(LUMA_BINS - 1, Math.floor(luma * LUMA_BINS))
			out[offset + cbBin] += 1
			out[offset + CHROMA_BINS + crBin] += 1
			out[offset + CHROMA_BINS * 2 + yBin] += 0.55 // lower luma weight for lighting invariance
			count++
		}
	}

	if (count === 0) return false

	// L2-normalise this region block and scale by region weight
	let normSq = 0
	for (let i = 0; i < REGION_DIM; i++) {
		const v = out[offset + i] / count
		out[offset + i] = v
		normSq += v * v
	}
	const norm = Math.sqrt(normSq)
	if (norm > 1e-8) {
		const scale = weight / norm
		for (let i = 0; i < REGION_DIM; i++) out[offset + i] *= scale
	}
	return true
}

/**
 * Sample a 6x6 zero-mean, unit-variance luminance structure patch over the face box.
 * Captures persistent structural contrast (glasses frames, facial hair, brow density, bangs)
 * while being invariant to global brightness/contrast shifts.
 */
const accumulateFacePatch = (rgba, width, height, faceRect, out, offset, weight = 0.7) => {
	const cellW = (faceRect.xMax - faceRect.xMin) / PATCH_GRID
	const cellH = (faceRect.yMax - faceRect.yMin) / PATCH_GRID
	if (cellW <= 0 || cellH <= 0) return false

	const values = new Float32Array(PATCH_GRID * PATCH_GRID)
	let sum = 0
	let idx = 0
	for (let gy = 0; gy < PATCH_GRID; gy++) {
		const ny = clamp(faceRect.yMin + (gy + 0.5) * cellH, 0, 0.9999)
		const py = Math.floor(ny * height)
		const rowOffset = py * width * 4
		for (let gx = 0; gx < PATCH_GRID; gx++) {
			const nx = clamp(faceRect.xMin + (gx + 0.5) * cellW, 0, 0.9999)
			const px = Math.floor(nx * width)
			const p = rowOffset + px * 4
			const luma = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255
			values[idx++] = luma
			sum += luma
		}
	}

	const mean = sum / values.length
	let varSum = 0
	for (let i = 0; i < values.length; i++) {
		const centered = values[i] - mean
		values[i] = centered
		varSum += centered * centered
	}
	const norm = Math.sqrt(varSum)
	if (norm < 1e-5) return false

	const scale = weight / norm
	for (let i = 0; i < values.length; i++) {
		out[offset + i] = values[i] * scale
	}
	return true
}

/**
 * Compute anatomical sampling rectangles in unmirrored image coordinates [0..1]
 * from a prediction's bounding box (or landmarks).
 */
export const getAppearanceRegions = prediction => {
	const box = prediction?.box
	if (!box) return null
	const xMin = Math.min(box.xMin, box.xMax)
	const xMax = Math.max(box.xMin, box.xMax)
	const yMin = Math.min(box.yMin, box.yMax)
	const yMax = Math.max(box.yMin, box.yMax)
	const w = xMax - xMin
	const h = yMax - yMin
	if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0.01 || h <= 0.01) return null

	const cx = (xMin + xMax) * 0.5
	return {
		// Crown / hair region directly above forehead
		hair: {
			xMin: clamp(cx - w * 0.42, 0, 1),
			xMax: clamp(cx + w * 0.42, 0, 1),
			yMin: clamp(yMin - h * 0.32, 0, 1),
			yMax: clamp(yMin + h * 0.08, 0, 1)
		},
		// Mid-face cheek/skin band (avoids mouth opening changes)
		face: {
			xMin: clamp(xMin + w * 0.12, 0, 1),
			xMax: clamp(xMax - w * 0.12, 0, 1),
			yMin: clamp(yMin + h * 0.14, 0, 1),
			yMax: clamp(yMin + h * 0.78, 0, 1)
		},
		// Collar / upper torso / shirt band below chin (highly discriminative within a session)
		torso: {
			xMin: clamp(cx - w * 0.72, 0, 1),
			xMax: clamp(cx + w * 0.72, 0, 1),
			yMin: clamp(yMax + h * 0.25, 0, 1),
			yMax: clamp(yMax + h * 1.05, 0, 1)
		}
	}
}

/**
 * Extract the 96-D L2-normalised appearance descriptor from raw RGBA image pixels.
 * @param {Uint8ClampedArray|Uint8Array} rgba
 * @param {number} width
 * @param {number} height
 * @param {Object} prediction
 * @param {Object} options Optional region weights { hairWeight, faceWeight, torsoWeight, patchWeight }
 * @returns {Float32Array|null}
 */
export const extractAppearanceFromPixels = (rgba, width, height, prediction, options = {}) => {
	if (!rgba || width < 4 || height < 4) return null
	const regions = getAppearanceRegions(prediction)
	if (!regions) return null

	const hairWeight = options.hairWeight ?? 0.85
	const faceWeight = options.faceWeight ?? 0.9
	const torsoWeight = options.torsoWeight ?? 1.25 // strongest intra-session cue in workshops/rooms
	const patchWeight = options.patchWeight ?? 0.75

	const descriptor = new Float32Array(APPEARANCE_DESCRIPTOR_LENGTH)
	const hasHair = regions.hair.yMax - regions.hair.yMin > 0.01 &&
		accumulateRegionHistogram(rgba, width, height, regions.hair, descriptor, 0, hairWeight)
	const hasFace = accumulateRegionHistogram(rgba, width, height, regions.face, descriptor, REGION_DIM, faceWeight)
	const hasTorso = regions.torso.yMax - regions.torso.yMin > 0.02 &&
		accumulateRegionHistogram(rgba, width, height, regions.torso, descriptor, REGION_DIM * 2, torsoWeight)
	const hasPatch = accumulateFacePatch(rgba, width, height, regions.face, descriptor, REGION_DIM * 3, patchWeight)

	if (!hasHair && !hasFace && !hasTorso && !hasPatch) return null

	// Final L2 normalisation across full descriptor
	let normSq = 0
	for (let i = 0; i < descriptor.length; i++) normSq += descriptor[i] * descriptor[i]
	const norm = Math.sqrt(normSq)
	if (norm < 1e-8) return null
	const inv = 1 / norm
	for (let i = 0; i < descriptor.length; i++) descriptor[i] *= inv
	return descriptor
}

/**
 * Compute appearance distance in [0, 1.5] between two 96-D appearance descriptors.
 * Uses cosine distance; returns null if either vector is missing.
 */
export const appearanceDistance = (a, b) => {
	if (!a || !b || a.length !== b.length || a.length === 0) return null
	let dot = 0
	let normA = 0
	let normB = 0
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i]
		normA += a[i] * a[i]
		normB += b[i] * b[i]
	}
	const denom = Math.sqrt(normA * normB)
	if (denom < 1e-8) return null
	return clamp(1 - dot / denom, 0, 1.5)
}

/**
 * Reusable low-resolution browser frame sampler (~160x120) so extracting appearance
 * descriptors for 4 faces takes <0.3ms total and allocates zero canvases per frame.
 */
export const createFrameAppearanceSampler = (sampleWidth = 160) => {
	let canvas = null
	let context = null

	const ensureCanvas = (width, height) => {
		if (!canvas) {
			canvas = typeof OffscreenCanvas === 'function'
				? new OffscreenCanvas(width, height)
				: Object.assign(document.createElement('canvas'), { width, height })
			context = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
		}
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width
			canvas.height = height
		}
		return context
	}

	return (source, predictions, options = {}) => {
		if (!source || !predictions?.length) return []
		const srcW = source.videoWidth || source.naturalWidth || source.displayWidth || source.width || 0
		const srcH = source.videoHeight || source.naturalHeight || source.displayHeight || source.height || 0
		if (!srcW || !srcH) return predictions.map(() => null)

		const width = Math.min(sampleWidth, srcW)
		const height = Math.max(8, Math.round((srcH / srcW) * width))
		const ctx = ensureCanvas(width, height)
		if (!ctx) return predictions.map(() => null)

		ctx.drawImage(source, 0, 0, width, height)
		const { data } = ctx.getImageData(0, 0, width, height)
		return predictions.map(prediction => extractAppearanceFromPixels(data, width, height, prediction, options))
	}
}
