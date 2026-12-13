import { LIGHTING_KEY, lighting, neutral, applyLighting, adjustPixels, parseLighting, presets } from '../models/camera-lighting.js'

export const setupCameraLighting = (video, getCount) => {
	const panel = document.getElementById('camera-lighting-settings')
	if (!panel || panel.dataset.ready) return
	panel.dataset.ready = 'true'
	const folder = panel.closest('.folder-menu')
	const link = folder.querySelector('.folder-link')
	const close = () => {
		folder.classList.remove('open')
		if (location.hash === '#folder-lighting') history.replaceState(null, '', location.pathname + location.search)
		document.getElementById('button-settings')?.focus({preventScroll:true})
	}
	link.addEventListener('click', () => {
		if (!folder.classList.contains('controls-list-folder-open')) folder.classList.add('open')
	})
	folder.querySelector('.folder-return').addEventListener('click', () => {
		if (!folder.classList.contains('controls-list-folder-open')) close()
	})
	folder.addEventListener('keydown', event => {
		if (event.key === 'Escape' && !folder.classList.contains('controls-list-folder-open')) {
			event.preventDefault()
			event.stopPropagation()
			close()
		}
	})
	const sliders = [...panel.querySelectorAll('[data-lighting]')]
	const status = panel.querySelector('#lighting-status')
	const update = values => {
		applyLighting(values)
		for (const input of sliders) {
			const value = lighting[input.dataset.lighting]
			input.value = value
			input.nextElementSibling.value = value > 0 ? '+' + value : value
		}
	}
	const save = (message = 'Saved in this browser.') => {
		try {
			localStorage.setItem(LIGHTING_KEY, JSON.stringify(lighting))
			status.textContent = message
		} catch {
			status.textContent = 'Storage unavailable. Changes apply to this session only.'
		}
	}
	const restore = raw => {
		try { update(raw ? parseLighting(raw) : neutral) }
		catch { status.textContent = 'Saved lighting settings could not be read.' }
	}
	try { restore(localStorage.getItem(LIGHTING_KEY)) }
	catch { status.textContent = 'Storage unavailable. Changes apply to this session only.' }
	window.addEventListener('storage', event => {
		if (event.key === LIGHTING_KEY || event.key === null) restore(event.newValue)
	})
	for (const input of sliders) {
		const change = () => update({...lighting, [input.dataset.lighting]:Number(input.value)})
		input.addEventListener('input', change)
		input.addEventListener('change', () => { change(); save() })
	}
	for (const button of panel.querySelectorAll('[data-lighting-preset]')) {
		button.addEventListener('click', () => { update(presets[button.dataset.lightingPreset]); save() })
	}
	panel.addEventListener('keydown', event => {
		if (event.target.matches('input') && !['Tab','Escape'].includes(event.key)) event.stopPropagation()
	})
	const file = panel.querySelector('#lighting-file')
	panel.querySelector('#lighting-import').addEventListener('click', () => file.click())
	file.addEventListener('change', async () => {
		const selected = file.files[0]
		if (!selected) return
		try {
			if (selected.size > 4096) throw new Error('Too large')
			update(parseLighting(await selected.text()))
			save('Lighting settings imported and saved.')
		} catch {
			status.textContent = 'Invalid lighting file. Choose a camera lighting JSON export.'
		} finally { file.value = '' }
	})
	panel.querySelector('#lighting-export').addEventListener('click', () => {
		const link = document.createElement('a')
		link.download = 'photosynth-camera-lighting.json'
		link.href = URL.createObjectURL(new Blob([JSON.stringify(lighting, null, 2)], {type:'application/json'}))
		link.click()
		setTimeout(() => URL.revokeObjectURL(link.href), 1000)
	})

	const canvas = panel.querySelector('#lighting-preview')
	const label = panel.querySelector('#lighting-face-status')
	const ctx = canvas.getContext('2d', {willReadFrequently:true})
	const preview = () => {
		if (document.hidden || getComputedStyle(canvas).visibility !== 'visible') return
		const w = video.videoWidth || video.naturalWidth
		const h = video.videoHeight || video.naturalHeight
		if (ctx && w && h && !(video.readyState < 2)) {
			const scale = Math.min(canvas.width / w, canvas.height / h)
			ctx.clearRect(0, 0, canvas.width, canvas.height)
			ctx.drawImage(video, (canvas.width-w*scale)/2, (canvas.height-h*scale)/2, w*scale, h*scale)
			const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
			adjustPixels(pixels.data)
			ctx.putImageData(pixels, 0, 0)
		}
		const count = getCount()
		const message = count ? (count === 1 ? 'One face tracked' : count + ' faces tracked') : 'No face tracked'
		if (label.textContent !== message) label.textContent = message
	}
	let timer
	if (typeof IntersectionObserver === 'function') {
		new IntersectionObserver(([entry]) => {
			clearInterval(timer)
			if (entry.isIntersecting) { preview(); timer = setInterval(preview, 160) }
			else ctx?.clearRect(0, 0, canvas.width, canvas.height)
		}).observe(canvas)
	} else canvas.hidden = true
}
