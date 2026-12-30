import catalogue from '../source/locales/catalogue.cjs'
import { render } from 'pug'
import { DEVICE_STATUSES } from '../source/dom/device-connection.js'
import { describeMIDIMessage, describeKeys, noteName } from '../source/dom/device-drivers.js'

// Render the real card for a catalogue entry, inside the section that holds the "Connected now" line
const renderCards = (...ids) => {
	document.body.innerHTML = render([
		'include /partials/integrations/card.pug',
		'include /partials/integrations/catalogue.pug',
		'section#integration',
		'  p(data-connected-summary role="status")',
		`  each guide in integrationGuides.filter(item => ${JSON.stringify(ids)}.includes(item.id))`,
		'    +integrationCard(guide)',
		'      +deviceConnectionFor(guide)',
	].join('\n'), { t: catalogue.createTranslator('en'), basedir: 'source', filename: 'source/device-card.pug' })
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
const connectionOf = id => document.querySelector(`#${id} device-connection`)
const outputOf = id => connectionOf(id).querySelector('[data-output-text]').textContent
const press = (target, init) => {
	target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
}

afterEach(() => {
	document.body.innerHTML = ''
	delete navigator.requestMIDIAccess
	delete navigator.getGamepads
})

test('statuses are the four connection states', () => {
	expect(DEVICE_STATUSES).toEqual(['disconnected', 'connecting', 'connected', 'disconnecting'])
})

test('a keyboard listens once Connect is pressed, connects on its first key press, mirrors that on its card and cannot be disconnected here', async () => {
	renderCards('qwerty-keyboards')
	await settle()
	const connection = connectionOf('qwerty-keyboards')
	const button = connection.querySelector('[data-connect]')
	expect(connection.status).toBe('disconnected')
	expect(button.disabled).toBe(false)
	const listen = connection.querySelector('[data-listen]')
	expect(listen.hidden).toBe(true)

	button.click()
	expect(connection.status).toBe('connecting')
	expect(listen.hidden).toBe(false)
	const pad = connection.querySelector('.device-connection-pad')
	expect(document.activeElement).toBe(pad)

	press(pad, { key: 'a', code: 'KeyA', shiftKey: true })
	expect(connection.status).toBe('connected')
	expect(outputOf('qwerty-keyboards')).toBe('You pressed Shift + A')
	expect(button.textContent).toBe('Disconnect')
	expect(button.disabled).toBe(true)
	expect(document.querySelector('#qwerty-keyboards').dataset.status).toBe('connected')
	expect(document.querySelector('#qwerty-keyboards summary [data-device-status]').textContent).toBe('Connected')
	expect(document.querySelector('[data-connected-summary]').textContent).toBe('Connected now: QWERTY Keyboards.')
})

test('Tab still leaves the key test area', async () => {
	renderCards('qwerty-keyboards')
	await settle()
	const pad = connectionOf('qwerty-keyboards').querySelector('.device-connection-pad')
	const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
	pad.dispatchEvent(tab)
	expect(tab.defaultPrevented).toBe(false)
	expect(connectionOf('qwerty-keyboards').status).toBe('disconnected')
})

test('Cosmo Dots light the matching dot and name its note; other keys explain what Dots send', async () => {
	renderCards('cosmo-dots')
	await settle()
	const connection = connectionOf('cosmo-dots')
	const pad = connection.querySelector('.device-connection-pad')
	press(pad, { key: 'x', code: 'KeyX' })
	expect(connection.status).toBe('disconnected')
	expect(outputOf('cosmo-dots')).toMatch(/send the numbers 1 to 9/)
	// The dots are for testing, so they only appear once a Dot has connected
	expect(connection.querySelector('[data-test]').hidden).toBe(true)
	press(pad, { key: '3', code: 'Digit3' })
	expect(connection.status).toBe('connected')
	expect(connection.querySelector('[data-test]').hidden).toBe(false)
	expect(outputOf('cosmo-dots')).toBe('Dot 3 plays E in Notes mode')
	expect(connection.querySelector('[data-key="Digit3"]').hasAttribute('data-active')).toBe(true)
})

test('a gamepad is found when the browser reveals it, then reports its buttons', async () => {
	const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
	const pad = { index: 0, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)', buttons, axes: [0, 0, 0, 0] }
	let pads = []
	navigator.getGamepads = () => pads
	renderCards('gamepads')
	await settle()
	const connection = connectionOf('gamepads')
	expect(connection.status).toBe('disconnected')

	expect(connection.querySelector('[data-test]').hidden).toBe(true)
	pads = [pad]
	dispatchEvent(new Event('gamepadconnected'))
	expect(connection.status).toBe('connected')
	expect(connection.querySelector('[data-test]').hidden).toBe(false)
	expect(outputOf('gamepads')).toMatch(/^Xbox Wireless Controller connected/)
	expect(connection.querySelector('[data-connect]').disabled).toBe(true)

	document.querySelector('#gamepads').open = true
	buttons[0] = { pressed: true, value: 1 }
	await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
	expect(outputOf('gamepads')).toBe('A / Cross (button 0) on Xbox Wireless Controller')
	expect(connection.querySelector('.device-connection-buttons li').hasAttribute('data-active')).toBe(true)

	pads = []
	dispatchEvent(new Event('gamepaddisconnected'))
	expect(connection.status).toBe('disconnected')
	expect(connection.querySelector('[data-test]').hidden).toBe(true)
	connection.remove()
})

// The page shares one MIDI access, so the refused request runs before the granted one
test('a blocked MIDI request returns to disconnected with advice', async () => {
	navigator.requestMIDIAccess = jest.fn(async () => { throw Object.assign(new Error('denied'), { name: 'SecurityError' }) })
	const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
	try {
		renderCards('arcana-strum')
		await settle()
		connectionOf('arcana-strum').querySelector('[data-connect]').click()
		await settle()
		expect(connectionOf('arcana-strum').status).toBe('disconnected')
		expect(outputOf('arcana-strum')).toMatch(/MIDI access was blocked/)
	} finally { warn.mockRestore() }
})

test('MIDI connects on request, lists inputs and describes incoming notes, and can stop listening', async () => {
	const input = new EventTarget()
	Object.assign(input, { id: 'in-1', name: 'Keystation 49', state: 'connected' })
	const access = Object.assign(new EventTarget(), { inputs: new Map([['in-1', input]]), outputs: new Map() })
	navigator.requestMIDIAccess = jest.fn(async () => access)
	renderCards('midi-instruments')
	await settle()
	const connection = connectionOf('midi-instruments')
	// Nothing was granted before, so loading the page never asks
	expect(navigator.requestMIDIAccess).not.toHaveBeenCalled()

	connection.querySelector('[data-connect]').click()
	await settle()
	expect(navigator.requestMIDIAccess).toHaveBeenCalledWith({ sysex: false })
	expect(connection.status).toBe('connected')
	expect(connection.querySelector('.device-connection-ports').textContent).toContain('Keystation 49')

	const message = new Event('midimessage')
	message.data = new Uint8Array([0x90, 60, 100])
	input.dispatchEvent(message)
	expect(outputOf('midi-instruments')).toBe('Keystation 49: Note on C4, velocity 100, channel 1')

	connection.querySelector('[data-connect]').click()
	await settle()
	expect(connection.status).toBe('disconnected')
	expect(connection.querySelector('[data-connect]').textContent).toBe('Connect')
})

test('a browser without MIDI disables Connect and says why', async () => {
	renderCards('midi-instruments')
	await settle()
	expect(connectionOf('midi-instruments').querySelector('[data-connect]').disabled).toBe(true)
	expect(outputOf('midi-instruments')).toMatch(/cannot use MIDI/)
})

test('MIDI and key descriptions read plainly', () => {
	expect(noteName(69)).toBe('A4')
	expect(describeMIDIMessage([0x91, 64, 0])).toBe('Note off E4, channel 2')
	expect(describeMIDIMessage([0xb0, 1, 64])).toBe('Control change 1 = 64, channel 1')
	expect(describeMIDIMessage([0xf8])).toBeNull()
	expect(describeKeys({ key: 'F13', code: 'F13', ctrlKey: true, altKey: true })).toBe('Ctrl + Alt + F13')
	expect(describeKeys({ key: ' ', code: 'Space' })).toBe('Space')
})
