import { VERSION } from '../version.js'
import { isInWebAppiOS, isIOS, isTWAAndroid, isMicrosoftStore, isFirefox } from './platform.js'

const SERVICE_WORKER_URL = '/service-worker.js'
const SERVICE_WORKER_ENABLED = process.env.NODE_ENV !== 'development'
const DISPLAY_MODES = ['fullscreen', 'standalone', 'minimal-ui', 'window-controls-overlay']
const INSTALLED_VERSION_KEY = 'photosynth'

let deferredPrompt = null
let activeRegistration = null

const requestOfflineAudio = registration => {
	registration?.active?.postMessage({ type: 'CACHE_OFFLINE_AUDIO' })
}

const isInWebAppChrome = DISPLAY_MODES.some(mode =>
	window.matchMedia(`(display-mode: ${mode})`).matches,
)
const isRunningAsApp = isInWebAppiOS || isInWebAppChrome || isTWAAndroid || isMicrosoftStore

export const isSupportingBrowser = 'serviceWorker' in navigator

const dispatch = (name, detail = {}) => {
	window.dispatchEvent(new CustomEvent(name, { detail }))
}

navigator.serviceWorker?.addEventListener('message', event => {
	if (event.data?.type === 'OFFLINE_AUDIO_PROGRESS') {
		dispatch('photosynth:offline-progress', event.data)
	}
	if (event.data?.type === 'OFFLINE_AUDIO_READY') {
		dispatch('photosynth:offline-ready', event.data)
	}
	if (event.data?.type === 'OFFLINE_AUDIO_ERROR') {
		dispatch('photosynth:offline-error', event.data)
	}
})

window.addEventListener('online', () => requestOfflineAudio(activeRegistration))

window.addEventListener('beforeinstallprompt', event => {
	event.preventDefault()
	deferredPrompt = event
	dispatch('photosynth:install-available', { prompt: event })
})

window.addEventListener('appinstalled', () => {
	deferredPrompt = null
	dispatch('photosynth:installed')
})

// A network-first page can already be running the waiting worker's release.
// Refresh its offline cache silently instead of offering that release forever.
const getWaitingUpdate = async registration => {
	const worker = registration?.waiting
	if (!worker || !navigator.serviceWorker.controller) return null
	const version = await new Promise(resolve => {
		const channel = new MessageChannel()
		const finish = version => {
			clearTimeout(timeout)
			channel.port1.close()
			channel.port2.close()
			resolve(version)
		}
		const timeout = setTimeout(() => finish(null), 1000)
		channel.port1.onmessage = event => finish(event.data?.version)
		worker.postMessage({ type: 'GET_VERSION' }, [channel.port2])
	})
	if (registration.waiting !== worker) return null
	if (version === VERSION) {
		worker.postMessage({ type: 'SKIP_WAITING' })
		return null
	}
	// Older workers cannot report a version; keep their upgrade path available.
	return worker
}

const watchForUpdate = registration => {
	const announced = new WeakSet()
	const announceWaitingWorker = async () => {
		const worker = await getWaitingUpdate(registration)
		if (!worker || announced.has(worker)) return
		announced.add(worker)
		dispatch('photosynth:update-ready', { registration, worker })
	}

	registration.addEventListener('updatefound', () => {
		const worker = registration.installing
		if (!worker) return
		worker.addEventListener('statechange', () => {
			if (worker.state === 'installed') void announceWaitingWorker()
		})
	})

	navigator.serviceWorker.ready.then(readyRegistration => {
		dispatch('photosynth:offline-shell-ready', { registration: readyRegistration })
		requestOfflineAudio(readyRegistration)
	})
}

const registerServiceWorker = async () => {
	if (!isSupportingBrowser || !SERVICE_WORKER_ENABLED) return null

	const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
		type: 'module',
		updateViaCache: 'none',
	})

	activeRegistration = registration
	watchForUpdate(registration)
	// Updating is optional; slow or unavailable networks must not delay the UI.
	void registration.update().catch(error => {
		console.warn('Unable to check for a service worker update', error)
	})
	return registration
}

