/**
 * Benchmark & Profiler comparing ALL face-identity & anti-swap approaches:
 *   1. Legacy Greedy Matcher (original shipped baseline)
 *   2. Prototype 1: Kinematic + Hungarian + Grace + 3D Geometry
 *   3. Prototype 2: + Full-Frame 96-D Appearance (160x120 every frame)
 *   4. Prototype 3: + Float32 JSON Profile Store + Appearance
 *   5. Prototype 4: Combined Adaptive Tiered Hybrid (Tier 0 Fast-Path + On-Demand 80x60 + Int8 Base64 Profiles)
 *   6. Upgraded Shipped PredictionMatcher (live app implementation)
 *
 * Run with: node tests/face-identity-benchmark.node.mjs
 */

import { performance } from 'node:perf_hooks'
import { PredictionMatcher } from '../packages/photosynth/src/matcher.js'
import { IdentityTracker, normaliseBox } from '../source/tests/face-identity-tracker.js'
import { extractAppearanceFromPixels, appearanceDistance } from '../source/tests/face-identity-appearance.js'
import { FaceProfileStore } from '../source/tests/face-profile-store.js'
import { PlayerProfileStore } from '../source/people/face-profiles.js'
import { extractCompactAppearance } from '../source/people/face-appearance.js'

// --- Preserved Legacy Greedy Matcher (pre-fix baseline) ---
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

// --- Synthetic 478-landmark skull & RGBA frame generators ---
const makeSkull = (cx, cy, scale, yaw, prop) => {
	const cyaw = Math.cos(yaw), syaw = Math.sin(yaw)
	const tr = (lx, ly, lz) => ({
		x: cx + (lx * cyaw + lz * syaw) * scale,
		y: cy + ly * scale,
		z: (-lx * syaw + lz * cyaw) * scale
	})
	const kp = new Array(478)
	const origin = tr(0, 0, 0)
	for (let i = 0; i < 478; i++) kp[i] = origin
	kp[33] = tr(-0.50, -0.08, -0.05)
	kp[263] = tr(0.50, -0.08, -0.05)
	kp[133] = tr(-0.21, -0.07, -0.08)
	kp[362] = tr(0.21, -0.07, -0.08)
	kp[168] = tr(0, -0.08, -0.11)
	kp[1] = tr(0, prop.noseY, -0.24)
	kp[4] = kp[1]
	kp[2] = tr(0, prop.noseY + 0.12, -0.14)
	kp[98] = tr(-prop.alarX, prop.noseY + 0.09, -0.10)
	kp[327] = tr(prop.alarX, prop.noseY + 0.09, -0.10)
	kp[10] = tr(0, prop.foreY, -0.02)
	kp[152] = tr(0, 0.92, -0.08)
	kp[234] = tr(-prop.templeX, 0, 0.14)
	kp[454] = tr(prop.templeX, 0, 0.14)
	kp[447] = kp[454]
	kp[127] = tr(-prop.templeX * 0.92, -0.22, 0.12)
	kp[356] = tr(prop.templeX * 0.92, -0.22, 0.12)
	kp[50] = tr(-prop.cheekX, 0.26, -0.04)
	kp[280] = tr(prop.cheekX, 0.26, -0.04)
	return {
		keypoints: kp,
		flipped: false,
		box: { xMin: kp[234].x, xMax: kp[447].x, yMin: kp[10].y, yMax: kp[152].y }
	}
}

const makeRgbaFrame = (width, height, actors) => {
	const rgba = new Uint8ClampedArray(width * height * 4)
	for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 25; rgba[i + 1] = 28; rgba[i + 2] = 35; rgba[i + 3] = 255 }
	const fill = (xMin, yMin, xMax, yMax, rgb) => {
		const x0 = Math.max(0, Math.floor(xMin * width)), x1 = Math.min(width, Math.ceil(xMax * width))
		const y0 = Math.max(0, Math.floor(yMin * height)), y1 = Math.min(height, Math.ceil(yMax * height))
		for (let y = y0; y < y1; y++) {
			for (let x = x0; x < x1; x++) {
				const idx = (y * width + x) * 4
				rgba[idx] = rgb[0]; rgba[idx + 1] = rgb[1]; rgba[idx + 2] = rgb[2]
			}
		}
	}
	for (const a of actors) {
		const xMin = a.cx - 0.06, xMax = a.cx + 0.06, yMin = a.cy - 0.10, yMax = a.cy + 0.10
		fill(xMin, yMin - 0.05, xMax, yMin + 0.02, a.hair)
		fill(xMin, yMin, xMax, yMax, a.skin)
		fill(a.cx - 0.09, yMax + 0.03, a.cx + 0.09, yMax + 0.18, a.shirt)
	}
	return rgba
}

