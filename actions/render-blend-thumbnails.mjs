/**
 * Renders a picture for every MTV blend style into
 * static/assets/images/mtv/blend-<blend id>.webp, so the MTV panel can show what
 * each style does. A plain stand-in scene (sky, hills and a face) is mixed with an
 * already rendered Butterchurn thumbnail using the same canvas blend and strength
 * the app uses. Run actions/render-mtv-thumbnails.mjs first if the effect picture is missing.
 *
 *   node actions/render-blend-thumbnails.mjs          every blend style
 *   node actions/render-blend-thumbnails.mjs color    blend styles whose id contains the text
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { MTV_BLEND_MODES, MTV_BLEND_AUTO } from '../source/visual/visualiser-modes.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = join(ROOT, 'static', 'assets', 'images', 'mtv')
const WIDTH = 320
const HEIGHT = 180
const STRENGTH = 0.8
// the effect painted over the stand-in scene
const EFFECT = 'butterchurn.webp'

const filter = process.argv[2]
const blends = MTV_BLEND_MODES.filter(blend => blend.id !== MTV_BLEND_AUTO && (!filter || blend.id.includes(filter)))
if (!blends.length) throw new Error(`No blend style matches ${filter}`)

const effect = `data:image/webp;base64,${(await readFile(join(OUTPUT, EFFECT))).toString('base64')}`

const browser = await chromium.launch({ channel:'chrome' })
try {
	const page = await browser.newPage()
	await page.setContent('<!DOCTYPE html><body style="margin:0">')
	await page.evaluate(async ({ effect, width, height }) => {
		const image = new Image()
		image.src = effect
		await image.decode()
		globalThis.blendPicture = (blend, strength) => {
			const canvas = Object.assign(document.createElement('canvas'), { width, height })
			const context = canvas.getContext('2d')
			const sky = context.createLinearGradient(0, 0, 0, height)
			sky.addColorStop(0, '#2f6fb3')
			sky.addColorStop(.6, '#f2c283')
			sky.addColorStop(1, '#6b4a3a')
			context.fillStyle = sky
			context.fillRect(0, 0, width, height)
			context.fillStyle = '#2b5a35'
			context.beginPath()
			context.moveTo(0, height)
			context.quadraticCurveTo(width * .25, height * .55, width * .55, height * .8)
			context.quadraticCurveTo(width * .8, height * .6, width, height * .78)
			context.lineTo(width, height)
			context.fill()
			context.fillStyle = '#e0a47e'
			context.beginPath()
			context.ellipse(width / 2, height * .5, width * .13, height * .3, 0, 0, Math.PI * 2)
			context.fill()
			context.fillStyle = '#3a2418'
			context.beginPath()
			context.ellipse(width / 2, height * .3, width * .14, height * .13, 0, Math.PI, 0)
			context.fill()
			context.fillStyle = '#1c1c1c'
			for (const side of [-1, 1]) {
				context.beginPath()
				context.arc(width / 2 + side * width * .05, height * .46, 4, 0, Math.PI * 2)
				context.fill()
			}
			context.fillRect(width / 2 - width * .04, height * .66, width * .08, 3)
			context.globalAlpha = strength
			context.globalCompositeOperation = blend
			context.drawImage(image, 0, 0, width, height)
			return canvas.toDataURL('image/webp', 0.82)
		}
	}, { effect, width:WIDTH, height:HEIGHT })

	await mkdir(OUTPUT, { recursive:true })
	for (const blend of blends) {
		const data = await page.evaluate(({ id, strength }) => blendPicture(id, strength), { id:blend.id, strength:STRENGTH })
		if (!data.startsWith('data:image/webp')) throw new Error(`${blend.id} did not render a WebP image`)
		const file = join(OUTPUT, `blend-${blend.id}.webp`)
		await writeFile(file, Buffer.from(data.split(',')[1], 'base64'))
		console.log(`${blend.label} → ${file}`)
	}
} finally {
	await browser.close()
}
