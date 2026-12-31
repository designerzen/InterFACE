import { createSessionDAWProject as createAudiobusSessionDAWProject } from 'audiobus/exporters/adapter-dawproject.ts'
import { VERSION } from '../../version.js'

export const createSessionDAWProject = (manifest, eventsFor, options = {}) =>
	createAudiobusSessionDAWProject(manifest, eventsFor, {
		applicationName: 'PhotoSYNTH',
		applicationVersion: VERSION,
		title: 'PhotoSYNTH recording',
		...options,
	})
