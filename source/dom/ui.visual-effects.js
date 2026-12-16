import { populateSelect } from './select.js'
import { AUDIO_VISUALISER_MODES, MTV_MODES, getVisualiserMode, normaliseVisualiser, normaliseMTVStrength, MTV_BLEND_MODES, normaliseMTVBlend } from '../visual/visualiser-modes.js'
import { CANVAS_MTV_MODES, FACE_BRUSH, LIGHT_MY_FIRE, LET_IT_SNOW, isCanvasMTVMode } from '../visual/canvas-mtv.js'

// Material "motion photos off", painted in the text colour
const OFF_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M20.84 20.84L3.16 3.16 1.89 4.43l1.89 1.89C2.66 7.93 2 9.89 2 12c0 5.52 4.48 10 10 10 2.11 0 4.07-.66 5.68-1.77l1.89 1.89 1.27-1.28zM12 20c-4.41 0-8-3.59-8-8 0-1.55.45-3 1.22-4.23l1.46 1.46C6.25 10.06 6 11 6 12c0 3.31 2.69 6 6 6 1 0 1.94-.25 2.77-.68l1.46 1.46C15 19.55 13.55 20 12 20zM6.32 3.77C7.93 2.66 9.89 2 12 2c5.52 0 10 4.48 10 10 0 2.11-.66 4.07-1.77 5.68l-1.45-1.45C19.55 15 20 13.55 20 12c0-4.41-3.59-8-8-8-1.55 0-3 .45-4.23 1.22L6.32 3.77zM18 12c0 1-.25 1.94-.68 2.77L9.23 6.68C10.06 6.25 11 6 12 6c3.31 0 6 2.69 6 6z"/></svg>'

// Off, then Light My Fire, Let It Snow, Mood Ring and Face Brush Painting, then the other Butterchurn looks
const orderMTVModes = () => {
	const fire = CANVAS_MTV_MODES.find(mode => mode.id === LIGHT_MY_FIRE)
	const snow = CANVAS_MTV_MODES.find(mode => mode.id === LET_IT_SNOW)
	const brush = CANVAS_MTV_MODES.find(mode => mode.id === FACE_BRUSH)
	const mood = MTV_MODES.find(mode => mode.mood)
	return [fire, snow, mood, brush, ...MTV_MODES.filter(mode => mode !== mood)]
}

