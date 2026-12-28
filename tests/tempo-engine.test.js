jest.mock('netronome', () => ({ tapTempo: () => () => ({ available: false }), TIMER_TYPE_AUDIO_WORKLET: 'audio-worklet' }))
jest.mock('../source/timing/timer-workers.js', () => ({
	TIMING_WORKERS: { 'set-timeout': jest.fn(), 'set-interval': jest.fn(), rolling: jest.fn() }
}))

import pug from 'pug'
import catalogue from '../source/locales/catalogue.cjs'
import { TIMING_WORKERS } from '../source/timing/timer-workers.js'

const t = catalogue.createTranslator('en')
import { setupTempoInterface, updateTempo, connectTempoControls } from '../source/dom/ui.tempo.js'

const setup = () => {
	document.body.innerHTML = `${pug.renderFile('source/partials/tempo-panel.pug', { t })}<input type="checkbox" id="timer-toggle"><input type="range" id="timing-step">`
	const timer = {
		BPM: 90, swing: 0, totalBars: 16, isRunning: true, audioContext: {},
		setTimingWorker: jest.fn(async () => ({})),
		setTimingWorklet: jest.fn(async () => ({})),
		startTimer: jest.fn(async () => {})
	}
	setupTempoInterface(timer)
	const select = document.getElementById('tempo-worker')
	const choose = value => {
		select.value = value
		return select.onchange()
	}
	return { timer, select, choose }
}

beforeEach(() => {
	jest.spyOn(console, 'warn').mockImplementation(() => {})
	jest.spyOn(console, 'log').mockImplementation(() => {})
	jest.spyOn(console, 'info').mockImplementation(() => {})
})
afterEach(() => jest.restoreAllMocks())

test('the engine list matches the timing sources the app can load', () => {
	const { select } = setup()
	expect([...select.options].map(option => option.value)).toEqual(['audio-worklet', 'set-timeout', 'set-interval', 'rolling'])
	expect(select.value).toBe('audio-worklet')
})

test.each(['set-timeout', 'set-interval', 'rolling'])('%s switches the clock to its worker', async type => {
	const { timer, choose } = setup()
	await choose(type)
	expect(timer.setTimingWorker).toHaveBeenCalledWith(TIMING_WORKERS[type])
	expect(timer.setTimingWorklet).not.toHaveBeenCalled()
})

test('the audio worklet can be chosen again after a worker', async () => {
	const { timer, choose } = setup()
	await choose('rolling')
	await choose('audio-worklet')
	expect(timer.setTimingWorklet).toHaveBeenCalledWith('audio-worklet', '', timer.audioContext)
})

test('a worker that fails to load restores the previous engine and keeps time running', async () => {
	const { timer, select, choose } = setup()
	await choose('set-interval')
	timer.setTimingWorker.mockResolvedValueOnce(null)
	await choose('rolling')
	expect(select.value).toBe('set-interval')
	expect(timer.setTimingWorker).toHaveBeenLastCalledWith(TIMING_WORKERS['set-interval'])
	expect(timer.startTimer).toHaveBeenCalledTimes(1)
})

test('queued engine changes keep a running clock running', async () => {
	const { timer, choose } = setup()
	// like netronome: replacing an engine stops the clock, and it reads as running
	// again only when the new engine acknowledges its start, which comes later
	const restartedWith = []
	timer.setTimingWorker.mockImplementation(async worker => {
		const wasRunning = timer.isRunning
		timer.isRunning = false
		await Promise.resolve()
		if (wasRunning) restartedWith.push(worker)
		return {}
	})
	const first = choose('set-timeout')
	const second = choose('rolling')
	await Promise.all([first, second])
	expect(restartedWith).toEqual([TIMING_WORKERS['set-timeout'], TIMING_WORKERS.rolling])

	// once the queue empties, a stopped clock stays stopped
	timer.isRunning = false
	restartedWith.length = 0
	await choose('set-interval')
	expect(restartedWith).toEqual([])
})

test('updateTempo writes the tempo input and ignores a page without one', () => {
	document.body.innerHTML = ''
	expect(() => updateTempo(120)).not.toThrow()
	document.body.innerHTML = '<input id="input-tempo">'
	updateTempo(120)
	expect(document.getElementById('input-tempo').getAttribute('value')).toBe('120')
})

test('connectTempoControls reports the chosen tempo as a number', () => {
	document.body.innerHTML = '<select id="select-tempo"><option value="90">90</option><option value="128">128</option></select>'
	const callback = jest.fn()
	connectTempoControls(callback)
	const select = document.getElementById('select-tempo')
	select.value = '128'
	select.dispatchEvent(new Event('change'))
	expect(callback).toHaveBeenCalledWith(128)
})

test('turning MIDI clock sync off hands the beat back to the internal timer', () => {
	const { timer } = setup()
	timer.bypass = jest.fn()
	const checkbox = document.getElementById('tempo-midi-synch')
	document.querySelector('.form-tempo').setAttribute('disabled', true)
	checkbox.checked = false
	checkbox.onchange()
	expect(timer.bypass).toHaveBeenCalledWith(false)
	expect(document.getElementById('timing-feedback').innerText).toBe('Internal Clock')
	expect(document.querySelector('.form-tempo').hasAttribute('disabled')).toBe(false)
})
