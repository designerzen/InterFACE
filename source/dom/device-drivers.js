/**
 * Drivers for <device-tester>. Each takes the tester element and returns:
 *   automatic   true when the device connects by itself, so it cannot be disconnected here
 *   unsupported true when this browser cannot reach the device at all
 *   idleMessage what to show when nothing has been found yet
 *   detect()    look for an already allowed device without prompting
 *   connect()   ask for access or wait for the device; call tester.setStatus('connected') once found
 *   disconnect() release the device
 *   destroy()   remove listeners when the tester leaves the page
 *   describeError(error) friendly text for a failed connect
 */

// ---------------------------------------------------------------- helpers

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
export const noteName = note => `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`

/** Plain-language description of a MIDI message */
export const describeMIDIMessage = data => {
	const [status = 0, data1 = 0, data2 = 0] = data
	const type = status & 0xf0
	const channel = (status & 0x0f) + 1
	switch (type) {
		case 0x90: return data2 > 0
			? `Note on ${noteName(data1)}, velocity ${data2}, channel ${channel}`
			: `Note off ${noteName(data1)}, channel ${channel}`
		case 0x80: return `Note off ${noteName(data1)}, channel ${channel}`
		case 0xb0: return `Control change ${data1} = ${data2}, channel ${channel}`
		case 0xc0: return `Program change ${data1 + 1}, channel ${channel}`
		case 0xe0: return `Pitch bend ${((data2 << 7) | data1) - 8192}, channel ${channel}`
		case 0xd0: return `Pressure ${data1}, channel ${channel}`
		default: return null // clock, active sensing and other system messages are not useful here
	}
}

const MODIFIERS = [['ctrlKey', 'Ctrl'], ['altKey', 'Alt'], ['shiftKey', 'Shift'], ['metaKey', 'Meta']]
/** "Ctrl + Shift + F13" */
export const describeKeys = event => {
	const key = event.key === ' ' ? 'Space' : event.key?.length === 1 ? event.key.toUpperCase() : event.key
	const held = MODIFIERS.filter(([property, label]) => event[property] && key !== label && key !== 'Control').map(([, label]) => label)
	return [...held, key || event.code].join(' + ')
}

const el = (tag, properties = {}, children = []) => {
	const element = Object.assign(document.createElement(tag), properties)
	element.append(...children)
	return element
}

/** Replace a list's items with one per label, or show a single empty-state item */
const fillList = (list, labels, empty) => {
	list.replaceChildren(...(labels.length ? labels : [empty]).map(label => el('li', { textContent: label })))
}

// ---------------------------------------------------------------- MIDI

let midiAccessRequest = null
/**
 * Share one MIDIAccess between testers. Without `ask`, only returns access the
 * person granted before, so loading the page never shows a permission prompt.
 */
const getMIDIAccess = async ask => {
	if (midiAccessRequest) return midiAccessRequest
	if (!ask) {
		const permission = await navigator.permissions?.query({ name: 'midi' }).catch(() => null)
		if (permission?.state !== 'granted') return null
	}
	midiAccessRequest = navigator.requestMIDIAccess({ sysex: false })
	midiAccessRequest.catch(() => { midiAccessRequest = null })
	return midiAccessRequest
}

const midiUnsupported = tester => {
	const unsupported = !navigator.requestMIDIAccess
	if (unsupported) tester.report('This browser cannot use MIDI. Try Chrome, Edge or Firefox, or the PhotoSYNTH desktop app.')
	return unsupported
}

const describeMIDIError = error => error?.name === 'SecurityError' || error?.name === 'NotAllowedError'
	? 'MIDI access was blocked. Allow MIDI for this site in your browser settings, then press Connect.'
	: `MIDI could not start: ${error?.message ?? error}`

