/**
 * Interactive Browser Prototype Lab for Face Identity & Anti-Swap Tracking.
 * Runs live MediaPipe FaceLandmarker (up to 4 faces) on webcam or uploaded video,
 * OR runs deterministic synthetic multi-face swap stress tests side-by-side.
 */

import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision'
import FACE_LANDMARK_TASK from 'url:../models/tasks/face_landmarker.task'
import { enhanceFaceLandmarksModelPrediction } from '../models/face-landmarks-calculations.js'
import { PredictionMatcher } from '../../packages/photosynth/src/matcher.js'
import { PlayerProfileStore } from '../people/face-profiles.js'
import { createLiveAppearanceSampler } from '../people/face-appearance.js'
import { IdentityTracker, extractFaceGeometryDescriptor, normaliseBox } from './face-identity-tracker.js'
import { createFrameAppearanceSampler, appearanceDistance } from './face-identity-appearance.js'
import { FaceProfileStore } from './face-profile-store.js'
import {
	createMediaPipeFaceEmbedder,
	createLiteRtFaceEmbedder,
	shouldComputeNeuralEmbedding
} from './face-neural-embedder.js'

// Preserved legacy greedy matcher for apples-to-apples lab comparison against the prototypes
class LegacyGreedyMatcher {
	normaliseBoundingBox(box) {
		return normaliseBox(box)
	}
	getBoundingBoxOverlap(a, b) {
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
				const ov = this.getBoundingBoxOverlap(pb, sb)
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

const TASKS_VISION_WASM = './@mediapipe/tasks-vision/wasm'
const SLOT_DEFS = [
	{ id: 'person-a', symbol: '⯀', label: 'Player 1', instrument: 'Grand Piano', colour: 'hsl(72 80% 58%)' },
	{ id: 'person-b', symbol: '▲', label: 'Player 2', instrument: 'Electric Bass', colour: 'hsl(188 85% 60%)' },
	{ id: 'person-c', symbol: '⬣', label: 'Player 3', instrument: 'Synth Lead', colour: 'hsl(320 82% 66%)' },
	{ id: 'person-d', symbol: '◉', label: 'Player 4', instrument: 'Percussion Kit', colour: 'hsl(38 92% 60%)' }
]

const el = {
	startCamera: document.getElementById('btn-start-camera'),
	videoFile: document.getElementById('input-video-file'),
	stop: document.getElementById('btn-stop'),
	simScenario: document.getElementById('select-sim-scenario'),
	runSim: document.getElementById('btn-run-sim'),
	mode: document.getElementById('select-mode'),
	loadMpEmbedder: document.getElementById('btn-load-mediapipe-embedder'),
	loadTfliteModel: document.getElementById('input-tflite-model'),
	embedderStatus: document.getElementById('embedder-status'),
	swap01: document.getElementById('btn-swap-01'),
	resetTracks: document.getElementById('btn-reset-tracks'),
	slotList: document.getElementById('slot-list'),
	profileName: document.getElementById('input-profile-name'),
	profileInstrument: document.getElementById('select-profile-instrument'),
	enrolFace: document.getElementById('select-enrol-face'),
	enrolBtn: document.getElementById('btn-enrol'),
	clearProfiles: document.getElementById('btn-clear-profiles'),
	profileList: document.getElementById('profile-list'),
	status: document.getElementById('lab-status'),
	viewport: document.querySelector('.lab-viewport'),
	video: document.getElementById('lab-video'),
	canvas: document.getElementById('lab-canvas'),
	comparisonBody: document.getElementById('comparison-body'),
	log: document.getElementById('lab-log')
}

const ctx = el.canvas.getContext('2d')
const profileStore = new FaceProfileStore()
const compactProfileStore = new PlayerProfileStore()
const appearanceSampler = createFrameAppearanceSampler(160)
const compactAppearanceSampler = createLiveAppearanceSampler(() => el.video, 80)

const createMockPeople = () => SLOT_DEFS.map((def, index) => ({
	id: def.id,
	storageKey: `p-${index + 1}`,
	name: def.symbol,
	displayName: '',
	instrumentTitle: def.instrument,
	boundingBox: null,
	dead: false,
	deadForDuration: 0,
	createdAt: -1
}))

const createTrackers = () => ({
	baseline: { matcher: new LegacyGreedyMatcher(), people: createMockPeople(), swaps: 0, totalUs: 0, frames: 0, lastOwnerBySlot: new Map() },
	kinematic: {
		tracker: new IdentityTracker({ useAppearance: false, useEmbeddings: false }),
		people: createMockPeople(),
		swaps: 0, totalUs: 0, frames: 0,
		lastOwnerBySlot: new Map()
	},
	appearance: {
		tracker: new IdentityTracker({ useEmbeddings: false }),
		people: createMockPeople(),
		swaps: 0, totalUs: 0, frames: 0,
		lastOwnerBySlot: new Map()
	},
	profiles: {
		tracker: new IdentityTracker(),
		people: createMockPeople(),
		swaps: 0, totalUs: 0, frames: 0,
		lastOwnerBySlot: new Map()
	},
	hybrid: {
		tracker: new PredictionMatcher(),
		people: createMockPeople(),
		swaps: 0, totalUs: 0, frames: 0,
		lastOwnerBySlot: new Map()
	}
})

const state = {
	landmarker: null,
	embedder: null,
	stream: null,
	rafId: 0,
	simTimer: 0,
	running: false,
	mirrored: true,
	lastVideoTime: -1,
	trackers: createTrackers(),
	latestFaces: [],
	embeddingCache: new Map(), // slotKey -> { vector, at, modelId }
	logs: []
}

const appendLog = message => {
	const stamp = new Date().toLocaleTimeString()
	state.logs.unshift(`[${stamp}] ${message}`)
	if (state.logs.length > 40) state.logs.length = 40
	el.log.textContent = state.logs.join('\n')
}

const setStatus = message => { el.status.value = message }

const renderProfiles = () => {
	const profiles = profileStore.list()
	el.profileList.innerHTML = ''
	if (!profiles.length) {
		const li = document.createElement('li')
		li.textContent = 'No saved profiles yet.'
		el.profileList.appendChild(li)
		return
	}
	for (const profile of profiles) {
		const li = document.createElement('li')
		const info = document.createElement('span')
		const instrument = profile.settings?.instrument || 'Default'
		info.textContent = `${profile.name} (${instrument}) · ${profile.templates.length} pose(s)`
		const actions = document.createElement('span')
		actions.className = 'lab-row'

		const addPoseBtn = document.createElement('button')
		addPoseBtn.type = 'button'
		addPoseBtn.textContent = '+ Pose'
		addPoseBtn.addEventListener('click', () => {
			const faceIdx = Number(el.enrolFace.value) || 0
			const sample = state.latestFaces[faceIdx]
			if (!sample) return setStatus('No live face in selected slot to add pose.')
			profileStore.addTemplate(profile.id, {
				geometry: sample.geometry,
				appearance: sample.appearance,
				embedding: sample.embedding,
				embeddingModel: sample.embeddingModel
			})
			renderProfiles()
			appendLog(`Added pose sample to "${profile.name}".`)
		})

		const delBtn = document.createElement('button')
		delBtn.type = 'button'
		delBtn.textContent = 'Delete'
		delBtn.addEventListener('click', () => {
			profileStore.remove(profile.id)
			renderProfiles()
			appendLog(`Deleted profile "${profile.name}".`)
		})

		actions.append(addPoseBtn, delBtn)
		li.append(info, actions)
		el.profileList.appendChild(li)
	}
}

const renderSlots = matches => {
	el.slotList.innerHTML = ''
	const bySlot = new Map(matches.map(m => [m.personIndex, m]))
	SLOT_DEFS.forEach((def, idx) => {
		const match = bySlot.get(idx)
		const li = document.createElement('li')
		const profile = match?.profileId ? profileStore.get(match.profileId) : null
		const label = profile ? `${profile.name} (${profile.settings?.instrument || def.instrument})` : `${def.label} (${def.instrument})`
		const badge = match
			? `Tracked · conf ${Math.round((match.confidence ?? 1) * 100)}%${match.reidentified ? ' · Re-ID' : ''}`
			: 'Waiting'
		li.textContent = `${def.symbol} ${label} — ${badge}`
		el.slotList.appendChild(li)
	})
}

const renderComparisonTable = () => {
	const avgUs = b => (b.frames > 0 ? (b.totalUs / b.frames).toFixed(1) : '0.0')
	const rows = [
		['Legacy baseline', state.trackers.baseline.swaps, avgUs(state.trackers.baseline), 0, 0, 0],
		[
			'Proto 1: Kinematic + Grace + 3D',
			state.trackers.kinematic.swaps,
			avgUs(state.trackers.kinematic),
			state.trackers.kinematic.tracker.stats.reidentifications,
			state.trackers.kinematic.tracker.stats.graceSaves,
			0
		],
		[
			'Proto 2: + Appearance Re-ID',
			state.trackers.appearance.swaps,
			avgUs(state.trackers.appearance),
			state.trackers.appearance.tracker.stats.reidentifications,
			state.trackers.appearance.tracker.stats.graceSaves,
			0
		],
		[
			'Proto 3: + Named Profiles',
			state.trackers.profiles.swaps,
			avgUs(state.trackers.profiles),
			state.trackers.profiles.tracker.stats.reidentifications,
			state.trackers.profiles.tracker.stats.graceSaves,
			state.trackers.profiles.tracker.stats.profileMatches
		],
		[
			'Proto 4: Combined Hybrid (Fast-Path)',
			state.trackers.hybrid.swaps,
			avgUs(state.trackers.hybrid),
			state.trackers.hybrid.tracker.stats.reidentifications,
			state.trackers.hybrid.tracker.stats.graceSaves,
			state.trackers.hybrid.tracker.stats.profileMatches
		]
	]
	el.comparisonBody.innerHTML = rows
		.map(cols => `<tr>${cols.map(c => `<td>${c}</td>`).join('')}</tr>`)
		.join('')
}

const updateBaselinePeople = (bundle, predictions) => {
	const matches = bundle.matcher.matchPredictionsToPeople(predictions, bundle.people)
	const seen = new Set()
	for (const match of matches) {
		seen.add(match.personIndex)
		const person = bundle.people[match.personIndex]
		person.boundingBox = match.prediction.box
		// Replicate shipped person.js lifecycle: if it was lost, createdAt stayed negative
		if (person.createdAt === -1) person.createdAt = performance.now()
		person.dead = person.createdAt < 0
	}
	bundle.people.forEach((person, idx) => {
		if (!seen.has(idx) && person.boundingBox) {
			person.createdAt = -performance.now()
			person.dead = true
			person.deadForDuration = 33
		}
	})
	return matches
}

const countGroundTruthSwaps = (bundle, matches) => {
	for (const match of matches) {
		const truthId = match.prediction?.groundTruthId
		if (!truthId) continue
		const prev = bundle.lastOwnerBySlot.get(match.personIndex)
		if (prev && prev !== truthId) {
			bundle.swaps++
		}
		bundle.lastOwnerBySlot.set(match.personIndex, truthId)
	}
}

const ensureLandmarker = async () => {
	if (state.landmarker) return state.landmarker
	setStatus('Loading MediaPipe FaceLandmarker (up to 4 faces)...')
	const vision = await FilesetResolver.forVisionTasks(TASKS_VISION_WASM)
	state.landmarker = await FaceLandmarker.createFromOptions(vision, {
		baseOptions: { modelAssetPath: FACE_LANDMARK_TASK, delegate: 'GPU' },
		runningMode: 'VIDEO',
		numFaces: 4,
		outputFaceBlendshapes: true,
		outputFacialTransformationMatrixes: true
	})
	setStatus('FaceLandmarker ready.')
	return state.landmarker
}

const drawOverlay = (matches, { mirrored = true, syntheticActors = null } = {}) => {
	const w = el.canvas.width
	const h = el.canvas.height
	ctx.clearRect(0, 0, w, h)

	if (syntheticActors) {
		ctx.fillStyle = '#11151a'
		ctx.fillRect(0, 0, w, h)
	}

	for (const match of matches) {
		const box = normaliseBox(match.prediction?.box)
		if (!box) continue
		const def = SLOT_DEFS[match.personIndex % SLOT_DEFS.length]
		const profile = match.profileId ? profileStore.get(match.profileId) : null

		const xLeft = mirrored ? (1 - box.right) * w : box.left * w
		const rectW = box.width * w
		const rectY = box.top * h
		const rectH = box.height * h

		if (syntheticActors) {
			ctx.fillStyle = match.prediction.shirtColour || 'hsl(210 30% 35%)'
			ctx.fillRect(xLeft - rectW * 0.25, rectY + rectH * 1.1, rectW * 1.5, rectH * 0.85)
			ctx.fillStyle = 'hsl(30 45% 70%)'
			ctx.beginPath()
			ctx.ellipse(xLeft + rectW * 0.5, rectY + rectH * 0.5, rectW * 0.45, rectH * 0.5, 0, 0, Math.PI * 2)
			ctx.fill()
		}

		ctx.strokeStyle = def.colour
		ctx.lineWidth = 3
		ctx.strokeRect(xLeft, rectY, rectW, rectH)

		const title = profile
			? `${def.symbol} ${profile.name} · ${profile.settings?.instrument || def.instrument}`
			: `${def.symbol} ${def.label} · ${def.instrument}`
		const sub = match.prediction?.groundTruthId ? `True: ${match.prediction.groundTruthId}` : `Face #${match.predictionIndex + 1}`

		ctx.font = 'bold 14px sans-serif'
		const textWidth = Math.max(ctx.measureText(title).width, ctx.measureText(sub).width) + 14
		const labelY = Math.max(4, rectY - 40)
		ctx.fillStyle = 'rgba(0,0,0,0.75)'
		ctx.fillRect(xLeft, labelY, textWidth, 36)
		ctx.fillStyle = def.colour
		ctx.fillText(title, xLeft + 7, labelY + 15)
		ctx.fillStyle = '#ffffff'
		ctx.font = '12px sans-serif'
		ctx.fillText(sub, xLeft + 7, labelY + 30)
	}
}

const stopAll = () => {
	state.running = false
	if (state.rafId) cancelAnimationFrame(state.rafId)
	if (state.simTimer) clearInterval(state.simTimer)
	state.rafId = 0
	state.simTimer = 0
	if (state.stream) {
		state.stream.getTracks().forEach(track => track.stop())
		state.stream = null
	}
	el.video.pause()
	el.video.srcObject = null
	el.video.removeAttribute('src')
	el.stop.disabled = true
}

const runVideoLoop = async () => {
	if (!state.running) return
	state.rafId = requestAnimationFrame(runVideoLoop)
	if (el.video.readyState < 2 || el.video.currentTime === state.lastVideoTime) return
	state.lastVideoTime = el.video.currentTime

	const now = performance.now()
	const result = state.landmarker.detectForVideo(el.video, now)
	const frameSize = { width: el.video.videoWidth, height: el.video.videoHeight }
	const predictions = (result.faceLandmarks || []).map((landmarks, i) =>
		enhanceFaceLandmarksModelPrediction(
			landmarks.map(p => ({ ...p })),
			result.faceBlendshapes?.[i] ?? { categories: [] },
			result.facialTransformationMatrixes?.[i],
			el.video.currentTime,
			state.mirrored,
			frameSize
		)
	)

	const appearanceDescriptors = appearanceSampler(el.video, predictions)
	const embeddings = new Array(predictions.length).fill(null)

	// Event-driven neural embeddings (only refresh periodically or when new)
	if (state.embedder && predictions.length > 0) {
		const isCrowded = predictions.length > 1
		for (let i = 0; i < predictions.length; i++) {
			const cached = state.embeddingCache.get(i)
			const need = shouldComputeNeuralEmbedding({
				isNew: !cached,
				isCrowded,
				lastEmbeddedAt: cached?.at ?? -Infinity,
				now,
				refreshIntervalMs: 1200
			})
			if (need) {
				const out = await state.embedder.embed(el.video, predictions[i])
				if (out?.vector) {
					state.embeddingCache.set(i, { vector: out.vector, at: now, modelId: out.modelId })
					embeddings[i] = out.vector
				}
			} else if (cached) {
				embeddings[i] = cached.vector
			}
		}
	}

	state.latestFaces = predictions.map((prediction, i) => ({
		prediction,
		geometry: extractFaceGeometryDescriptor(prediction, frameSize),
		appearance: appearanceDescriptors[i],
		embedding: embeddings[i],
		embeddingModel: state.embedder?.modelId ?? null
	}))

	const ctxCommon = { now, frameSize, appearanceDescriptors, embeddings, appearanceDistanceFn: appearanceDistance }
	let t0 = performance.now()
	const mBase = updateBaselinePeople(state.trackers.baseline, predictions)
	state.trackers.baseline.totalUs += (performance.now() - t0) * 1000; state.trackers.baseline.frames++

	t0 = performance.now()
	const mKin = state.trackers.kinematic.tracker.matchPredictionsToPeople(predictions, state.trackers.kinematic.people, ctxCommon)
	state.trackers.kinematic.totalUs += (performance.now() - t0) * 1000; state.trackers.kinematic.frames++

	t0 = performance.now()
	const mApp = state.trackers.appearance.tracker.matchPredictionsToPeople(predictions, state.trackers.appearance.people, ctxCommon)
	state.trackers.appearance.totalUs += (performance.now() - t0) * 1000; state.trackers.appearance.frames++

	t0 = performance.now()
	const mPro = state.trackers.profiles.tracker.matchPredictionsToPeople(predictions, state.trackers.profiles.people, { ...ctxCommon, profileStore })
	state.trackers.profiles.totalUs += (performance.now() - t0) * 1000; state.trackers.profiles.frames++

	t0 = performance.now()
	const mHyb = state.trackers.hybrid.tracker.matchPredictionsToPeople(predictions, state.trackers.hybrid.people, {
		now,
		frameSize,
		sampleAppearance: (pred, ts) => compactAppearanceSampler(pred, ts),
		profileStore: compactProfileStore
	})
	state.trackers.hybrid.totalUs += (performance.now() - t0) * 1000; state.trackers.hybrid.frames++

	const selected = { baseline: mBase, kinematic: mKin, appearance: mApp, profiles: mPro, hybrid: mHyb }[el.mode.value] ?? mHyb
	drawOverlay(selected, { mirrored: state.mirrored })
	renderSlots(selected)
	renderComparisonTable()
}

// Synthetic vector helper for deterministic simulator scenarios
const makeSyntheticVector = (seed, dim = 16) => {
	let s = (seed * 2654435761) >>> 0
	const next = () => {
		s = (s + 0x6d2b79f5) >>> 0
		let t = Math.imul(s ^ (s >>> 15), 1 | s)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5
	}
	const out = new Float32Array(dim)
	let norm = 0
	for (let i = 0; i < dim; i++) {
		const v = next()
		out[i] = v
		norm += v * v
	}
	const inv = 1 / Math.sqrt(norm)
	for (let i = 0; i < dim; i++) out[i] *= inv
	return out
}

const runSimulator = () => {
	stopAll()
	state.trackers = createTrackers()
	state.mirrored = false
	el.viewport.classList.add('is-unmirrored')
	el.stop.disabled = false
	state.running = true

	const scenario = el.simScenario.value
	const simProfiles = new FaceProfileStore({ storage: { getItem: () => null, setItem() {}, removeItem() {} } })
	const simCompactProfiles = new PlayerProfileStore({ storage: { getItem: () => null, setItem() {}, removeItem() {} }, saveDebounceMs: 0 })
	const actors = {
		Alice: {
			id: 'Alice',
			shirtColour: 'hsl(200 78% 48%)',
			geom: makeSyntheticVector(1, 16),
			app: makeSyntheticVector(11, 96),
			emb: makeSyntheticVector(101, 64)
		},
		Bob: {
			id: 'Bob',
			shirtColour: 'hsl(18 82% 52%)',
			geom: makeSyntheticVector(2, 16),
			app: makeSyntheticVector(22, 96),
			emb: makeSyntheticVector(202, 64)
		},
		Carol: {
			id: 'Carol',
			shirtColour: 'hsl(140 65% 42%)',
			geom: makeSyntheticVector(3, 16),
			app: makeSyntheticVector(33, 96),
			emb: makeSyntheticVector(303, 64)
		}
	}
	simProfiles.enrol('Alice', { geometry: actors.Alice.geom, appearance: actors.Alice.app, embedding: actors.Alice.emb }, { preferredSlot: 0, settings: { instrument: 'Grand Piano' } })
	simProfiles.enrol('Bob', { geometry: actors.Bob.geom, appearance: actors.Bob.app, embedding: actors.Bob.emb }, { preferredSlot: 1, settings: { instrument: 'Electric Bass' } })
	simCompactProfiles.saveProfile({ name: 'Alice', sample: { geometry: actors.Alice.geom, appearance: actors.Alice.app, embedding: actors.Alice.emb }, preferredSlot: 0, settings: { instrument: 'Grand Piano' } })
	simCompactProfiles.saveProfile({ name: 'Bob', sample: { geometry: actors.Bob.geom, appearance: actors.Bob.app, embedding: actors.Bob.emb }, preferredSlot: 1, settings: { instrument: 'Electric Bass' } })

	let frame = 0
	const totalFrames = 90
	const makeFace = (actor, cx, cy, w = 0.14, h = 0.22) => ({
		groundTruthId: actor.id,
		shirtColour: actor.shirtColour,
		box: { xMin: cx - w / 2, xMax: cx + w / 2, yMin: cy - h / 2, yMax: cy + h / 2 },
		geometryDescriptor: actor.geom,
		appearanceDescriptor: actor.app,
		faceEmbedding: actor.emb
	})

	appendLog(`Started synthetic scenario: ${scenario}`)
	setStatus(`Running simulator: ${scenario}...`)

	state.simTimer = setInterval(() => {
		if (!state.running || frame >= totalFrames) {
			clearInterval(state.simTimer)
			state.simTimer = 0
			setStatus(`Simulator finished (${scenario}). Baseline swaps: ${state.trackers.baseline.swaps}, Proto 3 swaps: ${state.trackers.profiles.swaps}.`)
			return
		}
		const t = frame / (totalFrames - 1)
		const now = 1000 + frame * 33
		let predictions = []

		if (scenario === 'crossing') {
			const ax = 0.16 + t * 0.68
			const bx = 0.82 - t * 0.64
			predictions = [makeFace(actors.Alice, ax, 0.45)]
			if (frame < 42 || frame > 45) predictions.push(makeFace(actors.Bob, bx, 0.46))
			if (frame >= 46) predictions.reverse() // detector order jitter after crossing
		} else if (scenario === 'dropout-steal') {
			if (frame < 24 || frame > 28) predictions.push(makeFace(actors.Alice, 0.22, 0.45))
			predictions.push(makeFace(actors.Bob, 0.55, 0.46))
			if (frame >= 26) predictions.push(makeFace(actors.Carol, 0.84, 0.45))
		} else if (scenario === 'double-dropout') {
			if (frame < 25) {
				predictions = [makeFace(actors.Alice, 0.24, 0.45), makeFace(actors.Bob, 0.72, 0.45)]
			} else if (frame >= 25 && frame <= 27) {
				predictions = [] // brief lighting dropout
			} else if (frame === 28) {
				predictions = [makeFace(actors.Bob, 0.50, 0.45)] // Bob reappears first, shifted >0.18
			} else {
				predictions = [makeFace(actors.Bob, 0.52, 0.45), makeFace(actors.Alice, 0.24, 0.45)]
			}
		} else if (scenario === 'leave-return') {
			if (frame < 25) {
				predictions = [makeFace(actors.Alice, 0.22, 0.45), makeFace(actors.Bob, 0.76, 0.45)]
			} else if (frame < 55) {
				predictions = [] // both step off camera
			} else {
				// Return swapped sides of the room!
				predictions = [makeFace(actors.Bob, 0.22, 0.45), makeFace(actors.Alice, 0.76, 0.45)]
			}
		}

		const ctxCommon = { now, appearanceDistanceFn: appearanceDistance }
		let t0 = performance.now()
		const mBase = updateBaselinePeople(state.trackers.baseline, predictions)
		state.trackers.baseline.totalUs += (performance.now() - t0) * 1000; state.trackers.baseline.frames++

		t0 = performance.now()
		const mKin = state.trackers.kinematic.tracker.matchPredictionsToPeople(predictions, state.trackers.kinematic.people, ctxCommon)
		state.trackers.kinematic.totalUs += (performance.now() - t0) * 1000; state.trackers.kinematic.frames++

		t0 = performance.now()
		const mApp = state.trackers.appearance.tracker.matchPredictionsToPeople(predictions, state.trackers.appearance.people, ctxCommon)
		state.trackers.appearance.totalUs += (performance.now() - t0) * 1000; state.trackers.appearance.frames++

		t0 = performance.now()
		const mPro = state.trackers.profiles.tracker.matchPredictionsToPeople(predictions, state.trackers.profiles.people, { ...ctxCommon, profileStore: simProfiles })
		state.trackers.profiles.totalUs += (performance.now() - t0) * 1000; state.trackers.profiles.frames++

		t0 = performance.now()
		const mHyb = state.trackers.hybrid.tracker.matchPredictionsToPeople(predictions, state.trackers.hybrid.people, { now, profileStore: simCompactProfiles })
		state.trackers.hybrid.totalUs += (performance.now() - t0) * 1000; state.trackers.hybrid.frames++

		countGroundTruthSwaps(state.trackers.baseline, mBase)
		countGroundTruthSwaps(state.trackers.kinematic, mKin)
		countGroundTruthSwaps(state.trackers.appearance, mApp)
		countGroundTruthSwaps(state.trackers.profiles, mPro)
		countGroundTruthSwaps(state.trackers.hybrid, mHyb)

		const selected = { baseline: mBase, kinematic: mKin, appearance: mApp, profiles: mPro, hybrid: mHyb }[el.mode.value] ?? mHyb
		drawOverlay(selected, { mirrored: false, syntheticActors: true })
		renderSlots(selected)
		renderComparisonTable()
		frame++
	}, 45)
}

el.startCamera.addEventListener('click', async () => {
	try {
		stopAll()
		await ensureLandmarker()
		state.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } })
		el.video.srcObject = state.stream
		await el.video.play()
		state.mirrored = true
		el.viewport.classList.remove('is-unmirrored')
		state.running = true
		el.stop.disabled = false
		setStatus('Live webcam tracking active.')
		appendLog('Started webcam tracking.')
		runVideoLoop()
	} catch (error) {
		setStatus(`Camera error: ${error.message}`)
	}
})

