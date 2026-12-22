import { populateSelect } from '../dom/select.js'
import { THEME_PREFIX, buildThemeSelectGroups, normalizeThemeName } from './themes.js'
import {
	ACCESSIBILITY_STORAGE_KEY,
	APPEARANCE_DEFAULTS,
	FONT_OPTIONS,
	TEXT_SIZE_OPTIONS,
	buildPresetSelectGroups,
	getAccessibilityPreset,
	sanitiseAppearancePreferences,
	validAppearancePreference,
} from './accessibility-presets.js'

const HIGH_CONTRAST_THEME = 'theme-high-contrast'
let currentTheme = `${THEME_PREFIX}default`

export const getThemeName = t => normalizeThemeName(t)

export const getCurrentTheme = (doc = globalThis.document) => {
	const root = doc?.documentElement
	const body = doc?.body
	const fromRoot = root ? [...root.classList].find(cls => cls.startsWith(THEME_PREFIX)) : null
	const fromBody = body ? [...body.classList].find(cls => cls.startsWith(THEME_PREFIX)) : null
	return fromRoot ?? fromBody ?? currentTheme
}

export const setTheme = (t, doc = globalThis.document) => {
	const next = getThemeName(t)
	currentTheme = next
	for (const target of [doc?.documentElement, doc?.body]) {
		if (!target) continue
		for (const cls of [...target.classList]) {
			if (cls.startsWith(THEME_PREFIX)) {
				target.classList.remove(cls)
			}
		}
		target.classList.add(next)
	}
	return next
}

export const getThemeFromReferer = referer => {
	return referer ? getThemeName(referer) : currentTheme
}

export const populateThemeSelect = (themeSelector, { activeTheme = currentTheme, siteDefaultTheme = null } = {}) => {
	if (!themeSelector) return null
	const normalizedActive = getThemeName(activeTheme)
	const groups = buildThemeSelectGroups({ activeTheme: normalizedActive, siteDefaultTheme })
	populateSelect(themeSelector, groups)
	themeSelector.value = normalizedActive
	return themeSelector
}

export const setupThemeControls = (themeSelector, callback, options = {}) => {
	if (!themeSelector) {
		return null
	}

	if (options.populate) {
		populateThemeSelect(themeSelector, {
			activeTheme: options.activeTheme ?? getCurrentTheme(themeSelector.ownerDocument),
			siteDefaultTheme: options.siteDefaultTheme ?? null,
		})
	} else if (options.activeTheme) {
		const normalized = getThemeName(options.activeTheme)
		if ([...themeSelector.options].some(opt => opt.value === normalized)) {
			themeSelector.value = normalized
		}
	}

	themeSelector.onchange = () => {
		const requestedTheme = themeSelector.value
		setTheme(requestedTheme, themeSelector.ownerDocument)
		callback && callback(requestedTheme)
	}
	return themeSelector
}

const INSTANCE_KEY = Symbol.for('photosynth.appearance.controller')

const readStoredPreferences = () => {
	try {
		return sanitiseAppearancePreferences(JSON.parse(globalThis.localStorage?.getItem(ACCESSIBILITY_STORAGE_KEY)))
	} catch {
		return { ...APPEARANCE_DEFAULTS }
	}
}

const writeStoredPreferences = preferences => {
	try {
		globalThis.localStorage?.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(preferences))
		return true
	} catch {
		return false
	}
}

const ensureSelectOptionValue = (select, value, { siteDefaultTheme = null } = {}) => {
	if (!select) return
	if ([...select.options].some(option => option.value === value)) {
		select.value = value
		return
	}
	populateThemeSelect(select, { activeTheme: value, siteDefaultTheme })
}

/**
 * Unified appearance, theme & accessibility controller.
 *
 * Keeps the homepage quick controls (#accessibility-inclusion), the Options
 * panel (#select-theme and accessibility controls), the full-screen Settings
 * dialog, :root tokens/classes, and stateMachine in two-way sync from initial
 * page load onwards.
 */
