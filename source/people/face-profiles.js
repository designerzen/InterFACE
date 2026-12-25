/**
 * Production Lightweight Local Face Profile Store (Int8 + Base64)
 *
 * Stores named player profiles strictly on-device in localStorage (zero photos,
 * never exported to shareable URLs). Each profile holds:
 *   - name (player display name)
 *   - preferredSlot (0..3)
 *   - settings (instrument type, preset, play mode, input mode, octaves, etc.)
 *   - up to 5 compact pose templates:
 *       * g: 16-byte Int8 rigid 3D craniofacial geometry descriptor
 *       * a: 46-byte Int8 hair/face/torso + 4x4 luminance appearance descriptor
 *       * e: optional Int8 neural face embedding
 *
 * Total size: ~1.5 KB per full 5-pose profile (~30 KB for 20 workshop musicians).
 */

import { extractCompactAppearance } from './face-appearance.js'

const STORAGE_KEY = 'photosynth.faceProfiles.compact.v1'
const MAX_TEMPLATES = 5
const GEOM_DIM = 16

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v)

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

const quantiseInt8 = vector => {
	if (!vector || !vector.length) return null
	if (vector instanceof Int8Array) return Int8Array.from(vector)
	let maxAbs = 0
	for (let i = 0; i < vector.length; i++) {
		const a = Math.abs(vector[i])
		if (a > maxAbs) maxAbs = a
	}
	if (!Number.isFinite(maxAbs) || maxAbs < 1e-8) return null
	const inv = 127 / maxAbs
	const out = new Int8Array(vector.length)
	for (let i = 0; i < vector.length; i++) out[i] = Math.round(clamp(vector[i] * inv, -127, 127))
	return out
}

const quantiseGeometryInt8 = vector => {
	if (!vector || !vector.length) return null
	if (vector instanceof Int8Array) return Int8Array.from(vector)
	const out = new Int8Array(vector.length)
	for (let i = 0; i < vector.length; i++) out[i] = Math.round(clamp(vector[i] * 100 - 127, -127, 127))
	return out
}

const int8CosineSimilarity = (a, b) => {
	if (!a || !b || a.length !== b.length || a.length === 0) return null
	let dot = 0, na = 0, nb = 0
	for (let i = 0; i < a.length; i++) {
		const va = a[i], vb = b[i]
		dot += va * vb
		na += va * va
		nb += vb * vb
	}
	const denom = Math.sqrt(na * nb)
	return denom > 1e-6 ? clamp(dot / denom, -1, 1) : null
}

const int8GeometryDistance = (a, b) => {
	if (!a || !b || a.length !== b.length || a.length === 0) return null
	let sumSq = 0
	for (let i = 0; i < a.length; i++) {
		const d = a[i] - b[i]
		sumSq += d * d
	}
	return clamp(Math.sqrt(sumSq / a.length) * 0.05, 0, 1.5)
}

const blendInt8InPlace = (target, sample, alpha = 0.25) => {
	const keep = 1 - alpha
	for (let i = 0; i < target.length; i++) {
		target[i] = Math.round(clamp(target[i] * keep + sample[i] * alpha, -127, 127))
	}
}

const dist3D = (a, b, aspect) => Math.hypot(
	(a.x ?? 0) - (b.x ?? 0),
	((a.y ?? 0) - (b.y ?? 0)) * aspect,
	(a.z ?? 0) - (b.z ?? 0)
)

/**
 * Extract the 16-byte Int8 rigid 3D craniofacial descriptor directly from a Person's prediction.
 */
