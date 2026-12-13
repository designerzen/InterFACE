import { runFaceWorker } from './face-worker-runtime.js'
import { loadFaceLandmarksModel } from './face-landmarks-gpu.js'
// The WASM loader otherwise resolves the binary relative to this worker.
self.Module = { locateFile: name => new URL('./@litertjs/' + name, self.location.href).href }
runFaceWorker(loadFaceLandmarksModel)
