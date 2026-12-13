import { MOOD_NEUTRAL, MOOD_PRESETS } from './mood-presets.js'

// Shared immutable requirements: only sample the analyser domains a view uses.
export const VISUALISER_MODES = Object.freeze([
	{ id:'vu', label:'VU', frequency:true, fftSize:256 },
	{ id:'spectrum', label:'Spectrum', frequency:true },
	{ id:'mirror', label:'Mirror', frequency:true },
	{ id:'wave', label:'Waveform', time:true },
	{ id:'radial', label:'Radial', frequency:true },
	{ id:'hybrid', label:'Spectrum + Wave', frequency:true, time:true },
	{ id:'curve', label:'Spectrum Contour', frequency:true },
	{ id:'peaks', label:'Peak Hold', frequency:true },
	{ id:'envelope', label:'Waveform Envelope', time:true },
	{ id:'wave-ring', label:'Wave Ring', time:true },
	{ id:'phase', label:'Phase Scope', time:true },
	{ id:'orbit', label:'Harmonic Orbit', frequency:true, time:true },
	{ id:'lattice', label:'Spectral Mosaic', frequency:true },
	{ id:'butterchurn', label:'Butterchurn', renderer:'butterchurn', blendMode:'source-over', preset:"Flexi, martin + geiss - dedicated to the sherwin maxawow", description:"Swirling liquid colour painted over the whole picture" },
	{ id:'butterchurn-screen', label:'Psychedelic Brass Rubbing', renderer:'butterchurn', blendMode:'screen', preset:"Flexi - smashing fractals [acid etching mix]", description:"Fractal shards etched into the video, lightening it" },
	{ id:'butterchurn-lighter', label:'Neon Soup', renderer:'butterchurn', blendMode:'lighter', preset:"flexi + fishbrain - neon mindblob grafitti", description:"Glowing neon blobs and graffiti that brighten what they touch" },
	{ id:'butterchurn-multiply', label:'Stained Glass Marmalade', renderer:'butterchurn', blendMode:'multiply', preset:"Eo.S. + Zylot - skylight (Stained Glass Majesty mix)", description:"Rich stained-glass colours that darken and tint the video" },
	{ id:'butterchurn-overlay', label:'Kaleidoscope Sandwich', renderer:'butterchurn', blendMode:'overlay', preset:"Phat+fiShbRaiN+Eo.S_Mandala_Chasers_remix", description:"Spinning mandala patterns woven through the video's contrast" },
	{ id:'butterchurn-soft-light', label:'Velvet Aurora', renderer:'butterchurn', blendMode:'soft-light', preset:"martin - angel flight", description:"Soft flowing aurora light that gently washes the picture" },
	{ id:'butterchurn-hard-light', label:'Electric Picnic', renderer:'butterchurn', blendMode:'hard-light', preset:"Eo.S. - glowsticks v2 05 and proton lights (+Krash′s beat code) _Phat_remix02b", description:"Bright glowsticks and proton trails punched over the video" },
	{ id:'butterchurn-difference', label:'Inside-Out Disco', renderer:'butterchurn', blendMode:'difference', preset:"martin - disco mix 4", description:"Pulsing disco shapes that turn colours inside out" },
	{ id:'butterchurn-exclusion', label:'Cosmic Sherbet', renderer:'butterchurn', blendMode:'exclusion', preset:"TonyMilkdrop - Magellan's Nebula [Flexi - you enter first + multiverse]", description:"Molten nebula swirls that fade the video to pastel" },
	{ id:'butterchurn-color', label:'Technicolour Tea Party', renderer:'butterchurn', blendMode:'color', preset:"Zylot - Paint Spill (Music Reactive Paint Mix)", description:"Paint spills that recolour the video and keep its shading" },
	{ id:'butterchurn-luminosity', label:'Moonlight Etching', renderer:'butterchurn', blendMode:'luminosity', preset:"Geiss - Spiral Artifact", description:"A spiral of light that etches brightness onto the video" },
	// Wintry looks, used by the Christmas celebration
	{ id:'butterchurn-frosty', label:'Frosty Caves', renderer:'butterchurn', blendMode:'screen', preset:"martin - frosty caves 2", description:"Dim icy caverns that glimmer as the music hits" },
	// Follows the faces: the preset changes with the mood most people share
	{ id:'butterchurn-mood', label:'Mood Ring', renderer:'butterchurn', blendMode:'screen', preset:MOOD_PRESETS[MOOD_NEUTRAL], mood:true, description:"Changes to match the faces: joyful, calm, tense, sad or surprised" },
	{ id:'butterchurn-ornament', label:'Star Ornament', renderer:'butterchurn', blendMode:'lighter', preset:"Zylot - Star Ornament", description:"Twinkling stars turning around a glowing ornament" },
	{ id:'notes-horizontal', label:'Notes → Horizontal' },
	{ id:'notes-vertical', label:'Notes ↑ Vertical' },
// Butterchurn thumbnails are made by actions/render-mtv-thumbnails.mjs
].map(mode => Object.freeze({ fftSize:2048, ...(mode.renderer === 'butterchurn' ? { opacity:0.5, thumbnail:`./assets/images/mtv/${mode.id}.webp` } : {}), ...mode })))

export const AUDIO_VISUALISER_MODES = Object.freeze(VISUALISER_MODES.filter(mode => mode.renderer !== 'butterchurn'))
export const MTV_MODES = Object.freeze(VISUALISER_MODES.filter(mode => mode.renderer === 'butterchurn'))

export const getMTVMode = (enabled, type) => enabled ? MTV_MODES.find(mode => mode.id === type) ?? null : null

export const normaliseMTVStrength = value => {
	const strength = value === null || value === undefined || value === '' ? 0.5 : Number(value)
	return Number.isFinite(strength) ? Math.max(0, Math.min(1, strength)) : 0.5
}

const modes = new Map(VISUALISER_MODES.map(mode => [mode.id, mode]))
export const getVisualiserMode = type => modes.get(type) ?? VISUALISER_MODES[0]
export const normaliseVisualiser = type => getVisualiserMode(type).id
