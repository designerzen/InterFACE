import {debounce} from '../utils/utils'
const supportsPopover = HTMLElement.prototype.hasOwnProperty("popover")

/**
 * updates the text on screen and hides it after a time out 
 * here we take an element and return a method to set it
 * @param {HTMLElement} element DOM element to bind to
 * @param {Number} rate typing rate in characters per second
 * @param {Number} clearAfter clear word after x ms
 * @returns {Boolean} split if the user hit duet
 */
export const bindTextElement = (element, rate=350, clearAfter=0, split=false, popOver=true) => {

	const canUsePopover = () => popOver && supportsPopover && element?.isConnected
	const normaliseClassTokens = style => `${style ?? 'none'}`
		.split(/\s+/)
		.map(token => token.trim())
		.filter(Boolean)
	
	let cachedMessage = null
	let interval = -1
	let clearInterval = -1
	let currentMessage = null
	let previousStyles = ['empty']
	
	/**
	 * Debounces the writing of the text to prevent multiple uneccesssary writes
	 */
	const db = debounce((message)=>{
		element.innerHTML = message
		console.error("Writing debounced text", {element, message})
	}, rate)

	
	/**
	 * Clear the textfield and hide empty outlines
	 */
	const clearText = () => {
		element.textContent = ''
		if (canUsePopover() && element.matches?.(':popover-open'))
		{
			element.hidePopover()	
		}
		// console.error("Clearing text", { clearAfter}) 
	}

	/**
	 * Reset the auto clear timer
	 */
	const resetTimer = () => {
		clearTimeout(clearInterval)
		clearInterval = -1
		// console.error("RESET TEXT TIMER" ) 
	}

	/**
	 * Hides the text after a period of time
	 * @param {Number} characterQuantity 
	 * @returns {Number} Timeout in milliseconds
	 */
	const clearTextAfterTime = (characterQuantity) => {
		const after = clearAfter * characterQuantity
		clearInterval = setTimeout(()=>{
			
			// console.error("NOW Clearing text", { after, clearAfter}) 
			clearText()
			// allow further writing
			resetTimer()
			
		}, after)
		return after
	}

	/**
	 * 
	 * @param {String} message 
	 * @param {Number} responseRate 
	 * @param {String} style 
	 * @param {Boolean} showFlasher 
	 * @returns 
	 */
	const updateText = (message, responseRate=rate, style="none", showFlasher=true ) => {

		// If busy, return
		if (clearAfter > 0 && (!message || message.length < 1))
		{
			const isBusy = clearInterval > -1
			// console.error( isBusy ? "WRITE WAITING..." : "WRITE ALLOWED", {message} )
			return isBusy
		}

		if (split)
		{
			message = message.split(/!|\./i).join("<br>")
		}

		if (!showFlasher){
			// FIXME: Hide the cursor indicator
		}

		const styleTokens = normaliseClassTokens(style)
		if (previousStyles.join(' ') !== styleTokens.join(' '))
		{
			element.classList.remove(...previousStyles)
			element.classList.add(...styleTokens)
			previousStyles = styleTokens
		}

		// save the message to write out in the future?
		currentMessage = message
		
		// debounce and only change if var has
		if (cachedMessage != message || element.textContent === '')
		{
			// prevent it blanking from previous request
			resetTimer()

			// if 0 then we want to instantly wipe the text
			// if (responseRate === 0)
			// {
			// 	// instant overwrite instead of debounce?
			// 	clearTimeout(interval)
			// 	interval = -1
			// 	// immediately write the message to the screen
			// 	element.innerHTML = message
			// 	console.error("IMMEDIATE WRITE" )
			// }else{
			// 	// change it after debounce timeout to prevent flooding
			// 	console.error("WRITE DEBOUNCING..." )	
			// 	interval = db(message)			
			// }
					
			// immediately write the message to the screen
			// clearTimeout(interval)
			// interval = -1
			element.innerHTML = message
			cachedMessage = message
			// console.error("UPDATING MESSAGE", {message} )

			if (canUsePopover())
			{
				element.showPopover()		
			}
					
			// clear after wards unless intercepted...
			if (clearAfter > 0)
			{
				const after = clearTextAfterTime(message.length)
				// console.error("CLEARING AFTER", {after, clearAfter, clearInterval})
			}else{
				// console.error("NOT CLEARING", {clearAfter, clearInterval})
			}
			
		}else{
			// console.error("NOTHING TO UPDATE - IGNORING", {clearAfter, clearInterval})
		}
		return true
	}
	
	return element ? updateText : null
}

