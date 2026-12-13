import { getCelebration } from "../settings/celebrations.js"
import {
	CELEBRATION_DATE_PARAMETER,
	getCelebrationAvailability,
	getCelebrationCalendar,
	getCelebrationDateOverride
} from "../settings/celebration-calendar.js"

export const CALENDAR_ELEMENT_ID = "celebration-calendar"

const isoDay = date => [
	date.getFullYear(),
	String(date.getMonth() + 1).padStart(2, "0"),
	String(date.getDate()).padStart(2, "0")
].join("-")

const createTime = (document, date, now, locale) => {
	const time = document.createElement("time")
	time.dateTime = isoDay(date)
	time.textContent = new Intl.DateTimeFormat(locale, {
		weekday:"long",
		day:"numeric",
		month:"long",
		...(date.getFullYear() !== now.getFullYear() ? { year:"numeric" } : {})
	}).format(date)
	return time
}

const capitalise = text => text.charAt(0).toUpperCase() + text.slice(1)

const createIcon = (document, celebration) => {
	const icon = document.createElement("span")
	icon.setAttribute("aria-hidden", "true")
	icon.textContent = `${celebration.icon} `
	return icon
}

/**
 * Link to a celebration's edition, carrying the tested date along with it
 */
export const getCelebrationLink = (celebration, search = "") => {
	const override = getCelebrationDateOverride(search)
	const query = override ? `?${CELEBRATION_DATE_PARAMETER}=${isoDay(override)}` : ""
	return `/${celebration.page ?? `${celebration.id}.html`}${query}`
}

/**
 * One sentence about a celebration: open until its last day, or when it opens
 * @returns {DocumentFragment}
 */
export const describeCelebrationAvailability = (availability, { now = new Date(), locale, document = globalThis.document, link = "", preview = false } = {}) => {
	const celebration = getCelebration(availability?.id)
	const fragment = document.createDocumentFragment()
	if (!celebration)
	{
		return fragment
	}

	const name = `the ${celebration.title} edition`
	fragment.append(createIcon(document, celebration))

	if (availability.available)
	{
		if (availability.daysLeft <= 1)
		{
			fragment.append(`${capitalise(name)} is open today, its last day`)
		}else{
			fragment.append(`${capitalise(name)} is open until `, createTime(document, availability.lastDay, now, locale))
		}
	}else{
		const days = availability.daysUntilOpen
		fragment.append(
			`${capitalise(name)} opens on `,
			createTime(document, availability.opens, now, locale),
			`, ${days === 1 ? "tomorrow" : `in ${days} days`}`
		)
	}

	if (link)
	{
		const anchor = document.createElement("a")
		anchor.href = link
		anchor.textContent = availability.available ? `Play ${name}` : `Try ${name} early`
		fragment.append(". ", anchor, ".")
	}else{
		fragment.append(preview && !availability.available ? ". Until then you can play an early preview." : ".")
	}
	return fragment
}

/**
 * Show when celebration editions can be played, in the introduction.
 * On a celebration's own page it says whether that edition is open. On any
 * other page it links to the editions open now, or names the next to open.
 *
 * @param {String} id the page's celebration, empty for none
 * @param {Object} config
 * @param {Date} config.now the moment to test, see getCelebrationNow
 * @param {HTMLElement} config.element paragraph to fill
 * @returns {Array<Object>} the availabilities shown
 */
export const showCelebrationCalendar = (id, {
	now = new Date(),
	element = globalThis.document?.getElementById(CALENDAR_ELEMENT_ID),
	search = globalThis.location?.search ?? "",
	locale = globalThis.document?.documentElement?.lang || undefined
} = {}) => {
	if (!element)
	{
		return []
	}
	const document = element.ownerDocument
	const own = getCelebration(id) ? getCelebrationAvailability(id, now) : null
	const calendar = own ? [own] : getCelebrationCalendar(now)
	const open = calendar.filter(availability => availability.available)
	const shown = own ? [own] : (open.length ? open : calendar.slice(0, 1))

	const lines = shown.map(availability => {
		const line = document.createElement("span")
		line.className = "celebration-calendar-entry"
		line.dataset.celebration = availability.id
		line.dataset.available = String(availability.available)
		line.append(describeCelebrationAvailability(availability, {
			now,
			locale,
			document,
			preview:Boolean(own),
			link:own ? "" : getCelebrationLink(getCelebration(availability.id), search)
		}))
		return line
	})

	element.replaceChildren()
	lines.forEach((line, index) => {
		if (index > 0) element.append(document.createElement("br"))
		element.append(line)
	})
	element.hidden = lines.length === 0
	return shown
}
