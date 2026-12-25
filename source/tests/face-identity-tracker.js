/**
 * Prototype 1 (+ Multi-Cue Identity Core):
 * Anti-swap face-to-player matcher combining:
 *   1. Exact global minimum-cost assignment (Hungarian algorithm, O(n^3))
 *   2. Damped constant-velocity kinematic prediction (survives path crossings)
 *   3. Slot-retention grace window (prevents 1-frame dropout slot stealing)
 *   4. Yaw-robust landmark anchor & scale
 *   5. Pose- & scale-invariant 3D rigid craniofacial geometry descriptor
 *   6. Optional fusion with appearance descriptors (Prototype 2) and
 *      persistent named profiles / neural embeddings (Prototype 3)
 *   7. Close-proximity swap hysteresis gate
 */

const DEFAULT_OPTIONS = Object.freeze({
	maxGateDistance: 0.24,
	minGateOverlap: 0.04,
	// How long a disappeared person's slot stays reserved against being stolen by a newcomer
	graceWindowMs: 2500,
	// Velocity damping time constant (seconds) for kinematic extrapolation
	velocityDecaySeconds: 0.35,
	velocitySmoothing: 0.45,
	maxVelocityPerSecond: 2.5,
	// Cost threshold above which a prediction is treated as unmatched in kinematic phase
	unmatchedCost: 1.0,
	// Extra cost margin required to directly swap two active close faces on a single frame
	swapMargin: 0.12,
	swapProximity: 0.22,
	swapConfirmFrames: 2,
	// Cue weights in combined matching cost
	geometryWeight: 0.35,
	appearanceWeight: 0.55,
	embeddingWeight: 0.85,
	// Re-identification threshold when a person returns far from their last position
	reidMaxDistance: 0.38,
	// Template adaptation EMA rate (only updated when match is confident and uncrowded)
	templateAlpha: 0.08,
	crowdDistanceLimit: 0.24,
	// Feature toggles so prototypes can be ablated side-by-side
	useOptimalAssignment: true,
	useVelocity: true,
	useGraceWindow: true,
	useGeometry: true,
	useAppearance: true,
	useEmbeddings: true,
	useSwapHysteresis: true
})

const clamp = (value, min, max) => (value < min ? min : value > max ? max : value)

const dist3D = (a, b, aspect = 1) => {
	const dx = (a.x ?? 0) - (b.x ?? 0)
	const dy = ((a.y ?? 0) - (b.y ?? 0)) * aspect
	const dz = (a.z ?? 0) - (b.z ?? 0)
	return Math.hypot(dx, dy, dz)
}

/**
 * Normalise a bounding box {xMin, xMax, yMin, yMax} safely regardless of flip order.
 */
export const normaliseBox = box => {
	if (!box) return null
	const left = Math.min(box.xMin, box.xMax)
	const right = Math.max(box.xMin, box.xMax)
	const top = Math.min(box.yMin, box.yMax)
	const bottom = Math.max(box.yMin, box.yMax)
	const width = right - left
	const height = bottom - top
	if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
	return {
		left,
		right,
		top,
		bottom,
		width,
		height,
		area: width * height,
		centerX: left + width * 0.5,
		centerY: top + height * 0.5
	}
}

/**
 * Build a yaw-robust bounding box from 478 MediaPipe landmarks when available.
 * MediaPipe's 4-point box (234/447/10/152) collapses horizontally during strong yaw turns;
 * anchoring centerX/centerY to inner rigid eye/nose landmarks keeps the track steady.
 */
export const extractRobustBox = prediction => {
	const fallback = normaliseBox(prediction?.box)
	const kp = prediction?.keypoints
	if (!Array.isArray(kp) || kp.length < 455) return fallback

	const forehead = kp[10]
	const chin = kp[152]
	const nose = kp[1] ?? kp[4]
	const rightEye = kp[33]
	const leftEye = kp[263]
	const rightTemple = kp[234]
	const leftTemple = kp[454] ?? kp[447]
	if (!forehead || !chin || !nose || !rightEye || !leftEye || !rightTemple || !leftTemple) return fallback

	// Align coordinate frame with prediction.box (unflipped when flipped===true in current app)
	const unflipX = prediction.flipped ? x => 1 - x : x => x
	const top = Math.min(forehead.y, chin.y)
	const bottom = Math.max(forehead.y, chin.y)
	const height = bottom - top
	if (!Number.isFinite(height) || height <= 0.005) return fallback

	const rawLeft = Math.min(unflipX(rightTemple.x), unflipX(leftTemple.x))
	const rawRight = Math.max(unflipX(rightTemple.x), unflipX(leftTemple.x))
	const rawWidth = rawRight - rawLeft
	// Clamp minimum effective width relative to height so strong yaw turns (~40°+) don't collapse IoU
	const width = Math.max(rawWidth, height * 0.68)

	// Rigid skull center (weighted blend of eye midpoint, nose bridge, and temple midpoint)
	const eyeMidX = (unflipX(rightEye.x) + unflipX(leftEye.x)) * 0.5
	const eyeMidY = (rightEye.y + leftEye.y) * 0.5
	const templeMidX = (rawLeft + rawRight) * 0.5
	const centerX = eyeMidX * 0.45 + unflipX(nose.x) * 0.35 + templeMidX * 0.2
	const centerY = (top + bottom) * 0.5 * 0.6 + eyeMidY * 0.4

	const left = centerX - width * 0.5
	const right = centerX + width * 0.5
	return {
		left,
		right,
		top,
		bottom,
		width,
		height,
		area: width * height,
		centerX,
		centerY
	}
}

