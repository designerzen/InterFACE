/**
 * @jest-environment jsdom
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { getYoshimiPatches } from '../source/audio/voice-patches.js'
import { getMIDIDeviceIntegration, INTEGRATION_ROOT, setMIDIDeviceIntegration } from '../source/audio/midi/midi-device-integration.js'

const KEY = 'photosynth-midi-device-integrations'

describe('modules delegated to audiobus', () => {
	test('MIDI devices saved before the move are still read and written', () => {
		localStorage.setItem(KEY, JSON.stringify({ 'korg:nanokey': { mode: INTEGRATION_ROOT, people: [1], channel: 3, echoes: false, drums: false } }))
		expect(getMIDIDeviceIntegration({ manufacturer: 'Korg', name: 'nanoKEY' }))
			.toEqual({ mode: INTEGRATION_ROOT, people: [1], channel: 3, echoes: false, drums: false, configured: true })
		setMIDIDeviceIntegration({ manufacturer: 'Roland', name: 'A-49' }, { mode: INTEGRATION_ROOT })
		expect(Object.keys(JSON.parse(localStorage.getItem(KEY)))).toEqual(['korg:nanokey', 'roland:a-49'])
	})

	test.each([
		[4, 'Rhodes/0001-DX Rhodes 1.xiz'],
		[62, 'Brass/0001-FM Thrumpet.xiz'],
		[121, 'Noises/0003-Noise1.xiz'],
	])('Yoshimi program %i keeps the patch its loudness was measured with', (program, id) => {
		const banks = JSON.parse(readFileSync(path.join(__dirname, '../static/wam/banks/root.json'), 'utf8'))
		expect(getYoshimiPatches(banks, program)[0].id).toBe(id)
	})
})
