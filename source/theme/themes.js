/**
 * Canonical catalog of PhotoSYNTH themes with inline SVG preview cards
 * for customizable <select> (appearance: base-select) pickers.
 */

export const THEME_PREFIX = 'theme-'

const encodeSvg = svg => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

/**
 * Generate a crisp 16:10 miniature UI preview card showing a theme's
 * page backdrop, card surface, text ink, primary button, selected state and focus ring.
 */
export const createThemePreviewDataUrl = ({
	bg = '#242124',
	card = '#e7dbd5',
	ink = '#242124',
	brand = '#8d3525',
	onBrand = '#ffffff',
	selected = '#a4571e',
	focus = '#ab8a54',
	border = '#555555',
} = {}) => encodeSvg(
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100" role="img">` +
	`<rect width="160" height="100" rx="8" fill="${bg}"/>` +
	`<rect x="10" y="10" width="140" height="58" rx="6" fill="${card}" stroke="${border}" stroke-width="2"/>` +
	`<rect x="18" y="18" width="58" height="9" rx="3" fill="${brand}"/>` +
	`<rect x="18" y="33" width="108" height="5" rx="2.5" fill="${ink}" opacity="0.85"/>` +
	`<rect x="18" y="43" width="84" height="5" rx="2.5" fill="${ink}" opacity="0.55"/>` +
	`<rect x="114" y="18" width="28" height="14" rx="7" fill="${brand}"/>` +
	`<circle cx="134" cy="25" r="5" fill="${onBrand}"/>` +
	`<rect x="10" y="74" width="44" height="16" rx="5" fill="${brand}" stroke="${border}" stroke-width="1.5"/>` +
	`<rect x="20" y="80" width="24" height="4" rx="2" fill="${onBrand}"/>` +
	`<rect x="59" y="74" width="44" height="16" rx="5" fill="${selected}" stroke="${focus}" stroke-width="2.5"/>` +
	`<rect x="69" y="80" width="24" height="4" rx="2" fill="${onBrand}"/>` +
	`<rect x="108" y="74" width="42" height="16" rx="5" fill="${card}" stroke="${border}" stroke-width="1.5"/>` +
	`<rect x="117" y="80" width="24" height="4" rx="2" fill="${ink}"/>` +
	`</svg>`
)