const makeUnitVec = (seed, dim) => {
	let s = (seed * 2654435761) >>> 0
	const next = () => {
		s = (s + 0x6d2b79f5) >>> 0
		let t = Math.imul(s ^ (s >>> 15), 1 | s)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5
	}
	const out = new Float32Array(dim)
	let n = 0
	for (let i = 0; i < dim; i++) { out[i] = next(); n += out[i] * out[i] }
	const inv = 1 / Math.sqrt(n)
	for (let i = 0; i < dim; i++) out[i] *= inv
	return out
}

const ACTORS = [
	{ id: 'Alice', cx: 0.14, cy: 0.45, prop: { noseY: 0.24, alarX: 0.15, foreY: -0.76, templeX: 0.72, cheekX: 0.40 }, hair: [35, 25, 18], skin: [225, 180, 150], shirt: [30, 105, 220], emb: makeUnitVec(1, 128) },
	{ id: 'Bob', cx: 0.38, cy: 0.46, prop: { noseY: 0.36, alarX: 0.24, foreY: -0.58, templeX: 0.90, cheekX: 0.54 }, hair: [210, 180, 110], skin: [160, 110, 80], shirt: [215, 60, 40], emb: makeUnitVec(2, 128) },
	{ id: 'Carol', cx: 0.62, cy: 0.44, prop: { noseY: 0.30, alarX: 0.19, foreY: -0.66, templeX: 0.80, cheekX: 0.46 }, hair: [140, 60, 30], skin: [200, 155, 125], shirt: [40, 175, 95], emb: makeUnitVec(3, 128) },
	{ id: 'Dan', cx: 0.86, cy: 0.47, prop: { noseY: 0.27, alarX: 0.22, foreY: -0.72, templeX: 0.85, cheekX: 0.50 }, hair: [25, 25, 30], skin: [115, 78, 55], shirt: [195, 165, 35], emb: makeUnitVec(4, 128) }
]

// Pre-build 4-face steady-state frames (realistic subtle musical head sway & yaw)
const STEADY_CYCLE = 120
const steadyFrames = Array.from({ length: STEADY_CYCLE }, (_, f) => {
	const t = (f / STEADY_CYCLE) * Math.PI * 2
	const actors = ACTORS.map((a, i) => ({
		...a,
		cx: a.cx + Math.sin(t + i * 1.4) * 0.015,
		cy: a.cy + Math.cos(t * 1.3 + i) * 0.012,
		yaw: Math.sin(t * 2 + i) * 0.25
	}))
	const preds = actors.map(a => ({ ...makeSkull(a.cx, a.cy, 0.09, a.yaw, a.prop), truthId: a.id }))
	const rgba160 = makeRgbaFrame(160, 120, actors)
	const rgba80 = makeRgbaFrame(80, 60, actors)
	return { preds, rgba160, rgba80 }
})

