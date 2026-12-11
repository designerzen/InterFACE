// Keep this order stable: installed profiles use these physical key bindings.
// Ctrl and Shift provide 48 slots; Alt extends the same keys to 96 slots.
const commandIds = [
	'primary:Digit1', 'primary:Digit2', 'primary:Digit3', 'primary:Digit4',
	'primary:Digit5', 'primary:ModeSamples', 'primary:KeyA', 'primary:KeyC',
	'primary:KeyB', 'primary:KeyF', 'primary:KeyG', 'primary:Digit0',
	...['KeyD', 'KeyE', 'KeyH', 'KeyI', 'KeyJ', 'KeyK', 'KeyL', 'KeyM',
		'KeyN', 'KeyO', 'KeyP', 'KeyQ', 'KeyR', 'KeyS', 'KeyT', 'KeyU',
		'KeyV', 'KeyW', 'KeyX', 'KeyY', 'KeyZ', 'Digit6', 'Digit7', 'Digit8',
		'Digit9'].map(code => `primary:${code}`),
	...['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7',
		'Digit8', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyA', 'KeyB', 'KeyC',
		'KeyD', 'KeyF'].map(code => `player:${code}`),
	'dedicated:beatOn', 'dedicated:beatOff', 'dedicated:quantiseOn',
	'dedicated:quantiseOff', 'dedicated:tempoDown5', 'dedicated:tempoUp5',
]

if (commandIds.length > 96 || new Set(commandIds).size !== commandIds.length) {
	throw new Error('Invalid Stream Deck command allocation')
}

export const STREAM_DECK_BINDINGS = Object.freeze(commandIds.map((id, index) => (
	Object.freeze({
		id,
		code: `F${13 + index % 12}`,
		ctrl: Boolean(Math.floor(index / 12) & 1),
		shift: Boolean(Math.floor(index / 12) & 2),
		alt: Boolean(Math.floor(index / 12) & 4),
	})
)))

export const getStreamDeckBinding = id => {
	const binding = STREAM_DECK_BINDINGS.find(binding => binding.id === id)
	if (!binding) throw new Error(`Unknown Stream Deck command: ${id}`)
	return binding
}

export const getStreamDeckCommand = event => event.metaKey ? null : (
	STREAM_DECK_BINDINGS.find(binding => (
		binding.code === (event.code || event.key)
		&& binding.ctrl === event.ctrlKey
		&& binding.shift === event.shiftKey
		&& binding.alt === event.altKey
	))?.id ?? null
)
