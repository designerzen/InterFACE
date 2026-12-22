import { jest } from '@jest/globals'
import { packFaces } from '../source/models/face-transfer.js'
import { createWorkerPredictor } from '../source/models/face-worker-bridge.js'

const makeFakeWorker = () => {
	const messages = []
	const worker = {
		messages,
		terminated: false,
		onerror: null,
		onmessageerror: null,
		onmessage: null,
		postMessage: jest.fn((data, transfer) => {
			messages.push({ data, transfer })
			if (data.init) {
				Promise.resolve().then(() => worker.onmessage?.({ data: { id: data.id, ready: true } }))
			}
		}),
		terminate: jest.fn(() => { worker.terminated = true })
	}
	return worker
}

const makeVideo = () => ({ readyState: 2, videoWidth: 640, currentTime: 1 })
const makeFrame = () => ({ close: jest.fn() })
const replyWithFace = (worker, id, x, buffer) => {
	const packet = packFaces([{ keypoints: [{ x, y: .5, z: 0 }], time: x }], buffer)
	worker.onmessage({ data: { id, ...packet, metrics: { didRun: true, inferenceMs: 5, faceCalcMs: 1 } } })
	return packet.mesh.buffer
}

describe('camera-predictor worker spike resilience', () => {
	beforeEach(() => jest.useFakeTimers())
	afterEach(() => jest.useRealTimers())

	test('recovers from a transient frame timeout without terminating the worker', async () => {
		const worker = makeFakeWorker()
		const video = makeVideo()
		const predict = await createWorkerPredictor(
			() => worker,
			video,
			{ numFaces: 1 },
			undefined,
			true,
			{
				taskURL: 'https://example.test/face_landmarker.task',
				createFrame: makeFrame,
				timeouts: { init: 500, warmup: 50, frame: 50, maxFrameTimeouts: 2 }
			}
		)

		// First frame completes normally (ends warmup and seeds recycled buffer)
		const p1 = predict(1)
		const msg1 = worker.messages.at(-1).data
		const seededBuffer = replyWithFace(worker, msg1.id, .25)
		await expect(p1).resolves.toHaveLength(1)

		// Second frame stalls past the frame timeout (transient CPU spike)
		video.currentTime = 2
		const p2 = predict(2)
		const msg2 = worker.messages.at(-1)
		expect(msg2.data.buffer).toBe(seededBuffer)
		jest.advanceTimersByTime(50)
		await expect(p2).rejects.toThrow('Face worker timeout')
		expect(worker.terminated).toBe(false)

		// While the timed-out frame is draining, new calls return cached faces without piling on
		const postCount = worker.postMessage.mock.calls.length
		const throttled = await predict(3)
		expect(throttled[0].keypoints[0].x).toBeCloseTo(.25)
		expect(predict.lastMetrics.throttled).toBe(true)
		expect(worker.postMessage).toHaveBeenCalledTimes(postCount)

		// Late response arrives: buffer is reclaimed and tracking resumes normally
		const recoveredBuffer = replyWithFace(worker, msg2.data.id, .6, msg2.data.buffer)
		expect(predict.lastMetrics.throttled).toBe(false)

		video.currentTime = 4
		const p4 = predict(4)
		const msg4 = worker.messages.at(-1)
		expect(msg4.data.buffer).toBe(recoveredBuffer)
		replyWithFace(worker, msg4.data.id, .8, msg4.data.buffer)
		const result = await p4
		expect(result[0].keypoints[0].x).toBeCloseTo(.8)
		expect(worker.terminated).toBe(false)
	})

	test('terminates the worker if a draining frame never returns', async () => {
		const worker = makeFakeWorker()
		const video = makeVideo()
		const predict = await createWorkerPredictor(
			() => worker,
			video,
			{ numFaces: 1 },
			undefined,
			true,
			{
				taskURL: 'https://example.test/face_landmarker.task',
				createFrame: makeFrame,
				timeouts: { init: 500, warmup: 50, frame: 50, maxFrameTimeouts: 2 }
			}
		)

		const p1 = predict(1)
		jest.advanceTimersByTime(50)
		await expect(p1).rejects.toThrow('Face worker timeout')
		expect(worker.terminated).toBe(false)

		// Drain deadline expires with no late response -> worker is terminated
		jest.advanceTimersByTime(50)
		expect(worker.terminated).toBe(true)
		await expect(predict(2)).rejects.toThrow('Face worker unavailable')
	})
})
