import { readFileSync } from 'fs'

const source = readFileSync('source/interface.js', 'utf8')

beforeEach(() => {
	document.documentElement.className = 'loading'
	document.body.innerHTML = '<main aria-busy="true"></main><div><progress></progress><label for="progress-bar"></label></div>'
})

test('waits for player instruments and saved ensemble preset before revealing the app', async () => {
	let finishInstruments
	let finishPreset
	const ready = new Promise(resolve => { finishInstruments = resolve })
	const createPerson = jest.fn(() => ({ ready }))
	const loadProgressMediator = jest.fn()
	const applyPresetById = jest.fn(() => new Promise(resolve => { finishPreset = resolve }))
	const setupEnsemblePresetPanel = jest.fn(async () => ({ applyPresetById }))
	const resumeAudio = jest.fn()
	const state = { players: 2, ensemblePreset: 'xmas-carol-choir', celebration: 'xmas' }
	const dependencies = {
		stateMachine: { get: key => state[key], preventAutoScrolling: jest.fn() },
		personManager: { people: [] },
		createPerson,
		EYE_COLOURS: ['blue', 'green'],
		body: document.documentElement,
		main: document.querySelector('main'),
		loadProgressMediator,
		resumeAudio,
		audioContext: { state: 'running' },
		setupEnsemblePresetPanel
	}
	// Run the actual startup handler with unresolved instrument promises.
	const handler = source.match(/const onLoaded = (async \(\) => \{[\s\S]*?\n\t\})/)[1]
	const onLoaded = new Function(...Object.keys(dependencies), `return (${handler})`)(...Object.values(dependencies))
	onLoaded().catch(() => {})
	await Promise.resolve()
	expect(createPerson).toHaveBeenCalledTimes(2)
	expect(document.documentElement.classList.contains('loading')).toBe(true)
	expect(document.documentElement.classList.contains('loaded')).toBe(false)
	expect(document.querySelector('main').getAttribute('aria-busy')).toBe('true')
	expect(loadProgressMediator).not.toHaveBeenCalledWith(1, 'Ready!', true)
	expect(setupEnsemblePresetPanel).not.toHaveBeenCalled()

	finishInstruments()
	await new Promise(resolve => setTimeout(resolve, 0))
	expect(setupEnsemblePresetPanel).toHaveBeenCalledTimes(1)
	expect(applyPresetById).toHaveBeenCalledWith('xmas-carol-choir', { restore: true })
	expect(document.documentElement.classList.contains('loading')).toBe(true)
	expect(loadProgressMediator).not.toHaveBeenCalledWith(1, 'Ready!', true)

	finishPreset()
	await new Promise(resolve => setTimeout(resolve, 0))
	expect(document.documentElement.classList.contains('loading')).toBe(false)
	expect(document.documentElement.classList.contains('loaded')).toBe(true)
	expect(document.querySelector('main').getAttribute('aria-busy')).toBe('false')
	expect(loadProgressMediator).toHaveBeenCalledWith(1, 'Ready!', true)
	expect(resumeAudio).toHaveBeenCalledTimes(1)
})

test('initialises a pre-created Person stub that has no ready promise yet', async () => {
	let finishInstruments
	const ready = new Promise(resolve => { finishInstruments = resolve })
	const stubPerson = { id: 'person-a' }
	const createPerson = jest.fn(() => {
		stubPerson.ready = ready
		return stubPerson
	})
	const loadProgressMediator = jest.fn()
	const dependencies = {
		stateMachine: { get: key => key === 'players' ? 1 : undefined, preventAutoScrolling: jest.fn() },
		personManager: { people: [stubPerson] },
		createPerson,
		EYE_COLOURS: ['blue'],
		body: document.documentElement,
		main: document.querySelector('main'),
		loadProgressMediator,
		resumeAudio: jest.fn(),
		audioContext: { state: 'running' },
		setupEnsemblePresetPanel: jest.fn(async () => null)
	}
	const handler = source.match(/const onLoaded = (async \(\) => \{[\s\S]*?\n\t\})/)[1]
	const onLoaded = new Function(...Object.keys(dependencies), `return (${handler})`)(...Object.values(dependencies))
	onLoaded().catch(() => {})
	await Promise.resolve()
	expect(createPerson).toHaveBeenCalledTimes(1)
	expect(document.documentElement.classList.contains('loading')).toBe(true)

	finishInstruments()
	await new Promise(resolve => setTimeout(resolve, 0))
	expect(document.documentElement.classList.contains('loading')).toBe(false)
	expect(loadProgressMediator).toHaveBeenCalledWith(1, 'Ready!', true)
})