/** Listen to MIDI inputs, optionally only those whose name matches */
const createMIDIInputDriver = (tester, { matches = () => true, missing, found }) => {
	const unsupported = midiUnsupported(tester)
	const ports = el('ul', { className: 'device-tester-ports' })
	tester.gadgets?.prepend(el('p', { className: 'device-tester-label', textContent: 'MIDI inputs' }), ports)
	let access = null
	let listening = false

	const inputs = () => [...(access?.inputs.values() ?? [])].filter(port => port.state !== 'disconnected')
	const onMessage = event => {
		const description = describeMIDIMessage(event.data)
		if (description) tester.report(`${event.target.name}: ${description}`)
	}
	const refresh = () => {
		const all = inputs()
		fillList(ports, all.map(port => matches(port) ? `${port.name} ✓` : port.name), 'None found')
		if (!listening) return
		const matching = all.filter(matches)
		for (const port of all) port.removeEventListener('midimessage', onMessage)
		for (const port of matching) port.addEventListener('midimessage', onMessage)
		if (matching.length && tester.status !== 'connected') {
			tester.setStatus('connected', found(matching))
		} else if (!matching.length && tester.status !== 'disconnected') {
			tester.setStatus('disconnected', missing(all))
		} else if (!matching.length) {
			tester.report(missing(all))
		}
	}
	const start = async ask => {
		access = await getMIDIAccess(ask)
		if (!access) return
		listening = true
		access.addEventListener('statechange', refresh)
		refresh()
	}

	return {
		unsupported,
		idleMessage: 'Press Connect and allow MIDI access to look for your device.',
		detect: () => unsupported ? null : start(false),
		connect: () => start(true),
		disconnect() {
			listening = false
			for (const port of inputs()) port.removeEventListener('midimessage', onMessage)
			tester.report('Stopped listening. Press Connect to listen again.')
		},
		destroy() {
			access?.removeEventListener('statechange', refresh)
			for (const port of inputs()) port.removeEventListener('midimessage', onMessage)
		},
		describeError: describeMIDIError,
	}
}

/** Send a test note to a chosen MIDI output, such as a virtual port for a DAW */
const createMIDIOutputDriver = tester => {
	const unsupported = midiUnsupported(tester)
	const id = `${tester.closest('details')?.id ?? 'midi'}-output-port`
	const select = el('select', { id, disabled: true })
	const send = el('button', { type: 'button', className: 'device-tester-button', textContent: 'Send test note', disabled: true })
	tester.gadgets?.prepend(el('div', { className: 'device-tester-field' }, [
		el('label', { htmlFor: id, textContent: 'MIDI output' }), select, send,
	]))
	let access = null
	let listening = false
	const outputs = () => [...(access?.outputs.values() ?? [])].filter(port => port.state !== 'disconnected')

	const refresh = () => {
		const all = outputs()
		const chosen = select.value
		select.replaceChildren(...all.map(port => el('option', { value: port.id, textContent: port.name })))
		if (all.some(port => port.id === chosen)) select.value = chosen
		const virtual = all.find(port => /iac|loopmidi|virtual|bus/i.test(port.name))
		if (!chosen && virtual) select.value = virtual.id
		select.disabled = send.disabled = !listening || !all.length
		if (!listening) return
		if (all.length && tester.status !== 'connected') {
			tester.setStatus('connected', `Found ${all.length} MIDI output${all.length === 1 ? '' : 's'}. Choose your virtual port and send a test note.`)
		} else if (!all.length) {
			if (tester.status !== 'disconnected') tester.setStatus('disconnected')
			tester.report('No MIDI outputs found. Create a virtual MIDI port, then reload this page.')
		}
	}
	const start = async ask => {
		access = await getMIDIAccess(ask)
		if (!access) return
		listening = true
		access.addEventListener('statechange', refresh)
		refresh()
	}
	send.addEventListener('click', () => {
		const port = access?.outputs.get(select.value)
		if (!port) return
		port.send([0x90, 60, 100])
		port.send([0x80, 60, 0], performance.now() + 500)
		tester.report(`Sent ${noteName(60)} to ${port.name}. Check that your app's MIDI input meter moved.`)
	})

	return {
		unsupported,
		idleMessage: 'Press Connect and allow MIDI access to list your MIDI outputs.',
		detect: () => unsupported ? null : start(false),
		connect: () => start(true),
		disconnect() {
			listening = false
			select.disabled = send.disabled = true
			tester.report('Disconnected. Press Connect to send test notes again.')
		},
		destroy: () => access?.removeEventListener('statechange', refresh),
		describeError: describeMIDIError,
	}
}

