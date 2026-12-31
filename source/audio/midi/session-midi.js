import {
	vlq,
	midiHeader,
	tempoTrack,
	encodeMIDITrack as encodeAudiobusMIDITrack,
	createMIDIFileFromEvents as createAudiobusMIDIFileFromEvents,
} from 'audiobus/exporters/session-midi.ts'

export { vlq, midiHeader, tempoTrack }

export const encodeMIDITrack = (events, options = {}) =>
	encodeAudiobusMIDITrack(events, { name: 'PhotoSYNTH', ...options })

export const createMIDIFileFromEvents = (events, options = {}) =>
	createAudiobusMIDIFileFromEvents(events, { defaultTrackPrefix: 'PhotoSYNTH', ...options })