export const setupAppearanceControls = ({
	document: doc = globalThis.document,
	stateMachine = null,
	siteDefaultTheme = null,
	onThemeChange = null,
} = {}) => {
	if (!doc) return null
	const root = doc.documentElement
	const existing = root[INSTANCE_KEY]
	if (existing) {
		existing.connect({ stateMachine, siteDefaultTheme, onThemeChange })
		return existing
	}

	const win = doc.defaultView ?? globalThis
	const motionQuery = win.matchMedia?.('(prefers-reduced-motion: reduce)')
	let activeStateMachine = stateMachine
	let baseTheme = normalizeThemeName(siteDefaultTheme ?? globalThis._synth?.theme ?? getCurrentTheme(doc))
	let themeBeforeHighContrast = baseTheme === HIGH_CONTRAST_THEME ? 'theme-default' : baseTheme
	const themeCallbacks = new Set()
	if (onThemeChange) themeCallbacks.add(onThemeChange)

	const preferences = readStoredPreferences()
	let isSyncing = false

	const getSelects = ids => ids.map(id => doc.getElementById(id)).filter(Boolean)
	const themeSelectIds = ['select-theme', 'home-select-theme']
	const presetSelectIds = ['select-accessibility-preset', 'home-accessibility-preset']
	const fontSelectIds = ['select-font', 'home-select-font']
	const textSizeSelectIds = ['select-text-size', 'home-select-text-size']

	const togglePairs = {
		photoSensitive: ['toggle-photo-sensitive', 'button-photo-sensitive'],
		reduceMotion: ['toggle-reduce-motion', 'button-reduce-motion'],
		textSpacing: ['toggle-text-spacing', 'button-text-spacing'],
		largeTargets: ['toggle-large-targets', 'button-large-targets'],
		strongFocus: ['toggle-strong-focus', 'button-strong-focus'],
		underlineLinks: ['toggle-underline-links', 'button-underline-links'],
		disableShortcuts: ['toggle-disable-shortcuts', 'button-disable-shortcuts'],
		disableEyeGestures: ['toggle-disable-eye-gestures', 'button-disable-eye-gestures'],
	}

	const statusEl = () => doc.getElementById('accessibility-status')
	const announce = message => {
		const el = statusEl()
		if (el && message) el.textContent = message
	}

	const resolvedTheme = () => {
		const urlTheme = new URLSearchParams(win.location?.search ?? '').get('theme')
		if (preferences.theme) return normalizeThemeName(preferences.theme)
		if (urlTheme) return normalizeThemeName(urlTheme)
		if (activeStateMachine?.get?.('theme')) return normalizeThemeName(activeStateMachine.get('theme'))
		return baseTheme
	}

	const populateStaticSelects = () => {
		const active = resolvedTheme()
		for (const select of getSelects(themeSelectIds)) {
			populateThemeSelect(select, { activeTheme: active, siteDefaultTheme: baseTheme })
		}
		for (const select of getSelects(presetSelectIds)) {
			populateSelect(select, buildPresetSelectGroups(preferences.preset))
			select.value = preferences.preset
		}
		for (const select of getSelects(fontSelectIds)) {
			populateSelect(select, FONT_OPTIONS.map(item => ({ ...item, selected: item.value === preferences.font })))
			select.value = preferences.font
		}
		for (const select of getSelects(textSizeSelectIds)) {
			populateSelect(select, TEXT_SIZE_OPTIONS.map(item => ({ ...item, selected: item.value === preferences.textSize })))
			select.value = preferences.textSize
		}
	}

	const syncControls = () => {
		isSyncing = true
		try {
			const active = resolvedTheme()
			for (const select of getSelects(themeSelectIds)) {
				ensureSelectOptionValue(select, active, { siteDefaultTheme: baseTheme })
			}
			for (const select of getSelects(presetSelectIds)) {
				const needsCustom = preferences.preset === 'custom' && ![...select.options].some(opt => opt.value === 'custom')
				const hasStaleCustom = preferences.preset !== 'custom' && [...select.options].some(opt => opt.value === 'custom')
				if (needsCustom || hasStaleCustom) {
					populateSelect(select, buildPresetSelectGroups(preferences.preset))
				}
				select.value = preferences.preset
			}
			for (const select of getSelects(fontSelectIds)) {
				select.value = preferences.font
			}
			for (const select of getSelects(textSizeSelectIds)) {
				select.value = preferences.textSize
			}
			const highContrast = doc.getElementById('toggle-high-contrast')
			if (highContrast) {
				highContrast.checked = active === HIGH_CONTRAST_THEME || active === 'theme-high-contrast-light'
			}
			for (const [key, ids] of Object.entries(togglePairs)) {
				const value = key === 'photoSensitive'
					? Boolean(preferences.photoSensitive || activeStateMachine?.get?.('photoSensitive'))
					: Boolean(preferences[key])
				for (const id of ids) {
					const input = doc.getElementById(id)
					if (!input) continue
					input.checked = value
					if (input.parentElement?.tagName === 'LABEL') {
						input.parentElement.classList.toggle('checked', value)
					}
				}
			}
		} finally {
			isSyncing = false
		}
	}

	const applyToDOM = () => {
		const active = resolvedTheme()
		setTheme(active, doc)
		if (active !== HIGH_CONTRAST_THEME && active !== 'theme-high-contrast-light') {
			themeBeforeHighContrast = active
		}

		if (preferences.font === 'default') root.removeAttribute('data-font')
		else root.dataset.font = preferences.font

		if (preferences.textSize === '100') root.removeAttribute('data-text-size')
		else root.dataset.textSize = preferences.textSize

		const effectiveReducedMotion = Boolean(preferences.reduceMotion || motionQuery?.matches)
		const effectivePhotoSensitive = Boolean(preferences.photoSensitive || activeStateMachine?.get?.('photoSensitive'))

		root.classList.toggle('a11y-reduce-motion', effectiveReducedMotion)
		root.classList.toggle('a11y-photoSensitive', effectivePhotoSensitive)
		root.classList.toggle('a11y-textSpacing', Boolean(preferences.textSpacing))
		root.classList.toggle('a11y-largeTargets', Boolean(preferences.largeTargets))
		root.classList.toggle('a11y-underlineLinks', Boolean(preferences.underlineLinks))
		root.classList.toggle('a11y-strongFocus', Boolean(preferences.strongFocus))
		root.classList.toggle('a11y-disableShortcuts', Boolean(preferences.disableShortcuts))
		root.classList.toggle('a11y-disableEyeGestures', Boolean(preferences.disableEyeGestures))

		syncControls()
	}

	const setThemeValue = (nextTheme, { persist = true, markCustom = true, notify = true } = {}) => {
		const normalized = normalizeThemeName(nextTheme)
		preferences.theme = normalized === baseTheme ? null : normalized
		if (markCustom) preferences.preset = 'custom'
		if (activeStateMachine && activeStateMachine.get('theme') !== normalized) {
			activeStateMachine.set('theme', normalized)
		}
		if (persist) writeStoredPreferences(preferences)
		applyToDOM()
		if (notify) {
			for (const cb of themeCallbacks) cb(normalized)
		}
		return normalized
	}

	const setPreference = (key, value, { persist = true, markCustom = true, message = null } = {}) => {
		if (!validAppearancePreference(key, value)) return false
		preferences[key] = value
		if (markCustom && key !== 'preset') preferences.preset = 'custom'
		if (key === 'photoSensitive' && activeStateMachine && Boolean(activeStateMachine.get('photoSensitive')) !== Boolean(value)) {
			activeStateMachine.set('photoSensitive', Boolean(value))
		}
		if (persist) writeStoredPreferences(preferences)
		applyToDOM()
		if (message) announce(message)
		return true
	}

	const applyPreset = presetId => {
		const preset = getAccessibilityPreset(presetId)
		if (!preset) return false
		Object.assign(preferences, APPEARANCE_DEFAULTS, preset.preferences)
		const nextTheme = preset.preferences.theme ?? baseTheme
		preferences.theme = preset.preferences.theme ?? null
		if (activeStateMachine) {
			if (activeStateMachine.get('theme') !== nextTheme) {
				activeStateMachine.set('theme', nextTheme)
			}
			if (Boolean(activeStateMachine.get('photoSensitive')) !== Boolean(preferences.photoSensitive)) {
				activeStateMachine.set('photoSensitive', Boolean(preferences.photoSensitive))
			}
			if (preset.appOptions) {
				for (const [optKey, optValue] of Object.entries(preset.appOptions)) {
					activeStateMachine.set(optKey, optValue)
				}
			}
		}
		writeStoredPreferences(preferences)
		applyToDOM()
		for (const cb of themeCallbacks) cb(nextTheme)
		announce(`Applied preset: ${preset.label}.`)
		return true
	}

	const bindEvents = () => {
		for (const select of getSelects(themeSelectIds)) {
			if (select.dataset.appearanceBound) continue
			select.dataset.appearanceBound = 'true'
			select.addEventListener('change', () => {
				if (isSyncing) return
				const chosen = setThemeValue(select.value)
				announce(`Theme changed to ${select.options[select.selectedIndex]?.textContent?.trim() || chosen}.`)
			})
		}

		for (const select of getSelects(presetSelectIds)) {
			if (select.dataset.appearanceBound) continue
			select.dataset.appearanceBound = 'true'
			select.addEventListener('change', () => {
				if (isSyncing || select.value === 'custom') return
				applyPreset(select.value)
			})
		}

		for (const select of getSelects(fontSelectIds)) {
			if (select.dataset.appearanceBound) continue
			select.dataset.appearanceBound = 'true'
			select.addEventListener('change', () => {
				if (isSyncing) return
				setPreference('font', select.value, { message: `Font changed to ${select.options[select.selectedIndex]?.textContent?.trim() || select.value}.` })
			})
		}

		for (const select of getSelects(textSizeSelectIds)) {
			if (select.dataset.appearanceBound) continue
			select.dataset.appearanceBound = 'true'
			select.addEventListener('change', () => {
				if (isSyncing) return
				setPreference('textSize', select.value, { message: `Text size set to ${select.value}%.` })
			})
		}

		const highContrast = doc.getElementById('toggle-high-contrast')
		if (highContrast && !highContrast.dataset.appearanceBound) {
			highContrast.dataset.appearanceBound = 'true'
			highContrast.addEventListener('change', () => {
				if (isSyncing) return
				const target = highContrast.checked ? HIGH_CONTRAST_THEME : themeBeforeHighContrast
				setThemeValue(target)
				announce(highContrast.checked ? 'High contrast colours enabled.' : 'Restored previous theme.')
			})
		}

		for (const [key, ids] of Object.entries(togglePairs)) {
			for (const id of ids) {
				const input = doc.getElementById(id)
				if (!input || input.dataset.appearanceBound) continue
				input.dataset.appearanceBound = 'true'
				input.addEventListener('change', () => {
					if (isSyncing) return
					setPreference(key, input.checked)
				})
			}
		}

		// Show Cmd instead of Ctrl on Apple devices in the homepage shortcut note
		const shortcutModifier = doc.getElementById('settings-shortcut-modifier')
		if (shortcutModifier && /mac|iphone|ipad/i.test(globalThis.navigator?.platform || '')) {
			shortcutModifier.textContent = 'Cmd'
		}
	}

	const connect = ({ stateMachine: nextStateMachine, siteDefaultTheme: nextSiteDefault, onThemeChange: nextCallback } = {}) => {
		if (nextSiteDefault) {
			baseTheme = normalizeThemeName(nextSiteDefault)
			if (baseTheme !== HIGH_CONTRAST_THEME && themeBeforeHighContrast === 'theme-default') {
				themeBeforeHighContrast = baseTheme
			}
		}
		if (nextCallback) themeCallbacks.add(nextCallback)
		if (nextStateMachine && nextStateMachine !== activeStateMachine) {
			activeStateMachine = nextStateMachine
			const initialFromState = activeStateMachine.get('theme')
			if (initialFromState && !siteDefaultTheme) {
				baseTheme = normalizeThemeName(initialFromState)
			}
			// Sync any user-selected homepage toggles/theme into stateMachine now that it exists
			const targetTheme = resolvedTheme()
			if (activeStateMachine.get('theme') !== targetTheme) {
				activeStateMachine.set('theme', targetTheme)
			}
			if (preferences.photoSensitive && !activeStateMachine.get('photoSensitive')) {
				activeStateMachine.set('photoSensitive', true)
			} else if (activeStateMachine.get('photoSensitive') && !preferences.photoSensitive) {
				preferences.photoSensitive = true
			}
			activeStateMachine.addEventListener?.((key, value) => {
				if (isSyncing) return
				if (key === 'theme' && value) {
					setTheme(value, doc)
					syncControls()
				}
				if (key === 'photoSensitive') {
					preferences.photoSensitive = Boolean(value)
					applyToDOM()
				}
			})
		}
		populateStaticSelects()
		bindEvents()
		applyToDOM()
	}

	motionQuery?.addEventListener?.('change', applyToDOM)
	win.addEventListener?.('storage', event => {
		if (event.storageArea !== globalThis.localStorage || event.key !== ACCESSIBILITY_STORAGE_KEY) return
		Object.assign(preferences, readStoredPreferences())
		applyToDOM()
	})

	populateStaticSelects()
	bindEvents()
	applyToDOM()

	const controller = {
		connect,
		applyPreset,
		setTheme: setThemeValue,
		setPreference,
		refresh: () => {
			populateStaticSelects()
			bindEvents()
			applyToDOM()
		},
		get preferences() { return { ...preferences } },
		get theme() { return resolvedTheme() },
	}
	root[INSTANCE_KEY] = controller
	return controller
}
