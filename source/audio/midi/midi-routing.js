const portTransports = new WeakMap()
export const setMIDIPortTransport = (port, transport) => portTransports.set(port, transport)
export const getMIDIPortTransport = port => port.transport ?? port.connectionType ?? portTransports.get(port) ?? 'System MIDI (transport not reported)'

export const getPersonMIDIOutputs = (person, outputs = [], index = person?.playerNumber ?? 0) => {
	const selection = String(person?.options?.midiDevice ?? 'auto')
	if (selection === 'none') return []
	if (selection === 'all') return outputs
	if (selection !== 'auto') return outputs.filter(port => String(port.id) === selection || port.name === selection)
	return outputs.length ? [outputs[index % outputs.length]] : []
}

const isSameOptions = (previous, next) => {
	let unmatched = 0
	for (const key in previous) {
		if (previous[key] !== next[key]) return false
		unmatched++
	}
	for (const key in next) unmatched--
	return unmatched === 0
}

// Routes are compared on every camera frame, so nothing is allocated or serialised
export const isSameMIDIRoute = (route, outputs, options) => {
	if (route.outputs.length !== outputs.length || !isSameOptions(route.options, options)) return false
	for (let i = 0; i < outputs.length; i++) {
		if (route.outputs[i] !== outputs[i]) return false
	}
	return true
}

// General MIDI reserves channel 10 for percussion; automatic melodic routing skips it.
const MELODIC_MIDI_CHANNELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16]

export const getPersonMIDIChannel = (person, outputs = [], people = [], index = person?.playerNumber ?? 0) => {
	const selection = person?.options?.midiPort ?? 'auto'
	if (selection === 'all') return 'all'
	if (selection !== 'auto' && Number(selection) >= 1 && Number(selection) <= 16) return Number(selection)
	// Shared outputs use separate channels (skipping GM drum channel 10); dedicated outputs use every channel.
	return outputs.length <= 1 || outputs.length < people.length
		? MELODIC_MIDI_CHANNELS[Math.abs(Number(index) || 0) % MELODIC_MIDI_CHANNELS.length]
		: 'all'
}
