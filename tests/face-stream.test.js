import { jest } from '@jest/globals'
import { createFrameStream, epochNow } from '../source/models/face-stream.js'
import { packFaces } from '../source/models/face-transfer.js'
import { createWorkerPredictor } from '../source/models/face-worker-bridge.js'

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

const createCamera = () => {
	const waiting = [], frames = []
	let ended = false
	return {
		cancel: jest.fn(async () => {}),
		push(timestamp, extra) {
			const frame = { timestamp, close: jest.fn(), ...extra }
			waiting.length ? waiting.shift()({ value: frame }) : frames.push(frame)
			return frame
		},
		end() { ended = true; waiting.shift()?.({ done: true }) },
		getReader() {
			return {
				read: () => frames.length ? Promise.resolve({ value: frames.shift() }) : ended ? Promise.resolve({ done: true }) : new Promise(resolve => waiting.push(resolve)),
				cancel: this.cancel,
			}
		}
	}
}

describe('worker frame stream', () => {
	let time, camera, sent, jobs, recycled, stream
	const start = options => {
		stream = createFrameStream({
			id: 1, readable: camera, mediaTime: 10, now: () => time, recycle: message => recycled.push(message.n),
			send: message => sent.push(message),
			track: frame => new Promise((resolve, reject) => jobs.push({ frame, reject, done: n => resolve({ message: { stream: 1, n }, transfer: [] }) })),
			...options
		})
	}
	beforeEach(() => { jest.useFakeTimers(); time = 0; camera = createCamera(); sent = []; jobs = []; recycled = [] })
	afterEach(() => { stream.stop(); jest.useRealTimers() })

	test('tracks the newest frame and closes every one', async () => {
		start()
		const a = camera.push(1e6), b = camera.push(1.03e6)
		await flush()
		const c = camera.push(1.06e6)
		await flush()
		expect(jobs).toHaveLength(1)
		expect(a.close).toHaveBeenCalledTimes(jobs[0].frame === a ? 0 : 1)
		jobs[0].done(1)
		await flush()
		expect(jobs[1].frame).toBe(c)
		expect(c.currentTime).toBeCloseTo(10.06)
		jobs[1].done(2)
		await flush()
		for (const frame of [a, b, c]) expect(frame.close).toHaveBeenCalledTimes(1)
	})

	test('a busy page gets only the newest result, and none that went stale', async () => {
		start()
		for (let n = 1; n <= 3; n++) {
			time = n * 33
			camera.push(n * 33000)
			await flush()
			jobs.at(-1).done(n)
			await flush()
		}
		expect(sent.map(message => message.n)).toEqual([1])
		expect(recycled).toEqual([2])
		stream.read()
		expect(sent.map(message => message.n)).toEqual([1, 3])
		time = 200
		camera.push(200000)
		await flush()
		jobs.at(-1).done(4)
		await flush()
		time = 500
		stream.read()
		expect(sent).toHaveLength(2)
		expect(recycled).toEqual([2, 4])
	})

	test('stops working when nobody reads the results, then carries on', async () => {
		start()
		camera.push(1)
		await flush()
		jobs[0].done(1)
		await flush()
		time = 1001
		camera.push(2)
		await flush()
		expect(jobs).toHaveLength(1)
		stream.read()
		await flush()
		expect(jobs).toHaveLength(2)
	})

	test('an early frame waits for its turn', async () => {
		start({ interval: 50 })
		camera.push(1)
		await flush()
		jobs[0].done(1)
		await flush()
		time = 33
		const early = camera.push(2)
		await flush()
		expect(jobs).toHaveLength(1)
		time = 50
		jest.advanceTimersByTime(17)
		await flush()
		expect(jobs[1].frame).toBe(early)
	})

	test('reports failures, a lost camera and sideways frames', async () => {
		start()
		camera.push(1)
		await flush()
		jobs[0].reject(new Error('device lost'))
		await flush()
		expect(sent[0]).toMatchObject({ stream: 1, error: 'device lost' })
		const sideways = camera.push(2, { rotation: 90 })
		await flush()
		expect(sideways.close).toHaveBeenCalledTimes(1)
		expect(sent.at(-1)).toEqual({ stream: 1, ended: true })
		expect(camera.cancel).toHaveBeenCalled()
	})
})