export const computeIoU = (a, b) => {
	if (!a || !b) return 0
	const left = Math.max(a.left, b.left)
	const right = Math.min(a.right, b.right)
	const top = Math.max(a.top, b.top)
	const bottom = Math.min(a.bottom, b.bottom)
	const width = Math.max(0, right - left)
	const height = Math.max(0, bottom - top)
	const intersection = width * height
	const union = a.area + b.area - intersection
	return union > 0 ? intersection / union : 0
}

/**
 * Extract a 16-D pose-, scale-, translation-, and mirror-invariant 3D craniofacial
 * proportion vector from MediaPipe's 478 rigid skull landmarks.
 * Returns null if landmarks are missing or degenerate.
 */
export const extractFaceGeometryDescriptor = (prediction, frameSize = null) => {
	const kp = prediction?.keypoints
	if (!Array.isArray(kp) || kp.length < 455) return null

	const rOuter = kp[33]
	const lOuter = kp[263]
	const rInner = kp[133]
	const lInner = kp[362]
	const bridge = kp[168]
	const noseTip = kp[1] ?? kp[4]
	const subnasale = kp[2]
	const rAlar = kp[98]
	const lAlar = kp[327]
	const forehead = kp[10]
	const rTemple = kp[234]
	const lTemple = kp[454] ?? kp[447]
	const rUpper = kp[127]
	const lUpper = kp[356]
	const rCheek = kp[50]
	const lCheek = kp[280]

	if (!rOuter || !lOuter || !rInner || !lInner || !bridge || !noseTip || !subnasale ||
		!rAlar || !lAlar || !forehead || !rTemple || !lTemple || !rUpper || !lUpper || !rCheek || !lCheek) {
		return null
	}

	const aspect = (Number(frameSize?.width) > 0 && Number(frameSize?.height) > 0)
		? Number(frameSize.height) / Number(frameSize.width)
		: 1

	const iodOuter = dist3D(rOuter, lOuter, aspect)
	if (!Number.isFinite(iodOuter) || iodOuter < 0.01) return null
	const inv = 1 / iodOuter

	const eyeMid = {
		x: (rOuter.x + rInner.x + lInner.x + lOuter.x) * 0.25,
		y: (rOuter.y + rInner.y + lInner.y + lOuter.y) * 0.25,
		z: ((rOuter.z ?? 0) + (rInner.z ?? 0) + (lInner.z ?? 0) + (lOuter.z ?? 0)) * 0.25
	}

	const templeWidth = dist3D(rTemple, lTemple, aspect)
	const upperFaceHeight = dist3D(forehead, subnasale, aspect)

	const raw = new Float32Array([
		// 0: inner eye spacing / outer eye spacing
		dist3D(rInner, lInner, aspect) * inv,
		// 1: average eye width / IOD
		0.5 * (dist3D(rOuter, rInner, aspect) + dist3D(lOuter, lInner, aspect)) * inv,
		// 2: eye-mid to nose tip / IOD
		dist3D(eyeMid, noseTip, aspect) * inv,
		// 3: nose bridge to subnasale / IOD
		dist3D(bridge, subnasale, aspect) * inv,
		// 4: nose wing width / IOD
		dist3D(rAlar, lAlar, aspect) * inv,
		// 5: nose tip to subnasale protrusion / IOD
		dist3D(noseTip, subnasale, aspect) * inv,
		// 6: forehead to bridge height / IOD
		dist3D(forehead, bridge, aspect) * inv,
		// 7: bizygomatic temple width / IOD
		templeWidth * inv,
		// 8: upper skull width / IOD
		dist3D(rUpper, lUpper, aspect) * inv,
		// 9: cheekbone width / IOD
		dist3D(rCheek, lCheek, aspect) * inv,
		// 10: outer eye to temple margin / IOD
		0.5 * (dist3D(rOuter, rTemple, aspect) + dist3D(lOuter, lTemple, aspect)) * inv,
		// 11: outer eye to nose wing diagonal / IOD
		0.5 * (dist3D(rOuter, rAlar, aspect) + dist3D(lOuter, lAlar, aspect)) * inv,
		// 12: inner eye to nose tip / IOD
		0.5 * (dist3D(rInner, noseTip, aspect) + dist3D(lInner, noseTip, aspect)) * inv,
		// 13: upper face height / width aspect
		templeWidth > 1e-4 ? upperFaceHeight / templeWidth : 0,
		// 14: forehead to outer eyes / IOD
		0.5 * (dist3D(forehead, rOuter, aspect) + dist3D(forehead, lOuter, aspect)) * inv,
		// 15: relative nose bridge to forehead-nose depth ratio
		0.5 * (dist3D(rCheek, noseTip, aspect) + dist3D(lCheek, noseTip, aspect)) * inv
	])

	for (let i = 0; i < raw.length; i++) {
		if (!Number.isFinite(raw[i])) return null
	}
	return raw
}

