/**
 * Prototype 3a: Persistent Local Named Player Profile Store
 *
 * Stores named musician profiles locally (no photos required, never exported
 * to shareable URLs) with multi-pose biometric/appearance templates and their
 * personal instrument & control preferences.
 *
 * Supports three tiers of cues seamlessly:
 *   - Neural face embeddings (e.g. MobileFaceNet 128-D / MediaPipe ImageEmbedder)
 *   - 3D rigid craniofacial geometry descriptors (16-D, pose-invariant)
 *   - Session visual appearance descriptors (96-D, hair/skin/torso/patch)
 *
 * Includes both minimum similarity gating AND top-1 vs top-2 margin gating so
 * unfamiliar visitors stay "Guest" instead of stealing a saved profile.
 */

import { cosineSimilarity, geometryDistance, l2Normalise } from './face-identity-tracker.js'
import { appearanceDistance } from './face-identity-appearance.js'

const DEFAULT_STORAGE_KEY = 'photosynth.faceProfiles.v1'
const MAX_TEMPLATES_PER_PROFILE = 6

const DEFAULT_MATCH_CONFIG = Object.freeze({
	// Minimum similarity [0..1] required to accept a profile match
	minEmbeddingSimilarity: 0.68,
	minAppearanceSimilarity: 0.78,
	minGeometrySimilarity: 0.80,
	minCombinedSimilarity: 0.74,
	// Required gap between best and second-best profile to prevent ambiguous guesses
	minMargin: 0.04,
	// Cue weights when fusing multiple descriptors
	embeddingWeight: 1.0,
	appearanceWeight: 0.55,
	geometryWeight: 0.45
})

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v)

const toPlainArray = vec => (vec ? Array.from(vec, n => Math.round(n * 1e5) / 1e5) : null)
const toFloat32 = arr => (Array.isArray(arr) && arr.length > 0 ? Float32Array.from(arr) : null)

