/**
 * Renders a thumbnail for every Butterchurn MTV effect into
 * static/assets/images/mtv/<effect id>.webp, so the MTV picker can show
 * what each effect looks like. Each preset plays for a few seconds to a
 * synthetic beat in headless Chromium, then one frame is saved.
 *
 *   node actions/render-mtv-thumbnails.mjs            every effect
 *   node actions/render-mtv-thumbnails.mjs mood-ring  effects whose id contains the text
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { MTV_MODES } from '../source/visual/visualiser-modes.js'
import { MOOD_NEUTRAL, MOOD_PRESETS } from '../source/visual/mood-presets.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = join(ROOT, 'static', 'assets', 'images', 'mtv')
const WIDTH = 320
const HEIGHT = 180
const SECONDS = 10
const require = createRequire(import.meta.url)

const filter = process.argv[2]
const modes = MTV_MODES.filter(mode => !filter || mode.id.includes(filter))
if (!modes.length) throw new Error(`No MTV effect matches ${filter}`)

// Uses the installed Chrome, so no Playwright browser download is needed
const browser = await chromium.launch({ channel:'chrome', args:['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
try {
	const page = await browser.newPage()
	page.on('pageerror', error => console.error(error))
	await page.setContent('<!DOCTYPE html><body style="margin:0;background:black">')
	await page.addScriptTag({ path:require.resolve('butterchurn/lib/butterchurn.min.js') })
	await page.addScriptTag({ path:require.resolve('butterchurn-presets/lib/butterchurnPresets.min.js') })
	await page.evaluate(({ width, height }) => {
		const context = new AudioContext()
		const mix = context.createGain()
		mix.gain.value = 0.6
		// a chord held under a kick and hats, so bass, mids and treble all move
		for (const frequency of [110, 220, 277.18, 329.63]) {
			const oscillator = context.createOscillator()
			oscillator.type = 'sawtooth'
			oscillator.frequency.value = frequency
			oscillator.connect(mix)
			oscillator.start()
		}
		const beat = context.createGain()
		beat.gain.value = 0
		beat.connect(mix)
		const kick = context.createOscillator()
		kick.frequency.value = 55
		kick.connect(beat)
		kick.start()
		const noise = context.createBufferSource()
		const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate)
		buffer.getChannelData(0).forEach((_, index, data) => { data[index] = Math.random() * 2 - 1 })
		noise.buffer = buffer
		noise.loop = true
		noise.connect(beat)
		noise.start()
		const schedule = () => {
			const now = context.currentTime
			for (let step = 0; step < 4; ++step) {
				const at = now + step * 0.25
				beat.gain.setValueAtTime(1, at)
				beat.gain.exponentialRampToValueAtTime(0.01, at + 0.2)
			}
		}
		schedule()
		setInterval(schedule, 1000)

		const canvas = document.createElement('canvas')
		canvas.width = width
		canvas.height = height
		document.body.append(canvas)
		const visualiser = (butterchurn.default ?? butterchurn).createVisualizer(context, canvas, { width, height })
		visualiser.connectAudio(mix)
		const presets = (butterchurnPresets.default ?? butterchurnPresets).getPresets()
		globalThis.capture = async (name, seconds) => {
			const preset = presets[name]
			if (!preset) throw new Error(`Butterchurn preset is missing: ${name}`)
			visualiser.loadPreset(preset, 0)
			// Some presets start black or pulse dark, so keep the most detailed of several frames
			const start = performance.now()
			let best = '', bestDetail = -1, nextSample = start + 2000
			await new Promise(resolve => {
				const frame = () => {
					visualiser.render()
					const now = performance.now()
					if (now >= nextSample) {
						nextSample = now + 400
						probe.drawImage(canvas, 0, 0, 32, 18)
						const pixels = probe.getImageData(0, 0, 32, 18).data
						let sum = 0, squares = 0
						for (let index = 0; index < pixels.length; index += 4) {
							const light = pixels[index] * 0.3 + pixels[index + 1] * 0.59 + pixels[index + 2] * 0.11
							sum += light
							squares += light * light
						}
						const count = pixels.length / 4, mean = sum / count
						// contrast, nudged towards frames that are not too dark
						const detail = Math.sqrt(squares / count - mean * mean) + mean * 0.25
						if (detail > bestDetail) {
							bestDetail = detail
							best = canvas.toDataURL('image/webp', 0.82)
						}
					}
					if (now - start < seconds * 1000) requestAnimationFrame(frame)
					else resolve()
				}
				frame()
			})
			return best
		}
		const probe = Object.assign(document.createElement('canvas'), { width:32, height:18 }).getContext('2d', { willReadFrequently:true })
		// Mood Ring shows every mood as a strip side by side
		globalThis.captureStrips = async (names, seconds) => {
			const sheet = document.createElement('canvas')
			sheet.width = width
			sheet.height = height
			const context2d = sheet.getContext('2d')
			const strip = width / names.length
			for (const [index, name] of names.entries()) {
				const image = new Image()
				image.src = await capture(name, seconds)
				await image.decode()
				context2d.drawImage(image, (width - strip) / 2, 0, strip, height, index * strip, 0, strip, height)
			}
			return sheet.toDataURL('image/webp', 0.82)
		}
	}, { width:WIDTH, height:HEIGHT })

	await mkdir(OUTPUT, { recursive:true })
	for (const mode of modes) {
		const moods = Object.entries(MOOD_PRESETS).filter(([mood]) => mood !== MOOD_NEUTRAL).map(([, preset]) => preset)
		const data = mode.mood ?
			await page.evaluate(({ names, seconds }) => captureStrips(names, seconds), { names:moods, seconds:SECONDS }) :
			await page.evaluate(({ name, seconds }) => capture(name, seconds), { name:mode.preset, seconds:SECONDS })
		if (!data.startsWith('data:image/webp')) throw new Error(`${mode.id} did not render a WebP image`)
		const file = join(OUTPUT, `${mode.id}.webp`)
		await writeFile(file, Buffer.from(data.split(',')[1], 'base64'))
		console.log(`${mode.label} → ${file}`)
	}
} finally {
	await browser.close()
}