/**
 * Normalised geometry dissimilarity in [0, 1+]:
 * ~0.00–0.08 for the same person across poses/expressions,
 * ~0.18–0.65+ across different people (especially different face shapes / adult vs child).
 */
export const geometryDistance = (a, b) => {
	if (!a || !b || a.length !== b.length || a.length === 0) return null
	let sumSq = 0
	for (let i = 0; i < a.length; i++) {
		const d = a[i] - b[i]
		sumSq += d * d
	}
	const rms = Math.sqrt(sumSq / a.length)
	// Scale so typical same-person RMS (~0.025) maps to ~0.12 and different-person (~0.10+) maps to >= 0.5
	return clamp(rms * 5.0, 0, 1.5)
}

/**
 * Cosine distance in [0, 2] between two vectors (typically L2-normalised embeddings).
 */
export const cosineSimilarity = (a, b) => {
	if (!a || !b || a.length !== b.length || a.length === 0) return null
	let dot = 0
	let normA = 0
	let normB = 0
	for (let i = 0; i < a.length; i++) {
		const va = a[i]
		const vb = b[i]
		dot += va * vb
		normA += va * va
		normB += vb * vb
	}
	const denom = Math.sqrt(normA * normB)
	return denom > 1e-8 ? clamp(dot / denom, -1, 1) : null
}

export const l2Normalise = vector => {
	if (!vector || !vector.length) return null
	let normSq = 0
	for (let i = 0; i < vector.length; i++) normSq += vector[i] * vector[i]
	const norm = Math.sqrt(normSq)
	if (!Number.isFinite(norm) || norm < 1e-8) return null
	const out = new Float32Array(vector.length)
	const inv = 1 / norm
	for (let i = 0; i < vector.length; i++) out[i] = vector[i] * inv
	return out
}

export const blendVectors = (current, sample, alpha = 0.08, normalise = false) => {
	if (!sample) return current
	if (!current || current.length !== sample.length) {
		return normalise ? l2Normalise(sample) : Float32Array.from(sample)
	}
	const out = new Float32Array(current.length)
	const keep = 1 - alpha
	for (let i = 0; i < current.length; i++) {
		out[i] = current[i] * keep + sample[i] * alpha
	}
	return normalise ? l2Normalise(out) : out
}

/**
 * Exact minimum-cost rectangular linear assignment (Hungarian / Jonker-Volgenant potentials).
 * Requires rows <= cols. Returns array `assignment` of length `rows` giving chosen col per row.
 */
export const solveLinearAssignment = costMatrix => {
	const rows = costMatrix.length
	if (rows === 0) return []
	const cols = costMatrix[0].length
	if (cols < rows) throw new RangeError('solveLinearAssignment requires cols >= rows')

	const u = new Float64Array(rows + 1)
	const v = new Float64Array(cols + 1)
	const p = new Int32Array(cols + 1)
	const way = new Int32Array(cols + 1)

	for (let i = 1; i <= rows; i++) {
		p[0] = i
		let j0 = 0
		const minv = new Float64Array(cols + 1).fill(Infinity)
		const used = new Uint8Array(cols + 1)
		do {
			used[j0] = 1
			const i0 = p[j0]
			let delta = Infinity
			let j1 = 0
			const rowCosts = costMatrix[i0 - 1]
			for (let j = 1; j <= cols; j++) {
				if (used[j]) continue
				const cur = rowCosts[j - 1] - u[i0] - v[j]
				if (cur < minv[j]) {
					minv[j] = cur
					way[j] = j0
				}
				if (minv[j] < delta) {
					delta = minv[j]
					j1 = j
				}
			}
			for (let j = 0; j <= cols; j++) {
				if (used[j]) {
					u[p[j]] += delta
					v[j] -= delta
				} else {
					minv[j] -= delta
				}
			}
			j0 = j1
		} while (p[j0] !== 0)

		do {
			const j1 = way[j0]
			p[j0] = p[j1]
			j0 = j1
		} while (j0 !== 0)
	}

	const assignment = new Array(rows).fill(-1)
	for (let j = 1; j <= cols; j++) {
		if (p[j] > 0) assignment[p[j] - 1] = j - 1
	}
	return assignment
}

/**
 * Multi-cue, anti-swap face tracker & player-slot matcher.
 * Drop-in compatible shape with PredictionMatcher.matchPredictionsToPeople,
 * while accepting optional `now`, per-prediction appearance/embedding descriptors,
 * and an optional ProfileStore for persistent named user recognition.
 */
export class IdentityTracker {
	constructor(options = {}) {
		this.options = { ...DEFAULT_OPTIONS, ...options }
		this.tracks = new Map() // personKey -> track state
		this.pendingSwapVotes = new Map() // "slotA:slotB" -> consecutive frame count
		this.stats = {
			frames: 0,
			reidentifications: 0,
			profileMatches: 0,
			hysteresisBlocks: 0,
			graceSaves: 0
		}
	}

