import { packFaces } from './face-transfer.js'
import { applyLighting } from './camera-lighting.js'

export const runFaceWorker = load => {
	let predict
	self.onmessage = async ({data}) => {
		const { frame, id } = data
		try {
			if (data.init) {
				if (!new OffscreenCanvas(1, 1).getContext('2d') || typeof VideoFrame !== 'function') throw new Error('Worker video unavailable')
				predict = await load(null, data.options, undefined, data.flip, data.taskURL)
				self.postMessage({id, ready:true})
			} else if (frame) {
				if (data.lighting) applyLighting(data.lighting)
				frame.currentTime = data.mediaTime
				const people = await predict(data.time, frame)
				const result = packFaces(predict.lastMetrics.didRun ? people : [], data.buffer)
				self.postMessage({id, ...result, metrics:predict.lastMetrics}, [result.mesh.buffer])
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
