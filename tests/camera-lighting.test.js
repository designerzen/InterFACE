import { readFileSync } from 'node:fs'
import pug from 'pug'
import { inverseCrop } from '../source/models/camera-kernel.js'
import { getRegionCropTransform } from '../source/models/face-landmarks-gpu-maths.js'
import { lighting, LIGHTING_KEY, applyLighting, adjustPixels, presets, parseLighting } from '../source/models/camera-lighting.js'
import { setupCameraLighting } from '../source/dom/ui.camera-lighting.js'

afterEach(() => {
	applyLighting(presets.neutral)
	localStorage.clear()
	jest.restoreAllMocks()
})

test('inverse crop maps the centre and rotation of a rectangular camera to the same pixels as canvas', () => {
	const region = {centreX:240, centreY:120, size:200, rotation:.73}
	const t = getRegionCropTransform(region, 256)
	const [a,b,c,d,e,f] = inverseCrop(t, 640, 480)
	for (const [x,y] of [[240,120],[142,101],[311,161]]) {
		const u = t.a*x + t.c*y + t.e
		const v = t.b*x + t.d*y + t.f
		expect(a*u + b*v + c).toBeCloseTo(x/640)
		expect(d*u + e*v + f).toBeCloseTo(y/480)
	}
})

test('lighting is neutral by default, changes luminance and preserves alpha', () => {
	const sample = () => {
		const pixels = new Uint8ClampedArray([32, 120, 220, 137])
		adjustPixels(pixels)
		expect(pixels[3]).toBe(137)
		return [...pixels]
	}
	expect(sample()).toEqual([32,120,220,137])
	applyLighting(presets.dim)
	expect(sample()[0]).toBeGreaterThan(32)
	applyLighting(presets.bright)
	expect(sample()[2]).toBeLessThan(220)
	applyLighting(presets.backlit)
	const pixels = sample()
	expect(pixels[0]).toBeGreaterThan(32)
	expect(pixels[2]).toBeLessThan(220)
})

test('only complete, bounded camera adjustments can be imported', () => {
	for (const bad of [null, {}, {lightness:4}, {...presets.dim, contrast:101},
		{...presets.dim, shadows:'1'}, {...presets.dim, url:'x'}]) {
		expect(() => parseLighting(JSON.stringify(bad))).toThrow()
	}
	expect(parseLighting(JSON.stringify(presets.dim))).toEqual(presets.dim)
})

test('camera lighting restores locally, updates without URL changes and follows other tabs', () => {
	const html = pug.render(readFileSync('source/partials/camera-lighting.pug', 'utf8'))
	document.body.innerHTML = '<div class="folder-menu"><a class="folder-link"></a>' + html + '<a class="folder-return"></a></div>'
	jest.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null)
	const original = location.href
	localStorage.setItem(LIGHTING_KEY, JSON.stringify(presets.bright))
	setupCameraLighting({}, () => 0)
	const input = document.getElementById('lighting-lightness')
	expect(input.value).toBe('-12')
	input.value = '25'
	input.dispatchEvent(new Event('change'))
	expect(parseLighting(localStorage.getItem(LIGHTING_KEY)).lightness).toBe(25)
	document.querySelector('[data-lighting-preset=neutral]').click()
	expect(lighting).toEqual(presets.neutral)
	window.dispatchEvent(new StorageEvent('storage',{key:LIGHTING_KEY,newValue:JSON.stringify(presets.dim)}))
	expect(input.value).toBe('15')
	expect(location.href).toBe(original)
})
