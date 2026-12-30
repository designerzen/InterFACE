import { getKeyScaleNotes } from "../audio/tuning/keys.js";
import { NOTES_BLACK, NOTES_WHITE, NOTES_CIRCLE_OF_FIFTHS_NO_SHARPS, NOTES_CIRCLE_OF_FIFTHS_SHARPS } from "../audio/tuning/notes.js"

export const HARMONY_MODE_GLOBAL_KEY = "global-key"
export const HARMONY_MODE_FREE_RANGE = "free-range"

// varieties of users (tie them into PlayerNumbers)
export const PERSON_TYPE_SYMPATHETIC_SYNTH_CIRCLE_OF_FIFTHS = 0
export const PERSON_TYPE_CHROMATIC = 1
export const PERSON_TYPE_ARPEGGIO = 2
export const PERSON_TYPE_ARPEGGIO_CIRCLE_OF_FIFTHS = 3
export const PERSON_TYPE_HARP = 4
export const PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS = 5
export const PERSON_TYPE_STRUM = 6
export const PERSON_TYPE_STRUM_CIRCLE_OF_FIFTHS = 7
export const PERSON_TYPE_SINGLE_NOTE = 8
export const PERSON_TYPE_SINGLE_NOTE_CIRCLE_OF_FIFTHS = 9

export const PERSON_TYPE_DATA = [
	{
		// This is how we represent the above on screen
		id:"chord-circle-of-fifths",
		name:"〇",
		description:"Sympathetic Circle of Fifths",
		arpeggiate:false,
		performanceMode:"chord",
		noteSequence:"circle-of-fifths",
		leftFacingKeys:NOTES_CIRCLE_OF_FIFTHS_SHARPS,
		rightFacingKeys:NOTES_CIRCLE_OF_FIFTHS_NO_SHARPS,
	},
	{
		id:"chord-chromatic",
		name:"12",
		description:"Classical Chromatic",
		arpeggiate:false,
		performanceMode:"chord",
		noteSequence:"chromatic",
		leftFacingKeys:NOTES_BLACK,
		rightFacingKeys:NOTES_WHITE,
	},
	{
		id:"arpeggio-chromatic",
		name:"ARP",
		description:"Arpeggio",
		arpeggiate:true,
		performanceMode:"arpeggio",
		noteSequence:"chromatic",
		// leftFacingKeys:SCALE_LIBRARY.get("C MAJOR"),
		// rightFacingKeys:SCALE_LIBRARY.get("C MINOR"),
		leftFacingKeys:NOTES_BLACK,
		rightFacingKeys:NOTES_WHITE,
	},
	{
		id:"arpeggio-circle-of-fifths",
		name:"⯂",
		description:"Arpeggio Circle of Fifths",
		arpeggiate:true,
		performanceMode:"arpeggio",
		noteSequence:"circle-of-fifths",
		leftFacingKeys:NOTES_CIRCLE_OF_FIFTHS_SHARPS,
		rightFacingKeys:NOTES_CIRCLE_OF_FIFTHS_NO_SHARPS
	},
	{
		id:"harp-chromatic",
		name:"HARP",
		description:"Harp arpeggio",
		arpeggiate:true,
		performanceMode:"harp",
		noteSequence:"chromatic",
		leftFacingKeys:NOTES_BLACK,
		rightFacingKeys:NOTES_WHITE
	},
	{
		id:"harp-circle-of-fifths",
		name:"H◯",
		description:"Harp Circle of Fifths",
		arpeggiate:true,
		performanceMode:"harp",
		noteSequence:"circle-of-fifths",
		leftFacingKeys:NOTES_CIRCLE_OF_FIFTHS_SHARPS,
		rightFacingKeys:NOTES_CIRCLE_OF_FIFTHS_NO_SHARPS
	},
	{
		id:"strum-chromatic",
		name:"STRUM",
		description:"Strum",
		arpeggiate:false,
		performanceMode:"strum",
		noteSequence:"chromatic",
		leftFacingKeys:NOTES_BLACK,
		rightFacingKeys:NOTES_WHITE
	},
	{
		id:"strum-circle-of-fifths",
		name:"STRUM ◯",
		description:"Strum Circle of Fifths",
		arpeggiate:false,
		performanceMode:"strum",
		noteSequence:"circle-of-fifths",
		leftFacingKeys:NOTES_CIRCLE_OF_FIFTHS_SHARPS,
		rightFacingKeys:NOTES_CIRCLE_OF_FIFTHS_NO_SHARPS
	},
	{
		id:"single-note-chromatic",
		name:"1",
		description:"Single note",
		arpeggiate:false,
		performanceMode:"single-note",
		noteSequence:"chromatic",
		leftFacingKeys:NOTES_BLACK,
		rightFacingKeys:NOTES_WHITE
	},
	{
		id:"single-note-circle-of-fifths",
		name:"1◯",
		description:"Single note Circle of Fifths",
		arpeggiate:false,
		performanceMode:"single-note",
		noteSequence:"circle-of-fifths",
		leftFacingKeys:NOTES_CIRCLE_OF_FIFTHS_SHARPS,
		rightFacingKeys:NOTES_CIRCLE_OF_FIFTHS_NO_SHARPS
	}
]

