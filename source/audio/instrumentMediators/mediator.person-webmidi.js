import { getPersonMIDIOutputs, getPersonMIDIChannel, isSameMIDIRoute } from '../midi/midi-routing.js'
import { stopMIDIEyebrowsForPerson, updateMIDIEyebrowsForPerson } from '../midi/person-eyebrow-expression.js'
import { getMIDIOutputs } from '../midi/midi-ports.js'
import { STATE_INSTRUMENT_ATTACK, STATE_INSTRUMENT_DECAY, STATE_INSTRUMENT_PITCH_BEND, STATE_INSTRUMENT_RELEASE, STATE_INSTRUMENT_SILENT, STATE_INSTRUMENT_SUSTAIN } from "../../people/person-states.js"
import { ROLI_PIANO } from "../midi/midi-devices-constants.js"
import { isMIDIDebugEnabled, logMIDIDebug, sendGuardedMIDIOutput, stopActiveMIDIOutputNotes } from "../midi/midi-echo-guard.js"

// This is a dirty hack to fix ROLI piano keyboards
// we use map rather than arrays as they are not zero indexed
const peopleNotes = new Map()
const lastRoutes = new WeakMap()
peopleNotes.set( 0, new Map() )
peopleNotes.set( 1, new Map() )
peopleNotes.set( 2, new Map() )
peopleNotes.set( 3, new Map() )

const MIDI_DEBUG_SUMMARY_INTERVAL = 1000
const MIDI_ROUTING_AUTO = "auto"
const MIDI_ROUTING_ALL = "all"

const getMIDIDebugState = () => {
	const debugState = globalThis.__photosynthMIDIDebug ?? {
		inputs: new Map(),
		outputs: new Map(),
		loops: new Map(),
		totals: {
			input: 0,
			output: 0,
			suppressed: 0,
			loopWarnings: 0
		},
		lastSummaryAt: 0,
		startedAt: performance.now()
	}
	globalThis.__photosynthMIDIDebug = debugState
	return debugState
}

const recordMIDISummary = () => {
	if (!isMIDIDebugEnabled())
	{
		return
	}

	const debugState = getMIDIDebugState()
	const now = performance.now()
	if (now - debugState.lastSummaryAt < MIDI_DEBUG_SUMMARY_INTERVAL)
	{
		return
	}

	debugState.lastSummaryAt = now
	console.info("MIDI:Debug summary", {
		totals: debugState.totals,
		inputs: Array.from(debugState.inputs?.values?.() ?? []),
		outputs: Array.from(debugState.outputs?.values?.() ?? []),
		loopKeys: debugState.loops?.size ?? 0,
		uptimeMs: Math.round(now - debugState.startedAt)
	})
}

const recordMIDIOutputDebug = (output, type, noteNumber, source, extra = {}) => {
	const debugState = getMIDIDebugState()
	const portId = output?.id ?? output?.name ?? 'unknown-output'
	const outputStats = debugState.outputs.get(portId) ?? {
		id: portId,
		name: output?.name,
		manufacturer: output?.manufacturer,
		count: 0,
		types: {},
		lastType: null,
		lastNote: null,
		lastSource: null,
		lastAt: 0
	}

	outputStats.count++
	outputStats.types[type] = (outputStats.types[type] ?? 0) + 1
	outputStats.lastType = type
	outputStats.lastNote = noteNumber
	outputStats.lastSource = source
	outputStats.lastAt = performance.now()
	outputStats.extra = extra
	debugState.outputs.set(portId, outputStats)
	debugState.totals.output++
	recordMIDISummary()
}

const getMIDINotesForPerson = personIndex => {
	if (!peopleNotes.has(personIndex))
	{
		peopleNotes.set(personIndex, new Map())
	}
	return peopleNotes.get(personIndex)
}

export const getActiveMIDINotesForPerson = personIndex => {
	return getMIDINotesForPerson(personIndex)
}

export const isMIDINoteActive = noteNumber => {
	for (const personNotes of peopleNotes.values())
	{
		if (personNotes.has(noteNumber))
		{
			return true
		}
	}
	return false
}

