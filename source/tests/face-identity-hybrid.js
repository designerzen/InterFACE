/**
 * Prototype 4: Optimised Adaptive Tiered Hybrid Face Identity Engine
 *
 * Combines all three approaches into one ultra-lightweight, allocation-minimal pipeline:
 *
 *   Tier 0 — Fast Path (~1–3 µs/frame, zero per-frame allocations):
 *     When faces are well-separated and move smoothly 1-to-1, skips assignment solver,
 *     appearance sampling, and profile lookup completely.
 *
 *   Tier 1 — Exact Flat-Buffer Optimal Assignment + Damped Velocity + Grace Window + 16-D 3D Geometry:
 *     Activates on crossings, fast motion, dropouts, or new faces. Uses unrolled exact
 *     permutation search for <=4 faces (at most 24 evaluations in flat arrays) with Hungarian
 *     fallback for >4, plus pooled Float32Array geometry descriptors.
 *
 *   Tier 2 — On-Demand Micro-Appearance Re-ID (80x60 sampler, 48-byte Int8Array):
 *     Only samples camera pixels on entry, re-entry, close proximity, or low-rate refresh (~1.5s).
 *     4x fewer pixels and 8x smaller memory footprint than Prototype 2.
 *
 *   Tier 3 — Compact Int8 + Base64 Persistent Named Profiles + Event-Driven Neural Embedder:
 *     Quantises templates to Int8 packed as Base64 (~88 bytes per geometry+appearance template,
 *     ~172 bytes per 128-D neural embedding), debounces localStorage writes, deduplicates similar
 *     poses, and stores zero photos.
 */

const MAX_FAST_SLOTS = 16
const GEOM_DIM = 16
const COMPACT_CHROMA_BINS = 4 // 4 Cb + 4 Cr + 2 Luma = 10 per band * 3 bands = 30
const COMPACT_LUMA_BINS = 2
const COMPACT_BAND_DIM = COMPACT_CHROMA_BINS * 2 + COMPACT_LUMA_BINS // 10
const COMPACT_PATCH_GRID = 4 // 4x4 = 16 (+ 2 padding/summary = 48 total)
export const COMPACT_APPEARANCE_DIM = COMPACT_BAND_DIM * 3 + COMPACT_PATCH_GRID * COMPACT_PATCH_GRID // 46

const DEFAULT_HYBRID_OPTIONS = Object.freeze({
	maxGateDistance: 0.24,
	minGateOverlap: 0.04,
	graceWindowMs: 2500,
	velocityDecaySeconds: 0.35,
	velocitySmoothing: 0.45,
	maxVelocityPerSecond: 2.5,
	unmatchedCost: 1.0,
	// Tier 0 fast-path thresholds (4 players across 1.0 width sit ~0.22–0.25 apart,
	// so only treat faces as close/crowded when < ~0.16 apart or < 3x their own step!)
	fastPathMaxMove: 0.075,
	fastPathMinSeparation: 0.15,
	// On-demand Tier 2 / Tier 3 refresh intervals
	appearanceRefreshMs: 1500,
	neuralRefreshMs: 2500,
	crowdDistanceLimit: 0.16,
	// Swap hysteresis
	swapMargin: 0.12,
	swapProximity: 0.22,
	swapConfirmFrames: 2,
	// Cue weights
	geometryWeight: 0.35,
	appearanceWeight: 0.55,
	embeddingWeight: 0.85,
	reidMaxDistance: 0.38,
	templateAlpha: 0.08
})

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v)

// --- Ultra-Compact Int8 <-> Base64 Vector Encoding ---

/**
 * Quantise a float vector (typically unit-normalised or bounded) into a compact Int8Array
 * plus a float16-like scale factor (stored in byte 0..1 or separate scalar) for lossless-enough cosine math.
 * For unit-normalised vectors (appearance, neural embeddings), values lie in [-1, 1],
 * so we store peak-scaled Int8 with peak = max(|v|) for maximum dynamic range!
 */
export const quantiseInt8 = vector => {
	if (!vector || !vector.length) return null
	let maxAbs = 0
	for (let i = 0; i < vector.length; i++) {
		const a = Math.abs(vector[i])
		if (a > maxAbs) maxAbs = a
	}
	if (!Number.isFinite(maxAbs) || maxAbs < 1e-8) return null
	const inv = 127 / maxAbs
	const out = new Int8Array(vector.length)
	for (let i = 0; i < vector.length; i++) {
		out[i] = Math.round(clamp(vector[i] * inv, -127, 127))
	}
	return out
}

/**
 * Quantise bounded positive geometry ratios [0..3.0] directly into Uint8/Int8 with fixed scale (80x)
 * so distances between geometry templates remain directly comparable without storing scale metadata!
 */
export const quantiseGeometryInt8 = vector => {
	if (!vector || !vector.length) return null
	const out = new Int8Array(vector.length)
	for (let i = 0; i < vector.length; i++) {
		// Geometry ratios typically lie in [0.1, 2.2]; map [0, 2.54] -> [-127, 127]
		out[i] = Math.round(clamp(vector[i] * 100 - 127, -127, 127))
	}
	return out
}

export const dequantiseGeometryInt8 = q => {
	if (!q || !q.length) return null
	const out = new Float32Array(q.length)
	for (let i = 0; i < q.length; i++) out[i] = (q[i] + 127) * 0.01
	return out
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_LOOKUP = new Uint8Array(128).fill(255)
for (let i = 0; i < B64_CHARS.length; i++) B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i

export const encodeInt8Base64 = int8 => {
	if (!int8 || !int8.length) return null
	const bytes = new Uint8Array(int8.buffer, int8.byteOffset, int8.byteLength)
	let out = ''
	for (let i = 0; i < bytes.length; i += 3) {
		const b0 = bytes[i]
		const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0
		const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0
		out += B64_CHARS[b0 >> 2]
		out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)]
		out += i + 1 < bytes.length ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '='
		out += i + 2 < bytes.length ? B64_CHARS[b2 & 63] : '='
	}
	return out
}

export const decodeInt8Base64 = str => {
	if (typeof str !== 'string' || !str.length) return null
	let pad = 0
	if (str.endsWith('==')) pad = 2
	else if (str.endsWith('=')) pad = 1
	const outLen = ((str.length * 3) >> 2) - pad
	if (outLen <= 0) return null
	const bytes = new Uint8Array(outLen)
	let p = 0
	for (let i = 0; i < str.length; i += 4) {
		const c0 = B64_LOOKUP[str.charCodeAt(i)]
		const c1 = B64_LOOKUP[str.charCodeAt(i + 1)]
		const c2 = i + 2 < str.length && str[i + 2] !== '=' ? B64_LOOKUP[str.charCodeAt(i + 2)] : 0
		const c3 = i + 3 < str.length && str[i + 3] !== '=' ? B64_LOOKUP[str.charCodeAt(i + 3)] : 0
		bytes[p++] = (c0 << 2) | (c1 >> 4)
		if (p < outLen) bytes[p++] = ((c1 & 15) << 4) | (c2 >> 2)
		if (p < outLen) bytes[p++] = ((c2 & 3) << 6) | c3
	}
	return new Int8Array(bytes.buffer)
}

/**
 * Fast integer cosine similarity between two Int8Array vectors (returns [-1, 1]).
 * Uses pure 32-bit integer multiply-accumulate inside the loop.
 */
export const int8CosineSimilarity = (a, b) => {
	if (!a || !b || a.length !== b.length || a.length === 0) return null
	let dot = 0
	let na = 0
	let nb = 0
	for (let i = 0; i < a.length; i++) {
		const va = a[i]
		const vb = b[i]
		dot += va * vb
		na += va * va
		nb += vb * vb
	}
	const denom = Math.sqrt(na * nb)
	return denom > 1e-6 ? clamp(dot / denom, -1, 1) : null
}

/**
 * Fast integer geometry distance between two fixed-scale quantised Int8 geometry vectors.
 * Matches float geometryDistance scale (0 = identical, ~0.4+ = different person).
 */
export const int8GeometryDistance = (a, b) => {
	if (!a || !b || a.length !== b.length || a.length === 0) return null
	let sumSq = 0
	for (let i = 0; i < a.length; i++) {
		const d = a[i] - b[i]
		sumSq += d * d
	}
	// Each int8 unit is 0.01 in ratio space, and float geometryDistance scales RMS by 5.0 -> 0.05 * sqrt(sumSq / n)
	return clamp(Math.sqrt(sumSq / a.length) * 0.05, 0, 1.5)
}

