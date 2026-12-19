/**
 * Probe for Google's GNM Prediction landmark model (GLR v4, edge_xxs) running
 * in the browser through LiteRT.js, beside MediaPipe's FaceLandmarker.
 * https://google.github.io/GNM/  https://github.com/google/GNM (Apache 2.0)
 *
 * GLR takes a 448×448 uint8 RGB square crop and returns 729 landmarks in crop
 * pixels plus an isotropic variance (px²) for each one. The crop follows
 * gnm/prediction/predictors/core/region_of_interest.py: square on the larger
 * side of the face box, grown by 20%, zero padding outside the frame.
 */
import { FaceLandmarker, FilesetResolver, DrawingUtils } from '@mediapipe/tasks-vision'
import { loadLiteRt, loadAndCompile, setWebGpuDevice, Tensor } from '@litertjs/core'

import FACE_LANDMARK_TASK from 'url:../models/tasks/face_landmarker.task'
import { createGnmFitter, loadLandmarkHead } from './gnm-fitter.js'
import { createBlendshapePanel } from './gnm-blendshape-panel.js'
import { MOUTH_CROP_SIZE, readMouthCrop } from './mouth-crop.js'
import { createMouthDataset, predictTongue, trainTongueModel, TONGUE_MODEL_URL, TONGUE_OUT } from './tongue-model.js'

const GLR_BASE = 'https://huggingface.co/google/glr-v4/resolve/main/v4_0/tflite/glr_head_small'
const GLR_MODEL_URL = `${GLR_BASE}/model.tflite`
const GLR_METADATA_URL = `${GLR_BASE}/metadata.json`
// the OpenXR variant of the head: its 68 expression shapes are the OpenXR blendshapes
const GNM_HEAD_URL = 'https://huggingface.co/google/gnm-v4/resolve/main/v4_0/gnm_openxr_head.npz'
const MODEL_CACHE = 'photosynth-gnm-glr-v4'
// mouth crops collected for the tongue model, kept between visits
const CROPS_CACHE = 'photosynth-gnm-tongue'
const CROPS_KEY = '/tongue-crops.bin'
// fewest crops worth training on
const MIN_CROPS = 50

const TASKS_VISION_WASM = './@mediapipe/tasks-vision/wasm'
const LITERT_PATH = new URL('./@litertjs/', document.baseURI).href

const ROI_SIZE = 448
const ROI_EXPANSION = 0.2
// GLR frames the whole head and neck: its own box is about this much larger than MediaPipe's face box
const HEAD_FROM_FACE = 1.75
const LANDMARK_COUNT = 729
// spread (crop px) at which a point is drawn fully "uncertain"
const UNSURE_SIGMA = 6
// above this mean spread (crop px) a frame is not trusted to place the next crop
const SELF_TRACK_SIGMA_LIMIT = 15
// past this mean spread GLR has lost the face (a cut, a hand, a crowd): keep showing the last sure frame
const HOLD_SIGMA_LIMIT = 10
// below this side (frame px) a self-tracked crop has lost the face
const SELF_TRACK_MIN_SIDE = 48
// WebGPU and WebAssembly landmarks may differ by this much (crop px) and still agree
const ACCELERATOR_TOLERANCE = 2
// running averages settle over about this many frames
const AVERAGE_WINDOW = 30

const elements = {
	start: document.getElementById('gnm-start'),
	file: document.getElementById('gnm-file'),
	preview: document.querySelector('.gnm-preview'),
	snapshot: document.getElementById('gnm-snapshot'),
	accelerator: document.getElementById('gnm-accelerator'),
	roi: document.getElementById('gnm-roi'),
	showGlr: document.getElementById('gnm-show-glr'),
	showEdges: document.getElementById('gnm-show-edges'),
	showMediaPipe: document.getElementById('gnm-show-mediapipe'),
	showCrop: document.getElementById('gnm-show-crop'),
	showFit: document.getElementById('gnm-show-fit'),
	blendshapes: document.getElementById('gnm-blendshapes'),
	hold: document.getElementById('gnm-hold'),
	status: document.getElementById('gnm-status'),
	stats: document.getElementById('gnm-stats'),
	details: document.getElementById('gnm-details'),
	video: document.getElementById('gnm-webcam'),
	canvas: document.getElementById('gnm-overlay'),
	mouth: document.getElementById('gnm-mouth'),
	collect: document.getElementById('gnm-collect'),
	tongueData: document.getElementById('gnm-tongue-data'),
	tongueModel: document.getElementById('gnm-tongue-model'),
	train: document.getElementById('gnm-train'),
	saveCrops: document.getElementById('gnm-save-crops'),
	loadCrops: document.getElementById('gnm-load-crops'),
	clearCrops: document.getElementById('gnm-clear-crops')
}