export const stopWebMIDIForPerson = (person, useSendAllNotesOff = false) => {
	if (!person)
	{
		return false
	}

	stopMIDIEyebrowsForPerson(person)
	const personNotes = getMIDINotesForPerson(person.playerNumber)
	if (!personNotes)
	{
		return false
	}

	const previousRoute = lastRoutes.get(person)
	const outputs = previousRoute?.outputs ?? resolveMIDIOutputsForPerson(person, null)
	const midiPortOptions = previousRoute?.options ?? resolveMIDIPortOptionsForPerson(person)

	personNotes.forEach((_, noteNumber) => {
		outputs.forEach(output => {
			recordMIDIOutputDebug(output, "noteoff", noteNumber, 'stopWebMIDIForPerson', {
				personNumber: person.playerNumber,
				...midiPortOptions
			})
			sendGuardedMIDIOutput(output, 'stopNote', noteNumber, { release: 0.2, ...midiPortOptions }, 'stopWebMIDIForPerson')
		})
	})

	if (useSendAllNotesOff)
	{
		outputs.forEach(output => {
			recordMIDIOutputDebug(output, "allnotesoff", 'all', 'stopWebMIDIForPerson', {
				personNumber: person.playerNumber
			})
			stopActiveMIDIOutputNotes(output, 'stopWebMIDIForPerson-allnotesoff')
		})
	}

	personNotes.clear()
	return true
}

export const resolveMIDIOutputsForPerson = person => getPersonMIDIOutputs(person, getMIDIOutputs())

export const resolveMIDIPortOptionsForPerson = (person, people = []) => {
	const channel = getPersonMIDIChannel(person, getMIDIOutputs(), people)
	return channel === 'all' ? {} : { channels: channel }
}

const getMIDINoteNumber = note => {
	const noteNumber = typeof note === "number" ? note : note?.noteNumber
	return Number.isInteger(noteNumber) && noteNumber >= 0 && noteNumber <= 127 ?
		noteNumber :
		null
}

/**
 * On every frame 
 * @param {Person} person 
 * @param {[Person]} people 
 */
