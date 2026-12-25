/**
 * Prototype 3b: On-Device Neural Face Embedder (Browser / Worker)
 *
 * Demonstrates that genuine face recognition embeddings run locally on-device
 * using libraries PhotoSYNTH ALREADY bundles:
 *   1. MediaPipe ImageEmbedder (`@mediapipe/tasks-vision`, using bundled WASM)
 *      with MobileNet-V3-Small (~4 MB) on an eye-aligned face crop.
 *   2. Any dedicated face-recognition TFLite model (e.g. MobileFaceNet 112x112
 *      -> 128-D or 192-D, ~1–4 MB) compiled via `@litertjs/core` on WebGPU/WASM,
 *      loaded from either a URL or a local `.tflite` file drop!
 *
 * Includes eye-aligned upright face cropping (removes head roll before embedding)
 * and an event-driven refresh scheduler so embeddings run at ~0–1 Hz steady-state
 * rather than slowing down 60 fps tracking.
 */

import { l2Normalise } from './face-identity-tracker.js'

const DEFAULT_MEDIAPIPE_WASM = './@mediapipe/tasks-vision/wasm'
const DEFAULT_MOBILENET_URL = 'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite'
const MODEL_CACHE_NAME = 'photosynth-face-identity-models-v1'

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v)

/**
 * Compute an eye-aligned crop transform (centre, size, roll angle) in source pixels
 * from a MediaPipe face prediction so the neural embedder always sees an upright face.
 */
export const getAlignedFaceCrop = (prediction, imageWidth, imageHeight, paddingScale = 1.45) => {
	const kp = prediction?.keypoints
	const box = prediction?.box
	if (!box && !kp) return null

	let cx, cy, size, angle = 0
	if (Array.isArray(kp) && kp.length >= 455 && kp[33] && kp[263] && kp[10] && kp[152]) {
		const unflipX = prediction.flipped ? x => 1 - x : x => x
		const rEyeX = unflipX(kp[33].x) * imageWidth
		const rEyeY = kp[33].y * imageHeight
		const lEyeX = unflipX(kp[263].x) * imageWidth
		const lEyeY = kp[263].y * imageHeight
		const foreheadY = kp[10].y * imageHeight
		const chinY = kp[152].y * imageHeight
		const noseX = unflipX((kp[1] ?? kp[4]).x) * imageWidth
		const noseY = (kp[1] ?? kp[4]).y * imageHeight

		cx = (rEyeX + lEyeX) * 0.35 + noseX * 0.3
		cy = (foreheadY + chinY) * 0.35 + noseY * 0.3
		const faceH = Math.abs(chinY - foreheadY)
		const eyeDist = Math.hypot(lEyeX - rEyeX, lEyeY - rEyeY)
		size = Math.max(faceH, eyeDist * 1.9) * paddingScale
		angle = Math.atan2(lEyeY - rEyeY, lEyeX - rEyeX)
	} else {
		const xMin = Math.min(box.xMin, box.xMax) * imageWidth
		const xMax = Math.max(box.xMin, box.xMax) * imageWidth
		const yMin = Math.min(box.yMin, box.yMax) * imageHeight
		const yMax = Math.max(box.yMin, box.yMax) * imageHeight
		cx = (xMin + xMax) * 0.5
		cy = (yMin + yMax) * 0.5
		size = Math.max(xMax - xMin, yMax - yMin) * paddingScale
	}

	if (!Number.isFinite(size) || size < 16) return null
	return { cx, cy, size, angle }
}

/**
 * Draw an eye-aligned square face crop onto `targetCanvas`.
 */
export const drawAlignedFaceCrop = (source, prediction, targetCanvas, paddingScale = 1.45) => {
	const srcW = source.videoWidth || source.naturalWidth || source.displayWidth || source.width || 0
	const srcH = source.videoHeight || source.naturalHeight || source.displayHeight || source.height || 0
	if (!srcW || !srcH) return null

	const crop = getAlignedFaceCrop(prediction, srcW, srcH, paddingScale)
	if (!crop) return null

	const ctx = targetCanvas.getContext('2d', { willReadFrequently: true, alpha: false })
	if (!ctx) return null

	const outSize = targetCanvas.width
	const scale = outSize / crop.size

	ctx.save()
	ctx.setTransform(1, 0, 0, 1, 0, 0)
	ctx.fillStyle = '#000'
	ctx.fillRect(0, 0, outSize, outSize)
	ctx.translate(outSize * 0.5, outSize * 0.5)
	ctx.rotate(-crop.angle)
	ctx.scale(scale, scale)
	ctx.translate(-crop.cx, -crop.cy)
	ctx.drawImage(source, 0, 0, srcW, srcH)
	ctx.restore()
	return crop
}

/**
 * Event-driven neural inference scheduler:
 * Returns true ONLY when a face genuinely needs a fresh neural embedding:
 *   - Brand new unmatched face (first appearance)
 *   - Returning face after a dropout
 *   - Ambiguous / close-proximity faces (potential crossing)
 *   - Low-rate periodic refresh (~1.5s) while well-isolated
 */
export const shouldComputeNeuralEmbedding = ({
	isNew = false,
	justReappeared = false,
	isCrowded = false,
	lastEmbeddedAt = -Infinity,
	now = 0,
	refreshIntervalMs = 1500
} = {}) => {
	if (isNew || justReappeared) return true
	if (isCrowded) return now - lastEmbeddedAt >= 250
	return now - lastEmbeddedAt >= refreshIntervalMs
}

