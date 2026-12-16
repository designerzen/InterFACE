import { setTheme } from '../theme/theme.js'

const doc = document

const numberOfPlayersAsString = quantityOfPlayers => {
	switch(quantityOfPlayers)
	{
		case 1:
			return "solo"
		case 2:
			return "duet"
		case 3:
			return "trio"
		case 4:
			return "quartet"
		default:
			return "unknown"
	}
}

/**
 * This is the 2nd screen, just after loading
 * @param {Object} options Configuration object
 * @param {Object} stateMachine State object - used for preselecting options
 * @returns {Promise} with an object payload
 */
export const showPlayerSelector = (options, stateMachine, hooks = {}) => new Promise( (resolve,reject)=>{

	// use this to set the buttons on the form
	const maxQuantityOfPlayers = options.maxFaces
	const previouslySelectedQuantityOfPlayers = parseInt(stateMachine.get("players") ?? 1)
	
	let players = previouslySelectedQuantityOfPlayers

	const BODY_CSS_ID_CLASS = "player-selection"
	
	const body = doc.documentElement

	const form = doc.getElementById("onboard")
	const buttonStart =  doc.getElementById("button-start")
	const labelForButtonStart = form.querySelector("label[for=button-start]")
	const panel = doc.getElementById("player-selector")

	const buttonSolo = panel.querySelector("#button-solo")
	const buttonDuet = panel.querySelector("#button-duet")
	const buttonTrio = panel.querySelector("#button-trio")
	const buttonQuartet = panel.querySelector("#button-quartet")
	const feedback = doc.getElementById("advanced-mode-feedback")
	
	// here we allow for however many buttons to show
	
	const playerQuantityButtons = [buttonSolo, buttonDuet, buttonTrio, buttonQuartet]

	const playerQuantities = ["solo", "duet", "trio", "quartet"].slice(0, options.maxFaces ?? 4 )
	
	const advanced = doc.getElementById("toggle-advanced-mode")
	const factory = doc.getElementById("toggle-music-factory")
	const factoryFeedback = doc.querySelector("#music-factory-feedback p")
	const automation = doc.getElementById("toggle-automation-mode")
	const syncFactory = () => {
		const enabled = stateMachine.get("musicFactory") === true
		if (factory) factory.checked = enabled
		const settingsToggle = doc.getElementById("button-music-factory")
		if (settingsToggle) {
			settingsToggle.checked = enabled
			settingsToggle.parentElement.classList.toggle("checked", enabled)
		}
		if (factoryFeedback) factoryFeedback.textContent = enabled
			? "Music factory: all players shape a piece together."
			: "Musical instrument: your movements play notes directly."
	}
	factory?.addEventListener("change", () => {
		stateMachine.set("musicFactory", factory.checked)
		syncFactory()
	})
	syncFactory()

	// Accessibility & inclusion switches on the home page set the app's own options directly
	const HIGH_CONTRAST = "theme-high-contrast"
	const highContrast = doc.getElementById("toggle-high-contrast")
	const currentTheme = () => [...doc.body.classList].find(name => name.startsWith("theme-"))
	let themeBeforeContrast = currentTheme() === HIGH_CONTRAST ? "theme-default" : (currentTheme() ?? "theme-default")
	if (highContrast) {
		highContrast.checked = currentTheme() === HIGH_CONTRAST
		highContrast.addEventListener("change", () => {
			if (highContrast.checked) themeBeforeContrast = currentTheme() ?? themeBeforeContrast
			const theme = highContrast.checked ? HIGH_CONTRAST : themeBeforeContrast
			setTheme(theme)
			stateMachine.set("theme", theme)
		})
	}
	// Show the Settings shortcut for this machine, as the command palette does
	const shortcutModifier = doc.getElementById("settings-shortcut-modifier")
	if (shortcutModifier && /mac|iphone|ipad/i.test(globalThis.navigator?.platform || "")) shortcutModifier.textContent = "Cmd"
	const photoSensitive = doc.getElementById("toggle-photo-sensitive")
	if (photoSensitive) {
		photoSensitive.checked = stateMachine.get("photoSensitive") === true
		photoSensitive.addEventListener("change", () => stateMachine.set("photoSensitive", photoSensitive.checked))
	}
	
	// Let us display all the players that can be selected only
	for (let i=0, l=playerQuantityButtons.length; i < l; ++i)
	{
		const button = playerQuantityButtons[i]
		if (!button){
			throw Error("Player "+i+" button not found")
		}
		const label = button.previousSibling
		if (i < maxQuantityOfPlayers)
		{
			// show buttons
			// parent.classList.toggle( "hide", false)
			button.hidden = false 
			label.hidden = false 
		}else{
			// hide buttons
			// parent.classList.toggle( "hide", true)
			button.hidden = true
			label.hidden = true
		}
	}


	// 1. We first set the state of the gadgets based on the query string set object 
	//	  passed in as a property

	// 2. We await an input from the user

	// determine state of the UI and update the DOM
	let advancedMode = stateMachine.get("advancedMode") ?? false
	let automationMode = stateMachine.get("automationMode") ?? false
	

	const setQuantityOfPlayers = (amount, event = null) => {
		players = amount
		hooks.onQuantityOfPeople?.({ quantityOfPeople: amount, event })
		body.classList.remove(...playerQuantities)
		body.classList.add( numberOfPlayersAsString(amount) )
		const addendumText = automationMode ? " with automation" : ""
		const advancedModeText = advancedMode ? "an expert mode" : "a simple mode"
		switch(amount)
		{	
			case 2:
				labelForButtonStart.textContent = `Start ${advancedModeText} Duet${addendumText}`
				buttonStart.value = `Start a Duet`
				break
			case 3:
				labelForButtonStart.textContent = `Start ${advancedModeText} Trio${addendumText}`
				buttonStart.value = `Start a Trio`
				break
			case 4:
				labelForButtonStart.textContent = `Start ${advancedModeText} Quartet${addendumText}`
				buttonStart.value = `Start a Quartet`
				break
			default:
				labelForButtonStart.textContent = `Start${addendumText} ${advancedModeText} Solo`
				buttonStart.value = `Solo Start`
				break
		}
	}

	const complete = result => {
		const selectedIndex = Math.max(0, playerQuantities.indexOf(numberOfPlayersAsString(result)))

		// hide / show buttons as relevant
		playerQuantityButtons.forEach( (button, index) =>{
			if (index !== selectedIndex) {
				// hide deselected
				button.hidden = false
			}else{
				// show the selected one
				button.hidden = true
				if (playerQuantities[index])
				{
					body.classList.add(playerQuantities[index])
				}
			}
		} )
     
		// start the animation out.
		// NB. This is not superflous as the camera
		// takes a broze age to load into memory
		form.classList.add("completed")
		body.classList.toggle(BODY_CSS_ID_CLASS, true)

		// removeTooltip( start.parentElement )
		// removeTooltip( automation.parentElement )
		setQuantityOfPlayers( result )

		// wait for animation to complete
		// and for button to be clicked
		setTimeout( ()=> {
			//console.log({advancedMode})
			body.classList.toggle('advanced', advancedMode)
			body.classList.toggle(BODY_CSS_ID_CLASS, false)
			panel.classList.remove("completed")
			
			resolve({
				players:result,
				advancedMode,
				musicFactory:stateMachine.get("musicFactory") === true,
				automationMode
			})
		}, 45 )
	}

	// Each input chooses how many players can interact
	buttonSolo.addEventListener("click", event => setQuantityOfPlayers(1, event) )
	buttonDuet.addEventListener("click", event => setQuantityOfPlayers(2, event) )
	buttonTrio.addEventListener("click", event => setQuantityOfPlayers(3, event) )
	buttonQuartet.addEventListener("click", event => setQuantityOfPlayers(4, event) )

	advanced.addEventListener("change", event =>{ 
		advancedMode = advanced.checked 
		body.classList.toggle("beginner", !advancedMode  )
		const explanation = feedback.childNodes[ advancedMode ? 1 : 0 ]
		feedback.childNodes.forEach( child => explanation === child ? child.hidden = false : child.hidden = true )
		
		// update button text
		setQuantityOfPlayers( players )
	})

	// immediately hide the appropriate output info child
	feedback.childNodes[ advancedMode ? 0 : 1 ].hidden = true
	

	automation.addEventListener("change", event =>{ 
		automationMode = automation.checked
		body.classList.toggle("automated", automationMode)
		setQuantityOfPlayers(players)
	})
	
	// start.addEventListener("click", event => {
	// 	event.preventDefault()
	// 	complete(players)
	// 	return false
	// } , true )
	
	form.addEventListener("submit", (event) => {
		event.preventDefault()
		complete(players)
		return false
	}, true)
	
	// update UI with previously set options
	setQuantityOfPlayers( previouslySelectedQuantityOfPlayers )
	switch(previouslySelectedQuantityOfPlayers)
	{		
		case 4:
			buttonQuartet.checked = true
			break
		case 3:
			buttonTrio.checked = true
			break
		case 2:
			buttonDuet.checked = true
			break

		case 1:
		default:
	}

	advanced.checked = advancedMode
	automation.checked = automationMode
	
	body.classList.toggle("beginner", !advancedMode)
	body.classList.toggle("automated", automationMode)
	body.classList.toggle(BODY_CSS_ID_CLASS, true)

	// add tooltips
	// addTooltip( start.parentElement )
	// addTooltip( automation.parentElement )

	panel.focus({ focusVisible: false })
})
