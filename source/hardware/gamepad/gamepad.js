import * as GAMEPAD_COMMANDS from './gamepad-commands'

const NO_GAMEPADS = Object.freeze([])
export const getGamePads = () => {
	const read = navigator.getGamepads ?? navigator.webkitGetGamepads
	return read?.call(navigator) ?? NO_GAMEPADS
} 

export const fetchGamePads = () => {

	const gamepads = getGamePads()
	for (let i = 0; i < gamepads.length; i++) 
	{
		console.log("Gamepad " + i + ":")

		if (!gamepads[i]) 
		{
			console.log("[null]")
			continue
		}

		if (!gamepads[i].connected) 
		{
			console.log("[disconnected]")
			continue
		}

		console.log("    Index: " + gamepads[i].index)
		console.log("    ID: " + gamepads[i].id)
		console.log("    Axes: " + gamepads[i].axes.length)
		console.log("    Buttons: " + gamepads[i].buttons.length)
		console.log("    Mapping: " + gamepads[i].mapping)
	}
	return gamepads
}

// Gamepad reference IDs
export const GAMEPAD_BUTTON_ORDER = [
	GAMEPAD_COMMANDS.BUTTON_B,
	GAMEPAD_COMMANDS.BUTTON_A,
	GAMEPAD_COMMANDS.BUTTON_Y,
	GAMEPAD_COMMANDS.BUTTON_X,
	GAMEPAD_COMMANDS.BUTTON_LEFT_SHOULDER_BUTTON,
	GAMEPAD_COMMANDS.BUTTON_RIGHT_SHOULDER_BUTTON,
	GAMEPAD_COMMANDS.BUTTON_LEFT_SHOULDER_TWO,
	GAMEPAD_COMMANDS.BUTTON_RIGHT_SHOULDER_TWO,
	GAMEPAD_COMMANDS.BUTTON_SELECT,
	GAMEPAD_COMMANDS.BUTTON_START, 
	GAMEPAD_COMMANDS.BUTTON_LEFT_S, 
	GAMEPAD_COMMANDS.BUTTON_RIGHT_S, 
	GAMEPAD_COMMANDS.DIRECTION_UP, 
	GAMEPAD_COMMANDS.DIRECTION_DOWN, 
	GAMEPAD_COMMANDS.DIRECTION_LEFT,	
	GAMEPAD_COMMANDS.DIRECTION_RIGHT,
	GAMEPAD_COMMANDS.BUTTON_P1,
	GAMEPAD_COMMANDS.BUTTON_P2
]
const BUTTON_ORDER = GAMEPAD_BUTTON_ORDER

// Gamepad reference IDs
// const BUTTON_NAMES = [
// 	"a",
// 	"b",
// 	"x",
// 	"y",
// 	"lb",
// 	"rb",
// 	"lt",
// 	"rt",
// 	"select",
// 	"start", 
// 	"ls", 
// 	"rs", 
// 	"dup", 
// 	"ddown", 
// 	"dleft", 
// 	"dright"
// ]

const BUTTON_QUANTITY = BUTTON_ORDER.length

export default class GamePad {

	index = -1
	connectionIndex = -1
	gamePadIndex = -1
	gamepad = null	// just a cache of the last state
	available = false
	connected = false

	// joystick angle
	leftstickX = 0
	leftstickY = 0
	rightstickX = 0
	rightstickY = 0

	// button states
	p1 = false
	p2 = false

	a = false
	b = false
	x = false
	y = false
	rb = false
	lb = false
	rt = false
	lt = false
	rs = false
	ls = false

	start = false
	select = false

	dup = false
	ddown = false
	dleft = false
	dright = false

	standardMapping = false

	watcher = null

	pressedAt = new Map()

    constructor( gamePadId=0, connectionIndex=-1 ) {
		this.gamePadIndex = gamePadId
		this.connectionIndex = connectionIndex	
    }

	// getButton(name){
	// 	return this.buttonLibrary.get(name)
	// }
	