const createId = () => {
	if (typeof globalThis.crypto?.randomUUID === 'function') {
		return globalThis.crypto.randomUUID()
	}
	return `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

const normaliseName = value => {
	if (typeof value !== 'string') return ''
	return value.trim().slice(0, 60)
}

const createMemoryStorage = () => {
	const map = new Map()
	return {
		getItem: key => (map.has(key) ? map.get(key) : null),
		setItem: (key, value) => { map.set(key, String(value)) },
		removeItem: key => { map.delete(key) }
	}
}

const getDefaultStorage = () => {
	try {
		if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage
	} catch {
		// Private browsing / restricted sandbox fallback
	}
	return createMemoryStorage()
}

const serialiseTemplate = tpl => ({
	geometry: toPlainArray(tpl.geometry),
	appearance: toPlainArray(tpl.appearance),
	embedding: toPlainArray(tpl.embedding),
	embeddingModel: tpl.embeddingModel ?? null,
	poseLabel: tpl.poseLabel ?? '',
	createdAt: tpl.createdAt ?? Date.now()
})

const deserialiseTemplate = raw => ({
	geometry: toFloat32(raw?.geometry),
	appearance: toFloat32(raw?.appearance),
	embedding: toFloat32(raw?.embedding),
	embeddingModel: raw?.embeddingModel ?? null,
	poseLabel: typeof raw?.poseLabel === 'string' ? raw.poseLabel : '',
	createdAt: Number.isFinite(raw?.createdAt) ? raw.createdAt : Date.now()
})

const computeTemplateSimilarity = (sample, template, config) => {
	let weightedSum = 0
	let weightTotal = 0
	let embeddingSim = null
	let appearanceSim = null
	let geometrySim = null

	if (sample.embedding && template.embedding && sample.embedding.length === template.embedding.length) {
		const sameModel = !sample.embeddingModel || !template.embeddingModel || sample.embeddingModel === template.embeddingModel
		if (sameModel) {
			const sim = cosineSimilarity(sample.embedding, template.embedding)
			if (sim !== null) {
				embeddingSim = sim
				weightedSum += sim * config.embeddingWeight
				weightTotal += config.embeddingWeight
			}
		}
	}

	if (sample.appearance && template.appearance && sample.appearance.length === template.appearance.length) {
		const dist = appearanceDistance(sample.appearance, template.appearance)
		if (dist !== null) {
			appearanceSim = clamp(1 - dist, -1, 1)
			weightedSum += appearanceSim * config.appearanceWeight
			weightTotal += config.appearanceWeight
		}
	}

	if (sample.geometry && template.geometry && sample.geometry.length === template.geometry.length) {
		const dist = geometryDistance(sample.geometry, template.geometry)
		if (dist !== null) {
			geometrySim = clamp(1 - dist, -1, 1)
			weightedSum += geometrySim * config.geometryWeight
			weightTotal += config.geometryWeight
		}
	}

	if (weightTotal <= 0) return null

	return {
		score: weightedSum / weightTotal,
		embeddingSim,
		appearanceSim,
		geometrySim,
		cueCount: Number(embeddingSim !== null) + Number(appearanceSim !== null) + Number(geometrySim !== null)
	}
}

export class FaceProfileStore {
	constructor(options = {}) {
		this.storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY
		this.storage = options.storage ?? getDefaultStorage()
		this.config = { ...DEFAULT_MATCH_CONFIG, ...options.matchConfig }
		this.profiles = new Map()
		this.load()
	}

	load() {
		this.profiles.clear()
		try {
			const raw = this.storage.getItem(this.storageKey)
			if (!raw) return
			const parsed = JSON.parse(raw)
			const entries = Array.isArray(parsed?.profiles) ? parsed.profiles : []
			for (const entry of entries) {
				if (!entry?.id || !normaliseName(entry.name)) continue
				this.profiles.set(entry.id, {
					id: String(entry.id),
					name: normaliseName(entry.name),
					preferredSlot: Number.isInteger(entry.preferredSlot) ? entry.preferredSlot : undefined,
					settings: entry.settings && typeof entry.settings === 'object' ? { ...entry.settings } : {},
					templates: Array.isArray(entry.templates) ? entry.templates.map(deserialiseTemplate) : [],
					createdAt: Number.isFinite(entry.createdAt) ? entry.createdAt : Date.now(),
					updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : Date.now()
				})
			}
		} catch {
			// Ignore malformed storage rather than crashing startup
		}
	}

	save() {
		const payload = {
			version: 1,
			profiles: Array.from(this.profiles.values()).map(profile => ({
				id: profile.id,
				name: profile.name,
				preferredSlot: profile.preferredSlot,
				settings: profile.settings,
				templates: profile.templates.map(serialiseTemplate),
				createdAt: profile.createdAt,
				updatedAt: profile.updatedAt
			}))
		}
		try {
			this.storage.setItem(this.storageKey, JSON.stringify(payload))
		} catch {
			// Storage quota full or blocked
		}
		return payload
	}

	list() {
		return Array.from(this.profiles.values()).sort((a, b) => a.name.localeCompare(b.name))
	}

	get(id) {
		return this.profiles.get(id) ?? null
	}

	/**
	 * Enrol a new named player profile from a face sample (geometry, appearance, and/or embedding).
	 */
	enrol(name, sample = {}, metadata = {}) {
		const cleanName = normaliseName(name)
		if (!cleanName) throw new Error('Profile name is required')
		const template = this.normaliseSample(sample)
		if (!template.geometry && !template.appearance && !template.embedding) {
			throw new Error('At least one face descriptor (geometry, appearance, or embedding) is required')
		}

		const now = Date.now()
		const profile = {
			id: metadata.id ?? createId(),
			name: cleanName,
			preferredSlot: Number.isInteger(metadata.preferredSlot) ? metadata.preferredSlot : undefined,
			settings: metadata.settings && typeof metadata.settings === 'object' ? { ...metadata.settings } : {},
			templates: [template],
			createdAt: now,
			updatedAt: now
		}
		this.profiles.set(profile.id, profile)
		this.save()
		return profile
	}

	/**
	 * Add another angle / lighting template to an existing profile (up to MAX_TEMPLATES_PER_PROFILE).
	 */
	addTemplate(id, sample = {}) {
		const profile = this.profiles.get(id)
		if (!profile) return null
		const template = this.normaliseSample(sample)
		if (!template.geometry && !template.appearance && !template.embedding) return profile

		profile.templates.push(template)
		if (profile.templates.length > MAX_TEMPLATES_PER_PROFILE) {
			// Keep the first (frontal anchor) + most recent diverse templates
			profile.templates.splice(1, profile.templates.length - MAX_TEMPLATES_PER_PROFILE)
		}
		profile.updatedAt = Date.now()
		this.save()
		return profile
	}

	rename(id, newName) {
		const profile = this.profiles.get(id)
		const clean = normaliseName(newName)
		if (!profile || !clean) return null
		profile.name = clean
		profile.updatedAt = Date.now()
		this.save()
		return profile
	}

	updateSettings(id, settings = {}) {
		const profile = this.profiles.get(id)
		if (!profile) return null
		profile.settings = { ...profile.settings, ...settings }
		profile.updatedAt = Date.now()
		this.save()
		return profile
	}

	remove(id) {
		const existed = this.profiles.delete(id)
		if (existed) this.save()
		return existed
	}

	clear() {
		this.profiles.clear()
		this.storage.removeItem(this.storageKey)
	}

	exportJSON() {
		return JSON.stringify(this.save(), null, 2)
	}

	importJSON(jsonText) {
		const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText
		if (!parsed || !Array.isArray(parsed.profiles)) {
			throw new Error('Invalid profile archive')
		}
		let imported = 0
		for (const raw of parsed.profiles) {
			const cleanName = normaliseName(raw?.name)
			if (!cleanName || !Array.isArray(raw?.templates) || raw.templates.length === 0) continue
			const id = raw.id ? String(raw.id) : createId()
			this.profiles.set(id, {
				id,
				name: cleanName,
				preferredSlot: Number.isInteger(raw.preferredSlot) ? raw.preferredSlot : undefined,
				settings: raw.settings && typeof raw.settings === 'object' ? { ...raw.settings } : {},
				templates: raw.templates.slice(0, MAX_TEMPLATES_PER_PROFILE).map(deserialiseTemplate),
				createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
				updatedAt: Date.now()
			})
			imported++
		}
		this.save()
		return imported
	}

	normaliseSample(sample) {
		return {
			geometry: sample.geometry ? Float32Array.from(sample.geometry) : null,
			appearance: sample.appearance ? l2Normalise(sample.appearance) : null,
			embedding: sample.embedding ? l2Normalise(sample.embedding) : null,
			embeddingModel: sample.embeddingModel ?? null,
			poseLabel: sample.poseLabel ?? '',
			createdAt: Date.now()
		}
	}

	/**
	 * Score every stored profile against an incoming face sample and return the
	 * best confident match, or null if below threshold or ambiguous (Guest).
	 */
	identify(sample = {}, options = {}) {
		if (this.profiles.size === 0) return null
		const excludeIds = options.excludeIds ?? null
		const config = { ...this.config, ...options }
		const normalised = this.normaliseSample(sample)

		const ranked = []
		for (const profile of this.profiles.values()) {
			if (excludeIds?.has?.(profile.id)) continue
			if (!profile.templates.length) continue

			// Multi-pose gallery matching: take best template similarity + mild boost for multi-template agreement
			let best = null
			let sumScore = 0
			let scoredCount = 0
			for (const tpl of profile.templates) {
				const res = computeTemplateSimilarity(normalised, tpl, config)
				if (!res) continue
				sumScore += res.score
				scoredCount++
				if (!best || res.score > best.score) best = res
			}
			if (!best) continue

			const meanScore = sumScore / scoredCount
			// Blend 80% best-matching pose template + 20% gallery average for stability
			const galleryScore = best.score * 0.8 + meanScore * 0.2
			ranked.push({
				profile,
				score: galleryScore,
				bestTemplateScore: best.score,
				embeddingSim: best.embeddingSim,
				appearanceSim: best.appearanceSim,
				geometrySim: best.geometrySim,
				cueCount: best.cueCount
			})
		}

		if (!ranked.length) return null
		ranked.sort((a, b) => b.score - a.score)

		const top = ranked[0]
		const second = ranked[1] ?? null

		// Threshold depends on strongest available cue
		let threshold = config.minCombinedSimilarity
		if (top.embeddingSim !== null && top.cueCount === 1) {
			threshold = config.minEmbeddingSimilarity
		} else if (top.appearanceSim !== null && top.cueCount === 1) {
			threshold = config.minAppearanceSimilarity
		} else if (top.geometrySim !== null && top.cueCount === 1) {
			threshold = config.minGeometrySimilarity
		}

		if (top.score < threshold) return null

		const margin = second ? top.score - second.score : 1
		if (second && margin < config.minMargin) return null

		return {
			profile: top.profile,
			confidence: clamp(top.score, 0, 1),
			margin,
			details: {
				embeddingSim: top.embeddingSim,
				appearanceSim: top.appearanceSim,
				geometrySim: top.geometrySim,
				runnerUp: second ? { id: second.profile.id, name: second.profile.name, score: second.score } : null
			}
		}
	}
}
