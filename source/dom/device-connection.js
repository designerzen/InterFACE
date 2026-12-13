/**
 * <device-tester data-driver="gamepad">
 * One device's connection test: a status light, a Connect / Disconnect button,
 * optional gadgets and a feedback panel. The markup comes from
 * partials/integrations/device-tester.pug; a driver from device-drivers.js
 * does the device work and reports back through this element.
 *
 * Statuses: disconnected · connecting · connected · disconnecting
 * Drivers marked `automatic` connect without any setup (a gamepad, a keyboard),
 * so once connected their Disconnect button stays disabled.
 */
import { DEVICE_DRIVERS } from './device-drivers.js'

export const DEVICE_STATUSES = Object.freeze(['disconnected', 'connecting', 'connected', 'disconnecting'])

const STATUS_TEXT = Object.freeze({
	disconnected: 'Not connected',
	connecting: 'Connecting…',
	connected: 'Connected',
	disconnecting: 'Disconnecting…',
})

export class DeviceTester extends HTMLElement {

	#driver = null
	#status = 'disconnected'

	get status() {
		return this.#status
	}

	get driver() {
		return this.#driver
	}

	get gadgets() {
		return this.querySelector('[data-gadgets]')
	}

	connectedCallback() {
		if (this.#driver) return
		const createDriver = DEVICE_DRIVERS[this.dataset.driver]
		if (!createDriver) return
		this.#driver = createDriver(this)
		this.button = this.querySelector('[data-connect]')
		this.button?.addEventListener('click', () => this.#toggle())
		this.setStatus('disconnected')
		// Look for devices the browser already allows, without asking for anything
		Promise.resolve()
			.then(() => this.#driver.detect?.())
			.catch(error => console.warn(`[device-tester] ${this.dataset.driver} detection failed`, error))
			.finally(() => {
				if (this.#status === 'disconnected' && this.output === 'Checking for your device…') {
					this.report(this.#driver.idleMessage ?? 'Press Connect to test.')
				}
			})
	}

	disconnectedCallback() {
		this.#driver?.destroy?.()
	}

	get output() {
		return this.querySelector('[data-output-text]')?.textContent ?? ''
	}

	/** Write feedback into the output panel */
	report(message) {
		const text = this.querySelector('[data-output-text]')
		if (text) text.textContent = message
	}

	setStatus(status, message) {
		if (!DEVICE_STATUSES.includes(status)) throw new Error(`Unknown device status: ${status}`)
		const changed = status !== this.#status
		this.#status = status
		this.dataset.status = status
		const label = STATUS_TEXT[status]
		const statusText = this.querySelector('[data-status-text]')
		if (statusText) statusText.textContent = label
		this.#updateButton()
		if (message) this.report(message)

		// Mirror the status on the card so it can be seen while closed
		const card = this.closest('details')
		if (card) {
			card.dataset.status = status
			const badge = card.querySelector(':scope > summary [data-device-status]')
			if (badge) {
				badge.dataset.deviceStatus = status
				badge.textContent = label
			}
		}
		if (changed) {
			this.dispatchEvent(new CustomEvent('device-status', { bubbles: true, detail: { status, title: this.dataset.title } }))
		}
	}

	#updateButton() {
		const button = this.button
		if (!button) return
		const status = this.#status
		const automatic = Boolean(this.#driver?.automatic)
		const busy = status === 'connecting' || status === 'disconnecting'
		const showDisconnect = status === 'connected' || status === 'disconnecting'
		button.textContent = showDisconnect ? 'Disconnect' : (this.#driver?.connectLabel ?? 'Connect')
		button.dataset.action = showDisconnect ? 'disconnect' : 'connect'
		// Devices that connect by themselves cannot be disconnected from a web page
		button.disabled = busy || (showDisconnect && automatic) || Boolean(this.#driver?.unsupported)
		button.title = showDisconnect && automatic
			? 'Connected automatically. Unplug or switch off the device to disconnect it.'
			: ''
	}

	async #toggle() {
		const driver = this.#driver
		if (!driver) return
		try {
			if (this.#status === 'connected') {
				this.setStatus('disconnecting')
				await driver.disconnect?.()
				if (this.#status === 'disconnecting') this.setStatus('disconnected')
			} else if (this.#status === 'disconnected') {
				this.setStatus('connecting')
				await driver.connect?.()
				// A driver that is still waiting (for a button press, say) leaves the status as connecting
			}
		} catch (error) {
			console.warn(`[device-tester] ${this.dataset.driver}`, error)
			this.setStatus('disconnected', driver.describeError?.(error) ?? `Could not connect: ${error?.message ?? error}`)
		}
	}
}

/** Keep a short "Connected now" line up to date for every tester inside root */
export const summariseConnectedDevices = (root = document) => {
	const update = () => {
		const summary = root.querySelector('[data-connected-summary]')
		if (!summary) return
		const connected = [...root.querySelectorAll('device-tester[data-status="connected"]')]
			.map(tester => tester.dataset.title)
		summary.textContent = connected.length
			? `Connected now: ${connected.join(', ')}.`
			: 'No devices connected yet. Plug one in, or open a card below and press Connect.'
		summary.dataset.count = String(connected.length)
	}
	root.addEventListener('device-status', update)
	update()
	return update
}

if (globalThis.customElements && !customElements.get('device-tester')) {
	customElements.define('device-tester', DeviceTester)
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', () => summariseConnectedDevices(), { once: true })
	} else {
		summariseConnectedDevices()
	}
}
