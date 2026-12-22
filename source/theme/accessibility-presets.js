/**
 * Accessibility presets and appearance preferences shared across the homepage,
 * Options panel, and full-screen Settings dialog.
 *
 * Covers visual (low vision dark/light, colour-blind), reading/dyslexia,
 * neurological (photosensitive/epilepsy, vestibular/motion), motor/switch/speech,
 * cognitive/sensory, deaf/hard-of-hearing, and screen-reader/keyboard workflows.
 */

export const ACCESSIBILITY_STORAGE_KEY = 'photosynth.appearance.v1'

const encodeSvg = svg => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

export const createPresetPreviewDataUrl = ({
	bg = '#242124',
	card = '#e7dbd5',
	ink = '#242124',
	accent = '#8d3525',
	onAccent = '#ffffff',
	badge = 'Aa',
	font = 'sans-serif',
	border = '#877978',
	ring = '',
} = {}) => encodeSvg(
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100" role="img">` +
	`<rect width="160" height="100" rx="8" fill="${bg}"/>` +
	`<rect x="10" y="10" width="140" height="80" rx="6" fill="${card}" stroke="${border}" stroke-width="2"/>` +
	(ring ? `<rect x="16" y="16" width="128" height="68" rx="4" fill="none" stroke="${ring}" stroke-width="3" stroke-dasharray="6 4"/>` : '') +
	`<text x="26" y="57" font-family="${font}" font-size="34" font-weight="700" fill="${ink}">${badge}</text>` +
	`<rect x="92" y="24" width="46" height="18" rx="6" fill="${accent}"/>` +
	`<rect x="101" y="31" width="28" height="4" rx="2" fill="${onAccent}"/>` +
	`<rect x="92" y="50" width="46" height="6" rx="3" fill="${ink}" opacity="0.8"/>` +
	`<rect x="92" y="62" width="34" height="6" rx="3" fill="${ink}" opacity="0.5"/>` +
	`</svg>`
)

export const APPEARANCE_DEFAULTS = Object.freeze({
	preset: 'default',
	theme: null, // null means follow this page's default theme
	font: 'default',
	textSize: '100',
	textSpacing: false,
	largeTargets: false,
	underlineLinks: false,
	strongFocus: false,
	reduceMotion: false,
	photoSensitive: false,
	disableShortcuts: false,
	disableEyeGestures: false,
})

export const APPEARANCE_CHOICES = Object.freeze({
	font: ['default', 'readex', 'dyslexic', 'system'],
	textSize: ['100', '125', '150', '175', '200'],
})

export const FONT_OPTIONS = Object.freeze([
	{
		value: 'default',
		label: 'Oxanium (App default)',
		detail: 'Geometric',
		description: 'PhotoSYNTH’s signature geometric typeface.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#252125', card: '#e7dbd5', ink: '#252125', accent: '#8d3525', badge: 'Aa', font: 'Oxanium, sans-serif' }),
	},
	{
		value: 'readex',
		label: 'ReadexPro',
		detail: 'Low vision',
		description: 'Wide-aperture, high-legibility font designed to reduce visual crowding.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#161f2e', card: '#ffffff', ink: '#141d2c', accent: '#1e4b8f', badge: 'Aa', font: 'ReadexPro, Arial, sans-serif' }),
	},
	{
		value: 'dyslexic',
		label: 'OpenDyslexic',
		detail: 'Dyslexia',
		description: 'Heavy-bottomed letterforms designed to prevent letter flipping and swapping.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#efe2c8', card: '#fff8ea', ink: '#2c1e12', accent: '#7a3600', badge: 'Aa', font: 'OpenDyslexic, sans-serif' }),
	},
	{
		value: 'system',
		label: 'Plain system sans-serif',
		detail: 'Familiar',
		description: 'Uses your device’s built-in accessible sans-serif font.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#1e2830', card: '#f5f7fb', ink: '#141d2c', accent: '#2563eb', badge: 'Aa', font: 'system-ui, Arial, sans-serif' }),
	},
])

export const TEXT_SIZE_OPTIONS = Object.freeze([
	{ value: '100', label: 'Standard — 100%', detail: '1×', description: 'Follows your browser’s default font size.', thumbnail: createPresetPreviewDataUrl({ bg: '#252125', card: '#f5f7fb', ink: '#141d2c', accent: '#8d3525', badge: '100%' }) },
	{ value: '125', label: 'Comfortable — 125%', detail: '1.25×', description: 'Slightly larger labels and instructions.', thumbnail: createPresetPreviewDataUrl({ bg: '#252125', card: '#f5f7fb', ink: '#141d2c', accent: '#8d3525', badge: '125%' }) },
	{ value: '150', label: 'Large — 150%', detail: '1.5×', description: 'Larger text across panels, menus and guides.', thumbnail: createPresetPreviewDataUrl({ bg: '#252125', card: '#f5f7fb', ink: '#141d2c', accent: '#8d3525', badge: '150%' }) },
	{ value: '175', label: 'Larger — 175%', detail: '1.75×', description: 'Strong magnification without losing layout reflow.', thumbnail: createPresetPreviewDataUrl({ bg: '#252125', card: '#f5f7fb', ink: '#141d2c', accent: '#8d3525', badge: '175%' }) },
	{ value: '200', label: 'Extra large — 200%', detail: '2×', description: 'Double-size text meeting WCAG 200% resize guidance.', thumbnail: createPresetPreviewDataUrl({ bg: '#252125', card: '#f5f7fb', ink: '#141d2c', accent: '#8d3525', badge: '200%' }) },
])

