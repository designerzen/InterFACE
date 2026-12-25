import { createCameraKernel } from './camera-kernel.js'
import { adjustPixels } from './camera-lighting.js'
/**
 * LiteRT.js face landmarks on WebGPU, as an alternative to the MediaPipe
 * FaceLandmarker in face-landmarks.js. Follows the same contract: the loader
 * returns `fetchModelData(time)` resolving to enhanced predictions, with a
 * `lastMetrics` object for the performance profiler.
 *
 * MediaPipe ships the three models inside face_landmarker.task (a zip), so the
 * graph around them is rebuilt here: BlazeFace finds new faces, the landmark
 * model runs on a rotated square crop that then follows each face from its
 * own landmarks, and the blendshape model scores the 52 expressions the app
 * reads. No facial transformation matrix is produced; Mirror stage falls back
 * to its own pose estimate when it is missing.
 * https://ai.google.dev/edge/litert/web
 */

import { readModelOutputs } from './read-model-outputs.js'
import { BLENDSHAPE_NAMES } from './face-transfer.js'
import { unzipSync } from 'fflate'
import { loadLiteRt, loadAndCompile, setWebGpuDevice, Tensor } from '@litertjs/core'
import { enhanceFaceLandmarksModelPrediction } from './face-landmarks-calculations'
import {
	DETECTOR_INPUT_SIZE,
	DETECTOR_VALUES_PER_ANCHOR,
	ROI_SCALE,
	createBlazeFaceAnchors,
	decodeDetections,
	getLetterbox,
	getRegionCropTransform,
	getRegionFromDetection,
	getRegionFromLandmarks,
	intersectionOverUnion,
	pinDynamicDimensions,
	presenceFromLogit,
	projectLandmarks,
	weightedNonMaxSuppression
} from './face-landmarks-gpu-maths.js'

const DETECTOR_MODEL = 'face_detector.tflite'
const LANDMARK_MODEL = 'face_landmarks_detector.tflite'
const BLENDSHAPE_MODEL = 'face_blendshapes.tflite'
const LANDMARK_COUNT = 478

// The 146 landmarks the blendshape model reads, in pixel coordinates
const BLENDSHAPE_LANDMARK_INDICES = Uint16Array.of(
	0, 1, 4, 5, 6, 7, 8, 10, 13, 14, 17, 21, 33, 37, 39,
	40, 46, 52, 53, 54, 55, 58, 61, 63, 65, 66, 67, 70, 78, 80,
	81, 82, 84, 87, 88, 91, 93, 95, 103, 105, 107, 109, 127, 132, 133,
	136, 144, 145, 146, 148, 149, 150, 152, 153, 154, 155, 157, 158, 159, 160,
	161, 162, 163, 168, 172, 173, 176, 178, 181, 185, 191, 195, 197, 234, 246,
	249, 251, 263, 267, 269, 270, 276, 282, 283, 284, 285, 288, 291, 293, 295,
	296, 297, 300, 308, 310, 311, 312, 314, 317, 318, 321, 323, 324, 332, 334,
	336, 338, 356, 361, 362, 365, 373, 374, 375, 377, 378, 379, 380, 381, 382,
	384, 385, 386, 387, 388, 389, 390, 397, 398, 400, 402, 405, 409, 415, 454,
	466, 468, 469, 470, 471, 472, 473, 474, 475, 476, 477
)

// followed faces overlapping more than this have converged on one person
const TRACK_OVERLAP_LIMIT = 0.5

let enginePromise = null
let previousPrediction = []

const getLiteRtPath = () => new URL('./@litertjs/', globalThis.document?.baseURI ?? globalThis.location?.href).href

const createCanvas = (width, height) => {
	const canvas = typeof OffscreenCanvas === 'function' ?
		new OffscreenCanvas(width, height) :
		Object.assign(document.createElement('canvas'), { width, height })
	// read back every frame, so keep the pixels on the CPU side
	const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
	if (!context) throw new Error('Canvas 2D is unavailable for face tracking')
	return { canvas, context }
}

const requestWebGpuDevice = async () => {
	try {
		const adapter = await globalThis.navigator?.gpu?.requestAdapter()
		if (!adapter) return null
		return await adapter.requestDevice()
	} catch (error) {
		console.warn('WebGPU is unavailable for face tracking, using WebAssembly', error)
		return null
	}
}

