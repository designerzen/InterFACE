jest.mock('../source/audio/instrument-factory.js', () => ({ createInstrumentFromData: jest.fn() }))
jest.mock('../source/audio/sound-font-instruments.js', () => ({}))
jest.mock('../source/dom/person-report-dialog.js', () => ({ openPersonReportDialog: jest.fn() }))

import { PredictionMatcher } from '../packages/photosynth/src/matcher.js'
import Person from '../source/people/person.js'
import { PersonManager } from '../source/people/person-manager.js'
import { extractCompactAppearance, COMPACT_APPEARANCE_DIM } from '../source/people/face-appearance.js'
import {
	PlayerProfileStore,
	applyProfileToPerson,
	extractProfileGeometryInt8,
	snapshotPersonProfileSettings
} from '../source/people/face-profiles.js'
import { addInteractivityToInstrumentPanel, populateInstrumentPanel } from '../source/dom/ui.panel-instruments.js'
import {
	IdentityTracker,
	extractFaceGeometryDescriptor,
	extractRobustBox,
	geometryDistance,
	normaliseBox,
	solveLinearAssignment
} from '../source/tests/face-identity-tracker.js'
import {
	APPEARANCE_DESCRIPTOR_LENGTH,
	appearanceDistance,
	extractAppearanceFromPixels
} from '../source/tests/face-identity-appearance.js'
import { FaceProfileStore } from '../source/tests/face-profile-store.js'
import {
	HybridFaceIdentityEngine,
	CompactProfileStore,
	encodeInt8Base64,
	decodeInt8Base64,
	extractCompactAppearanceFromPixels
} from '../source/tests/face-identity-hybrid.js'
import { shouldComputeNeuralEmbedding } from '../source/tests/face-neural-embedder.js'

// Preserved legacy greedy matcher for regression comparison against the upgraded PredictionMatcher & prototypes
class LegacyGreedyMatcher {
	getOverlap(a, b) {
		const l = Math.max(a.left, b.left), r = Math.min(a.right, b.right)
		const t = Math.max(a.top, b.top), bt = Math.min(a.bottom, b.bottom)
		const inter = Math.max(0, r - l) * Math.max(0, bt - t)
		const union = a.area + b.area - inter
		return union > 0 ? inter / union : 0
	}
	matchPredictionsToPeople(predictions = [], activePeople = []) {
		const matches = [], candidates = []
		const usedP = new Set(), usedS = new Set()
		const nPreds = predictions.map(p => normaliseBox(p?.box))
		const nPeople = activePeople.map(p => normaliseBox(p?.boundingBox))
		nPreds.forEach((pb, pi) => {
			if (!pb) return
			nPeople.forEach((sb, si) => {
				const person = activePeople[si]
				if (!sb || !person) return
				const dx = pb.centerX - sb.centerX, dy = pb.centerY - sb.centerY
				const d2 = dx * dx + dy * dy, d = Math.sqrt(d2)
				const ov = this.getOverlap(pb, sb)
				if (ov < 0.05 && d > 0.18) return
				const sizeDelta = Math.abs(pb.width - sb.width) + Math.abs(pb.height - sb.height)
				candidates.push({ pi, si, score: d2 + (1 - ov) * 0.35 + sizeDelta * 0.2 + (person.deadForDuration > 0 ? 0.03 : 0) })
			})
		})
		candidates.sort((a, b) => a.score - b.score).forEach(c => {
			if (usedP.has(c.pi) || usedS.has(c.si)) return
			usedP.add(c.pi); usedS.add(c.si)
			matches.push({ prediction: predictions[c.pi], predictionIndex: c.pi, person: activePeople[c.si], personIndex: c.si })
		})
		predictions.forEach((pred, pi) => {
			if (!pred || usedP.has(pi)) return
			const si = activePeople.findIndex((person, idx) => person && !usedS.has(idx) && (!nPeople[idx] || person.dead))
			if (si < 0) return
			usedP.add(pi); usedS.add(si)
			matches.push({ prediction: pred, predictionIndex: pi, person: activePeople[si], personIndex: si })
		})
		return matches.sort((a, b) => a.predictionIndex - b.predictionIndex)
	}
}

