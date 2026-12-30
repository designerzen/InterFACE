import { showMIDIDeviceGuide } from '../source/dom/ui.midi-device-guide.js'
import { getMIDIDeviceIntegration, INTEGRATION_NOTES, setMIDIDeviceIntegration } from '../source/audio/midi/midi-device-integration.js'
import { setToast } from '../source/dom/tooltips.js'

jest.mock('../source/dom/tooltips.js', () => ({ setToast: jest.fn() }))

// The device catalogue is a static file; these tests run without it
globalThis.fetch ??= jest.fn(() => Promise.reject(new Error('offline')))

const people = [
	{ name: 'Ada', playerNumber: 0 },
	{ name: 'Grace', playerNumber: 1 },
]

const submit = (dialog, value) => {
	const button = dialog.querySelector(`button[value="${value}"]`)
	const event = new Event('submit', { cancelable: true })
	Object.defineProperty(event, 'submitter', { value: button })
	dialog.querySelector('form').dispatchEvent(event)
}

afterEach(() => {
	document.body.innerHTML = ''
	localStorage.clear()
})

test('guides a new input and saves who it augments', async () => {
	const input = { id: 'strum-in', name: 'Guide Strum', manufacturer: 'Arcana' }
	showMIDIDeviceGuide({ input }, people)

	const dialog = document.querySelector('dialog.midi-device-guide')
	expect(dialog.hasAttribute('open')).toBe(true)
	expect(dialog.querySelector('h2').textContent).toBe('Guide Strum connected')
	expect(dialog.querySelector('[name="midi-guide-mode"]:checked').value).toBe(INTEGRATION_NOTES)

	dialog.querySelector('[name="midi-guide-person"][value="1"]').checked = true
	submit(dialog, 'save')

	expect(getMIDIDeviceIntegration(input)).toEqual({ mode: INTEGRATION_NOTES, people: [1], channel: 'all', echoes: true, drums: true, configured: true })
	expect(setToast).toHaveBeenCalledWith('Guide Strum connected · Play its notes · Grace')
})

test('loop protection is on for a device that can be sent notes, and can be switched off', async () => {
	const input = { id: 'echo-in', name: 'Echo Keys', manufacturer: 'Acme' }
	const output = { id: 'echo-out', name: 'Echo Keys', manufacturer: 'Acme' }
	showMIDIDeviceGuide({ input, output }, people)

	const dialog = document.querySelector('dialog.midi-device-guide')
	const echo = dialog.querySelector('[name="midi-guide-echo"]')
	expect(echo.checked).toBe(true)
	echo.checked = false
	submit(dialog, 'save')

	expect(getMIDIDeviceIntegration(input).echoes).toBe(false)
})

test('does not offer loop protection for a device PhotoSYNTH cannot send to', async () => {
	showMIDIDeviceGuide({ input: { id: 'solo-in', name: 'Solo Pads', manufacturer: 'Acme' } }, people)
	expect(document.querySelector('[name="midi-guide-echo"]')).toBeNull()
})

test('Done on a device that only receives does not silence its notes', () => {
	const output = { id: 'module-out', name: 'Sound Module', manufacturer: 'Acme' }
	showMIDIDeviceGuide({ output }, people)
	submit(document.querySelector('dialog.midi-device-guide'), 'seen')
	expect(getMIDIDeviceIntegration({ name: 'Sound Module', manufacturer: 'Acme' })).toMatchObject({ mode: INTEGRATION_NOTES, configured: false })
})

test('keeps identical devices on Windows apart', () => {
	setMIDIDeviceIntegration({ name: 'MPK mini 3', manufacturer: 'Akai' }, { mode: INTEGRATION_NOTES, people: [0] })
	expect(getMIDIDeviceIntegration({ name: '2- MPK mini 3', manufacturer: 'Akai' }).configured).toBe(false)
})

test('disables player selection when Monitor only mode is chosen and restores focus on close', async () => {
	const trigger = document.createElement('button')
	trigger.textContent = 'Open'
	document.body.append(trigger)
	trigger.focus()

	const input = { id: 'mode-in', name: 'Mode Keys', manufacturer: 'Acme' }
	showMIDIDeviceGuide({ input }, people)

	const dialog = document.querySelector('dialog.midi-device-guide')
	const peopleFieldset = dialog.querySelector('.midi-device-guide-people')
	expect(peopleFieldset.disabled).toBe(false)

	const monitorRadio = dialog.querySelector('[name="midi-guide-mode"][value="monitor"]')
	monitorRadio.checked = true
	monitorRadio.dispatchEvent(new Event('change', { bubbles: true }))
	expect(peopleFieldset.disabled).toBe(true)

	const notesRadio = dialog.querySelector('[name="midi-guide-mode"][value="notes"]')
	notesRadio.checked = true
	notesRadio.dispatchEvent(new Event('change', { bubbles: true }))
	expect(peopleFieldset.disabled).toBe(false)

	dialog.removeAttribute('open')
	dialog.dispatchEvent(new Event('close'))
	await new Promise(resolve => setTimeout(resolve))
	expect(document.activeElement).toBe(trigger)
})