const compileModel = async (bytes, name, preferGpu) => {
	if (!bytes) throw new Error(`${name} is missing from face_landmarker.task`)
	// the landmark model's batch is dynamic, which LiteRT.js cannot run
	pinDynamicDimensions(bytes)
	if (preferGpu)
	{
		try {
			return { name, model: await loadAndCompile(bytes, { accelerator: 'webgpu' }), accelerator: 'webgpu' }
		} catch (error) {
			console.warn(`${name} could not compile for WebGPU, using WebAssembly`, error)
		}
	}
	return { name, model: await loadAndCompile(bytes, { accelerator: 'wasm' }), accelerator: 'wasm' }
}

/**
 * Run one model and copy requested outputs into a plain typed array
 */
const runModel = async (entry, data, shape, outputCount) => {
	const onDevice = typeof GPUBuffer !== "undefined" && data instanceof GPUBuffer
	const hostInput = onDevice ? new Tensor(data, shape, "float32") : new Tensor(data, shape)
	let input = hostInput
	let outputs
	try {
		if (!onDevice && entry.accelerator === 'webgpu') input = await hostInput.copyTo('webgpu')
		outputs = await entry.model.run(input)
	} catch (error) {
		throw new Error(`${entry.name} failed on ${entry.accelerator} with input [${shape}]`, { cause: error })
	} finally {
		if (input !== hostInput) input.delete()
		hostInput.delete()
	}
	return readModelOutputs(outputs, outputCount)
}

const getInputShape = entry => Array.from(entry.model.getInputDetails()[0].shape)

const findOutput = (outputs, length) => outputs.find(output => output.length === length)

const loadEngine = async (progress, taskURL) => {
	progress?.("Loading Brains")
	const taskPromise = fetch(taskURL).then(async response => {
		if (!response.ok) throw new Error(`Unable to fetch the face model: ${response.status}`)
		return new Uint8Array(await response.arrayBuffer())
	})
	const [, device, taskBytes] = await Promise.all([
		loadLiteRt(getLiteRtPath()),
		requestWebGpuDevice(),
		taskPromise
	])
	// LiteRT must be loaded before it is handed a device
	if (device) setWebGpuDevice(device)

	progress?.("Loading Face tracking")
	const files = unzipSync(taskBytes)
	const preferGpu = Boolean(device)
	const compiled = await Promise.allSettled([
		compileModel(files[DETECTOR_MODEL], DETECTOR_MODEL, preferGpu),
		compileModel(files[LANDMARK_MODEL], LANDMARK_MODEL, preferGpu),
		// tiny fully connected model: the GPU hand-off costs more than it saves
		compileModel(files[BLENDSHAPE_MODEL], BLENDSHAPE_MODEL, false)
	])
	const failed = compiled.find(result => result.status === 'rejected')
	if (failed)
	{
		// release what did compile before another engine takes over
		for (const result of compiled) if (result.status === 'fulfilled') result.value.model.delete?.()
		device?.destroy?.()
		throw failed.reason
	}
	const [detector, landmarker, blendshapes] = compiled.map(result => result.value)

	const detectorShape = getInputShape(detector)
	const landmarkShape = getInputShape(landmarker)
	const outputSizes = landmarker.model.getOutputDetails().map(detail => detail.shape.reduce((n, dim) => n * dim, 1))
	// Preserve the length-based lookup for models with a different output order.
	const outputCount = outputSizes[0] === LANDMARK_COUNT * 3 && outputSizes[1] === 1 ? 2 : undefined
	const detectorSize = detectorShape[2] ?? DETECTOR_INPUT_SIZE
	const landmarkSize = landmarkShape[2] ?? 256
	let kernel
	if (device?.importExternalTexture && typeof document === 'undefined') {
		try { kernel = await createCameraKernel(device, Math.max(detectorSize, landmarkSize)) }
		catch (error) { console.warn('Using canvas camera crops', error) }
	}
	const engine = {
		kernel,
		inWorker: typeof document === 'undefined',
		accelerator: preferGpu ? 'webgpu' : 'wasm',
		lost: null,
		detector: { ...detector, shape: detectorShape, size: detectorSize, data: new Float32Array(detectorSize * detectorSize * 3), ...createCanvas(detectorSize, detectorSize) },
		landmarker: { ...landmarker, outputCount, shape: landmarkShape, size: landmarkSize, data: new Float32Array(landmarkSize * landmarkSize * 3), ...createCanvas(landmarkSize, landmarkSize) },
		blendshapes: { ...blendshapes, shape: getInputShape(blendshapes), data: new Float32Array(BLENDSHAPE_LANDMARK_INDICES.length * 2) },
		landmarkPools: [],
		blendshapePools: [],
		anchors: createBlazeFaceAnchors(detectorSize),
		tracks: [],
		nextSearch: 0,
		searchDelay: 0
	}
	// a lost device never answers again: stop using it and let the next load start afresh
	device?.lost?.then(info => {
		engine.lost = info?.message || info?.reason || 'unknown reason'
		enginePromise = null
	})
	return engine
}