export const updateWebMIDIWithPerson = ( person, people, activeAudioOutput, previouslyActiveAudioOutput, eyebrowSettings ) => {

	// If there are MULTIPLE MIDI devices and MULTIPLE PEOPLE
	// we need to send the MIDI to the correct channel
	// NB. We send the MIDI to ALL devices but have 4 different channels
	// that are 1-4
	const outputs = resolveMIDIOutputsForPerson(person, people)
	const midiPortOptions = resolveMIDIPortOptionsForPerson(person, people)
	const previousRoute = lastRoutes.get(person)
	if (!previousRoute || !isSameMIDIRoute(previousRoute, outputs, midiPortOptions)) {
		// release anything still sounding on the old route first
		if (previousRoute) stopWebMIDIForPerson(person)
		lastRoutes.set(person, {outputs, options:midiPortOptions})
	}
	updateMIDIEyebrowsForPerson(person, outputs, midiPortOptions, eyebrowSettings)
	if (!activeAudioOutput) return
	const useSingleResolvedOutput = outputs.length === 1

	// we have old notes and new notes
	// const previous = person.activeNotes.get( person.lastNoteNumber )
	// const existing = person.activeNotes.get( person.noteNumber )
	// const hasJustFinished = !existing && activeAudioOutput.length > 0
	
	// console.info("midi mediator", { hasJustFinished, activeAudioOutput, existing, previouslyActiveAudioOutput } , person.activeNotes ) 
	
	// Send a single note off
	// const stop = (noteNumber) => {
	// 	console.info("MIDI:STOP",noteNumber)
	// 	if (oneMIDIDevicePerPerson)
	// 	{
	// 		const midiOutputDevice = WebMidi.outputs[person.playerNumber]
	// 		// console.log("midi note off", noteNumber, {noteVelocity,MIDIoutput})				// MIDIoutput.stopNote( person.lastNoteNumber, {release:noteVelocity} ) 
	// 		// MIDIoutput.stopNote( noteNumber, {release:noteVelocity} ) 
	// 		midiOutputDevice.stopNote( noteNumber ) 

	// 	}else if (multipleMIDIDevices){

	// 		WebMidi.outputs.forEach(MIDIoutput =>{
	// 			const midiOutputDevice = MIDIoutput.channels[person.playerNumber+1]
	// 			midiOutputDevice && midiOutputDevice.stopNote( noteNumber ) 
	// 		})

	// 	}else{
			
	// 		WebMidi.outputs.forEach(MIDIoutput =>{
	// 			MIDIoutput.stopNote( noteNumber )
	// 			// console.info("MIDI updated stopNote",  MIDIoutput, activeAudioOutput )
	// 		})
	// 	}	
	// }

	/**
	 * Note ON / Note OFF
	 * @param {Object} note 
	 * @param {String} method (playNote / stopNote)
	 */
	const handleNote = (note, method="playNote")=>{		
		const noteNumber = getMIDINoteNumber(note)
		if (noteNumber === null)
		{
			logMIDIDebug("MIDI:Ignoring invalid outbound note", {
				note,
				method,
				personNumber: person.playerNumber
			}, 'error')
			return
		}
		
		if (useSingleResolvedOutput)
		{
			const output = outputs[0]
			const personNotes = getMIDINotesForPerson( person.playerNumber )
			switch(method)
			{
				case "playNote":
					personNotes.set( noteNumber, note )
					// console.log("playNote oneMIDIDevicePerPerson", note, midiOutputDevice, personNotes )
					break
				case "stopNote":
					personNotes.delete( noteNumber )
					// console.log("stopNote oneMIDIDevicePerPerson", note, midiOutputDevice, personNotes )
					break
			}

			if (output){
				const velocity = output.name === ROLI_PIANO ? 1 : person.noteVelocity
				const noteOptions = method === "playNote" ?
					{attack:velocity, ...midiPortOptions} :
					{release:0.2, ...midiPortOptions}
				recordMIDIOutputDebug(output, method, noteNumber, 'updateWebMIDIWithPerson-dedicated', {
					personNumber: person.playerNumber,
					state: person.state,
					velocity,
					...midiPortOptions
				})
				sendGuardedMIDIOutput(output, method, noteNumber, noteOptions, 'updateWebMIDIWithPerson-dedicated')
			}

		}else{
			outputs.forEach(MIDIoutput =>{
				const personNotes = getMIDINotesForPerson( person.playerNumber )
				switch(method)
				{
					case "playNote":
						personNotes.set( noteNumber, note )
						// console.log("playNote all", note, MIDIoutput, personNotes )
						break
					case "stopNote":
						personNotes.delete( noteNumber )
						// console.log("stopNote all", note, MIDIoutput, personNotes )
						break
				}

				const velocity = MIDIoutput.name === ROLI_PIANO ? 1 : person.noteVelocity
				const noteOptions = method === "playNote" ?
					{attack:velocity, ...midiPortOptions} :
					{release:0.2, ...midiPortOptions}
				recordMIDIOutputDebug(MIDIoutput, method, noteNumber, 'updateWebMIDIWithPerson-all', {
					personNumber: person.playerNumber,
					state: person.state,
					velocity,
					...midiPortOptions
				})
				sendGuardedMIDIOutput(MIDIoutput, method, noteNumber, noteOptions, 'updateWebMIDIWithPerson-all')

				
				// console.info("MIDI updated handleNote", MIDIoutput, activeAudioOutput )
				// MIDIoutput.playNote( person.noteNumber, {attack:person.noteVelocity} ) 
			})
		}
	}

	// GAH: ROLI Piano does *not* have working allNotesOff so we have to do it ourselves
	// by caching all notes requested and then turning them off sequentially
	const stopAll = ( useSendAllNotesOff=false ) => {
		//console.info("update web midi with no audio?", audioOutput )
		if (useSendAllNotesOff)
		{
			stopWebMIDIForPerson(person, true)
		}else{
			const personNotes = getMIDINotesForPerson( person.playerNumber )
			personNotes.forEach((note, noteNumber)=>{
				handleNote( note, "stopNote" )
				personNotes.delete( noteNumber )
			})
		}
	}


	// no audio to play... stop all
	// if (!activeAudioOutput)
	// {
	// 	stopAll()
	// 	return
	// }

	if (person.isStrumInputMode && Array.isArray(person.frameInputEvents))
	{
		if (person.state === STATE_INSTRUMENT_SILENT && !person.active)
		{
			stopAll()
			return
		}
		const personNotes = getMIDINotesForPerson(person.playerNumber)
		for (const event of person.frameInputEvents)
		{
			if (event.type === 'allNotesOff')
			{
				stopAll()
				continue
			}
			if (event.type === 'noteOff')
			{
				handleNote(event.note, 'stopNote')
				continue
			}
			if (event.type === 'noteOn' || event.type === 'retrigger')
			{
				if (personNotes.has(event.note))
				{
					handleNote(event.note, 'stopNote')
				}
				handleNote(event.note, 'playNote')
			}
		}
		return
	}

	switch(person.state)
	{
		case STATE_INSTRUMENT_ATTACK: {
			const personNotes = getMIDINotesForPerson(person.playerNumber)
			const nextNotes = new Map(
				activeAudioOutput
					.map(note => [getMIDINoteNumber(note), note])
					.filter(([noteNumber]) => noteNumber !== null)
			)

			personNotes.forEach((note, noteNumber) => {
				if (!nextNotes.has(noteNumber))
				{
					handleNote(note, "stopNote")
				}
			})

			nextNotes.forEach((note, noteNumber) => {
				if (!personNotes.has(noteNumber))
				{
					handleNote(note)
				}
			})
			break
		}

		// Notes stay active through sustain/pitch-bend until release/silent.
		case STATE_INSTRUMENT_SUSTAIN:
		case STATE_INSTRUMENT_PITCH_BEND:
			break

		case STATE_INSTRUMENT_RELEASE:
		case STATE_INSTRUMENT_SILENT:
			stopAll()
			break
	}
}
