/**
 * Write to the DOM only when the value differs. Rewriting an identical value
 * still wakes MutationObservers, invalidates styles and can make screen readers
 * repeat a live region.
 */
export const setText = (element, text) => {
	const next = String(text)
	if (element.textContent !== next) element.textContent = next
}

export const setAttribute = (element, name, value) => {
	const next = String(value)
	if (element.getAttribute(name) !== next) element.setAttribute(name, next)
}

export const setHidden = (element, hidden) => {
	const next = Boolean(hidden)
	if (element.hidden !== next) element.hidden = next
}