// Build a synthetic 478-landmark rigid 3D skull with person-specific anatomical proportions,
// then apply arbitrary 3D yaw/pitch/roll rotation, scale, translation, and optional horizontal mirror.
const createSyntheticSkull = ({
	cx = 0.5,
	cy = 0.5,
	scale = 0.14,
	yaw = 0,
	pitch = 0,
	roll = 0,
	flipped = false,
	proportions = {}
} = {}) => {
	const p = {
		eyeOuterX: 0.50,
		eyeInnerX: 0.21,
		noseTipY: 0.28,
		noseTipZ: -0.24,
		subnasaleY: 0.40,
		alarX: 0.18,
		foreheadY: -0.68,
		chinY: 0.92,
		templeX: 0.78,
		upperX: 0.72,
		cheekX: 0.44,
		cheekY: 0.26,
		...proportions
	}

	const cyaw = Math.cos(yaw), syaw = Math.sin(yaw)
	const cpitch = Math.cos(pitch), spitch = Math.sin(pitch)
	const croll = Math.cos(roll), sroll = Math.sin(roll)

	const transform = (lx, ly, lz) => {
		// Yaw around Y
		const x1 = lx * cyaw + lz * syaw
		const y1 = ly
		const z1 = -lx * syaw + lz * cyaw
		// Pitch around X
		const x2 = x1
		const y2 = y1 * cpitch - z1 * spitch
		const z2 = y1 * spitch + z1 * cpitch
		// Roll around Z
		const x3 = x2 * croll - y2 * sroll
		const y3 = x2 * sroll + y2 * croll
		const z3 = z2

		const sx = cx + x3 * scale
		const sy = cy + y3 * scale
		const sz = z3 * scale
		return { x: flipped ? 1 - sx : sx, y: sy, z: sz }
	}

	const keypoints = Array.from({ length: 478 }, () => transform(0, 0, 0))
	keypoints[33] = transform(-p.eyeOuterX, -0.08, -0.05)
	keypoints[263] = transform(p.eyeOuterX, -0.08, -0.05)
	keypoints[133] = transform(-p.eyeInnerX, -0.07, -0.08)
	keypoints[362] = transform(p.eyeInnerX, -0.07, -0.08)
	keypoints[168] = transform(0, -0.08, -0.11)
	keypoints[1] = transform(0, p.noseTipY, p.noseTipZ)
	keypoints[4] = keypoints[1]
	keypoints[2] = transform(0, p.subnasaleY, -0.14)
	keypoints[98] = transform(-p.alarX, p.subnasaleY - 0.03, -0.10)
	keypoints[327] = transform(p.alarX, p.subnasaleY - 0.03, -0.10)
	keypoints[10] = transform(0, p.foreheadY, -0.02)
	keypoints[152] = transform(0, p.chinY, -0.08)
	keypoints[234] = transform(-p.templeX, 0.0, 0.14)
	keypoints[454] = transform(p.templeX, 0.0, 0.14)
	keypoints[447] = keypoints[454]
	keypoints[127] = transform(-p.upperX, -0.22, 0.12)
	keypoints[356] = transform(p.upperX, -0.22, 0.12)
	keypoints[50] = transform(-p.cheekX, p.cheekY, -0.04)
	keypoints[280] = transform(p.cheekX, p.cheekY, -0.04)

	// Replicate face-landmarks-calculations.js box calculation
	const box = {
		xMin: flipped ? 1 - keypoints[234].x : keypoints[234].x,
		xMax: flipped ? 1 - keypoints[447].x : keypoints[447].x,
		yMin: keypoints[10].y,
		yMax: keypoints[152].y
	}
	return { keypoints, box, flipped }
}

// Render synthetic people (hair, skin, shirt) onto an RGBA frame buffer for Prototype 2 tests
const renderSyntheticFrame = (width, height, actors) => {
	const rgba = new Uint8ClampedArray(width * height * 4)
	// Neutral dark room background
	for (let i = 0; i < rgba.length; i += 4) {
		rgba[i] = 28; rgba[i + 1] = 32; rgba[i + 2] = 38; rgba[i + 3] = 255
	}
	const fillRect = (xMin, yMin, xMax, yMax, [r, g, b], jitter = 0) => {
		const x0 = Math.max(0, Math.floor(xMin * width))
		const x1 = Math.min(width, Math.ceil(xMax * width))
		const y0 = Math.max(0, Math.floor(yMin * height))
		const y1 = Math.min(height, Math.ceil(yMax * height))
		for (let y = y0; y < y1; y++) {
			for (let x = x0; x < x1; x++) {
				const idx = (y * width + x) * 4
				const shade = jitter ? ((x + y) % 3 - 1) * jitter : 0
				rgba[idx] = Math.max(0, Math.min(255, r + shade))
				rgba[idx + 1] = Math.max(0, Math.min(255, g + shade))
				rgba[idx + 2] = Math.max(0, Math.min(255, b + shade))
			}
		}
	}

	for (const actor of actors) {
		const { cx, cy, w, h, hair, skin, shirt, brightness = 1, glasses = false } = actor
		const scaleRGB = rgb => rgb.map(c => Math.round(Math.min(255, c * brightness)))
		const xMin = cx - w / 2, xMax = cx + w / 2
		const yMin = cy - h / 2, yMax = cy + h / 2
		// Hair band above forehead
		fillRect(xMin, yMin - h * 0.35, xMax, yMin + h * 0.1, scaleRGB(hair))
		// Face skin
		fillRect(xMin, yMin, xMax, yMax, scaleRGB(skin), 4)
		// Optional dark glasses bar across upper face
		if (glasses) {
			fillRect(xMin + w * 0.12, yMin + h * 0.25, xMax - w * 0.12, yMin + h * 0.42, [20, 20, 25])
		}
		// Shirt / upper torso
		fillRect(cx - w * 0.85, yMax + h * 0.18, cx + w * 0.85, yMax + h * 1.15, scaleRGB(shirt))
	}
	return rgba
}

const makeUnitVector = (seed, dim = 64) => {
	// Deterministic Mulberry32 PRNG so distinct seeds produce near-orthogonal vectors
	let state = (seed * 2654435761) >>> 0
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0
		let t = Math.imul(state ^ (state >>> 15), 1 | state)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5
	}
	const out = new Float32Array(dim)
	let normSq = 0
	for (let i = 0; i < dim; i++) {
		const v = next()
		out[i] = v
		normSq += v * v
	}
	const inv = 1 / Math.sqrt(normSq)
	for (let i = 0; i < dim; i++) out[i] *= inv
	return out
}

const perturbVector = (vec, noiseLevel = 0.05, seed = 1) => {
	const out = new Float32Array(vec.length)
	let normSq = 0
	for (let i = 0; i < vec.length; i++) {
		out[i] = vec[i] + Math.sin(seed * 31.7 + i * 7.3) * noiseLevel
		normSq += out[i] * out[i]
	}
	const inv = 1 / Math.sqrt(normSq)
	for (let i = 0; i < out.length; i++) out[i] *= inv
	return out
}

const createSlots = (count = 4) => Array.from({ length: count }, (_, i) => ({
	id: `person-${String.fromCharCode(97 + i)}`,
	storageKey: `p-${i + 1}`,
	boundingBox: null,
	dead: false,
	deadForDuration: 0,
	createdAt: -1
}))