/**
 * Copy canvas RGB into a float tensor buffer, mapping 0-255 onto [min, max]
 */
const readPixels = (context, size, target, min, max) => {
	const pixels = context.getImageData(0, 0, size, size).data
	adjustPixels(pixels)
	const scale = (max - min) / 255
	for (let p = 0, t = 0; p < pixels.length; p += 4, t += 3)
	{
		target[t] = pixels[p] * scale + min
		target[t + 1] = pixels[p + 1] * scale + min
		target[t + 2] = pixels[p + 2] * scale + min
	}
	return target
}

const runCrop = async (engine, entry, source, transform, min) => {
	const { size, context, shape, outputCount } = entry
	if (engine.kernel && entry.accelerator === 'webgpu' && source.displayWidth) {
		try {
			const buffer = engine.kernel(source, transform, size, min)
			return await runModel(entry, buffer, shape, outputCount)
		} catch (error) {
			engine.kernel = null
			console.warn('GPU crop failed, using canvas', error)
		}
	}
	context.setTransform(1, 0, 0, 1, 0, 0)
	context.fillStyle = '#000'
	context.fillRect(0, 0, size, size)
	context.setTransform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f)
	context.drawImage(source, 0, 0)
	return runModel(entry, readPixels(context, size, entry.data, min, 1), shape, outputCount)
}

const detectFaces = async (engine, source, width, height, options) => {
	const { detector } = engine
	const { size } = detector
	const letterbox = getLetterbox(width, height, size)
	const {scale, x, y} = letterbox
	const outputs = await runCrop(engine, detector, source, {a:scale, b:0, c:0, d:scale, e:x, f:y}, -1)
	const anchorCount = engine.anchors.length / 2
	const boxes = findOutput(outputs, anchorCount * DETECTOR_VALUES_PER_ANCHOR)
	const scores = findOutput(outputs, anchorCount)
	if (!boxes || !scores) throw new Error('Unexpected face detector outputs')
	const detections = decodeDetections(boxes, scores, engine.anchors, letterbox, options.minFaceDetectionConfidence ?? 0.5, size)
	return weightedNonMaxSuppression(detections, options.numFaces ?? 1)
}

const trackFace = async (engine, region, source, width, height, options, pool = null) => {
	const { landmarker } = engine
	const { size } = landmarker
	const outputs = await runCrop(engine, landmarker, source, getRegionCropTransform(region, size), 0)
	const values = findOutput(outputs, LANDMARK_COUNT * 3)
	// the face flag is the second output; a later single value is not presence
	const presence = outputs[1]?.length === 1 ? outputs[1] : findOutput(outputs, 1)
	if (!values) throw new Error('Unexpected face landmark outputs')
	const presenceScore = presence ? presenceFromLogit(presence[0]) : 1
	if (presenceScore < (options.minFacePresenceConfidence ?? options.minTrackingConfidence ?? 0.5)) return null

	const landmarks = projectLandmarks(values, region, size, width, height, LANDMARK_COUNT, pool)

	return landmarks
}

const scoreExpression = async (blendshapes, landmarks, width, height, pool = null) => {
	const input = blendshapes.data
	for (let i = 0; i < BLENDSHAPE_LANDMARK_INDICES.length; i++)
	{
		const point = landmarks[BLENDSHAPE_LANDMARK_INDICES[i]]
		input[i * 2] = point.x * width
		input[i * 2 + 1] = point.y * height
	}
	const [scores] = await runModel(blendshapes, input, blendshapes.shape)
	// only the categories the model scored, as MediaPipe reports them
	const count = Math.min(BLENDSHAPE_NAMES.length, scores.length)
	if (pool)
	{
		const categories = pool.categories
		categories.length = count
		for (let i = 0; i < count; i++)
		{
			const entry = categories[i]
			if (entry) entry.score = scores[i]
			else categories[i] = { index:i, score:scores[i], categoryName:BLENDSHAPE_NAMES[i], displayName:'' }
		}
		return pool
	}
	const categories = new Array(count)
	for (let i = 0; i < count; i++)
	{
		categories[i] = { index:i, score:scores[i], categoryName:BLENDSHAPE_NAMES[i], displayName:'' }
	}
	return { categories, headIndex:-1, headName:'' }
}

