import { HotkeyManager } from '@tanstack/hotkeys'
import { registerAppHotkey } from '../source/hardware/keyboard/app-hotkeys.js'
import { addKeyboardEvents } from '../source/interface-keyboard.js'

const key = (target, options) => {
	const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options })
	target.dispatchEvent(event)
	return event
}

afterEach(() => {
	HotkeyManager.resetInstance()
	document.documentElement.classList.remove('a11y-disableShortcuts')
	document.body.innerHTML = ''
})

test('logical commands follow the character and ignore composition, repeats and handled events', () => {
	const run = jest.fn()
	const dispose = registerAppHotkey('B', run)
	key(window, { key: 'b', code: 'KeyN' })
	expect(run).toHaveBeenCalledTimes(1)
	key(window, { key: 'b', code: 'KeyB', repeat: true })
	key(window, { key: 'b', code: 'KeyB', isComposing: true })
	key(window, { key: 'b', code: 'KeyB', keyCode: 229 })
	const handled = new KeyboardEvent('keydown', { key: 'b', cancelable: true })
	handled.preventDefault()
	window.dispatchEvent(handled)
	expect(run).toHaveBeenCalledTimes(1)
	dispose()
	expect(key(window, { key: 'b' }).defaultPrevented).toBe(false)
})

test.each([
	['windows', 'K', 'k'], ['mac', 'K', 'k'],
	['windows', ',', ','], ['mac', ',', ','],
])('modifier shortcut on %s (%s) yields to fields, overlays and extra modifiers', (platform, binding, character) => {
	document.body.innerHTML = '<button id="owner"></button><input><dialog></dialog>'
	const run = jest.fn()
	registerAppHotkey(`Mod+${binding}`, run, { platform, owner: document.getElementById('owner') })
	const modifier = platform === 'mac' ? { metaKey: true } : { ctrlKey: true }
	key(document.body, { key: character, ...modifier })
	expect(run).toHaveBeenCalledTimes(1)
	key(document.querySelector('input'), { key: character, ...modifier })
	key(document.body, { key: character, ...modifier, altKey: true })
	document.querySelector('dialog').open = true
	key(document.body, { key: character, ...modifier })
	expect(run).toHaveBeenCalledTimes(1)
})

test('trial operational commands fire once, pause by mode and preference, and leave native fields alone', () => {
	document.body.innerHTML = '<button id="button-percussion">Beats</button><input id="editor">'
	const run = jest.fn()
	document.querySelector('button').addEventListener('click', run)
	const application = { setInputStatus: jest.fn(), getAudioContext: () => ({}), loadAudioSample: jest.fn(), playAudioSample: jest.fn() }
	const keyboard = addKeyboardEvents(application)
	key(document.body, { key: 'b', code: 'KeyB' })
	expect(run).toHaveBeenCalledTimes(1)
	key(document.querySelector('input'), { key: 'b', code: 'KeyB' })
	document.documentElement.classList.add('a11y-disableShortcuts')
	expect(key(document.body, { key: 'b', code: 'KeyB' }).defaultPrevented).toBe(false)
	document.documentElement.classList.remove('a11y-disableShortcuts')
	key(window, { key: 'F2', code: 'F2' })
	key(window, { key: 'b', code: 'KeyB' })
	expect(run).toHaveBeenCalledTimes(1)
	window.dispatchEvent(new Event('blur'))
	keyboard.dispose()
})
