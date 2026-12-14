import {createMusicFactory} from '../audio/music-factory.js'
import {createMusicFactoryPlayer} from '../audio/music-factory-player.js'
import {MUSIC_FACTORY_PROFILES, musicFactoryGenreForPreset} from '../audio/music-factory-profiles.js'
import {recordSessionEvent} from '../storage/session-events.js'

export const setupMusicFactory = ({context, destination, stateMachine, personManager, onPersonNote, isAudioEnabled, onMode, onProfile, document=globalThis.document, window=globalThis.window}) => {
	const toggle = document.getElementById('button-music-factory')
	const controls = document.getElementById('music-factory-controls')
	const genre = document.getElementById('music-factory-genre')
	const status = document.getElementById('music-factory-status')
	const finish = document.getElementById('music-factory-finish')
	const fresh = document.getElementById('music-factory-new')
	const selectionToggle = document.getElementById('toggle-music-factory')
	const selectionFeedback = document.querySelector('#music-factory-feedback p')
	const abort = new AbortController()
	let transportPaused = false
	let lastSettingsKey = ''
	const controller = createMusicFactory({
		player:createMusicFactoryPlayer(context, destination, recordSessionEvent, {
			getPerson:personManager ? id => personManager.getPerson(id) : undefined,
			onPersonNote,
			isAudioEnabled:isAudioEnabled ?? (() => !stateMachine.get('midiOnly'))
		}),
		onMode:enabled => {
			if (toggle && toggle.checked !== enabled) toggle.checked = enabled
			if (controls && controls.hidden !== !enabled) controls.hidden = !enabled
			toggle?.parentElement.classList.toggle('checked', enabled)
			onMode?.(enabled)
		},
		onProfile,
		onStatus:message => { if (status && status.textContent !== message) status.textContent = message }
	})
	const SETTING_KEYS = ['musicFactory', 'musicFactoryGenre', 'musicFactorySeed', 'players', 'key', 'bpm', 'muted', 'performanceDrums', 'rapidPercussion']
	const settingsKey = () => {
		let key = ''
		for (let i = 0; i < SETTING_KEYS.length; i++) {
			key += `${stateMachine.get(SETTING_KEYS[i]) ?? ''}|`
		}
		return key
	}
	const settings = () => Object.fromEntries(SETTING_KEYS.map(key => [key, stateMachine.get(key)]))
	const newSeed = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
	const configure = (force = false) => {
		const nextKey = settingsKey()
		if (!force && nextKey === lastSettingsKey) return
		lastSettingsKey = nextKey
		if (stateMachine.get('musicFactory') && !stateMachine.get('musicFactorySeed')) {
			stateMachine.set('musicFactorySeed', newSeed())
			lastSettingsKey = settingsKey()
		}
		controller.configure(settings())
		const activeToggle = selectionToggle?.isConnected ? selectionToggle : document.getElementById('toggle-music-factory')
		if (activeToggle && activeToggle.checked !== controller.enabled) activeToggle.checked = controller.enabled
		const activeFeedback = selectionFeedback?.isConnected ? selectionFeedback : document.querySelector('#music-factory-feedback p')
		const feedbackText = controller.enabled
			? 'Music factory: all players shape a piece together.'
			: 'Musical instrument: your movements play notes directly.'
		if (activeFeedback && activeFeedback.textContent !== feedbackText) activeFeedback.textContent = feedbackText
		if (genre && genre.value !== controller.profile.id) genre.value = controller.profile.id
	}
	if (genre) {
		for (const profile of MUSIC_FACTORY_PROFILES) {
			const option = document.createElement('option')
			option.value = profile.id; option.textContent = profile.title; genre.append(option)
		}
		genre.addEventListener('change', () => { stateMachine.set('musicFactoryGenre', genre.value); configure() }, {signal:abort.signal})
	}
	toggle?.addEventListener('change', () => {
		stateMachine.set('musicFactory', toggle.checked)
		if (toggle.checked && context.state === 'suspended') context.resume().catch(() => {})
		configure()
	}, {signal:abort.signal})
	finish?.addEventListener('click', () => controller.finish(), {signal:abort.signal})
	fresh?.addEventListener('click', () => { stateMachine.set('musicFactorySeed', newSeed()); configure() }, {signal:abort.signal})
	if (controls) {
		const isListOpen = () => document.getElementById('control-panel')?.classList.contains('controls-list-open')
		const openFactory = () => { controls.classList.remove('music-factory-dismissed'); controls.classList.add('open') }
		const closeFactory = () => {
			controls.classList.remove('open')
			controls.classList.add('music-factory-dismissed')
			if (window?.location?.hash === '#folder-music-factory') {
				window.history.replaceState(null, '', window.location.pathname + window.location.search)
			}
			if (!isListOpen()) (document.getElementById('button-settings') ?? document.getElementById('button-controls-list'))?.focus({ preventScroll: true })
		}
		controls.querySelector('.folder-link')?.addEventListener('click', openFactory, { signal: abort.signal })
		controls.querySelector('.folder-content')?.addEventListener('pointerdown', openFactory, { capture: true, signal: abort.signal })
		for (const control of controls.querySelectorAll('.folder-content > a[href="#control-panel"]')) {
			control.addEventListener('click', event => { if (!isListOpen()) { event.preventDefault(); closeFactory() } }, { signal: abort.signal })
		}
		controls.addEventListener('keydown', event => {
			if (event.key === 'Escape' && !isListOpen()) { event.preventDefault(); event.stopPropagation(); closeFactory() }
		}, { signal: abort.signal })
	}
	document.getElementById('timer-toggle')?.addEventListener('change', event => {
		transportPaused = !event.currentTarget.checked
		controller.pause(transportPaused || document.hidden)
	}, {signal:abort.signal})
	document.addEventListener('visibilitychange', () => controller.pause(document.hidden || transportPaused), {signal:abort.signal})
	window.addEventListener('pagehide', event => { if (event.persisted) controller.pause(true); else api.destroy() }, {signal:abort.signal})
	window.addEventListener('pageshow', () => controller.pause(document.hidden || transportPaused), {signal:abort.signal})
	configure(true)
	if (toggle) toggle.checked = controller.enabled
	if (controls) controls.hidden = !controller.enabled
	const api = {
		get enabled() { return controller.enabled },
		get percussion() { return controller.percussion },
		get drumArranger() { return controller.drumArranger },
		get ensemble() { return controller.ensemble },
		observe:(...args) => controller.observe(...args),
		tick:tick => { configure(); if (controller.enabled) controller.tick(tick) },
		selectPreset(preset) {
			stateMachine.set('musicFactoryGenre', musicFactoryGenreForPreset(preset)); configure()
		},
		pause:value => { transportPaused = value; controller.pause(value || document.hidden) },
		stop:() => controller.stop(),
		destroy:() => { abort.abort(); controller.destroy() }
	}
	return api
}