export const ACCESSIBILITY_PRESETS = Object.freeze([
	{
		id: 'default',
		group: 'Default',
		label: 'Standard (Site default)',
		detail: 'Reset',
		description: 'Uses this edition’s default theme, font, text size and your device’s motion preference.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#252125', card: '#e7dbd5', ink: '#252125', accent: '#8d3525', badge: 'Aa' }),
		preferences: { ...APPEARANCE_DEFAULTS },
	},
	{
		id: 'low-vision-dark',
		group: 'Vision',
		label: 'Low Vision — High Contrast Dark',
		detail: 'AAA',
		description: 'Black, white and yellow AAA theme, 150% ReadexPro text, large 48px+ targets and strong cyan focus.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#000000', card: '#000000', ink: '#ffffff', accent: '#ffff00', onAccent: '#000000', border: '#ffffff', ring: '#00ffff', badge: 'A+' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'low-vision-dark',
			theme: 'theme-high-contrast',
			font: 'readex',
			textSize: '150',
			largeTargets: true,
			strongFocus: true,
			underlineLinks: true,
		},
	},
	{
		id: 'low-vision-light',
		group: 'Vision',
		label: 'Low Vision — High Contrast Light',
		detail: 'AAA',
		description: 'Pure white and black AAA theme for glare or astigmatism preference, 150% ReadexPro text and large targets.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#ffffff', card: '#ffffff', ink: '#000000', accent: '#0000aa', onAccent: '#ffffff', border: '#000000', ring: '#0000aa', badge: 'A+' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'low-vision-light',
			theme: 'theme-high-contrast-light',
			font: 'readex',
			textSize: '150',
			largeTargets: true,
			strongFocus: true,
			underlineLinks: true,
		},
	},
	{
		id: 'colour-blind',
		group: 'Vision',
		label: 'Colour-Blind Safe (Okabe-Ito)',
		detail: 'CVD safe',
		description: 'Blue, amber and vermilion cues safe for deuteranopia, protanopia and tritanopia, with crisp borders and underlined links.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#0f172a', card: '#162136', ink: '#f8fafc', accent: '#0072b2', onAccent: '#ffffff', border: '#56b4e9', ring: '#e69f00', badge: 'CVD' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'colour-blind',
			theme: 'theme-colour-blind',
			underlineLinks: true,
			strongFocus: true,
		},
	},
	{
		id: 'dyslexia',
		group: 'Reading & Cognitive',
		label: 'Dyslexia & Reading Comfort',
		detail: 'OpenDyslexic',
		description: 'Warm sepia low-glare paper, OpenDyslexic font, 125% text size and wider letter, word and line spacing.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#efe2c8', card: '#fff8ea', ink: '#2c1e12', accent: '#7a3600', onAccent: '#fff8ea', border: '#594431', badge: 'Aa' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'dyslexia',
			theme: 'theme-sepia',
			font: 'dyslexic',
			textSize: '125',
			textSpacing: true,
			underlineLinks: true,
		},
	},
	{
		id: 'cognitive',
		group: 'Reading & Cognitive',
		label: 'Cognitive & Sensory Calm',
		detail: 'Calm',
		description: 'Soft slate/sage theme, ReadexPro font, 125% spaced text, reduced motion and photosensitive-safe visuals.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#182026', card: '#222c34', ink: '#e6edf0', accent: '#2b6b64', onAccent: '#ffffff', border: '#8ad6ce', badge: 'Calm' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'cognitive',
			theme: 'theme-calm',
			font: 'readex',
			textSize: '125',
			textSpacing: true,
			reduceMotion: true,
			photoSensitive: true,
			underlineLinks: true,
		},
	},
	{
		id: 'photosensitive',
		group: 'Seizure & Motion Safety',
		label: 'Photosensitive & Epilepsy Safe',
		detail: 'No flash',
		description: 'Turns off beat-synced flashes, disco/MTV shaders, colour cycling, LED flashing and animated wallpaper.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#182026', card: '#222c34', ink: '#e6edf0', accent: '#2b6b64', onAccent: '#ffffff', border: '#8ad6ce', badge: 'Safe' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'photosensitive',
			theme: 'theme-calm',
			photoSensitive: true,
			reduceMotion: true,
		},
	},
	{
		id: 'vestibular',
		group: 'Seizure & Motion Safety',
		label: 'Motion & Vestibular Comfort',
		detail: 'Still UI',
		description: 'Eliminates interface animations, smooth scrolling, wallpaper drift and flashing overlays.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#182026', card: '#222c34', ink: '#e6edf0', accent: '#5889a8', onAccent: '#ffffff', border: '#8ad6ce', badge: 'Still' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'vestibular',
			theme: 'theme-calm',
			reduceMotion: true,
			photoSensitive: true,
		},
	},
	{
		id: 'motor-switch',
		group: 'Motor, Switch & Speech',
		label: 'Motor, Switch & Speech Input',
		detail: '48px+',
		description: 'Larger 48px+ touch targets, bold focus rings, single-key shortcuts off (WCAG 2.1.4) and eye-blink switching off.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#0e141f', card: '#161f2e', ink: '#f1f5f9', accent: '#2563eb', onAccent: '#ffffff', border: '#93c5fd', ring: '#fbbf24', badge: '48px' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'motor-switch',
			largeTargets: true,
			strongFocus: true,
			disableShortcuts: true,
			disableEyeGestures: true,
		},
	},
	{
		id: 'deaf-hoh',
		group: 'Hearing & Visual Cues',
		label: 'Deaf & Hard of Hearing',
		detail: 'Visual cues',
		description: 'Prioritises on-screen text feedback, captions, visualiser cues, strong focus indicators and underlined links.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#0e141f', card: '#161f2e', ink: '#f1f5f9', accent: '#b83720', onAccent: '#ffffff', border: '#93c5fd', ring: '#fbbf24', badge: 'CC' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'deaf-hoh',
			strongFocus: true,
			underlineLinks: true,
		},
		appOptions: { text: true, spectrogram: true },
	},
	{
		id: 'screen-reader',
		group: 'Assistive Technology',
		label: 'Screen Reader & Keyboard Navigation',
		detail: 'Keyboard',
		description: 'Turns off single-key shortcuts that conflict with browse mode, reduces motion and strengthens focus visibility.',
		thumbnail: createPresetPreviewDataUrl({ bg: '#000000', card: '#0d0d0d', ink: '#ffffff', accent: '#ffff00', onAccent: '#000000', border: '#ffffff', ring: '#00ffff', badge: 'Tab' }),
		preferences: {
			...APPEARANCE_DEFAULTS,
			preset: 'screen-reader',
			strongFocus: true,
			underlineLinks: true,
			reduceMotion: true,
			disableShortcuts: true,
		},
	},
])

