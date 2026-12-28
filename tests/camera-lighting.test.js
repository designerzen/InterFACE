import { readFileSync } from 'node:fs'
import pug from 'pug'
import catalogue from '../source/locales/catalogue.cjs'
import { inverseCrop } from '../source/models/camera-kernel.js'

const translate = catalogue.createTranslator('en')
import { getRegionCropTransform } from '../source/models/face-landmarks-gpu-maths.js'
import { lighting, LIGHTING_KEY, applyLighting, adjustPixels, presets, parseLighting, matchLightingPreset, analyseLuminance } from '../source/models/camera-lighting.js'
import { setupCameraLighting } from '../source/dom/ui.camera-lighting.js'
import { parseYouTubeVideoId, buildYouTubeWatchUrl, loadMediaUrlSource } from '../source/hardware/media-source.js'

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
	const html = pug.render(readFileSync('source/partials/camera-lighting.pug', 'utf8'), { t: translate })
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

test('analyseLuminance classifies dark, bright, backlit, flat and balanced frames', () => {
	const makePixels = (count, fn) => {
		const data = new Uint8ClampedArray(count * 4)
		for (let i = 0; i < count; i++) {
			const v = fn(i)
			data[i * 4] = v
			data[i * 4 + 1] = v
			data[i * 4 + 2] = v
			data[i * 4 + 3] = 255
		}
		return data
	}
	expect(analyseLuminance(makePixels(80, () => 10), 24, 1).label).toContain('Dark')
	expect(analyseLuminance(makePixels(80, () => 245), 24, 1).label).toContain('Very bright')
	expect(analyseLuminance(makePixels(80, i => (i % 2 === 0 ? 5 : 250)), 24, 1).label).toContain('Backlit')
	expect(analyseLuminance(makePixels(80, i => 115 + (i % 10)), 24, 1).label).toContain('Flat')
	expect(analyseLuminance(makePixels(80, i => 30 + Math.round((i / 79) * 190)), 24, 1).state).toBe('good')
	expect(matchLightingPreset(presets.dim)).toBe('dim')
	expect(matchLightingPreset({ ...presets.neutral, lightness: 3 })).toBeNull()
})