// Pre-build Chaos workload (crossing + 2-frame occlusion + dropout steal + double dropout + leave/return opposite sides)
const buildChaosFrames = ({ embeddings = false, similar = false, lighting = 1, head = 0, jitter = 0, identical = false, reverseReturn = false } = {}) => {
	const frames = []
	let now = 1000
	const push = (list, dt = 33) => {
		now += dt
		list = list.map(actor => ({
			...actor,
			...(identical && actor.id === 'Bob' ? { prop: ACTORS[0].prop } : {}),
			...(similar && actor.id === 'Bob' ? { shirt: ACTORS[0].shirt, hair: ACTORS[0].hair, skin: ACTORS[0].skin } : {}),
			cy: actor.cy + head * Math.sin(frames.length / 3)
		}))
		const preds = list.map(a => ({
			...makeSkull(a.cx, a.cy, 0.09, a.yaw ?? 0, a.prop),
			truthId: a.id,
			...(embeddings ? { faceEmbedding: a.emb } : {})
		}))
		if (jitter) for (const pred of preds) {
			for (const k of [1, 10, 33, 152, 234, 263, 454]) {
				pred.keypoints[k].x += jitter * Math.sin(k + frames.length * 2)
				pred.keypoints[k].y += jitter * Math.cos(k + frames.length * 3)
			}
		}
		frames.push({ now, preds, rgba160: makeRgbaFrame(160, 120, list), rgba80: makeRgbaFrame(80, 60, list) })
	}

	// Segment 1: Warmup 4 actors (6 frames)
	for (let f = 0; f < 6; f++) push(ACTORS.slice(0, 2))
	// Segment 2: Dropout + 3rd person Carol enters while Alice blinks out for 2 frames
	push([ACTORS[1]])
	push([ACTORS[1], { ...ACTORS[2], cx: 0.85 }])
	push([ACTORS[0], ACTORS[1], { ...ACTORS[2], cx: 0.85 }])
	// Segment 3: Alice and Bob cross paths with 2-frame occlusion
	for (let f = 0; f <= 20; f++) {
		const u = f / 20
		const a = { ...ACTORS[0], cx: 0.14 + u * 0.64 }
		const b = { ...ACTORS[1], cx: 0.78 - u * 0.64 }
		const list = f === 9 || f === 10 ? [a] : (f >= 11 ? [b, a] : [a, b])
		push(list)
	}
	// Segment 4: Both drop out completely for 4 seconds, return on opposite sides!
	push([], 4000)
	push([{ ...ACTORS[1], cx: reverseReturn ? 0.82 : 0.16 }, { ...ACTORS[0], cx: reverseReturn ? 0.16 : 0.82 }], 100)
	push([{ ...ACTORS[1], cx: reverseReturn ? 0.82 : 0.16 }, { ...ACTORS[0], cx: reverseReturn ? 0.16 : 0.82 }], 33)
	if (lighting !== 1) for (const frame of frames.slice(6)) {
		for (let i = 0; i < frame.rgba80.length; i++) if (i % 4 !== 3) frame.rgba80[i] *= lighting
	}
	return frames
}
const chaosFrames = buildChaosFrames()

const createSlots = () => [0, 1, 2, 3].map(i => ({
	id: `person-${i}`, storageKey: `p-${i + 1}`,
	boundingBox: null, dead: false, deadForDuration: 0, createdAt: -1
}))

const memStorage = () => {
	const m = new Map()
	return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }
}

const seedFloatProfiles = () => {
	const store = new FaceProfileStore({ storage: memStorage() })
	const f0 = steadyFrames[0]
	ACTORS.forEach((a, i) => {
		const app = extractAppearanceFromPixels(f0.rgba160, 160, 120, f0.preds[i])
		store.enrol(a.id, { appearance: app, embedding: a.emb }, { preferredSlot: i, settings: { instrument: `Inst ${i}` } })
	})
	return store
}

const seedCompactProfiles = () => {
	const store = new PlayerProfileStore({ storage: memStorage(), saveDebounceMs: 0 })
	const f0 = steadyFrames[0]
	ACTORS.forEach((a, i) => {
		const app = extractCompactAppearance(f0.rgba80, 80, 60, f0.preds[i].box)
		store.saveProfile({ name: a.id, sample: { appearanceInt8: app, embedding: a.emb }, preferredSlot: i, settings: { instrument: `Inst ${i}` } })
	})
	return store
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]

const profileSteadyState = (name, runFrame, warmup = 300, iterations = 3000) => {
	for (let i = 0; i < warmup; i++) runFrame(i)
	const samples = new Float64Array(iterations)
	const heapBefore = process.memoryUsage().heapUsed
	const totalStart = performance.now()
	for (let i = 0; i < iterations; i++) {
		const t0 = performance.now()
		runFrame(warmup + i)
		samples[i] = (performance.now() - t0) * 1000 // microseconds
	}
	const totalMs = performance.now() - totalStart
	const heapDeltaKb = Math.max(0, (process.memoryUsage().heapUsed - heapBefore) / 1024)
	const sorted = Array.from(samples).sort((a, b) => a - b)
	const meanUs = (totalMs * 1000) / iterations
	return {
		name,
		meanUs: Number(meanUs.toFixed(2)),
		p50Us: Number(percentile(sorted, 0.5).toFixed(2)),
		p95Us: Number(percentile(sorted, 0.95).toFixed(2)),
		p99Us: Number(percentile(sorted, 0.99).toFixed(2)),
		budgetPct60fps: Number(((meanUs / 16667) * 100).toFixed(3)),
		heapKbPer3k: Number(heapDeltaKb.toFixed(1))
	}
}