// Runs the shipped PredictionMatcher with the exact Person.setAsLost() lifecycle semantics
const stepBaseline = (matcher, people, predictions, now) => {
	const matches = matcher.matchPredictionsToPeople(predictions, people)
	const seen = new Set()
	for (const match of matches) {
		seen.add(match.personIndex)
		const person = people[match.personIndex]
		person.boundingBox = match.prediction.box
		// Replicates person.js lines 1820-1834: only resurrects when createdAt === -1
		if (person.createdAt === -1) person.createdAt = now
		person.dead = person.createdAt < 0
		person.deadForDuration = person.createdAt < -1 ? now + person.createdAt : 0
	}
	people.forEach((person, idx) => {
		if (!seen.has(idx) && person.boundingBox) {
			if (person.createdAt >= -1) person.createdAt = -now
			person.dead = true
			person.deadForDuration = now + person.createdAt
		}
	})
	return matches
}

const countSwaps = (frameMatchesList) => {
	const ownerBySlot = new Map()
	const slotByOwner = new Map()
	let swaps = 0
	for (const matches of frameMatchesList) {
		for (const match of matches) {
			const owner = match.prediction?.truthId
			if (!owner) continue
			const prevOwner = ownerBySlot.get(match.personIndex)
			const prevSlot = slotByOwner.get(owner)
			if ((prevOwner && prevOwner !== owner) || (prevSlot !== undefined && prevSlot !== match.personIndex)) {
				swaps++
			}
			ownerBySlot.set(match.personIndex, owner)
			slotByOwner.set(owner, match.personIndex)
		}
	}
	return swaps
}

describe('Core building blocks', () => {
	test('Hungarian solver finds global minimum where greedy matching swaps', () => {
		// Row 0 prefers col 0 slightly (0.10 vs 0.12), while Row 1 ONLY fits col 0 well (0.11 vs 0.90).
		// Greedy picks (0->0, 1->1) cost 1.00; optimal picks (0->1, 1->0) cost 0.23.
		const assignment = solveLinearAssignment([
			[0.10, 0.12],
			[0.11, 0.90]
		])
		expect(assignment).toEqual([1, 0])
	})

	test('3D craniofacial geometry descriptor is invariant to 3D yaw/pitch/roll, scale, and mirroring', () => {
		const alicePro = { noseTipY: 0.24, alarX: 0.15, templeX: 0.72, foreheadY: -0.76, cheekX: 0.40 }
		const bobPro = { noseTipY: 0.36, alarX: 0.24, templeX: 0.90, foreheadY: -0.58, cheekX: 0.54 }

		const aliceFront = extractFaceGeometryDescriptor(createSyntheticSkull({ cx: 0.3, cy: 0.5, scale: 0.12, proportions: alicePro }))
		const aliceTurnedScaledFlipped = extractFaceGeometryDescriptor(createSyntheticSkull({
			cx: 0.7, cy: 0.4, scale: 0.19, yaw: 0.55, pitch: -0.25, roll: 0.2, flipped: true, proportions: alicePro
		}))
		const bobFront = extractFaceGeometryDescriptor(createSyntheticSkull({ cx: 0.3, cy: 0.5, scale: 0.12, proportions: bobPro }))

		const samePersonDist = geometryDistance(aliceFront, aliceTurnedScaledFlipped)
		const diffPersonDist = geometryDistance(aliceFront, bobFront)

		expect(samePersonDist).toBeLessThan(0.02)
		expect(diffPersonDist).toBeGreaterThan(0.35)
		expect(diffPersonDist).toBeGreaterThan(samePersonDist * 10)
	})

	test('robust landmark box prevents width collapse during strong head yaw', () => {
		const turned = createSyntheticSkull({ cx: 0.5, cy: 0.5, scale: 0.15, yaw: 0.85, flipped: true })
		const rawWidth = Math.abs(turned.box.xMax - turned.box.xMin)
		const robust = extractRobustBox(turned)
		expect(robust.width).toBeGreaterThan(rawWidth)
		expect(robust.width / robust.height).toBeGreaterThanOrEqual(0.68)
	})

	test('Prototype 2 visual appearance descriptor separates different people and survives brightness/position changes', () => {
		const alice = { cx: 0.25, cy: 0.45, w: 0.14, h: 0.22, hair: [40, 28, 20], skin: [220, 178, 150], shirt: [35, 110, 210], glasses: true }
		const bob = { cx: 0.75, cy: 0.45, w: 0.14, h: 0.22, hair: [200, 175, 110], skin: [155, 108, 78], shirt: [210, 65, 45], glasses: false }

		const frame1 = renderSyntheticFrame(160, 120, [alice, bob])
		const aliceMovedDim = { ...alice, cx: 0.72, cy: 0.48, brightness: 0.82 }
		const frame2 = renderSyntheticFrame(160, 120, [aliceMovedDim])

		const boxOf = a => ({ xMin: a.cx - a.w / 2, xMax: a.cx + a.w / 2, yMin: a.cy - a.h / 2, yMax: a.cy + a.h / 2 })
		const dAlice1 = extractAppearanceFromPixels(frame1, 160, 120, { box: boxOf(alice) })
		const dBob1 = extractAppearanceFromPixels(frame1, 160, 120, { box: boxOf(bob) })
		const dAlice2 = extractAppearanceFromPixels(frame2, 160, 120, { box: boxOf(aliceMovedDim) })

		expect(dAlice1).toHaveLength(APPEARANCE_DESCRIPTOR_LENGTH)
		const sameDist = appearanceDistance(dAlice1, dAlice2)
		const diffDist = appearanceDistance(dAlice1, dBob1)

		expect(sameDist).toBeLessThan(0.15)
		expect(diffDist).toBeGreaterThan(0.45)
	})

	test('Prototype 3 FaceProfileStore enrols, persists, identifies multi-pose profiles, and rejects unknown guests', () => {
		const backing = new Map()
		const storage = {
			getItem: k => backing.get(k) ?? null,
			setItem: (k, v) => backing.set(k, v),
			removeItem: k => backing.delete(k)
		}

		const store = new FaceProfileStore({ storage })
		const aliceEmb = makeUnitVector(10, 128)
		const bobEmb = makeUnitVector(20, 128)
		const strangerEmb = makeUnitVector(99, 128)

		const alice = store.enrol('  Alice  ', { embedding: aliceEmb }, { preferredSlot: 0, settings: { instrument: 'Grand Piano' } })
		store.addTemplate(alice.id, { embedding: perturbVector(aliceEmb, 0.04, 2) })
		store.enrol('Bob', { embedding: bobEmb }, { preferredSlot: 1, settings: { instrument: 'Electric Bass' } })

		// Reload from local storage into a fresh instance (cross-session persistence)
		const reloaded = new FaceProfileStore({ storage })
		expect(reloaded.list().map(p => p.name)).toEqual(['Alice', 'Bob'])
		expect(reloaded.get(alice.id).settings.instrument).toBe('Grand Piano')

		// Recognises Alice with realistic frame noise
		const hitAlice = reloaded.identify({ embedding: perturbVector(aliceEmb, 0.06, 5) })
		expect(hitAlice?.profile.name).toBe('Alice')
		expect(hitAlice?.confidence).toBeGreaterThan(0.85)

		// Recognises Bob
		const hitBob = reloaded.identify({ embedding: perturbVector(bobEmb, 0.05, 7) })
		expect(hitBob?.profile.name).toBe('Bob')

		// Rejects an un-enrolled stranger as null (Guest) instead of mis-assigning
		expect(reloaded.identify({ embedding: strangerEmb })).toBeNull()

		// JSON export contains no raw photos/data URLs
		const exported = reloaded.exportJSON()
		expect(exported).not.toContain('data:image')
		expect(JSON.parse(exported).profiles).toHaveLength(2)
	})

	test('event-driven neural scheduler avoids running embeddings on steady isolated frames', () => {
		expect(shouldComputeNeuralEmbedding({ isNew: true, now: 1000 })).toBe(true)
		expect(shouldComputeNeuralEmbedding({ justReappeared: true, lastEmbeddedAt: 950, now: 1000 })).toBe(true)
		expect(shouldComputeNeuralEmbedding({ isCrowded: false, lastEmbeddedAt: 900, now: 1000 })).toBe(false)
		expect(shouldComputeNeuralEmbedding({ isCrowded: true, lastEmbeddedAt: 700, now: 1000 })).toBe(true)
		expect(shouldComputeNeuralEmbedding({ isCrowded: false, lastEmbeddedAt: 0, now: 1600 })).toBe(true)
	})
})

