
/**
 * This is the default root loader for the app
 * It is responsible for loading in as much data upfront as possible
 * before showing a UI from those external libs
 * http://localhost:909/?advancedMode=false&showSettings=false&showPiano=false&metronome=false&backingTrack=false&clear=false&synch=true&disco=false&overlays=true&masks=true&eyes=true&quantise=true&text=true&spectrogram=true&speak=true&debug=true&muted=false&duet=false&stereo=true&stereoPan=true&midiChannel=all&bpm=200&autoHide=false&loadMIDIPerformance=false&useGamePad=true&model=face&instrumentPack=FatBoy&instrumentPacks=FatBoy%2CFluidR3_GM%2CMusyngKite&photoSensitive=false&automationMode=false
 */
import { VERSION } from './version.js'
import { getReferer, getRefererHostname, forceSecure, getEditionFromURL } from './utils/location-handler.js'
import { setLoadProgress } from './dom/load-progress.js'
import { getAppLocale } from './locales/i18n.js'
import { LOCALE_PREFERENCE_KEY } from './locales/locale.js'
import { setupLocaleNavigation } from './locales/navigation.js'
import { getDomainDefaults, INSTRUMENT_OPTIONS } from './settings/options.js'
import { applyCelebrationOptions } from './settings/celebrations.js'
import { showChangelog, installOrUpdate, uninstall, activateWaitingWorker } from './pwa/installation.js'
import { showError } from './dom/errors.js'
import { addToolTips, setToast } from './dom/tooltips.js'
import { MOUSE_HELD, MOUSE_TAP, addMouseTapAndHoldEvents } from './hardware/mouse.js'
import { updateCapabalitiesTable } from './dom/compatability.js'
import { APPLICATION_EVENTS, createInterface } from './interface.js'
import { startBackground } from './dom/start-background.js'
import { observeVideoStarted } from './hardware/video-started.js'
import { isReturningUser, updateSummaryText } from './dom/session-summary.js'
import { showCelebrationCalendar } from './dom/ui.celebration-calendar.js'
import { getCelebrationNow } from './settings/celebration-calendar.js'
import { prepareLookingGlassIntegration } from './dom/looking-glass-integration.js'
import { setupAppearanceControls } from './theme/theme.js'

import WebMIDIClass from './audio/midi/midi-connection-webmidi.js'

import Capabilities from './capabilities.js'
import Title from './dom/window-title.js'

const title = new Title()

// This teaches us which kind of an app this is, can be,
// and what we can do with the tech installed in this device
const capabilities = new Capabilities()

// for custom path editions rather than on unique domains
// instead you can have over-rides both in the globalThis._synth space
// or else via a named route here
const DOMAIN = getEditionFromURL()[0]
const HOST = getRefererHostname()
const LTD = HOST.split('.').pop()

const IS_DEVELOPMENT_MODE = process.env.NODE_ENV === "development"
const body = document.documentElement
const language = getAppLocale()
body.lang = language
setupLocaleNavigation(LOCALE_PREFERENCE_KEY)
const debugMode = IS_DEVELOPMENT_MODE || new URLSearchParams(window.location.search).has("debug")

// if on http flip to https and exit (should be handled by headers)
forceSecure(IS_DEVELOPMENT_MODE)

// start loading / updating..."loading",
const bodyClassList = body.classList
// NB. see _base.pug for double of this - this is just in case
bodyClassList.toggle("loading", true)
// add a special class to the app to frame it
bodyClassList.toggle("interface", true)
bodyClassList.toggle( "debug", debugMode )
bodyClassList.add( LTD)

// Discover optional display hardware before onboarding, then preload only if found.
prepareLookingGlassIntegration()

const background = startBackground()
const backgroundVideo = document.getElementById('webcam')
const stopVideoObserver = backgroundVideo ? observeVideoStarted(backgroundVideo) : () => {}
window.addEventListener('pagehide', stopVideoObserver, { once: true })

let installWaitingUpdate = null
let upgradePromptShown = false