const measureChaosSwaps = (runScenario) => {
	const history = runScenario()
	const ownerBySlot = new Map()
	const slotByOwner = new Map()
	let swaps = 0
	for (const matches of history) {
		for (const m of matches) {
			const owner = m.prediction?.truthId
			if (!owner) continue
			const prevOwner = ownerBySlot.get(m.personIndex)
			const prevSlot = slotByOwner.get(owner)
			if ((prevOwner && prevOwner !== owner) || (prevSlot !== undefined && prevSlot !== m.personIndex)) swaps++
			ownerBySlot.set(m.personIndex, owner)
			slotByOwner.set(owner, m.personIndex)
		}
	}
	return swaps
}

// --- Run Benchmarks ---
const floatProfiles = seedFloatProfiles()
const compactProfiles = seedCompactProfiles()

// 1. Legacy Greedy
const legacyM = new LegacyGreedyMatcher()
const legacyPeople = createSlots()
const resLegacy = profileSteadyState('Legacy Greedy (old shipped)', i => {
	const f = steadyFrames[i % STEADY_CYCLE]
	const matches = legacyM.matchPredictionsToPeople(f.preds, legacyPeople)
	for (const m of matches) { legacyPeople[m.personIndex].boundingBox = m.prediction.box; legacyPeople[m.personIndex].dead = false }
})

// 2. Prototype 1: Kinematic + Hungarian + Grace + 3D Geometry
const p1 = new IdentityTracker({ useAppearance: false, useEmbeddings: false })
const p1People = createSlots()
const resP1 = profileSteadyState('Proto 1: Kinematic + Hungarian + 3D', i => {
	const f = steadyFrames[i % STEADY_CYCLE]
	p1.matchPredictionsToPeople(f.preds, p1People, { now: 1000 + i * 33 })
})

// 3. Prototype 2: + Full-Frame 96-D Appearance (160x120 every frame)
const p2 = new IdentityTracker({ useEmbeddings: false })
const p2People = createSlots()
const resP2 = profileSteadyState('Proto 2: + 96-D Appearance (every frame)', i => {
	const f = steadyFrames[i % STEADY_CYCLE]
	const apps = f.preds.map(pred => extractAppearanceFromPixels(f.rgba160, 160, 120, pred))
	p2.matchPredictionsToPeople(f.preds, p2People, { now: 1000 + i * 33, appearanceDescriptors: apps, appearanceDistanceFn: appearanceDistance })
})

// 4. Prototype 3: + Float32 JSON Profile Store + Appearance
const p3 = new IdentityTracker()
const p3People = createSlots()
const resP3 = profileSteadyState('Proto 3: + Float32 Profiles + Appearance', i => {
	const f = steadyFrames[i % STEADY_CYCLE]
	const apps = f.preds.map(pred => extractAppearanceFromPixels(f.rgba160, 160, 120, pred))
	p3.matchPredictionsToPeople(f.preds, p3People, { now: 1000 + i * 33, appearanceDescriptors: apps, appearanceDistanceFn: appearanceDistance, profileStore: floatProfiles })
})

// 5. Shipped PredictionMatcher (with compact profiles + on-demand 80x60 appearance)
const liveWithProfiles = new PredictionMatcher()
const liveWithProfilesPeople = createSlots()
const liveProfileScratch = Array.from({length: 4}, () => new Int8Array(46))
const resLiveProfiles = profileSteadyState('Shipped PredictionMatcher (+ Profiles)', i => {
	const f = steadyFrames[i % STEADY_CYCLE]
	liveWithProfiles.matchPredictionsToPeople(f.preds, liveWithProfilesPeople, {
		now: 1000 + i * 33,
		sampleAppearance: (pred) => extractCompactAppearance(f.rgba80, 80, 60, pred.box, liveProfileScratch[f.preds.indexOf(pred)]),
		profileStore: compactProfiles
	})
})