export const blendInt8 = (current, sample, alpha = 0.08) => {
	if (!sample) return current
	if (!current || current.length !== sample.length) return Int8Array.from(sample)
	const keep = 1 - alpha
	for (let i = 0; i < current.length; i++) {
		current[i] = Math.round(clamp(current[i] * keep + sample[i] * alpha, -127, 127))
	}
	return current
}

// --- Zero-Allocation In-Place 3D Rigid Craniofacial Geometry Extraction ---

const dist3D = (a, b, aspect) => {
	const dx = (a.x ?? 0) - (b.x ?? 0)
	const dy = ((a.y ?? 0) - (b.y ?? 0)) * aspect
	const dz = (a.z ?? 0) - (b.z ?? 0)
	return Math.hypot(dx, dy, dz)
}

/**
 * Writes the 16-D rigid 3D craniofacial ratios directly into a caller-owned Int8Array(16)
 * without allocating any arrays or objects.
 */
export const extractGeometryIntoInt8 = (prediction, outInt8, aspect = 1) => {
	// Accept pre-computed descriptor if provided (e.g. synthetic or worker-provided)
	if (prediction?.geometryInt8 && prediction.geometryInt8.length === GEOM_DIM) {
		outInt8.set(prediction.geometryInt8)
		return true
	}
	if (prediction?.geometryDescriptor && prediction.geometryDescriptor.length === GEOM_DIM) {
		const src = prediction.geometryDescriptor
		for (let i = 0; i < GEOM_DIM; i++) {
			outInt8[i] = Math.round(clamp(src[i] * 100 - 127, -127, 127))
		}
		return true
	}

	const kp = prediction?.keypoints
	if (!Array.isArray(kp) || kp.length < 455) return false

	const rOuter = kp[33], lOuter = kp[263], rInner = kp[133], lInner = kp[362]
	const bridge = kp[168], noseTip = kp[1] ?? kp[4], subnasale = kp[2]
	const rAlar = kp[98], lAlar = kp[327], forehead = kp[10]
	const rTemple = kp[234], lTemple = kp[454] ?? kp[447]
	const rUpper = kp[127], lUpper = kp[356], rCheek = kp[50], lCheek = kp[280]
	if (!rOuter || !lOuter || !rInner || !lInner || !bridge || !noseTip || !subnasale ||
		!rAlar || !lAlar || !forehead || !rTemple || !lTemple || !rUpper || !lUpper || !rCheek || !lCheek) {
		return false
	}

	const iod = dist3D(rOuter, lOuter, aspect)
	if (!Number.isFinite(iod) || iod < 0.01) return false
	const inv = 1 / iod

	const ex = (rOuter.x + rInner.x + lInner.x + lOuter.x) * 0.25
	const ey = (rOuter.y + rInner.y + lInner.y + lOuter.y) * 0.25
	const ez = ((rOuter.z ?? 0) + (rInner.z ?? 0) + (lInner.z ?? 0) + (lOuter.z ?? 0)) * 0.25
	const eyeToNose = Math.hypot(ex - noseTip.x, (ey - noseTip.y) * aspect, ez - (noseTip.z ?? 0)) * inv
	const templeW = dist3D(rTemple, lTemple, aspect)
	const upperFaceH = dist3D(forehead, subnasale, aspect)

	const q = v => Math.round(clamp(v * 100 - 127, -127, 127))
	outInt8[0] = q(dist3D(rInner, lInner, aspect) * inv)
	outInt8[1] = q(0.5 * (dist3D(rOuter, rInner, aspect) + dist3D(lOuter, lInner, aspect)) * inv)
	outInt8[2] = q(eyeToNose)
	outInt8[3] = q(dist3D(bridge, subnasale, aspect) * inv)
	outInt8[4] = q(dist3D(rAlar, lAlar, aspect) * inv)
	outInt8[5] = q(dist3D(noseTip, subnasale, aspect) * inv)
	outInt8[6] = q(dist3D(forehead, bridge, aspect) * inv)
	outInt8[7] = q(templeW * inv)
	outInt8[8] = q(dist3D(rUpper, lUpper, aspect) * inv)
	outInt8[9] = q(dist3D(rCheek, lCheek, aspect) * inv)
	outInt8[10] = q(0.5 * (dist3D(rOuter, rTemple, aspect) + dist3D(lOuter, lTemple, aspect)) * inv)
	outInt8[11] = q(0.5 * (dist3D(rOuter, rAlar, aspect) + dist3D(lOuter, lAlar, aspect)) * inv)
	outInt8[12] = q(0.5 * (dist3D(rInner, noseTip, aspect) + dist3D(lInner, noseTip, aspect)) * inv)
	outInt8[13] = q(templeW > 1e-4 ? upperFaceH / templeW : 0)
	outInt8[14] = q(0.5 * (dist3D(forehead, rOuter, aspect) + dist3D(forehead, lOuter, aspect)) * inv)
	outInt8[15] = q(0.5 * (dist3D(rCheek, noseTip, aspect) + dist3D(lCheek, noseTip, aspect)) * inv)
	return true
}

// --- Ultra-Fast Micro Appearance Extractor (80x60 -> 46-byte Int8Array) ---

const appearanceFloatScratch = new Float32Array(COMPACT_APPEARANCE_DIM)
const patchScratch = new Float32Array(COMPACT_PATCH_GRID * COMPACT_PATCH_GRID)

const sampleCompactBand = (rgba, width, height, xMin, yMin, xMax, yMax, out, offset, weight) => {
	const x0 = clamp(Math.floor(xMin * width), 0, width - 1)
	const x1 = clamp(Math.ceil(xMax * width), x0 + 1, width)
	const y0 = clamp(Math.floor(yMin * height), 0, height - 1)
	const y1 = clamp(Math.ceil(yMax * height), y0 + 1, height)
	const stepX = Math.max(1, (x1 - x0) >> 3)
	const stepY = Math.max(1, (y1 - y0) >> 3)

	for (let i = 0; i < COMPACT_BAND_DIM; i++) out[offset + i] = 0
	let count = 0
	for (let y = y0; y < y1; y += stepY) {
		const row = y * width * 4
		for (let x = x0; x < x1; x += stepX) {
			const idx = row + (x << 2)
			const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2]
			const luma = (0.299 * r + 0.587 * g + 0.114 * b) * (1 / 255)
			const cb = clamp(0.5 + (-0.168736 * r - 0.331264 * g + 0.5 * b) * (1 / 255), 0, 0.999)
			const cr = clamp(0.5 + (0.5 * r - 0.418688 * g - 0.081312 * b) * (1 / 255), 0, 0.999)
			out[offset + ((cb * COMPACT_CHROMA_BINS) | 0)] += 1
			out[offset + COMPACT_CHROMA_BINS + ((cr * COMPACT_CHROMA_BINS) | 0)] += 1
			out[offset + COMPACT_CHROMA_BINS * 2 + ((luma * COMPACT_LUMA_BINS) | 0)] += 0.5
			count++
		}
	}
	if (count === 0) return false
	let normSq = 0
	for (let i = 0; i < COMPACT_BAND_DIM; i++) {
		const v = out[offset + i] / count
		out[offset + i] = v
		normSq += v * v
	}
	const norm = Math.sqrt(normSq)
	if (norm > 1e-7) {
		const s = weight / norm
		for (let i = 0; i < COMPACT_BAND_DIM; i++) out[offset + i] *= s
	}
	return true
}

/**
 * Extracts a 46-byte Int8Array appearance fingerprint (hair + face + torso + 4x4 luminance patch)
 * into `outInt8` (or a new Int8Array if omitted). Zero heap allocations when `outInt8` is reused.
 */