const runUpgrade = async upgradeButtons => {
	// swap the prompt for the loader, so nothing else can be pressed before the reload
	document.getElementById("pwa-updates")?.close()
	document.getElementById("pwa-installing")?.showModal()
	upgradeButtons.forEach(button => {
		button.disabled = true
		button.setAttribute('aria-busy', 'true')
	})
	try {
		await (installWaitingUpdate ?? activateWaitingWorker)()
	} catch (error) {
		console.warn('Unable to install the update', error)
		document.getElementById("pwa-installing")?.close()
		upgradeButtons.forEach(button => {
			button.disabled = false
			button.removeAttribute('aria-busy')
		})
		setToast('The update could not finish. You can keep playing and try again later.')
	}
}

const showUpgradeDialog = updateAction => {
	if (updateAction) installWaitingUpdate = updateAction
	// Dismissing an automatic prompt lasts for this visit, even if the worker
	// reports readiness again. Holding the version still opens it explicitly.
	if (updateAction && upgradePromptShown) return
	upgradePromptShown = true

	const updateDialog = document.getElementById("pwa-updates")
	const upgradeButtons = [
		document.getElementById("button-update"),
		document.getElementById("upgrade-pwa"),
	].filter(Boolean)

	showChangelog(document.getElementById("changelog")).then(result => {
		const latestVersion = typeof result === 'object' ? result?.version : null
		if (!latestVersion) return
		const titleEl = document.getElementById("pwa-updates-title")
		if (titleEl) {
			titleEl.textContent = latestVersion !== VERSION
				? `Update available — v${latestVersion}`
				: 'Updates available!'
		}
		upgradeButtons.forEach(button => {
			button.title = `Upgrade to v${latestVersion}`
		})
	}).catch(error => {
		console.warn('Unable to load the changelog', error)
	})

	upgradeButtons.forEach(button => {
		button.hidden = false
		button.disabled = false
		if (!button.dataset.updateBound) {
			button.dataset.updateBound = 'true'
			button.addEventListener('click', () => runUpgrade(upgradeButtons))
		}
	})

	if (updateDialog && !updateDialog.open) updateDialog.showModal()
}

/**
 * Start loading the app and dependencies
 */
