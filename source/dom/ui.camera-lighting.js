import {
	LIGHTING_KEY,
	lighting,
	neutral,
	applyLighting,
	adjustPixels,
	parseLighting,
	presets,
	matchLightingPreset,
	analyseLuminance
} from '../models/camera-lighting.js'
import {
	isDisplayCaptureSupported,
	parseYouTubeVideoId,
	buildYouTubeWatchUrl
} from '../hardware/media-source.js'

const RESOLUTION_CONSTRAINTS = {
	auto: null,
	'480p': { width: { ideal: 640 }, height: { ideal: 480 } },
	'720p': { width: { ideal: 1280 }, height: { ideal: 720 } },
	'1080p': { width: { ideal: 1920 }, height: { ideal: 1080 } }
}

const FACE_MODEL_LABELS = {
	auto: 'Auto',
	gpu: 'LiteRT on WebGPU',
	mediapipe: 'MediaPipe'
}

const formatSigned = value => (value > 0 ? '+' + value : String(value))
const clampLighting = value => Math.max(-100, Math.min(100, Math.round(Number(value) || 0)))

const getActiveVideoTrack = (video, options) => {
	const fromOptions = options?.getActiveMedia?.()?.track
	if (fromOptions) return fromOptions
	return video?.srcObject?.getVideoTracks?.()?.[0] ?? null
}

