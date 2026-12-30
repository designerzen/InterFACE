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

import { drawAlignedFaceCrop } from '../people/face-embedder.js'
export { drawAlignedFaceCrop, getAlignedFaceCrop, createLiteRtFaceEmbedder } from '../people/face-embedder.js'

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