const start = async () => {

	setLoadProgress(0.5, " ")

	// if we have a specific referer, we can change the options accordingly
	// allow different domains to show different styles / options / configs
	// current domains that point this way include :
	// interface.place
	// interface.lol	<- defaults to simple 'kid' mode
	// interface.band	<- defaults to duet mode
	// const referer = getReferer()
	
	// we can also inject specific options through an object set
	// in a global space in the DOM script for custom html options
	const globalOptions = Object.assign({}, globalThis._synth)
	// then we fetch the defaults for this domain if specified
	const domainOptions = getDomainDefaults(HOST)
	// now combine both data sets, favouring global options over a celebration's
	// (such as Christmas) and those over domain options. Only keys the domain
	// options know are kept
	const defaultOptions = applyCelebrationOptions(domainOptions, globalOptions)

	// Apply the edition's default theme and wire homepage accessibility controls
	// immediately so selects and switches work before the player selector loads.
	setupAppearanceControls({ siteDefaultTheme: defaultOptions.theme })

	// and the start time for metrics
	let startLoadTime = Date.now()
	let failed = false

	const loadInterfaceAndAssembleApplication = async () => {

		const { createStore } = await import('./utils/store')
		const store = createStore()

		// This is tweaking out being imported on CloudFlare.
		// I don't know why it is not working.
		// It is almost as if it is being lazy loaded twice
		// if (!WebMIDIClass)
		// {
			// const WebMIDIClass = await import('./audio/midi/midi-connection-webmidi.js').default
		// }

	// const testMIDI = (await import( "./audio/instruments/instrument.midi.js")).default
		
		// NEVER LAZILY LOAD THE APP - IT WILL BREAK EVERYTHING
		// const {createInterface} = await import( "./interface.js")
	
		const application = await createInterface(
			defaultOptions,
			store,
			capabilities,
			/* You can pass in an object or a string! */
			INSTRUMENT_OPTIONS.list,
			[WebMIDIClass],
			language,
			(loadProgress, message, hideLoader = false) => {

				if (failed) {
					// already failed so why show more loading?
					console.error("FATAL : Failed to load", { loadProgress, message, hideLoader })
					throw Error("Failed to load due to an unexpected error")
				}

				if (loadProgress !== 0.5) {
					// reset the timer during the half time show
					startLoadTime = Date.now()
				}

				// const elapsed = Date.now() - startLoadTime
				// console.info("Loading ", elapsed)
				// if (elapsed > LOAD_TIMEOUT)
				// {
				// 	failed = true
				// 	setLoadProgress( 
				// 		0, 
				// 		"Oh no!",
				// 		true
				// 	)
				// 	showError( "Couldn't load everything", "Occasssionally I fall apart and require a refresh! Sorry!" )
				// }
				// else 

				if (hideLoader) {
					setLoadProgress( loadProgress, "", true )
					title.reset()

				} else if (loadProgress < 1) {
					// const rectifiedProgress = halfLoaded ? loadProgress * 0.5 : 0.5 + loadProgress * 0.5
					// console.log( "Interface: loaded", {rectifiedProgress} )
					setLoadProgress( loadProgress, message )
					title.setLoadProgress( loadProgress )
				} else {
					// complete and hide
					setLoadProgress(1, "Ready!", true)
					title.reset()
				}
			}
		)

		/*
		// watch for user events and things that the user changes
		// and pass that into the automator to modify behaviour
		application.addListener(APPLICATION_EVENTS.LOADING, e => {
			// console.info("Index is loading app", e )
			// setLoadProgress(
			// 	loadProgress,
			// 	"",
			// 	true
			// )
			if (e){
				console.error("dispatchCustomEvent", APPLICATION_EVENTS.LOADING, "Events", e)
			}
		})

		application.addListener(APPLICATION_EVENTS.PARKED, e => {
			console.error( "dispatchCustomEvent", APPLICATION_EVENTS.PARKED, "Events", e)
		})

		application.addListener(APPLICATION_EVENTS.LOADED, e => {
			console.error("dispatchCustomEvent Adding game and key events")
			// console.info("Index has completed loading app", {e, application} )
		})
		*/
	
		// TODO: This will call the app from external URLs
		// without reloading the page
		// NB. Set launch to focus-existing in manifest
		// If the PWA has caused this page to load we can intercept the request here
		if ("launchQueue" in window) {
			window.launchQueue.setConsumer((launchParams) => {
				if (launchParams.targetURL) {
					const params = new URL(launchParams.targetURL).searchParams
					// const track = params.get("track")
					// queryString = params
					// application
				}
			})
		}

		// let installation = null
		// // at any point we can now trigger the installation
		// if (installation)
		// {
		// 	try{
		// 		const destination = document.getElementById("shared-controls")
		// 		const needsInstall = await installation( destination )		
		// 		canBeInstalled = needsInstall
		// 	}catch(error){
		// 		body.classList.add("installation-unavailable")
		// 		console.error("Install/Update issue", error)
		// 	}
		// }else{
		// 	// console.log("Loaded Webpage")
		// }
		
		// User has been located and application has begun!
		
		// console.log("Attract mode!", {automator, application})
		// Load in in automation
		const Attractor = (await import('./attractor')).default

		// This allows for remote control as well as allowing the
		// app to change parameters on it's own
		const automator = application.setAutomator(new Attractor(application))

		// User Input handlers 
		if (application.getState("keyboard")) {
			const { addKeyboardEvents } = (await import('./interface-keyboard.js'))
			addKeyboardEvents(application)
		}

		if (application.getState("gamePad")) {
			const { addGamePadEvents } = (await import('./interface-gamepad.js'))
			addGamePadEvents(application)
		}

		// TODO: Add other inputs such as device orientation

		// Watch for External SYNCHING 
		// COMMS --------------------------------------------------------------

		/*
		// if we have synching
		// if we want to load in the realtime synch engine
		const {monitorBroadCastChannel} = await import("./interface-channel.js")

		if (monitorBroadCastChannel)
		{
			// allow the clock to be controlled externally
			// ensure clock exists before calling this
			const broadCast = monitorBroadCastChannel( application )
		}
		*/
		
		const loadTime = Date.now() - startLoadTime
		const timeBetweenSessions = Math.ceil((application.timeElapsedSinceLastPlay ?? Date.now()) / 1000)
		
		if (debugMode) {
			console.info(`InterFACE Version ${VERSION}] from ${getReferer()} in ${language} used ${application.count} times, loaded in ${(loadTime / 1000).toFixed(2)} seconds, last time was ${timeBetweenSessions} seconds ago`)
			console.info({ application, store, title, defaultOptions, globalOptions, domainOptions, referer: getReferer(), capabilities, DOMAIN, HOST, LTD })
			console.info( "Options:", {globalOptions, domainOptions, defaultOptions })
			// console.log(`Loaded App ${VERSION} ${needsInstall ? "Installable" : needsUpdate ? "Update Available" : ""}` )	
			// console.info("Initialising", runningVersion, { capabilities, DOMAIN, HOST, LTD })
		}

		return await application
	}

	// Load all parts and setup
	const app = await loadInterfaceAndAssembleApplication()
	// console.info("Loaded Interface", { app })
}