let singleton

/**
 * Allow the feedback element to be repositioned vertically with a pointer.
 * @param {HTMLElement} feedbackElement element to make draggable
 * @returns {Function} remove the drag controls
 */
export const setupDraggableFeedback = feedbackElement => {

	if (!feedbackElement)
	{
		return () => {}
	}

	let pointerId = null
	let pointerOffset = 0
	let baseTop = 0
	let elementHeight = 0
	let currentOffsetY = 0
	let hasCustomPosition = false

	const applyOffset = top => {
		const maximumTop = Math.max(0, window.innerHeight - elementHeight)
		const clampedTop = Math.min(Math.max(0, top), maximumTop)
		currentOffsetY = clampedTop - baseTop

		feedbackElement.style.transform = `translate3d(0, ${currentOffsetY}px, 0)`
		hasCustomPosition = true
	}

	const onPointerDown = event => {
		if (!event.isPrimary || event.button !== 0)
		{
			return
		}

		if (event.target.closest("a, button, input, select, textarea"))
		{
			return
		}

		const bounds = feedbackElement.getBoundingClientRect()
		baseTop = bounds.top - currentOffsetY
		elementHeight = bounds.height
		pointerId = event.pointerId
		pointerOffset = event.clientY - bounds.top
		feedbackElement.setPointerCapture(pointerId)
		feedbackElement.classList.add("dragging")
		event.preventDefault()
	}

	const onPointerMove = event => {
		if (event.pointerId === pointerId)
		{
			applyOffset(event.clientY - pointerOffset)
		}
	}

	const stopDragging = event => {
		if (event.pointerId !== pointerId)
		{
			return
		}

		if (feedbackElement.hasPointerCapture(pointerId))
		{
			feedbackElement.releasePointerCapture(pointerId)
		}
		pointerId = null
		feedbackElement.classList.remove("dragging")
	}

	const keepInViewport = () => {
		if (hasCustomPosition)
		{
			const bounds = feedbackElement.getBoundingClientRect()
			baseTop = bounds.top - currentOffsetY
			elementHeight = bounds.height
			applyOffset(bounds.top)
		}
	}

	feedbackElement.addEventListener("pointerdown", onPointerDown)
	feedbackElement.addEventListener("pointermove", onPointerMove)
	feedbackElement.addEventListener("pointerup", stopDragging)
	feedbackElement.addEventListener("pointercancel", stopDragging)
	window.addEventListener("resize", keepInViewport)

	return () => {
		feedbackElement.removeEventListener("pointerdown", onPointerDown)
		feedbackElement.removeEventListener("pointermove", onPointerMove)
		feedbackElement.removeEventListener("pointerup", stopDragging)
		feedbackElement.removeEventListener("pointercancel", stopDragging)
		window.removeEventListener("resize", keepInViewport)
	}
}

/**
 * Create a method that controls the feedback element remotely
 * @param {HTMLElement} controls DOM element to search within
 * @param {String} query query selector for finding the elements to bind to
 */
export const setupFeedbackControls = (feedbackElement, rate=35, clearAfter=0, split=false, popOver=false) => {

	if (singleton)
	{
		return singleton
	}

	// Instructions stay below control panels in the normal stacking order.
	const setFeedbackText = bindTextElement( feedbackElement, rate, clearAfter, split, popOver )
	if (!popOver || !supportsPopover)
	{
		feedbackElement.removeAttribute("popover")
	}
	setupDraggableFeedback(feedbackElement)
	singleton = setFeedbackText
	return setFeedbackText
}

export const setFeedback = (text, rate=2, style="none")=>{
	return singleton && singleton(text, rate, style)
}
