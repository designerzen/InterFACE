import {
	stopMIDIEyebrowsForPerson,
	updateMIDIEyebrowsForPerson as updateAudiobusMIDIEyebrowsForPerson,
} from 'audiobus/midi/person-eyebrow-expression.ts'
import { dispatchMIDIActivity, sendGuardedMIDIOutput } from './midi-echo-guard.js'

export { stopMIDIEyebrowsForPerson }

export const updateMIDIEyebrowsForPerson = (person, outputs, options, settings = {}) =>
	updateAudiobusMIDIEyebrowsForPerson(person, outputs, options, {
		...settings,
		sendPitchBend: (output, value, opts, source) =>
			sendGuardedMIDIOutput(output, 'sendPitchBend', value, opts, source),
		sendControlChange: (output, controller, value, opts, source) => {
			output.sendControlChange(controller, value, opts)
			dispatchMIDIActivity({
				direction: 'output',
				type: 'controlchange',
				controller,
				value,
				options: opts,
				port: output.name,
				source,
			})
		},
	})