// import {installer} from './install'
// import {update}  from './update.js'
// const test = async ()=>{
// 	const {installer} = await import('./install.js')
// 	const {update} = await import('./update.js')
// 	const destination = document.getElementById("shared-controls")
// 	const install = await installer(true)
// 	const needsInstall = await install( destination )		
// 	const needsUpdate = await update()
// }
// test()

const checkPWAUpdates = () => {

	body.classList.toggle("pwa", true)

	// PWA Install / Update / Load from cache
	// needs to be run early on ideally and in a seperate thread
	// loads in the relevant data to deter
	// mine if the app needs to be 
	// updated if installed or installed if uninstalled
	return installOrUpdate(debugMode, VERSION).then( PWAState => {

		// `installOrUpdate` returns undefined when it triggers a version-change
		// reload — bail out cleanly here, the page is about to navigate.
		if (!PWAState) return

		// this is the amount of time to run before we "check" for things
		// const TIME_BEFORE_REFRESH = 24 * 60 * 60 * 1000
		if (debugMode) {
			console.log("TEST : Fetched install status", { state:  PWAState, debugMode, VERSION })
			console.info("PWA",  PWAState.log, { state:  PWAState })
		}

		// add custom classes to elements so that we can 
		// show a bit more useful feedback about the status of the web app
		// and whether it is installed / has updates available etc...
		// TODO: Add an update button!?

		// previousVersion, currentVersion,
		// isInstallable, isFirstRun, isRunningAsApp, install:(), updatesAvailable, updating, updated, update:()

		// add some useful classes to <body> element for styling
		body.classList.toggle("updates-available", PWAState.hasUpdates)
		body.classList.toggle("first-run", PWAState.isFirstRun)
		body.classList.toggle("installable", PWAState.isInstallable)
		body.classList.toggle("installed", PWAState.isRunningAsApp)

		const revealInstallButtons = () => {
			body.classList.add("installable")
			const installButtons = document.querySelectorAll(".button-install")
			installButtons.forEach(installButton => {
				installButton.classList.add('button-push', 'icon-right', 'text-always')
				if (!installButton.dataset.installBound) {
					installButton.dataset.installBound = 'true'
					installButton.addEventListener("click", async () => {
						const installed = await PWAState.install(installButton)
						setToast(installed.success ? "Installed to HomeScreen" : "You can always install again in the future")
					})
				}

				installButton.hidden = false
			})
		}

		if (PWAState.isInstallable) revealInstallButtons()
		if (PWAState.updatesAvailable) showUpgradeDialog(PWAState.update)

		window.addEventListener('photosynth:install-available', revealInstallButtons)
		window.addEventListener('photosynth:update-ready', () => {
			body.classList.add('updates-available')
			showUpgradeDialog(PWAState.update)
		})
		window.addEventListener('photosynth:offline-ready', () => {
			body.classList.add('offline-ready')
		})
		window.addEventListener('photosynth:offline-progress', event => {
			const { completed, total } = event.detail
			body.style.setProperty('--offline-progress', `${Math.round((completed / total) * 100)}%`)
		})

		//setToast( canBeInstalled ? "You can install this as an app...<br>Click install when prompted!" : "" )

	}).catch(error => {

		console.warn("PhotoSYNTH offline installation or update check failed", error)
	})
}

/**
 * DEPENDING ON HOW THIS APP IS RUNNING...
 * If it is a node based electron app, we want to hide the PWA stuff
 * otherwise it is super confusing, so we do a simple sniff and divert
 * 
 * Check for app / web pwa updates
 */