export const getAccessibilityPreset = id => ACCESSIBILITY_PRESETS.find(preset => preset.id === id) ?? null

export const buildPresetSelectGroups = (selectedId = 'default') => {
	const groups = new Map()
	for (const preset of ACCESSIBILITY_PRESETS) {
		if (!groups.has(preset.group)) groups.set(preset.group, [])
		groups.get(preset.group).push({
			value: preset.id,
			label: preset.label,
			detail: preset.detail,
			description: preset.description,
			thumbnail: preset.thumbnail,
			selected: preset.id === selectedId,
		})
	}
	if (selectedId === 'custom') {
		groups.set('Custom', [{
			value: 'custom',
			label: 'Custom combination',
			detail: 'Custom',
			description: 'Your current mix of individual theme, reading and interaction settings.',
			selected: true,
		}])
	}
	return [...groups.entries()].map(([group, items]) => ({ group, items }))
}

export const validAppearancePreference = (key, value) => {
	if (!Object.hasOwn(APPEARANCE_DEFAULTS, key)) return false
	if (key === 'preset') return value === 'custom' || Boolean(getAccessibilityPreset(value))
	if (key === 'theme') return value === null || (typeof value === 'string' && /^theme-[a-z0-9-]+$/i.test(value))
	if (APPEARANCE_CHOICES[key]) return APPEARANCE_CHOICES[key].includes(value)
	return typeof value === 'boolean'
}

export const sanitiseAppearancePreferences = source => {
	if (!source || typeof source !== 'object' || Array.isArray(source)) return { ...APPEARANCE_DEFAULTS }
	const result = { ...APPEARANCE_DEFAULTS }
	for (const [key, value] of Object.entries(source)) {
		if (validAppearancePreference(key, value)) result[key] = value
	}
	return result
}

const luminance = hex => {
	const rgb = hex.slice(1).match(/../g).map(value => {
		const channel = parseInt(value, 16) / 255
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
	})
	return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
}

export const contrastRatio = (foreground, background) => {
	const first = luminance(foreground)
	const second = luminance(background)
	return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}
