import { TextDecoder, TextEncoder } from 'util'
import { setAttribute, setHidden, setText } from '../source/dom/dom-write.js'

beforeEach(() => jest.useFakeTimers())
afterEach(() => {
	jest.useRealTimers()
	jest.restoreAllMocks()
})

test('DOM writers leave unchanged values alone', async () => {
	const element = document.createElement('p')
	setText(element, 3)
	setAttribute(element, 'aria-pressed', false)
	setHidden(element, true)
	const records = []
	const observer = new MutationObserver(mutations => records.push(...mutations))
	observer.observe(element, { attributes: true, childList: true, subtree: true })

	setText(element, '3')
	setAttribute(element, 'aria-pressed', 'false')
	setHidden(element, true)
	records.push(...observer.takeRecords())
	expect(records).toEqual([])

	setText(element, 4)
	records.push(...observer.takeRecords())
	expect(records).toHaveLength(1)
	observer.disconnect()
})

test('an unrelated gamepad is reported once, not on every Picade refresh', async () => {
	global.TextEncoder = TextEncoder
	global.TextDecoder = TextDecoder
	const slots = [{ index: 0, id: 'Other pad', connected: true, mapping: 'standard', buttons: [], axes: [] }]
	navigator.getGamepads = () => slots
	jest.spyOn(console, 'info').mockImplementation(() => {})
	const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
	const { addPicadeMaxEvents } = await import('../source/interface-picade-max.js')
	const application = {
		releasePercussionInputs: jest.fn(),
		clearInputStatus: jest.fn(),
		setInputStatus: jest.fn(),
	}

	addPicadeMaxEvents(application)
	jest.advanceTimersByTime(2000)
	expect(application.releasePercussionInputs).toHaveBeenCalledTimes(1)
	expect(warn).toHaveBeenCalledTimes(1)

	slots[0] = null
	jest.advanceTimersByTime(2000)
	expect(application.releasePercussionInputs).toHaveBeenCalledTimes(2)
	expect(application.picadeMaxInputActive).toBe(false)
	delete navigator.getGamepads
})

test('removing the hero stops its text cycle, even mid-animation', async () => {
	// jsdom cannot parse the component's nested CSS
	jest.spyOn(console, 'error').mockImplementation(() => {})
	const animations = []
	Element.prototype.animate = function () {
		const animation = { cancel: () => {}, onfinish: null }
		animations.push(animation)
		return animation
	}
	await import('../source/web-components/photosynth-hero.js')
	const hero = document.createElement('photosynth-hero')
	document.body.append(hero)
	jest.advanceTimersByTime(2500)
	const textAnimations = animations.filter(animation => animation.onfinish)
	expect(textAnimations.length).toBeGreaterThan(0)

	hero.remove()
	textAnimations.forEach(animation => animation.onfinish())
	expect(jest.getTimerCount()).toBe(0)
	delete Element.prototype.animate
})
