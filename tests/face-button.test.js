jest.mock('stats-gl', () => jest.fn())
jest.mock('../source/capabilities.js', () => ({ hasOffscreenCanvasCapability: () => false }))
jest.mock('../source/visual/2d.text.js', () => ({}))

import { readFileSync, readdirSync } from 'fs'
import AbstractDisplay from '../source/display/display-abstract.js'
import Display2D from '../source/display/display-canvas-2d.js'
import { DEAFULT_OPTIONS_DISPLAY } from '../source/settings/options.displays.js'

const face = () => ({ moveButton: jest.fn(), data: { box: { xMin: 0.2, yMin: 0.2, width: 0.3, height: 0.3 } } })

const display = (options = { ...DEAFULT_OPTIONS_DISPLAY }) =>
	new AbstractDisplay(document.createElement('canvas'), 640, 480, options)

/** Run frames and report which of them moved this person's button */
const movedOn = (instance, person, frames, draw = () => instance.followPersonButton(person, person.data)) => {
	const moved = []
	for (let frame = 0; frame < frames; frame++) {
		const before = person.moveButton.mock.calls.length
		draw()
		if (person.moveButton.mock.calls.length > before) moved.push(frame)
		instance.count++
	}
	return moved
}

test('the button follows a face on every third frame', () => {
	expect(DEAFULT_OPTIONS_DISPLAY.updateFaceButtonAfter).toBe(3)
	expect(movedOn(display(), face(), 10)).toEqual([0, 3, 6, 9])
	expect(movedOn(display({}), face(), 7)).toEqual([0, 3, 6])
})

test('each person is timed separately, whenever they arrive', () => {
	const instance = display()
	const first = face()
	const second = face()
	for (let frame = 0; frame < 8; frame++) {
		instance.followPersonButton(first, first.data)
		if (frame >= 2) instance.followPersonButton(second, second.data)
		// drawing the same face twice in a frame must not move it twice
		instance.followPersonButton(first, first.data)
		instance.count++
	}
	expect(first.moveButton).toHaveBeenCalledTimes(3) // frames 0, 3 and 6
	expect(second.moveButton).toHaveBeenCalledTimes(2) // frames 2 and 5
})

test('the button keeps following after the frame counter wraps', () => {
	const instance = display()
	const person = face()
	instance.count = 1000
	instance.followPersonButton(person, person.data)
	instance.count = 0
	instance.followPersonButton(person, person.data)
	expect(person.moveButton).toHaveBeenCalledTimes(2)
})

test('the Canvas 2D display counts frames and throttles its button', () => {
	const instance = Object.create(Display2D.prototype)
	Object.assign(instance, { count: 0, options: {} })
	const person = face()
	const moved = movedOn(instance, person, 7, () => instance.drawPerson(person))
	expect(moved).toEqual([0, 3, 6])

	instance.count = 0
	instance.render()
	instance.render()
	expect(instance.count).toBe(2)
})

test('no display moves a button around the shared throttle', () => {
	const offenders = readdirSync('source/display')
		.filter(file => file.endsWith('.js') && file !== 'display-abstract.js')
		.filter(file => /(this|super)\.movePersonButton\(/.test(readFileSync(`source/display/${file}`, 'utf8')))
	expect(offenders).toEqual([])
})

test('hiding the mask does not stop the button following the face', () => {
	const late = readdirSync('source/display')
		.filter(file => file.endsWith('.js'))
		.filter(file => {
			const source = readFileSync(`source/display/${file}`, 'utf8')
			const body = source.slice(source.indexOf('drawPerson('))
			const maskReturn = body.search(/drawMask === false\)\s*return/)
			const follow = body.indexOf('followPersonButton(')
			return maskReturn >= 0 && follow >= 0 && maskReturn < follow
		})
	expect(late).toEqual([])
})
