import { packFaces } from './face-transfer.js'
import { applyLighting } from './camera-lighting.js'
import { createBrightnessSampler } from './frame-brightness.js'
import { createFrameStream } from './face-stream.js'

export const runFaceWorker = load => {
	let predict
	let stream = null
	// Buffers the page has finished with
	const spares = []
	let queue = Promise.resolve()
	const sampleBrightness = createBrightnessSampler()

	// The engines reuse their buffers, so only one frame can be in them at a time.
	const runInTurn = task => {
		const run = queue.then(task)
		queue = run.catch(() => {})
		return run
	}

	const trackFrame = async (frame, time, buffer) => {
		const people = await predict(time, frame)
		const metrics = predict.lastMetrics
		const result = packFaces(metrics.didRun ? people : [], buffer)
		return {
			message: { ...result, metrics: { ...metrics }, brightness: sampleBrightness(frame) },
			transfer: [result.mesh.buffer]
		}
	}

	const recycle = message => {
		if (message?.mesh?.buffer.byteLength && spares.length < 2) spares.push(message.mesh.buffer)
	}

	const startStream = ({ stream: id, readable, mediaTime, interval }) => {
		stream?.stop()
		stream = createFrameStream({
			id, readable, mediaTime, interval, recycle,
			send: (message, transfer) => self.postMessage(message, transfer),
			track: frame => runInTurn(async () => {
				const started = performance.now()
				const { message, transfer } = await trackFrame(frame, started, spares.pop())
				if (!message.metrics.didRun) {
					recycle(message)
					return null
				}
				message.stream = id
				message.elapsedMs = performance.now() - started
				return { message, transfer }
			})
		})
	}

	self.onmessage = async ({data}) => {
		if (data.readable) return startStream(data)
		if (data.stream) {
			if (data.stream !== stream?.id) return
			if (data.lighting) applyLighting(data.lighting)
			if (data.interval !== undefined) stream.setInterval(data.interval)
			if (data.read) {
				if (data.buffer) recycle({ mesh: { buffer: data.buffer } })
				stream.read()
			}
			if (data.stop) {
				stream.stop()
				stream = null
			}
			return
		}
		const { frame, id } = data
		try {
			if (data.init) {
				if (!new OffscreenCanvas(1, 1).getContext('2d') || typeof VideoFrame !== 'function') throw new Error('Worker video unavailable')
				predict = await load(null, data.options, undefined, data.flip, data.taskURL)
				self.postMessage({id, ready:true})
			} else if (frame) {
				if (data.lighting) applyLighting(data.lighting)
				frame.currentTime = data.mediaTime
				const { message, transfer } = await runInTurn(() => trackFrame(frame, data.time, data.buffer))
				self.postMessage({id, ...message}, transfer)
			} else {
				await predict.setOptions(data.options)
				self.postMessage({id})
			}
		} catch (error) {
			self.postMessage({id, error:String(error?.message || error)})
		} finally {
			frame?.close()
		}
	}
}
