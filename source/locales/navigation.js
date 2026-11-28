// Also embedded in generated HTML so the root asset base works before the
// application bundle has loaded. Keep this function self-contained.
export function setupLocaleNavigation() {
	const document = window.document
	if (document.documentElement.dataset.localeNavigationBound) return
	document.documentElement.dataset.localeNavigationBound = 'true'
	const updateLink = link => {
		const url = new URL(link.getAttribute('href'), window.location.href)
		url.search = window.location.search
		url.hash = window.location.hash
		link.href = url.href
	}
	document.addEventListener('click', event => {
		const link = event.target.closest?.('a[href]')
		if (!link) return
		if (link.hasAttribute('data-locale-link')) updateLink(link)
		if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey
			|| event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return
		if (link.getAttribute('href').startsWith('#')) {
			event.preventDefault()
			window.location.hash = link.getAttribute('href')
		}
	})
	for (const link of document.querySelectorAll('[data-locale-link]')) updateLink(link)
}
