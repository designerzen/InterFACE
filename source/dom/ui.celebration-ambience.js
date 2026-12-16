import { LET_IT_SNOW } from "../visual/canvas-mtv.js"
import { CELEBRATION_CLASS_PREFIX, getCelebration } from "../settings/celebrations.js"

export const AMBIENCE_CLASS = "celebration-ambience"
export const MTV_SNOW_CLASS = "mtv-snow"
export const MTV_SNOW = { glyphs:["❄", "❅", "❆", "•"], quantity:42, label:"Falling snow" }

/**
 * A decorative layer of glyphs drifting down the stage, such as snow.
 * The animation lives in sections/celebration-ambience.scss; each glyph only
 * gets its own place, size, speed and sway here. Hidden from assistive
 * technology, and still when motion is reduced.
 *
 * @param {Object} ambience { glyphs:[String], quantity:Number, label:String, direction:"fall"|"rise" }
 * @param {HTMLElement} parent element to draw over, normally #stage
 * @param {Function} random source of randomness, replaceable in tests
 * @returns {{element:HTMLElement, setVisible:Function, destroy:Function}|null}
 */
export const createCelebrationAmbience = (ambience, parent, random=Math.random) => {
	const glyphs = ambience?.glyphs ?? []
	if (!parent || !glyphs.length)
	{
		return null
	}

	const element = parent.ownerDocument.createElement("div")
	element.className = AMBIENCE_CLASS
	element.classList.toggle("is-rising", ambience.direction === "rise")
	element.setAttribute("aria-hidden", "true")

	const quantity = Math.max(0, Math.round(ambience.quantity ?? 32))
	for (let i=0; i<quantity; ++i)
	{
		const glyph = parent.ownerDocument.createElement("span")
		glyph.textContent = glyphs[i % glyphs.length]
		const style = {
			"--x":random(),
			"--y":random(),
			"--size":0.5 + random(),
			"--speed":0.6 + random() * 0.8,
			// negative delays start every glyph part way down the screen
			"--delay":-random(),
			"--sway":random() * 2 - 1
		}
		for (const [property, value] of Object.entries(style))
		{
			glyph.style.setProperty(property, value.toFixed(3))
		}
		element.append(glyph)
	}

	parent.append(element)

	return {
		element,
		setVisible:visible => { element.hidden = !visible },
		destroy:() => element.remove()
	}
}

/**
 * Dress the page for a celebration: a class on the body for styles, and the
 * ambience layer over the stage. Removes any previous celebration's class.
 *
 * @param {String} id celebration id, such as "xmas"; empty for none
 * @returns {{celebration:Object, ambience:Object|null}|null}
 */
export const setupCelebration = (id, { body=globalThis.document?.body, stage=globalThis.document?.getElementById("stage"), random=Math.random }={}) => {
	if (!body)
	{
		return null
	}
	for (const className of [...body.classList])
	{
		if (className.startsWith(CELEBRATION_CLASS_PREFIX))
		{
			body.classList.remove(className)
		}
	}
	stage?.querySelector(`:scope > .${AMBIENCE_CLASS}:not(.${MTV_SNOW_CLASS})`)?.remove()

	const celebration = getCelebration(id)
	if (!celebration)
	{
		return null
	}

	body.classList.add(`${CELEBRATION_CLASS_PREFIX}${celebration.id}`)
	const ambience = createCelebrationAmbience(celebration.ambience, stage, random)
	return { celebration, ambience }
}

/**
 * Falling snow over the stage while the Let It Snow MTV effect is chosen,
 * the same layer Christmas uses. A celebration's own snow wins, so the two
 * never double up.
 *
 * @param {Object} state state machine with get and addEventListener
 * @returns {Function} sync, which redraws the layer to match the state
 */
export const setupMTVSnow = (state, { stage=globalThis.document?.getElementById("stage"), random=Math.random }={}) => {
	let layer = null
	const sync = () => {
		const own = stage?.querySelector(`:scope > .${AMBIENCE_CLASS}:not(.${MTV_SNOW_CLASS})`)
		const wanted = !!stage && !own && !!state.get("disco") && state.get("mtvEffect") === LET_IT_SNOW
		if (wanted && !layer)
		{
			layer = createCelebrationAmbience(MTV_SNOW, stage, random)
			layer?.element.classList.add(MTV_SNOW_CLASS)
		}
		else if (!wanted && layer)
		{
			layer.destroy()
			layer = null
		}
	}
	state.addEventListener(key => { if (["disco", "mtvEffect", "celebration"].includes(key)) sync() })
	sync()
	return sync
}
