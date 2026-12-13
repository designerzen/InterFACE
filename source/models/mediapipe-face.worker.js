import { runFaceWorker } from './face-worker-runtime.js'
import { loadFaceLandmarksModel } from './face-landmarks.js'
runFaceWorker(loadFaceLandmarksModel)
