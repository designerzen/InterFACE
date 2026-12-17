
const doc = document

const LOAD_MESSAGES = [
	"Please wait, this can take<br>up to 6 minutes to load!",
	"Lots of data is required so this can take a long time",
	"Still Loading! Still may take a few minutes yet!",
	"Almost done! Just hang on in there!"
]

// give each message one second to display
const TOTAL_LOAD_DURATION = LOAD_MESSAGES.length * 1000

// The counter moves at most one step a frame and about 40 steps a second
const COUNT_STEP_MS = 25

// One hop of the loader lasts 2.4s at 0% (progress.scss --loader-hop) and this many
// times faster at 100%: about 0.6s by 99%
const HOP_SPEED_UP = 4
const HOP_ANIMATIONS = ['LoaderSwing', 'LoaderPendulum', 'LoaderTrail', 'LoaderTrailPendulum', 'LoaderSquash', 'LoaderLayer', 'LoaderPress']

const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/**
 * A loader drives one #load-progress panel inside root: the page's, or a copy
 * in a shadow root (the progress test page shows the corner loader that way)
 * @param {Document|ShadowRoot} root
 */
export const createLoadProgress = (root = doc) => {
	// the number shown, which counts towards the real progress one step at a time
	let loadMeter = -1
	// the real progress, in whole percent
	let loadTarget = 0
	let loadComplete = false
	let loadStartedAt = -1
	let lastStepAt = 0

	const progressMessage = root.querySelector('label[for="progress-bar"]')
	const progressBar = root.querySelector('#load-progress progress') ?? root.querySelector('progress')
	const progressPanel = progressBar?.parentNode

	// How a long line thickens as it lands: "layer" (default) slides a copy inside
	// it, "draw" redraws the line thicker. Compare them with ?squash=draw
	const squashMode = new URLSearchParams(globalThis.location?.search ?? '').get('squash')
	if (progressPanel && (squashMode === 'draw' || squashMode === 'layer')) {
		progressPanel.dataset.squash = squashMode
	}

	// How the line moves between the ends: "gravity" (default) or "swing".
	// Compare them with ?hop=swing
	const hopMode = new URLSearchParams(globalThis.location?.search ?? '').get('hop')
	if (progressPanel && (hopMode === 'swing' || hopMode === 'gravity')) {
		progressPanel.dataset.hop = hopMode
	}

	/**
	 * The label holds the message and the big number in separate spans so the
	 * number can count without rewriting (and re-announcing) the message
	 */
	const getLabelPart = className => {
		let part = progressMessage?.querySelector(`.${className}`)
		if (!part && progressMessage) {
			part = doc.createElement('span')
			part.className = className
			progressMessage.appendChild(part)
		}
		return part
	}

	// Anything left in the label from the page markup becomes the first message
	const messagePart = (() => {
		if (!progressMessage) return null
		let part = progressMessage.querySelector('.load-message')
		if (!part) {
			part = doc.createElement('span')
			part.className = 'load-message'
			for (const node of [...progressMessage.childNodes]) {
				if (!node.classList?.contains('load-percent')) part.appendChild(node)
			}
			progressMessage.prepend(part)
		}
		return part
	})()
	const percentPart = getLabelPart('load-percent')
	percentPart?.setAttribute('aria-hidden', 'true')

	let requestFrame
	let currentMessage = ''
	let messageChangedAt = Date.now()
	let waitingMessage = ''
	let waitingActionButton = null

	/**
	 * Show a new message, fading it in
	 * @param {string} html
	 */
	const showMessage = html => {
		if (!messagePart || messagePart.innerHTML === html) return
		messagePart.innerHTML = html
		if (typeof messagePart.animate === 'function' && !prefersReducedMotion()) {
			messagePart.animate(
				[{ opacity: 0, translate: '0 0.3em' }, { opacity: 1, translate: '0 0' }],
				{ duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
			)
		}
	}

	const setLoadWaitingMessage = (message = '', action = null) => {
		waitingMessage = message
		if (message) {
			progressMessage.setAttribute('role', 'status')
			showMessage(message)
			if (percentPart) percentPart.textContent = ''
		}
		if (waitingActionButton) {
			waitingActionButton.remove()
			waitingActionButton = null
		}
		if (message && action?.label && typeof action.onClick === 'function' && progressPanel) {
			const button = doc.createElement('button')
			button.type = 'button'
			button.className = 'button button-push text-always load-waiting-action'
			button.textContent = action.label
			button.addEventListener('click', action.onClick)
			progressPanel.appendChild(button)
			waitingActionButton = button
		}
	}

	const getLoaderMessage = (timeAsProgress) => {
		return LOAD_MESSAGES[ Math.floor(timeAsProgress * (LOAD_MESSAGES.length-1)) ] || LOAD_MESSAGES[LOAD_MESSAGES.length - 1]
	}

	/**
	 * Speed the hop up as the line grows. Changing the playback rate keeps each
	 * animation where it is in its timeline, so the line never skips.
	 * @param {number} progress 0…1
	 */
	const setHopSpeed = progress => {
		if (typeof progressBar?.getAnimations !== 'function') return
		const rate = HOP_SPEED_UP ** progress
		const animations = progressBar.getAnimations({ subtree: true })
			.filter(animation => HOP_ANIMATIONS.includes(animation.animationName))
		// Keep every part of the hop on one timeline: an animation that starts
		// later (when the squash or hop option changes, say) joins in step with
		// the line's squash, which plays on through those changes
		const lead = animations.find(animation => animation.animationName === 'LoaderSquash' && animation.effect?.pseudoElement === '::after')
		for (const animation of animations) {
			if (lead && animation !== lead && lead.currentTime !== null && (animation.playbackRate !== lead.playbackRate || animation.currentTime === null || Math.abs(animation.currentTime - lead.currentTime) > 1)) {
				animation.playbackRate = lead.playbackRate
				animation.currentTime = lead.currentTime
			}
			if (Math.abs(animation.playbackRate - rate) < 0.001) continue
			if (typeof animation.updatePlaybackRate === 'function') {
				animation.updatePlaybackRate(rate)
			} else {
				animation.playbackRate = rate
			}
		}
	}

	/**
	 * Bring a hop animation that just started (after a hop or squash option
	 * changed) into step with the rest, before it is drawn
	 */
	const syncLoadAnimations = () => setHopSpeed(Math.max(0, loadMeter) / 100)

	/**
	 * Draw the counter, the line and the panel's state
	 */
	const render = () => {
		const progress = loadMeter / 100
		const isReady = loadComplete && loadTarget >= 100
		const loaded = loadComplete && (isReady || loadMeter === loadTarget)

		progressPanel?.style.setProperty('--progress', progress)
		progressBar?.setAttribute('value', progress)
		progressPanel?.setAttribute('data-loaded', loaded)

		// 50% doubles as "waiting for the players" so it shows no number
		if (percentPart && !waitingMessage) {
			percentPart.textContent = loadTarget === 50 && loadMeter === 50 ? '' : `${loadMeter}%`
		}

		setHopSpeed(progress)
	}

	/**
	 * Count towards the target one step at a time, never more than one a frame
	 * @param {number} now
	 */
	const count = now => {
		requestFrame = 0
		if (loadMeter === loadTarget) return
		if (now - lastStepAt >= COUNT_STEP_MS) {
			loadMeter += 1
			// keep an even pace without catching up in bursts after a slow frame
			lastStepAt = Math.max(lastStepAt + COUNT_STEP_MS, now - COUNT_STEP_MS)
			render()
		}
		if (loadMeter !== loadTarget) {
			requestFrame = requestAnimationFrame(count)
		}
	}

	/**
	 * @param {number} progress 0…1
	 * @param {string} message
	 * @param {boolean} complete hide the loader once the counter reaches progress
	 */
	const setLoadProgress = (progress, message, complete=false) => {

		const percentage = Math.max(0, Math.min(1, progress)) * 100
		const rounded = parseInt(percentage)
		const now = Date.now()
		const isReady = complete && progress >= 1

		let text = ''

		// we should store the time
		if (loadMeter < 0){
			loadStartedAt = now
		}

		const timeElapsed = now - loadStartedAt
		const timeAsProgress = timeElapsed / TOTAL_LOAD_DURATION

		loadTarget = rounded
		loadComplete = complete

		// Start where we are told to, finish the moment the app is ready, and drop
		// straight back if progress restarts; otherwise count up one by one
		if (loadMeter < 0 || isReady || rounded < loadMeter) {
			loadMeter = rounded
		}

		const timeSinceTextChanged = now - messageChangedAt

		// check to see if the message has changed
		if (rounded === 0 ) {

			text = LOAD_MESSAGES[ 0 ]

		} else if (message && message.length && currentMessage !== message && timeSinceTextChanged < 900 ) {

			text = message
			messageChangedAt = now

		}else if (rounded === 100){

			text = LOAD_MESSAGES[ LOAD_MESSAGES.length - 1 ]

		}else{

			// get prescripted from list...
			text = getLoaderMessage(timeAsProgress)
			messageChangedAt = now
		}

		if (!waitingMessage) {
			showMessage(text)
			currentMessage = text
		}

		render()

		if (loadMeter !== loadTarget && !requestFrame) {
			lastStepAt = performance.now()
			requestFrame = requestAnimationFrame(count)
		} else if (loadMeter === loadTarget && requestFrame) {
			cancelAnimationFrame(requestFrame)
			requestFrame = 0
		}
	}

	const getLoadProgress = () => loadMeter

	return { setLoadProgress, getLoadProgress, setLoadWaitingMessage, syncLoadAnimations }
}

const pageLoader = createLoadProgress(doc)

export const { setLoadProgress, getLoadProgress, setLoadWaitingMessage, syncLoadAnimations } = pageLoader
