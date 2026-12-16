/** @jest-environment node */
import { applyElectronCommandLineSwitches, getElectronCommandLineSwitches } from '../source/electron/electron-utils.ts'

describe('Electron command-line switches', () => {
	test('disables DirectComposition and partial swap on Windows while keeping backgrounding disabled', () => {
		expect(getElectronCommandLineSwitches('win32')).toEqual([
			'disable-renderer-backgrounding',
			'disable-background-timer-throttling',
			'disable-direct-composition',
			'disable-partial-swap',
		])
	})

	test.each(['darwin', 'linux'])('keeps only backgrounding switches on %s', platform => {
		expect(getElectronCommandLineSwitches(platform)).toEqual([
			'disable-renderer-backgrounding',
			'disable-background-timer-throttling',
		])
	})

	test('appends each switch to Electron commandLine in order', () => {
		const appendSwitch = jest.fn()
		applyElectronCommandLineSwitches({ appendSwitch }, 'win32')
		expect(appendSwitch.mock.calls).toEqual([
			['disable-renderer-backgrounding'],
			['disable-background-timer-throttling'],
			['disable-direct-composition'],
			['disable-partial-swap'],
		])
	})
})