export const setupCameraLighting = (video, getCount, options = {}) => {
	const panel = document.getElementById('camera-lighting-settings')
	if (!panel) return null
	if (panel.dataset.ready) return panel.cameraPanelController ?? null
	panel.dataset.ready = 'true'

	const folder = panel.closest('.folder-menu')
	const link = folder?.querySelector('.folder-link')
	const closeControls = [...(folder?.querySelectorAll('.folder-return, .folder-content > .button-close') ?? [])]
	const sliders = [...panel.querySelectorAll('[data-lighting]')]
	const presetButtons = [...panel.querySelectorAll('[data-lighting-preset]')]
	const stepButtons = [...panel.querySelectorAll('[data-lighting-target][data-lighting-step]')]
	const status = panel.querySelector('#lighting-status')
	const sourceStatus = panel.querySelector('#camera-source-status')

	const canvas = panel.querySelector('#lighting-preview')
	const histogramCanvas = panel.querySelector('#lighting-histogram')
	const label = panel.querySelector('#lighting-face-status')
	const exposureLabel = panel.querySelector('#lighting-exposure-status')
	const brightnessValue = panel.querySelector('#lighting-brightness-value')
	const previewModeBadge = panel.querySelector('#camera-preview-mode')
	const streamBadge = panel.querySelector('#camera-stream-badge')
	const compareButton = panel.querySelector('#camera-compare-original')
	const mirrorButton = panel.querySelector('#camera-mirror-preview')

	const feedSourceSelect = panel.querySelector('#camera-feed-source')
	const feedPanes = [...panel.querySelectorAll('[data-feed-pane]')]
	const cameraSelect = panel.querySelector('#camera-panel-select')
	const refreshButton = panel.querySelector('#camera-refresh')
	const uploadTrigger = panel.querySelector('#camera-upload-trigger')
	const mediaFileInput = panel.querySelector('#camera-media-file')
	const youtubeUrlInput = panel.querySelector('#camera-youtube-url')
	const youtubeOpenButton = panel.querySelector('#camera-youtube-open')
	const youtubeCaptureButton = panel.querySelector('#camera-youtube-capture')
	const captureTabButton = panel.querySelector('#camera-capture-tab')
	const mediaUrlInput = panel.querySelector('#camera-media-url')
	const mediaUrlLoadButton = panel.querySelector('#camera-media-url-load')
	const useLiveButton = panel.querySelector('#camera-use-live')
	const resolutionSelect = panel.querySelector('#camera-resolution')
	const framerateSelect = panel.querySelector('#camera-framerate')
	const faceModelSelect = panel.querySelector('#camera-face-model')

	const hardwareGroup = panel.querySelector('#camera-hardware-controls')
	const zoomRow = panel.querySelector('#camera-hw-zoom-row')
	const zoomInput = panel.querySelector('#camera-hw-zoom')
	const zoomOutput = panel.querySelector('#camera-hw-zoom-output')
	const exposureRow = panel.querySelector('#camera-hw-exposure-row')
	const exposureInput = panel.querySelector('#camera-hw-exposure')
	const exposureOutput = panel.querySelector('#camera-hw-exposure-output')
	const torchRow = panel.querySelector('#camera-hw-torch-row')
	const torchInput = panel.querySelector('#camera-hw-torch')

	let compareOriginal = false
	let mirrorPreview = true
	let previewActive = false
	let rafId = 0
	let lastStreamText = ''
	let cachedDevices = []

	const ctx = canvas?.getContext?.('2d', { willReadFrequently: true }) ?? null
	const histCtx = histogramCanvas?.getContext?.('2d') ?? null

	const getOutputFor = input =>
		panel.querySelector(`output[for="${input.id}"]`) ??
		(input.nextElementSibling?.tagName === 'OUTPUT' ? input.nextElementSibling : null)

	const isPanelVisible = () => {
		if (!canvas || document.hidden) return false
		try {
			const style = getComputedStyle(canvas)
			if (style.visibility === 'hidden' || style.display === 'none') return false
		} catch {}
		return true
	}

	const drawHistogram = stats => {
		if (!histCtx || !histogramCanvas) return
		const width = histogramCanvas.width
		const height = histogramCanvas.height
		histCtx.clearRect(0, 0, width, height)
		if (!stats.maxBin) return
		const styles = getComputedStyle(panel)
		const barColour = styles.getPropertyValue('--panel-ink').trim() || styles.color
		const warnColour = styles.getPropertyValue('--panel-warn').trim() || barColour
		const accentColour = styles.getPropertyValue('--panel-accent').trim() || barColour
		const bins = stats.histogram.length
		const slot = width / bins
		const barWidth = Math.max(2, slot - 2)
		for (let i = 0; i < bins; i++) {
			const ratio = stats.histogram[i] / stats.maxBin
			const barHeight = Math.max(2, Math.round(ratio * (height - 4)))
			if (i <= 1 && stats.darkRatio > 0.22) histCtx.fillStyle = warnColour
			else if (i >= bins - 2 && stats.brightRatio > 0.16) histCtx.fillStyle = accentColour
			else histCtx.fillStyle = barColour
			histCtx.fillRect(Math.round(i * slot + 1), height - barHeight, barWidth, barHeight)
		}
	}

	const updateStreamBadge = () => {
		if (!streamBadge) return
		const active = options.getActiveMedia?.()
		let text = ''
		if (active?.isDisplayCapture) {
			text = active.uploadedName ? `Shared: ${active.uploadedName}` : 'Shared tab or window'
		} else if (active?.isMediaUrl) {
			text = active.uploadedName ? `URL: ${active.uploadedName}` : 'Video URL'
		} else if (active?.isUploaded) {
			text = active.uploadedName ? `File: ${active.uploadedName}` : 'Uploaded media'
		} else {
			const track = getActiveVideoTrack(video, options)
			const settings = track?.getSettings?.()
			const width = settings?.width || video?.videoWidth || 0
			const height = settings?.height || video?.videoHeight || 0
			const fps = settings?.frameRate ? Math.round(settings.frameRate) : 0
			if (width && height) {
				text = fps ? `${width}×${height} · ${fps} fps` : `${width}×${height}`
			}
		}
		if (text !== lastStreamText) {
			lastStreamText = text
			streamBadge.textContent = text
			streamBadge.hidden = !text
		}
	}

	const renderPreview = ({ force = false } = {}) => {
		if (!force && !isPanelVisible()) return
		const w = video?.videoWidth || video?.naturalWidth
		const h = video?.videoHeight || video?.naturalHeight
		if (ctx && canvas && w && h && !(video.readyState < 2)) {
			const scale = Math.min(canvas.width / w, canvas.height / h)
			const drawWidth = Math.round(w * scale)
			const drawHeight = Math.round(h * scale)
			const offsetX = Math.round((canvas.width - drawWidth) / 2)
			const offsetY = Math.round((canvas.height - drawHeight) / 2)
			ctx.clearRect(0, 0, canvas.width, canvas.height)
			ctx.drawImage(video, offsetX, offsetY, drawWidth, drawHeight)
			const pixels = ctx.getImageData(offsetX, offsetY, drawWidth, drawHeight)
			if (!compareOriginal) adjustPixels(pixels.data)
			ctx.putImageData(pixels, offsetX, offsetY)

			const stats = analyseLuminance(pixels.data, 24, 4)
			drawHistogram(stats)
			if (brightnessValue && brightnessValue.textContent !== `${stats.mean}%`) brightnessValue.textContent = `${stats.mean}%`
			if (exposureLabel) {
				if (exposureLabel.dataset.exposure !== stats.state) exposureLabel.dataset.exposure = stats.state
				if (exposureLabel.textContent !== stats.label) exposureLabel.textContent = stats.label
			}
		}
		if (label) {
			const count = getCount()
			const message = count ? (count === 1 ? 'One face tracked' : `${count} faces tracked`) : 'No face tracked'
			const trackingState = count ? 'active' : 'none'
			if (label.dataset.tracking !== trackingState) label.dataset.tracking = trackingState
			if (label.textContent !== message) label.textContent = message
		}
		updateStreamBadge()
	}

	const stopPreview = () => {
		previewActive = false
		if (rafId) {
			cancelAnimationFrame(rafId)
			rafId = 0
		}
	}

	// Reading the canvas back for the histogram competes with tracking on
	// the same GPU. Keep the lighting monitor independent of camera cadence.
	let lastPreview = -Infinity
	const tickPreview = (now = performance.now()) => {
		rafId = 0
		if (!previewActive || !isPanelVisible()) return
		if (now-lastPreview>=1000/15-2) {
			lastPreview = now
			renderPreview({ force: true })
		}
		if (typeof requestAnimationFrame === 'function') {
			rafId = requestAnimationFrame(tickPreview)
		}
	}

	const startPreview = () => {
		if (previewActive) {
			renderPreview({ force: true })
			return
		}
		previewActive = true
		renderPreview({ force: true })
		if (typeof requestAnimationFrame === 'function') {
			rafId = requestAnimationFrame(tickPreview)
		}
	}

	const syncPresetButtons = () => {
		const activePreset = matchLightingPreset(lighting)
		for (const button of presetButtons) {
			button.setAttribute('aria-pressed', String(button.dataset.lightingPreset === activePreset))
		}
	}

	const update = values => {
		applyLighting(values)
		for (const input of sliders) {
			const value = lighting[input.dataset.lighting]
			const formatted = formatSigned(value)
			input.value = String(value)
			input.setAttribute('aria-valuetext', formatted)
			const output = getOutputFor(input)
			if (output) output.value = formatted
		}
		syncPresetButtons()
		if (previewActive || isPanelVisible()) renderPreview({ force: true })
	}

	const save = (message = 'Saved in this browser.') => {
		try {
			localStorage.setItem(LIGHTING_KEY, JSON.stringify(lighting))
			if (status) status.textContent = message
		} catch {
			if (status) status.textContent = 'Storage unavailable. Changes apply to this session only.'
		}
	}

	const restore = raw => {
		try { update(raw ? parseLighting(raw) : neutral) }
		catch { if (status) status.textContent = 'Saved lighting settings could not be read.' }
	}

	try { restore(localStorage.getItem(LIGHTING_KEY)) }
	catch { if (status) status.textContent = 'Storage unavailable. Changes apply to this session only.' }

	window.addEventListener('storage', event => {
		if (event.key === LIGHTING_KEY || event.key === null) restore(event.newValue)
	})

	for (const input of sliders) {
		const change = () => update({ ...lighting, [input.dataset.lighting]: clampLighting(input.value) })
		input.addEventListener('input', change)
		input.addEventListener('change', () => { change(); save() })
		input.addEventListener('dblclick', () => {
			if (lighting[input.dataset.lighting] === 0) return
			update({ ...lighting, [input.dataset.lighting]: 0 })
			save(`${input.dataset.lighting[0].toUpperCase()}${input.dataset.lighting.slice(1)} reset to 0.`)
		})
	}

	for (const button of stepButtons) {
		button.addEventListener('click', () => {
			const target = document.getElementById(button.dataset.lightingTarget)
			if (!target) return
			const next = clampLighting(Number(target.value) + Number(button.dataset.lightingStep))
			update({ ...lighting, [target.dataset.lighting]: next })
			save()
		})
	}

	for (const button of presetButtons) {
		button.addEventListener('click', () => {
			const preset = presets[button.dataset.lightingPreset]
			if (!preset) return
			update(preset)
			save()
		})
	}

	if (compareButton) {
		compareButton.addEventListener('click', () => {
			compareOriginal = !compareOriginal
			compareButton.setAttribute('aria-pressed', String(compareOriginal))
			if (previewModeBadge) {
				previewModeBadge.textContent = compareOriginal ? 'Original' : 'Adjusted'
				previewModeBadge.classList.toggle('is-original', compareOriginal)
			}
			renderPreview({ force: true })
		})
	}

	if (mirrorButton) {
		mirrorButton.addEventListener('click', () => {
			mirrorPreview = !mirrorPreview
			mirrorButton.setAttribute('aria-pressed', String(mirrorPreview))
			canvas?.classList.toggle('is-mirrored', mirrorPreview)
		})
	}

	// Feed source switching, camera picker, file upload, YouTube/tab capture & video URL ---
	const setSourceStatus = message => {
		if (sourceStatus) sourceStatus.textContent = message
	}

	const setFeedSourceMode = mode => {
		const validMode = feedPanes.some(pane => pane.dataset.feedPane === mode) ? mode : 'camera'
		if (feedSourceSelect && feedSourceSelect.value !== validMode) {
			feedSourceSelect.value = validMode
		}
		for (const pane of feedPanes) {
			pane.hidden = pane.dataset.feedPane !== validMode
		}
	}

	const restoreLiveCamera = async () => {
		if (!options.useLiveCamera) return
		setSourceStatus('Returning to live camera…')
		try {
			await options.useLiveCamera()
			setFeedSourceMode('camera')
			setSourceStatus('Live camera restored.')
			await refreshDevices()
			syncHardwareControls()
			renderPreview({ force: true })
		} catch {
			setSourceStatus('Could not switch back to a live camera.')
		}
	}

	const syncHardwareControls = () => {
		const active = options.getActiveMedia?.()
		const isAlternateSource = Boolean(active?.isUploaded || active?.isDisplayCapture || active?.isMediaUrl)
		if (useLiveButton) useLiveButton.hidden = !isAlternateSource
		const track = isAlternateSource ? null : getActiveVideoTrack(video, options)
		const caps = typeof track?.getCapabilities === 'function' ? track.getCapabilities() : null
		const settings = typeof track?.getSettings === 'function' ? track.getSettings() : null
		let anyHardware = false

		if (zoomRow && zoomInput) {
			const hasZoom = Boolean(caps?.zoom && caps.zoom.max > caps.zoom.min)
			zoomRow.hidden = !hasZoom
			if (hasZoom) {
				anyHardware = true
				zoomInput.min = String(caps.zoom.min)
				zoomInput.max = String(caps.zoom.max)
				zoomInput.step = String(caps.zoom.step || 0.1)
				const current = settings?.zoom ?? caps.zoom.min
				zoomInput.value = String(current)
				if (zoomOutput) zoomOutput.value = `${Number(current).toFixed(1)}×`
			}
		}

		if (exposureRow && exposureInput) {
			const hasExposure = Boolean(caps?.exposureCompensation && caps.exposureCompensation.max > caps.exposureCompensation.min)
			exposureRow.hidden = !hasExposure
			if (hasExposure) {
				anyHardware = true
				exposureInput.min = String(caps.exposureCompensation.min)
				exposureInput.max = String(caps.exposureCompensation.max)
				exposureInput.step = String(caps.exposureCompensation.step || 0.1)
				const current = settings?.exposureCompensation ?? 0
				exposureInput.value = String(current)
				if (exposureOutput) exposureOutput.value = formatSigned(Number(current.toFixed(1)))
			}
		}

		if (torchRow && torchInput) {
			const hasTorch = Boolean(caps?.torch)
			torchRow.hidden = !hasTorch
			if (hasTorch) {
				anyHardware = true
				torchInput.checked = Boolean(settings?.torch)
			}
		}

		if (hardwareGroup) hardwareGroup.hidden = !anyHardware
		updateStreamBadge()
	}

	const syncDevices = (devices = [], activeDeviceId) => {
		cachedDevices = Array.isArray(devices) ? devices : []
		if (!cameraSelect) return
		const resolvedActiveId =
			activeDeviceId ??
			options.getActiveMedia?.()?.deviceId ??
			getActiveVideoTrack(video, options)?.getSettings?.()?.deviceId ??
			''
		const fragment = document.createDocumentFragment()
		if (cachedDevices.length === 0) {
			const option = document.createElement('option')
			option.value = ''
			option.textContent = 'No camera detected'
			fragment.append(option)
			cameraSelect.disabled = true
		} else {
			cameraSelect.disabled = false
			cachedDevices.forEach((device, index) => {
				const option = document.createElement('option')
				option.value = device.deviceId
				option.textContent = device.label || `Camera ${index + 1}`
				if (resolvedActiveId && device.deviceId === resolvedActiveId) option.selected = true
				fragment.append(option)
			})
		}
		cameraSelect.replaceChildren(fragment)
		syncHardwareControls()
	}

	const refreshDevices = async ({ announce = false } = {}) => {
		try {
			const devices = options.refreshDevices
				? await options.refreshDevices()
				: options.getDevices
					? await options.getDevices()
					: (await navigator.mediaDevices?.enumerateDevices?.() ?? []).filter(d => d.kind === 'videoinput')
			syncDevices(devices)
			if (announce) {
				const count = devices.length
				setSourceStatus(count ? (count === 1 ? '1 camera detected.' : `${count} cameras detected.`) : 'No cameras detected.')
			}
		} catch {
			if (announce) setSourceStatus('Could not refresh cameras.')
		}
	}

	if (cameraSelect) {
		cameraSelect.addEventListener('change', async () => {
			const selectedOption = cameraSelect.options[cameraSelect.selectedIndex]
			if (!selectedOption || !selectedOption.value) return
			if (options.selectCamera) {
				setSourceStatus(`Switching to ${selectedOption.textContent}…`)
				try {
					await options.selectCamera(selectedOption.value, selectedOption.textContent)
					setSourceStatus(`Using ${selectedOption.textContent}.`)
					syncHardwareControls()
					renderPreview({ force: true })
				} catch {
					setSourceStatus(`Could not open ${selectedOption.textContent}.`)
				}
			}
		})
	}

	refreshButton?.addEventListener('click', () => refreshDevices({ announce: true }))

	if (uploadTrigger && mediaFileInput) {
		uploadTrigger.addEventListener('click', () => mediaFileInput.click())
		mediaFileInput.addEventListener('change', async () => {
			const selected = mediaFileInput.files?.[0]
			if (!selected) return
			try {
				if (options.useMediaFile) {
					const loaded = await options.useMediaFile(selected)
					setSourceStatus(`Using uploaded ${loaded?.kind ?? 'media'}: ${loaded?.name ?? selected.name}.`)
					syncHardwareControls()
					renderPreview({ force: true })
				} else {
					setSourceStatus('Video upload is unavailable here.')
				}
			} catch (error) {
				setSourceStatus(error?.message || 'Could not load that video or image file.')
			} finally {
				mediaFileInput.value = ''
			}
		})
	}

	const runDisplayCapture = async (triggerButton, label) => {
		if (!options.useDisplayMedia) {
			setSourceStatus('Tab or window capture is unavailable here.')
			return
		}
		if (!isDisplayCaptureSupported()) {
			setSourceStatus('Tab or window capture is not supported in this browser.')
			return
		}
		if (triggerButton) triggerButton.disabled = true
		setSourceStatus(`Choose a ${label} to share…`)
		try {
			const loaded = await options.useDisplayMedia()
			setSourceStatus(`Using shared view: ${loaded?.name || label}.`)
			syncHardwareControls()
			renderPreview({ force: true })
		} catch (error) {
			if (error?.name === 'AbortError' || error?.name === 'NotAllowedError') {
				setSourceStatus(`${label[0].toUpperCase()}${label.slice(1)} capture cancelled.`)
			} else {
				setSourceStatus(error?.message || `Could not capture that ${label}.`)
			}
		} finally {
			if (triggerButton) triggerButton.disabled = false
		}
	}

	if (feedSourceSelect) {
		setFeedSourceMode(feedSourceSelect.value || 'camera')
		feedSourceSelect.addEventListener('change', () => {
			const mode = feedSourceSelect.value
			setFeedSourceMode(mode)
			const active = options.getActiveMedia?.()
			const isAlternate = Boolean(active?.isUploaded || active?.isDisplayCapture || active?.isMediaUrl)
			if (mode === 'camera' && isAlternate && options.useLiveCamera) {
				void restoreLiveCamera()
			} else if ((mode === 'youtube' || mode === 'display') && !isDisplayCaptureSupported()) {
				setSourceStatus('Tab or window capture is not supported in this browser.')
			} else {
				setSourceStatus('')
			}
		})
	}

	if (captureTabButton) {
		captureTabButton.disabled = !isDisplayCaptureSupported()
		captureTabButton.addEventListener('click', () => runDisplayCapture(captureTabButton, 'browser tab or window'))
	}

	if (youtubeOpenButton) {
		youtubeOpenButton.addEventListener('click', () => {
			const url = buildYouTubeWatchUrl(youtubeUrlInput?.value ?? '')
			if (!url) {
				setSourceStatus('Enter a valid YouTube link or 11-character video ID, or leave blank to open YouTube.')
				return
			}
			window.open?.(url, '_blank', 'noopener,noreferrer')
			setSourceStatus('YouTube opened in a new tab. Click Share YouTube tab and pick it.')
		})
	}

	youtubeUrlInput?.addEventListener('keydown', event => {
		if (event.key === 'Enter') {
			event.preventDefault()
			youtubeOpenButton?.click()
		}
	})

	if (youtubeCaptureButton) {
		youtubeCaptureButton.disabled = !isDisplayCaptureSupported()
		youtubeCaptureButton.addEventListener('click', () => runDisplayCapture(youtubeCaptureButton, 'YouTube tab'))
	}

	const loadDirectUrl = async () => {
		const rawUrl = mediaUrlInput?.value?.trim() ?? ''
		if (!rawUrl) {
			setSourceStatus('Enter an http:// or https:// video URL first.')
			return
		}
		if (parseYouTubeVideoId(rawUrl)) {
			setFeedSourceMode('youtube')
			if (youtubeUrlInput) youtubeUrlInput.value = rawUrl
			setSourceStatus('YouTube links play via tab capture — switched to YouTube video.')
			return
		}
		if (!options.useMediaUrl) {
			setSourceStatus('Direct video URL playback is unavailable here.')
			return
		}
		if (mediaUrlLoadButton) mediaUrlLoadButton.disabled = true
		setSourceStatus('Loading video URL…')
		try {
			const loaded = await options.useMediaUrl(rawUrl)
			setSourceStatus(`Using video URL: ${loaded?.name ?? rawUrl}.`)
			syncHardwareControls()
			renderPreview({ force: true })
		} catch (error) {
			setSourceStatus(error?.message || 'Could not play that video URL.')
		} finally {
			if (mediaUrlLoadButton) mediaUrlLoadButton.disabled = false
		}
	}

	mediaUrlLoadButton?.addEventListener('click', loadDirectUrl)
	mediaUrlInput?.addEventListener('keydown', event => {
		if (event.key === 'Enter') {
			event.preventDefault()
			void loadDirectUrl()
		}
	})

	useLiveButton?.addEventListener('click', restoreLiveCamera)

	const applyCapturePreferences = async () => {
		const resPreset = RESOLUTION_CONSTRAINTS[resolutionSelect?.value ?? 'auto']
		const fpsValue = framerateSelect?.value ?? 'auto'
		const constraints = {}
		if (resPreset) {
			constraints.width = resPreset.width
			constraints.height = resPreset.height
		}
		if (fpsValue !== 'auto' && Number.isFinite(Number(fpsValue))) {
			constraints.frameRate = { ideal: Number(fpsValue) }
		}
		const track = getActiveVideoTrack(video, options)
		if (!track && !options.applyTrackConstraints) {
			setSourceStatus('No live camera stream to adjust.')
			return
		}
		try {
			const applied = options.applyTrackConstraints
				? await options.applyTrackConstraints(constraints)
				: (await track.applyConstraints(constraints), track.getSettings?.())
			syncHardwareControls()
			renderPreview({ force: true })
			const w = applied?.width || video?.videoWidth
			const h = applied?.height || video?.videoHeight
			const fps = applied?.frameRate ? Math.round(applied.frameRate) : null
			setSourceStatus(w && h ? `Active stream: ${w}×${h}${fps ? ` · ${fps} fps` : ''}.` : 'Capture preferences applied.')
		} catch {
			setSourceStatus('This camera does not support that resolution or frame rate.')
		}
	}

	resolutionSelect?.addEventListener('change', applyCapturePreferences)
	framerateSelect?.addEventListener('change', applyCapturePreferences)

	if (faceModelSelect) {
		const initialModel = options.getFaceModel?.() || 'auto'
		if ([...faceModelSelect.options].some(option => option.value === initialModel)) {
			faceModelSelect.value = initialModel
		}
		faceModelSelect.addEventListener('change', () => {
			const chosen = faceModelSelect.value
			options.setFaceModel?.(chosen)
			const labelText = FACE_MODEL_LABELS[chosen] ?? chosen
			setSourceStatus(`Tracking engine set to ${labelText}. Reload PhotoSYNTH to switch engines.`)
		})
	}

	const applyHardwareConstraint = async (key, value, format) => {
		const track = getActiveVideoTrack(video, options)
		if (!track && !options.applyTrackConstraints) return
		try {
			const constraint = { advanced: [{ [key]: value }] }
			if (options.applyTrackConstraints) await options.applyTrackConstraints(constraint)
			else await track.applyConstraints(constraint)
			if (format) format(value)
			renderPreview({ force: true })
		} catch {
			setSourceStatus(`Could not adjust camera ${key}.`)
		}
	}

	zoomInput?.addEventListener('input', () => {
		const value = Number(zoomInput.value)
		if (zoomOutput) zoomOutput.value = `${value.toFixed(1)}×`
		applyHardwareConstraint('zoom', value)
	})

	exposureInput?.addEventListener('input', () => {
		const value = Number(exposureInput.value)
		if (exposureOutput) exposureOutput.value = formatSigned(Number(value.toFixed(1)))
		applyHardwareConstraint('exposureCompensation', value)
	})

	torchInput?.addEventListener('change', () => {
		applyHardwareConstraint('torch', torchInput.checked)
	})

	// Keep app keyboard shortcuts from firing while interacting with panel controls
	for (const type of ['keydown', 'keyup']) {
		panel.addEventListener(type, event => {
			if (event.target.matches?.('input, select') && !['Tab', 'Escape'].includes(event.key)) {
				event.stopPropagation()
			}
		})
	}

	// Import / Export JSON lighting settings
	const file = panel.querySelector('#lighting-file')
	panel.querySelector('#lighting-import')?.addEventListener('click', () => file?.click())
	file?.addEventListener('change', async () => {
		const selected = file.files[0]
		if (!selected) return
		try {
			if (selected.size > 4096) throw new Error('Too large')
			update(parseLighting(await selected.text()))
			save('Lighting settings imported and saved.')
		} catch {
			if (status) status.textContent = 'Invalid lighting file. Choose a camera lighting JSON export.'
		} finally { file.value = '' }
	})
	panel.querySelector('#lighting-export')?.addEventListener('click', () => {
		const downloadLink = document.createElement('a')
		downloadLink.download = 'photosynth-camera-lighting.json'
		downloadLink.href = URL.createObjectURL(new Blob([JSON.stringify(lighting, null, 2)], { type: 'application/json' }))
		downloadLink.click()
		setTimeout(() => URL.revokeObjectURL(downloadLink.href), 1000)
	})

	// Drawer lifecycle & Settings dialog hosting
	const open = () => {
		if (!folder || folder.classList.contains('controls-list-folder-open')) return
		folder.classList.remove('lighting-dismissed')
		folder.classList.add('open')
		refreshDevices()
		syncHardwareControls()
		startPreview()
	}

	const close = () => {
		if (!folder) return
		folder.classList.remove('open')
		folder.classList.add('lighting-dismissed')
		stopPreview()
		if (location.hash === '#folder-lighting') history.replaceState(null, '', location.pathname + location.search)
		if (!document.getElementById('control-panel')?.classList.contains('controls-list-open')) {
			document.getElementById('button-settings')?.focus({ preventScroll: true })
		}
	}

	link?.addEventListener('click', open)
	panel.addEventListener('pointerdown', () => {
		if (folder && folder.contains(panel) && !folder.classList.contains('controls-list-folder-open')) {
			folder.classList.remove('lighting-dismissed')
			folder.classList.add('open')
		}
	}, true)
	closeControls.forEach(control => control.addEventListener('click', event => {
		if (!folder.classList.contains('controls-list-folder-open')) {
			event.preventDefault()
			close()
		}
	}))
	folder?.addEventListener('keydown', event => {
		if (event.key === 'Escape' && !folder.classList.contains('controls-list-folder-open') && !document.getElementById('control-panel')?.classList.contains('controls-list-open')) {
			event.preventDefault()
			event.stopPropagation()
			close()
		}
	})

	panel.addEventListener('settings-panel-shown', () => {
		refreshDevices()
		syncHardwareControls()
		startPreview()
	})

	document.addEventListener('visibilitychange', () => {
		if (document.hidden) stopPreview()
		else if (isPanelVisible() && (folder?.classList.contains('open') || panel.closest('dialog[open]'))) startPreview()
	})

	if (canvas && typeof IntersectionObserver === 'function') {
		new IntersectionObserver(([entry]) => {
			if (entry.isIntersecting) {
				syncHardwareControls()
				startPreview()
			} else {
				stopPreview()
				ctx?.clearRect(0, 0, canvas.width, canvas.height)
			}
		}).observe(canvas)
	} else if (canvas) {
		canvas.hidden = true
	}

	const controller = {
		open,
		close,
		refreshDevices,
		syncDevices,
		syncHardwareControls,
		renderPreview
	}
	panel.cameraPanelController = controller
	return controller
}