export const THEME_CATALOG = Object.freeze([
	// Accessible & reading themes
	{
		value: 'theme-high-contrast',
		group: 'Accessible & Reading',
		label: 'High Contrast Dark',
		detail: 'AAA',
		description: 'Pure black background, crisp white text, bright yellow buttons and cyan keyboard focus.',
		palette: { bg: '#000000', card: '#000000', ink: '#ffffff', brand: '#ffff00', onBrand: '#000000', selected: '#ffff00', focus: '#00ffff', border: '#ffffff' },
	},
	{
		value: 'theme-high-contrast-light',
		group: 'Accessible & Reading',
		label: 'High Contrast Light',
		detail: 'AAA',
		description: 'Pure white background, solid black text and deep blue accents for glare or light-mode preference.',
		palette: { bg: '#ffffff', card: '#ffffff', ink: '#000000', brand: '#0000aa', onBrand: '#ffffff', selected: '#0000aa', focus: '#0000aa', border: '#000000' },
	},
	{
		value: 'theme-sepia',
		group: 'Accessible & Reading',
		label: 'Warm Sepia',
		detail: 'Low glare',
		description: 'Soft cream paper with dark espresso text to ease visual stress and support dyslexia reading.',
		palette: { bg: '#efe2c8', card: '#fff8ea', ink: '#2c1e12', brand: '#7a3600', onBrand: '#fff8ea', selected: '#6e3508', focus: '#7a3600', border: '#594431' },
	},
	{
		value: 'theme-calm',
		group: 'Accessible & Reading',
		label: 'Calm Low-Glare',
		detail: 'Soft',
		description: 'Muted slate and sage palette with low visual arousal for migraine, sensory or photosensitive comfort.',
		palette: { bg: '#182026', card: '#222c34', ink: '#e6edf0', brand: '#2b6b64', onBrand: '#ffffff', selected: '#2d6660', focus: '#8ad6ce', border: '#5a707d' },
	},
	{
		value: 'theme-colour-blind',
		group: 'Accessible & Reading',
		label: 'Colour-Blind Safe',
		detail: 'Okabe-Ito',
		description: 'Blue, amber and vermilion cues distinguishable across deuteranopia, protanopia and tritanopia.',
		palette: { bg: '#0f172a', card: '#162136', ink: '#f8fafc', brand: '#0072b2', onBrand: '#ffffff', selected: '#e69f00', focus: '#f0e442', border: '#56b4e9' },
	},
	{
		value: 'theme-light',
		group: 'Accessible & Reading',
		label: 'Light Paper',
		detail: 'Daylight',
		description: 'Crisp daylight mode with clean white cards and dark slate typography.',
		palette: { bg: '#edf1f7', card: '#ffffff', ink: '#141d2c', brand: '#9e2a1b', onBrand: '#ffffff', selected: '#1e4b8f', focus: '#1e4b8f', border: '#94a3b8' },
	},
	{
		value: 'theme-dark',
		group: 'Accessible & Reading',
		label: 'Midnight Dark',
		detail: 'Dark',
		description: 'High-readability dark mode with soft slate surfaces and sky-blue focus.',
		palette: { bg: '#0e141f', card: '#161f2e', ink: '#f1f5f9', brand: '#b83720', onBrand: '#ffffff', selected: '#2563eb', focus: '#93c5fd', border: '#475569' },
	},

	// Standard & expressive themes
	{
		value: 'theme-default',
		group: 'Standard & Expressive',
		label: 'Default',
		detail: 'Classic',
		description: 'Original warm PhotoSYNTH terracotta and cream palette.',
		palette: { bg: '#252125', card: '#e7dbd5', ink: '#252125', brand: '#8d3525', onBrand: '#ffffff', selected: '#a4571e', focus: '#ab8a54', border: '#877978' },
	},
	{
		value: 'theme-friendly',
		group: 'Standard & Expressive',
		label: 'Friendly',
		description: 'Dark charcoal controls with warm blue and golden highlights.',
		palette: { bg: '#1c191c', card: '#e7dbd5', ink: '#252125', brand: '#8d3525', onBrand: '#ffffff', selected: '#458fb8', focus: '#d4a64a', border: '#5e5556' },
	},
	{
		value: 'theme-clash',
		group: 'Standard & Expressive',
		label: 'Colour Clash',
		description: 'Bold deep blue controls with bright crimson and yellow active accents.',
		palette: { bg: '#0b1e2d', card: '#e7dbd5', ink: '#141c24', brand: '#095a80', onBrand: '#ffffff', selected: '#b8250b', focus: '#e6b800', border: '#2a7599' },
	},
	{
		value: 'theme-neon',
		group: 'Standard & Expressive',
		label: 'Neon',
		description: 'Vivid magenta, electric cyan and bright yellow accents.',
		palette: { bg: '#160c18', card: '#e7dbd5', ink: '#1a121c', brand: '#c90d6b', onBrand: '#ffffff', selected: '#15b8d9', focus: '#f5e027', border: '#c90d6b' },
	},
	{
		value: 'theme-pastel',
		group: 'Standard & Expressive',
		label: 'Pastel',
		description: 'Soft muted rose, powder blue and gentle buttercream accents.',
		palette: { bg: '#2d2626', card: '#f2eae6', ink: '#2d2626', brand: '#75443d', onBrand: '#ffffff', selected: '#9bbcd0', focus: '#d9c59a', border: '#9e8d8a' },
	},

	// Seasonal editions
	{
		value: 'theme-xmas',
		group: 'Seasonal Editions',
		label: 'Christmas',
		description: 'Holly red controls with snow-white highlights and festive accents.',
		palette: { bg: '#241416', card: '#faf4f0', ink: '#241416', brand: '#bd1e16', onBrand: '#ffffff', selected: '#f5ece6', focus: '#d4a64a', border: '#bd1e16' },
	},
	{
		value: 'theme-valentines',
		group: 'Seasonal Editions',
		label: "Valentine's Day",
		description: 'Rose crimson controls with blush-pink highlights.',
		palette: { bg: '#28141c', card: '#fdf2f6', ink: '#28141c', brand: '#c4255c', onBrand: '#ffffff', selected: '#f7c6d7', focus: '#e85d8c', border: '#c4255c' },
	},
	{
		value: 'theme-easter',
		group: 'Seasonal Editions',
		label: 'Easter',
		description: 'Soft lilac controls with primrose yellow and spring green accents.',
		palette: { bg: '#241c2c', card: '#f8f5fc', ink: '#241c2c', brand: '#7d4ea8', onBrand: '#ffffff', selected: '#e8cf4f', focus: '#66b866', border: '#7d4ea8' },
	},
	{
		value: 'theme-halloween',
		group: 'Seasonal Editions',
		label: 'Halloween',
		description: 'Pumpkin orange controls with deep witch-purple accents.',
		palette: { bg: '#1b1420', card: '#f5eee6', ink: '#1b1420', brand: '#c65a10', onBrand: '#ffffff', selected: '#532e6b', focus: '#f08c28', border: '#c65a10' },
	},
	{
		value: 'theme-newyear',
		group: 'Seasonal Editions',
		label: 'New Year',
		description: 'Midnight navy controls with celebratory gold highlights.',
		palette: { bg: '#12192b', card: '#f4f6fa', ink: '#12192b', brand: '#253c7f', onBrand: '#ffffff', selected: '#e0b030', focus: '#f0c850', border: '#e0b030' },
	},

	// Partner & edition themes
	{
		value: 'theme-mit',
		group: 'Partner Editions',
		label: 'MIT Reality Hack',
		description: 'Royal purple controls with vivid blue and yellow highlights.',
		palette: { bg: '#211824', card: '#f2edf7', ink: '#211824', brand: '#5c2d91', onBrand: '#ffffff', selected: '#1484b8', focus: '#f5be18', border: '#5c2d91' },
	},
	{
		value: 'theme-time',
		group: 'Partner Editions',
		label: 'TiME (Music Education)',
		description: 'TiME cobalt blue and warm gold palette.',
		palette: { bg: '#0c2336', card: '#ffffff', ink: '#12324b', brand: '#005da6', onBrand: '#ffffff', selected: '#f1b544', focus: '#f1b544', border: '#005da6' },
	},
	{
		value: 'theme-wac',
		group: 'Partner Editions',
		label: 'Web Audio Conference',
		description: 'Web Audio Conference edition styling.',
		palette: { bg: '#252125', card: '#e7dbd5', ink: '#252125', brand: '#8d3525', onBrand: '#ffffff', selected: '#a4571e', focus: '#ab8a54', border: '#877978' },
	},
])

