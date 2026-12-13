// Run after pnpm run build:web:parcel with Chrome and ffmpeg installed.
// pnpm exec node actions/profile-face-video.mjs auto mediapipe
// Use --faces=2 or --faces=4 for a tiled recording of the same speaker.
// Add --labels to time instrument drawing, and --headroom to keep labels in view.
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = resolve(process.env.PHOTOSYNTH_BUILD_DIR || 'releases/web')
const args = process.argv.slice(2)
const models = args.filter(arg => !arg.startsWith('--'))
// --stall holds animation callbacks for a second at a time while the video plays.
const stall = args.includes('--stall')
const measureLabels = args.includes('--labels')
const faces = Number(args.find(arg => arg.startsWith('--faces='))?.split('=')[1] ?? 1)
if (![1,2,4].includes(faces)) throw new Error('Expected --faces=1, 2 or 4')
const videoFilter = faces === 2 ? 'scale=640:480,crop=320:480,split[a][b];[a][b]hstack'
	: faces === 4 ? 'scale=320:240,split[a][b];[a][b]hstack,split[c][d];[c][d]vstack'
	: args.includes('--headroom') ? 'scale=416:312,pad=640:480:112:152' : 'scale=640:480'
const origin = 'https://photosynth.test'
const types = {
	'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json',
	'.wasm':'application/wasm', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.wav':'audio/wav'
}

const serveBuild = async route => {
	const url = new URL(route.request().url())
	const file = resolve(root, '.' + decodeURIComponent(url.pathname))
	if (url.origin !== origin || !file.startsWith(root + sep)) return route.abort()
	try {
		let body = await readFile(file)
		// Instrument only the in-memory benchmark response. Ignore the initial
		// queueing call so each label is counted once when the batch is painted.
		if (measureLabels && /source\.[\w-]+\.js$/.test(file)) {
			body = body.toString().replace(/drawInstrument\(([^)]*)\)\{(?=[^{}]*this\.queueFrameCommand)/, `
				drawInstrument(...args) {
					if (!this.renderingBatch) return this.profiledInstrument(...args)
					const start = performance.now()
					this.profiledInstrument(...args)
					window.labelTimings.push(performance.now() - start)
				}
				profiledInstrument($1){`)
		}
		return route.fulfill({ body, contentType:types[extname(file)] || 'application/octet-stream' })
	} catch {
		return route.abort()
	}
}