	reset() {
		this.tracks.clear()
		this.pendingSwapVotes.clear()
		this.stats = {
			frames: 0,
			reidentifications: 0,
			profileMatches: 0,
			hysteresisBlocks: 0,
			graceSaves: 0
		}
	}

	/**
	 * Manually swap two person slots' tracking states (and optional bound profile IDs)
	 * so a user or workshop facilitator always has a 1-click deterministic override.
	 */
	swapSlots(personA, personB) {
		const keyA = this.getPersonKey(personA, 0)
		const keyB = this.getPersonKey(personB, 1)
		const trackA = this.tracks.get(keyA)
		const trackB = this.tracks.get(keyB)
		if (trackA) this.tracks.set(keyB, trackA)
		else this.tracks.delete(keyB)
		if (trackB) this.tracks.set(keyA, trackB)
		else this.tracks.delete(keyA)
		this.pendingSwapVotes.clear()
	}

	/**
	 * Bind a known profile to a slot (e.g. from manual profile picker or enrolment).
	 */
	bindProfileToSlot(person, profile, slotIndex = 0) {
		const key = this.getPersonKey(person, slotIndex)
		const track = this.tracks.get(key)
		if (track) {
			track.profileId = profile?.id ?? null
			track.profileName = profile?.name ?? ''
			if (profile?.geometry) track.geometry = Float32Array.from(profile.geometry)
			if (profile?.appearance) track.appearance = Float32Array.from(profile.appearance)
			if (profile?.embedding) track.embedding = l2Normalise(profile.embedding)
		}
	}

	getTrackState(person, slotIndex = 0) {
		return this.tracks.get(this.getPersonKey(person, slotIndex)) ?? null
	}

	getPersonKey(person, index) {
		return person?.id ?? person?.storageKey ?? `slot-${index}`
	}

	predictSlotBox(track, now) {
		if (!track?.box) return null
		if (!this.options.useVelocity || !Number.isFinite(now) || !Number.isFinite(track.lastSeenAt)) {
			return track.box
		}
		const dt = clamp((now - track.lastSeenAt) / 1000, 0, 1.5)
		if (dt <= 0.001) return track.box
		const decay = this.options.velocityDecaySeconds
		const tau = (1 - Math.exp(-dt / decay)) * decay
		const cx = clamp(track.box.centerX + track.vx * tau, 0, 1)
		const cy = clamp(track.box.centerY + track.vy * tau, 0, 1)
		const width = clamp(track.box.width + track.vw * tau * 0.4, 0.02, 1)
		const height = clamp(track.box.height + track.vh * tau * 0.4, 0.02, 1)
		return {
			left: cx - width * 0.5,
			right: cx + width * 0.5,
			top: cy - height * 0.5,
			bottom: cy + height * 0.5,
			width,
			height,
			area: width * height,
			centerX: cx,
			centerY: cy
		}
	}