describe('page side of the stream', () => {
	const setup = async () => {
		const posted = []
		const worker = {
			terminate: jest.fn(),
			postMessage: jest.fn(message => {
				posted.push(message)
				if (message.init) Promise.resolve().then(() => worker.onmessage({ data: { id: message.id, ready: true } }))
				if (message.frame) Promise.resolve().then(() => reply({ id: message.id }, .1))
			})
		}
		const reply = (address, x, extra) => worker.onmessage({ data: {
			...address, ...packFaces([{ keypoints: [{ x, y: 0, z: 0 }], time: x }]), metrics: { didRun: true }, elapsedMs: 5, postedAt: epochNow(), ...extra
		} })
		const video = { readyState: 2, videoWidth: 640, currentTime: 3 }
		const state = { track: {} }
		const predict = await createWorkerPredictor(() => worker, video, {}, undefined, true, {
			createFrame: () => ({ close() {} }), getTrack: () => state.track, openStream: jest.fn(() => ({ readable: true })),
			timeouts: { stream: 100, streamRetry: 1000 }
		})
		await predict(1)
		return { worker, posted, reply, state, predict }
	}
	const x = people => people[0].keypoints[0].x

	test('streams after the first frame and returns each result once it arrives', async () => {
		const { posted, reply, predict } = await setup()
		expect(predict.streaming).toBe(false)
		const pending = predict(2)
		expect(predict.streaming).toBe(true)
		expect(posted.at(-1)).toMatchObject({ stream: 1, mediaTime: 3, readable: { readable: true } })
		reply({ stream: 1 }, .5)
		expect(x(await pending)).toBeCloseTo(.5)
		expect(posted.at(-1)).toMatchObject({ stream: 1, read: true, buffer: expect.any(ArrayBuffer) })
		// One that beats the next request is kept for it, unread until then
		const count = posted.length
		reply({ stream: 1 }, .6)
		expect(posted).toHaveLength(count)
		expect(x(await predict(3))).toBeCloseTo(.6)
		predict.setTrackingInterval(100)
		expect(posted.at(-1)).toEqual({ stream: 1, interval: 100 })
	})

	test('skips at most one stale result', async () => {
		const { reply, predict } = await setup()
		const pending = predict(2)
		reply({ stream: 1 }, .5, { postedAt: epochNow() - 500 })
		reply({ stream: 1 }, .7, { postedAt: epochNow() - 500 })
		expect(x(await pending)).toBeCloseTo(.7)
	})

	test('a quiet camera goes back to single frames without failing', async () => {
		const { worker, posted, predict } = await setup()
		expect(x(await predict(2))).toBeCloseTo(.1)
		expect(predict.streaming).toBe(false)
		expect(posted.at(-1)).toEqual({ stream: 1, stop: true })
		await predict(3)
		expect(posted.at(-1).frame).toBeDefined()
		expect(worker.terminate).not.toHaveBeenCalled()
	})

	test('a new camera restarts the stream, and an unusable one is not retried', async () => {
		const { worker, posted, reply, state, predict } = await setup()
		let pending = predict(2)
		reply({ stream: 1 }, .5)
		await pending
		state.track = {}
		pending = predict(3)
		expect(posted.at(-1)).toMatchObject({ stream: 2, mediaTime: 3 })
		worker.onmessage({ data: { stream: 2, ended: true } })
		await pending
		await predict(4)
		expect(predict.streaming).toBe(false)
	})

	test('worker errors reject the request so the fallback can count them', async () => {
		const { worker, predict } = await setup()
		const pending = predict(2)
		worker.onmessage({ data: { stream: 1, error: 'device lost', postedAt: epochNow() } })
		await expect(pending).rejects.toThrow('device lost')
		expect(predict.streaming).toBe(true)
	})
})