// ---------------------------------------------------------------- camera

const createCameraDriver = tester => {
	const unsupported = !navigator.mediaDevices?.getUserMedia
	if (unsupported) tester.report('This browser cannot use cameras. Try a current version of Chrome, Edge, Firefox or Safari.')
	const video = el('video', { muted: true, playsInline: true, autoplay: true, hidden: true, className: 'device-tester-preview' })
	video.setAttribute('aria-label', 'Camera preview')
	const id = `${tester.closest('details')?.id ?? 'camera'}-camera-choice`
	const select = el('select', { id })
	const field = el('div', { className: 'device-tester-field', hidden: true }, [el('label', { htmlFor: id, textContent: 'Camera' }), select])
	const toggle = el('button', { type: 'button', className: 'device-tester-button', textContent: 'Show preview', hidden: true })
	tester.gadgets?.prepend(field, toggle, video)
	let stream = null

	const cameras = async () => (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput')
	const stop = () => {
		stream?.getTracks().forEach(track => track.stop())
		stream = null
		video.srcObject = null
		video.hidden = true
		toggle.textContent = 'Show preview'
	}
	const listCameras = async () => {
		const found = await cameras()
		select.replaceChildren(...found.map((camera, index) => el('option', { value: camera.deviceId, textContent: camera.label || `Camera ${index + 1}` })))
		field.hidden = found.length < 2
		return found
	}
	const preview = async () => {
		stop()
		const deviceId = select.value
		stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId: { exact: deviceId } } : true, audio: false })
		video.srcObject = stream
		video.hidden = false
		toggle.hidden = false
		toggle.textContent = 'Hide preview'
		const [track] = stream.getVideoTracks()
		await listCameras()
		if (track) select.value = track.getSettings().deviceId ?? select.value
		tester.setStatus('connected', `Previewing ${track?.label || 'your camera'}. Press Disconnect to turn it off.`)
	}
	select.addEventListener('change', () => { if (stream) preview().catch(error => tester.report(describeCameraError(error))) })
	toggle.addEventListener('click', () => {
		if (stream) {
			stop()
			tester.report('Preview hidden. The camera is still ready for PhotoSYNTH.')
		} else {
			preview().catch(error => tester.report(describeCameraError(error)))
		}
	})
	const onDeviceChange = () => listCameras().catch(() => {})
	navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)
	addEventListener('pagehide', stop)

	return {
		unsupported,
		idleMessage: 'Press Connect to allow camera access and see a preview.',
		async detect() {
			if (unsupported) return
			const permission = await navigator.permissions?.query({ name: 'camera' }).catch(() => null)
			const found = await listCameras()
			if (!found.length) {
				tester.report('No camera found. Plug one in, or check that it is switched on.')
			} else if (permission?.state === 'granted') {
				// Allowed before, so the camera is ready without asking again; the preview stays off until asked for
				toggle.hidden = false
				tester.setStatus('connected', `Camera ready: ${found.map(camera => camera.label || 'camera').join(', ')}. Show the preview to check your view.`)
			}
		},
		connect: preview,
		disconnect: () => {
			stop()
			toggle.hidden = true
			tester.report('Camera off. Press Connect to preview it again.')
		},
		destroy() {
			stop()
			navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
			removeEventListener('pagehide', stop)
		},
		describeError: describeCameraError,
	}
}

const describeCameraError = error => ({
	NotAllowedError: 'Camera access was blocked. Allow the camera for this site in your browser settings, then press Connect.',
	NotFoundError: 'No camera found. Plug one in, or check that it is switched on.',
	NotReadableError: 'Another app is using the camera. Close it, then press Connect.',
	OverconstrainedError: 'That camera is not available. Choose another one.',
})[error?.name] ?? `The camera could not start: ${error?.message ?? error}`

// ---------------------------------------------------------------- gamepads