const showInstallPrompt = async button => {
	if (!deferredPrompt) {
		return { success: false, log: 'The browser install prompt is not currently available' }
	}

	button.disabled = true
	const prompt = deferredPrompt
	await prompt.prompt()
	const choice = await prompt.userChoice
	const success = choice.outcome === 'accepted'

	if (success) {
		deferredPrompt = null
		button.hidden = true
		if (navigator.storage?.persist) await navigator.storage.persist()
	} else {
		button.disabled = false
	}

	return {
		success,
		log: success ? 'PhotoSYNTH was installed' : 'Installation was dismissed',
	}
}

// Return control to the user if the new worker never takes control.
const CONTROLLER_CHANGE_TIMEOUT = 4000

// Reload only after activation succeeds; a timeout must not restart the prompt.
export const activateWaitingWorker = async (registration = activeRegistration) => {
	registration ??= await navigator.serviceWorker?.getRegistration()
	let waitingWorker = registration?.waiting

	if (!waitingWorker) {
		try {
			await registration?.update()
		} catch (error) {
			console.warn('Unable to check for a service worker update', error)
		}
		waitingWorker = registration?.waiting
	}

	if (waitingWorker) {
		await new Promise((resolve, reject) => {
			const done = () => {
				if (navigator.serviceWorker.controller !== waitingWorker) return
				clearTimeout(timeout)
				navigator.serviceWorker.removeEventListener('controllerchange', done)
				resolve()
			}
			const timeout = setTimeout(() => {
				navigator.serviceWorker.removeEventListener('controllerchange', done)
				reject(new Error('The update has not taken control yet. Please try again.'))
			}, CONTROLLER_CHANGE_TIMEOUT)
			navigator.serviceWorker.addEventListener('controllerchange', done)
			waitingWorker.postMessage({ type: 'SKIP_WAITING' })
		})
	}

	window.location.reload()
	return true
}

export const uninstall = async () => {
	if ('serviceWorker' in navigator) {
		const registrations = await navigator.serviceWorker.getRegistrations()
		await Promise.all(registrations.map(registration => registration.unregister()))
	}

	if ('caches' in window) {
		const cacheNames = await caches.keys()
		await Promise.all(cacheNames
		.filter(cacheName => cacheName.startsWith('phs-') || cacheName === 'static-media')
		.map(cacheName => caches.delete(cacheName)))
	}

	localStorage.removeItem(INSTALLED_VERSION_KEY)
	window.location.reload()
}

export const showChangelog = async domElement => {
	const { fetchChangesAsText, extractLatestVersion } = await import('./changes.js')
	const changes = await fetchChangesAsText()
	if (domElement) domElement.innerHTML = changes
	return { html: changes, version: extractLatestVersion(changes) }
}

export const installOrUpdate = async (debug = false) => {
	const isFirstRun = isSupportingBrowser && SERVICE_WORKER_ENABLED && navigator.serviceWorker.controller === null
	const registration = await registerServiceWorker()
	const updatesAvailable = Boolean(await getWaitingUpdate(registration))
	const previousVersion = localStorage.getItem(INSTALLED_VERSION_KEY)

	localStorage.setItem(INSTALLED_VERSION_KEY, VERSION)

	const state = {
		log: [
			`Service worker ${registration ? 'registered' : 'unavailable'}`,
			`Application version ${VERSION}`,
		],
		online: navigator.onLine,
		offline: !navigator.onLine,
		previousVersion,
		currentVersion: VERSION,
		isInstallable: Boolean(deferredPrompt),
		isFirstRun,
		isRunningAsApp,
		isInstalled: isRunningAsApp,
		hasUpdates: updatesAvailable,
		updatesAvailable,
		updating: Boolean(registration?.installing),
		updated: false,
		newVersionAvailable: updatesAvailable,
		prompt: deferredPrompt,
		install: button => showInstallPrompt(button),
		update: () => activateWaitingWorker(activeRegistration || registration),
		ios: isIOS,
		android: isTWAAndroid,
		microsoft: isMicrosoftStore,
		firefox: isFirefox(),
		pwa: isRunningAsApp,
		displayMode: DISPLAY_MODES.filter(mode => window.matchMedia(`(display-mode: ${mode})`).matches),
	}

	if (debug) console.info('PWA state', state)
	return state
}