test('vertical faders, step buttons, presets with icons, real-time preview and camera options work together', async () => {
	const html = pug.render(readFileSync('source/partials/camera-lighting.pug', 'utf8'), { t: translate })
	document.body.innerHTML = '<div class="folder-menu" id="control-panel-lighting"><a class="folder-link"></a><menu class="folder-content">' + html + '<a class="folder-return"></a></menu></div>'

	const framePixels = new Uint8ClampedArray(16 * 4).fill(140)
	const previewCtx = {
		clearRect: jest.fn(),
		drawImage: jest.fn(),
		getImageData: jest.fn(() => ({ data: new Uint8ClampedArray(framePixels) })),
		putImageData: jest.fn(),
		fillRect: jest.fn()
	}
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(previewCtx)

	const selectCamera = jest.fn(async () => {})
	const refreshDevices = jest.fn(async () => [
		{ deviceId: 'cam-1', label: 'Built-in Webcam' },
		{ deviceId: 'cam-2', label: 'USB Studio Cam' }
	])
	const applyTrackConstraints = jest.fn(async () => ({ width: 1280, height: 720, frameRate: 60 }))
	const useMediaFile = jest.fn(async file => ({ kind: 'video', name: file.name }))
	const useLiveCamera = jest.fn(async () => {})
	let faceModel = 'auto'
	let uploaded = false
	const track = {
		getCapabilities: () => ({ zoom: { min: 1, max: 4, step: 0.5 }, torch: true }),
		getSettings: () => ({ deviceId: 'cam-1', width: 1280, height: 720, frameRate: 30, zoom: 1.5, torch: false }),
		applyConstraints: applyTrackConstraints
	}
	const video = { videoWidth: 640, videoHeight: 480, readyState: 4 }

	const controller = setupCameraLighting(video, () => 1, {
		refreshDevices,
		selectCamera,
		applyTrackConstraints,
		useMediaFile,
		useLiveCamera,
		getActiveMedia: () => ({ isUploaded: uploaded, uploadedName: uploaded ? 'clip.mp4' : '', deviceId: 'cam-1', track }),
		getFaceModel: () => faceModel,
		setFaceModel: mode => { faceModel = mode }
	})

	// Vertical faders & icon presets exist
	const lightness = document.getElementById('lighting-lightness')
	expect(lightness.classList.contains('vertical')).toBe(true)
	expect(document.querySelectorAll('.camera-preset-button svg.camera-icon')).toHaveLength(4)

	// Step button nudges fader & updates output and active preset state
	document.querySelector('[data-lighting-target="lighting-lightness"][data-lighting-step="10"]').click()
	expect(lightness.value).toBe('10')
	expect(document.getElementById('lighting-lightness-output').value).toBe('+10')
	expect(document.querySelector('[data-lighting-preset="neutral"]').getAttribute('aria-pressed')).toBe('false')

	// Double-click resets that channel to 0
	lightness.dispatchEvent(new MouseEvent('dblclick'))
	expect(lightness.value).toBe('0')
	expect(document.querySelector('[data-lighting-preset="neutral"]').getAttribute('aria-pressed')).toBe('true')

	// Compare original & mirror toggles update preview state
	const compareBtn = document.getElementById('camera-compare-original')
	compareBtn.click()
	expect(compareBtn.getAttribute('aria-pressed')).toBe('true')
	expect(document.getElementById('camera-preview-mode').textContent).toBe('Original')
	const mirrorBtn = document.getElementById('camera-mirror-preview')
	mirrorBtn.click()
	expect(mirrorBtn.getAttribute('aria-pressed')).toBe('false')
	expect(document.getElementById('lighting-preview').classList.contains('is-mirrored')).toBe(false)

	// Real-time preview renders face count & stream badge
	controller.renderPreview({ force: true })
	expect(document.getElementById('lighting-face-status').textContent).toBe('One face tracked')
	expect(document.getElementById('lighting-face-status').dataset.tracking).toBe('active')
	expect(document.getElementById('camera-stream-badge').textContent).toBe('1280×720 · 30 fps')

	// Refresh populates cameras & shows dynamic hardware controls
	await controller.refreshDevices({ announce: true })
	const cameraSelect = document.getElementById('camera-panel-select')
	expect([...cameraSelect.options].map(o => o.value)).toEqual(['cam-1', 'cam-2'])
	expect(document.getElementById('camera-hardware-controls').hidden).toBe(false)
	expect(document.getElementById('camera-hw-zoom-row').hidden).toBe(false)
	expect(document.getElementById('camera-hw-torch-row').hidden).toBe(false)

	// Switching camera calls selectCamera
	cameraSelect.value = 'cam-2'
	cameraSelect.dispatchEvent(new Event('change'))
	await Promise.resolve()
	expect(selectCamera).toHaveBeenCalledWith('cam-2', 'USB Studio Cam')

	// Capture resolution & tracking engine work
	const resSelect = document.getElementById('camera-resolution')
	resSelect.value = '720p'
	resSelect.dispatchEvent(new Event('change'))
	await Promise.resolve()
	expect(applyTrackConstraints).toHaveBeenCalledWith({ width: { ideal: 1280 }, height: { ideal: 720 } })

	const faceModelSelect = document.getElementById('camera-face-model')
	faceModelSelect.value = 'gpu'
	faceModelSelect.dispatchEvent(new Event('change'))
	expect(faceModel).toBe('gpu')

	// Hardware zoom & torch forward constraints
	const zoom = document.getElementById('camera-hw-zoom')
	zoom.value = '2'
	zoom.dispatchEvent(new Event('input'))
	expect(applyTrackConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] })

	const torch = document.getElementById('camera-hw-torch')
	torch.checked = true
	torch.dispatchEvent(new Event('change'))
	expect(applyTrackConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] })

	// Upload video & return to live camera
	uploaded = true
	controller.syncHardwareControls()
	expect(document.getElementById('camera-use-live').hidden).toBe(false)
	document.getElementById('camera-use-live').click()
	await Promise.resolve()
	expect(useLiveCamera).toHaveBeenCalled()
})