	computePairCost(predInfo, track, now, appearanceDistanceFn = null) {
		const predictedBox = this.predictSlotBox(track, now)
		if (!predictedBox || !predInfo.box) return null

		const elapsedMs = Number.isFinite(now) && Number.isFinite(track.lastSeenAt)
			? Math.max(0, now - track.lastSeenAt)
			: 0
		const isRecentlyMissing = elapsedMs > 80

		const dx = predInfo.box.centerX - predictedBox.centerX
		const dy = predInfo.box.centerY - predictedBox.centerY
		const distance = Math.hypot(dx, dy)
		const overlap = computeIoU(predInfo.box, predictedBox)

		// Height is invariant to yaw turns, so weight height change higher than width change
		const heightDelta = Math.abs(predInfo.box.height - predictedBox.height)
		const widthDelta = Math.abs(predInfo.box.width - predictedBox.width)
		const sizeDelta = heightDelta * 0.75 + widthDelta * 0.25

		// Compute identity cue distances where available
		const geomDist = this.options.useGeometry && predInfo.geometry && track.geometry
			? geometryDistance(predInfo.geometry, track.geometry)
			: null

		const appDist = this.options.useAppearance && predInfo.appearance && track.appearance
			? (appearanceDistanceFn
				? appearanceDistanceFn(predInfo.appearance, track.appearance)
				: defaultAppearanceDistance(predInfo.appearance, track.appearance))
			: null

		let embDist = null
		if (this.options.useEmbeddings && predInfo.embedding && track.embedding) {
			const sim = cosineSimilarity(predInfo.embedding, track.embedding)
			if (sim !== null) embDist = 1 - sim
		}

		// Compute combined identity distance (0 = same person, 1 = clearly different)
		let identityWeightSum = 0
		let identityCostSum = 0
		if (geomDist !== null) {
			identityWeightSum += this.options.geometryWeight
			identityCostSum += geomDist * this.options.geometryWeight
		}
		if (appDist !== null) {
			identityWeightSum += this.options.appearanceWeight
			identityCostSum += appDist * this.options.appearanceWeight
		}
		if (embDist !== null) {
			identityWeightSum += this.options.embeddingWeight
			identityCostSum += embDist * this.options.embeddingWeight
		}
		const identityDist = identityWeightSum > 0 ? identityCostSum / identityWeightSum : null
		const hasStrongIdentityMatch = (embDist !== null && embDist < 0.32) ||
			(appDist !== null && appDist < 0.24 && (geomDist === null || geomDist < 0.35)) ||
			(identityDist !== null && identityWeightSum >= 0.5 && identityDist < this.options.reidMaxDistance)

		// Kinematic distance gate grows modestly during a short occlusion/dropout
		const graceExpansion = this.options.useGraceWindow && isRecentlyMissing
			? Math.min(0.18, (elapsedMs / 1000) * 0.14)
			: 0
		const maxDistance = this.options.maxGateDistance + graceExpansion
		const passesKinematicGate = overlap >= this.options.minGateOverlap || distance <= maxDistance

		// Allow full-frame re-identification when identity cues strongly confirm the same person
		if (!passesKinematicGate && !hasStrongIdentityMatch) {
			return null
		}

		// Kinematic cost component
		const kinematicCost = passesKinematicGate
			? distance * distance * 2.2 + distance * 0.35 + (1 - overlap) * 0.22 + sizeDelta * 0.25
			: 0.35 + distance * 0.12 + sizeDelta * 0.25

		// Slight preference for active tracks over long-absent ones, without making
		// recently lost tracks easy to steal
		const absencePenalty = elapsedMs > 120 ? Math.min(0.06, (elapsedMs / this.options.graceWindowMs) * 0.04) : 0

		// If identity cues are present, fuse them strongly so two crossing faces stay glued
		// to their true owners even at identical (x, y) coordinates.
		let totalCost = kinematicCost + absencePenalty
		if (identityDist !== null) {
			const cueWeight = Math.min(1.4, identityWeightSum)
			totalCost += identityDist * cueWeight
		}

		// Velocity direction agreement bonus when track is moving
		if (this.options.useVelocity && track.speed > 0.08 && elapsedMs <= 250) {
			const stepX = predInfo.box.centerX - track.box.centerX
			const stepY = predInfo.box.centerY - track.box.centerY
			const stepLen = Math.hypot(stepX, stepY)
			if (stepLen > 0.005) {
				const alignment = (stepX * track.vx + stepY * track.vy) / (stepLen * track.speed)
				// Penalise abrupt velocity reversals during crossings
				totalCost += (1 - alignment) * 0.06
			}
		}

		return {
			cost: totalCost,
			distance,
			overlap,
			kinematicCost,
			identityDist,
			geomDist,
			appDist,
			embDist,
			reidentified: !passesKinematicGate && hasStrongIdentityMatch
		}
	}