	on( callback ) {
		this.watcher = callback
	}

	dispatch( buttonName, value, gamePad, heldFor ){
		this.watcher && this.watcher(buttonName, value, gamePad, heldFor)
	}
	
	/**
	 * Connect to this gamepad
	 * @param {Event} event 
	 */
    connect(event) {
		const gamepad = event.originalEvent ? event.originalEvent.gamepad : event.gamepad
		
		this.connected = true
		this.gamepad = gamepad
		this.index = gamepad.index

		this.standardMapping = gamepad.mapping === "standard"

		// BUTTON_NAMES.forEach( (button,index) => {
		// 	this.buttonLibrary.set( button, this.buttons[index] )
		// })
	
		// this.update()
		this.dispatch(GAMEPAD_COMMANDS.GAME_PAD_AVAILABLE, this.toString() )
    }
    
	/**
	 * Disconnect from this gamepad
	 * @param {Event} event 
	 */
    disconnect(event) {
		// const gamepad = event.originalEvent ? event.originalEvent.gamepad : event.gamepad
		this.connected = false
		this.available = false
		this.gamepad = null
		this.dispatch( GAMEPAD_COMMANDS.GAME_PAD_UNPLUGGED, this.toString() )
    }

	/**
	 * Make the gamepad vibrate!
	 * 
	 * @param {Number} value 
	 * @param {Number} duration 
	 * @param {Number} hapticIndex 
	 */
	vibrate(value=1, duration=200, hapticIndex=0 ){
		if (this.gamepad)
		{
			this.gamepad.hapticActuators?.[hapticIndex]?.pulse?.(value, duration)
		}
	}

	/**
	 * Vibrate / Flash
	 * @param {String} type 
	 * @param {Number} startDelay 
	 * @param {Number} duration 
	 * @param {Number} weakMagnitude 
	 * @param {Number} strongMagnitude 
	 */
	playEffect(type="dual-rumble", startDelay=0, duration=1000, weakMagnitude=1.0, strongMagnitude=1.0 ){
		if (this.gamepad)
		{
			this.gamepad.vibrationActuator?.playEffect?.(type, {
				startDelay,
				duration,
				weakMagnitude,
				strongMagnitude
			})
		}
	}

	/**
	 * Check if changed and send out event if so
	 * 
	 * @param {Class} gamepad 
	 * @param {} button 
	 * @param {Number} buttonIndex 
	 */
	setBoolean( newValue, button, dispatchEvent=true ){
	 
		const oldValue = this[button]
		if (oldValue === newValue) return
		let elapsed = -1
		const now = performance.now()
		if (oldValue === false && newValue === true)
		{
			// ON
			this.pressedAt.set( button, now )
		}else if (oldValue === true && newValue === false)
		{
			// OFF
			elapsed = now - (this.pressedAt.get(button) ?? now)
			this.pressedAt.delete( button )
		}

		// TOGGLE
		if (oldValue !== newValue)
		{
			this[button] = newValue
			if (dispatchEvent)
			{
				this.dispatch(button, newValue, this.gamepad, elapsed)
			}

			// }else{
			// not changed
			// console.log( buttonIndex, "unchanged gamepad data", gamepad, button, this[button], newValue )
		}
	}

	/**
	 * 
	 * @param {String} key 
	 * @param {String|Number} value 
	 */
	setStickPosition(key, value, gamepad=this.gamepad){
		if (!this.available)
		{	
			// dont't dispatch if first grep
			this[key] = value
			this.available = true
			
		} else if (this[key] !== value) {

			this[key] = value
			this.dispatch(key, value, gamepad)
		}
	}