export const extractProfileGeometryInt8 = (prediction, frameSize = null) => {
	if (prediction?.geometryInt8 instanceof Int8Array && prediction.geometryInt8.length === GEOM_DIM) {
		return Int8Array.from(prediction.geometryInt8)
	}
	const kp = prediction?.keypoints
	if (!Array.isArray(kp) || kp.length < 455) return null
	const rOuter = kp[33], lOuter = kp[263], rInner = kp[133], lInner = kp[362]
	const bridge = kp[168], noseTip = kp[1] ?? kp[4], subnasale = kp[2]
	const rAlar = kp[98], lAlar = kp[327], forehead = kp[10]
	const rTemple = kp[234], lTemple = kp[454] ?? kp[447]
	const rUpper = kp[127], lUpper = kp[356], rCheek = kp[50], lCheek = kp[280]
	if (!rOuter || !lOuter || !rInner || !lInner || !bridge || !noseTip || !subnasale ||
		!rAlar || !lAlar || !forehead || !rTemple || !lTemple || !rUpper || !lUpper || !rCheek || !lCheek) {
		return null
	}
	const aspect = (Number(frameSize?.width) > 0 && Number(frameSize?.height) > 0)
		? Number(frameSize.height) / Number(frameSize.width)
		: 1
	const iod = dist3D(rOuter, lOuter, aspect)
	if (!Number.isFinite(iod) || iod < 0.01) return null
	const inv = 1 / iod
	const ex = (rOuter.x + rInner.x + lInner.x + lOuter.x) * 0.25
	const ey = (rOuter.y + rInner.y + lInner.y + lOuter.y) * 0.25
	const ez = ((rOuter.z ?? 0) + (rInner.z ?? 0) + (lInner.z ?? 0) + (lOuter.z ?? 0)) * 0.25
	const eyeToNose = Math.hypot(ex - noseTip.x, (ey - noseTip.y) * aspect, ez - (noseTip.z ?? 0)) * inv
	const templeW = dist3D(rTemple, lTemple, aspect)
	const upperFaceH = dist3D(forehead, subnasale, aspect)
	const q = v => Math.round(clamp(v * 100 - 127, -127, 127))
	return Int8Array.from([
		q(dist3D(rInner, lInner, aspect) * inv),
		q(0.5 * (dist3D(rOuter, rInner, aspect) + dist3D(lOuter, lInner, aspect)) * inv),
		q(eyeToNose),
		q(dist3D(bridge, subnasale, aspect) * inv),
		q(dist3D(rAlar, lAlar, aspect) * inv),
		q(dist3D(noseTip, subnasale, aspect) * inv),
		q(dist3D(forehead, bridge, aspect) * inv),
		q(templeW * inv),
		q(dist3D(rUpper, lUpper, aspect) * inv),
		q(dist3D(rCheek, lCheek, aspect) * inv),
		q(0.5 * (dist3D(rOuter, rTemple, aspect) + dist3D(lOuter, lTemple, aspect)) * inv),
		q(0.5 * (dist3D(rOuter, rAlar, aspect) + dist3D(lOuter, lAlar, aspect)) * inv),
		q(0.5 * (dist3D(rInner, noseTip, aspect) + dist3D(lInner, noseTip, aspect)) * inv),
		q(templeW > 1e-4 ? upperFaceH / templeW : 0),
		q(0.5 * (dist3D(forehead, rOuter, aspect) + dist3D(forehead, lOuter, aspect)) * inv),
		q(0.5 * (dist3D(rCheek, noseTip, aspect) + dist3D(lCheek, noseTip, aspect)) * inv)
	])
}

/**
 * Snapshot a Person's musical & accessibility preferences for local profile recall.
 * Never includes private camera imagery; stays strictly local.
 */
export const snapshotPersonProfileSettings = person => {
	if (!person) return {}
	const opts = person.options ?? {}
	return {
		instrumentType: person.instrumentType ?? opts.defaultInstrument,
		preset: person.activePresetIndex >= 0 ? person.activePresetIndex : opts.defaultPreset,
		playMode: opts.playMode,
		inputMode: person.inputMode ?? opts.inputMode,
		noteSequence: person.noteSequence ?? opts.noteSequence,
		octaveLow: opts.octaveLow,
		octaveHigh: opts.octaveHigh,
		autoRepeat: opts.autoRepeat,
		repetitionRate: opts.repetitionRate,
		mouthRepeatRate: opts.mouthRepeatRate,
		instrumentGestures: opts.instrumentGestures,
		stereoPan: opts.stereoPan,
		eyebrowStyle: opts.eyebrowStyle,
		lipStyle: opts.lipStyle
	}
}

