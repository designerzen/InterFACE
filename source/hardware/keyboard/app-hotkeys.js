import { getHotkeyManager, matchesKeyboardEvent } from '@tanstack/hotkeys'

// Keep app policy here; layout and browser matching belong to TanStack.
export const TRIAL_OPERATIONAL_KEYS = Object.freeze(['B', 'M', 'R'])
const registrations = new WeakMap()

export const isTrialOperationalKey = event =>
	TRIAL_OPERATIONAL_KEYS.some(key => matchesKeyboardEvent(event, key))

export const registerAppHotkey = (binding, callback, { document = globalThis.document, owner, enabled = () => true, ...options } = {}) => {
	if (!registrations.has(document)) registrations.set(document, new Map())
	const entries = registrations.get(document)
	entries.get(binding)?.()
	const handle = getHotkeyManager().register(binding, event => {
		if (!event.repeat) callback(event)
	}, {
		ignoreDefaultPrevented: true,
		ignoreInputs: true,
		target: document.defaultView,
		...options,
		enabled: () => (!owner || owner.isConnected)
			&& ![...document.querySelectorAll('dialog[open], [aria-modal="true"]')].some(dialog => dialog !== owner)
			&& enabled(),
	})
	const dispose = () => {
		handle.unregister()
		if (entries.get(binding) === dispose) entries.delete(binding)
	}
	entries.set(binding, dispose)
	return dispose
}
