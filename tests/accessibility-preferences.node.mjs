import test from 'node:test'
import assert from 'node:assert/strict'
import {
	ACCESSIBILITY_PRESETS,
	APPEARANCE_DEFAULTS,
	FONT_OPTIONS,
	TEXT_SIZE_OPTIONS,
	buildPresetSelectGroups,
	contrastRatio,
	getAccessibilityPreset,
	sanitiseAppearancePreferences,
	validAppearancePreference,
} from '../source/theme/accessibility-presets.js'
import {
	THEME_CATALOG,
	buildThemeSelectGroups,
	createThemePreviewDataUrl,
	normalizeThemeName,
} from '../source/theme/themes.js'

test('accessibility presets cover all major disability categories with SVG previews', () => {
	const ids = ACCESSIBILITY_PRESETS.map(preset => preset.id)
	for (const required of [
		'default',
		'low-vision-dark',
		'low-vision-light',
		'colour-blind',
		'dyslexia',
		'cognitive',
		'photosensitive',
		'vestibular',
		'motor-switch',
		'deaf-hoh',
		'screen-reader',
	]) {
		assert.ok(ids.includes(required), `Missing preset: ${required}`)
		const preset = getAccessibilityPreset(required)
		assert.ok(preset.thumbnail.startsWith('data:image/svg+xml;charset=utf-8,'))
		assert.ok(preset.description.length > 10)
	}
	const groups = buildPresetSelectGroups('dyslexia')
	const allItems = groups.flatMap(g => g.items)
	assert.equal(allItems.find(item => item.value === 'dyslexia')?.selected, true)
})

test('sanitiseAppearancePreferences allowlists values and rejects invalid input', () => {
	assert.deepEqual(sanitiseAppearancePreferences(null), APPEARANCE_DEFAULTS)
	assert.deepEqual(sanitiseAppearancePreferences([]), APPEARANCE_DEFAULTS)

	const sanitised = sanitiseAppearancePreferences({
		preset: 'low-vision-dark',
		theme: 'theme-high-contrast',
		font: 'dyslexic',
		textSize: '175',
		photoSensitive: true,
		disableShortcuts: true,
		unknown: 'ignored',
	})
	assert.equal(sanitised.preset, 'low-vision-dark')
	assert.equal(sanitised.theme, 'theme-high-contrast')
	assert.equal(sanitised.font, 'dyslexic')
	assert.equal(sanitised.textSize, '175')
	assert.equal(sanitised.photoSensitive, true)
	assert.equal(sanitised.disableShortcuts, true)
	assert.equal('unknown' in sanitised, false)

	assert.equal(validAppearancePreference('font', 'Comic Sans'), false)
	assert.equal(validAppearancePreference('textSize', '999'), false)
	assert.equal(validAppearancePreference('theme', 'url(javascript:alert(1))'), false)
	assert.equal(validAppearancePreference('photoSensitive', 'yes'), false)
})

test('theme catalog generates SVG preview cards and selects custom edition themes by default', () => {
	assert.equal(normalizeThemeName('mit'), 'theme-mit')
	assert.equal(normalizeThemeName('theme-rix'), 'theme-rix')
	assert.ok(createThemePreviewDataUrl().startsWith('data:image/svg+xml;charset=utf-8,'))

	// Custom partner site theme not in base catalog gets added to "This Edition" and selected
	const rixGroups = buildThemeSelectGroups({ activeTheme: 'theme-rix', siteDefaultTheme: 'theme-rix' })
	assert.equal(rixGroups[0].group, 'This Edition')
	assert.equal(rixGroups[0].items[0].value, 'theme-rix')
	assert.equal(rixGroups[0].items[0].selected, true)
	assert.equal(rixGroups[0].items[0].detail, 'Site default')
	assert.ok(rixGroups[0].items[0].thumbnail.startsWith('data:image/svg+xml;charset=utf-8,'))

	// Built-in edition theme like Christmas is marked "Site default" and selected
	const xmasGroups = buildThemeSelectGroups({ activeTheme: 'theme-xmas', siteDefaultTheme: 'theme-xmas' })
	const xmas = xmasGroups.flatMap(g => g.items).find(item => item.value === 'theme-xmas')
	assert.equal(xmas?.selected, true)
	assert.equal(xmas?.detail, 'Site default')
})

test('accessible theme palettes meet WCAG contrast targets', () => {
	assert.ok(contrastRatio('#000000', '#ffffff') > 20.9)
	assert.equal(contrastRatio('#123456', '#123456'), 1)

	const aaaThemes = ['theme-high-contrast', 'theme-high-contrast-light']
	for (const id of aaaThemes) {
		const entry = THEME_CATALOG.find(item => item.value === id)
		assert.ok(entry, `Missing ${id}`)
		assert.ok(contrastRatio(entry.palette.ink, entry.palette.card) >= 7, `${id} ink/card must meet AAA`)
		assert.ok(contrastRatio(entry.palette.onBrand, entry.palette.brand) >= 7, `${id} brand button must meet AAA`)
	}

	const aaThemes = ['theme-sepia', 'theme-calm', 'theme-colour-blind', 'theme-light', 'theme-dark']
	for (const id of aaThemes) {
		const entry = THEME_CATALOG.find(item => item.value === id)
		assert.ok(entry, `Missing ${id}`)
		assert.ok(contrastRatio(entry.palette.ink, entry.palette.card) >= 4.5, `${id} ink/card must meet AA`)
		assert.ok(contrastRatio(entry.palette.onBrand, entry.palette.brand) >= 4.5, `${id} brand button must meet AA`)
	}

	assert.ok(FONT_OPTIONS.every(opt => opt.thumbnail.startsWith('data:image/svg+xml;charset=utf-8,')))
	assert.ok(TEXT_SIZE_OPTIONS.every(opt => opt.thumbnail.startsWith('data:image/svg+xml;charset=utf-8,')))
})
