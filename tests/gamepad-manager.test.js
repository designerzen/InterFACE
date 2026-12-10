import { GamePadManager, GAME_PAD_CONNECTED, GAME_PAD_DISCONNECTED } from '../source/hardware/gamepad/gamepad-manager.js'

const createPad = index => ({
	index,
	id: `Pad ${index}`,
	connected: true,
	mapping: 'standard',
	axes: [0, 0, 0, 0],
	buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
})

const fire = (type, gamepad) => {
	const event = new Event(type)
	event.gamepad = gamepad
	window.dispatchEvent(event)
}

describe('GamePadManager', () => {
	let slots
	let frames
	let nextFrame
	let manager

	const runFrame = () => {
		const queued = [...frames.values()]
		frames.clear()
		queued.forEach(callback => callback())
	}

	beforeEach(() => {
		slots = [null, null, null, null]
		frames = new Map()
		nextFrame = 0
		navigator.getGamepads = jest.fn(() => slots)
		window.requestAnimationFrame = global.requestAnimationFrame = callback => {
			frames.set(++nextFrame, callback)
			return nextFrame
		}
		window.cancelAnimationFrame = global.cancelAnimationFrame = id => frames.delete(id)
	})

	afterEach(() => {
		manager.destroy()
		delete navigator.getGamepads
	})

	const connect = index => {
		slots[index] = createPad(index)
		fire('gamepadconnected', slots[index])
		return slots[index]
	}

	const disconnect = index => {
		const pad = slots[index]
		slots[index] = null
		fire('gamepaddisconnected', pad)
	}

	test('polls only while a pad is connected and restarts on reconnect', () => {
		manager = new GamePadManager()
		expect(frames.size).toBe(0)
		connect(0)
		connect(1)
		expect(frames.size).toBe(1)
		navigator.getGamepads.mockClear()
		runFrame()
		expect(navigator.getGamepads).toHaveBeenCalledTimes(1)
		expect(frames.size).toBe(1)
		disconnect(0)
		disconnect(1)
		expect(frames.size).toBe(0)
		connect(0)
		expect(frames.size).toBe(1)
	})

	test('reports presses and releases once, with the time held', () => {
		manager = new GamePadManager()
		const listener = jest.fn()
		manager.addEventListener(listener)
		const pad = connect(0)
		listener.mockClear()

		pad.buttons[1] = { pressed: true, value: 1 }
		runFrame()
		runFrame()
		expect(listener.mock.calls.filter(([button]) => button === 'a')).toHaveLength(1)
		expect(manager.isHeld('a')).toBe(true)

		pad.buttons[1] = { pressed: false, value: 0 }
		runFrame()
		const [, value, gamePad, heldFor] = listener.mock.calls.filter(([button]) => button === 'a')[1]
		expect(value).toBe(false)
		expect(gamePad.index).toBe(0)
		expect(heldFor).toBeGreaterThanOrEqual(0)
		expect(manager.isAnyButtonHeld).toBe(false)
	})

	test('a button stays held while any controller is holding it', () => {
		manager = new GamePadManager()
		const first = connect(0)
		const second = connect(1)
		first.buttons[1] = second.buttons[1] = { pressed: true, value: 1 }
		runFrame()
		first.buttons[1] = { pressed: false, value: 0 }
		runFrame()
		expect(manager.isHeld('a')).toBe(true)
		disconnect(1)
		expect(manager.isHeld('a')).toBe(false)
	})

	test('disconnecting releases held buttons then names the pad, with no extra events', () => {
		manager = new GamePadManager()
		const listener = jest.fn()
		manager.addEventListener(listener)
		const pad = connect(0)
		pad.buttons[1] = { pressed: true, value: 1 }
		runFrame()
		listener.mockClear()

		disconnect(0)
		expect(listener.mock.calls.map(([button, value]) => [button, value])).toEqual([
			['a', false],
			[GAME_PAD_DISCONNECTED, undefined],
		])
		expect(listener.mock.calls[1][2].index).toBe(0)
	})

	test('announces a pad that was connected before anyone listened, only once', () => {
		slots[2] = createPad(2)
		manager = new GamePadManager()
		const listener = jest.fn()
		manager.addEventListener(listener)
		fire('gamepadconnected', slots[2])
		expect(listener.mock.calls.filter(([button]) => button === GAME_PAD_CONNECTED)).toHaveLength(1)
		expect(frames.size).toBe(1)
	})

	test('keeps polling after a listener throws', () => {
		manager = new GamePadManager()
		const pad = connect(0)
		const failing = button => {
			if (button === 'a') throw new Error('listener failed')
		}
		manager.addEventListener(failing)
		pad.buttons[1] = { pressed: true, value: 1 }
		expect(runFrame).toThrow('listener failed')
		expect(frames.size).toBe(1)
		manager.removeEventListener(failing)
	})

	test('destroy stops polling and removes window listeners', () => {
		manager = new GamePadManager()
		const listener = jest.fn()
		manager.addEventListener(listener)
		connect(0)
		manager.destroy()
		listener.mockClear()
		expect(frames.size).toBe(0)
		connect(1)
		expect(frames.size).toBe(0)
		expect(listener).not.toHaveBeenCalled()
	})
})
