// Opened on request from a MIDI device card.
import { setToast } from './tooltips.js'
import { getMIDIPortDisplayName } from '../hardware/digit/cmpsr.js'
import { midiDeviceAssetURL } from '../audio/midi/midi-device-profiles.js'
import { describeMIDIDeviceIntegration, getMIDIDeviceIntegration, INTEGRATION_MODES, INTEGRATION_MONITOR, INTEGRATION_NOTES, setMIDIDeviceIntegration } from '../audio/midi/midi-device-integration.js'

// Extra help for devices whose profiles cannot say enough on their own
const DEVICE_GUIDES = {
	'arcana-strum': {
		mode: INTEGRATION_NOTES,
		steps: [
			'Turn the Strum on with its Power button. USB also charges it.',
			'Choose how it plays above, then select Start playing.',
			'Hold keys under your left hand and move the strum stick across the strings.',
			'Melodic mode plays single notes; the Power button returns to Harmony mode. ♭ and ♯ transpose (hold for an octave), SeptaChords adds 7ths and the Dynamics switch makes volume follow your playing.',
		],
	},
	'digit-cmpsr': {
		mode: INTEGRATION_NOTES,
		steps: [
			'Connect DIGIT CMPSR by USB-C or pair it over Bluetooth LE, then switch it on using the underside button.',
			'CMPSR auto-configures to Play its notes so flicking the joystick in any of its eight directions plays immediately.',
			'Press Pad 3 for Smart Sustain (CC 64): PhotoSYNTH holds each chord smoothly until the next chord.',
			'Hold Pad 1 for three seconds and press Pad 2 to choose a joystick CC mode (Blue CC 102, Red CC 111–118, Purple combined, or Green XY). By default the joystick bends pitch; change modulation or learn Pad 1 & Pad 2 software controls in the Expression & CC tab.',
		],
	},
}

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character])
const personLabel = (person, index) => person?.displayName || person?.name || `Person ${(person?.playerNumber ?? index) + 1}`
const linkHTML = (url, title) => /^https?:/.test(url ?? '') ? `<a href="${escapeHTML(url)}" target="_blank" rel="noopener">${escapeHTML(title)}</a>` : ''

let dialog = null
let returnFocus = null

const getDialog = () => {
	if (dialog?.isConnected) return dialog
	dialog = document.createElement('dialog')
	dialog.className = 'midi-dialog midi-device-guide'
	dialog.setAttribute('aria-labelledby', 'midi-device-guide-title')
	dialog.setAttribute('aria-describedby', 'midi-device-guide-description')
	dialog.addEventListener('close', () => {
		const reason = dialog.returnValue
		setTimeout(() => {
			if (reason !== 'settings' && returnFocus?.isConnected) {
				returnFocus.focus?.({ preventScroll: true })
			}
			returnFocus = null
		})
	})
	document.body.append(dialog)
	return dialog
}

const createModesHTML = selected => `<fieldset class="midi-guide-fieldset midi-device-guide-modes"><legend>How should it play?</legend><div class="midi-choice-list">${INTEGRATION_MODES.map(([mode, title, description]) => `<label class="midi-choice-card"><input class="midi-radio" type="radio" name="midi-guide-mode" value="${mode}"${mode === selected ? ' checked' : ''}><span class="midi-choice-copy"><strong>${escapeHTML(title)}</strong><span class="midi-choice-desc">${escapeHTML(description)}</span></span></label>`).join('')}</div></fieldset>`

const createPeopleHTML = (people, selected) => `<fieldset class="midi-guide-fieldset midi-device-guide-people"><legend>Play for</legend><div class="midi-chip-grid">${people.map((person, index) => `<label class="midi-check-chip"><input class="midi-checkbox" type="checkbox" name="midi-guide-person" value="${person.playerNumber ?? index}"${selected.includes(person.playerNumber ?? index) ? ' checked' : ''}><span>${escapeHTML(personLabel(person, index))}</span></label>`).join('')}</div><p class="midi-field-hint">Leave everyone unticked to follow whoever is active.</p></fieldset>`

const createEchoHTML = echoes => `<label class="midi-check-row midi-device-guide-echo"><input class="midi-checkbox" type="checkbox" name="midi-guide-echo"${echoes ? ' checked' : ''}><span class="midi-choice-copy"><strong>Loop protection (recommended)</strong><span class="midi-choice-desc">Prevents feedback if this device echoes MIDI back. Only untick if MIDI thru and echo are switched off on the device.</span></span></label>`

const createDetailsHTML = (profile, guide, name) => {
	const diagram = profile?.assets.connections ?? profile?.assets.diagram
	const links = profile ? [linkHTML(profile.productUrl, 'Product page'), ...profile.documentation.map(({ url, title }) => linkHTML(url, title))].filter(Boolean) : []
	const parts = [
		guide?.steps?.length ? `<section class="midi-guide-section"><h3>Quick tips</h3><ol class="midi-device-guide-steps">${guide.steps.map(step => `<li>${escapeHTML(step)}</li>`).join('')}</ol></section>` : '',
		profile?.abilities.length ? `<section class="midi-guide-section"><h3>What it can do</h3><ul class="midi-device-tags">${profile.abilities.map(ability => `<li>${escapeHTML(ability)}</li>`).join('')}</ul></section>` : '',
		diagram ? `<figure class="midi-device-diagrams"><img src="${escapeHTML(midiDeviceAssetURL(diagram))}" alt="${escapeHTML(`${name} connections diagram`)}" loading="lazy" decoding="async"></figure>` : '',
		profile?.notice ? `<section class="midi-guide-section"><h3>Setup notes</h3><p>${escapeHTML(profile.notice)}</p></section>` : '',
		links.length ? `<section class="midi-guide-section"><h3>Manuals and support</h3><ul class="midi-device-list">${links.map(link => `<li>${link}</li>`).join('')}</ul></section>` : '',
	].filter(Boolean).join('')
	if (!parts) return ''
	return `<details class="midi-guide-details"${guide?.steps?.length ? ' open' : ''}><summary>Device tips &amp; specs</summary><div class="midi-guide-details-body">${parts}</div></details>`
}