export const PARTNER_EDITION_LABELS = Object.freeze({
	'theme-rix': {
		label: 'RIX Inclusive Research',
		description: 'Custom RIX Inclusive Research hackathon edition theme.',
		palette: { bg: '#1d1c26', card: '#f5f4fa', ink: '#1d1c26', brand: '#6b3fa0', onBrand: '#ffffff', selected: '#2b7bb9', focus: '#f2b705', border: '#6b3fa0' },
	},
	'theme-purplestars': {
		label: 'Purple Stars',
		description: 'Custom Purple Stars community music edition theme.',
		palette: { bg: '#21162c', card: '#f7f2fc', ink: '#21162c', brand: '#753bbd', onBrand: '#ffffff', selected: '#d98a16', focus: '#f5c542', border: '#753bbd' },
	},
	'theme-dmlab': {
		label: 'Drake Music (#DMLab)',
		description: 'Custom Drake Music #DMLab edition theme.',
		palette: { bg: '#1a2028', card: '#f4f6f8', ink: '#1a2028', brand: '#9e2b25', onBrand: '#ffffff', selected: '#2a7f62', focus: '#e6a817', border: '#9e2b25' },
	},
	'theme-va': {
		label: 'V&A Museum',
		description: 'Custom Victoria & Albert Museum edition theme.',
		palette: { bg: '#1b1a1c', card: '#f7f4f0', ink: '#1b1a1c', brand: '#8d3525', onBrand: '#ffffff', selected: '#b07d3c', focus: '#d4a64a', border: '#8d3525' },
	},
	'theme-rs': {
		label: 'Royal Society',
		description: 'Custom Royal Society Summer Science Exhibition theme.',
		palette: { bg: '#181e28', card: '#f7f6f2', ink: '#181e28', brand: '#7c2432', onBrand: '#ffffff', selected: '#c59638', focus: '#d4a64a', border: '#7c2432' },
	},
	'theme-lib': {
		label: 'Newham Digital',
		description: 'Custom Newham Digital Inclusion edition theme.',
		palette: { bg: '#18242c', card: '#f3f7f9', ink: '#18242c', brand: '#006b76', onBrand: '#ffffff', selected: '#d97706', focus: '#38bdf8', border: '#006b76' },
	},
	'theme-emf': {
		label: 'EMF Camp',
		description: 'Custom Electromagnetic Fields edition theme.',
		palette: { bg: '#141e18', card: '#f2f7f4', ink: '#141e18', brand: '#2b6e44', onBrand: '#ffffff', selected: '#c97b28', focus: '#7ed386', border: '#2b6e44' },
	},
	'theme-ieee': {
		label: 'IEEE Metaverse',
		description: 'Custom IEEE edition theme.',
		palette: { bg: '#102030', card: '#f2f6fa', ink: '#102030', brand: '#00629b', onBrand: '#ffffff', selected: '#d49022', focus: '#56b4e9', border: '#00629b' },
	},
	'theme-massig': {
		label: 'MASSIG',
		description: 'Custom MIDI Association Accessibility group edition theme.',
		palette: { bg: '#191d24', card: '#f5f6f8', ink: '#191d24', brand: '#2a5a9e', onBrand: '#ffffff', selected: '#d96b27', focus: '#f0c850', border: '#2a5a9e' },
	},
	'theme-allstars': {
		label: 'All Stars',
		description: 'Custom All Stars edition theme.',
	},
	'theme-cenmac': {
		label: 'CENMAC',
		description: 'Custom CENMAC assistive technology edition theme.',
	},
	'theme-digit': {
		label: 'Digit Music',
		description: 'Custom Digit Music edition theme.',
	},
	'theme-high-peak': {
		label: 'High Peak',
		description: 'Custom High Peak edition theme.',
	},
	'theme-jfk': {
		label: 'JFK',
		description: 'Custom JFK edition theme.',
	},
	'theme-science-fair': {
		label: 'Newham Science Fair',
		description: 'Custom Newham Citizens Science Fair edition theme.',
	},
})

