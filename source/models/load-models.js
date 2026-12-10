export const loadMLModels = async (types=[], loadProgress=()=>{} ) => {
	
	const dictionary = {}
	const models = types.map( async (type, i) => {
		loadProgress(i / types.length, type)
		switch (type)
		{		
			// TODO:
			// case "body":
				// const {loadBodyModel} = await import('./body-tracking.js')
				// return loadBodyModel
			
			// Hands only
			case "hands":
				const {loadHandTrackingModel} = await import('./hand-tracking.js')
				dictionary[type] = loadHandTrackingModel
				return loadHandTrackingModel

			// Face Landmarks on LiteRT/WebGPU, registered as "face" so callers need
			// no special case; falls back to MediaPipe if it cannot start
			case "face-gpu":
				const loadMediaPipeFace = async args => {
					const faceLandmarker = await import('./face-landmarks.js')
					return faceLandmarker.loadFaceLandmarksModel(...args)
				}
				const loadFaceWithFallback = async (...args) => {
					let predictor
					try {
						const faceLandmarkerGPU = await import('./face-landmarks-gpu.js')
						predictor = await faceLandmarkerGPU.loadFaceLandmarksModel(...args)
					} catch (error) {
						console.warn('GPU face tracking could not start, using MediaPipe instead', error)
						return loadMediaPipeFace(args)
					}
					// no progress callback once running: the loading screen has gone
					const [inputElement, options, , flipHorizontally] = args
					const { createFallbackPredictor } = await import('./face-runtime-fallback.js')
					return createFallbackPredictor(predictor, () => loadMediaPipeFace([inputElement, options, undefined, flipHorizontally]))
				}
				dictionary[type] = loadFaceWithFallback
				dictionary.face = loadFaceWithFallback
				return loadFaceWithFallback

			// Face Landmarks
			default:
				const faceLandmarker = await import('./face-landmarks.js')
				dictionary[type] = faceLandmarker.loadFaceLandmarksModel
				return faceLandmarker.loadFaceLandmarksModel
		}
	})

	await Promise.all( models )
	// return loaded model loaders
	return dictionary
}