const getRegionBounds = region => ({
	xMin: region.centreX - region.size / 2,
	yMin: region.centreY - region.size / 2,
	width: region.size,
	height: region.size
})

// Inner face bounds (unscaled by ROI_SCALE=1.5) so two players standing
// shoulder-to-shoulder aren't treated as the same face while duplicate tracks still merge.
const getCoreFaceBounds = region => {
	const coreSize = region.size / ROI_SCALE
	return {
		xMin: region.centreX - coreSize / 2,
		yMin: region.centreY - coreSize / 2,
		width: coreSize,
		height: coreSize
	}
}

// Natural size of the camera frame; the crops are drawn straight from it
const getInferenceSize = inputElement => {
	const width = inputElement?.displayWidth || inputElement?.videoWidth || inputElement?.naturalWidth || inputElement?.width || 0
	const height = inputElement?.displayHeight || inputElement?.videoHeight || inputElement?.naturalHeight || inputElement?.height || 0
	return { width, height }
}

const isInputElementReady = inputElement => {
	if (!inputElement) return false
	if (typeof inputElement.readyState === 'number' && inputElement.readyState < 2) return false
	const { width, height } = getInferenceSize(inputElement)
	return width > 0 && height > 0
}

let lastVideoTime = -1

const predict = async (engine, inputElement, options, flipHorizontally, metrics) => {
	metrics.didRun = false
	metrics.inferenceMs = 0
	metrics.faceCalcMs = 0
	if (engine.lost) throw new Error(`The WebGPU device for face tracking was lost: ${engine.lost}`)
	if (!isInputElementReady(inputElement) || lastVideoTime === inputElement.currentTime) return previousPrediction
	lastVideoTime = inputElement.currentTime

	const { width, height } = getInferenceSize(inputElement)
	const startedAt = performance.now()
	const maxFaces = Math.max(1, options.numFaces ?? 1)

	const detectNewFaces = async tracks => {
		const detections = await detectFaces(engine, inputElement, width, height, options)
		for (const detection of detections)
		{
			if (tracks.length >= maxFaces) break
			const region = getRegionFromDetection(detection, width, height)
			const bounds = getCoreFaceBounds(region)
			// skip faces that are already being followed (compared on core face bounds, not 1.5x ROI)
			if (tracks.some(track => intersectionOverUnion(getCoreFaceBounds(track), bounds) > 0.35)) continue
			tracks.push(region)
		}
		return tracks
	}
	const getLandmarkPool = slot => engine.inWorker ? (engine.landmarkPools[slot] ??= []) : null
	const getBlendshapePool = slot => engine.inWorker ? (engine.blendshapePools[slot] ??= { categories: [], headIndex: -1, headName: '' }) : null
	const trackFaces = async (tracks, people, nextTracks) => {
		// Overlap WASM blendshape scoring for face N with GPU landmark inference
		// for track N+1. GPU crops remain strictly serial on the shared buffer.
		let pendingExpression = null
		for (let i = 0; i < tracks.length; i++)
		{
			if (people.length >= maxFaces) break
			const landmarksPromise = trackFace(engine, tracks[i], inputElement, width, height, options, getLandmarkPool(people.length))
			let landmarks
			if (pendingExpression)
			{
				const [scored, nextLandmarks] = await Promise.all([pendingExpression.promise, landmarksPromise])
				pendingExpression.entry.blendshapes = scored
				pendingExpression = null
				landmarks = nextLandmarks
			}
			else
			{
				landmarks = await landmarksPromise
			}
			if (!landmarks) continue
			// follow the face from its own landmarks next frame (before they are mirrored)
			const next = getRegionFromLandmarks(landmarks, width, height)
			if (next && next.size > 0)
			{
				// two tracks that have drifted onto one face are the same person
				const bounds = getCoreFaceBounds(next)
				if (nextTracks.some(kept => intersectionOverUnion(getCoreFaceBounds(kept), bounds) > TRACK_OVERLAP_LIMIT)) continue
				nextTracks.push(next)
			}
			// Score only distinct faces, once per person.
			const slot = people.length
			const entry = { landmarks, blendshapes: null }
			people.push(entry)
			pendingExpression = { entry, promise: scoreExpression(engine.blendshapes, landmarks, width, height, getBlendshapePool(slot)) }
		}
		if (pendingExpression)
		{
			pendingExpression.entry.blendshapes = await pendingExpression.promise
		}
	}

	// Look for new faces when there is room for them
	let tracks = engine.tracks
	const previousCount = tracks.length
	const shouldDetect = !previousCount || (previousCount < maxFaces && startedAt >= engine.nextSearch)
	if (shouldDetect) {
		await detectNewFaces(tracks)
		// Back off only when there is a stable player and empty slots. A
		// missing face still triggers an immediate search on the next sample.
		engine.searchDelay = previousCount && tracks.length === previousCount
			? Math.min(250, engine.searchDelay + 50) : 100
		engine.nextSearch = startedAt + engine.searchDelay
	}

	const people = []
	const nextTracks = []
	await trackFaces(tracks, people, nextTracks)
	// every followed face was lost: look again now rather than a frame late
	if (people.length === 0 && !shouldDetect)
	{
		tracks = await detectNewFaces([])
		await trackFaces(tracks, people, nextTracks)
	}
	if (nextTracks.length < previousCount) engine.nextSearch = 0
	engine.tracks = nextTracks
	const inferenceEndedAt = performance.now()

	for (let i = 0; i < people.length; i++)
	{
		const { landmarks, blendshapes } = people[i]
		people[i] = enhanceFaceLandmarksModelPrediction(landmarks, blendshapes, undefined, lastVideoTime, flipHorizontally, { width, height })
	}

	metrics.didRun = true
	metrics.inferenceMs = inferenceEndedAt - startedAt
	metrics.faceCalcMs = performance.now() - inferenceEndedAt
	metrics.inferenceWidth = width
	metrics.inferenceHeight = height
	previousPrediction = people
	return people
}

