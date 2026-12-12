// Run after pnpm run build:web:parcel with Chrome and ffmpeg installed.
// pnpm exec node actions/profile-face-video.mjs auto mediapipe
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = resolve(process.env.PHOTOSYNTH_BUILD_DIR || 'releases/web')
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
        if (/source\.[a-f0-9]+\.js$/.test(file)) {
            body=body.toString().replace(/(drawInstrument\([^)]*?=24\)\{.*?return;)(.*?)(\}drawParagraph\()/,'$1const startLabel=performance.now();$2;window.labels.push([performance.now()-startLabel,arguments[1],arguments[2],arguments[3]])$3')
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
		await page.addInitScript(()=>{window.labels=[]});await page.route('**/*', serveBuild)
		const errors = []
		page.on('pageerror', error => errors.push(error.message))
		page.on('console', message => {
			if (/Face tracking/.test(message.text())) console.log(message.text())
			if (/Face prediction failed|Frame update failed/.test(message.text())) errors.push(message.text())
		})
		await page.goto(origin + '/app.html?faceModel=' + encodeURIComponent(model), { waitUntil:'domcontentloaded' })
		await page.locator('label[for=button-start]').click()
		await page.waitForFunction(() => document.documentElement.classList.contains('loaded'), null, { timeout:90000 })
		await page.waitForFunction(() => window.photosynthProfiler?.getSummary().metadata.activePlayers > 0)
		await page.waitForTimeout(4000)
		const report = await page.evaluate(async () => {
			const profiler = window.photosynthProfiler
			profiler.reset();window.labels=[]
			// One metadata update per completed prediction, independent of display FPS.
			const tracking = []
			const update = profiler.updateMetadata
			profiler.updateMetadata = patch => {
				if (Number.isFinite(patch?.trackingLatencyMs)) tracking.push(patch.trackingLatencyMs)
				update(patch)
			}
			const timeout = setTimeout(() => profiler.stopCapture(), 20000)
			const { capture, summary } = await profiler.startCapture(12000)
			clearTimeout(timeout)
			profiler.updateMetadata = update
			const { samples, durationMs } = capture
			tracking.sort((a, b) => a - b)
			const sorted = samples.map(frame => frame.dt).sort((a, b) => a - b)
			const average = key => +(samples.reduce((sum, frame) => sum + frame[key], 0) / samples.length).toFixed(2)
			return {
				visible:window.labels.filter(l=>l[1]>12).length,labels:window.labels.length, text:window.labels[0],unique:new Set(window.labels.map(l=>l.slice(2).join())).size,meanLabel:window.labels.reduce((sum,l)=>sum+l[0],0)/window.labels.length, slow:window.labels.filter(l=>l[0]>10).length,maxLabel:Math.max(...window.labels.map(l=>l[0])), frames:samples.length, durationMs, fps:+(1000 * samples.length / durationMs).toFixed(1),
				predictionsPerSecond:+(1000 * tracking.length / durationMs).toFixed(1),
				trackingP95Ms:tracking[Math.floor(tracking.length * .95)],
				p95Ms:sorted[Math.floor(sorted.length * .95)], over50ms:sorted.filter(ms => ms > 50).length,
				workMs:average('work'), overlayMs:average('ovl'), renderMs:average('ren'),
				longTasks:summary.longTasks, metadata:summary.metadata
			}
		})
		console.log(JSON.stringify({ model, ...report }))
		if (errors.length) throw new Error(errors[0])
		if (!report.frames || !report.metadata.activePlayers) throw new Error('No active face at capture end')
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
		'-t', '30', '-vf', 'scale=416:312,pad=640:480:112:152', '-pix_fmt', 'yuv420p', video])
	browser = await chromium.launch({
		channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome',
		args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
			'--use-file-for-fake-video-capture=' + video, '--autoplay-policy=no-user-gesture-required']
	})
	for (const model of process.argv.length > 2 ? process.argv.slice(2) : ['auto']) await profile(browser, model)
} finally {
	await browser?.close()
	await rm(temp, { recursive:true, force:true })
}