el.videoFile.addEventListener('change', async () => {
	const file = el.videoFile.files?.[0]
	if (!file) return
	try {
		stopAll()
		await ensureLandmarker()
		el.video.src = URL.createObjectURL(file)
		el.video.loop = true
		await el.video.play()
		state.mirrored = false
		el.viewport.classList.add('is-unmirrored')
		state.running = true
		el.stop.disabled = false
		setStatus(`Tracking video file: ${file.name}`)
		appendLog(`Loaded video file "${file.name}".`)
		runVideoLoop()
	} catch (error) {
		setStatus(`Video load error: ${error.message}`)
	}
})

el.stop.addEventListener('click', () => {
	stopAll()
	setStatus('Stopped.')
})

el.runSim.addEventListener('click', runSimulator)

el.loadMpEmbedder.addEventListener('click', async () => {
	try {
		el.embedderStatus.value = 'Loading MediaPipe ImageEmbedder (~4 MB)...'
		state.embedder?.close?.()
		state.embedder = await createMediaPipeFaceEmbedder()
		state.embeddingCache.clear()
		el.embedderStatus.value = `Neural embedder ready: ${state.embedder.modelId}`
		appendLog(`Loaded ${state.embedder.modelId}.`)
	} catch (error) {
		el.embedderStatus.value = `Embedder failed: ${error.message}`
	}
})