test('preloads instrument classes and initial soundfont preset during Part 1 loading', () => {
	const part1 = source.match(/const loadApplication = async \(settings, progressCallback\) => \{[\s\S]*?\n\t\}/)[0]
	expect(part1).toContain('preloadInstrumentClasses(')
	expect(part1).toContain('preloadSoundFontPreset(')
})

test('completion cancels pending progress updates and preserves completion details', () => {
	const frames = new Map()
	let frameId = 0
	const onLoadProgress = jest.fn()
	const handler = source.match(/let loadProgressMediator = (\([\s\S]*?\n\t\})/)[1]
	const mediator = new Function('onLoadProgress', 'dispatchEvent', 'EVENT_STATE_LOADING', 'requestAnimationFrame', 'cancelAnimationFrame',
		`let loadPercent = 0; let loadProgressFrame; const loadProgressMediator = (${handler}); return loadProgressMediator`)(
		onLoadProgress, jest.fn(), 'loading',
		callback => { frames.set(++frameId, callback); return frameId },
		id => frames.delete(id)
	)
	mediator(0.01, 'Preparing', false)
	const [id, callback] = frames.entries().next().value
	frames.delete(id)
	callback()
	expect(onLoadProgress).toHaveBeenLastCalledWith(0.01, 'Preparing', false)
	mediator(0.99, 'Starting playback', false)
	expect(frames.size).toBe(1)
	mediator(1, 'Ready!', true)
	expect(onLoadProgress).toHaveBeenLastCalledWith(1, 'Ready!', true)
	expect(frames.size).toBe(0)
})

test('the global loader finishes immediately when the app is ready', () => {
	jest.resetModules()
	const { setLoadProgress, getLoadProgress } = require('../source/dom/load-progress.js')
	setLoadProgress(0.8, 'Preparing')
	setLoadProgress(1, 'Ready!', true)
	expect(getLoadProgress()).toBe(100)
	expect(document.querySelector('progress').getAttribute('value')).toBe('1')
	expect(document.querySelector('progress').parentNode.dataset.loaded).toBe('true')
})

test('camera connection instructions persist across loading updates', () => {
	jest.resetModules()
	const { setLoadProgress, setLoadWaitingMessage } = require('../source/dom/load-progress.js')
	const message = 'Connect a camera to continue.'
	setLoadWaitingMessage(message)
	setLoadProgress(0.5, 'Loading...')
	expect(document.querySelector('label').textContent).toBe(message)
	setLoadWaitingMessage()
	setLoadProgress(1, 'Ready!', true)
	expect(document.querySelector('label').textContent).not.toContain(message)
})

test('waiting action button is shown while waiting for media and cleared afterwards', () => {
	jest.resetModules()
	const { setLoadWaitingMessage } = require('../source/dom/load-progress.js')
	const onClick = jest.fn()
	setLoadWaitingMessage('No camera found.', { label: 'Upload video or image', onClick })
	const button = document.querySelector('.load-waiting-action')
	expect(button).not.toBeNull()
	expect(button.textContent).toBe('Upload video or image')
	button.click()
	expect(onClick).toHaveBeenCalledTimes(1)
	setLoadWaitingMessage('')
	expect(document.querySelector('.load-waiting-action')).toBeNull()
})