const state = {
	faceLandmarker: null,
	glr: null,
	edges: [],
	crop: null,
	pixels: new Uint8Array(ROI_SIZE * ROI_SIZE * 3),
	mediapipe: null,
	// the last frame GLR was sure of, which is what the page shows and fits
	glrResult: null,
	// GLR's newest frame, sure or not, which places the next crop
	glrLatest: null,
	unsureFrames: 0,
	glrBusy: false,
	lastVideoTime: -1,
	timing: { mediapipe: 0, glr: 0, fit: 0, glrFrames: 0, glrStarted: 0, glrInterval: 0 },
	landmarkIndices: null,
	fitter: null,
	panel: null,
	colours: null,
	// TensorFlow.js, the tongue network and the crops it learns from
	tf: null,
	tongueModel: null,
	tongueIndex: -1,
	dataset: createMouthDataset(),
	training: false,
	running: false
}

// for poking at from the console
globalThis.gnm = state

const setStatus = message => { elements.status.value = message }

const average = (previous, value) => previous ? previous + (value - previous) / AVERAGE_WINDOW : value

// Canvas cannot read CSS custom properties, so take the resolved colours from the legend swatches
const readColours = () => {
	const colourOf = className => getComputedStyle(document.querySelector(`.${className}`)).color
	return {
		sure: colourOf('swatch-sure'),
		unsure: colourOf('swatch-unsure'),
		fit: colourOf('swatch-fit'),
		mediapipe: colourOf('swatch-mediapipe'),
		crop: colourOf('swatch-crop')
	}
}

/**
 * Fetch from the Cache API when we can, so the 33 MB model downloads once
 */
const fetchCached = async (url, label) => {
	const cache = globalThis.caches ? await caches.open(MODEL_CACHE).catch(() => null) : null
	const cached = await cache?.match(url)
	if (cached) return cached

	const response = await fetch(url)
	if (!response.ok) throw new Error(`Unable to download ${label}: ${response.status} ${response.statusText}`)

	const total = Number(response.headers.get('content-length')) || 0
	const reader = response.body.getReader()
	const chunks = []
	let received = 0
	for (;;) {
		const { done, value } = await reader.read()
		if (done) break
		chunks.push(value)
		received += value.byteLength
		setStatus(total ?
			`Downloading ${label}: ${Math.round(received / total * 100)}%` :
			`Downloading ${label}: ${(received / 1e6).toFixed(1)} MB`)
	}
	const copy = new Response(new Blob(chunks), { headers: response.headers })
	await cache?.put(url, copy.clone()).catch(error => console.warn('Could not cache', label, error))
	return copy
}

// The metadata's layout is not documented, so look for a list wherever it is
const findList = (node, key) => {
	if (!node || typeof node !== 'object') return null
	if (Array.isArray(node[key])) return node[key]
	for (const value of Object.values(node)) {
		const found = findList(value, key)
		if (found) return found
	}
	return null
}

const describeTensors = details => details.map(({ name, index, dtype, shape }) => ({ name, index, dtype, shape: Array.from(shape) }))

const requestWebGpuDevice = async () => {
	const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
	if (!adapter) return null
	const device = await adapter.requestDevice()
	setWebGpuDevice(device)
	return device
}

const runRaw = async (entry, data, shape) => {
	const hostInput = new Tensor(data, shape)
	let input = hostInput
	let outputs
	try {
		if (entry.accelerator === 'webgpu') input = await hostInput.copyTo('webgpu')
		outputs = await entry.model.run(input)
		return await Promise.all(outputs.map(output => output.data()))
	} finally {
		if (input !== hostInput) input.delete()
		hostInput.delete()
		outputs?.forEach(output => output.delete())
	}
}

