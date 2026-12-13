import { connectReverbControls, connectSelect, enhanceSelect, populateSelect } from '../source/dom/select.js'
import { optionLabel } from '../source/dom/option-label.js'

describe('optional selects', () => {
	test('are safely ignored when the control is not rendered', () => {
		document.body.innerHTML = ''

		expect(connectSelect('missing-select')).toBeNull()
		expect(populateSelect('missing-select', [])).toBeNull()
		expect(connectReverbControls()).toBeNull()
	})
})

describe('rich options', () => {
	test('thumbnails and descriptions are shown in the picker, with a short label for classic selects', () => {
		const select = populateSelect(document.createElement('select'), [{ value:'mood', label:'Mood Ring', thumbnail:'./assets/images/mtv/mood.webp', description:'Changes to match the faces' }])
		const option = select.querySelector('option')
		const thumbnail = option.querySelector('img.option-thumbnail')
		expect(thumbnail.getAttribute('src')).toBe('./assets/images/mtv/mood.webp')
		expect(thumbnail.alt).toBe('')
		expect(thumbnail.getAttribute('aria-hidden')).toBe('true')
		expect(option.querySelector('.option-text .option-label').textContent).toBe('Mood Ring')
		expect(option.querySelector('.option-text .option-description').textContent).toBe('Changes to match the faces')
		expect(option.querySelector('.option-description').getAttribute('aria-hidden')).toBe('true')
		expect(option.getAttribute('aria-description')).toBe('Changes to match the faces')
		expect(optionLabel(option)).toBe('Mood Ring')
		// jsdom has no customizable select, so this option gets the short label
		expect(option.label).toBe('Mood Ring')
	})

	test('customizable selects keep the rich content instead of a label attribute', () => {
		const previous = globalThis.CSS
		globalThis.CSS = { supports:(property, value) => property === 'appearance' && value === 'base-select' }
		try {
			const option = populateSelect(document.createElement('select'), [{ value:'mood', label:'Mood Ring', description:'Changes to match the faces' }]).querySelector('option')
			expect(option.hasAttribute('label')).toBe(false)
			expect(option.querySelector('.option-description')).not.toBeNull()
		} finally {
			globalThis.CSS = previous
		}
	})

	test('options without a description keep their plain layout', () => {
		const option = populateSelect(document.createElement('select'), [{ value:'60', label:'60', detail:'BPM' }]).querySelector('option')
		expect(option.querySelector('.option-text')).toBeNull()
		expect(option.hasAttribute('label')).toBe(false)
		expect(option.hasAttribute('aria-description')).toBe(false)
	})

	test('classic selects keep descriptions as a tooltip', () => {
		const native = document.createElement('select')
		native.setAttribute('data-native-select', '')
		const option = populateSelect(native, [{ value:'mood', label:'Mood Ring', description:'Changes to match the faces' }]).querySelector('option')
		expect(option.textContent).toBe('Mood Ring')
		expect(option.title).toBe('Changes to match the faces')
	})

	test('markup options can ask for a thumbnail and description', () => {
		document.body.innerHTML = '<select><option value="a" data-thumbnail="./a.webp" data-description="An effect">A</option></select>'
		const option = enhanceSelect(document.querySelector('select')).querySelector('option')
		expect(option.querySelector('.option-thumbnail').getAttribute('src')).toBe('./a.webp')
		expect(option.querySelector('.option-description').textContent).toBe('An effect')
		expect(option.label).toBe('A')
	})

	test('group names survive for browsers that ignore legends', () => {
		const select = populateSelect(document.createElement('select'), [{ group:'Slow', items:[{ value:'60', label:'60', detail:'BPM' }] }])
		expect(select.querySelector('optgroup').label).toBe('Slow')
		expect(select.querySelector('legend').textContent).toBe('Slow')
	})

	test('text only browsers can read label and detail as separate words', () => {
		const select = populateSelect(document.createElement('select'), [{ value:'60', label:'60', detail:'BPM' }])
		expect(select.options[0].text).toBe('60 BPM')
	})

	test('labels exclude icons and details, and fall back to plain text', () => {
		const select = populateSelect(document.createElement('select'), [{ value:'a', label:'Front', icon:'📷', detail:'HD' }])
		expect(optionLabel(select.options[0])).toBe('Front')
		expect(optionLabel(new Option(' Plain '))).toBe('Plain')
		expect(optionLabel(undefined)).toBe('')
	})
	test('markup options gain their icons, swatches and details at runtime', () => {
		document.body.innerHTML = `<select>
			<optgroup label="Common" data-icon="<svg></svg>"><option value="a" data-detail="BPM" selected>60</option></optgroup>
			<option value="b" data-swatch="red">Red</option>
			<option value="c">Plain</option>
		</select>`
		const select = enhanceSelect(document.querySelector('select'))
		enhanceSelect(select)
		expect(select.querySelectorAll('legend')).toHaveLength(1)
		expect(select.querySelector('legend svg')).not.toBeNull()
		expect(select.options[0].text).toBe('60 BPM')
		expect(select.value).toBe('a')
		expect(select.options[1].querySelector('.option-swatch').style.getPropertyValue('--swatch')).toBe('red')
		expect(optionLabel(select.options[1])).toBe('Red')
		expect(select.options[2].children).toHaveLength(0)
	})

	test('native selects keep their text options', () => {
		document.body.innerHTML = '<select data-native-select><option data-detail="BPM">60</option></select>'
		expect(enhanceSelect(document.querySelector('select')).options[0].children).toHaveLength(0)
	})
})
