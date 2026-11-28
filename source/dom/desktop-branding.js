export const setupDesktopBranding = () => {
	const intro = document.getElementById('intro')
	const logo = intro?.querySelector('.logo-photosynth')
	if (!intro || !logo) return

	const dialog = document.createElement('dialog')
	dialog.id = 'desktop-branding'
	dialog.setAttribute('aria-label', 'PhotoSYNTH')

	const close = document.createElement('button')
	close.type = 'button'
	close.className = 'button-close'
	close.autofocus = true
	close.setAttribute('aria-label', 'Close PhotoSYNTH dialog')
	close.addEventListener('click', () => dialog.close())

	const launcher = document.createElement('button')
	launcher.id = 'desktop-branding-launcher'
	launcher.type = 'button'
	launcher.setAttribute('aria-label', 'Open PhotoSYNTH dialog')
	launcher.setAttribute('aria-haspopup', 'dialog')
	launcher.setAttribute('aria-controls', dialog.id)
	launcher.append(logo.cloneNode(true))
	launcher.addEventListener('click', () => dialog.showModal())

	// Keep the shared branding, without the introduction's page layout or
	// performance-state visibility rules applying inside the dialog.
	intro.id = 'desktop-branding-content'
	const link = intro.querySelector('a.logo')
	link?.addEventListener('click', () => dialog.close())
	dialog.append(close, intro)
	document.body.append(dialog, launcher)
}