// A smooth colour gradient: the same picture for both accelerators
const createTestImage = shape => {
	const [, height, width] = shape
	const image = new Uint8Array(width * height * 3)
	for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 3) {
		image[i] = x * 255 / width
		image[i + 1] = y * 255 / height
		image[i + 2] = 128
	}
	return image
}

/**
 * LiteRT's WebGPU delegate has been seen to compile GLR and then return
 * landmarks that ignore the picture. Run one picture through both
 * accelerators and only keep WebGPU when it agrees with WebAssembly.
 * @returns {Promise<Number>} mean landmark difference in crop pixels
 */
const compareAccelerators = async (gpu, wasm) => {
	const shape = Array.from(wasm.model.getInputDetails()[0].shape)
	const image = createTestImage(shape)
	const [gpuOutputs, wasmOutputs] = [await runRaw(gpu, image, shape), await runRaw(wasm, image, shape)]
	const coordinates = wasmOutputs.findIndex(output => output.length === LANDMARK_COUNT * 2)
	const a = gpuOutputs[coordinates], b = wasmOutputs[coordinates]
	let total = 0
	for (let i = 0; i < b.length; i++) total += Math.abs(a[i] - b[i])
	return total / b.length
}

const compileGlr = async (bytes, wanted) => {
	const wasm = { model: await loadAndCompile(bytes, { accelerator: 'wasm' }), accelerator: 'wasm' }
	if (wanted !== 'webgpu') return wasm
	try {
		if (!await requestWebGpuDevice()) return { ...wasm, fallback: 'there is no WebGPU adapter' }
		const gpu = { model: await loadAndCompile(bytes, { accelerator: 'webgpu' }), accelerator: 'webgpu' }
		setStatus('Checking WebGPU against WebAssembly')
		const difference = await compareAccelerators(gpu, wasm)
		if (difference <= ACCELERATOR_TOLERANCE) {
			wasm.model.delete?.()
			return gpu
		}
		gpu.model.delete?.()
		console.warn(`GLR on WebGPU differs from WebAssembly by ${difference.toFixed(1)} px per coordinate`)
		return { ...wasm, fallback: `WebGPU gave wrong landmarks (off by ${difference.toFixed(0)} px)` }
	} catch (error) {
		console.warn('GLR could not run on WebGPU, using WebAssembly', error)
		return { ...wasm, fallback: `WebGPU failed: ${error.message}` }
	}
}

const loadGlr = async () => {
	setStatus('Loading LiteRT.js')
	await loadLiteRt(LITERT_PATH)

	const [modelResponse, metadataResponse] = await Promise.all([
		fetchCached(GLR_MODEL_URL, 'GLR model'),
		fetchCached(GLR_METADATA_URL, 'GLR metadata')
	])
	const bytes = new Uint8Array(await modelResponse.arrayBuffer())
	const metadata = await metadataResponse.json()

	setStatus('Compiling GLR')
	const compiled = await compileGlr(bytes, elements.accelerator.value)
	const inputs = describeTensors(compiled.model.getInputDetails())
	const outputs = describeTensors(compiled.model.getOutputDetails())
	const size = shape => shape.reduce((total, dimension) => total * dimension, 1)
	const coordinatesIndex = outputs.findIndex(output => size(output.shape) === LANDMARK_COUNT * 2)
	const variancesIndex = outputs.findIndex(output => size(output.shape) === LANDMARK_COUNT)
	if (coordinatesIndex < 0 || variancesIndex < 0) {
		throw new Error(`GLR outputs were not the expected [729, 2] and [729, 1]: ${JSON.stringify(outputs)}`)
	}

	state.landmarkIndices = findList(metadata, 'landmark_indices')
	state.edges = (findList(metadata, 'connectivity') ?? [])
		.map(edge => [edge.first, edge.second])
		.filter(([a, b]) => a < LANDMARK_COUNT && b < LANDMARK_COUNT)

	state.glrBytes = bytes
	return {
		...compiled,
		inputs,
		outputs,
		inputDtype: inputs[0].dtype,
		inputShape: inputs[0].shape,
		coordinatesIndex,
		variancesIndex
	}
}