export const getPersonOperatingMode = (performanceMode="chord", noteSequence="circle-of-fifths") => {
	const isCircleOfFifths = noteSequence === "circle-of-fifths"
	switch (performanceMode)
	{
		case "harp":
			return isCircleOfFifths ? PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS : PERSON_TYPE_HARP
		case "arpeggio":
			return isCircleOfFifths ? PERSON_TYPE_ARPEGGIO_CIRCLE_OF_FIFTHS : PERSON_TYPE_ARPEGGIO
		case "strum":
			return isCircleOfFifths ? PERSON_TYPE_STRUM_CIRCLE_OF_FIFTHS : PERSON_TYPE_STRUM
		case "single-note":
			return isCircleOfFifths ? PERSON_TYPE_SINGLE_NOTE_CIRCLE_OF_FIFTHS : PERSON_TYPE_SINGLE_NOTE
		case "chord":
		default:
			return isCircleOfFifths ? PERSON_TYPE_SYMPATHETIC_SYNTH_CIRCLE_OF_FIFTHS : PERSON_TYPE_CHROMATIC
	}
}

export const normalisePersonOperatingMode = (operatingMode=0) => {
	const parsedMode = Number.parseInt(operatingMode, 10)
	const safeMode = Number.isFinite(parsedMode) ? parsedMode : 0
	return ((safeMode % PERSON_TYPE_DATA.length) + PERSON_TYPE_DATA.length) % PERSON_TYPE_DATA.length
}

export const configurePersonKey = (person) => {
	if (person.options?.harmonyMode !== HARMONY_MODE_GLOBAL_KEY)
	{
		return
	}
	const cacheKey = `${person.options.tonic}|${person.options.keyScale}`
	if (person.harmonyKeyCacheKey === cacheKey)
	{
		return
	}
	const keyNotes = getKeyScaleNotes(person.options.tonic, person.options.keyScale)
	person.leftFacingKeys = keyNotes
	person.rightFacingKeys = keyNotes
	person.quantityOfPlayableNotes = keyNotes.length
	person.harmonyKeyCacheKey = cacheKey
}

/**
 * Configure a Person to act in a certain way.
 * This doesn't affect the control mechanism, only
 * how the control mechanism sounds
 * 
 * @param {Person} person 
 * @param {Number|String} operatingMode 
 */
export const configurePersonByOperatingMode = (person, operatingMode=0 ) => {
	
	operatingMode = normalisePersonOperatingMode(operatingMode)

	const data = PERSON_TYPE_DATA[operatingMode]

	if (!data)
	{
		throw Error("No User Mode with that index")
	}

	person.leftFacingKeys = data.leftFacingKeys
	person.rightFacingKeys = data.rightFacingKeys
	if (person.options)
	{
		person.options.noteSequence = data.noteSequence
	}
	person.harmonyKeyCacheKey = null
	configurePersonKey(person)
	if (person.activeInstrument) {
		if ("performanceMode" in person.activeInstrument)
		{
			person.activeInstrument.performanceMode = data.performanceMode ?? (data.arpeggiate ? "arpeggio" : "chord")
		}else{
			person.activeInstrument.arpeggiate = data.arpeggiate
		}
	}

	// set last as the change event saves the person to the URL,
	// so everything above must already be configured
	person.userMode = operatingMode

	// special cases
	switch (operatingMode)
	{
		default:
			// console.info(">>> PERSON "+person.playerNumber+" Arpeggiate COF" ) 
			break
	}
}

/**
 * Pass an index and configure this Person with the 
 * appropriate userModes and data 
 * 
 * @param {Person} person 
 * @param {Array<Person>} people 
 */
export const configurePersonByIndex = (person, people) => {
	// depending on the amount of people playing, we choose appropriate userModes
	if (people.length === 1)
	{
		configurePersonByOperatingMode( person, PERSON_TYPE_SYMPATHETIC_SYNTH_CIRCLE_OF_FIFTHS )
	}else{
		configurePersonByOperatingMode( person, person.playerNumber % people.length )
	}
}
