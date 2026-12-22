import taskURL from 'url:./tasks/face_landmarker.task'
import { createFallbackPredictor } from './face-runtime-fallback.js'
import { createWorkerPredictor } from './face-worker-bridge.js'

const workerPredictor = (gpu, video, options, progress, flip) => createWorkerPredictor(
	() => gpu
		? new Worker(new URL('./gpu-face.worker.js', import.meta.url))
		: new Worker(new URL('./mediapipe-face.worker.js', import.meta.url)),
	video, options, progress, flip,
	{
		label: gpu ? 'LiteRT' : 'MediaPipe',
		taskURL: new URL(taskURL, document.baseURI).href
	}
)

export const loadCameraPredictor = async (gpu, args, loadLocal) => {
	const [video, options, progress, flip] = args
	if (typeof Worker === 'function' && typeof VideoFrame === 'function' &&
		typeof OffscreenCanvas === 'function' && video?.tagName === 'VIDEO') {
		try {
			const predict = await workerPredictor(gpu, video, options, progress, flip)
			return createFallbackPredictor(predict, () => loadLocal([video, options, undefined, flip, taskURL]))
		} catch (error) {
			console.warn('Face worker unavailable, using local tracker', error)
		}
	}
	return loadLocal([video, options, progress, flip, taskURL])
}
