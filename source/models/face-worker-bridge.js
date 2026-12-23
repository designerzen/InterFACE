import { unpackFaces } from './face-transfer.js'
import { lighting } from './camera-lighting.js'
import { epochNow } from './face-stream.js'

const DEFAULT_TIMEOUTS = Object.freeze({
	init: 30000,
	warmup: 15000,
	frame: 4000,
	maxFrameTimeouts: 2,
	stream: 1500,
	streamRetry: 10000
})
const MAX_STREAM_STALLS = 3
const STALE_RESULT_MS = 150

// Chrome can hand the camera itself to the worker, so frames no longer wait for
// the page to paint. Only the page can create the processor, not the worker.
const openCameraStream = track => new globalThis.MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable

const getCameraTrack = video => {
	if (typeof globalThis.MediaStreamTrackProcessor !== 'function' || video.paused) return null
	const track = video.srcObject?.getVideoTracks?.()[0]
	return track?.readyState === 'live' && !track.muted ? track : null
}

export const createWorkerPredictor = async (createWorker, video, options, progress, flip, config = {}) => {
	const timeouts = { ...DEFAULT_TIMEOUTS, ...config.timeouts }
	const resolveTaskURL = config.taskURL
	const createFrame = config.createFrame ?? (source => new VideoFrame(source))
	const openStream = config.openStream ?? openCameraStream
	const getTrack = config.getTrack ?? getCameraTrack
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
	let stream = null
	let streamSerial = 0
	let streamInterval = 0
	let streamStalls = 0
	let streamRetryAt = -Infinity
	let unstreamable = null
	const settleStream = (callback, value) => {
		const waiter = stream?.waiter
		if (!waiter) return
		stream.waiter = null
		clearTimeout(waiter.timer)
		waiter[callback](value)
	}
	const stopStream = () => {
		if (!stream) return
		if (!failed) worker.postMessage({ stream: stream.id, stop: true })
		settleStream('resolve', previous)
		stream = null
	}
	const stop = error => {
		failed = true
		settleStream('reject', error)
		stream = null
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
	const markRead = data => {
		const spare = data.mesh?.buffer
		worker.postMessage({ stream: data.stream, read: true, buffer: spare }, spare ? [spare] : [])
	}
	const readResult = data => {
		if (data.error) {
			markRead(data)
			throw new Error(data.error)
		}
		Object.assign(lastMetrics, data.metrics, { brightness: data.brightness, streaming: true, throttled: false })
		lastMetrics.roundTripMs = data.elapsedMs + Math.max(0, epochNow() - data.postedAt)
		previous = unpackFaces(data)
		streamStalls = 0
		markRead(data)
		return previous
	}
	const receiveStream = data => {
		if (data.stream !== stream?.id) return
		if (data.ended) {
			unstreamable = stream.track
			stopStream()
			return
		}
		// After a pause in the page, the worker has a newer result ready. Skip one
		// at most, so that a page which is always slow still gets every other one.
		if (epochNow() - data.postedAt > STALE_RESULT_MS && !stream.skipped) {
			stream.skipped = true
			markRead(data)
			return
		}
		stream.skipped = false
		if (!stream.waiter) {
			stream.ready = data
			return
		}
		try { settleStream('resolve', readResult(data)) }
		catch (error) { settleStream('reject', error) }
	}
	const nextStreamResult = () => {
		const ready = stream.ready
		stream.ready = null
		if (ready) {
			if (epochNow() - ready.postedAt <= STALE_RESULT_MS) return readResult(ready)
			markRead(ready)
		}
		return new Promise((resolve, reject) => {
			// Frames can stop for harmless reasons. Go back to asking for each one,
			// which has its own checks on the health of the worker.
			const timer = setTimeout(() => {
				streamStalls++
				streamRetryAt = performance.now() + timeouts.streamRetry
				stopStream()
			}, timeouts.stream)
			stream.waiter = { resolve, reject, timer }
		})
	}
	const startStream = track => {
		try {
			const readable = openStream(track)
			const id = ++streamSerial
			worker.postMessage({ stream: id, readable, mediaTime: video.currentTime, interval: streamInterval }, [readable])
			stream = { id, track, ready: null, waiter: null, skipped: false }
		} catch (error) {
			unstreamable = track
			console.info('Camera frames will go through the page', error?.name ?? error)
		}
	}
	const getLightingChange = () => {
		const changed = !previousLighting || Object.keys(lighting).some(key => lighting[key] !== previousLighting[key])
		return changed ? {...lighting} : undefined
	}
	worker.onmessage = ({data}) => {
		if (data.stream) {
			receiveStream(data)
			return
		}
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
		const track = getTrack(video)
		if (stream && stream.track !== track) stopStream()
		// The first frame can take seconds to compile, so it goes through the page
		if (!stream && track && track !== unstreamable && !warmingUp && streamStalls < MAX_STREAM_STALLS && performance.now() >= streamRetryAt) startStream(track)
		if (stream) {
			const snapshot = getLightingChange()
			if (snapshot) {
				worker.postMessage({ stream: stream.id, lighting: snapshot })
				previousLighting = snapshot
			}
			return nextStreamResult()
		}
		lastMetrics.streaming = false
		if (video.readyState < 2 || !video.videoWidth) return previous
		const frame = createFrame(video)
		const snapshot = getLightingChange()
		const started = performance.now()
		// Ownership leaves immediately. A rejected job cannot recycle a detached buffer.
		const scratch = buffer
		buffer = undefined
		const result = await send({frame, time, mediaTime:video.currentTime, lighting:snapshot, buffer:scratch}, scratch ? [frame, scratch] : [frame])
		warmingUp = false
		buffer = result.mesh.buffer
		if (snapshot) previousLighting = snapshot
		Object.assign(lastMetrics, result.metrics)
		lastMetrics.brightness = result.brightness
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
	// The worker paces itself while it reads the camera
	predict.setTrackingInterval = interval => {
		if (interval === streamInterval) return
		streamInterval = interval
		if (stream) worker.postMessage({ stream: stream.id, interval })
	}
	Object.defineProperty(predict, 'streaming', { get: () => stream !== null })
	predict.dispose = () => stop(new Error('Face worker closed'))
	return predict
}