describe('Multi-face anti-swap stress benchmarks: Shipped Baseline vs Prototypes', () => {
	const makePred = (truthId, cx, cy, extras = {}) => {
		const w = extras.w ?? 0.14
		const h = extras.h ?? 0.22
		return {
			truthId,
			box: { xMin: cx - w / 2, xMax: cx + w / 2, yMin: cy - h / 2, yMax: cy + h / 2 },
			...extras
		}
	}

	test('Scenario 1: 1-frame dropout + 3rd person entering — Legacy steals Alice slot, Prototypes & upgraded PredictionMatcher prevent theft', () => {
		const baseline = new LegacyGreedyMatcher()
		const basePeople = createSlots(4)
		const proto = new IdentityTracker({ useAppearance: false, useEmbeddings: false })
		const protoPeople = createSlots(4)
		const shipped = new PredictionMatcher()
		const shippedPeople = createSlots(4)

		const baseFrames = []
		const protoFrames = []
		const shippedFrames = []

		// Frame 0-5: Alice at 0.2, Bob at 0.5
		for (let f = 0; f < 6; f++) {
			const preds = [makePred('Alice', 0.2, 0.45), makePred('Bob', 0.5, 0.45)]
			const now = 1000 + f * 33
			baseFrames.push(stepBaseline(baseline, basePeople, preds, now))
			protoFrames.push(proto.matchPredictionsToPeople(preds, protoPeople, { now }))
			shippedFrames.push(shipped.matchPredictionsToPeople(preds, shippedPeople, { now }))
		}
		// Frame 6: Alice blinks out for 1 frame -> old setAsLost() immediately marked Slot 0 dead=true!
		{
			const preds = [makePred('Bob', 0.5, 0.45)]
			baseFrames.push(stepBaseline(baseline, basePeople, preds, 1200))
			protoFrames.push(proto.matchPredictionsToPeople(preds, protoPeople, { now: 1200 }))
			shippedFrames.push(shipped.matchPredictionsToPeople(preds, shippedPeople, { now: 1200 }))
		}
		// Frame 7: 33ms later Alice is still occluded while Carol enters on the right at 0.85
		{
			const preds = [makePred('Bob', 0.5, 0.45), makePred('Carol', 0.85, 0.45)]
			baseFrames.push(stepBaseline(baseline, basePeople, preds, 1233))
			protoFrames.push(proto.matchPredictionsToPeople(preds, protoPeople, { now: 1233 }))
			shippedFrames.push(shipped.matchPredictionsToPeople(preds, shippedPeople, { now: 1233 }))
		}
		// Frame 8: Alice returns at 0.2 on the very next frame!
		{
			const preds = [makePred('Alice', 0.2, 0.45), makePred('Bob', 0.5, 0.45), makePred('Carol', 0.85, 0.45)]
			baseFrames.push(stepBaseline(baseline, basePeople, preds, 1266))
			protoFrames.push(proto.matchPredictionsToPeople(preds, protoPeople, { now: 1266 }))
			shippedFrames.push(shipped.matchPredictionsToPeople(preds, shippedPeople, { now: 1266 }))
		}

		// Legacy baseline fails: Carol stole Slot 0 (Alice's slot)
		const finalBaseAlice = baseFrames.at(-1).find(m => m.prediction.truthId === 'Alice')
		const finalBaseCarol = baseFrames.at(-1).find(m => m.prediction.truthId === 'Carol')
		expect(finalBaseCarol.personIndex).toBe(0)
		expect(finalBaseAlice.personIndex).toBe(2)
		expect(countSwaps(baseFrames)).toBeGreaterThan(0)

		// Prototype 1 AND upgraded shipped PredictionMatcher succeed with 0 swaps!
		expect(countSwaps(protoFrames)).toBe(0)
		expect(countSwaps(shippedFrames)).toBe(0)
		expect(shippedFrames.at(-1).find(m => m.prediction.truthId === 'Alice').personIndex).toBe(0)
		expect(shippedFrames.at(-1).find(m => m.prediction.truthId === 'Bob').personIndex).toBe(1)
		expect(shippedFrames.at(-1).find(m => m.prediction.truthId === 'Carol').personIndex).toBe(2)
	})

	test('Scenario 2: Two players crossing paths — Legacy swaps them, Prototype 1 & upgraded PredictionMatcher keep them locked', () => {
		const baseline = new LegacyGreedyMatcher()
		const basePeople = createSlots(4)
		const proto = new IdentityTracker({ useAppearance: false, useEmbeddings: false })
		const protoPeople = createSlots(4)
		const shipped = new PredictionMatcher()
		const shippedPeople = createSlots(4)

		const aliceGeom = makeUnitVector(1, 16)
		const bobGeom = makeUnitVector(2, 16)

		const baseFrames = []
		const protoFrames = []
		const shippedFrames = []

		// 30 frames: Alice walks left->right (0.15 -> 0.85) passing in front of Bob (0.82 -> 0.18).
		// At the exact overlap (frames 14-15), Bob is momentarily occluded behind Alice as happens in real cameras.
		for (let f = 0; f <= 30; f++) {
			const t = f / 30
			const ax = 0.15 + t * 0.70
			const bx = 0.82 - t * 0.64
			const preds = [makePred('Alice', ax, 0.45, { geometryDescriptor: aliceGeom })]
			if (f !== 14 && f !== 15) {
				preds.push(makePred('Bob', bx, 0.45, { geometryDescriptor: bobGeom }))
			}
			if (f >= 16) preds.reverse()
			const now = 1000 + f * 33
			baseFrames.push(stepBaseline(baseline, basePeople, preds, now))
			protoFrames.push(proto.matchPredictionsToPeople(preds, protoPeople, { now }))
			shippedFrames.push(shipped.matchPredictionsToPeople(preds, shippedPeople, { now }))
		}

		expect(countSwaps(baseFrames)).toBeGreaterThan(0)
		expect(countSwaps(protoFrames)).toBe(0)
		expect(countSwaps(shippedFrames)).toBe(0)
		expect(shippedFrames.at(-1).find(m => m.prediction.truthId === 'Alice').personIndex).toBe(0)
		expect(shippedFrames.at(-1).find(m => m.prediction.truthId === 'Bob').personIndex).toBe(1)
	})

	test('Scenario 3: Simultaneous brief dropout + shift + reversed order — Legacy swaps, Prototype 2 & upgraded PredictionMatcher recover', () => {
		const baseline = new LegacyGreedyMatcher()
		const basePeople = createSlots(4)
		const proto = new IdentityTracker({ useEmbeddings: false })
		const protoPeople = createSlots(4)
		const shipped = new PredictionMatcher()
		const shippedPeople = createSlots(4)

		const aliceApp = makeUnitVector(11, 96)
		const bobApp = makeUnitVector(22, 96)

		const baseFrames = []
		const protoFrames = []
		const shippedFrames = []

		for (let f = 0; f < 5; f++) {
			const preds = [
				makePred('Alice', 0.25, 0.45, { appearanceDescriptor: aliceApp }),
				makePred('Bob', 0.75, 0.45, { appearanceDescriptor: bobApp })
			]
			const now = 1000 + f * 33
			baseFrames.push(stepBaseline(baseline, basePeople, preds, now))
			protoFrames.push(proto.matchPredictionsToPeople(preds, protoPeople, { now }))
			shippedFrames.push(shipped.matchPredictionsToPeople(preds, shippedPeople, { now }))
		}
		stepBaseline(baseline, basePeople, [], 1200)
		proto.matchPredictionsToPeople([], protoPeople, { now: 1200 })
		shipped.matchPredictionsToPeople([], shippedPeople, { now: 1200 })

		const bobBack = [makePred('Bob', 0.54, 0.45, { appearanceDescriptor: bobApp })]
		baseFrames.push(stepBaseline(baseline, basePeople, bobBack, 1266))
		protoFrames.push(proto.matchPredictionsToPeople(bobBack, protoPeople, { now: 1266 }))
		shippedFrames.push(shipped.matchPredictionsToPeople(bobBack, shippedPeople, { now: 1266 }))

		const bothBack = [
			makePred('Bob', 0.54, 0.45, { appearanceDescriptor: bobApp }),
			makePred('Alice', 0.25, 0.45, { appearanceDescriptor: aliceApp })
		]
		baseFrames.push(stepBaseline(baseline, basePeople, bothBack, 1300))
		protoFrames.push(proto.matchPredictionsToPeople(bothBack, protoPeople, { now: 1300 }))
		shippedFrames.push(shipped.matchPredictionsToPeople(bothBack, shippedPeople, { now: 1300 }))

		expect(baseFrames.at(-1).find(m => m.prediction.truthId === 'Bob').personIndex).toBe(0)
		expect(baseFrames.at(-1).find(m => m.prediction.truthId === 'Alice').personIndex).toBe(1)

		expect(countSwaps(protoFrames)).toBe(0)
		expect(countSwaps(shippedFrames)).toBe(0)
		expect(shippedFrames.at(-1).find(m => m.prediction.truthId === 'Alice').personIndex).toBe(0)
		expect(shippedFrames.at(-1).find(m => m.prediction.truthId === 'Bob').personIndex).toBe(1)
	})

	test('Scenario 4: Leave camera completely and return on opposite sides — Prototype 3 restores named profiles & slots', () => {
		const backing = new Map()
		const store = new FaceProfileStore({
			storage: {
				getItem: k => backing.get(k) ?? null,
				setItem: (k, v) => backing.set(k, v),
				removeItem: k => backing.delete(k)
			}
		})
		const aliceEmb = makeUnitVector(101, 128)
		const bobEmb = makeUnitVector(202, 128)
		store.enrol('Alice', { embedding: aliceEmb }, { preferredSlot: 0, settings: { instrument: 'Grand Piano' } })
		store.enrol('Bob', { embedding: bobEmb }, { preferredSlot: 1, settings: { instrument: 'Electric Bass' } })

		const tracker = new IdentityTracker({ graceWindowMs: 1000 })
		const people = createSlots(4)

		// Session start: Alice on left, Bob on right
		const start = tracker.matchPredictionsToPeople([
			makePred('Alice', 0.22, 0.45, { faceEmbedding: aliceEmb }),
			makePred('Bob', 0.78, 0.45, { faceEmbedding: bobEmb })
		], people, { now: 1000, profileStore: store })
		expect(start.find(m => m.prediction.truthId === 'Alice')).toMatchObject({ personIndex: 0, profileName: 'Alice' })
		expect(start.find(m => m.prediction.truthId === 'Bob')).toMatchObject({ personIndex: 1, profileName: 'Bob' })

		// Both leave the room for 10 seconds (well past grace window!)
		tracker.matchPredictionsToPeople([], people, { now: 5000, profileStore: store })

		// Return 10s later standing on OPPOSITE sides of the camera!
		const returned = tracker.matchPredictionsToPeople([
			makePred('Bob', 0.22, 0.45, { faceEmbedding: perturbVector(bobEmb, 0.04, 3) }),
			makePred('Alice', 0.78, 0.45, { faceEmbedding: perturbVector(aliceEmb, 0.04, 4) })
		], people, { now: 12000, profileStore: store })

		const aliceAfter = returned.find(m => m.prediction.truthId === 'Alice')
		const bobAfter = returned.find(m => m.prediction.truthId === 'Bob')
		expect(aliceAfter.personIndex).toBe(0)
		expect(aliceAfter.profileName).toBe('Alice')
		expect(bobAfter.personIndex).toBe(1)
		expect(bobAfter.profileName).toBe('Bob')
	})

	test('1-click manual swapSlots cleanly exchanges two tracked players', () => {
		const tracker = new IdentityTracker()
		const people = createSlots(2)
		tracker.matchPredictionsToPeople([
			makePred('Alice', 0.25, 0.45),
			makePred('Bob', 0.75, 0.45)
		], people, { now: 1000 })

		tracker.swapSlots(people[0], people[1])

		const next = tracker.matchPredictionsToPeople([
			makePred('Alice', 0.25, 0.45),
			makePred('Bob', 0.75, 0.45)
		], people, { now: 1033 })

		expect(next.find(m => m.prediction.truthId === 'Alice').personIndex).toBe(1)
		expect(next.find(m => m.prediction.truthId === 'Bob').personIndex).toBe(0)
	})
})