test('YouTube URL parsing and direct video URL validation work safely', async () => {
	expect(parseYouTubeVideoId('https://www.youtube.com/watch?v=rBZGWsk5lxw&t=10')).toBe('rBZGWsk5lxw')
	expect(parseYouTubeVideoId('https://youtu.be/rBZGWsk5lxw')).toBe('rBZGWsk5lxw')
	expect(parseYouTubeVideoId('https://youtube.com/shorts/rBZGWsk5lxw')).toBe('rBZGWsk5lxw')
	expect(parseYouTubeVideoId('rBZGWsk5lxw')).toBe('rBZGWsk5lxw')
	expect(parseYouTubeVideoId('https://example.com/video.mp4')).toBeNull()

	expect(buildYouTubeWatchUrl('')).toBe('https://www.youtube.com/')
	expect(buildYouTubeWatchUrl('rBZGWsk5lxw')).toBe('https://www.youtube.com/watch?v=rBZGWsk5lxw')
	expect(buildYouTubeWatchUrl('https://example.com/not-youtube')).toBeNull()

	await expect(loadMediaUrlSource({}, 'javascript:alert(1)')).rejects.toThrow(/http/i)
	await expect(loadMediaUrlSource({}, 'https://youtu.be/rBZGWsk5lxw')).rejects.toThrow(/YouTube/i)
})

test('feed source selector switches panes and drives YouTube, tab capture, URL and live camera', async () => {
	const html = pug.render(readFileSync('source/partials/camera-lighting.pug', 'utf8'), { t: translate })
	document.body.innerHTML = '<div class="folder-menu" id="control-panel-lighting"><a class="folder-link"></a><menu class="folder-content">' + html + '<a class="folder-return"></a></menu></div>'
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
	const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null)
	const originalMediaDevices = navigator.mediaDevices
	Object.defineProperty(navigator, 'mediaDevices', {
		configurable: true,
		value: { getDisplayMedia: jest.fn() }
	})

	try {
		const useDisplayMedia = jest.fn(async () => ({ kind: 'display', name: 'YouTube - Live Jam' }))
		const useMediaUrl = jest.fn(async () => ({ kind: 'url', name: 'clip.mp4' }))
		const useLiveCamera = jest.fn(async () => {})
		let active = { isUploaded: false, isDisplayCapture: false, isMediaUrl: false }

		setupCameraLighting({}, () => 0, {
			useDisplayMedia,
			useMediaUrl,
			useLiveCamera,
			getActiveMedia: () => active
		})

		const sourceSelect = document.getElementById('camera-feed-source')
		expect(sourceSelect.value).toBe('camera')
		expect(document.querySelector('[data-feed-pane="camera"]').hidden).toBe(false)
		expect(document.querySelector('[data-feed-pane="youtube"]').hidden).toBe(true)

		// Switch to YouTube mode, open link and share tab
		sourceSelect.value = 'youtube'
		sourceSelect.dispatchEvent(new Event('change'))
		expect(document.querySelector('[data-feed-pane="camera"]').hidden).toBe(true)
		expect(document.querySelector('[data-feed-pane="youtube"]').hidden).toBe(false)

		document.getElementById('camera-youtube-url').value = 'https://youtu.be/rBZGWsk5lxw'
		document.getElementById('camera-youtube-open').click()
		expect(openSpy).toHaveBeenCalledWith('https://www.youtube.com/watch?v=rBZGWsk5lxw', '_blank', 'noopener,noreferrer')

		document.getElementById('camera-youtube-capture').click()
		await Promise.resolve()
		expect(useDisplayMedia).toHaveBeenCalledTimes(1)
		active = { isUploaded: false, isDisplayCapture: true, isMediaUrl: false, uploadedName: 'YouTube - Live Jam' }

		// Pasting a YouTube link into Direct video URL redirects cleanly to YouTube mode
		sourceSelect.value = 'url'
		sourceSelect.dispatchEvent(new Event('change'))
		document.getElementById('camera-media-url').value = 'https://www.youtube.com/watch?v=rBZGWsk5lxw'
		document.getElementById('camera-media-url-load').click()
		expect(sourceSelect.value).toBe('youtube')
		expect(useMediaUrl).not.toHaveBeenCalled()

		// Direct MP4 URL invokes useMediaUrl
		sourceSelect.value = 'url'
		sourceSelect.dispatchEvent(new Event('change'))
		document.getElementById('camera-media-url').value = 'https://example.com/clip.mp4'
		document.getElementById('camera-media-url-load').click()
		await Promise.resolve()
		expect(useMediaUrl).toHaveBeenCalledWith('https://example.com/clip.mp4')

		// Switching back to camera while an alternate source is active restores live camera
		sourceSelect.value = 'camera'
		sourceSelect.dispatchEvent(new Event('change'))
		await Promise.resolve()
		expect(useLiveCamera).toHaveBeenCalledTimes(1)
	} finally {
		Object.defineProperty(navigator, 'mediaDevices', {
			configurable: true,
			value: originalMediaDevices
		})
	}
})
