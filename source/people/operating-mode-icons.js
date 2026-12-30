import { PERSON_TYPE_DATA, normalisePersonOperatingMode } from "./person.presets.js"

const CIRCLE_OF_FIFTHS_FRAME = `<circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3.5 3.5" opacity="0.9"/><circle cx="24" cy="3" r="2" fill="currentColor"/><circle cx="45" cy="24" r="2" fill="currentColor"/><circle cx="24" cy="45" r="2" fill="currentColor"/><circle cx="3" cy="24" r="2" fill="currentColor"/>`

const CHROMATIC_FRAME = `<path d="M9 39h30" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.7"/><path d="M13 39v-4m6 4v-4m6 4v-4m6 4v-4m4 4v-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.7"/>`

const PLAY_STYLE_GLYPHS = {
	// Stacked notes sounding together as a chord
	chord: `<rect x="13" y="13" width="22" height="4.5" rx="2.25" fill="currentColor"/><rect x="13" y="21.25" width="22" height="4.5" rx="2.25" fill="currentColor"/><rect x="13" y="29.5" width="22" height="4.5" rx="2.25" fill="currentColor"/>`,
	// Stepped ascending notes played in sequence
	arpeggio: `<path d="M14 31L24 23L34 15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="14" cy="31" r="3.6" fill="currentColor"/><circle cx="24" cy="23" r="3.6" fill="currentColor"/><circle cx="34" cy="15" r="3.6" fill="currentColor"/>`,
	// Curved harp frame with vertical strings
	harp: `<path d="M15 34V13c0-1 1.2-1.5 2-0.8c3.2 2.8 7.5 3.6 13.8 2.4c1.3-0.2 2.2 0.8 1.8 2.1L27.5 34z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M19.5 16v17.5M23.5 17v16.5M27.5 16.5v13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
	// Parallel strings swept by a diagonal strum arrow
	strum: `<path d="M16 12v22M21.5 12v22M27 12v22M32.5 12v22" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity="0.8"/><path d="M11 29L35 16" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M29 14.5L36.5 15.5L32.5 22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
	// Single bold eighth note
	"single-note": `<ellipse cx="20" cy="30" rx="5.2" ry="3.8" transform="rotate(-18 20 30)" fill="currentColor"/><path d="M24.6 29V13l9 3v4.5l-9-3" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
}

/**
 * Render an inline SVG icon representing a Person musical operating mode.
 * Chromatic modes show a linear key strip; Circle of Fifths modes add a fifths ring.
 * @param {Number|Object} modeOrIndex
 * @returns {String}
 */
export const getOperatingModeIconSVG = (modeOrIndex) => {
	const mode = typeof modeOrIndex === "object" && modeOrIndex !== null ?
		modeOrIndex :
		PERSON_TYPE_DATA[normalisePersonOperatingMode(modeOrIndex)]
	if (!mode) return ""

	const styleKey = mode.performanceMode ?? (mode.arpeggiate ? "arpeggio" : "chord")
	const glyph = PLAY_STYLE_GLYPHS[styleKey] ?? PLAY_STYLE_GLYPHS.chord
	const frame = mode.noteSequence === "circle-of-fifths" ? CIRCLE_OF_FIFTHS_FRAME : CHROMATIC_FRAME
	const modeId = mode.id ?? `${styleKey}-${mode.noteSequence ?? "chromatic"}`

	return `<svg class="operating-mode-icon-svg" data-operating-mode-icon="${modeId}" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false">${frame}${glyph}</svg>`
}