/**
 * Apply a stored player profile (name + instrument + options) onto a live Person instance.
 */
export const applyProfileToPerson = async (person, profile) => {
	if (!person || !profile) return false
	person.matchedProfileId = profile.id
	if (profile.name) person.setDisplayName?.(profile.name)

	const cfg = profile.settings ?? {}
	const optionUpdates = {}
	for (const key of [
		'octaveLow', 'octaveHigh', 'autoRepeat', 'repetitionRate', 'mouthRepeatRate',
		'instrumentGestures', 'stereoPan', 'eyebrowStyle', 'lipStyle'
	]) {
		if (cfg[key] !== undefined) optionUpdates[key] = cfg[key]
	}
	if (Object.keys(optionUpdates).length) {
		person.setOptions?.(optionUpdates)
	}
	if (cfg.noteSequence && person.noteSequence !== cfg.noteSequence) {
		person.setNoteSequence?.(cfg.noteSequence)
	}
	if (cfg.inputMode !== undefined && person.inputMode !== cfg.inputMode) {
		try { person.inputMode = cfg.inputMode } catch { /* ignore invalid legacy value */ }
	}
	if (cfg.playMode && person.options?.playMode !== cfg.playMode) {
		person.setPlayMode?.(cfg.playMode)
	}
	if (cfg.instrumentType && person.instrumentType && cfg.instrumentType !== person.instrumentType) {
		await person.setInstrumentType?.(cfg.instrumentType)
	}
	if (Number.isInteger(cfg.preset) && cfg.preset >= 0 && person.activePresetIndex !== cfg.preset) {
		await person.loadPreset?.(cfg.preset)
	}
	person.markInstrumentPanelDirty?.()
	if (person.isFormShowing) {
		await person.refreshInstrumentPanelIfDirty?.()
	}
	return true
}

const createMemoryStorage = () => {
	const map = new Map()
	return {
		getItem: k => (map.has(k) ? map.get(k) : null),
		setItem: (k, v) => map.set(k, String(v)),
		removeItem: k => map.delete(k)
	}
}

const resolveDefaultStorage = () => {
	try {
		if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage
	} catch {
		// Sandboxed / private mode fallback
	}
	return createMemoryStorage()
}