export const setupVisualEffectsMenus = ({ state, setDiscoMode, stopButterchurn, spectrogramToggle, document = globalThis.document }) => {
	// Move previously saved Butterchurn choices out of the audio visualiser setting.
	const previousMode = getVisualiserMode(state.get('visualiser'))
	if (previousMode.renderer === 'butterchurn') {
		state.set('mtvEffect', previousMode.id)
		state.set('disco', !!state.get('spectrogram'))
		state.set('visualiser', 'vu')
	}
	const audio = populateSelect(document.getElementById('select-viz'), [
		...AUDIO_VISUALISER_MODES.map(mode => ({ value:mode.id, label:mode.label })),
		{ value:'off', label:'Off' }
	])
	const mtv = populateSelect(document.getElementById('select-mtv'), [
		{ value:'off', label:'Off', icon:OFF_ICON, description:'No effect over the video' },
		...orderMTVModes().map(mode => ({ value:mode.id, label:mode.label, thumbnail:mode.thumbnail, description:mode.description }))
	])
	const strength = document.getElementById('mtv-strength')
	const strengthValue = document.getElementById('mtv-strength-value')
	const syncStrength = () => {
		const percent = Math.round(normaliseMTVStrength(state.get('mtvStrength')) * 100)
		if (strength) {
			strength.value = String(percent)
			strength.setAttribute('aria-valuetext', `${percent}%`)
		}
		if (strengthValue) strengthValue.value = `${percent}%`
	}
	strength?.addEventListener('input', () => {
		state.set('mtvStrength', normaliseMTVStrength(Number(strength.value) / 100))
	})
	// One radio per blend style, each with a picture and a plain description
	const blendList = document.querySelector('#mtv-blend .mtv-blend-list')
	const syncBlend = () => {
		const chosen = normaliseMTVBlend(state.get('mtvBlend'))
		for (const input of blendList?.querySelectorAll('input') ?? []) input.checked = input.value === chosen
	}
	if (blendList) {
		blendList.replaceChildren(...MTV_BLEND_MODES.map(blend => {
			const item = document.createElement('li')
			const label = document.createElement('label')
			label.className = 'mtv-blend-option'
			const input = document.createElement('input')
			input.type = 'radio'
			input.name = 'mtv-blend'
			input.value = blend.id
			const picture = document.createElement('img')
			picture.src = blend.thumbnail
			picture.alt = ''
			picture.loading = 'lazy'
			picture.width = 320
			picture.height = 180
			const name = document.createElement('strong')
			name.textContent = blend.label
			const description = document.createElement('small')
			description.textContent = blend.description
			label.append(input, picture, name, description)
			item.append(label)
			return item
		}))
		blendList.addEventListener('change', event => {
			if (event.target.matches('input[name="mtv-blend"]')) state.set('mtvBlend', normaliseMTVBlend(event.target.value))
		})
	}
	const mtvFolder = document.getElementById('control-panel-mtv')
	if (mtvFolder) {
		const isListOpen = () => document.getElementById('control-panel')?.classList.contains('controls-list-open')
		const openMTV = () => { mtvFolder.classList.remove('mtv-dismissed'); mtvFolder.classList.add('open') }
		const closeMTV = () => {
			mtvFolder.classList.remove('open')
			mtvFolder.classList.add('mtv-dismissed')
			if (document.defaultView?.location?.hash === '#folder-mtv') {
				document.defaultView.history.replaceState(null, '', document.defaultView.location.pathname + document.defaultView.location.search)
			}
			if (!isListOpen()) (document.getElementById('button-settings') ?? document.getElementById('button-controls-list'))?.focus({ preventScroll: true })
		}
		mtvFolder.querySelector('.folder-link')?.addEventListener('click', openMTV)
		mtvFolder.querySelector('.folder-content')?.addEventListener('pointerdown', openMTV, true)
		for (const control of mtvFolder.querySelectorAll('.folder-content > a[href="#control-panel"]')) {
			control.addEventListener('click', event => { if (!isListOpen()) { event.preventDefault(); closeMTV() } })
		}
		mtvFolder.addEventListener('keydown', event => {
			if (event.key === 'Escape' && !isListOpen()) { event.preventDefault(); event.stopPropagation(); closeMTV() }
		})
	}
	const sync = () => {
		if (spectrogramToggle) spectrogramToggle.checked = !!state.get('spectrogram')
		if (audio) audio.value = state.get('spectrogram') ? normaliseVisualiser(state.get('visualiser')) : 'off'
		const effect = state.get('mtvEffect')
		const isButterchurn = MTV_MODES.some(mode => mode.id === effect)
		if (mtv) {
			mtv.value = state.get('disco') ? (isButterchurn || isCanvasMTVMode(effect) ? effect : FACE_BRUSH) : 'off'
			mtv.parentElement.classList.toggle('checked', !!state.get('disco'))
		}
		const toggle = document.getElementById('button-disco')
		if (toggle) toggle.checked = !!state.get('disco')
		if (!state.get('disco') || !isButterchurn) stopButterchurn()
	}
	audio?.addEventListener('change', () => {
		const enabled = audio.value !== 'off'
		if (enabled) state.set('visualiser', normaliseVisualiser(audio.value))
		state.set('spectrogram', enabled)
	})
	mtv?.addEventListener('change', () => {
		const selected = mtv.value
		if (selected !== 'off') state.set('mtvEffect', selected)
		setDiscoMode(selected !== 'off')
	})
	state.addEventListener(key => {
		if (['spectrogram', 'visualiser', 'disco', 'mtvEffect'].includes(key)) sync()
		if (key === 'mtvStrength') syncStrength()
		if (key === 'mtvBlend') syncBlend()
	})
	sync()
	syncStrength()
	syncBlend()
	return { audio, mtv, strength }
}
