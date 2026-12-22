import { unpackFaces } from './face-transfer.js'
import { lighting } from './camera-lighting.js'

const DEFAULT_TIMEOUTS = Object.freeze({
	init: 30000,
	warmup: 15000,
	frame: 4000,
	maxFrameTimeouts: 2
})

export const createWorkerPredictor = async (createWorker, video, options, progress, flip, config = {}) => {
	const timeouts = { ...DEFAULT_TIMEOUTS, ...config.timeouts }
	const resolveTaskURL = config.taskURL
	const createFrame = config.createFrame ?? (source => new VideoFrame(source))
	const worker = createWorker()
	let serial = 0
	let failed = false
	let warmingUp = true
	let consecutiveTimeouts = 0
	let drainingId = null
	let drainTimer = null
	const pending = new Map()
	const clearDrain = () => {
		if (drainTimer) clearTimeout(drainTimer)
		drainTimer = null
		drainingId = null
	}
	const stop = error => {
		failed = true
		clearDrain()
		worker.terminate()
		for (const job of pending.values()) job.reject(error)
		pending.clear()
	}
	const lastMetrics = {worker:true}
	let previous = []
	let buffer
	let previousLighting
	worker.onerror = event => stop(new Error(event.message || 'Face worker failed'))
	worker.onmessageerror = () => stop(new Error('Unreadable face worker response'))
	worker.onmessage = ({data}) => {
		if (data.id === drainingId) {
			clearDrain()
			consecutiveTimeouts = 0
			if (data.mesh?.buffer) buffer = data.mesh.buffer
			if (!data.error && data.metrics?.didRun) {
				Object.assign(lastMetrics, data.metrics, { throttled: false })
				previous = unpackFaces(data)
			}
			return
		}
		const job = pending.get(data.id)
		if (!job) return
		pending.delete(data.id)
		consecutiveTimeouts = 0
		if (data.error) job.reject(new Error(data.error))
		else job.resolve(data)
	}
	const send = (message, transfer = []) => new Promise((resolve, reject) => {
		const id = ++serial
		const isFrame = Boolean(message.frame)
		// MediaPipe compiles shaders on the first real video frame.
		const timeout = message.init ? timeouts.init : warmingUp || message.options ? timeouts.warmup : timeouts.frame
		const timer = setTimeout(() => {
			const error = new Error('Face worker timeout')
			if (!isFrame || ++consecutiveTimeouts >= timeouts.maxFrameTimeouts) {
				stop(error)
				return
			}
			// Transient CPU/GPU spike: reject this frame without killing the worker,
			// and wait for the in-flight frame to drain before sending another.
			pending.delete(id)
			drainingId = id
			drainTimer = setTimeout(() => stop(new Error('Face worker stalled')), timeouts.frame)
			reject(error)
		}, timeout)
		const settle = callback => value => { clearTimeout(timer); callback(value) }
		pending.set(id, {resolve:settle(resolve), reject:settle(reject)})
		try { worker.postMessage({...message, id}, transfer) }
		catch (error) { message.frame?.close(); stop(error) }
	})
	try {
		progress?.(.5, 'Loading face tracker')
		await send({init:true, options, flip, taskURL:resolveTaskURL})
	} catch (error) {
		stop(error)
		throw error
	}
	if (config.label) console.info('Face tracking worker ready', config.label)
	const predict = async time => {
		lastMetrics.didRun = false
		lastMetrics.throttled = false
		if (failed) throw new Error('Face worker unavailable')
		if (drainingId !== null) {
			lastMetrics.throttled = true
			return previous
		}
		if (video.readyState < 2 || !video.videoWidth) return previous
		const frame = createFrame(video)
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