describe('Prototype 4 (Combined Tiered Hybrid) & Live App Fixes', () => {
	test('Int8 Base64 CompactProfileStore is >6x smaller than Float32 JSON, deduplicates poses, and preserves recognition', () => {
		const raw = Int8Array.from([-127, -42, 0, 17, 127, -1, 64, 33])
		expect(decodeInt8Base64(encodeInt8Base64(raw))).toEqual(raw)

		const mem = () => {
			const m = new Map()
			return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }
		}
		const backing = mem()
		const floatStore = new FaceProfileStore({ storage: mem() })
		const compactStore = new CompactProfileStore({ storage: backing, saveDebounceMs: 0 })

		const aliceEmb = makeUnitVector(11, 128)
		const bobEmb = makeUnitVector(22, 128)
		const aliceGeom = makeUnitVector(33, 16)
		const aliceApp96 = makeUnitVector(44, 96)
		const aliceApp46 = makeUnitVector(44, COMPACT_APPEARANCE_DIM)

		const fp = floatStore.enrol('Alice', { geometry: aliceGeom, appearance: aliceApp96, embedding: aliceEmb }, { preferredSlot: 0 })
		const cp = compactStore.enrol('Alice', { geometry: aliceGeom, appearance: aliceApp46, embedding: aliceEmb }, { preferredSlot: 0 })
		compactStore.enrol('Bob', { embedding: bobEmb }, { preferredSlot: 1 })

		// Adding a near-identical pose merges instead of growing template count
		compactStore.addTemplate(cp.id, { geometry: aliceGeom, appearance: aliceApp46, embedding: perturbVector(aliceEmb, 0.01, 2) })
		expect(compactStore.get(cp.id).templates).toHaveLength(1)

		// Compare storage size for 1 full profile
		const floatBytes = JSON.stringify(floatStore.save()).length
		const singleCompact = new CompactProfileStore({ storage: mem(), saveDebounceMs: 0 })
		singleCompact.enrol('Alice', { geometry: aliceGeom, appearance: aliceApp46, embedding: aliceEmb }, { preferredSlot: 0 })
		expect(floatBytes / singleCompact.byteSize()).toBeGreaterThan(6)

		// Reload from storage and identify Alice vs Bob vs stranger
		const reloaded = new CompactProfileStore({ storage: backing, saveDebounceMs: 0 })
		expect(reloaded.identify({ embedding: perturbVector(aliceEmb, 0.05, 5) })?.profile.name).toBe('Alice')
		expect(reloaded.identify({ embedding: perturbVector(bobEmb, 0.05, 6) })?.profile.name).toBe('Bob')
		expect(reloaded.identify({ embedding: makeUnitVector(999, 128) })).toBeNull()
	})

	test('HybridFaceIdentityEngine hits Tier 0 fast path on steady frames and recovers with 0 swaps after long absence', () => {
		const backing = new Map()
		const store = new CompactProfileStore({
			storage: { getItem: k => backing.get(k) ?? null, setItem: (k, v) => backing.set(k, v), removeItem: k => backing.delete(k) },
			saveDebounceMs: 0
		})
		const aliceEmb = makeUnitVector(501, 128)
		const bobEmb = makeUnitVector(502, 128)
		store.enrol('Alice', { embedding: aliceEmb }, { preferredSlot: 0 })
		store.enrol('Bob', { embedding: bobEmb }, { preferredSlot: 1 })

		const engine = new HybridFaceIdentityEngine({ graceWindowMs: 1000 })
		const people = createSlots(4)
		const makeF = (id, cx, emb) => ({
			truthId: id,
			box: { xMin: cx - 0.06, xMax: cx + 0.06, yMin: 0.35, yMax: 0.55 },
			faceEmbedding: emb
		})

		// 10 steady frames -> should engage Tier 0 fast path after frame 0
		for (let f = 0; f < 10; f++) {
			engine.matchPredictionsToPeople([makeF('Alice', 0.22 + f * 0.002, aliceEmb), makeF('Bob', 0.78 - f * 0.002, bobEmb)], people, { now: 1000 + f * 33, profileStore: store })
		}
		expect(engine.stats.fastPathFrames).toBeGreaterThanOrEqual(8)

		// Return 10s later on swapped sides -> Tier 3 CompactProfileStore puts each back in their slot
		const returned = engine.matchPredictionsToPeople([
			makeF('Bob', 0.22, perturbVector(bobEmb, 0.04, 1)),
			makeF('Alice', 0.78, perturbVector(aliceEmb, 0.04, 2))
		], people, { now: 12000, profileStore: store })
		expect(returned.find(m => m.prediction.truthId === 'Alice')).toMatchObject({ personIndex: 0, profileName: 'Alice' })
		expect(returned.find(m => m.prediction.truthId === 'Bob')).toMatchObject({ personIndex: 1, profileName: 'Bob' })
	})

	test('live-app compact appearance sampler extracts 46-byte Int8 descriptors cleanly', () => {
		const alice = { cx: 0.25, cy: 0.45, w: 0.14, h: 0.22, hair: [35, 25, 18], skin: [220, 175, 145], shirt: [30, 100, 220] }
		const bob = { cx: 0.75, cy: 0.45, w: 0.14, h: 0.22, hair: [210, 180, 110], skin: [150, 105, 75], shirt: [215, 65, 45] }
		const rgba = renderSyntheticFrame(80, 60, [alice, bob])
		const boxOf = a => ({ xMin: a.cx - a.w / 2, xMax: a.cx + a.w / 2, yMin: a.cy - a.h / 2, yMax: a.cy + a.h / 2 })
		const aDesc = extractCompactAppearance(rgba, 80, 60, boxOf(alice))
		const bDesc = extractCompactAppearance(rgba, 80, 60, boxOf(bob))
		const aDesc2 = extractCompactAppearanceFromPixels(rgba, 80, 60, boxOf(alice))
		expect(aDesc).toBeInstanceOf(Int8Array)
		expect(aDesc).toHaveLength(COMPACT_APPEARANCE_DIM)
		expect(aDesc).toEqual(aDesc2)
		expect(aDesc).not.toEqual(bDesc)
	})

	test('live-app Person immediately resurrects on fresh prediction after 1-frame setAsLost()', () => {
		document.body.innerHTML = `<div id="person-a" hidden>
			<button class="face-button"></button>
			<button class="emoji-button"></button>
			<div class="emoji-controls"></div>
			<button class="note-button"></button>
			<button class="mode-button"></button>
		</div><form class="person-a-controls"></form>`

		let now = 1000
		const spy = jest.spyOn(performance, 'now').mockImplementation(() => now)
		const person = new Person(0)
		person.emojiDetector = { detect: () => person.emoticon, reset() {} }
		const pred = { box: { xMin: 0.2, xMax: 0.4, yMin: 0.2, yMax: 0.5 }, yaw: 0, pitch: 0, roll: 0, leftEyeClosed: false, rightEyeClosed: false, time: 1 }

		person.update(pred, 1)
		expect(person.alive).toBe(true)
		expect(person.dead).toBe(false)

		// Miss 1 frame -> setAsLost() starts dying timer
		now = 1033
		expect(person.setAsLost()).toBe(false)
		expect(person.dead).toBe(true)

		// Face returns 33ms later BEFORE timeToDie (1000ms) -> must immediately resurrect!
		now = 1066
		person.update({ ...pred, time: 1.066 }, 1.066)
		expect(person.alive).toBe(true)
		expect(person.dead).toBe(false)
		expect(person.deadForDuration).toBe(0)

		// Genuine full timeout (no fresh prediction, only update(null)) still kills after timeToDie
		now = 1100
		person.setAsLost()
		now = 2200
		expect(person.setAsLost()).toBe(true)
		spy.mockRestore()
	})

	test('PersonManager uses a stateful PredictionMatcher and supports manual slot swapping', () => {
		const manager = new PersonManager()
		const people = createSlots(2)
		const preds = [
			{ truthId: 'Alice', box: { xMin: 0.15, xMax: 0.29, yMin: 0.3, yMax: 0.5 } },
			{ truthId: 'Bob', box: { xMin: 0.65, xMax: 0.79, yMin: 0.3, yMax: 0.5 } }
		]
		manager.matchPredictionsToPeople(preds, people, { now: 1000 })
		manager.swapPeopleSlots(0, 1)
		const afterSwap = manager.matchPredictionsToPeople(preds, people, { now: 1033 })
		expect(afterSwap.find(m => m.prediction.truthId === 'Alice').personIndex).toBe(1)
		expect(afterSwap.find(m => m.prediction.truthId === 'Bob').personIndex).toBe(0)
	})

	test('production PlayerProfileStore saves, persists, restores settings, and auto-identifies via PersonManager', async () => {
		const backing = new Map()
		const storage = {
			getItem: k => backing.get(k) ?? null,
			setItem: (k, v) => backing.set(k, v),
			removeItem: k => backing.delete(k)
		}
		const store = new PlayerProfileStore({ storage, saveDebounceMs: 0 })

		const aliceSkull = createSyntheticSkull({ cx: 0.25, cy: 0.45, scale: 0.14, proportions: { noseTipY: 0.24, alarX: 0.15, templeX: 0.72, foreheadY: -0.76, cheekX: 0.40 } })
		const bobSkull = createSyntheticSkull({ cx: 0.75, cy: 0.45, scale: 0.14, proportions: { noseTipY: 0.36, alarX: 0.24, templeX: 0.90, foreheadY: -0.58, cheekX: 0.54 } })
		const aliceGeom = extractProfileGeometryInt8(aliceSkull)
		const bobGeom = extractProfileGeometryInt8(bobSkull)

		const fakePerson = {
			displayName: 'Alex <&>',
			instrumentType: 'composite',
			activePresetIndex: 12,
			inputMode: 'mouth',
			noteSequence: 'pentatonic-major',
			options: { playMode: 'chord', octaveLow: 3, octaveHigh: 5, autoRepeat: true },
			setDisplayName(v) { this.displayName = v },
			setOptions(o) { Object.assign(this.options, o) },
			setNoteSequence(s) { this.noteSequence = s },
			setPlayMode(m) { this.options.playMode = m },
			loadPreset: jest.fn(async p => { fakePerson.activePresetIndex = p }),
			setInstrumentType: jest.fn(async () => {})
		}

		const { profile: savedAlice } = store.saveProfile({
			name: fakePerson.displayName,
			preferredSlot: 0,
			settings: snapshotPersonProfileSettings(fakePerson),
			sample: { geometryInt8: aliceGeom }
		})
		store.saveProfile({
			name: 'Sam',
			preferredSlot: 1,
			settings: { preset: 33 },
			sample: { geometryInt8: bobGeom }
		})

		// Verify persistence reload & zero photo storage
		const reloaded = new PlayerProfileStore({ storage, saveDebounceMs: 0 })
		expect(reloaded.serialise()).not.toContain('data:image')
		expect(reloaded.list().map(p => p.name)).toEqual(['Alex <&>', 'Sam'])

		// PersonManager automatically identifies returning Alex on the opposite side of the camera
		const manager = new PersonManager()
		const people = createSlots(2)
		const aliceReturnedTurned = createSyntheticSkull({ cx: 0.78, cy: 0.48, scale: 0.16, yaw: 0.4, proportions: { noseTipY: 0.24, alarX: 0.15, templeX: 0.72, foreheadY: -0.76, cheekX: 0.40 } })
		const matches = manager.matchPredictionsToPeople([aliceReturnedTurned], people, { now: 1000, profileStore: reloaded })
		expect(matches[0]).toMatchObject({ personIndex: 0, profileId: savedAlice.id, profileName: 'Alex <&>' })

		// applyProfileToPerson restores name, options & preset cleanly
		const target = {
			displayName: '',
			instrumentType: 'composite',
			activePresetIndex: 0,
			noteSequence: 'major',
			options: { playMode: 'auto', octaveLow: 2, octaveHigh: 6 },
			setDisplayName(v) { this.displayName = v },
			setOptions(o) { Object.assign(this.options, o) },
			setNoteSequence(s) { this.noteSequence = s },
			setPlayMode(m) { this.options.playMode = m },
			loadPreset: jest.fn(async p => { target.activePresetIndex = p }),
			setInstrumentType: jest.fn(async () => {})
		}
		await applyProfileToPerson(target, reloaded.get(savedAlice.id))
		expect(target.displayName).toBe('Alex <&>')
		expect(target.matchedProfileId).toBe(savedAlice.id)
		expect(target.options.octaveLow).toBe(3)
		expect(target.noteSequence).toBe('pentatonic-major')
		expect(target.loadPreset).toHaveBeenCalledWith(12)
	})

	test('player instrument panel renders accessible local profile & swap controls and wires actions', async () => {
		document.body.innerHTML = `<div id="person-a" hidden>
			<button class="face-button"></button>
			<button class="emoji-button"></button>
			<div class="emoji-controls"></div>
			<button class="note-button"></button>
			<button class="mode-button"></button>
		</div><form class="person-a-controls"></form>`

		const person = new Person(0)
		person.matchedProfileId = 'p1'
		person.getSavedProfiles = () => [{ id: 'p1', name: 'Alex <&>', templates: [{}] }]
		person.canSwapPlayerSlot = () => true
		person.onProfileAction = jest.fn()

		await populateInstrumentPanel(person.controls, { name: 'Oscillator', getPresets: async () => [] }, person)
		const cleanup = addInteractivityToInstrumentPanel(person.controls, person.onInstrumentInput.bind(person))

		const select = person.controls.querySelector('[data-person-action="assignProfile"]')
		const saveBtn = person.controls.querySelector('[data-person-action="saveProfile"]')
		const forgetBtn = person.controls.querySelector('[data-person-action="forgetProfile"]')
		const swapBtn = person.controls.querySelector('[data-person-action="swapPlayerSlot"]')
		const status = person.controls.querySelector('[data-profile-status]')

		expect(select).not.toBeNull()
		expect(select.value).toBe('p1')
		expect(select.options[1].textContent).toContain('Alex <&>')
		expect(saveBtn.disabled).toBe(false)
		expect(forgetBtn.disabled).toBe(false)
		expect(swapBtn.disabled).toBe(false)
		expect(status.getAttribute('aria-live')).toBe('polite')

		saveBtn.click()
		expect(person.onProfileAction).toHaveBeenCalledWith('save', person)

		forgetBtn.click()
		expect(person.onProfileAction).toHaveBeenCalledWith('forget', person)

		swapBtn.click()
		expect(person.onProfileAction).toHaveBeenCalledWith('swap', person)

		select.value = ''
		select.dispatchEvent(new Event('change', { bubbles: true }))
		expect(person.onProfileAction).toHaveBeenCalledWith('assign', person, '')

		cleanup()
	})
})
