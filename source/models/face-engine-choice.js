// Chooses the face tracking engine for this machine.
// 'gpu' (or 'litert', 'webgpu') asks for LiteRT on WebGPU, 'mediapipe' for
// MediaPipe, and 'auto' (the default) runs the WebGPU test below to decide.

export const GPU_FACE_MODELS = Object.freeze(['gpu', 'litert', 'webgpu'])

// Adapters that run WebGPU on the CPU: slower than MediaPipe's own CPU path
const SOFTWARE_ADAPTER = /swiftshader|llvmpipe|lavapipe|microsoft basic render/i

/**
 * WebGPU test: is there a real (hardware) GPU adapter to run face tracking on?
 * @param {GPU} gpu navigator.gpu
 * @returns {Promise<Boolean>}
 */
export const probeHardwareWebGPU = async (gpu = globalThis.navigator?.gpu) => {
	if (typeof gpu?.requestAdapter !== 'function') return false
	try {
		const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
		if (!adapter) return false
		const info = adapter.info ?? {}
		if (adapter.isFallbackAdapter || info.isFallbackAdapter) return false
		const name = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ')
		return !SOFTWARE_ADAPTER.test(name)
	} catch {
		return false
	}
}

/**
 * @param {String} faceModel the faceModel setting
 * @param {Function} probe async () => Boolean, the WebGPU test
 * @returns {Promise<'face-gpu'|'face'>} the model type for loadMLModels
 */
export const resolveFaceModelType = async (faceModel, probe = probeHardwareWebGPU) => {
	const choice = String(faceModel ?? '').trim().toLowerCase()
	if (GPU_FACE_MODELS.includes(choice)) return 'face-gpu'
	if (choice === '' || choice === 'auto') return await probe() ? 'face-gpu' : 'face'
	return 'face'
}
