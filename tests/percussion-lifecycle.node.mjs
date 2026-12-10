import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright'

// Optional first argument: a pre-change IIFE bundle exporting DrumsBefore.
const baseline = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : null
const current = (await build({
	stdin:{ contents:"export {createDrumkit} from './source/audio/drum-kit.js'; export {PERCUSSION_VOICE_VARIANTS as variants} from './tests/fixtures/percussion-voice-variants.js'", resolveDir:process.cwd() },
	bundle:true, write:false, format:'iife', globalName:'DrumsAfter', platform:'browser',
})).outputFiles[0].text
const browser = await chromium.launch({
	executablePath:process.env.AUDIO_TEST_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
	headless:true,
	args:['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'],
})
try {
	const page = await browser.newPage()
	await page.addScriptTag({ content:current })
	if (baseline) await page.addScriptTag({ content:baseline })
	const offline = await page.evaluate(async compare => {
		const render = async name => {
			const context = new OfflineAudioContext(2, 48000 * 16, 48000)
			let started=0, ended=0, stopCalls=0
			for (const method of ['createOscillator', 'createBufferSource']) {
				const original = context[method].bind(context)
				context[method] = () => {
					const node = original(), start=node.start.bind(node), stop=node.stop.bind(node)
					node.start = (...args) => { started++; return start(...args) }
					node.stop = (...args) => { stopCalls++; return stop(...args) }
					node.addEventListener('ended', () => ended++)
					return node
				}
			}
			const output=context.createGain(); output.gain.value=0.015; output.connect(context.destination)
			const random=Math.random
			let seed=12345, names
			Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
			try {
				const kit=globalThis[name].createDrumkit(context, output)
				names=Object.keys(kit).filter(key => typeof kit[key].trigger === 'function')
				for (const key of names) kit[key]({ velocity:0.25, triggerAt:0.1 })
			} finally { Math.random=random }
			const start=performance.now(), buffer=await context.startRendering(), ms=performance.now()-start
			// Ended events can be delivered after startRendering's promise.
			await new Promise(resolve => setTimeout(resolve, 0))
			let peak=0, latePeak=0
			for (const channel of [0,1]) {
				const samples=buffer.getChannelData(channel)
				for (let i=0; i<samples.length; i++) {
					if (!Number.isFinite(samples[i])) throw Error('Non-finite drum output')
					peak=Math.max(peak, Math.abs(samples[i]))
					if (i>48000*14) latePeak=Math.max(latePeak,Math.abs(samples[i]))
				}
			}
			return { ms, voices:names.length, started, ended, stopCalls, active:started-ended, peak, latePeak }
		}
		const results={}
		for (const name of compare ? ['DrumsBefore','DrumsAfter'] : ['DrumsAfter']) {
			const timings=[]
			let result
			await render(name)
			for (let repeat=0; repeat<3; repeat++) { result=await render(name); timings.push(result.ms) }
			results[name]={ ...result, medianMs:timings.sort((a,b)=>a-b)[1] }
		}
		return results
	}, Boolean(baseline))
	console.log('offline', JSON.stringify(offline))
	assert.equal(offline.DrumsAfter.active, 0, 'Every source must finish after the final decay')
	assert.ok(offline.DrumsAfter.peak > 0.001, 'Drum kit must produce audio')
	assert.ok(offline.DrumsAfter.latePeak < 0.00001, 'Drum kit must become silent')

	for (const name of baseline ? ['DrumsBefore','DrumsAfter'] : ['DrumsAfter']) {
		const session = await page.context().newCDPSession(page)
		const gc=[]
		session.on('Tracing.dataCollected', ({ value }) => {
			for (const event of value) if (/^(MinorGC|MajorGC)$/.test(event.name) && event.ph==='X') gc.push(event)
		})
		await session.send('Tracing.start', { categories:'devtools.timeline,v8', transferMode:'ReportEvents' })
		const live=await page.evaluate(async ({name,research}) => {
			const context=new AudioContext({ latencyHint:'playback' })
			const output=context.createGain(); output.gain.value=0.05; output.connect(context.destination)
			const kit=globalThis[name].createDrumkit(context,output)
			const names=research ? ['kick','snare','tomLow','clap','clack','hat','cowbell','bongoHigh','maracas','triangleMute','tambourine','guiroLong','cuicaOpen','whistleLong','starChime','syndrum','crash'] : ['snare','tomLow','clap','hat','cowbell','triangleMute','bongoHigh','cuicaMute','syndrum']
			const familyByPart={kick:'kick',snare:'snare',tomLow:'tom',clap:'clap',clack:'clack',hat:'closedHihat',cowbell:'cowbell',bongoHigh:'bongo',maracas:'shaker',triangleMute:'triangle',tambourine:'jingle',guiroLong:'scrape',cuicaOpen:'friction',whistleLong:'whistle',starChime:'chime',syndrum:'electronic',crash:'cymbal'}
			const analyser=context.createAnalyser(); output.connect(analyser)
			const samples=new Float32Array(analyser.fftSize)
			await context.resume()
			// Exclude device startup from the steady playback measurement.
			await new Promise(resolve=>setTimeout(resolve,1000))
			let hit=0, next=context.currentTime+0.1, peak=0, maxScheduleMs=0, lateHits=0
			const end=next+15
			const stats=() => context.playbackStats?.underrunEvents ?? context.playoutStats?.fallbackFramesEvents ?? null
			const initialUnderruns=stats()
			let lastUnderruns=initialUnderruns
			const underrunTimes=[]
			await new Promise(resolve => {
				const tick=() => {
					const start=performance.now(), now=context.currentTime
					while (next<now+0.12 && next<end) {
						if(next<now) lateHits++
						const part=names[hit%names.length]
						const choices=research ? globalThis[name].variants[familyByPart[part]] : null
						const timbre=choices ? choices[Math.floor(hit/names.length)%choices.length] : {length:0.08}
						kit[part]({ ...timbre, velocity:0.2, triggerAt:next })
						hit++
						next+=1/32
					}
					maxScheduleMs=Math.max(maxScheduleMs,performance.now()-start)
					const underruns=stats()
					if(underruns!==lastUnderruns) { underrunTimes.push({ time:now, count:underruns-lastUnderruns }); lastUnderruns=underruns }
					analyser.getFloatTimeDomainData(samples)
					for(let i=0;i<samples.length;i++) peak=Math.max(peak,Math.abs(samples[i]))
					if(now>end+0.5) resolve()
					else setTimeout(tick,25)
				}
				tick()
			})
			const finalUnderruns=stats()
			kit.cancel()
			await context.close()
			return { hits:hit, peak, maxScheduleMs, lateHits, underruns:initialUnderruns===null ? null : finalUnderruns-initialUnderruns, underrunTimes }
		}, {name,research:Boolean(process.env.AUDIO_TEST_RESEARCH)})
		const complete=new Promise(resolve=>session.once('Tracing.tracingComplete',resolve))
		await session.send('Tracing.end')
		await complete
		live.gcEvents=gc.length
		live.maxGcMs=gc.reduce((max,event)=>Math.max(max,event.dur/1000),0)
		console.log(name, JSON.stringify(live))
		assert.ok(live.peak>0.0001, 'Live drum playback must produce audio')
		await session.detach()
	}
} finally {
	await browser.close()
}