const fetchCachedBytes = async url => {
	if (typeof caches !== 'undefined') {
		try {
			const cache = await caches.open(MODEL_CACHE_NAME)
			const hit = await cache.match(url)
			if (hit) return new Uint8Array(await hit.arrayBuffer())
			const res = await fetch(url)
			if (!res.ok) throw new Error(`Failed to fetch model (${res.status})`)
			await cache.put(url, res.clone())
			return new Uint8Array(await res.arrayBuffer())
		} catch {
			// Fallback to direct fetch if Cache API unavailable
		}
	}
	const res = await fetch(url)
	if (!res.ok) throw new Error(`Failed to fetch model (${res.status})`)
	return new Uint8Array(await res.arrayBuffer())
}

/**
 * Backend A: MediaPipe ImageEmbedder (MobileNet-V3-Small, 1024-D L2-normalised).
 * Reuses the WASM fileset PhotoSYNTH already serves at `./@mediapipe/tasks-vision/wasm`.
 */
export const createMediaPipeFaceEmbedder = async ({
	wasmPath = DEFAULT_MEDIAPIPE_WASM,
	modelUrl = DEFAULT_MOBILENET_URL,
	delegate = 'GPU'
} = {}) => {
	const { ImageEmbedder, FilesetResolver } = await import('@mediapipe/tasks-vision')
	const vision = await FilesetResolver.forVisionTasks(wasmPath)
	const modelBytes = await fetchCachedBytes(modelUrl)
	const embedder = await ImageEmbedder.createFromOptions(vision, {
		baseOptions: {
			modelAssetBuffer: modelBytes,
			delegate
		},
		runningMode: 'IMAGE',
		l2Normalize: true,
		quantize: false
	})

	const cropCanvas = typeof OffscreenCanvas === 'function'
		? new OffscreenCanvas(224, 224)
		: Object.assign(document.createElement('canvas'), { width: 224, height: 224 })

	return {
		modelId: 'mediapipe-mobilenet-v3-small',
		inputSize: 224,
		embed(source, prediction) {
			const crop = drawAlignedFaceCrop(source, prediction, cropCanvas, 1.35)
			if (!crop) return null
			const started = performance.now()
			const result = embedder.embed(cropCanvas)
			const raw = result?.embeddings?.[0]?.floatEmbedding
			const vector = raw ? l2Normalise(raw) : null
			return vector ? { vector, elapsedMs: performance.now() - started, modelId: this.modelId } : null
		},
		close() {
			embedder.close?.()
		}
	}
}

/**
 * Backend B: Dedicated Face Recognition TFLite model (e.g. MobileFaceNet 112x112 -> 128-D/192-D)
 * executed on-device through PhotoSYNTH's existing `@litertjs/core` runtime (WebGPU or WASM).
 */
export const createLiteRtFaceEmbedder = async ({
	modelBytes,
	modelName = 'mobilefacenet-tflite',
	litertPath = new URL('./@litertjs/', globalThis.document?.baseURI ?? globalThis.location?.href).href,
	accelerator = 'wasm',
	normaliseRange = [-1, 1]
} = {}) => {
	if (!modelBytes || !(modelBytes instanceof Uint8Array)) {
		throw new Error('modelBytes (Uint8Array of a .tflite face embedding model) is required')
	}
	const { loadLiteRt, loadAndCompile, Tensor } = await import('@litertjs/core')
	const { pinDynamicDimensions } = await import('../models/face-landmarks-gpu-maths.js')
	const { readModelOutputs } = await import('../models/read-model-outputs.js')

	await loadLiteRt(litertPath)
	const bytesCopy = new Uint8Array(modelBytes)
	pinDynamicDimensions(bytesCopy)
	const model = await loadAndCompile(bytesCopy, { accelerator })
	const inputShape = Array.from(model.getInputDetails()[0].shape)
	const inputSize = inputShape[1] || 112
	const channels = inputShape[3] || 3
	const inputBuffer = new Float32Array(inputSize * inputSize * channels)

	const cropCanvas = typeof OffscreenCanvas === 'function'
		? new OffscreenCanvas(inputSize, inputSize)
		: Object.assign(document.createElement('canvas'), { width: inputSize, height: inputSize })
	const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true, alpha: false })

	const [minVal, maxVal] = normaliseRange
	const scale = (maxVal - minVal) / 255

	return {
		modelId: modelName,
		inputSize,
		async embed(source, prediction) {
			const crop = drawAlignedFaceCrop(source, prediction, cropCanvas, 1.35)
			if (!crop) return null
			const started = performance.now()
			const pixels = cropCtx.getImageData(0, 0, inputSize, inputSize).data
			for (let p = 0, t = 0; p < pixels.length; p += 4, t += 3) {
				inputBuffer[t] = clamp(pixels[p] * scale + minVal, minVal, maxVal)
				inputBuffer[t + 1] = clamp(pixels[p + 1] * scale + minVal, minVal, maxVal)
				inputBuffer[t + 2] = clamp(pixels[p + 2] * scale + minVal, minVal, maxVal)
			}
			const inputTensor = new Tensor(inputBuffer, inputShape)
			let gpuTensor = inputTensor
			try {
				if (accelerator === 'webgpu') gpuTensor = await inputTensor.copyTo('webgpu')
				const outputs = await model.run(gpuTensor)
				const arrays = await readModelOutputs(outputs, 1)
				const vector = arrays?.[0] ? l2Normalise(arrays[0]) : null
				return vector ? { vector, elapsedMs: performance.now() - started, modelId: this.modelId } : null
			} finally {
				if (gpuTensor !== inputTensor) gpuTensor.delete?.()
				inputTensor.delete?.()
			}
		},
		close() {
			model.delete?.()
		}
	}
}