const profile = async (browser, model) => {
	const page = await browser.newPage({
		permissions:['camera'], serviceWorkers:'block', viewport:{ width:1366, height:768 }
	})
	try {
		await page.route('**/*', serveBuild)
		if (measureLabels) await page.addInitScript(() => { window.labelTimings = [] })
		const errors = []
		page.on('pageerror', error => errors.push(error.message))
		page.on('console', message => {
			if (/Face tracking/.test(message.text())) console.log(message.text())
			if (/Face prediction failed|Frame update failed/.test(message.text())) errors.push(message.text())
		})
		await page.goto(origin + '/app.html?faceModel=' + encodeURIComponent(model) + '&players=' + faces, { waitUntil:'domcontentloaded' })
		if (faces > 1) {
			const mode = faces === 2 ? 'duet' : 'quartet'
			await page.locator('html.player-selection').waitFor({state:'attached'})
			await page.locator('#button-' + mode).evaluate(input => input.click())
			await page.locator('html.' + mode).waitFor({state:'attached'})
		}
		await page.locator('label[for=button-start]').click()
		await page.waitForFunction(() => document.documentElement.classList.contains('loaded'), null, { timeout:90000 })
		await page.waitForFunction(() => window.photosynthProfiler?.getSummary().metadata.activePlayers > 0)
		await page.waitForTimeout(4000)
		const report = await page.evaluate(async stall => {
			const raf = window.requestAnimationFrame
			const requestVideoFrame = HTMLVideoElement.prototype.requestVideoFrameCallback
			const start = performance.now()
			if (stall) {
				// Test only. Starve display and video callbacks together, leaving timers live.
				window.requestAnimationFrame = callback => setTimeout(() => raf.call(window, callback), 1000)
				if (requestVideoFrame) HTMLVideoElement.prototype.requestVideoFrameCallback = function(callback) {
					return setTimeout(() => requestVideoFrame.call(this, callback), 1000)
				}
			}
			const profiler = window.photosynthProfiler
			const before = profiler.getSummary().metadata.audioUnderruns
			profiler.reset()
			const labels = window.labelTimings
			if (labels) labels.length = 0
			// One metadata update per completed prediction, independent of display FPS.
			const tracking = [], trips = []
			const update = profiler.updateMetadata
			profiler.updateMetadata = patch => {
				if (Number.isFinite(patch?.trackingLatencyMs)) tracking.push(patch.trackingLatencyMs)
				if (Number.isFinite(patch?.trackingRoundTripMs)) trips.push(patch.trackingRoundTripMs)
				update(patch)
			}
			const timeout = setTimeout(() => profiler.stopCapture(), 20000)
			const { capture, summary } = await profiler.startCapture(12000)
			clearTimeout(timeout)
			profiler.updateMetadata = update
			if (stall) {
				window.requestAnimationFrame = raf
				if (requestVideoFrame) HTMLVideoElement.prototype.requestVideoFrameCallback = requestVideoFrame
			}
			const { samples, durationMs } = capture
			tracking.sort((a, b) => a - b)
			trips.sort((a, b) => a - b)
			const sorted = samples.map(frame => frame.dt).sort((a, b) => a - b)
			const average = key => +(samples.reduce((sum, frame) => sum + frame[key], 0) / samples.length).toFixed(2)
			return {
				recovery:stall ? window.photosynthFrameStalls.stalls.filter(sample => sample.at > start).map(
					({gapMs,controlTicks,maxTimerLagMs}) => [Math.round(gapMs),controlTicks,Math.round(maxTimerLagMs)]
				) : undefined,
				labels:labels?.length ? {
					count:labels.length,
					meanMs:labels.reduce((sum, ms) => sum + ms, 0) / labels.length,
					maxMs:Math.max(...labels)
				} : undefined,
				frames:samples.length, durationMs, fps:+(1000 * samples.length / durationMs).toFixed(1),
				predictionsPerSecond:+(1000 * tracking.length / durationMs).toFixed(1),
				trackingP95Ms:tracking[Math.floor(tracking.length * .95)],
				workerP95Ms:trips[Math.floor(trips.length * .95)],
				p99Ms:sorted[Math.floor(sorted.length * .99)], maxMs:sorted.at(-1),
				p95Ms:sorted[Math.floor(sorted.length * .95)], over50ms:sorted.filter(ms => ms > 50).length,
				workMs:average('work'), overlayMs:average('ovl'), renderMs:average('ren'),
				audioUnderrunsDuringCapture:before == null ? null : summary.metadata.audioUnderruns - before,
				longTasks:summary.longTasks, metadata:summary.metadata
			}
		}, stall)
		console.log(JSON.stringify({ model, faces, ...report }))
		if (stall && (report.fps > 2 || !report.recovery.some(row => row[1] > 0) || report.predictionsPerSecond <= 2)) {
			throw new Error('Expected tracking to continue independently during simulated display stalls')
		}
		if (errors.length) throw new Error(errors[0])
		if (measureLabels && !report.labels) throw new Error('No instrument draws recorded. Check subtitles and the benchmark instrumentation.')
		if (!report.frames || report.metadata.activePlayers < faces) throw new Error('Missing face at capture end')
		if (!report.predictionsPerSecond) throw new Error('No completed tracking measurements. Rebuild the web app.')
	} finally {
		await page.close()
	}
}

await readFile(join(root, 'app.html'))
const temp = await mkdtemp(join(tmpdir(), 'photosynth-video-'))
const video = join(temp, 'camera.y4m')
let browser
try {
	execFileSync('ffmpeg', ['-loglevel', 'error', '-i', 'tests/data/matt evans - rockstar.mp4',
		'-t', '30', '-vf', videoFilter, '-pix_fmt', 'yuv420p', video])
	browser = await chromium.launch({
		channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome',
		args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
			'--use-file-for-fake-video-capture=' + video, '--autoplay-policy=no-user-gesture-required']
	})
	for (const model of models.length ? models : ['auto']) await profile(browser, model)
} finally {
	await browser?.close()
	await rm(temp, { recursive:true, force:true })
}