export class PlayerProfileStore {
	constructor(options = {}) {
		this.storageKey = options.storageKey ?? STORAGE_KEY
		this.storage = options.storage ?? resolveDefaultStorage()
		this.saveDebounceMs = options.saveDebounceMs ?? 150
		this.minEmbeddingSim = options.minEmbeddingSim ?? 0.68
		this.minAppearanceSim = options.minAppearanceSim ?? 0.78
		this.minGeometrySim = options.minGeometrySim ?? 0.80
		this.minCombinedSim = options.minCombinedSim ?? 0.75
		this.minMargin = options.minMargin ?? 0.04
		// Higher than recognition: merging two people into one profile can't be undone
		this.minSamePersonSim = options.minSamePersonSim ?? 0.85
		this.profiles = new Map()
		this._saveTimer = null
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
				this.profiles.set(String(entry.i), {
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
			// Ignore malformed storage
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
		const encoded = this.serialise()
		try {
			this.storage.setItem(this.storageKey, encoded)
		} catch {
			// Storage full or restricted
		}
		return encoded
	}

	scheduleSave() {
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

	findByName(name) {
		const target = typeof name === 'string' ? name.trim().toLowerCase() : ''
		if (!target) return null
		for (const profile of this.profiles.values()) {
			if (profile.name.toLowerCase() === target) return profile
		}
		return null
	}

	normaliseTemplate(sample = {}) {
		const g = sample.g instanceof Int8Array ? Int8Array.from(sample.g)
			: sample.geometryInt8 instanceof Int8Array ? Int8Array.from(sample.geometryInt8)
			: sample.geometry ? quantiseGeometryInt8(sample.geometry) : null
		const a = sample.a instanceof Int8Array ? Int8Array.from(sample.a)
			: sample.appearanceInt8 instanceof Int8Array ? Int8Array.from(sample.appearanceInt8)
			: sample.appearance ? quantiseInt8(sample.appearance) : null
		const e = sample.e instanceof Int8Array ? Int8Array.from(sample.e)
			: sample.embeddingInt8 instanceof Int8Array ? Int8Array.from(sample.embeddingInt8)
			: sample.embedding ? quantiseInt8(sample.embedding) : null
		return { g, a, e, m: sample.m ?? sample.embeddingModel ?? null }
	}

	/**
	 * Whether a sample looks like the person already saved in a profile.
	 */
	matchesProfile(profile, tpl) {
		return profile.templates.length === 0 ||
			profile.templates.some(saved => this.scoreTemplate(tpl, saved)?.score >= this.minSamePersonSim)
	}

	/**
	 * Enrol a new profile or update an existing profile (by id or case-insensitive name),
	 * merging near-duplicate pose templates automatically to stay compact. A name on its
	 * own never merges faces that look different; linking the profile first (by id) does.
	 */
	saveProfile({ id = null, name, sample = {}, preferredSlot, settings = {} } = {}) {
		const cleanName = typeof name === 'string' ? name.trim().slice(0, 60) : ''
		if (!cleanName) throw new Error('Enter a player name first')
		const tpl = this.normaliseTemplate(sample)
		if (!tpl.g && !tpl.a && !tpl.e) {
			throw new Error('Face must be visible to remember this player')
		}

		const linked = this.profiles.get(id) ?? null
		const namesake = this.findByName(cleanName)
		let existing = linked
		if (namesake && namesake !== linked) {
			if (!this.matchesProfile(namesake, tpl)) {
				throw new Error(`A different face is saved as ${namesake.name}. Use another name, or pick ${namesake.name} under Face profile first to add this look.`)
			}
			existing = namesake
		} else if (linked && !namesake && !this.matchesProfile(linked, tpl)) {
			// A new name and a new face: somebody else, not the linked player renamed
			existing = null
		}
		if (existing) {
			existing.name = cleanName
			if (Number.isInteger(preferredSlot)) existing.preferredSlot = preferredSlot
			if (settings && Object.keys(settings).length) {
				existing.settings = { ...existing.settings, ...settings }
			}
			let merged = false
			for (const old of existing.templates) {
				const sim = this.scoreTemplate(tpl, old)
				if (sim && sim.score > 0.96) {
					if (tpl.g && old.g) blendInt8InPlace(old.g, tpl.g, 0.25)
					if (tpl.a && old.a && tpl.a.length === old.a.length) blendInt8InPlace(old.a, tpl.a, 0.25)
					if (tpl.e && old.e && tpl.e.length === old.e.length) blendInt8InPlace(old.e, tpl.e, 0.25)
					merged = true
					break
				}
			}
			if (!merged) {
				existing.templates.push(tpl)
				if (existing.templates.length > MAX_TEMPLATES) {
					existing.templates.splice(1, existing.templates.length - MAX_TEMPLATES)
				}
			}
			this.scheduleSave()
			return { profile: existing, updated: true }
		}

		const newId = (linked ? null : id) ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
		const profile = {
			id: newId,
			name: cleanName,
			preferredSlot: Number.isInteger(preferredSlot) ? preferredSlot : undefined,
			settings: { ...settings },
			templates: [tpl]
		}
		this.profiles.set(newId, profile)
		this.scheduleSave()
		return { profile, updated: false }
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
		let wSum = 0, wTotal = 0
		let eSim = null, aSim = null, gSim = null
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
			eSim, aSim, gSim,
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
			let topScore = -Infinity
			let topRes = null
			let sum = 0, count = 0
			for (let i = 0; i < profile.templates.length; i++) {
				const res = this.scoreTemplate(qSample, profile.templates[i])
				if (!res) continue
				sum += res.score
				count++
				if (res.score > topScore) { topScore = res.score; topRes = res }
			}
			if (!topRes) continue
			const score = topScore * 0.8 + (sum / count) * 0.2
			if (score > bestScore) {
				secondScore = bestScore
				bestScore = score
				bestProfile = profile
				bestRes = topRes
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

export { extractCompactAppearance }
