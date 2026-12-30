import { HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision'
import { resolveVisionTasksFileset } from './tasks-vision-files.js'
import { measureMovement } from './movement-signals.js'

let detector, kind, crop, canvas, context
let timestamp = -Infinity
async function open({type, modelAssetPath, wasm, count, region, delegate}) {
	kind = type
	const files = await resolveVisionTasksFileset(wasm)
	const hand = kind === 'hands'
	const Model = hand ? HandLandmarker : PoseLandmarker
	if (hand && region !== 'full') {
		// Crop directly from the camera frame before any preview downsampling.
		crop = {x:({left:.5,centre:.25,right:0})[region],y:.25,size:.5}
		canvas = new OffscreenCanvas(1,1)
		context = canvas.getContext('2d',{alpha:false})
	}
	detector = await Model.createFromOptions(files,{
		baseOptions:{modelAssetPath,delegate}, runningMode:'VIDEO',
		...(hand ? {numHands:count} : {numPoses:count,outputSegmentationMasks:false})
	})
	self.postMessage({ready:true,delegate})
}

self.onmessage = async ({data}) => {
	const {frame,time} = data
	try {
		if (!frame) return await open(data)
		const width = frame.displayWidth || frame.width, height = frame.displayHeight || frame.height
		if (crop) {
			const w = Math.round(width*crop.size), h = Math.round(height*crop.size)
			if (canvas.width!==w || canvas.height!==h) { canvas.width=w; canvas.height=h }
			context.drawImage(frame,width*crop.x,height*crop.y,w,h,0,0,w,h)
		}
		timestamp = Math.max(timestamp+.001,time)
		const result = detector.detectForVideo(canvas ?? frame,timestamp)
		const samples = []
		for (const [i,points] of result.landmarks.entries()) {
			const sample = measureMovement(kind,points,width,height,crop)
			if (!sample) continue
			if (kind==='hands') {
				sample.side = result.handedness[i][0]?.categoryName?.toLowerCase()
			} else {
				sample.wrists = [points[15],points[16]].filter(p=>p.visibility>=.55).map(p=>({x:1-p.x,y:p.y}))
			}
			samples.push(sample)
		}
		self.postMessage({samples,time})
	} catch (error) {
		self.postMessage({error:String(error.message ?? error)})
	} finally {
		frame?.close()
	}
}