	/**
	 * Set all joystick positions
	 */
	setAllStickPositions(gamepad=this.gamepad){
		const axes = gamepad?.axes

		this.setStickPosition("leftstickX", axes?.[0] ?? 0, gamepad)
		this.setStickPosition("leftstickY", axes?.[1] ?? 0, gamepad)
		this.setStickPosition("rightstickX", axes?.[2] ?? 0, gamepad)
		this.setStickPosition("rightstickY", axes?.[3] ?? 0, gamepad)

		// this.leftstickX = this.gamepad.axes?.[0]
		// this.leftstickY = this.gamepad.axes?.[1]
		// this.rightstickX = this.gamepad.axes?.[2]
		// this.rightstickY = this.gamepad.axes?.[3]
	}
    
	/**
	 * Update the gamepad state
	 */
    update(gamepads = getGamePads()) {

		// console.log("Updating gamepad", gamepads, this )
    	if (this.available && this.connected) 
		{
			const gamepad = gamepads[this.index]
			if (!gamepad) return
			this.gamepad = gamepad
			this.setAllStickPositions(gamepad)

			if (gamepad && gamepad.buttons)
			{
				for (let i = 0, l=Math.min(gamepad.buttons.length, BUTTON_QUANTITY); i < l; ++i) 
				{
					const gamepadButton = gamepad.buttons[i]
					if (gamepadButton)
					{
						const newValue = Boolean(gamepadButton.pressed || gamepadButton.value > 0.5)
						// if (newValue){
						// 	console.error("gamepadButton",  this.gamepad.buttons[i].pressed,  getGamePads()[this.index].buttons[i].pressed, this.index )
						// 	// console.info("gamepadButton", gamepadButton, this.gamepad, navigator.getGamepads()[this.buttonIndex] )
						// } 
						this.setBoolean( newValue, BUTTON_ORDER[i] )	
					}else{
						console.info("Cannot read gamepad", gamepad)
					}
				}
			}else{
				// hmmm ???? gamepad disconnected?
			}

			//BUTTON_NAMES.forEach( (button, i) => this.setBoolean( this.gamepad, button, i) )
			// this.setBoolean( gamepad, "a", 0)
			// this.setBoolean( gamepad, "b", 1)
			// this.setBoolean( gamepad, "x", 2)
			// this.setBoolean( gamepad, "y", 3)
			// this.setBoolean( gamepad, "lb", 4)
			// this.setBoolean( gamepad, "rb", 5)
			// this.setBoolean( gamepad, "lt", 6)
			// this.setBoolean( gamepad, "rt", 7)
			// this.setBoolean( gamepad, "select", 8)
			// this.setBoolean( gamepad, "start", 9)
			// this.setBoolean( gamepad, "ls", 10)
			// this.setBoolean( gamepad, "rs", 11)
			// this.setBoolean( gamepad, "dup", 12)
			// this.setBoolean( gamepad, "ddown", 13)
			// this.setBoolean( gamepad, "dleft", 14)
			// this.setBoolean( gamepad, "dright", 15)

			// this.a = !!gamepad.buttons[0].value
			// this.b = !!gamepad.buttons[1].value
			// this.x = !!gamepad.buttons[2].value
			// this.y = !!gamepad.buttons[3].value
			// this.lb = !!gamepad.buttons[4].value
			// this.rb = !!gamepad.buttons[5].value
			// this. lt = !!gamepad.buttons[6].value
			// this.rt = !!gamepad.buttons[7].value
			// this.select = !!gamepad.buttons[8].value
			// this.start = !!gamepad.buttons[9].value
			// this.ls = !!gamepad.buttons[10].value
			// this.rs = !!gamepad.buttons[11].value
			// this.dup = !!gamepad.buttons[12].value
			// this.ddown = !!gamepad.buttons[13].value
			// this.dleft = !!gamepad.buttons[14].value
			// this.dright = !!gamepad.buttons[15].value

		}else{
			//console.log(this.available, "failing to update gamepad data", this.gamepad)
		}

		// kill any references remaining...
		// this.gamepad = null
    }

	toStringState(){
		return BUTTON_ORDER.map( button => this[button] ).join(" / ")
	
	}

	toString(){
		return `Gamepad #${this.index} : ${this.gamePadId} -> ${this.toStringState()}`
	}
}