// 6. Shipped PredictionMatcher (tracking only, live app default)
const liveM = new PredictionMatcher()
const livePeople = createSlots()
const liveAppScratch = Array.from({length: 4}, () => new Int8Array(46))
const resLive = profileSteadyState('Shipped PredictionMatcher (Live Default)', i => {
	const f = steadyFrames[i % STEADY_CYCLE]
	liveM.matchPredictionsToPeople(f.preds, livePeople, {
		now: 1000 + i * 33,
		sampleAppearance: (pred) => extractCompactAppearance(f.rgba80, 80, 60, pred.box, liveAppScratch[f.preds.indexOf(pred)])
	})
})

// --- Chaos Swap Accuracy Benchmark ---
const swapsLegacy = measureChaosSwaps(() => {
	const m = new LegacyGreedyMatcher(), people = createSlots()
	return chaosFrames.map(f => {
		const res = m.matchPredictionsToPeople(f.preds, people)
		const seen = new Set(res.map(r => r.personIndex))
		for (const r of res) {
			const p = people[r.personIndex]; p.boundingBox = r.prediction.box
			if (p.createdAt === -1) p.createdAt = f.now
			p.dead = p.createdAt < 0
		}
		people.forEach((p, idx) => { if (!seen.has(idx) && p.boundingBox) { if (p.createdAt >= -1) p.createdAt = -f.now; p.dead = true; p.deadForDuration = 33 } })
		return res
	})
})

const swapsP1 = measureChaosSwaps(() => {
	const t = new IdentityTracker({ useAppearance: false, useEmbeddings: false }), people = createSlots()
	return chaosFrames.map(f => t.matchPredictionsToPeople(f.preds, people, { now: f.now }))
})

const swapsP2 = measureChaosSwaps(() => {
	const t = new IdentityTracker({ useEmbeddings: false }), people = createSlots()
	return chaosFrames.map(f => t.matchPredictionsToPeople(f.preds, people, {
		now: f.now,
		appearanceDescriptors: f.preds.map(pred => extractAppearanceFromPixels(f.rgba160, 160, 120, pred)),
		appearanceDistanceFn: appearanceDistance
	}))
})

const swapsP3 = measureChaosSwaps(() => {
	const t = new IdentityTracker(), people = createSlots()
	return chaosFrames.map(f => t.matchPredictionsToPeople(f.preds, people, {
		now: f.now,
		appearanceDescriptors: f.preds.map(pred => extractAppearanceFromPixels(f.rgba160, 160, 120, pred)),
		appearanceDistanceFn: appearanceDistance,
		profileStore: floatProfiles
	}))
})

const swapsLiveProfiles = measureChaosSwaps(() => {
	const m = new PredictionMatcher(), people = createSlots()
	return chaosFrames.map(f => m.matchPredictionsToPeople(f.preds, people, {
		now: f.now,
		sampleAppearance: (pred) => extractCompactAppearance(f.rgba80, 80, 60, pred.box, new Int8Array(46)),
		profileStore: compactProfiles
	}))
})

const swapsLive = measureChaosSwaps(() => {
	const m = new PredictionMatcher(), people = createSlots()
	return chaosFrames.map(f => m.matchPredictionsToPeople(f.preds, people, {
		now: f.now,
		sampleAppearance: (pred) => extractCompactAppearance(f.rgba80, 80, 60, pred.box, new Int8Array(46))
	}))
})

// --- Storage Footprint Comparison (5 pose templates x geometry + appearance + 128-D neural embedding) ---
const measureStorageBytes = (profileCount, posesPerProfile = 5) => {
	const fStore = new FaceProfileStore({ storage: memStorage() })
	const cStore = new PlayerProfileStore({ storage: memStorage(), saveDebounceMs: 0 })
	for (let u = 0; u < profileCount; u++) {
		const g0 = makeUnitVec(100 + u, 16), a0 = makeUnitVec(200 + u, 96), ac0 = makeUnitVec(200 + u, 46), e0 = makeUnitVec(300 + u, 128)
		const fp = fStore.enrol(`Player ${u + 1}`, { geometry: g0, appearance: a0, embedding: e0 }, { preferredSlot: u % 4, settings: { instrument: 'Grand Piano' } })
		const { profile: cp } = cStore.saveProfile({ name: `Musician ${u + 1}`, sample: { geometry: g0, appearance: ac0, embedding: e0 }, preferredSlot: u % 4, settings: { instrument: 'Grand Piano' } })
		for (let k = 1; k < posesPerProfile; k++) {
			const gk = makeUnitVec(1000 + u * 10 + k, 16)
			const ak = makeUnitVec(2000 + u * 10 + k, 96)
			const ack = makeUnitVec(2000 + u * 10 + k, 46)
			const ek = makeUnitVec(3000 + u * 10 + k, 128)
			fStore.addTemplate(fp.id, { geometry: gk, appearance: ak, embedding: ek })
			cStore.saveProfile({ id: cp.id, name: cp.name, sample: { geometry: gk, appearance: ack, embedding: ek } })
		}
	}
	const floatBytes = JSON.stringify(fStore.save()).length
	const compactBytes = cStore.serialise().length
	return { profileCount, floatBytes, compactBytes, ratio: Number((floatBytes / compactBytes).toFixed(2)) }
}

