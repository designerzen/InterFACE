/**
 * When each celebration can be played.
 *
 * A celebration's `season` names its day and how long its edition stays open
 * around it, counted in whole days in the player's own time zone:
 *
 *   season:{ date:{ month:12, day:25 }, opensBefore:24, closesAfter:12 }
 *
 * The day can be:
 * - a fixed date:            { month:2, day:14 }
 * - days after Easter Sunday: { easter:0 } (Good Friday is { easter:-2 })
 * - a list for moving feasts: { dates:{ 2027:'10-29', 2028:'10-17' } },
 *   such as Diwali or Lunar New Year. Years missing from the list are closed.
 *
 * To try a celebration out of season, open its page with
 * ?celebration-date=2027-02-14 and the app behaves as though it were that day.
 */
import { CELEBRATIONS, getCelebration } from './celebrations.js'

export const CELEBRATION_DATE_PARAMETER = 'celebration-date'

const DAY = 24 * 60 * 60 * 1000

/** Local midnight at the start of this day */
export const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate())

/** Midnight this many days from a day, safe across clock changes */
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

/** Whole days from one day to another */
export const daysBetween = (from, to) => Math.round((startOfDay(to) - startOfDay(from)) / DAY)

/**
 * Western Easter Sunday (the anonymous Gregorian algorithm)
 * @param {Number} year
 * @returns {Date} local midnight
 */
export const getEasterSunday = year => {
	const a = year % 19
	const b = Math.floor(year / 100)
	const c = year % 100
	const d = Math.floor(b / 4)
	const e = b % 4
	const f = Math.floor((b + 8) / 25)
	const g = Math.floor((b - f + 1) / 3)
	const h = (19 * a + b - d - g + 15) % 30
	const i = Math.floor(c / 4)
	const k = c % 4
	const l = (32 + 2 * e + 2 * i - h - k) % 7
	const m = Math.floor((a + 11 * h + 22 * l) / 451)
	const month = Math.floor((h + l - 7 * m + 114) / 31)
	const day = ((h + l - 7 * m + 114) % 31) + 1
	return new Date(year, month - 1, day)
}

/**
 * The celebration's day in this year
 * @param {Object} date a season's date rule
 * @param {Number} year
 * @returns {Date|null} local midnight, or null if it does not fall this year
 */
export const getCelebrationDay = (date, year) => {
	if (!date) return null
	if (Number.isFinite(date.easter)) return addDays(getEasterSunday(year), date.easter)
	if (date.dates) {
		const monthDay = date.dates[year]
		const [month, day] = String(monthDay ?? '').split('-').map(Number)
		return month && day ? new Date(year, month - 1, day) : null
	}
	if (date.month && date.day) return new Date(year, date.month - 1, date.day)
	return null
}

/**
 * The days a celebration is open around its day in one year
 * @returns {{id:String, day:Date, opens:Date, lastDay:Date, closes:Date}|null}
 * opens and closes are midnights; closes is the first day it is shut again
 */
export const getCelebrationSeason = (id, year) => {
	const season = getCelebration(id)?.season
	const day = getCelebrationDay(season?.date, year)
	if (!day) return null
	const opens = addDays(day, -(season.opensBefore ?? 0))
	const lastDay = addDays(day, season.closesAfter ?? 0)
	return { id, day, opens, lastDay, closes:addDays(lastDay, 1) }
}

/**
 * Is a celebration open, and if not, when does it next open?
 *
 * @param {String} id celebration id
 * @param {Date} now the moment to test, normally the current time
 * @returns {{id, available:Boolean, day, opens, lastDay, closes, daysUntilOpen:Number, daysLeft:Number}|null}
 * daysLeft counts today, so it is 1 on the last day; both are 0 when they do not apply.
 * Null for an unknown celebration, or one with no date in the coming years
 */
export const getCelebrationAvailability = (id, now = new Date()) => {
	const year = now.getFullYear()
	// a season can start in the year before its day (New Year) or end in the next
	const seasons = [year - 1, year, year + 1, year + 2]
		.map(seasonYear => getCelebrationSeason(id, seasonYear))
		.filter(Boolean)

	const current = seasons.find(season => season.opens <= now && now < season.closes)
	if (current) {
		return { ...current, available:true, daysUntilOpen:0, daysLeft:daysBetween(now, current.closes) }
	}
	const next = seasons.find(season => season.opens > now)
	return next ? { ...next, available:false, daysUntilOpen:daysBetween(now, next.opens), daysLeft:0 } : null
}

export const isCelebrationAvailable = (id, now = new Date()) => getCelebrationAvailability(id, now)?.available === true

/**
 * Every celebration's availability: open ones first, ending soonest, then
 * the rest in the order they open
 */
export const getCelebrationCalendar = (now = new Date()) => Object.keys(CELEBRATIONS)
	.map(id => getCelebrationAvailability(id, now))
	.filter(Boolean)
	.sort((a, b) => (b.available - a.available) || (a.available ? a.closes - b.closes : a.opens - b.opens))

/**
 * The time tester: a date given in the address as ?celebration-date=YYYY-MM-DD,
 * taken as noon that day so the time zone cannot move it
 * @param {String} search location.search
 * @returns {Date|null} null when none or not a real date
 */
export const getCelebrationDateOverride = (search = globalThis.location?.search ?? '') => {
	const value = new URLSearchParams(search).get(CELEBRATION_DATE_PARAMETER)
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '')
	if (!match) return null
	const [year, month, day] = match.slice(1).map(Number)
	const date = new Date(year, month - 1, day, 12)
	return date.getMonth() === month - 1 && date.getDate() === day ? date : null
}

/** The moment celebrations are tested against: the override, or now */
export const getCelebrationNow = (search, clock = () => new Date()) => getCelebrationDateOverride(search) ?? clock()
