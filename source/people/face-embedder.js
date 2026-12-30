const l2Normalise = vector => {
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
	ctx.clearRect(0, 0, outSize, outSize)

	ctx.translate(outSize * 0.5, outSize * 0.5)
	ctx.rotate(-crop.angle)
	ctx.scale(scale, scale)
	ctx.translate(-crop.cx, -crop.cy)
	ctx.drawImage(source, 0, 0, srcW, srcH)
	ctx.restore()
	return crop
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
	if (inputShape.length !== 4 || inputShape[0] !== 1 || inputShape[1] !== inputShape[2] ||
		inputShape[1] < 32 || inputShape[1] > 512 || inputShape[3] !== 3) {
		model.delete?.()
		throw new Error('Expected a square RGB face embedding model.')
	}
	const inputSize = inputShape[1]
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