const totalLiveFrames = liveWithProfiles.stats.fastPathHits + liveWithProfiles.stats.slowPathHits
const results = [
	{ ...resLegacy, chaosSwaps: swapsLegacy },
	{ ...resP1, chaosSwaps: swapsP1 },
	{ ...resP2, chaosSwaps: swapsP2 },
	{ ...resP3, chaosSwaps: swapsP3 },
	{ ...resLiveProfiles, chaosSwaps: swapsLiveProfiles, fastPathPct: Number(((liveWithProfiles.stats.fastPathHits / Math.max(1, totalLiveFrames)) * 100).toFixed(1)) },
	{ ...resLive, chaosSwaps: swapsLive }
]

// Compare each observation to the initial instrument, even after a persistent swap.
const evaluate = (scenario, config, threshold) => {
	const matcher = new PredictionMatcher({returnAgreeDistance: threshold})
	const roster = createSlots()
	const lost = new Map()
	let flagged = 0, wrong = 0, missed = 0, wrongMs = 0, recoveryMs = 0, inherited = 0, visible = 0
	let previous = 1000
	for (const f of buildChaosFrames(config)) {
		const matches = matcher.matchPredictionsToPeople(f.preds, roster, {
			now: f.now,
			sampleAppearance: pred => extractCompactAppearance(f.rgba80, 80, 60, pred.box, new Int8Array(46))
		})
		for (const pred of f.preds) {
			visible++
			const match = matches.find(m => m.prediction === pred)
			const index = ACTORS.findIndex(a => a.id === pred.truthId)
			if (!match) missed++
			else if (match.personIndex !== index) {
				wrong++
				if (matcher.getSlotState(match.personIndex).needsConfirmation) flagged++
				wrongMs += Math.min(33, f.now - previous)
			}
			if (match?.profileId && match.profileId !== pred.truthId) inherited++
			if (match?.personIndex !== index) {
				if (!lost.has(index)) lost.set(index, f.now)
			} else if (lost.has(index)) {
				recoveryMs = Math.max(recoveryMs, f.now - lost.get(index))
				lost.delete(index)
			}
			if (previous === 1000 && match) matcher.bindProfileToSlot(index, { id: pred.truthId, name: pred.truthId })
		}
		previous = f.now
	}
	return { scenario, threshold, visible, wrong, flagged, missed, wrongMs, recoveryMs, unresolved: lost.size, inherited }
}
const calibration = [0.1, 0.13, 0.16, 0.19, 0.22].flatMap(t =>
	Object.entries({ camera: {}, similar: {similar:true}, dim: {lighting:0.75}, vertical: {head:0.13}, noisy: {jitter:0.001}, switchedSeats: {reverseReturn:true}, indistinguishable: {similar:true, identical:true, reverseReturn:true}, syntheticEmbedding: {embeddings:true} })
		.map(([name, config]) => evaluate(name, config, t)))
console.table(calibration)
const storageBench = [1, 4, 20].map(n => measureStorageBytes(n, 5))

console.log('\n=== FACE IDENTITY BENCHMARK (4-face 478-landmark steady state, 3000 frames) ===')
console.table(results)
console.log('\n=== PROFILE STORAGE FOOTPRINT (5 poses each: 3D geom + appearance + 128-D embedding) ===')
console.table(storageBench)
console.log('\nJSON_SUMMARY:' + JSON.stringify({ results, storageBench, calibration }))
