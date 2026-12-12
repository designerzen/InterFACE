import GamePad, { getGamePads, GAMEPAD_BUTTON_ORDER } from './gamepad'

export const GAME_PAD_CONNECTED = 'game-pad-connected'
export const GAME_PAD_DISCONNECTED = 'game-pad-disconnected'

const BUTTONS = new Set(GAMEPAD_BUTTON_ORDER)

/**
 * Manager for the GamePad class
 */
export class GamePadManager {

	#controllers = new Map()
	#callbacks = new Set()
	#held = new Map()
	#autoUpdate = false
	#frame = null
	#connectionIndex = 0

	get isAnyButtonHeld(){
		return this.#held.size > 0
	}

	get heldButtons(){
		return this.#held
	}

	constructor(autoUpdate = true){
		this.#autoUpdate = autoUpdate
		window.addEventListener('gamepadconnected', this.#onConnected)
		window.addEventListener('gamepaddisconnected', this.#onDisconnected)
		for (const gamepad of getGamePads()) {
			if (gamepad?.connected) this.#connect(gamepad)
		}
		this.#schedule()
	}

	#onConnected = event => {
		this.#connect(event.originalEvent?.gamepad ?? event.gamepad)
		this.#schedule()
	}

	#onDisconnected = event => {
		const index = (event.originalEvent?.gamepad ?? event.gamepad)?.index
		const gamePad = this.#controllers.get(index)
		if (!gamePad) return
		// Release held notes before dropping the browser slot.
		for (const button of GAMEPAD_BUTTON_ORDER) {
			if (gamePad[button]) gamePad.setBoolean(false, button)
		}
		// Detach first so the wrapper's own "unplugged" message is not treated as a button.
		gamePad.on(null)
		this.#controllers.delete(index)
		// No value (nothing is pressed), but listeners need to know which pad to clean up.
		this.dispatchEvent(GAME_PAD_DISCONNECTED, undefined, gamePad)
		gamePad.disconnect()
		if (!this.#controllers.size && this.#frame !== null) {
			cancelAnimationFrame(this.#frame)
			this.#frame = null
		}
	}

	#connect(gamepad){
		if (!gamepad || this.#controllers.has(gamepad.index)) return
		const gamePad = new GamePad(gamepad.index, this.#connectionIndex++)
		gamePad.connect({ gamepad })
		gamePad.available = true
		gamePad.on((button, value, browserGamepad, heldFor) => {
			if (BUTTONS.has(button)) {
				if (value) {
					this.#held.set(button, value)
				}else{
					// A second controller may still be holding the same button.
					let held = false
					for (const other of this.#controllers.values()) {
						if (other[button]) { held = true; break }
					}
					if (!held) this.#held.delete(button)
				}
			}
			this.dispatchEvent(button, value, gamePad, heldFor)
		})
		this.#controllers.set(gamepad.index, gamePad)
		this.dispatchEvent(GAME_PAD_CONNECTED, gamePad)
	}

	#schedule(){
		if (this.#autoUpdate && this.#controllers.size && this.#frame === null) {
			this.#frame = requestAnimationFrame(this.#tick)
		}
	}

	#tick = () => {
		this.#frame = null
		// Queue the next poll first so a throwing listener cannot stop polling.
		this.#schedule()
		this.update()
	}

	update(){
		// One browser snapshot serves every controller in this poll.
		if (!this.#controllers.size) return
		const gamepads = getGamePads()
		for (const gamePad of this.#controllers.values()) gamePad.update(gamepads)
	}

	isHeld(buttonName){
		return this.#held.has(buttonName)
	}

	dispatchEvent(key, value, gamePad, heldFor){
		for (const callback of this.#callbacks) callback(key, value, gamePad, heldFor)
	}

	addEventListener(callback){
		if (this.#callbacks.has(callback)) return
		this.#callbacks.add(callback)
		// Pads found before anyone was listening still need announcing.
		for (const gamePad of this.#controllers.values()) callback(GAME_PAD_CONNECTED, gamePad)
	}

	removeEventListener(callback){
		this.#callbacks.delete(callback)
	}

	destroy(){
		this.#autoUpdate = false
		window.removeEventListener('gamepadconnected', this.#onConnected)
		window.removeEventListener('gamepaddisconnected', this.#onDisconnected)
		for (const gamePad of this.#controllers.values()) this.#onDisconnected({ gamepad:gamePad })
		if (this.#frame !== null) cancelAnimationFrame(this.#frame)
		this.#frame = null
		this.#callbacks.clear()
		this.#held.clear()
	}
}