const checkPlatformUpdates = async (query) => {

	if (capabilities.electron) {
		// TODO: ELECTRON update...

	} else if (capabilities.pwa) {
		// we are running this as a PWA!
		void checkPWAUpdates()

	} else if (capabilities.pwaPossible) {
		// potential for it to be a webapp
		void checkPWAUpdates()

	} else {
		// probably just a website that doesn't have 
		// service workers enabled probably for security
	}
	return start(query)
}

// Click and hold on the version for more info
const createVersionButton = () => {
	const versionButton = document.getElementById("version")
	addMouseTapAndHoldEvents(versionButton)
	versionButton.addEventListener(MOUSE_TAP, event => {
		// allow pass through to github
	})

	versionButton.addEventListener(MOUSE_HELD, event => {
		// Show dialog for upgrade?
		showUpgradeDialog()
		event.preventDefault()
	})
}

// START HERE ------------------------------------------------------
// if ('serviceWorker' in navigator && 'SyncManager' in window) {
	
// 	// Register your service worker:?
// 	// navigator.serviceWorker.register('/sw.js');

// } else {
// 	// serviceworker/sync not supported
// }

// Offline installation and updates must never hold up application startup.
checkPlatformUpdates().catch(error => {
	body.classList.add('failed')
	setLoadProgress(1, '', true)
	showError('PhotoSYNTH could not start', 'Reload the page to try again.', true, String(error))
	console.error('PhotoSYNTH startup failed', error)
})

// Kludge: prevent back from leaving site
if ('navigation' in window) {
	navigation.onnavigate = (event) => {
		// Each language is a separate baked document. Only intercept changes within
		// the current page, so a different pathname loads its actual HTML.
		// Intercepting a download turns it into an in-page navigation and prevents
		// the file from reaching the user's download manager.
		// Reloads and hash jumps must behave natively.
		if (!event.canIntercept || event.navigationType === 'reload'
			|| event.hashChange
			|| ('downloadRequest' in event && event.downloadRequest !== null)
			|| new URL(event.destination.url).pathname !== window.location.pathname) {
			return
		}
		event.intercept({
			// Settings are saved with pushState; keep both focus and scroll position
			// where the user is instead of resetting them on every toggle or slider change.
			focusReset: 'manual',
			scroll: 'manual',
			async handler() {}
		})
	}
}

document.addEventListener("DOMContentLoaded", async (e) => {

	// allow the version button to link to secret places
	createVersionButton()
	updateSummaryText(isReturningUser())
	// say when this page's celebration, or the next one, can be played
	showCelebrationCalendar(globalThis._synth?.celebration ?? '', { now:getCelebrationNow(location.search) })
	addToolTips(document.querySelector("main"))

	const table = document.getElementById("compatibility")
	if (!table) {
		console.warn("Missing '#compatability' table in DOM")
		// throw Error("Missing '#compatability' table in DOM")
	}

	// update the table as soon as it is available
	const {fatal, issues} = await updateCapabalitiesTable(table, capabilities)
	const isFatalIssue = fatal

	const openTable = ()=>{
		const test = document.getElementById('requirements-test')
		test.setAttribute('open', true)

		// FIXME: improve message to user
		const requirementsTable = document.getElementById("requirements-test")
		requirementsTable.scrollIntoView()
		// requirementsTable.focus()
	}

	// if we have all the hardware we need to continue...
	if (isFatalIssue || issues.length) {
		// nowhere to go from here :(
		// TODO: 
		// ESCAPE - no cameras found on system?
		// ESCAPE - no GPU?
		// remove loading stuff and quit
		openTable()
		console.error("Essential hardware missing", capabilities)
		// showError("Fatal issue with hardware detected", "Could not find all the hardware required to operate. Please review the requirements chart", false)

	} else {
		//console.info("All hardware requirements met")
	}

}, { once: true })

// Hot Module Reloading...
if (module.hot) {
	module.hot.dispose(function (data) {
		background.dispose()
		stopVideoObserver()
		window.removeEventListener('pagehide', stopVideoObserver)
		// module is about to be replaced.
		// You can save data that should be accessible to the new asset in `data`
		data.updated = Date.now()
	})

	module.hot.accept(function (getParents) {
		// module or one of its dependencies was just updated.
		// data stored in `dispose` is available in `module.hot.data`
		let { updated } = module.hot.data
	})
}
