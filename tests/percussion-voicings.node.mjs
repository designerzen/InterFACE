import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const modules=[
	['kick','kick','RESEARCH_KICKS','createKick'], ['snare','snare','RESEARCH_SNARES','createSnare'],
	['tom','tom','RESEARCH_TOMS','createTom'], ['clap','clap','RESEARCH_CLAPS','createClap'],
	['clack','clack','RESEARCH_CLACKS','createClack'], ['cowbell','cowbell','RESEARCH_COWBELLS','createCowbell'],
	['closedHat','hihat','RESEARCH_HIHATS_CLOSED','createHihat'], ['openHat','hihat','RESEARCH_HIHATS_OPEN','createHihat'],
	['conga','hand-drum','RESEARCH_CONGAS','createHandDrum'], ['bongo','hand-drum','RESEARCH_BONGOS','createHandDrum'],
	['shaker','shaker','RESEARCH_SHAKERS','createShaker'], ['triangle','triangle','RESEARCH_TRIANGLES','createTriangle'],
	['jingle','jingle','RESEARCH_JINGLES','createJingle'], ['scrape','scrape','RESEARCH_SCRAPES','createScrape'],
	['friction','friction-drum','RESEARCH_FRICTION_DRUMS','createFrictionDrum'],
	['whistle','whistle','RESEARCH_WHISTLES','createWhistle'], ['chime','chime','RESEARCH_CHIMES','createChime'],
	['electronic','electronic-percussion','RESEARCH_ELECTRONIC_PERCUSSION','createElectronicPercussion'],
]
const contents=modules.map(([id,file,presets,factory]) =>
	`import {${factory} as ${id}Factory} from './source/audio/synthesizers/${file}.js';
	import {${presets} as ${id}Presets} from './source/audio/synthesizers/${file}-presets.js';`
).join('\n')+`\nexport const voices=[${modules.map(([id])=>`{id:'${id}',create:${id}Factory,presets:${id}Presets}`).join(',')}];`
const bundle=(await build({ stdin:{contents,resolveDir:process.cwd()}, bundle:true,write:false,format:'iife',globalName:'Voicings',platform:'browser' })).outputFiles[0].text
const browser=await chromium.launch({ executablePath:process.env.AUDIO_TEST_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true })
try {
	const page=await browser.newPage()
	await page.addScriptTag({content:bundle})
	const result=await page.evaluate(async()=>{
		const results=[], clips=[]
		for (const sampleRate of [44100,48000]) {
			for (const family of Voicings.voices) for (const preset of family.presets) {
				for (const velocity of [0.3,1]) {
					const duration=Math.max(1.2,preset.length+0.7)
					const context=new OfflineAudioContext(1,Math.ceil(sampleRate*duration),sampleRate)
					let active=0
					for (const method of ['createOscillator','createBufferSource']) {
						const create=context[method].bind(context)
						context[method]=()=>{
							const node=create(),start=node.start.bind(node)
							node.start=(...args)=>{ active++; return start(...args) }
							node.addEventListener('ended',()=>active--)
							return node
						}
					}
					let seed=12345
					const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
					const oldRandom=Math.random;Math.random=random
					try {
						const voice=family.create(context,context.destination,random)
						voice({...preset,velocity,triggerAt:0.05})
					} finally { Math.random=oldRandom }
					const buffer=await context.startRendering()
					await new Promise(resolve=>setTimeout(resolve,0))
					const samples=buffer.getChannelData(0)
					let peak=0,energy=0,tail=0,finite=true,crossings=0
					for(let i=0;i<samples.length;i++) {
						const value=samples[i]
						finite &&= Number.isFinite(value)
						peak=Math.max(peak,Math.abs(value));energy+=value*value
						if(i>samples.length-sampleRate*0.05)tail=Math.max(tail,Math.abs(value))
						if(i && value*samples[i-1]<0)crossings++
					}
					results.push({family:family.id,name:preset.name,sampleRate,velocity,peak,rms:Math.sqrt(energy/samples.length),tail,active,finite,crossings})
					if(sampleRate===44100 && velocity===1 && preset===family.presets[0])clips.push({family:family.id,samples:Array.from(samples.slice(0,sampleRate*1.2))})
				}
			}
		}
		return {results,clips}
	})
	const failures=result.results.filter(row=>!row.finite || row.peak>0.99 || row.peak<0.0001 || row.tail>0.00001 || row.active!==0)
	for(const row of failures)console.log('FAIL',JSON.stringify(row))
	console.log(JSON.stringify({renders:result.results.length,presets:result.results.length/4,peak:Math.max(...result.results.map(row=>row.peak)),unfinished:result.results.filter(row=>row.active).length,failures:failures.length}))
	assert.equal(failures.length,0,'New voicings must be audible, finite, below clipping and silent after release')
	for(const family of modules.map(([id])=>id)) {
		const loud=result.results.filter(row=>row.family===family && row.sampleRate===48000 && row.velocity===1)
		const signatures=new Set(loud.map(row=>`${row.rms.toFixed(5)}:${row.crossings}`))
		assert.equal(signatures.size,loud.length,`${family} variants must have distinct rendered envelopes/spectra`)
		for(const row of loud) {
			const soft=result.results.find(item=>item.name===row.name && item.sampleRate===48000 && item.velocity===0.3)
			assert.ok(soft.rms<row.rms,`${row.name} must respond to velocity`)
		}
	}
	if(process.argv[2]) {
		const length=result.clips.reduce((sum,clip)=>sum+clip.samples.length,0)
		const wav=Buffer.alloc(44+length*2)
		wav.write('RIFF');wav.writeUInt32LE(36+length*2,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(44100,24);wav.writeUInt32LE(88200,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(length*2,40)
		let offset=44
		for(const clip of result.clips)for(const sample of clip.samples){wav.writeInt16LE(Math.round(Math.max(-1,Math.min(1,sample))*0.8*32767),offset);offset+=2}
		writeFileSync(process.argv[2],wav)
		console.log('audition order:',result.clips.map(clip=>clip.family).join(', '))
	}
} finally { await browser.close() }
