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
import {
	extractGeometryInt8,
	int8CosineSimilarity,
	int8GeometryDistance,
	quantiseGeometryInt8,
	quantiseInt8
} from '../../packages/photosynth/src/matcher.js'

const STORAGE_KEY = 'photosynth.faceProfiles.compact.v1'
const MAX_TEMPLATES = 5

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

const blendInt8InPlace = (target, sample, alpha = 0.35) => {
	const keep = 1 - alpha
	for (let i = 0; i < target.length; i++) {
		const cur = target[i]
		const next = sample[i]
		if (cur === next) continue
		let blended = Math.round(clamp(cur * keep + next * alpha, -127, 127))
		// Guarantee at least a 1-unit step toward the sample when small deltas would otherwise round away
		if (blended === cur) blended = cur + (next > cur ? 1 : -1)
		target[i] = clamp(blended, -127, 127)
	}
}

/**
 * Extract the 16-byte Int8 rigid 3D craniofacial descriptor directly from a Person's prediction.
 */
export const extractProfileGeometryInt8 = (prediction, frameSize = null) =>
	extractGeometryInt8(prediction, frameSize)

const PROFILE_OPTION_KEYS = [
	'octaveLow', 'octaveHigh',
	'mouthDynamicsOverride', 'lipRangeOverride',
	'headNoteRangeOverride', 'headVerticalRangeOverride', 'headPoseSmoothing',
	'strumRootController', 'strumStrings', 'strumQuantise',
	'movementRoutes',
	'autoRepeat', 'repetitionRate', 'mouthRepeatRate',
	'instrumentGestures', 'stereoPan',
	'midiDevice', 'midiPort',
	'emojiMood', 'showChordNames', 'pitchBend',
	'drawOutline', 'drawEyes', 'drawNose',
	'eyebrowStyle', 'lipStyle', 'noteParticleGraphics', 'showPointsOverride'
]

/**
 * Snapshot a Person's musical & accessibility preferences for local profile recall.
 * Never includes private camera imagery; stays strictly local.
 */
export const snapshotPersonProfileSettings = person => {
	if (!person) return {}
	const opts = person.options ?? {}
	const snapshot = {
		instrumentType: person.instrumentType ?? opts.defaultInstrument,
		preset: person.activePresetIndex >= 0 ? person.activePresetIndex : opts.defaultPreset,
		playMode: opts.playMode,
		inputMode: person.inputMode ?? opts.inputMode,
		noteSequence: person.noteSequence ?? opts.noteSequence
	}
	const voicePatch = person.activeInstrument?.instruments?.[0]?.host
		? person.activeInstrument.instruments[0].patch
		: undefined
	if (voicePatch !== undefined) snapshot.voicePatch = voicePatch
	for (const key of PROFILE_OPTION_KEYS) {
		if (opts[key] !== undefined) snapshot[key] = opts[key]
	}
	return snapshot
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
	for (const key of PROFILE_OPTION_KEYS) {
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
	if (cfg.voicePatch !== undefined && person.activeInstrument?.instruments?.[0]?.host) {
		await person.setPanelAction?.('voicePatch', cfg.voicePatch)
	} else if (cfg.instrumentType && person.instrumentType && cfg.instrumentType !== person.instrumentType) {
		await person.setInstrumentType?.(cfg.instrumentType)
	}
	if (Number.isInteger(cfg.preset) && cfg.preset >= 0 && person.activePresetIndex !== cfg.preset) {
		await person.loadPreset?.(cfg.preset)
	}
	// Always dirty the panel so option controls (octaves, input mode, ranges, visuals)
	// update even when the instrument type and preset stayed the same.
	person.isInstrumentPanelDirty = true
	if (person.isFormShowing) {
		await person.refreshInstrumentPanelIfDirty?.()
	}
	return true
}

const createMemoryStorage = () => {
	const map = new Map()
	return {
		volatile: true,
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
			this.persistenceFailed = !!this.storage.volatile
		} catch {
			this.persistenceFailed = true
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
					if (tpl.e && !old.e) {
						old.e = tpl.e
						old.m = tpl.m
					} else if (tpl.e && old.e) {
						if (tpl.m !== old.m || tpl.e.length !== old.e.length) continue
						blendInt8InPlace(old.e, tpl.e, 0.25)
					}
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
		this.storage.removeItem(this.storageKey)
		this.profiles.clear()
		if (this._saveTimer) {
			clearTimeout(this._saveTimer)
			this._saveTimer = null
		}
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
