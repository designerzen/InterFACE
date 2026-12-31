import { createSessionMusicXML as createAudiobusSessionMusicXML } from 'audiobus/exporters/adapter-musicxml.ts'

export const createSessionMusicXML = (manifest, eventsFor, options = {}) =>
	createAudiobusSessionMusicXML(manifest, eventsFor, {
		software: 'PhotoSYNTH',
		title: 'PhotoSYNTH recording',
		...options,
	})