	/**
	 * Match this frame's predictions to stable Person slots.
	 * @param {Array<Object>} predictions
	 * @param {Array<Object>} activePeople
	 * @param {Object} context Optional { now, frameSize, appearanceDescriptors, embeddings, appearanceDistanceFn, profileStore }
	 */
	matchPredictionsToPeople(predictions = [], activePeople = [], context = {}) {
		if (!predictions?.length || !activePeople?.length) {
			return []
		}
		this.stats.frames++
		const now = Number.isFinite(context.now) ? context.now : Date.now()
		const frameSize = context.frameSize ?? null
		const appearanceDistanceFn = context.appearanceDistanceFn ?? null
		const profileStore = context.profileStore ?? null

		// 1. Extract per-prediction features
		const predInfos = predictions.map((prediction, index) => ({
			prediction,
			index,
			box: extractRobustBox(prediction),
			geometry: this.options.useGeometry ? (prediction?.geometryDescriptor ?? extractFaceGeometryDescriptor(prediction, frameSize)) : null,
			appearance: this.options.useAppearance ? (context.appearanceDescriptors?.[index] ?? prediction?.appearanceDescriptor ?? null) : null,
			embedding: this.options.useEmbeddings ? (context.embeddings?.[index] ?? prediction?.faceEmbedding ?? null) : null
		}))

		// Ensure any person that already has a boundingBox (e.g. pre-seeded) has a track entry
		const slotKeys = activePeople.map((person, index) => {
			const key = this.getPersonKey(person, index)
			if (!this.tracks.has(key) && person?.boundingBox) {
				const seededBox = normaliseBox(person.boundingBox)
				if (seededBox) {
					this.tracks.set(key, createTrackState(seededBox, now - 33))
				}
			}
			return key
		})

		// Classify slots: active/reserved (within grace window) vs expired/empty
		const eligibleSlotIndices = []
		for (let s = 0; s < activePeople.length; s++) {
			const person = activePeople[s]
			if (!person) continue
			const track = this.tracks.get(slotKeys[s])
			if (!track?.box) continue
			const ageMs = now - track.lastSeenAt
			const isWithinGrace = this.options.useGraceWindow
				? ageMs <= this.options.graceWindowMs
				: !person.dead
			if (isWithinGrace || track.profileId) {
				eligibleSlotIndices.push(s)
			}
		}

		// 2. Build pair score table between all predictions and eligible tracked slots
		const pairTable = new Map() // `${p}:${s}` -> scoreObj
		for (let p = 0; p < predInfos.length; p++) {
			if (!predInfos[p].box) continue
			for (const s of eligibleSlotIndices) {
				const track = this.tracks.get(slotKeys[s])
				const score = this.computePairCost(predInfos[p], track, now, appearanceDistanceFn)
				if (score) {
					pairTable.set(`${p}:${s}`, score)
				}
			}
		}

		// 3. Solve Phase 1 assignment (globally optimal Hungarian vs greedy ablation)
		const assignedPredToSlot = new Map()
		const assignedSlotToPred = new Map()

		if (eligibleSlotIndices.length > 0) {
			if (this.options.useOptimalAssignment) {
				const rows = predInfos.length
				const cols = eligibleSlotIndices.length + rows
				const unmatchedCost = this.options.unmatchedCost
				const matrix = Array.from({ length: rows }, (_, p) => {
					const row = new Float64Array(cols)
					for (let j = 0; j < eligibleSlotIndices.length; j++) {
						const s = eligibleSlotIndices[j]
						const entry = pairTable.get(`${p}:${s}`)
						row[j] = entry ? entry.cost : unmatchedCost + 10
					}
					for (let j = 0; j < rows; j++) {
						row[eligibleSlotIndices.length + j] = unmatchedCost
					}
					return row
				})
				const assignment = solveLinearAssignment(matrix)
				for (let p = 0; p < rows; p++) {
					const col = assignment[p]
					if (col >= 0 && col < eligibleSlotIndices.length) {
						const s = eligibleSlotIndices[col]
						const entry = pairTable.get(`${p}:${s}`)
						if (entry && entry.cost < unmatchedCost) {
							assignedPredToSlot.set(p, s)
							assignedSlotToPred.set(s, p)
						}
					}
				}
			} else {
				const candidates = []
				for (const [key, entry] of pairTable.entries()) {
					const [pStr, sStr] = key.split(':')
					candidates.push({ p: Number(pStr), s: Number(sStr), cost: entry.cost })
				}
				candidates.sort((a, b) => a.cost - b.cost)
				for (const c of candidates) {
					if (assignedPredToSlot.has(c.p) || assignedSlotToPred.has(c.s)) continue
					if (c.cost >= this.options.unmatchedCost) continue
					assignedPredToSlot.set(c.p, c.s)
					assignedSlotToPred.set(c.s, c.p)
				}
			}
		}

		// 4. Close-proximity Swap Hysteresis Gate
		// If two active slots that are physically close appear to have swapped relative to their
		// immediate previous positions without a strong cost margin, hold off for confirmation.
		if (this.options.useSwapHysteresis && assignedSlotToPred.size >= 2) {
			const activeSlots = Array.from(assignedSlotToPred.keys())
			const seenPairs = new Set()
			for (let i = 0; i < activeSlots.length; i++) {
				for (let j = i + 1; j < activeSlots.length; j++) {
					const sA = activeSlots[i]
					const sB = activeSlots[j]
					const pA = assignedSlotToPred.get(sA)
					const pB = assignedSlotToPred.get(sB)
					const tA = this.tracks.get(slotKeys[sA])
					const tB = this.tracks.get(slotKeys[sB])
					if (!tA?.box || !tB?.box) continue
					if (now - tA.lastSeenAt > 150 || now - tB.lastSeenAt > 150) continue

					const pairDist = Math.hypot(tA.box.centerX - tB.box.centerX, tA.box.centerY - tB.box.centerY)
					if (pairDist > this.options.swapProximity) continue

					// Check if the previous-frame geometric ordering (before prediction) looks flipped
					const dStay = Math.hypot(predInfos[pA].box.centerX - tA.box.centerX, predInfos[pA].box.centerY - tA.box.centerY) +
						Math.hypot(predInfos[pB].box.centerX - tB.box.centerX, predInfos[pB].box.centerY - tB.box.centerY)
					const dAlt = Math.hypot(predInfos[pB].box.centerX - tA.box.centerX, predInfos[pB].box.centerY - tA.box.centerY) +
						Math.hypot(predInfos[pA].box.centerX - tB.box.centerX, predInfos[pA].box.centerY - tB.box.centerY)

					const altEntryA = pairTable.get(`${pB}:${sA}`)
					const altEntryB = pairTable.get(`${pA}:${sB}`)
					const curEntryA = pairTable.get(`${pA}:${sA}`)
					const curEntryB = pairTable.get(`${pB}:${sB}`)

					// If swapping back to the closer-to-previous-frame assignment is almost as good
					// (within swapMargin) and neither face has decisive identity proof for the swap,
					// require consecutive confirmation frames before allowing a close-range swap.
					if (altEntryA && altEntryB && curEntryA && curEntryB && dAlt + 0.01 < dStay) {
						const curTotal = curEntryA.cost + curEntryB.cost
						const altTotal = altEntryA.cost + altEntryB.cost
						const margin = altTotal - curTotal
						const pairKey = sA < sB ? `${sA}:${sB}` : `${sB}:${sA}`
						seenPairs.add(pairKey)
						if (margin < this.options.swapMargin) {
							const votes = (this.pendingSwapVotes.get(pairKey) ?? 0) + 1
							this.pendingSwapVotes.set(pairKey, votes)
							if (votes < this.options.swapConfirmFrames) {
								assignedPredToSlot.set(pA, sB)
								assignedPredToSlot.set(pB, sA)
								assignedSlotToPred.set(sA, pB)
								assignedSlotToPred.set(sB, pA)
								this.stats.hysteresisBlocks++
							}
						}
					}
				}
			}
			for (const key of Array.from(this.pendingSwapVotes.keys())) {
				if (!seenPairs.has(key)) this.pendingSwapVotes.delete(key)
			}
		}

		// 5. Phase 2: Profile Re-ID and Grace-Safe Slot Allocation for remaining unmatched predictions
		const claimedProfileIds = new Set()
		for (const [, s] of assignedPredToSlot.entries()) {
			const track = this.tracks.get(slotKeys[s])
			if (track?.profileId) claimedProfileIds.add(track.profileId)
		}

		for (let p = 0; p < predInfos.length; p++) {
			if (assignedPredToSlot.has(p) || !predInfos[p].box) continue

			let chosenSlot = -1
			let matchedProfile = null

			// 5a. Check persistent Profile Store first (Prototype 3)
			if (profileStore) {
				const profileMatch = profileStore.identify({
					geometry: predInfos[p].geometry,
					appearance: predInfos[p].appearance,
					embedding: predInfos[p].embedding
				}, { excludeIds: claimedProfileIds })

				if (profileMatch) {
					matchedProfile = profileMatch.profile
					claimedProfileIds.add(matchedProfile.id)
					this.stats.profileMatches++

					// Prefer the slot already associated with this profile if unassigned
					const existingSlot = activePeople.findIndex((person, s) => {
						if (!person || assignedSlotToPred.has(s)) return false
						const track = this.tracks.get(slotKeys[s])
						return track?.profileId === matchedProfile.id ||
							(matchedProfile.preferredSlot !== undefined && s === matchedProfile.preferredSlot && !track?.box)
					})
					if (existingSlot > -1) {
						chosenSlot = existingSlot
					}
				}
			}

			// 5b. Allocate slot: NEVER steal a slot inside its grace window if an empty or expired slot exists
			if (chosenSlot < 0) {
				// Priority 1: truly unused slot (never tracked)
				chosenSlot = activePeople.findIndex((person, s) => {
					if (!person || assignedSlotToPred.has(s)) return false
					const track = this.tracks.get(slotKeys[s])
					return !track?.box
				})
			}

			if (chosenSlot < 0) {
				// Priority 2: oldest expired slot (beyond grace window)
				let oldestAge = -1
				for (let s = 0; s < activePeople.length; s++) {
					const person = activePeople[s]
					if (!person || assignedSlotToPred.has(s)) continue
					const track = this.tracks.get(slotKeys[s])
					const ageMs = track ? now - track.lastSeenAt : Infinity
					const expired = this.options.useGraceWindow ? ageMs > this.options.graceWindowMs : Boolean(person.dead)
					if (expired && ageMs > oldestAge) {
						oldestAge = ageMs
						chosenSlot = s
					}
				}
			}

			// If all remaining slots are still inside the grace window, record that we saved a live slot from theft!
			if (chosenSlot < 0 && this.options.useGraceWindow) {
				// Only if every slot is currently reserved for someone else who blinked 50ms ago:
				// wait rather than corrupting an active player's instrument, UNLESS there is only 1 face
				// and 1 reserved slot (e.g. solo player jumped across screen -> re-acquire closest slot).
				if (predInfos.length === 1 && assignedSlotToPred.size === 0) {
					let bestSlot = -1
					let bestScore = Infinity
					for (let s = 0; s < activePeople.length; s++) {
						const track = this.tracks.get(slotKeys[s])
						if (!track?.box) continue
						let score = Math.hypot(predInfos[p].box.centerX - track.box.centerX, predInfos[p].box.centerY - track.box.centerY)
						if (this.options.useAppearance && predInfos[p].appearance && track.appearance) {
							const d = appearanceDistanceFn
								? appearanceDistanceFn(predInfos[p].appearance, track.appearance)
								: defaultAppearanceDistance(predInfos[p].appearance, track.appearance)
							if (d !== null) score += d * 0.8
						}
						if (this.options.useEmbeddings && predInfos[p].embedding && track.embedding) {
							const sim = cosineSimilarity(predInfos[p].embedding, track.embedding)
							if (sim !== null) score += (1 - sim) * 1.2
						}
						if (score < bestScore) {
							bestScore = score
							bestSlot = s
						}
					}
					if (bestSlot > -1) chosenSlot = bestSlot
				} else {
					this.stats.graceSaves++
					continue
				}
			}

			if (chosenSlot > -1) {
				assignedPredToSlot.set(p, chosenSlot)
				assignedSlotToPred.set(chosenSlot, p)
				if (matchedProfile) {
					const existing = this.tracks.get(slotKeys[chosenSlot])
					if (existing) {
						existing.profileId = matchedProfile.id
						existing.profileName = matchedProfile.name
					} else {
						const fresh = createTrackState(predInfos[p].box, now)
						fresh.profileId = matchedProfile.id
						fresh.profileName = matchedProfile.name
						this.tracks.set(slotKeys[chosenSlot], fresh)
					}
				}
			}
		}

		// 6. Determine crowdedness (for safe template updates: never pollute templates while faces overlap!)
		const isPredictionCrowded = pIndex => {
			const boxA = predInfos[pIndex]?.box
			if (!boxA) return false
			for (let other = 0; other < predInfos.length; other++) {
				if (other === pIndex || !predInfos[other]?.box) continue
				const boxB = predInfos[other].box
				const d = Math.hypot(boxA.centerX - boxB.centerX, boxA.centerY - boxB.centerY)
				if (d < this.options.crowdDistanceLimit || computeIoU(boxA, boxB) > 0.02) {
					return true
				}
			}
			return false
		}

		// 7. Update track states & build output matches
		const matches = []
		for (const [p, s] of assignedPredToSlot.entries()) {
			const predInfo = predInfos[p]
			const person = activePeople[s]
			const key = slotKeys[s]
			const scoreObj = pairTable.get(`${p}:${s}`) ?? null
			if (scoreObj?.reidentified) this.stats.reidentifications++

			let track = this.tracks.get(key)
			if (!track) {
				track = createTrackState(predInfo.box, now)
				this.tracks.set(key, track)
			} else {
				const dt = clamp((now - track.lastSeenAt) / 1000, 0, 1.5)
				if (dt >= 0.005 && dt <= 0.45 && track.box) {
					const rawVx = clamp((predInfo.box.centerX - track.box.centerX) / dt, -this.options.maxVelocityPerSecond, this.options.maxVelocityPerSecond)
					const rawVy = clamp((predInfo.box.centerY - track.box.centerY) / dt, -this.options.maxVelocityPerSecond, this.options.maxVelocityPerSecond)
					const rawVw = clamp((predInfo.box.width - track.box.width) / dt, -1.5, 1.5)
					const rawVh = clamp((predInfo.box.height - track.box.height) / dt, -1.5, 1.5)
					const a = this.options.velocitySmoothing
					track.vx = track.vx * (1 - a) + rawVx * a
					track.vy = track.vy * (1 - a) + rawVy * a
					track.vw = track.vw * (1 - a) + rawVw * a
					track.vh = track.vh * (1 - a) + rawVh * a
					track.speed = Math.hypot(track.vx, track.vy)
				} else if (dt > 0.45) {
					// Reset stale velocity after long absence
					track.vx = track.vy = track.vw = track.vh = track.speed = 0
				}
				track.box = predInfo.box
				track.lastSeenAt = now
				track.missingFrames = 0
				track.confirmedFrames++
			}

			// Adapt templates ONLY when uncrowded and match was confident
			const safeToAdapt = !isPredictionCrowded(p) && (!scoreObj || scoreObj.cost < 0.45)
			if (safeToAdapt) {
				const alpha = track.confirmedFrames <= 3 ? 0.35 : this.options.templateAlpha
				if (predInfo.geometry) {
					track.geometry = blendVectors(track.geometry, predInfo.geometry, alpha, false)
				}
				if (predInfo.appearance) {
					track.appearance = blendVectors(track.appearance, predInfo.appearance, alpha, true)
				}
				if (predInfo.embedding) {
					track.embedding = blendVectors(track.embedding, predInfo.embedding, alpha, true)
				}
			}

			// Opportunistic profile recognition for unnamed tracks once stable
			let profileMatch = null
			if (profileStore && !track.profileId && !isPredictionCrowded(p) && (track.confirmedFrames === 1 || track.confirmedFrames % 15 === 0)) {
				profileMatch = profileStore.identify({
					geometry: track.geometry ?? predInfo.geometry,
					appearance: track.appearance ?? predInfo.appearance,
					embedding: track.embedding ?? predInfo.embedding
				}, { excludeIds: claimedProfileIds })
				if (profileMatch) {
					track.profileId = profileMatch.profile.id
					track.profileName = profileMatch.profile.name
					claimedProfileIds.add(profileMatch.profile.id)
					this.stats.profileMatches++
				}
			}

			matches.push({
				prediction: predInfo.prediction,
				predictionIndex: p,
				person,
				personIndex: s,
				confidence: scoreObj ? clamp(1 - scoreObj.cost, 0, 1) : 0.75,
				reidentified: Boolean(scoreObj?.reidentified),
				profileId: track.profileId ?? null,
				profileName: track.profileName ?? '',
				score: scoreObj
			})
		}

		// Increment missing counter for unmatched tracks (do NOT delete them during grace window!)
		for (let s = 0; s < activePeople.length; s++) {
			if (assignedSlotToPred.has(s)) continue
			const track = this.tracks.get(slotKeys[s])
			if (track) track.missingFrames++
		}

		return matches.sort((a, b) => a.predictionIndex - b.predictionIndex)
	}
}

const createTrackState = (box, now) => ({
	box,
	vx: 0,
	vy: 0,
	vw: 0,
	vh: 0,
	speed: 0,
	lastSeenAt: now,
	missingFrames: 0,
	confirmedFrames: 1,
	geometry: null,
	appearance: null,
	embedding: null,
	profileId: null,
	profileName: ''
})

const defaultAppearanceDistance = (a, b) => {
	const sim = cosineSimilarity(a, b)
	return sim === null ? null : clamp(1 - sim, 0, 1.5)
}