const createFaceLandmarker = async () => {
	const vision = await FilesetResolver.forVisionTasks(TASKS_VISION_WASM)
	return FaceLandmarker.createFromOptions(vision, {
		baseOptions: { modelAssetPath: FACE_LANDMARK_TASK, delegate: 'GPU' },
		runningMode: 'VIDEO',
		numFaces: 1,
		outputFaceBlendshapes: true
	})
}

const boundsOf = (points, count, read) => {
	let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
	for (let i = 0; i < count; i++) {
		const [x, y] = read(points, i)
		if (x < minX) minX = x
		if (x > maxX) maxX = x
		if (y < minY) minY = y
		if (y > maxY) maxY = y
	}
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

// Square on the larger side, grown by ROI_EXPANSION (and any extra scale) about its centre
const cropFromBox = (box, scale = 1) => {
	const side = Math.max(box.width, box.height) * scale * (1 + ROI_EXPANSION)
	return {
		x: box.x + box.width / 2 - side / 2,
		y: box.y + box.height / 2 - side / 2,
		side
	}
}

const chooseCrop = (width, height) => {
	const previous = state.glrLatest
	// a doubtful frame would shrink or drift every crop after it, so start again from MediaPipe
	if (elements.roi.value === 'self' && previous && previous.meanSigma < SELF_TRACK_SIGMA_LIMIT) {
		const crop = cropFromBox(boundsOf(previous.points, LANDMARK_COUNT, (p, i) => [p[i * 2], p[i * 2 + 1]]))
		if (crop.side >= SELF_TRACK_MIN_SIDE) return crop
	}
	const landmarks = state.mediapipe?.faceLandmarks?.[0]
	if (landmarks) {
		return cropFromBox(boundsOf(landmarks, landmarks.length, (p, i) => [p[i].x * width, p[i].y * height]), HEAD_FROM_FACE)
	}
	// nothing to go on yet: the whole frame, as GNM's iterative detector starts
	const side = Math.max(width, height)
	return { x: (width - side) / 2, y: (height - side) / 2, side }
}

// Two copies of the analysed frame: one on screen, one being analysed
const heldFrames = Array.from({ length: 2 }, () => {
	const canvas = document.createElement('canvas')
	return { canvas, context: canvas.getContext('2d', { alpha: false }) }
})
let heldFrameIndex = 0

const holdFrame = (width, height) => {
	heldFrameIndex = 1 - heldFrameIndex
	const { canvas, context } = heldFrames[heldFrameIndex]
	if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
	context.drawImage(elements.video, 0, 0, width, height)
	return canvas
}

const mouthContext = elements.mouth.getContext('2d', { willReadFrequently: true, alpha: false })

const showDataset = () => {
	const { dataset } = state
	elements.tongueData.value = dataset.size
		? `${dataset.size} crops, ${dataset.positives} with the tongue out (GNM over ${TONGUE_OUT}).`
		: 'No crops yet.'
	const idle = !state.training
	elements.train.disabled = !idle || dataset.size < MIN_CROPS || !dataset.positives
	elements.saveCrops.disabled = !idle || !dataset.size
	elements.clearCrops.disabled = !idle || !dataset.size
	elements.loadCrops.disabled = !idle
}

const storeCrops = async () => {
	const cache = globalThis.caches ? await caches.open(CROPS_CACHE).catch(() => null) : null
	await cache?.put(CROPS_KEY, new Response(state.dataset.toBlob()))
}

const restoreCrops = async () => {
	const cache = globalThis.caches ? await caches.open(CROPS_CACHE).catch(() => null) : null
	const stored = await cache?.match(CROPS_KEY)
	if (stored) state.dataset.load(await stored.arrayBuffer())
	showDataset()
}

// A frame GLR was sure of teaches the tongue network: its mouth crop, labelled with GNM's tongue_out
const collectCrop = result => {
	if (!elements.collect.checked || state.training || !result.mouth || !result.fit) return
	state.dataset.add(result.mouth, result.fit.weights[state.tongueIndex])
	showDataset()
	if (state.dataset.size % 25 === 0) storeCrops()
}

const loadTensorFlow = async () => {
	if (state.tf) return state.tf
	state.tf = await import('@tensorflow/tfjs')
	await state.tf.ready()
	return state.tf
}

const loadTongueModel = async () => {
	const tf = await loadTensorFlow()
	state.tongueModel = await tf.loadLayersModel(TONGUE_MODEL_URL).catch(() => null)
	elements.tongueModel.value = state.tongueModel
		? 'Using the tongue network trained here before. Train again after collecting more crops.'
		: 'No tongue network yet: collect crops, then train.'
}

const trainTongue = async () => {
	const { dataset } = state
	state.training = true
	elements.collect.checked = false
	showDataset()
	try {
		const tf = await loadTensorFlow()
		await storeCrops()
		const { model, report } = await trainTongueModel(tf, dataset, {
			onEpoch: ({ epoch, epochs, validationError, agreement }) => {
				elements.tongueModel.value = `Training, round ${epoch} of ${epochs}: off from GNM by ${validationError.toFixed(2)}, and agrees on tongue out or in for ${Math.round(agreement * 100)}% of frames it has not trained on.`
			}
		})
		state.tongueModel?.dispose()
		state.tongueModel = model
		await model.save(TONGUE_MODEL_URL)
		const unseen = report.validationFrames
			? `on ${report.validationFrames} frames it did not train on it is off from GNM by ${report.validationError.toFixed(2)} and agrees on tongue out or in for ${Math.round(report.agreement * 100)}% of them`
			: `there were too few to hold any back for checking, so it is only checked on frames it trained on (off by ${report.validationError.toFixed(2)})`
		elements.tongueModel.value = `Trained on ${report.trainingFrames} crops: ${unseen}. Saved in this browser.`
	} catch (error) {
		console.error(error)
		elements.tongueModel.value = `Training failed: ${error.message}`
	} finally {
		state.training = false
		showDataset()
	}
}

const saveCrops = () => {
	const link = Object.assign(document.createElement('a'), {
		href: URL.createObjectURL(state.dataset.toBlob()),
		download: `mouth-crops-${state.dataset.size}.bin`
	})
	link.click()
	setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

const loadCrops = async file => {
	try {
		const count = state.dataset.load(await file.arrayBuffer())
		elements.tongueModel.value = `Added ${count} crops from ${file.name}.`
		await storeCrops()
	} catch (error) {
		elements.tongueModel.value = error.message
	}
	showDataset()
}

const clearCrops = async () => {
	state.dataset.clear()
	await storeCrops()
	showDataset()
}

const cropCanvas = Object.assign(document.createElement('canvas'), { width: ROI_SIZE, height: ROI_SIZE })
const cropContext = cropCanvas.getContext('2d', { willReadFrequently: true, alpha: false })

const readCrop = crop => {
	cropContext.fillRect(0, 0, ROI_SIZE, ROI_SIZE)
	// the browser clips a source rectangle that runs past the frame, leaving the zero padding
	cropContext.drawImage(elements.video, crop.x, crop.y, crop.side, crop.side, 0, 0, ROI_SIZE, ROI_SIZE)
	const rgba = cropContext.getImageData(0, 0, ROI_SIZE, ROI_SIZE).data
	const rgb = state.pixels
	for (let source = 0, target = 0; source < rgba.length; source += 4, target += 3) {
		rgb[target] = rgba[source]
		rgb[target + 1] = rgba[source + 1]
		rgb[target + 2] = rgba[source + 2]
	}
	return state.inputIsFloat ? Float32Array.from(rgb) : rgb
}

const runGlr = async crop => {
	const { glr } = state
	const outputs = await runRaw(glr, readCrop(crop), glr.inputShape)
	const coordinates = outputs[glr.coordinatesIndex]
	const variances = outputs[glr.variancesIndex]
	// crop pixels → frame pixels; sigma stays in crop pixels so it is comparable between frames
	const scale = crop.side / ROI_SIZE
	const points = new Float32Array(LANDMARK_COUNT * 2)
	const sigmas = new Float32Array(LANDMARK_COUNT)
	let sigmaTotal = 0
	for (let i = 0; i < LANDMARK_COUNT; i++) {
		points[i * 2] = coordinates[i * 2] * scale + crop.x
		points[i * 2 + 1] = coordinates[i * 2 + 1] * scale + crop.y
		sigmas[i] = Math.sqrt(Math.max(variances[i], 0))
		sigmaTotal += sigmas[i]
	}
	return { points, cropPoints: Float32Array.from(coordinates.subarray(0, LANDMARK_COUNT * 2)), sigmas, meanSigma: sigmaTotal / LANDMARK_COUNT, crop }
}

const scheduleGlr = (width, height) => {
	if (state.glrBusy) return
	state.glrBusy = true
	const crop = chooseCrop(width, height)
	// GLR answers a few frames late: keep what it saw so the points can be shown on it
	const frame = holdFrame(width, height)
	const mediapipe = state.mediapipe?.faceLandmarks?.[0]
	const mediapipeScores = new Map((state.mediapipe?.faceBlendshapes?.[0]?.categories ?? []).map(category => [category.categoryName, category.score]))
	// MediaPipe has no tongue points: the tongue network reads its mouth crop instead
	const mouth = mediapipe && readMouthCrop(frame, mediapipe.map(point => [point.x * width, point.y * height]), mouthContext)
	if (mouth && state.tongueModel) mediapipeScores.set('tongueOutModel', predictTongue(state.tf, state.tongueModel, mouth))
	const started = performance.now()
	const { timing } = state
	if (timing.glrStarted) timing.glrInterval = average(timing.glrInterval, started - timing.glrStarted)
	timing.glrStarted = started

	runGlr(crop)
		.then(result => {
			timing.glr = average(timing.glr, performance.now() - started)
			timing.glrFrames++
			result.frame = frame
			result.mediapipe = mediapipe
			result.mediapipeScores = mediapipeScores
			result.mouth = mouth
			state.glrLatest = result
			if (result.meanSigma > HOLD_SIGMA_LIMIT) {
				state.unsureFrames++
				// nothing sure yet: show the points, but fitting them would only give nonsense weights
				state.glrResult ??= result
				return
			}
			state.unsureFrames = 0
			fitHead(result)
			collectCrop(result)
			state.glrResult = result
		})
		.catch(async error => {
			console.error(error)
			if (state.glr.accelerator === 'webgpu') {
				// compiled for WebGPU but cannot run there: carry on in WebAssembly
				setStatus(`GLR failed on WebGPU (${error.message}), switching to WebAssembly`)
				state.glr.model.delete?.()
				state.glr = { ...state.glr, model: await loadAndCompile(state.glrBytes, { accelerator: 'wasm' }), accelerator: 'wasm' }
				return
			}
			setStatus(`GLR failed: ${error.message}`)
			state.running = false
		})
		.finally(() => { state.glrBusy = false })
}

// GNM's head through GLR's points: its expression weights are the OpenXR blendshapes
const fitHead = result => {
	if (!state.fitter) return
	const started = performance.now()
	const fit = state.fitter.fit(result.cropPoints, result.sigmas)
	state.timing.fit = average(state.timing.fit, performance.now() - started)
	if (!fit) return
	const scale = result.crop.side / ROI_SIZE
	const projected = state.fitter.project()
	for (let i = 0; i < LANDMARK_COUNT; i++) {
		projected[i * 2] = projected[i * 2] * scale + result.crop.x
		projected[i * 2 + 1] = projected[i * 2 + 1] * scale + result.crop.y
	}
	result.fit = { ...fit, points: projected }
}

const mixColour = (sure, unsure, amount) => {
	const parse = colour => colour.match(/[\d.]+/g).slice(0, 3).map(Number)
	const a = parse(sure), b = parse(unsure)
	return `rgb(${a.map((value, i) => Math.round(value + (b[i] - value) * amount)).join(' ')})`
}

const draw = () => {
	const { canvas, video } = elements
	const context = canvas.getContext('2d')
	const { colours } = state
	canvas.width = video.videoWidth
	canvas.height = video.videoHeight
	context.clearRect(0, 0, canvas.width, canvas.height)

	const result = state.glrResult
	const holding = elements.hold.checked && result
	if (holding) context.drawImage(result.frame, 0, 0)

	const mediapipe = holding ? result.mediapipe : state.mediapipe?.faceLandmarks?.[0]
	if (elements.showMediaPipe.checked && mediapipe) {
		new DrawingUtils(context).drawConnectors(mediapipe, FaceLandmarker.FACE_LANDMARKS_TESSELATION, { color: colours.mediapipe, lineWidth: 0.5 })
	}

	if (!result) return

	if (elements.showCrop.checked) {
		context.strokeStyle = colours.crop
		context.lineWidth = 2
		context.strokeRect(result.crop.x, result.crop.y, result.crop.side, result.crop.side)
	}

	const { points, sigmas } = result
	if (elements.showEdges.checked && state.edges.length) {
		context.strokeStyle = colours.sure
		context.globalAlpha = 0.4
		context.lineWidth = 1
		context.beginPath()
		for (const [a, b] of state.edges) {
			context.moveTo(points[a * 2], points[a * 2 + 1])
			context.lineTo(points[b * 2], points[b * 2 + 1])
		}
		context.stroke()
		context.globalAlpha = 1
	}

	if (elements.showFit.checked && result.fit) {
		context.strokeStyle = colours.fit
		context.lineWidth = 1
		context.beginPath()
		const fitted = result.fit.points
		for (let i = 0; i < LANDMARK_COUNT; i++) {
			context.moveTo(fitted[i * 2] + 2, fitted[i * 2 + 1])
			context.arc(fitted[i * 2], fitted[i * 2 + 1], 2, 0, Math.PI * 2)
		}
		context.stroke()
	}

	if (elements.showGlr.checked) {
		for (let i = 0; i < LANDMARK_COUNT; i++) {
			context.fillStyle = mixColour(colours.sure, colours.unsure, Math.min(1, sigmas[i] / UNSURE_SIGMA))
			context.fillRect(points[i * 2] - 1.5, points[i * 2 + 1] - 1.5, 3, 3)
		}
	}
}

const showStats = () => {
	const { timing, glr, glrResult, glrLatest, unsureFrames } = state
	const rows = {
		'GLR accelerator': glr.accelerator,
		'GLR inference': `${timing.glr.toFixed(1)} ms`,
		'GLR rate': timing.glrInterval ? `${(1000 / timing.glrInterval).toFixed(1)} fps` : '…',
		'MediaPipe': `${timing.mediapipe.toFixed(1)} ms`,
		'Mean spread': glrLatest ? `${glrLatest.meanSigma.toFixed(2)} px (crop)` : '…',
		'Holding': unsureFrames ? `last sure frame, ${unsureFrames} unsure since` : 'no',
		'Crop side': glrLatest ? `${Math.round(glrLatest.crop.side)} px` : '…',
		'GNM fit': glrResult?.fit ? `${timing.fit.toFixed(1)} ms, ${glrResult.fit.error.toFixed(2)} px off (crop)` : '…'
	}
	state.panel?.update(glrResult?.fit?.weights, glrResult?.mediapipeScores)
	elements.stats.replaceChildren(...Object.entries(rows).flatMap(([term, value]) => [
		Object.assign(document.createElement('dt'), { textContent: term }),
		Object.assign(document.createElement('dd'), { textContent: value })
	]))
}

let lastStats = 0
const loop = now => {
	if (!state.running) return
	const { video } = elements
	if (video.currentTime !== state.lastVideoTime && video.videoWidth) {
		state.lastVideoTime = video.currentTime
		const started = performance.now()
		state.mediapipe = state.faceLandmarker.detectForVideo(video, started)
		state.timing.mediapipe = average(state.timing.mediapipe, performance.now() - started)
		scheduleGlr(video.videoWidth, video.videoHeight)
		draw()
	}
	// text updates are slow to read when they change every frame
	if (now - lastStats > 250) {
		lastStats = now
		showStats()
	}
	requestAnimationFrame(loop)
}

const loadModels = async () => {
	if (state.glr) return
	elements.accelerator.disabled = true
	state.colours = readColours()

	setStatus('Loading MediaPipe and GLR')
	const [faceLandmarker, glr, headResponse] = await Promise.all([
		createFaceLandmarker(),
		loadGlr(),
		fetchCached(GNM_HEAD_URL, 'GNM head')
	])
	state.faceLandmarker = faceLandmarker
	state.glr = glr

	setStatus('Preparing the GNM head')
	const head = loadLandmarkHead(new Uint8Array(await headResponse.arrayBuffer()), state.landmarkIndices)
	state.fitter = createGnmFitter(head)
	state.panel = createBlendshapePanel(elements.blendshapes, head.names)
	state.tongueIndex = head.names.indexOf('tongue_out')
	await loadTongueModel().catch(error => {
		console.error(error)
		elements.tongueModel.value = `The tongue network could not load: ${error.message}`
	})
	state.inputIsFloat = glr.inputDtype === 'float32'
	elements.details.textContent = JSON.stringify({
		model: GLR_MODEL_URL,
		accelerator: glr.accelerator,
		fallback: glr.fallback,
		inputs: glr.inputs,
		outputs: glr.outputs,
		edges: state.edges.length
	}, null, 2)
}

const stopSource = () => {
	const { video } = elements
	video.srcObject?.getTracks().forEach(track => track.stop())
	video.srcObject = null
	if (video.src) URL.revokeObjectURL(video.src)
	video.removeAttribute('src')
}

/**
 * @param {File} [file] a video to play instead of the camera
 */
const start = async file => {
	elements.start.disabled = true
	elements.file.disabled = true
	await loadModels()

	const { video } = elements
	stopSource()
	// a new picture: earlier landmarks would place the first crop wrongly, and it may be someone else
	state.glrResult = null
	state.glrLatest = null
	state.unsureFrames = 0
	state.fitter.reset()
	if (file) {
		video.src = URL.createObjectURL(file)
		video.loop = true
	} else {
		setStatus('Requesting camera')
		video.srcObject = await navigator.mediaDevices.getUserMedia({
			audio: false,
			video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }
		})
	}
	// a selfie camera reads as a mirror; a recording plays as it was filmed
	elements.preview.classList.toggle('is-mirrored', !file)
	await video.play()

	const { glr } = state
	elements.snapshot.disabled = false
	elements.start.disabled = false
	elements.file.disabled = false
	setStatus(`Running GLR on ${glr.accelerator === 'webgpu' ? 'WebGPU' : 'WebAssembly'}${glr.fallback ? ` because ${glr.fallback}` : ''}${file ? ` over ${file.name}` : ''}.`)
	if (!state.running) {
		state.running = true
		requestAnimationFrame(loop)
	}
}

const snapshot = () => {
	const result = state.glrResult
	if (!result) {
		setStatus('No GLR result yet.')
		return
	}
	const round = values => Array.from(values, value => Math.round(value * 100) / 100)
	const frame = {
		crop: result.crop,
		meanSigma: result.meanSigma,
		timing: state.timing,
		points: round(result.points),
		sigmas: round(result.sigmas)
	}
	console.info('[GNM GLR frame]', frame)
	elements.details.textContent = JSON.stringify(frame, null, 2)
	setStatus('Frame logged below and to the console.')
}

const startFrom = file => start(file).catch(error => {
	console.error(error)
	setStatus(error.message)
	elements.start.disabled = false
	elements.file.disabled = false
	elements.accelerator.disabled = Boolean(state.glr)
})

elements.start.addEventListener('click', () => startFrom())
elements.file.addEventListener('change', () => {
	const [file] = elements.file.files
	if (file) startFrom(file)
})
elements.snapshot.addEventListener('click', snapshot)
elements.train.addEventListener('click', trainTongue)
elements.saveCrops.addEventListener('click', saveCrops)
elements.clearCrops.addEventListener('click', clearCrops)
elements.loadCrops.addEventListener('change', () => {
	const [file] = elements.loadCrops.files
	if (file) loadCrops(file)
	elements.loadCrops.value = ''
})
elements.collect.addEventListener('change', () => { if (!elements.collect.checked) storeCrops() })
restoreCrops()
