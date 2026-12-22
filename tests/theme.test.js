import { populateThemeSelect, setTheme, setupAppearanceControls, setupThemeControls } from '../source/theme/theme.js'
import { fetchBrandColor } from '../source/settings/palette.js'

describe('theme & appearance controls', () => {
	beforeEach(() => {
		document.documentElement.className = ''
		document.body.className = ''
		document.body.innerHTML = ''
		delete document.documentElement[Symbol.for('photosynth.appearance.controller')]
		localStorage.clear()
	})

	test('does not fail when the optional theme selector is absent', () => {
		expect(() => setupThemeControls(null)).not.toThrow()
		expect(setupThemeControls(null)).toBeNull()
	})

	test('removes previous theme-* class on both html and body when switching themes', () => {
		document.documentElement.className = 'theme-mit interface'
		document.body.className = 'theme-mit loaded'
		const select = document.createElement('select')
		for (const theme of ['theme-default', 'theme-high-contrast', 'theme-neon']) {
			const option = document.createElement('option')
			option.value = theme
			option.textContent = theme
			select.appendChild(option)
		}
		document.body.appendChild(select)
		setupThemeControls(select)

		select.value = 'theme-high-contrast'
		select.dispatchEvent(new Event('change'))
		expect(document.documentElement.classList.contains('theme-high-contrast')).toBe(true)
		expect(document.documentElement.classList.contains('theme-mit')).toBe(false)
		expect(document.documentElement.classList.contains('interface')).toBe(true)
		expect(document.body.classList.contains('theme-high-contrast')).toBe(true)
		expect(document.body.classList.contains('theme-mit')).toBe(false)
		expect(document.body.classList.contains('loaded')).toBe(true)

		select.value = 'theme-neon'
		select.dispatchEvent(new Event('change'))
		expect(document.body.classList.contains('theme-neon')).toBe(true)
		expect(document.body.classList.contains('theme-high-contrast')).toBe(false)
	})

	test('populateThemeSelect adds and selects custom site edition themes with previews', () => {
		const select = document.createElement('select')
		populateThemeSelect(select, { activeTheme: 'theme-rix', siteDefaultTheme: 'theme-rix' })
		expect(select.value).toBe('theme-rix')
		const selectedOption = select.querySelector('option[value="theme-rix"]')
		expect(selectedOption).not.toBeNull()
		expect(selectedOption.querySelector('img.option-thumbnail')).not.toBeNull()
	})

	test('setupAppearanceControls syncs homepage and Options selects, switches and stateMachine', () => {
		document.body.innerHTML = `
			<select id="home-accessibility-preset"></select>
			<select id="select-accessibility-preset"></select>
			<select id="home-select-theme"></select>
			<select id="select-theme"></select>
			<select id="home-select-font"></select>
			<select id="select-font"></select>
			<select id="home-select-text-size"></select>
			<select id="select-text-size"></select>
			<input id="toggle-high-contrast" type="checkbox" role="switch">
			<input id="toggle-photo-sensitive" type="checkbox" role="switch">
			<input id="button-photo-sensitive" type="checkbox">
			<input id="toggle-disable-shortcuts" type="checkbox" role="switch">
			<p id="accessibility-status"></p>
		`
		const store = new Map([['theme', 'theme-mit'], ['photoSensitive', false]])
		const listeners = new Set()
		const stateMachine = {
			get: k => store.get(k),
			set: (k, v) => { store.set(k, v); listeners.forEach(fn => fn(k, v)) },
			addEventListener: fn => listeners.add(fn),
		}

		const controller = setupAppearanceControls({ stateMachine, siteDefaultTheme: 'theme-mit' })
		expect(document.getElementById('home-select-theme').value).toBe('theme-mit')
		expect(document.getElementById('select-theme').value).toBe('theme-mit')

		// Toggle high contrast on, then off -> restores site custom theme (theme-mit)
		const hc = document.getElementById('toggle-high-contrast')
		hc.checked = true
		hc.dispatchEvent(new Event('change'))
		expect(store.get('theme')).toBe('theme-high-contrast')
		expect(document.getElementById('select-theme').value).toBe('theme-high-contrast')

		hc.checked = false
		hc.dispatchEvent(new Event('change'))
		expect(store.get('theme')).toBe('theme-mit')
		expect(document.getElementById('select-theme').value).toBe('theme-mit')

		// Apply dyslexia preset -> updates font, theme, spacing and syncs both selects
		controller.applyPreset('dyslexia')
		expect(document.documentElement.classList.contains('theme-sepia')).toBe(true)
		expect(document.documentElement.dataset.font).toBe('dyslexic')
		expect(document.getElementById('select-font').value).toBe('dyslexic')
		expect(document.getElementById('home-select-text-size').value).toBe('125')

		// Standard preset restores the custom site default theme
		controller.applyPreset('default')
		expect(document.documentElement.classList.contains('theme-mit')).toBe(true)
		expect(document.getElementById('select-theme').value).toBe('theme-mit')
	})

	test('fetchBrandColor handles hex, rgb, hsl and empty --shade-brand without throwing', () => {
		document.body.style.setProperty('--shade-brand', '#ffff00')
		document.body.style.setProperty('--hue-brand', '9')
		expect(() => fetchBrandColor()).not.toThrow()
		expect(fetchBrandColor()).toBe('#ffff00')

		document.body.style.setProperty('--shade-brand', 'rgb(0, 93, 166)')
		expect(fetchBrandColor()).toBe('rgb(0, 93, 166)')

		document.body.style.setProperty('--shade-brand', 'hsl(9, 58%, 35%)')
		document.body.style.setProperty('--hue-brand', '267')
		expect(fetchBrandColor()).toBe('hsl(267,58%,35%)')

		document.body.style.removeProperty('--shade-brand')
		document.body.style.removeProperty('--hue-brand')
		expect(fetchBrandColor()).toMatch(/^hsl\(/)
	})
})
