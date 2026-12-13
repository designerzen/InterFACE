import { CELEBRATION_CLASS_PREFIX, getCelebration } from "../settings/celebrations.js"

export const AMBIENCE_CLASS = "celebration-ambience"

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
	stage?.querySelector(`:scope > .${AMBIENCE_CLASS}`)?.remove()

	const celebration = getCelebration(id)
	if (!celebration)
	{
		return null
	}

	body.classList.add(`${CELEBRATION_CLASS_PREFIX}${celebration.id}`)
	const ambience = createCelebrationAmbience(celebration.ambience, stage, random)
	return { celebration, ambience }
}