/**
 * Load the LiteRT face pipeline. Same signature and return contract as
 * loadFaceLandmarksModel in face-landmarks.js, so the two are interchangeable.
 * @param {HTMLVideoElement} inputElement
 * @param {Object} options numFaces and the min*Confidence thresholds
 * @param {Function} progressCallback
 * @param {Boolean} flipHorizontally mirror x after inference
 * @returns {Function} async (time) => predictions
 */
export const loadFaceLandmarksModel = async (inputElement, options = {}, progressCallback, flipHorizontally = true, taskURL) => {
	const startLoadProgress = 0.5
	const loadRange = 0.3
	const steps = 3
	let step = 0
	const progress = message => progressCallback?.(startLoadProgress + loadRange * (step++ / steps), message)

	progress("Checking Brains")
	// Single flight: concurrent or repeated start-up shares one runtime and model set
	if (!enginePromise)
	{
		enginePromise = loadEngine(progress, taskURL).catch(error => {
			enginePromise = null
			throw error
		})
	}
	const engine = await enginePromise
	console.info(`Face tracking: LiteRT on ${engine.accelerator}`)

	const lastMetrics = {
		didRun: false,
		inferenceMs: 0,
		faceCalcMs: 0,
		inferenceWidth: 0,
		inferenceHeight: 0,
		accelerator: engine.accelerator,
	}
	const fetchModelData = async (time, frame = inputElement) => {
		try {
			const people = await predict(engine, frame, options, flipHorizontally, lastMetrics)
			lastMetrics.preprocessing = engine.kernel && engine.landmarker.accelerator === 'webgpu' ? 'webgpu' : 'canvas'
			return people
		} catch (error) {
			// lose the tracked faces so the next frame starts again from detection
			engine.tracks = []
			// and retry this video frame rather than serving the last faces as if it worked
			lastVideoTime = -1
			throw error
		}
	}
	fetchModelData.lastMetrics = lastMetrics
	// options are read every frame, so changes such as numFaces apply from the next one
	fetchModelData.setOptions = async newOptions => {
		if (newOptions && newOptions !== options) Object.assign(options, newOptions)
		const maxFaces = Math.max(1, options.numFaces ?? 1)
		if (engine.tracks.length > maxFaces) engine.tracks.length = maxFaces
	}
	return fetchModelData
}
