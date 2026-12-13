import { watchCamera } from '../source/models/camera-frames.js'
import { runFaceWorker } from '../source/models/face-worker-runtime.js'
import { lighting, applyLighting, presets } from '../source/models/camera-lighting.js'

test('camera callbacks coalesce while inference is busy and handle stream replacements', () => {
	let callback
	const video = { requestVideoFrameCallback:fn => { callback = fn } }
	const ready = watchCamera(video)
	expect(ready()).toBe(true)
	expect(ready()).toBe(false)
	callback()
	callback()
	callback()
	expect(ready()).toBe(true)
	expect(ready()).toBe(false)
	video.srcObject = {}
	expect(ready()).toBe(true)
	expect(watchCamera({})()).toBe(true)
})

test('a stalled callback cannot permanently stop predictions', () => {
	const clock = jest.spyOn(performance, 'now').mockReturnValue(0)
	try {
		const ready = watchCamera({requestVideoFrameCallback:jest.fn()})
		expect(ready()).toBe(true)
		clock.mockReturnValue(260)
		expect(ready()).toBe(true)
	} finally { clock.mockRestore() }
})

test('worker closes transferred frames on success and failure, and applies local lighting', async () => {
	const saved = {onmessage:self.onmessage, postMessage:self.postMessage, VideoFrame:self.VideoFrame, OffscreenCanvas:self.OffscreenCanvas}
	const predict = jest.fn(async () => [{keypoints:[{x:1,y:2,z:3}]}])
	predict.setOptions = jest.fn()
	predict.lastMetrics = {didRun:true}
	const load = jest.fn(async () => predict)
	try {
		self.VideoFrame = class {}
		self.OffscreenCanvas = class { getContext() { return {} } }
		self.postMessage = jest.fn()
		runFaceWorker(load)
		await self.onmessage({data:{id:1, init:true, options:{}, taskURL:'face.task'}})
		expect(load).toHaveBeenCalledWith(null, {}, undefined, undefined, 'face.task')
		const frame = {close:jest.fn()}
		await self.onmessage({data:{id:2, frame, time:100, mediaTime:1, lighting:presets.dim}})
		expect(frame.close).toHaveBeenCalledTimes(1)
		expect(lighting).toEqual(presets.dim)
		const [result, transfer] = self.postMessage.mock.calls.at(-1)
		expect(result).toMatchObject({id:2, faces:[{count:1}], metrics:{didRun:true}})
		expect(transfer).toEqual([result.mesh.buffer])
		await self.onmessage({data:{id:3, options:{numFaces:2}}})
		expect(predict.setOptions).toHaveBeenCalledWith({numFaces:2})
		predict.mockRejectedValueOnce(new Error('device lost'))
		await self.onmessage({data:{id:4, frame, mediaTime:2}})
		expect(frame.close).toHaveBeenCalledTimes(2)
		expect(self.postMessage).toHaveBeenLastCalledWith({id:4, error:'device lost'})
	} finally {
		Object.assign(self, saved)
		applyLighting(presets.neutral)
	}
})
