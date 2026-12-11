import { STREAM_DECK_BINDINGS, getStreamDeckBinding, getStreamDeckCommand } from '../source/hardware/streamdeck/commands.js'
import { createStreamDeckKeyboardHandler } from '../source/hardware/streamdeck/streamdeck.js'

const eventFor = (id, extra = {}) => {
	const binding = getStreamDeckBinding(id)
	return { code: binding.code, ctrlKey: binding.ctrl, shiftKey: binding.shift,
		altKey: binding.alt, metaKey: false, ...extra }
}
const handlerFor = application => createStreamDeckKeyboardHandler(application, {
	selectKeyboardMode: jest.fn(() => ({ label: 'Mode' })), shiftNumericOctave: jest.fn(),
})

test('hidden commands have unique, reversible bindings and fill all 48 Ctrl/Shift slots first', () => {
	expect(new Set(STREAM_DECK_BINDINGS.map(binding => `${binding.code}:${binding.ctrl}:${binding.shift}:${binding.alt}`)).size)
		.toBe(STREAM_DECK_BINDINGS.length)
	expect(STREAM_DECK_BINDINGS.slice(0, 48).every(binding => !binding.alt)).toBe(true)
	for (const binding of STREAM_DECK_BINDINGS) {
		expect(getStreamDeckCommand(eventFor(binding.id))).toBe(binding.id)
		expect(getStreamDeckCommand(eventFor(binding.id, { metaKey: true }))).toBeNull()
	}
})

test('explicit beat and quantise controls are idempotent in either state', () => {
	document.body.innerHTML = '<input type="checkbox" id="button-percussion"><input type="checkbox" id="button-quantise">'
	const handler = handlerFor({})
	for (const [prefix, id] of [['beat', 'button-percussion'], ['quantise', 'button-quantise']]) {
		for (const value of [true, true, false, false]) {
			const event = eventFor(`dedicated:${prefix}${value ? 'On' : 'Off'}`)
			expect(handler.handleKeyDown(event)).toBe(true)
			handler.handleKeyUp(event)
			expect(document.getElementById(id).checked).toBe(value)
		}
	}
})

test('commands suppress repeats and release correctly after modifiers are lifted', () => {
	const application = { clock: { BPM: 120 }, setBPM: jest.fn(), setInputStatus: jest.fn() }
	const handler = handlerFor(application)
	const event = eventFor('dedicated:tempoUp5')
	handler.handleKeyDown(event)
	handler.handleKeyDown({ ...event, repeat: true })
	expect(application.setBPM).toHaveBeenCalledTimes(1)
	expect(application.setBPM).toHaveBeenCalledWith(125)
	expect(handler.handleKeyUp({ ...event, ctrlKey: false, shiftKey: false, altKey: false })).toBe(true)
	handler.handleKeyDown(event)
	expect(application.setBPM).toHaveBeenCalledTimes(2)
	handler.reset()
	expect(handler.handleKeyUp(event)).toBe(false)
})

test('COSMO bank buttons call the sample player directly', () => {
	const application = { cosmosSamplePlayer: {
		previousBank: jest.fn(() => ({ label: 'Previous' })),
		nextBank: jest.fn(() => ({ label: 'Next' })),
	} }
	const handler = handlerFor(application)
	for (const code of ['Digit6', 'Digit7']) {
		const event = eventFor(`primary:${code}`)
		handler.handleKeyDown(event)
		handler.handleKeyUp(event)
	}
	expect(application.cosmosSamplePlayer.previousBank).toHaveBeenCalledTimes(1)
	expect(application.cosmosSamplePlayer.nextBank).toHaveBeenCalledTimes(1)
})