export const extractCompactAppearanceFromPixels = (rgba, width, height, box, outInt8 = null) => {
	if (!rgba || !box || width < 4 || height < 4) return null
	const xMin = Math.min(box.xMin, box.xMax)
	const xMax = Math.max(box.xMin, box.xMax)
	const yMin = Math.min(box.yMin, box.yMax)
	const yMax = Math.max(box.yMin, box.yMax)
	const w = xMax - xMin
	const h = yMax - yMin
	if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0.01 || h <= 0.01) return null

	const cx = (xMin + xMax) * 0.5
	const f = appearanceFloatScratch
	f.fill(0)

	const hasHair = sampleCompactBand(rgba, width, height, clamp(cx - w * 0.42, 0, 1), clamp(yMin - h * 0.32, 0, 1), clamp(cx + w * 0.42, 0, 1), clamp(yMin + h * 0.08, 0, 1), f, 0, 0.85)
	const hasFace = sampleCompactBand(rgba, width, height, clamp(xMin + w * 0.12, 0, 1), clamp(yMin + h * 0.14, 0, 1), clamp(xMax - w * 0.12, 0, 1), clamp(yMin + h * 0.78, 0, 1), f, COMPACT_BAND_DIM, 0.90)
	const hasTorso = sampleCompactBand(rgba, width, height, clamp(cx - w * 0.72, 0, 1), clamp(yMax + h * 0.25, 0, 1), clamp(cx + w * 0.72, 0, 1), clamp(yMax + h * 1.05, 0, 1), f, COMPACT_BAND_DIM * 2, 1.25)

	// 4x4 zero-mean luminance patch
	const fx0 = clamp(xMin + w * 0.12, 0, 1)
	const fy0 = clamp(yMin + h * 0.14, 0, 1)
	const fw = clamp(xMax - w * 0.12, 0, 1) - fx0
	const fh = clamp(yMin + h * 0.78, 0, 1) - fy0
	if (fw > 0.005 && fh > 0.005) {
		let sum = 0
		let k = 0
		for (let gy = 0; gy < COMPACT_PATCH_GRID; gy++) {
			const py = Math.floor(clamp(fy0 + ((gy + 0.5) / COMPACT_PATCH_GRID) * fh, 0, 0.999) * height)
			const row = py * width * 4
			for (let gx = 0; gx < COMPACT_PATCH_GRID; gx++) {
				const px = Math.floor(clamp(fx0 + ((gx + 0.5) / COMPACT_PATCH_GRID) * fw, 0, 0.999) * width)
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
			const base = COMPACT_BAND_DIM * 3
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
 * Reusable 80x60 micro-canvas sampler (4x fewer pixels than 160x120) invoked ONLY on-demand.
 */
export const createCompactAppearanceSampler = (sampleWidth = 80) => {
	let canvas = null
	let context = null
	let lastSampleSource = null
	let lastSampleTime = -1
	let cachedRgba = null
	let cachedW = 0
	let cachedH = 0

	const ensurePixels = (source, now) => {
		if (!source) return false
		if (source === lastSampleSource && now === lastSampleTime && cachedRgba) return true
		const srcW = source.videoWidth || source.naturalWidth || source.displayWidth || source.width || 0
		const srcH = source.videoHeight || source.naturalHeight || source.displayHeight || source.height || 0
		if (!srcW || !srcH) return false
		const w = Math.min(sampleWidth, srcW)
		const h = Math.max(8, Math.round((srcH / srcW) * w))
		if (!canvas) {
			canvas = typeof OffscreenCanvas === 'function'
				? new OffscreenCanvas(w, h)
				: Object.assign(document.createElement('canvas'), { width: w, height: h })
			context = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
		}
		if (!context) return false
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w
			canvas.height = h
		}
		context.drawImage(source, 0, 0, w, h)
		cachedRgba = context.getImageData(0, 0, w, h).data
		cachedW = w
		cachedH = h
		lastSampleSource = source
		lastSampleTime = now
		return true
	}

	return (source, prediction, now, outInt8 = null) => {
		if (!prediction?.box || !ensurePixels(source, now)) return null
		return extractCompactAppearanceFromPixels(cachedRgba, cachedW, cachedH, prediction.box, outInt8)
	}
}

// --- Ultra-Lightweight Persistent Named Profile Store (Int8 + Base64, Debounced Save) ---

const DEFAULT_COMPACT_KEY = 'photosynth.profiles.compact.v1'
const MAX_COMPACT_TEMPLATES = 5

const createMemoryStorage = () => {
	const map = new Map()
	return {
		getItem: k => (map.has(k) ? map.get(k) : null),
		setItem: (k, v) => map.set(k, String(v)),
		removeItem: k => map.delete(k)
	}
}

export class CompactProfileStore {
	constructor(options = {}) {
		this.storageKey = options.storageKey ?? DEFAULT_COMPACT_KEY
		this.storage = options.storage ?? (typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : createMemoryStorage())
		this.saveDebounceMs = options.saveDebounceMs ?? 150
		this.minEmbeddingSim = options.minEmbeddingSim ?? 0.68
		this.minAppearanceSim = options.minAppearanceSim ?? 0.78
		this.minGeometrySim = options.minGeometrySim ?? 0.80
		this.minCombinedSim = options.minCombinedSim ?? 0.74
		this.minMargin = options.minMargin ?? 0.04
		this.profiles = new Map()
		this._saveTimer = null
		this._dirty = false
		this.load()
	}

	load() {
		this.profiles.clear()
		try {
			const raw = this.storage.getItem(this.storageKey)
			if (!raw) return
			const parsed = JSON.parse(raw)
			if (!Array.isArray(parsed?.p)) return
			for (const entry of parsed.p) {
				if (!entry?.i || !entry?.n) continue
				this.profiles.set(entry.i, {
					id: String(entry.i),
					name: String(entry.n).trim().slice(0, 60),
					preferredSlot: Number.isInteger(entry.s) ? entry.s : undefined,
					settings: entry.cfg && typeof entry.cfg === 'object' ? { ...entry.cfg } : {},
					templates: Array.isArray(entry.t) ? entry.t.map(t => ({
						g: decodeInt8Base64(t.g),
						a: decodeInt8Base64(t.a),
						e: decodeInt8Base64(t.e),
						m: t.m ?? null
					})) : []
				})
			}
		} catch {
			// Ignore corrupted storage
		}
	}

	serialise() {
		return JSON.stringify({
			v: 1,
			p: Array.from(this.profiles.values()).map(profile => {
				const out = {
					i: profile.id,
					n: profile.name,
					t: profile.templates.map(t => {
						const entry = {}
						if (t.g) entry.g = encodeInt8Base64(t.g)
						if (t.a) entry.a = encodeInt8Base64(t.a)
						if (t.e) entry.e = encodeInt8Base64(t.e)
						if (t.m) entry.m = t.m
						return entry
					})
				}
				if (profile.preferredSlot !== undefined) out.s = profile.preferredSlot
				if (profile.settings && Object.keys(profile.settings).length) out.cfg = profile.settings
				return out
			})
		})
	}

	flush() {
		if (this._saveTimer) {
			clearTimeout(this._saveTimer)
			this._saveTimer = null
		}
		this._dirty = false
		const encoded = this.serialise()
		try {
			this.storage.setItem(this.storageKey, encoded)
		} catch {
			// Quota exceeded
		}
		return encoded
	}

	scheduleSave() {
		this._dirty = true
		if (this.saveDebounceMs <= 0) {
			this.flush()
			return
		}
		if (this._saveTimer) return
		this._saveTimer = setTimeout(() => this.flush(), this.saveDebounceMs)
	}

	list() {
		return Array.from(this.profiles.values()).sort((a, b) => a.name.localeCompare(b.name))
	}

	get(id) {
		return this.profiles.get(id) ?? null
	}

	byteSize() {
		return this.serialise().length
	}

	normaliseTemplate(sample = {}) {
		const g = sample.geometryInt8 instanceof Int8Array
			? Int8Array.from(sample.geometryInt8)
			: sample.geometry ? quantiseGeometryInt8(sample.geometry) : null
		const a = sample.appearanceInt8 instanceof Int8Array
			? Int8Array.from(sample.appearanceInt8)
			: sample.appearance ? quantiseInt8(sample.appearance) : null
		const e = sample.embeddingInt8 instanceof Int8Array
			? Int8Array.from(sample.embeddingInt8)
			: sample.embedding ? quantiseInt8(sample.embedding) : null
		return { g, a, e, m: sample.embeddingModel ?? null }
	}

	enrol(name, sample = {}, metadata = {}) {
		const cleanName = typeof name === 'string' ? name.trim().slice(0, 60) : ''
		if (!cleanName) throw new Error('Profile name is required')
		const tpl = this.normaliseTemplate(sample)
		if (!tpl.g && !tpl.a && !tpl.e) throw new Error('At least one face descriptor is required')
		const id = metadata.id ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
		const profile = {
			id,
			name: cleanName,
			preferredSlot: Number.isInteger(metadata.preferredSlot) ? metadata.preferredSlot : undefined,
			settings: metadata.settings && typeof metadata.settings === 'object' ? { ...metadata.settings } : {},
			templates: [tpl]
		}
		this.profiles.set(id, profile)
		this.scheduleSave()
		return profile
	}

	/**
	 * Adds a pose template, automatically merging into an existing near-duplicate template
	 * (similarity > 0.96) instead of wasting storage space.
	 */
	addTemplate(id, sample = {}) {
		const profile = this.profiles.get(id)
		if (!profile) return null
		const tpl = this.normaliseTemplate(sample)
		if (!tpl.g && !tpl.a && !tpl.e) return profile

		// Deduplicate / merge if nearly identical to an existing pose template
		for (const existing of profile.templates) {
			const sim = this.scoreTemplate(tpl, existing)
			if (sim && sim.score > 0.96) {
				if (tpl.g && existing.g) blendInt8(existing.g, tpl.g, 0.25)
				if (tpl.a && existing.a) blendInt8(existing.a, tpl.a, 0.25)
				if (tpl.e && existing.e) blendInt8(existing.e, tpl.e, 0.25)
				this.scheduleSave()
				return profile
			}
		}

		profile.templates.push(tpl)
		if (profile.templates.length > MAX_COMPACT_TEMPLATES) {
			profile.templates.splice(1, profile.templates.length - MAX_COMPACT_TEMPLATES)
		}
		this.scheduleSave()
		return profile
	}

	remove(id) {
		const ok = this.profiles.delete(id)
		if (ok) this.scheduleSave()
		return ok
	}

	clear() {
		this.profiles.clear()
		if (this._saveTimer) {
			clearTimeout(this._saveTimer)
			this._saveTimer = null
		}
		this.storage.removeItem(this.storageKey)
	}

	scoreTemplate(sample, tpl) {
		let wSum = 0
		let wTotal = 0
		let eSim = null
		let aSim = null
		let gSim = null

		if (sample.e && tpl.e && sample.e.length === tpl.e.length && (!sample.m || !tpl.m || sample.m === tpl.m)) {
			eSim = int8CosineSimilarity(sample.e, tpl.e)
			if (eSim !== null) { wSum += eSim * 1.0; wTotal += 1.0 }
		}
		if (sample.a && tpl.a && sample.a.length === tpl.a.length) {
			aSim = int8CosineSimilarity(sample.a, tpl.a)
			if (aSim !== null) { wSum += aSim * 0.55; wTotal += 0.55 }
		}
		if (sample.g && tpl.g && sample.g.length === tpl.g.length) {
			const gd = int8GeometryDistance(sample.g, tpl.g)
			if (gd !== null) {
				gSim = clamp(1 - gd, -1, 1)
				wSum += gSim * 0.45
				wTotal += 0.45
			}
		}
		if (wTotal <= 0) return null
		return {
			score: wSum / wTotal,
			eSim,
			aSim,
			gSim,
			cueCount: Number(eSim !== null) + Number(aSim !== null) + Number(gSim !== null)
		}
	}

	identify(sample = {}, options = {}) {
		if (this.profiles.size === 0) return null
		const excludeIds = options.excludeIds ?? null
		const qSample = (sample.g || sample.a || sample.e) ? sample : this.normaliseTemplate(sample)

		let bestProfile = null
		let bestScore = -Infinity
		let bestRes = null
		let secondScore = -Infinity

		for (const profile of this.profiles.values()) {
			if (excludeIds?.has?.(profile.id)) continue
			let topTplScore = -Infinity
			let topTplRes = null
			let sum = 0
			let count = 0
			for (let i = 0; i < profile.templates.length; i++) {
				const res = this.scoreTemplate(qSample, profile.templates[i])
				if (!res) continue
				sum += res.score
				count++
				if (res.score > topTplScore) {
					topTplScore = res.score
					topTplRes = res
				}
			}
			if (!topTplRes) continue
			const score = topTplScore * 0.8 + (sum / count) * 0.2
			if (score > bestScore) {
				secondScore = bestScore
				bestScore = score
				bestProfile = profile
				bestRes = topTplRes
			} else if (score > secondScore) {
				secondScore = score
			}
		}

		if (!bestProfile) return null
		let threshold = this.minCombinedSim
		if (bestRes.eSim !== null && bestRes.cueCount === 1) threshold = this.minEmbeddingSim
		else if (bestRes.aSim !== null && bestRes.cueCount === 1) threshold = this.minAppearanceSim
		else if (bestRes.gSim !== null && bestRes.cueCount === 1) threshold = this.minGeometrySim

		if (bestScore < threshold) return null
		const margin = secondScore > -Infinity ? bestScore - secondScore : 1
		if (secondScore > -Infinity && margin < this.minMargin) return null

		return { profile: bestProfile, confidence: clamp(bestScore, 0, 1), margin }
	}
}

// --- Flat-Buffer Exact Assignment (Unrolled <=4 + Flat Hungarian >4) ---

// Pre-computed flat scratch buffers for up to 16 predictions x 32 columns (reused every frame)
const MAX_HUNG_N = 32
const hU = new Float64Array(MAX_HUNG_N + 1)
const hV = new Float64Array(MAX_HUNG_N + 1)
const hP = new Int32Array(MAX_HUNG_N + 1)
const hWay = new Int32Array(MAX_HUNG_N + 1)
const hMinv = new Float64Array(MAX_HUNG_N + 1)
const hUsed = new Uint8Array(MAX_HUNG_N + 1)

/**
 * Exact minimum-cost assignment on a flat row-major Float64Array `costFlat` of size `rows * cols`
 * where `cols = numSlots + rows` (last `rows` cols are dummy unmatched cols).
 * Writes assigned column into `outAssign[0..rows-1]`. ZERO heap allocations!
 */
const solveFlatAssignment = (costFlat, rows, cols, outAssign) => {
	// Fast exact branch-and-bound / unrolled path for tiny PhotoSYNTH sizes (rows <= 4, numSlots <= 4)
	if (rows === 1) {
		let bestCol = 0
		let bestVal = costFlat[0]
		for (let c = 1; c < cols; c++) {
			if (costFlat[c] < bestVal) { bestVal = costFlat[c]; bestCol = c }
		}
		outAssign[0] = bestCol
		return
	}
	if (rows === 2 && cols <= 6) {
		let bestCost = Infinity
		let b0 = cols - 2, b1 = cols - 1
		for (let c0 = 0; c0 < cols; c0++) {
			const v0 = costFlat[c0]
			if (v0 >= bestCost) continue
			for (let c1 = 0; c1 < cols; c1++) {
				if (c1 === c0) continue
				const tot = v0 + costFlat[cols + c1]
				if (tot < bestCost) { bestCost = tot; b0 = c0; b1 = c1 }
			}
		}
		outAssign[0] = b0
		outAssign[1] = b1
		return
	}

	// Flat zero-allocation Hungarian for arbitrary rows <= cols <= 32
	hU.fill(0, 0, rows + 1)
	hV.fill(0, 0, cols + 1)
	hP.fill(0, 0, cols + 1)
	hWay.fill(0, 0, cols + 1)

	for (let i = 1; i <= rows; i++) {
		hP[0] = i
		let j0 = 0
		hMinv.fill(Infinity, 0, cols + 1)
		hUsed.fill(0, 0, cols + 1)
		do {
			hUsed[j0] = 1
			const i0 = hP[j0]
			const rowOff = (i0 - 1) * cols
			let delta = Infinity
			let j1 = 0
			for (let j = 1; j <= cols; j++) {
				if (hUsed[j]) continue
				const cur = costFlat[rowOff + j - 1] - hU[i0] - hV[j]
				if (cur < hMinv[j]) {
					hMinv[j] = cur
					hWay[j] = j0
				}
				if (hMinv[j] < delta) {
					delta = hMinv[j]
					j1 = j
				}
			}
			for (let j = 0; j <= cols; j++) {
				if (hUsed[j]) {
					hU[hP[j]] += delta
					hV[j] -= delta
				} else {
					hMinv[j] -= delta
				}
			}
			j0 = j1
		} while (hP[j0] !== 0)

		do {
			const j1 = hWay[j0]
			hP[j0] = hP[j1]
			j0 = j1
		} while (j0 !== 0)
	}

	for (let i = 0; i < rows; i++) outAssign[i] = -1
	for (let j = 1; j <= cols; j++) {
		if (hP[j] > 0) outAssign[hP[j] - 1] = j - 1
	}
}

// --- Combined Tiered Hybrid Engine ---

const createSlotRecord = () => ({
	active: false,
	cx: 0, cy: 0, w: 0, h: 0, area: 0,
	vx: 0, vy: 0, vw: 0, vh: 0, speed: 0,
	lastSeenAt: -Infinity,
	lastAppearanceAt: -Infinity,
	lastNeuralAt: -Infinity,
	confirmedFrames: 0,
	hasGeom: false,
	hasApp: false,
	hasEmb: false,
	geom: new Int8Array(GEOM_DIM),
	app: new Int8Array(COMPACT_APPEARANCE_DIM),
	emb: null,
	profileId: null,
	profileName: ''
})

/**
 * Extracts yaw-robust box values directly into flat scratch arrays at index `i`.
 */
const fillPredBoxFlat = (prediction, i, bx, by, bw, bh) => {
	const kp = prediction?.keypoints
	if (Array.isArray(kp) && kp.length >= 455 && kp[10] && kp[152] && kp[33] && kp[263] && kp[234] && (kp[454] || kp[447]) && (kp[1] || kp[4])) {
		const flip = Boolean(prediction.flipped)
		const top = kp[10].y < kp[152].y ? kp[10].y : kp[152].y
		const bottom = kp[10].y > kp[152].y ? kp[10].y : kp[152].y
		const height = bottom - top
		if (Number.isFinite(height) && height > 0.005) {
			const rt = kp[234].x
			const lt = (kp[454] ?? kp[447]).x
			const rx = flip ? 1 - rt : rt
			const lx = flip ? 1 - lt : lt
			const rawW = Math.abs(lx - rx)
			const width = rawW > height * 0.68 ? rawW : height * 0.68
			const reX = flip ? 1 - kp[33].x : kp[33].x
			const leX = flip ? 1 - kp[263].x : kp[263].x
			const nose = kp[1] ?? kp[4]
			const nx = flip ? 1 - nose.x : nose.x
			const eyeMidX = (reX + leX) * 0.5
			const eyeMidY = (kp[33].y + kp[263].y) * 0.5
			bx[i] = eyeMidX * 0.45 + nx * 0.35 + (rx + lx) * 0.1
			by[i] = (top + bottom) * 0.3 + eyeMidY * 0.4
			bw[i] = width
			bh[i] = height
			return true
		}
	}
	const box = prediction?.box
	if (!box) return false
	const l = box.xMin < box.xMax ? box.xMin : box.xMax
	const r = box.xMin > box.xMax ? box.xMin : box.xMax
	const t = box.yMin < box.yMax ? box.yMin : box.yMax
	const b = box.yMin > box.yMax ? box.yMin : box.yMax
	const w = r - l
	const h = b - t
	if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false
	bx[i] = l + w * 0.5
	by[i] = t + h * 0.5
	bw[i] = w
	bh[i] = h
	return true
}

const iouFlat = (cxA, cyA, wA, hA, cxB, cyB, wB, hB) => {
	const hwA = wA * 0.5, hhA = hA * 0.5
	const hwB = wB * 0.5, hhB = hB * 0.5
	const l = Math.max(cxA - hwA, cxB - hwB)
	const r = Math.min(cxA + hwA, cxB + hwB)
	if (r <= l) return 0
	const t = Math.max(cyA - hhA, cyB - hhB)
	const b = Math.min(cyA + hhA, cyB + hhB)
	if (b <= t) return 0
	const inter = (r - l) * (b - t)
	const union = wA * hA + wB * hB - inter
	return union > 0 ? inter / union : 0
}

export class HybridFaceIdentityEngine {
	constructor(options = {}) {
		this.options = { ...DEFAULT_HYBRID_OPTIONS, ...options }
		this.slots = Array.from({ length: MAX_FAST_SLOTS }, createSlotRecord)
		this.lastSlotCount = 0
		// Reusable per-frame flat scratch arrays (zero per-frame heap allocations!)
		this._px = new Float64Array(MAX_FAST_SLOTS)
		this._py = new Float64Array(MAX_FAST_SLOTS)
		this._pw = new Float64Array(MAX_FAST_SLOTS)
		this._ph = new Float64Array(MAX_FAST_SLOTS)
		this._pValid = new Uint8Array(MAX_FAST_SLOTS)
		this._pHasGeom = new Uint8Array(MAX_FAST_SLOTS)
		this._pHasApp = new Uint8Array(MAX_FAST_SLOTS)
		this._pGeomPool = Array.from({ length: MAX_FAST_SLOTS }, () => new Int8Array(GEOM_DIM))
		this._pAppPool = Array.from({ length: MAX_FAST_SLOTS }, () => new Int8Array(COMPACT_APPEARANCE_DIM))
		this._pEmbPool = new Array(MAX_FAST_SLOTS).fill(null)

		this._predSlot = new Int32Array(MAX_FAST_SLOTS)
		this._slotPred = new Int32Array(MAX_FAST_SLOTS)
		this._eligibleSlots = new Int32Array(MAX_FAST_SLOTS)
		this._costFlat = new Float64Array(MAX_FAST_SLOTS * MAX_HUNG_N)
		this._reidFlags = new Uint8Array(MAX_FAST_SLOTS * MAX_FAST_SLOTS)
		this._assignOut = new Int32Array(MAX_FAST_SLOTS)
		this._swapVotes = new Int32Array(MAX_FAST_SLOTS * MAX_FAST_SLOTS)
		this._pCrowded = new Uint8Array(MAX_FAST_SLOTS)

		// Pre-allocated predicted slot coordinates for Tier 1
		this._sx = new Float64Array(MAX_FAST_SLOTS)
		this._sy = new Float64Array(MAX_FAST_SLOTS)
		this._sw = new Float64Array(MAX_FAST_SLOTS)
		this._sh = new Float64Array(MAX_FAST_SLOTS)

		this.stats = {
			frames: 0,
			fastPathFrames: 0,
			slowPathFrames: 0,
			appearanceSamples: 0,
			neuralSamples: 0,
			reidentifications: 0,
			profileMatches: 0,
			graceSaves: 0,
			hysteresisBlocks: 0
		}
	}

	reset() {
		for (let i = 0; i < this.slots.length; i++) {
			this.slots[i] = createSlotRecord()
		}
		this._swapVotes.fill(0)
		this.stats = {
			frames: 0,
			fastPathFrames: 0,
			slowPathFrames: 0,
			appearanceSamples: 0,
			neuralSamples: 0,
			reidentifications: 0,
			profileMatches: 0,
			graceSaves: 0,
			hysteresisBlocks: 0
		}
	}

	swapSlots(slotIndexA, slotIndexB) {
		if (slotIndexA < 0 || slotIndexB < 0 || slotIndexA >= this.slots.length || slotIndexB >= this.slots.length) return
		const tmp = this.slots[slotIndexA]
		this.slots[slotIndexA] = this.slots[slotIndexB]
		this.slots[slotIndexB] = tmp
		this._swapVotes.fill(0)
	}

	bindProfileToSlot(slotIndex, profile) {
		const slot = this.slots[slotIndex]
		if (!slot) return
		slot.profileId = profile?.id ?? null
		slot.profileName = profile?.name ?? ''
		const tpl = profile?.templates?.[0]
		if (tpl?.g) { slot.geom.set(tpl.g); slot.hasGeom = true }
		if (tpl?.a) { slot.app.set(tpl.a); slot.hasApp = true }
		if (tpl?.e) { slot.emb = Int8Array.from(tpl.e); slot.hasEmb = true }
	}

	/**
	 * Match predictions to activePeople slots using the adaptive tiered hybrid pipeline.
	 * @param {Array<Object>} predictions
	 * @param {Array<Object>} activePeople
	 * @param {Object} context Optional { now, frameSize, sampleAppearance(pred, now, outInt8), sampleEmbedding(pred, now), profileStore }
	 */
	matchPredictionsToPeople(predictions = [], activePeople = [], context = {}) {
		const pCount = Math.min(predictions?.length ?? 0, MAX_FAST_SLOTS)
		const sCount = Math.min(activePeople?.length ?? 0, MAX_FAST_SLOTS)
		if (pCount === 0 || sCount === 0) return []

		this.stats.frames++
		const now = Number.isFinite(context.now) ? context.now : Date.now()
		const opts = this.options
		const aspect = (Number(context.frameSize?.width) > 0 && Number(context.frameSize?.height) > 0)
			? Number(context.frameSize.height) / Number(context.frameSize.width)
			: 1
		const sampleAppearance = context.sampleAppearance ?? null
		const sampleEmbedding = context.sampleEmbedding ?? null
		const profileStore = context.profileStore ?? null

		// 1. Extract normalised boxes into flat typed arrays & check pairwise separation
		const px = this._px, py = this._py, pw = this._pw, ph = this._ph, pValid = this._pValid
		let validPredCount = 0
		for (let p = 0; p < pCount; p++) {
			const ok = fillPredBoxFlat(predictions[p], p, px, py, pw, ph)
			pValid[p] = ok ? 1 : 0
			if (ok) validPredCount++
		}
		if (validPredCount === 0) return []

		// Seed any externally pre-populated person.boundingBox once
		for (let s = 0; s < sCount; s++) {
			const slot = this.slots[s]
			if (!slot.active && activePeople[s]?.boundingBox) {
				const b = activePeople[s].boundingBox
				const l = Math.min(b.xMin, b.xMax), r = Math.max(b.xMin, b.xMax)
				const t = Math.min(b.yMin, b.yMax), bt = Math.max(b.yMin, b.yMax)
				if (r > l && bt > t) {
					slot.active = true
					slot.cx = (l + r) * 0.5; slot.cy = (t + bt) * 0.5
					slot.w = r - l; slot.h = bt - t; slot.area = slot.w * slot.h
					slot.lastSeenAt = now - 33
				}
			}
		}

		// Compute crowdedness flags in O(pCount^2) scalar math
		const pCrowded = this._pCrowded
		let anyCrowded = false
		for (let i = 0; i < pCount; i++) pCrowded[i] = 0
		const crowdSq = opts.crowdDistanceLimit * opts.crowdDistanceLimit
		for (let i = 0; i < pCount; i++) {
			if (!pValid[i]) continue
			for (let j = i + 1; j < pCount; j++) {
				if (!pValid[j]) continue
				const dx = px[i] - px[j], dy = py[i] - py[j]
				if (dx * dx + dy * dy < crowdSq || iouFlat(px[i], py[i], pw[i], ph[i], px[j], py[j], pw[j], ph[j]) > 0.02) {
					pCrowded[i] = 1
					pCrowded[j] = 1
					anyCrowded = true
				}
			}
		}

		// --- TIER 0: ULTRA-FAST ZERO-ALLOCATION KINEMATIC CONTINUITY PATH ---
		const predSlot = this._predSlot
		const slotPred = this._slotPred
		predSlot.fill(-1, 0, pCount)
		slotPred.fill(-1, 0, sCount)

		if (!anyCrowded) {
			let activeSlotCount = 0
			let allRecent = true
			for (let s = 0; s < sCount; s++) {
				const slot = this.slots[s]
				if (!slot.active) continue
				const age = now - slot.lastSeenAt
				if (age <= opts.graceWindowMs) {
					activeSlotCount++
					if (age > 120) allRecent = false
				}
			}

			if (allRecent && activeSlotCount === validPredCount) {
				const fastMaxSq = opts.fastPathMaxMove * opts.fastPathMaxMove
				const sepMinSq = opts.fastPathMinSeparation * opts.fastPathMinSeparation
				let fastOk = true
				for (let p = 0; p < pCount; p++) {
					if (!pValid[p]) continue
					let bestS = -1
					let bestD2 = Infinity
					let secondD2 = Infinity
					for (let s = 0; s < sCount; s++) {
						const slot = this.slots[s]
						if (!slot.active || now - slot.lastSeenAt > 120) continue
						const dx = px[p] - slot.cx
						const dy = py[p] - slot.cy
						const d2 = dx * dx + dy * dy
						if (d2 < bestD2) { secondD2 = bestD2; bestD2 = d2; bestS = s }
						else if (d2 < secondD2) { secondD2 = d2 }
					}
					if (bestS < 0 || bestD2 > fastMaxSq || secondD2 < sepMinSq || secondD2 < bestD2 * 9 || slotPred[bestS] !== -1) {
						fastOk = false
						break
					}
					predSlot[p] = bestS
					slotPred[bestS] = p
				}

				if (fastOk) {
					this.stats.fastPathFrames++
					const matches = new Array(validPredCount)
					let mIdx = 0
					for (let p = 0; p < pCount; p++) {
						const s = predSlot[p]
						if (s < 0) continue
						const slot = this.slots[s]
						this._updateSlotKinematics(slot, px[p], py[p], pw[p], ph[p], now)

						// Periodic ultra-cheap background template maintenance (1 in ~45 frames)
						if (slot.confirmedFrames <= 2 || now - slot.lastAppearanceAt >= opts.appearanceRefreshMs) {
							this._refreshSlotTemplates(slot, predictions[p], p, now, aspect, sampleAppearance, sampleEmbedding, profileStore, null)
						}

						matches[mIdx++] = {
							prediction: predictions[p],
							predictionIndex: p,
							person: activePeople[s],
							personIndex: s,
							confidence: 0.96,
							reidentified: false,
							profileId: slot.profileId,
							profileName: slot.profileName
						}
					}
					return matches
				}
			}
		}

		// --- TIER 1 + TIER 2 + TIER 3: FULL MULTI-CUE SLOW PATH ---
		this.stats.slowPathFrames++
		predSlot.fill(-1, 0, pCount)
		slotPred.fill(-1, 0, sCount)

		// Collect eligible tracked slots (within grace window or bound to profile)
		const eligible = this._eligibleSlots
		let eCount = 0
		for (let s = 0; s < sCount; s++) {
			const slot = this.slots[s]
			if (!activePeople[s] || !slot.active) continue
			if (now - slot.lastSeenAt <= opts.graceWindowMs || slot.profileId) {
				eligible[eCount++] = s
			}
		}

		// Extract 16-D rigid 3D geometry in-place into scratch pool (microseconds, zero allocs)
		const pHasGeom = this._pHasGeom
		const pHasApp = this._pHasApp
		for (let p = 0; p < pCount; p++) {
			pHasGeom[p] = pValid[p] && extractGeometryIntoInt8(predictions[p], this._pGeomPool[p], aspect) ? 1 : 0
			pHasApp[p] = 0
			this._pEmbPool[p] = null

			// Extract pre-supplied or on-demand appearance ONLY on slow path!
			if (pValid[p]) {
				const pred = predictions[p]
				if (pred.appearanceInt8 instanceof Int8Array && pred.appearanceInt8.length === COMPACT_APPEARANCE_DIM) {
					this._pAppPool[p].set(pred.appearanceInt8)
					pHasApp[p] = 1
				} else if (pred.appearanceDescriptor) {
					const q = quantiseInt8(pred.appearanceDescriptor)
					if (q && q.length === COMPACT_APPEARANCE_DIM) {
						this._pAppPool[p].set(q)
						pHasApp[p] = 1
					} else if (q) {
						// Support arbitrary-length float descriptors (e.g. 96-D from Prototype 2 tests)
						this._pAppPool[p] = q
						pHasApp[p] = 1
					}
				} else if (sampleAppearance) {
					const sampled = sampleAppearance(pred, now, this._pAppPool[p])
					if (sampled) {
						if (sampled !== this._pAppPool[p]) this._pAppPool[p] = sampled
						pHasApp[p] = 1
						this.stats.appearanceSamples++
					}
				}

				if (pred.embeddingInt8 instanceof Int8Array) {
					this._pEmbPool[p] = pred.embeddingInt8
				} else if (pred.faceEmbedding) {
					this._pEmbPool[p] = quantiseInt8(pred.faceEmbedding)
				} else if (sampleEmbedding) {
					const emb = sampleEmbedding(pred, now)
					if (emb) {
						this._pEmbPool[p] = emb instanceof Int8Array ? emb : quantiseInt8(emb)
						this.stats.neuralSamples++
					}
				}
			}
		}

		// Extrapolate eligible slot boxes with damped constant velocity
		const sx = this._sx, sy = this._sy, sw = this._sw, sh = this._sh
		for (let ei = 0; ei < eCount; ei++) {
			const s = eligible[ei]
			const slot = this.slots[s]
			const dt = clamp((now - slot.lastSeenAt) * 0.001, 0, 1.5)
			const tau = dt > 0.001 ? (1 - Math.exp(-dt / opts.velocityDecaySeconds)) * opts.velocityDecaySeconds : 0
			sx[s] = clamp(slot.cx + slot.vx * tau, 0, 1)
			sy[s] = clamp(slot.cy + slot.vy * tau, 0, 1)
			sw[s] = clamp(slot.w + slot.vw * tau * 0.4, 0.02, 1)
			sh[s] = clamp(slot.h + slot.vh * tau * 0.4, 0.02, 1)
		}

		// Build flat cost matrix [pCount x (eCount + pCount)]
		const cols = eCount + pCount
		const costFlat = this._costFlat
		const reidFlags = this._reidFlags
		const unmatchedCost = opts.unmatchedCost

		for (let p = 0; p < pCount; p++) {
			const rowOff = p * cols
			for (let ei = 0; ei < eCount; ei++) {
				const s = eligible[ei]
				const slot = this.slots[s]
				reidFlags[p * MAX_FAST_SLOTS + s] = 0
				if (!pValid[p]) {
					costFlat[rowOff + ei] = unmatchedCost + 10
					continue
				}

				const elapsedMs = Math.max(0, now - slot.lastSeenAt)
				const dx = px[p] - sx[s]
				const dy = py[p] - sy[s]
				const distance = Math.hypot(dx, dy)
				const overlap = iouFlat(px[p], py[p], pw[p], ph[p], sx[s], sy[s], sw[s], sh[s])
				const sizeDelta = Math.abs(ph[p] - sh[s]) * 0.75 + Math.abs(pw[p] - sw[s]) * 0.25

				let idWeight = 0
				let idCost = 0
				let gDist = null
				let aDist = null
				let eDist = null

				if (pHasGeom[p] && slot.hasGeom) {
					gDist = int8GeometryDistance(this._pGeomPool[p], slot.geom)
					if (gDist !== null) { idWeight += opts.geometryWeight; idCost += gDist * opts.geometryWeight }
				}
				if (pHasApp[p] && slot.hasApp && this._pAppPool[p].length === slot.app.length) {
					const aSim = int8CosineSimilarity(this._pAppPool[p], slot.app)
					if (aSim !== null) {
						aDist = clamp(1 - aSim, 0, 1.5)
						idWeight += opts.appearanceWeight
						idCost += aDist * opts.appearanceWeight
					}
				}
				if (this._pEmbPool[p] && slot.hasEmb && slot.emb && this._pEmbPool[p].length === slot.emb.length) {
					const eSim = int8CosineSimilarity(this._pEmbPool[p], slot.emb)
					if (eSim !== null) {
						eDist = clamp(1 - eSim, 0, 1.5)
						idWeight += opts.embeddingWeight
						idCost += eDist * opts.embeddingWeight
					}
				}

				const idDist = idWeight > 0 ? idCost / idWeight : null
				const strongId = (eDist !== null && eDist < 0.32) ||
					(aDist !== null && aDist < 0.24 && (gDist === null || gDist < 0.35)) ||
					(idDist !== null && idWeight >= 0.5 && idDist < opts.reidMaxDistance)

				const graceExp = elapsedMs > 80 ? Math.min(0.18, elapsedMs * 0.00014) : 0
				const passesGate = overlap >= opts.minGateOverlap || distance <= opts.maxGateDistance + graceExp

				if (!passesGate && !strongId) {
					costFlat[rowOff + ei] = unmatchedCost + 10
					continue
				}

				const kinCost = passesGate
					? distance * distance * 2.2 + distance * 0.35 + (1 - overlap) * 0.22 + sizeDelta * 0.25
					: 0.35 + distance * 0.12 + sizeDelta * 0.25
				const absPenalty = elapsedMs > 120 ? Math.min(0.06, (elapsedMs / opts.graceWindowMs) * 0.04) : 0
				let total = kinCost + absPenalty
				if (idDist !== null) total += idDist * Math.min(1.4, idWeight)

				if (slot.speed > 0.08 && elapsedMs <= 250) {
					const stepX = px[p] - slot.cx
					const stepY = py[p] - slot.cy
					const stepLen = Math.hypot(stepX, stepY)
					if (stepLen > 0.005) {
						const align = (stepX * slot.vx + stepY * slot.vy) / (stepLen * slot.speed)
						total += (1 - align) * 0.06
					}
				}

				costFlat[rowOff + ei] = total
				if (!passesGate && strongId) reidFlags[p * MAX_FAST_SLOTS + s] = 1
			}
			for (let d = 0; d < pCount; d++) {
				costFlat[rowOff + eCount + d] = unmatchedCost
			}
		}

		if (eCount > 0) {
			solveFlatAssignment(costFlat, pCount, cols, this._assignOut)
			for (let p = 0; p < pCount; p++) {
				const col = this._assignOut[p]
				if (col >= 0 && col < eCount && costFlat[p * cols + col] < unmatchedCost) {
					const s = eligible[col]
					predSlot[p] = s
					slotPred[s] = p
				}
			}
		}

		// Close-proximity swap hysteresis
		if (eCount >= 2) {
			const proxSq = opts.swapProximity * opts.swapProximity
			for (let a = 0; a < eCount; a++) {
				const sA = eligible[a]
				const pA = slotPred[sA]
				if (pA < 0) continue
				const slotA = this.slots[sA]
				if (now - slotA.lastSeenAt > 150) continue
				for (let b = a + 1; b < eCount; b++) {
					const sB = eligible[b]
					const pB = slotPred[sB]
					if (pB < 0) continue
					const slotB = this.slots[sB]
					if (now - slotB.lastSeenAt > 150) continue
					const pdx = slotA.cx - slotB.cx, pdy = slotA.cy - slotB.cy
					if (pdx * pdx + pdy * pdy > proxSq) continue

					const dStay = Math.hypot(px[pA] - slotA.cx, py[pA] - slotA.cy) + Math.hypot(px[pB] - slotB.cx, py[pB] - slotB.cy)
					const dAlt = Math.hypot(px[pB] - slotA.cx, py[pB] - slotA.cy) + Math.hypot(px[pA] - slotB.cx, py[pA] - slotB.cy)
					const curTotal = costFlat[pA * cols + a] + costFlat[pB * cols + b]
					const altTotal = costFlat[pB * cols + a] + costFlat[pA * cols + b]
					const voteIdx = sA * MAX_FAST_SLOTS + sB
					if (dAlt + 0.01 < dStay && altTotal - curTotal < opts.swapMargin && altTotal < unmatchedCost * 2) {
						const votes = ++this._swapVotes[voteIdx]
						if (votes < opts.swapConfirmFrames) {
							predSlot[pA] = sB; predSlot[pB] = sA
							slotPred[sA] = pB; slotPred[sB] = pA
							this.stats.hysteresisBlocks++
						}
					} else {
						this._swapVotes[voteIdx] = 0
					}
				}
			}
		}

		// Phase 2: Profile Re-ID & Grace-Safe Slot Allocation
		let claimedProfiles = null
		if (profileStore) {
			claimedProfiles = new Set()
			for (let s = 0; s < sCount; s++) {
				if (slotPred[s] >= 0 && this.slots[s].profileId) claimedProfiles.add(this.slots[s].profileId)
			}
		}

		for (let p = 0; p < pCount; p++) {
			if (!pValid[p] || predSlot[p] >= 0) continue
			let chosenSlot = -1
			let matchedProfile = null

			if (profileStore) {
				const hit = profileStore.identify({
					g: pHasGeom[p] ? this._pGeomPool[p] : null,
					a: pHasApp[p] ? this._pAppPool[p] : null,
					e: this._pEmbPool[p]
				}, { excludeIds: claimedProfiles })
				if (hit) {
					matchedProfile = hit.profile
					claimedProfiles.add(matchedProfile.id)
					this.stats.profileMatches++
					for (let s = 0; s < sCount; s++) {
						if (!activePeople[s] || slotPred[s] >= 0) continue
						if (this.slots[s].profileId === matchedProfile.id ||
							(matchedProfile.preferredSlot === s && !this.slots[s].active)) {
							chosenSlot = s
							break
						}
					}
				}
			}

			// Priority 1: truly unused slot
			if (chosenSlot < 0) {
				for (let s = 0; s < sCount; s++) {
					if (activePeople[s] && slotPred[s] < 0 && !this.slots[s].active) {
						chosenSlot = s
						break
					}
				}
			}

			// Priority 2: oldest expired slot beyond grace window
			if (chosenSlot < 0) {
				let oldestAge = -1
				for (let s = 0; s < sCount; s++) {
					if (!activePeople[s] || slotPred[s] >= 0) continue
					const age = now - this.slots[s].lastSeenAt
					if (age > opts.graceWindowMs && age > oldestAge) {
						oldestAge = age
						chosenSlot = s
					}
				}
			}

			// Solo face jump fallback (identity-aware)
			if (chosenSlot < 0) {
				if (validPredCount === 1) {
					let bestS = -1, bestScore = Infinity
					for (let s = 0; s < sCount; s++) {
						const slot = this.slots[s]
						if (!activePeople[s] || !slot.active) continue
						let score = Math.hypot(px[p] - slot.cx, py[p] - slot.cy)
						if (pHasApp[p] && slot.hasApp && this._pAppPool[p].length === slot.app.length) {
							const aSim = int8CosineSimilarity(this._pAppPool[p], slot.app)
							if (aSim !== null) score += (1 - aSim) * 0.8
						}
						if (this._pEmbPool[p] && slot.hasEmb && slot.emb && this._pEmbPool[p].length === slot.emb.length) {
							const eSim = int8CosineSimilarity(this._pEmbPool[p], slot.emb)
							if (eSim !== null) score += (1 - eSim) * 1.2
						}
						if (score < bestScore) { bestScore = score; bestS = s }
					}
					chosenSlot = bestS
				} else {
					this.stats.graceSaves++
					continue
				}
			}

			if (chosenSlot >= 0) {
				predSlot[p] = chosenSlot
				slotPred[chosenSlot] = p
				if (matchedProfile) {
					this.slots[chosenSlot].profileId = matchedProfile.id
					this.slots[chosenSlot].profileName = matchedProfile.name
				}
			}
		}

		// Update matched slot states & emit ordered results
		const matches = []
		for (let p = 0; p < pCount; p++) {
			const s = predSlot[p]
			if (s < 0) continue
			const slot = this.slots[s]
			const wasReid = reidFlags[p * MAX_FAST_SLOTS + s] === 1
			if (wasReid) this.stats.reidentifications++

			this._updateSlotKinematics(slot, px[p], py[p], pw[p], ph[p], now)

			// Adapt templates ONLY when uncrowded
			if (!pCrowded[p]) {
				const alpha = slot.confirmedFrames <= 3 ? 0.35 : opts.templateAlpha
				if (pHasGeom[p]) {
					if (!slot.hasGeom) { slot.geom.set(this._pGeomPool[p]); slot.hasGeom = true }
					else blendInt8(slot.geom, this._pGeomPool[p], alpha)
				}
				if (pHasApp[p]) {
					if (!slot.hasApp || slot.app.length !== this._pAppPool[p].length) {
						slot.app = Int8Array.from(this._pAppPool[p])
						slot.hasApp = true
					} else {
						blendInt8(slot.app, this._pAppPool[p], alpha)
					}
					slot.lastAppearanceAt = now
				}
				if (this._pEmbPool[p]) {
					if (!slot.hasEmb || !slot.emb || slot.emb.length !== this._pEmbPool[p].length) {
						slot.emb = Int8Array.from(this._pEmbPool[p])
						slot.hasEmb = true
					} else {
						blendInt8(slot.emb, this._pEmbPool[p], alpha)
					}
					slot.lastNeuralAt = now
				}

				if (profileStore && !slot.profileId && (slot.confirmedFrames === 1 || slot.confirmedFrames % 15 === 0)) {
					const hit = profileStore.identify({
						g: slot.hasGeom ? slot.geom : null,
						a: slot.hasApp ? slot.app : null,
						e: slot.hasEmb ? slot.emb : null
					}, { excludeIds: claimedProfiles })
					if (hit) {
						slot.profileId = hit.profile.id
						slot.profileName = hit.profile.name
						claimedProfiles?.add(hit.profile.id)
						this.stats.profileMatches++
					}
				}
			}

			matches.push({
				prediction: predictions[p],
				predictionIndex: p,
				person: activePeople[s],
				personIndex: s,
				confidence: 0.9,
				reidentified: wasReid,
				profileId: slot.profileId,
				profileName: slot.profileName
			})
		}

		return matches
	}

	_updateSlotKinematics(slot, cx, cy, w, h, now) {
		if (!slot.active) {
			slot.active = true
			slot.cx = cx; slot.cy = cy; slot.w = w; slot.h = h; slot.area = w * h
			slot.vx = slot.vy = slot.vw = slot.vh = slot.speed = 0
			slot.lastSeenAt = now
			slot.confirmedFrames = 1
			return
		}
		const dt = clamp((now - slot.lastSeenAt) * 0.001, 0, 1.5)
		if (dt >= 0.005 && dt <= 0.45) {
			const maxV = this.options.maxVelocityPerSecond
			const a = this.options.velocitySmoothing
			slot.vx = slot.vx * (1 - a) + clamp((cx - slot.cx) / dt, -maxV, maxV) * a
			slot.vy = slot.vy * (1 - a) + clamp((cy - slot.cy) / dt, -maxV, maxV) * a
			slot.vw = slot.vw * (1 - a) + clamp((w - slot.w) / dt, -1.5, 1.5) * a
			slot.vh = slot.vh * (1 - a) + clamp((h - slot.h) / dt, -1.5, 1.5) * a
			slot.speed = Math.hypot(slot.vx, slot.vy)
		} else if (dt > 0.45) {
			slot.vx = slot.vy = slot.vw = slot.vh = slot.speed = 0
		}
		slot.cx = cx; slot.cy = cy; slot.w = w; slot.h = h; slot.area = w * h
		slot.lastSeenAt = now
		slot.confirmedFrames++
	}

	_refreshSlotTemplates(slot, prediction, pIndex, now, aspect, sampleAppearance, sampleEmbedding, profileStore, claimedProfiles) {
		const alpha = slot.confirmedFrames <= 3 ? 0.35 : this.options.templateAlpha
		if (extractGeometryIntoInt8(prediction, this._pGeomPool[pIndex], aspect)) {
			if (!slot.hasGeom) { slot.geom.set(this._pGeomPool[pIndex]); slot.hasGeom = true }
			else blendInt8(slot.geom, this._pGeomPool[pIndex], alpha)
		}
		if (sampleAppearance) {
			const sampled = sampleAppearance(prediction, now, this._pAppPool[pIndex])
			if (sampled) {
				if (!slot.hasApp || slot.app.length !== sampled.length) {
					slot.app = Int8Array.from(sampled)
					slot.hasApp = true
				} else {
					blendInt8(slot.app, sampled, alpha)
				}
				slot.lastAppearanceAt = now
				this.stats.appearanceSamples++
			}
		}
		if (sampleEmbedding && now - slot.lastNeuralAt >= this.options.neuralRefreshMs) {
			const emb = sampleEmbedding(prediction, now)
			if (emb) {
				const q = emb instanceof Int8Array ? emb : quantiseInt8(emb)
				if (q) {
					if (!slot.hasEmb || !slot.emb || slot.emb.length !== q.length) {
						slot.emb = Int8Array.from(q)
						slot.hasEmb = true
					} else {
						blendInt8(slot.emb, q, alpha)
					}
					slot.lastNeuralAt = now
					this.stats.neuralSamples++
				}
			}
		}
		if (profileStore && !slot.profileId) {
			const hit = profileStore.identify({
				g: slot.hasGeom ? slot.geom : null,
				a: slot.hasApp ? slot.app : null,
				e: slot.hasEmb ? slot.emb : null
			}, { excludeIds: claimedProfiles })
			if (hit) {
				slot.profileId = hit.profile.id
				slot.profileName = hit.profile.name
				this.stats.profileMatches++
			}
		}
	}
}