const GAMEPAD_BUTTONS = ['A / Cross', 'B / Circle', 'X / Square', 'Y / Triangle', 'Left bumper', 'Right bumper',
	'Left trigger', 'Right trigger', 'Back / Share', 'Start / Options', 'Left stick', 'Right stick',
	'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home']
const shortGamepadName = id => id.replace(/\s*\(.*\)\s*$/, '').trim() || id

const createGamepadDriver = tester => {
	const unsupported = typeof navigator.getGamepads !== 'function'
	if (unsupported) tester.report('This browser cannot read game controllers.')
	const keys = el('ol', { className: 'device-tester-keys device-tester-buttons' })
	keys.setAttribute('aria-label', 'Controller buttons')
	keys.append(...GAMEPAD_BUTTONS.map((label, index) => el('li', { textContent: String(index), title: label })))
	tester.gadgets?.prepend(keys)

	let frame = 0
	let waiting = 0
	const pressed = new Map()
	const sticks = new Map()
	const card = tester.closest('details')
	const pads = () => [...(navigator.getGamepads?.() ?? [])].filter(Boolean)

	const poll = () => {
		frame = requestAnimationFrame(poll)
		if (card && !card.open) return
		const lit = new Set()
		for (const pad of pads()) {
			pad.buttons.forEach((button, index) => {
				const down = button.pressed || button.value > 0.5
				const key = `${pad.index}:${index}`
				if (down) lit.add(index)
				if (down && !pressed.get(key)) {
					tester.report(`${GAMEPAD_BUTTONS[index] ?? `Button ${index}`} (button ${index}) on ${shortGamepadName(pad.id)}`)
				}
				pressed.set(key, down)
			})
			for (let stick = 0; stick + 1 < pad.axes.length && stick < 4; stick += 2) {
				const [x, y] = [pad.axes[stick], pad.axes[stick + 1]]
				const direction = Math.hypot(x, y) < 0.5 ? '' : Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up')
				const key = `${pad.index}:${stick}`
				if (direction && sticks.get(key) !== direction) {
					tester.report(`${stick === 0 ? 'Left' : 'Right'} stick ${direction} on ${shortGamepadName(pad.id)}`)
				}
				sticks.set(key, direction)
			}
		}
		for (const [index, item] of [...keys.children].entries()) item.toggleAttribute('data-active', lit.has(index))
	}
	const update = () => {
		const connected = pads()
		if (connected.length) {
			clearTimeout(waiting)
			if (tester.status !== 'connected') {
				tester.setStatus('connected', `${connected.map(pad => shortGamepadName(pad.id)).join(', ')} connected. Press buttons and move the sticks.`)
			}
			if (!frame) poll()
		} else {
			cancelAnimationFrame(frame)
			frame = 0
			if (tester.status === 'connected') tester.setStatus('disconnected', 'Controller disconnected. Reconnect it and press a button.')
		}
	}
	addEventListener('gamepadconnected', update)
	addEventListener('gamepaddisconnected', update)

	return {
		automatic: true,
		unsupported,
		idleMessage: 'Connect your controller and press any button. Browsers only show a controller after a button press.',
		detect: () => unsupported ? null : update(),
		connect() {
			tester.report('Press any button on your controller…')
			update()
			waiting = setTimeout(() => {
				if (tester.status === 'connecting') tester.setStatus('disconnected', 'No controller found. Check it is paired or plugged in, then press Connect and a controller button.')
			}, 20000)
		},
		destroy() {
			cancelAnimationFrame(frame)
			clearTimeout(waiting)
			removeEventListener('gamepadconnected', update)
			removeEventListener('gamepaddisconnected', update)
		},
	}
}

// ---------------------------------------------------------------- keys: keyboards, Stream Deck, Cosmo

/**
 * Devices that type keys can only be heard while the page has focus, so these
 * testers listen on a focusable test pad. Tab still moves focus on as usual.
 */
