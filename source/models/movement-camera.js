import handURL from 'url:./tasks/hand_landmarker.task'
// MediaPipe Pose Landmarker Lite, float16 v1
// https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
import poseURL from 'url:./tasks/pose_landmarker_lite.task'

// One shared camera, independent deadlines. Never queue a frame behind another
// inference or make a musical attack wait for a slower body or face result.
export function createMovementCamera(video, {receive, status, quality, playing, triggers, metrics}) {
	const lanes = new Map()
	let callback, lastTime = -1
	let ignoreBefore = -Infinity
	let stream, unsupported
	const videoCallback = typeof video.requestVideoFrameCallback==='function'

	// A single one-frame reader serves both workers, including while the
	// display is busy. Fall back to the upright video element on mobile.
	function stopStream() {
		stream?.reader.cancel().catch(()=>{})
		stream = null
	}
	async function pump(source) {
		try {
			while (stream===source) {
				const {value:frame,done} = await source.reader.read()
				if (done) break
				try {
					if (stream!==source || frame.rotation) break
					source.last = performance.now()
					if (playing() && !video.paused) submit(source.last,frame)
				} finally { frame.close() }
			}
		} catch { /* The camera changed or this track cannot be read. */ }
		if (stream===source) {
			unsupported = source.track
			stopStream()
		}
	}
	function checkStream() {
		if (!lanes.size || typeof MediaStreamTrackProcessor!=='function') return
		const track = video.srcObject?.getVideoTracks?.()[0]
		if (stream && stream.track!==track) stopStream()
		if (!track || track.readyState!=='live' || track===unsupported || video.paused || !playing()) return
		if (stream) {
			if (performance.now()-stream.last>1500) {
				unsupported = track
				stopStream()
			}
			return
		}
		try {
			const reader = new MediaStreamTrackProcessor({track,maxBufferSize:1}).readable.getReader()
			stream = {track,reader,last:performance.now()}
			void pump(stream)
		} catch { unsupported = track }
	}
	function close(type) {
		const lane = lanes.get(type)
		if (!lane) return
		lanes.delete(type)
		metrics(type,null)
		clearTimeout(lane.timer)
		clearTimeout(lane.delay)
		lane.waiting?.close()
		lane.worker?.terminate()
		if (!lanes.size) stopStream()
		if (!lanes.size && callback!=null) {
			if (videoCallback) video.cancelVideoFrameCallback(callback)
			else cancelAnimationFrame(callback)
			callback = null
			lastTime = -1
		}
	}
	function schedule() {
		if (callback==null && lanes.size)
			callback = videoCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
	}
	function tick(now,metadata) {
		callback = null
		schedule()
		const time = metadata?.mediaTime ?? video.currentTime
		if (stream || time===lastTime || video.readyState<2 || !playing()) return
		lastTime = time
		submit(now)
	}
	function submit(now,source) {
		for (const [type,lane] of lanes) {
			if (lane.busy || now<lane.due-3) continue
			const level = quality()
			const primary = triggers(type)
			const rate = type==='body' ? (primary ? [20,18,15] : [12,10,6]) : (primary ? [60,45,30] : [30,24,15])
			const interval = 1000/rate[level]
			lane.due = Math.max(now,lane.due)+interval
			lane.busy = true
			lane.timer = setTimeout(lane.fail, lane.warm ? 3000 : 20000)
			const send = frame => {
				if (lanes.get(type)!==lane) return frame.close()
				try { lane.worker.postMessage({frame,time:now},[frame]) }
				catch { frame.close(); lane.fail() }
			}
			const dispatch = frame => {
				if (lanes.get(type)!==lane) return frame.close()
				// Offset lower-priority pose work from the camera boundary.
				// A body note trigger always goes straight through.
				if (type!=='body' || primary) return send(frame)
				lane.waiting = frame
				lane.delay = setTimeout(()=>{
					lane.waiting = null
					send(frame)
				},8)
			}
			try {
				if (source) dispatch(source.clone())
				else if (typeof VideoFrame==='function') dispatch(new VideoFrame(video))
				else createImageBitmap(video).then(dispatch,lane.fail)
			} catch { lane.fail() }
		}
	}
	function start(type,count,region,delegate='GPU') {
		close(type)
		if (!count) return
		const lane = {busy:true,due:0}
		lanes.set(type,lane)
		lane.fail = () => {
			if (lanes.get(type)!==lane) return
			close(type)
			receive(type,[],performance.now(),true)
			if (delegate==='GPU') start(type,count,region,'CPU')
			else status(type,(type==='hands'?'Hand':'Body')+' tracking unavailable. Switch on to retry.',true)
		}
		status(type,'Starting '+delegate+'…')
		try {
			const worker = lane.worker = new Worker(new URL('./movement.worker.js',import.meta.url))
			lane.timer = setTimeout(lane.fail,30000)
			worker.onerror = worker.onmessageerror = lane.fail
			worker.onmessage = ({data}) => {
				if (lanes.get(type)!==lane) return
				clearTimeout(lane.timer)
				if (data.error) { console.warn(type,data.error); return lane.fail() }
				lane.busy = false
				const now = performance.now()
				if (data.ready) {
					lane.due = now+(type==='body' ? 16 : 0)
					status(type,(type==='hands'?'Hands':'Body')+' ready · '+delegate)
					return
				}
				lane.warm = true
				metrics(type,now-data.time)
				if (!playing() || data.time<ignoreBefore || now-data.time>150) return
				receive(type,data.samples,data.time)
			}
			worker.postMessage({type,count,region,delegate,
				wasm:new URL('./@mediapipe/tasks-vision/wasm',document.baseURI).href,
				modelAssetPath:new URL(type==='hands'?handURL:poseURL,document.baseURI).href})
			schedule()
		} catch { lane.fail() }
	}
	return {
		start,close,checkStream,
		invalidate(){ ignoreBefore = performance.now(); lastTime = -1; stopStream() },
		dispose(){ for (const type of lanes.keys()) close(type) }
	}
}
