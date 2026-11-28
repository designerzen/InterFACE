// Also embedded in generated HTML so the root asset base works before the
// application bundle has loaded. Keep this function self-contained.
export function setupLocaleNavigation(preferenceKey = 'photosynth.locale') {
	const document = window.document
	if (document.documentElement.dataset.localeNavigationBound) return
	document.documentElement.dataset.localeNavigationBound = 'true'
	const updateLink = link => {
		const url = new URL(link.getAttribute('href'), window.location.href)
		url.search = window.location.search
		url.hash = window.location.hash
		link.href = url.href
		if (link.lang === document.documentElement.lang) link.setAttribute('aria-current', 'page')
		else link.removeAttribute('aria-current')
	}
	const closeMenus = (target, restoreFocus = false) => {
		for (const menu of document.querySelectorAll('[data-language-menu][open]')) {
			if (target && menu.contains(target)) continue
			menu.open = false
			if (restoreFocus) menu.querySelector('summary')?.focus()
		}
	}
	document.addEventListener('keydown', event => {
		if (event.key === 'Escape') closeMenus(null, true)
	})
	document.addEventListener('click', event => {
		closeMenus(event.target)
		const link = event.target.closest?.('a[href]')
		if (!link) return
		if (link.hasAttribute('data-locale-link')) {
			updateLink(link)
			if (!event.defaultPrevented && new URL(link.href).origin === window.location.origin) {
				try { window.localStorage.setItem(preferenceKey, link.lang) } catch {}
			}
		}
		if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey
			|| event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return
		if (link.getAttribute('href').startsWith('#')) {
			event.preventDefault()
			window.location.hash = link.getAttribute('href')
		}
	})
	for (const link of document.querySelectorAll('[data-locale-link]')) updateLink(link)
}