const createGuideHTML = (group, people) => {
	const { profile, input, output } = group
	const port = input ?? output
	const name = profile?.name ?? getMIDIPortDisplayName(port, 'MIDI device')
	const guide = DEVICE_GUIDES[profile?.id]
	const integration = getMIDIDeviceIntegration(port)
	const mode = integration.configured ? integration.mode : guide?.mode ?? INTEGRATION_NOTES
	const direction = input && output ? 'Sends and receives MIDI' : input ? 'Sends MIDI to PhotoSYNTH' : 'Receives MIDI from PhotoSYNTH'
	const subtitle = [profile?.manufacturer ?? port.manufacturer, direction].filter(Boolean).join(' · ')
	const intro = profile?.description ?? (input
		? 'Ready to use. Choose how this device should play below, then select Start playing.'
		: 'Ready to receive notes from PhotoSYNTH. Assign players to it in MIDI settings, or test it from its device card.')
	const details = createDetailsHTML(profile, guide, name)
	return `<form class="midi-dialog-form" method="dialog">
		<header class="midi-dialog-header midi-device-guide-header">
			${profile?.assets.icon ? `<img class="midi-dialog-icon" src="${escapeHTML(midiDeviceAssetURL(profile.assets.icon))}" alt="" width="44" height="44">` : ''}
			<div class="midi-dialog-heading">
				<h2 id="midi-device-guide-title">${escapeHTML(name)} connected</h2>
				<p class="midi-dialog-subtitle">${escapeHTML(subtitle)}</p>
			</div>
			<button class="button-close" type="submit" value="close" aria-label="Close device guide" title="Close (Esc)"></button>
		</header>
		<div class="midi-dialog-body">
			<p id="midi-device-guide-description" class="midi-dialog-intro">${escapeHTML(intro)}</p>
			${input ? createModesHTML(mode) : ''}
			${input && people.length ? createPeopleHTML(people, integration.people) : ''}
			${input && output ? createEchoHTML(integration.echoes) : ''}
			${details}
		</div>
		<menu class="midi-dialog-actions midi-device-guide-actions">
			${input
				? '<button class="midi-button midi-button-primary" type="submit" value="save" autofocus>Start playing</button><button class="midi-button midi-button-secondary" type="submit" value="monitor">Monitor only</button>'
				: '<button class="midi-button midi-button-primary" type="submit" value="seen" autofocus>Done</button>'}
			<button class="midi-button midi-button-ghost" type="button" data-midi-guide-settings>MIDI settings</button>
		</menu>
	</form>`
}

/**
 * Show the guide for one device
 * @param {{profile:Object|null, input:Object|null, output:Object|null}} group
 * @param {Array} people
 */
export const showMIDIDeviceGuide = (group, people = []) => {
	const element = getDialog()
	if (!element.open && document.activeElement && !element.contains(document.activeElement)) {
		returnFocus = document.activeElement
	}
	if (element.open) element.close()
	element.innerHTML = createGuideHTML(group, people)
	const port = group.input ?? group.output
	const peopleFieldset = element.querySelector('.midi-device-guide-people')
	const syncModeState = () => {
		if (!peopleFieldset) return
		const selected = element.querySelector('[name="midi-guide-mode"]:checked')?.value
		peopleFieldset.disabled = selected === INTEGRATION_MONITOR
	}
	element.querySelector('.midi-device-guide-modes')?.addEventListener('change', syncModeState)
	syncModeState()
	element.querySelector('[data-midi-guide-settings]')?.addEventListener('click', () => {
		element.close('settings')
		document.querySelector('[href="#folder-midi"]')?.click()
	})
	element.querySelector('form').addEventListener('submit', event => {
		const choice = event.submitter?.value
		const form = event.target
		const echoes = form.querySelector('[name="midi-guide-echo"]')?.checked
		if (choice === 'save') {
			const mode = form.querySelector('[name="midi-guide-mode"]:checked')?.value ?? INTEGRATION_NOTES
			const chosen = [...form.querySelectorAll('[name="midi-guide-person"]:checked')].map(box => Number(box.value))
			const integration = setMIDIDeviceIntegration(port, { mode, people:chosen, echoes })
			setToast(escapeHTML(`${element.querySelector('h2').textContent} · ${describeMIDIDeviceIntegration(integration, people)}`))
		} else if (choice === 'monitor' || choice === 'seen') {
			setMIDIDeviceIntegration(port, { mode:INTEGRATION_MONITOR, echoes })
		}
	})
	if (typeof element.showModal === 'function') element.showModal()
	else element.setAttribute('open', '')
	const body = element.querySelector('.midi-dialog-body')
	if (body) body.scrollTop = 0
}