const createKeyDriver = (tester, { prompt, handle }) => {
	const pad = el('button', { type: 'button', className: 'device-tester-pad', textContent: prompt })
	tester.gadgets?.prepend(pad)

	pad.addEventListener('keydown', event => {
		if (event.key === 'Tab') return
		if (event.key === 'Escape') { pad.blur(); return }
		event.preventDefault()
		if (event.repeat) return
		const message = handle(event)
		if (message === false) return
		if (tester.status !== 'connected' && message.connected) tester.setStatus('connected')
		tester.report(message.text)
	})
	// Enter and Space would otherwise click the pad
	pad.addEventListener('keyup', event => { if (event.key !== 'Tab') event.preventDefault() })
	pad.addEventListener('blur', () => {
		if (tester.status === 'connecting') tester.setStatus('disconnected', 'Select the test area, then press a key.')
	})

	return {
		automatic: true,
		idleMessage: 'Select the test area, then press a key.',
		connect() {
			pad.focus()
			tester.report('Listening… press a key.')
		},
	}
}

const createKeyboardDriver = tester => createKeyDriver(tester, {
	prompt: 'Select here, then type',
	handle: event => ({ connected: true, text: `You pressed ${describeKeys(event)}` }),
})

const createStreamDeckDriver = tester => {
	let getCommand = null
	import('../hardware/streamdeck/commands.js')
		.then(module => { getCommand = module.getStreamDeckCommand })
		.catch(error => console.warn('[device-tester] Stream Deck commands unavailable', error))
	return createKeyDriver(tester, {
		prompt: 'Select here, then press a Stream Deck key',
		handle(event) {
			const keys = describeKeys(event)
			const command = getCommand?.(event)
			if (command) {
				const [group, name] = command.split(':')
				const readable = name.replace(/^(Digit|Key)/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase()
				return { connected: true, text: `Stream Deck key received: ${group} ${readable} (${keys})` }
			}
			if (/^F(1[3-9]|2[0-4])$/.test(event.code || event.key)) {
				return { connected: true, text: `Received ${keys}, which the current PhotoSYNTH profile does not use. Import the latest profile.` }
			}
			return { connected: false, text: `That was ${keys} from a keyboard. Press a key on your Stream Deck with the PhotoSYNTH profile selected.` }
		},
	})
}

const createCosmoDriver = tester => {
	const timers = new Map()
	return createKeyDriver(tester, {
		prompt: 'Select here, then press each Dot',
		handle(event) {
			const number = /^(Digit|Numpad)([1-9])$/.exec(event.code)?.[2] ?? (/^[1-9]$/.test(event.key) ? event.key : null)
			if (!number) return { connected: false, text: `That was ${describeKeys(event)}. Cosmo Dots send the numbers 1 to 9.` }
			const dot = tester.querySelector(`[data-key="Digit${number}"]`)
			if (dot) {
				dot.setAttribute('data-active', '')
				clearTimeout(timers.get(dot))
				timers.set(dot, setTimeout(() => dot.removeAttribute('data-active'), 400))
			}
			const note = dot?.querySelector('.cosmo-note-name')?.textContent
			return { connected: true, text: `Dot ${number}${note ? ` plays ${note} in Notes mode` : ''}` }
		},
	})
}

// ---------------------------------------------------------------- Picade Plasma lights

const createPicadeDriver = tester => {
	const unsupported = !('serial' in navigator)
	if (unsupported) tester.report('Lights need Web Serial: use Chrome or Edge, or the PhotoSYNTH desktop app.')
	const flash = tester.querySelector('[data-flash]')
	let plasma = null
	let flashing = null

	const flashLights = async () => {
		if (!plasma?.connected || flashing) return
		const { PICADE_RAINBOW } = await import('../hardware/gamepad/picade-plasma-test.js')
		const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
		flashing = (async () => {
			const count = plasma.buttonCount
			tester.report('Lighting each button in turn…')
			for (let index = 0; index < count && plasma?.connected; index++) {
				plasma.light(index, PICADE_RAINBOW[index % PICADE_RAINBOW.length])
				await wait(180)
			}
			await wait(600)
			for (let index = count - 1; index >= 0 && plasma?.connected; index--) {
				plasma.light(index, null)
				await wait(80)
			}
			tester.report(`Lit ${count} buttons in order. If the order is wrong, use Configure lights.`)
		})().finally(() => { flashing = null })
		return flashing
	}
	flash?.addEventListener('click', flashLights)
	const onSerialDisconnect = () => {
		if (tester.status === 'connected') {
			if (flash) flash.disabled = true
			tester.setStatus('disconnected', 'The controller was unplugged. Reconnect it and press Connect.')
		}
	}
	navigator.serial?.addEventListener?.('disconnect', onSerialDisconnect)

	return {
		unsupported,
		idleMessage: 'Press Connect and choose your Picade controller.',
		async detect() {
			if (unsupported) return
			const { PicadePlasma } = await import('../hardware/gamepad/picade-plasma.js')
			const paired = await new PicadePlasma().getPairedPorts()
			if (paired.length) tester.report('Your controller was paired before. Press Connect to light it up.')
		},
		async connect() {
			const { PicadePlasma } = await import('../hardware/gamepad/picade-plasma.js')
			plasma = new PicadePlasma({ buttonCount: 16, playerCount: 2 })
			await plasma.connect()
			if (flash) flash.disabled = false
			tester.setStatus('connected', 'Connected.')
			flashLights()
		},
		async disconnect() {
			if (flash) flash.disabled = true
			await flashing
			await plasma?.disconnect()
			plasma = null
			tester.report('Lights off and disconnected.')
		},
		destroy: () => navigator.serial?.removeEventListener?.('disconnect', onSerialDisconnect),
		describeError(error) {
			return error?.name === 'NotFoundError' || /no port selected/i.test(String(error?.message))
				? 'No controller was chosen. Check it is plugged in by USB, then press Connect and choose it.'
				: error?.name === 'SecurityError'
					? 'The browser blocked the controller. Check this site’s serial device permission, then try again.'
					: 'PhotoSYNTH could not connect to the lights. Check the USB cable and try again.'
		},
	}
}

// ---------------------------------------------------------------- Looking Glass Portrait

const createLookingGlassDriver = tester => {
	const discover = async fresh => {
		const { createLookingGlassStartup, prepareLookingGlassIntegration } = await import('./looking-glass-integration.js')
		// Inside the app the shared startup also loads Portrait support; elsewhere only look for one
		const startup = !fresh && document.documentElement.classList.contains('app')
			? prepareLookingGlassIntegration()
			: createLookingGlassStartup({ loadRenderer: async () => {} })
		const result = await startup.discovery
		if (result.count > 0) {
			tester.setStatus('connected', result.count === 1 ? 'Portrait connected.' : `${result.count} Portrait displays connected.`)
		} else {
			if (tester.status !== 'disconnected') tester.setStatus('disconnected')
			tester.report(result.status === 'unavailable'
				? 'Could not look for a Portrait. Install and run Looking Glass Bridge, then press Connect.'
				: 'No Portrait found. Connect it by USB-C and HDMI, then press Connect to look again.')
		}
	}
	return {
		automatic: true,
		connectLabel: 'Look again',
		idleMessage: 'Connect your Portrait, then press Look again.',
		detect: () => discover(false),
		connect: () => discover(true),
	}
}

export const DEVICE_DRIVERS = Object.freeze({
	camera: createCameraDriver,
	'midi-in': tester => createMIDIInputDriver(tester, {
		found: inputs => `Listening to ${inputs.map(port => port.name).join(', ')}. Play a note.`,
		missing: () => 'No MIDI inputs found. Connect your device by USB, or check your MIDI interface.',
	}),
	strum: tester => createMIDIInputDriver(tester, {
		matches: port => /strum|arcana/i.test(port.name),
		found: inputs => `${inputs[0].name} found. Strum or press a chord button.`,
		missing: all => all.length
			? `No Strum found among ${all.map(port => port.name).join(', ')}. Switch it on and connect it by USB.`
			: 'No Strum found. Switch it on and connect it by USB.',
	}),
	'midi-out': createMIDIOutputDriver,
	gamepad: createGamepadDriver,
	keyboard: createKeyboardDriver,
	streamdeck: createStreamDeckDriver,
	cosmo: createCosmoDriver,
	picade: createPicadeDriver,
	'looking-glass': createLookingGlassDriver,
})