export const normalizeThemeName = name => {
	if (!name || typeof name !== 'string') return `${THEME_PREFIX}default`
	const trimmed = name.trim()
	if (!trimmed) return `${THEME_PREFIX}default`
	return trimmed.startsWith(THEME_PREFIX) ? trimmed : `${THEME_PREFIX}${trimmed}`
}

const formatCustomThemeLabel = themeValue => {
	const raw = themeValue.replace(/^theme-/, '')
	return raw.split(/[-_]+/).filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(' ')
}

export const getThemeEntry = themeValue => {
	const value = normalizeThemeName(themeValue)
	const builtIn = THEME_CATALOG.find(item => item.value === value)
	if (builtIn) return builtIn
	const partner = PARTNER_EDITION_LABELS[value]
	return {
		value,
		group: 'This Edition',
		label: partner?.label ?? formatCustomThemeLabel(value),
		detail: 'Edition',
		description: partner?.description ?? 'Custom theme configured for this edition of PhotoSYNTH.',
		palette: partner?.palette ?? THEME_CATALOG.find(item => item.value === 'theme-default').palette,
	}
}

/**
 * Build grouped items for populateSelect() with SVG preview cards.
 * Ensures any custom site theme (e.g. theme-rix, theme-purplestars, theme-mit,
 * theme-xmas) is present, clearly labelled as the site default when applicable,
 * and selected when active.
 */
export const buildThemeSelectGroups = ({ activeTheme = 'theme-default', siteDefaultTheme = null } = {}) => {
	const active = normalizeThemeName(activeTheme)
	const siteDefault = siteDefaultTheme ? normalizeThemeName(siteDefaultTheme) : null
	const groups = new Map()

	const addEntry = (entry, groupOverride = null) => {
		const groupName = groupOverride ?? entry.group
		if (!groups.has(groupName)) groups.set(groupName, [])
		const isSiteDefault = siteDefault && entry.value === siteDefault
		const detail = isSiteDefault ? 'Site default' : entry.detail
		groups.get(groupName).push({
			value: entry.value,
			label: entry.label,
			detail,
			description: entry.description,
			thumbnail: createThemePreviewDataUrl(entry.palette),
			selected: entry.value === active,
		})
	}

	const catalogValues = new Set(THEME_CATALOG.map(entry => entry.value))

	// Put a custom/partner site theme right at the top when this page uses one not in the core list
	if (siteDefault && !catalogValues.has(siteDefault)) {
		addEntry(getThemeEntry(siteDefault), 'This Edition')
	}
	if (active && active !== siteDefault && !catalogValues.has(active)) {
		addEntry(getThemeEntry(active), 'This Edition')
	}

	for (const entry of THEME_CATALOG) {
		addEntry(entry)
	}

	return [...groups.entries()].map(([group, items]) => ({ group, items }))
}
