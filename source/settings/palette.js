const PALETTE = {
	white:"hsl(22, 28%, 87%)",
	dark:"hsl(30, 6%, 14%)",
	grey:"hsl(11, 6%, 50%)",
	cream:"hsl(27, 30%, 45%)",
	brown:"hsl(23, 22%, 30%)",
	blue:"hsl(196, 18%, 33%)",
	green:"hsl(56, 18%, 33%)",
	yellow:"hsl(56, 18%, 33%)",
	orange:"hsl(28, 69%, 38%)",
	red:"hsl(9, 58%, 35%)"
}

export const NOTE_FEEDBACK_COLOURS = Object.freeze({
	C: Object.freeze({ h: 353, s: 78, l: 54 }),
	D: Object.freeze({ h: 20, s: 81, l: 62 }),
	E: Object.freeze({ h: 54, s: 83, l: 68 }),
	F: Object.freeze({ h: 69, s: 54, l: 65 }),
	G: Object.freeze({ h: 177, s: 67, l: 41 }),
	A: Object.freeze({ h: 256, s: 39, l: 46 }),
	B: Object.freeze({ h: 325, s: 90, l: 65 }),
})

export const NOTE_FEEDBACK_MAX_OPACITY = 0.5

export const getNoteFeedbackColour = noteName => {
	if (typeof noteName !== "string")
	{
		return null
	}

	const noteLetter = noteName.trim().charAt(0).toUpperCase()
	return NOTE_FEEDBACK_COLOURS[noteLetter] ?? null
}

export const DEFAULT_COLOURS = {
	// 0->hueRange
	hue:90,
	// percentages
	saturation:80,
	// used to create white mode / black mode and greyscale modes
	luminosity:50,
	// 0->360
	hueRange:360,
	// dots hue? still used?
	dots:60,
	mouth:'rgba(255,0,0,0.5)',
	mouthClosed:'rgba(255,0,0,0.2)',
	lipsUpperInner:'pink',
	lipsLowerInner:'pink',
	midwayBetweenEyes:'blue',
	leftEyeLower0:'red',
	rightEyeLower0:'red',
	leftEyeIris:'yellow',
	rightEyeIris:'yellow',
}

// Simpler colour scheme
export const PASTEL_COLOURS = { ... DEFAULT_COLOURS }

const REGEX_HSL = /^hsl\(\s*(0|[1-9]\d?|[12]\d\d|3[0-5]\d)\s*,\s*((0|[1-9]\d?|100)%)\s*,\s*((0|[1-9]\d?|100)%)\s*\)$/
	
export const fetchBrandColor = () => {
	const target = document.body ?? document.documentElement
	if (!target) return PALETTE.red
	const styles = window.getComputedStyle(target)
	const hueBrand = styles.getPropertyValue('--hue-brand').trim()
	const shadeBrand = styles.getPropertyValue('--shade-brand').trim()
	if (!shadeBrand) return hueBrand ? `hsl(${hueBrand}, 58%, 35%)` : PALETTE.red
	const componentsBrand = shadeBrand.match(REGEX_HSL)
	if (componentsBrand && hueBrand) {
		return `hsl(${hueBrand},${componentsBrand[3]}%,${componentsBrand[5]}%)`
	}
	return shadeBrand
}

export default PALETTE
