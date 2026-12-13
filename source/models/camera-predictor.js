import { unpackFaces } from './face-transfer.js'
import taskURL from 'url:./tasks/face_landmarker.task'
import { lighting } from './camera-lighting.js'
import { createFallbackPredictor } from './face-runtime-fallback.js'

const workerPredictor = async (gpu, video, options, progress, flip) => {
	const worker = gpu
		? new Worker(new URL('./gpu-face.worker.js', import.meta.url))
		: new Worker(new URL('./mediapipe-face.worker.js', import.meta.url))
	let serial = 0
	let failed = false
	let warmingUp = true
	const pending = new Map()
	const stop = error => {
		failed = true
		worker.terminate()
		for (const job of pending.values()) job.reject(error)
		pending.clear()
	}
	worker.onerror = event => stop(new Error(event.message || 'Face worker failed'))
	worker.onmessageerror = () => stop(new Error('Unreadable face worker response'))
	worker.onmessage = ({data}) => {
		const job = pending.get(data.id)
		if (!job) return
		pending.delete(data.id)
		if (data.error) job.reject(new Error(data.error))
		else job.resolve(data)
	}
	const send = (message, transfer = []) => new Promise((resolve, reject) => {
		const id = ++serial
		// MediaPipe compiles shaders on the first real video frame.
		const timeout = message.init ? 30000 : warmingUp || message.options ? 15000 : 4000
		const timer = setTimeout(() => stop(new Error('Face worker timeout')), timeout)
		const settle = callback => value => { clearTimeout(timer); callback(value) }
		pending.set(id, {resolve:settle(resolve), reject:settle(reject)})
		try { worker.postMessage({...message, id}, transfer) }
		catch (error) { message.frame?.close(); stop(error) }
	})
	try {
		progress?.(.5, 'Loading face tracker')
		await send({init:true, options, flip, taskURL:new URL(taskURL, document.baseURI).href})
	} catch (error) {
		stop(error)
		throw error
	}
	console.info('Face tracking worker ready', gpu ? 'LiteRT' : 'MediaPipe')
	const lastMetrics = {worker:true}
	let previous = []
	let buffer
	let previousLighting
	const predict = async time => {
		lastMetrics.didRun = false
		if (failed) throw new Error('Face worker unavailable')
		if (video.readyState < 2 || !video.videoWidth) return previous
		const frame = new VideoFrame(video)
		const changed = !previousLighting || Object.keys(lighting).some(key => lighting[key] !== previousLighting[key])
		const snapshot = changed ? {...lighting} : undefined
		const started = performance.now()
		// Ownership leaves immediately. A rejected job cannot recycle a detached buffer.
		const scratch = buffer
		buffer = undefined
		const result = await send({frame, time, mediaTime:video.currentTime, lighting:snapshot, buffer:scratch}, scratch ? [frame, scratch] : [frame])
		warmingUp = false
		buffer = result.mesh.buffer
		if (changed) previousLighting = snapshot
		Object.assign(lastMetrics, result.metrics)
		if (lastMetrics.didRun) previous = unpackFaces(result)
		lastMetrics.roundTripMs = performance.now() - started
		return previous
	}
	predict.lastMetrics = lastMetrics
	predict.setOptions = async next => {
		Object.assign(options, next)
		await send({options})
		warmingUp = true
	}
	predict.dispose = () => stop(new Error('Face worker closed'))
	return predict
}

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