el.loadTfliteModel.addEventListener('change', async () => {
	const file = el.loadTfliteModel.files?.[0]
	if (!file) return
	try {
		el.embedderStatus.value = `Compiling ${file.name} via LiteRT...`
		const bytes = new Uint8Array(await file.arrayBuffer())
		state.embedder?.close?.()
		state.embedder = await createLiteRtFaceEmbedder({ modelBytes: bytes, modelName: file.name })
		state.embeddingCache.clear()
		el.embedderStatus.value = `LiteRT face embedder ready: ${file.name} (${state.embedder.inputSize}px)`
		appendLog(`Compiled local TFLite embedder "${file.name}".`)
	} catch (error) {
		el.embedderStatus.value = `LiteRT compile failed: ${error.message}`
	}
})

el.enrolBtn.addEventListener('click', () => {
	const name = el.profileName.value.trim()
	if (!name) return setStatus('Enter a player name before enrolling.')
	const faceIndex = Number(el.enrolFace.value) || 0
	const face = state.latestFaces[faceIndex]
	if (!face) return setStatus(`No live face detected at Face ${faceIndex + 1}.`)
	const instrument = el.profileInstrument.value
	const profile = profileStore.enrol(name, {
		geometry: face.geometry,
		appearance: face.appearance,
		embedding: face.embedding,
		embeddingModel: face.embeddingModel
	}, {
		preferredSlot: faceIndex,
		settings: { instrument }
	})
	state.trackers.profiles.tracker.bindProfileToSlot(state.trackers.profiles.people[faceIndex], profile, faceIndex)
	const { profile: compactProfile } = compactProfileStore.saveProfile({
		id: profile.id,
		name,
		sample: {
			geometry: face.geometry,
			appearance: face.appearance,
			embedding: face.embedding,
			embeddingModel: face.embeddingModel
		},
		preferredSlot: faceIndex,
		settings: { instrument }
	})
	state.trackers.hybrid.tracker.bindProfileToSlot(faceIndex, compactProfile)
	el.profileName.value = ''
	renderProfiles()
	setStatus(`Enrolled "${profile.name}" (${instrument}).`)
	appendLog(`Enrolled local profile "${profile.name}" for ${instrument}.`)
})

el.clearProfiles.addEventListener('click', () => {
	profileStore.clear()
	compactProfileStore.clear()
	renderProfiles()
	appendLog('Cleared all stored local profiles.')
})

el.swap01.addEventListener('click', () => {
	const p = state.trackers.profiles
	p.tracker.swapSlots(p.people[0], p.people[1])
	state.trackers.kinematic.tracker.swapSlots(state.trackers.kinematic.people[0], state.trackers.kinematic.people[1])
	state.trackers.appearance.tracker.swapSlots(state.trackers.appearance.people[0], state.trackers.appearance.people[1])
	state.trackers.hybrid.tracker.swapSlots(0, 1)
	appendLog('Manually swapped Player 1 and Player 2 slots.')
})

el.resetTracks.addEventListener('click', () => {
	state.trackers = createTrackers()
	state.embeddingCache.clear()
	renderComparisonTable()
	appendLog('Reset all tracker states.')
})

renderProfiles()
renderComparisonTable()
