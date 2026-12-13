import {
	CELEBRATION_DATE_PARAMETER,
	getCelebrationAvailability,
	getCelebrationCalendar,
	getCelebrationDateOverride,
	getCelebrationDay,
	getCelebrationNow,
	getCelebrationSeason,
	getEasterSunday,
	isCelebrationAvailable
} from '../source/settings/celebration-calendar.js'
import { CELEBRATIONS } from '../source/settings/celebrations.js'
import { getCelebrationLink, showCelebrationCalendar } from '../source/dom/ui.celebration-calendar.js'

const day = (year, month, date, hour = 12) => new Date(year, month - 1, date, hour)
const iso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

describe('celebration days', () => {
	test.each([
		[2024, '2024-03-31'], [2025, '2025-04-20'], [2026, '2026-04-05'],
		[2027, '2027-03-28'], [2028, '2028-04-16'], [2038, '2038-04-25']
	])('Easter Sunday %i is %s', (year, expected) => {
		expect(iso(getEasterSunday(year))).toBe(expected)
	})

	test('fixed dates, days from Easter and lists of dates', () => {
		expect(iso(getCelebrationDay({ month:2, day:14 }, 2027))).toBe('2027-02-14')
		expect(iso(getCelebrationDay({ easter:-2 }, 2027))).toBe('2027-03-26')
		const diwali = { dates:{ 2027:'10-29' } }
		expect(iso(getCelebrationDay(diwali, 2027))).toBe('2027-10-29')
		expect(getCelebrationDay(diwali, 2028)).toBeNull()
		expect(getCelebrationDay(undefined, 2027)).toBeNull()
	})

	test('Christmas is open from Advent to Twelfth Night', () => {
		const season = getCelebrationSeason('xmas', 2026)
		expect(iso(season.opens)).toBe('2026-12-01')
		expect(iso(season.lastDay)).toBe('2027-01-06')
		expect(iso(season.closes)).toBe('2027-01-07')
	})
})

describe('celebration availability', () => {
	test('open during its season, counting today in the days left', () => {
		const open = getCelebrationAvailability('xmas', day(2026, 12, 13))
		expect(open).toMatchObject({ id:'xmas', available:true, daysUntilOpen:0, daysLeft:25 })
		expect(getCelebrationAvailability('xmas', day(2027, 1, 6, 23)).daysLeft).toBe(1)
	})

	test('from the first moment of its first day to the end of its last', () => {
		expect(isCelebrationAvailable('xmas', day(2026, 11, 30, 23))).toBe(false)
		expect(isCelebrationAvailable('xmas', day(2026, 12, 1, 0))).toBe(true)
		expect(isCelebrationAvailable('xmas', day(2027, 1, 6, 23))).toBe(true)
		expect(isCelebrationAvailable('xmas', day(2027, 1, 7, 0))).toBe(false)
	})

	test('out of season it says when it next opens', () => {
		const closed = getCelebrationAvailability('xmas', day(2027, 1, 10))
		expect(closed.available).toBe(false)
		expect(iso(closed.opens)).toBe('2026-12-01'.replace('2026', '2027'))
		expect(closed.daysUntilOpen).toBe(325)
		expect(getCelebrationAvailability('valentines', day(2027, 2, 6)).daysUntilOpen).toBe(1)
	})

	test('New Year opens in the December before its day', () => {
		expect(getCelebrationAvailability('newyear', day(2026, 12, 31))).toMatchObject({ available:true, daysLeft:3 })
		expect(iso(getCelebrationAvailability('newyear', day(2026, 12, 31)).day)).toBe('2027-01-01')
		expect(isCelebrationAvailable('newyear', day(2026, 12, 26))).toBe(false)
	})

	test('Easter moves with the moon', () => {
		expect(isCelebrationAvailable('easter', day(2027, 3, 21))).toBe(true)
		expect(isCelebrationAvailable('easter', day(2027, 4, 5))).toBe(false)
		expect(isCelebrationAvailable('easter', day(2028, 4, 17))).toBe(true)
	})

	test('every celebration opens at least once a year', () => {
		for (const id of Object.keys(CELEBRATIONS)) {
			const next = getCelebrationAvailability(id, day(2027, 6, 1))
			expect(next).not.toBeNull()
			expect(next.daysUntilOpen).toBeLessThanOrEqual(366)
		}
		expect(getCelebrationAvailability('nope', day(2027, 6, 1))).toBeNull()
	})

	test('the calendar lists open celebrations first, then the next to open', () => {
		const calendar = getCelebrationCalendar(day(2026, 12, 30))
		expect(calendar.slice(0, 2).map(entry => entry.id)).toEqual(['newyear', 'xmas'])
		expect(calendar[2]).toMatchObject({ id:'valentines', available:false })
		expect(calendar).toHaveLength(Object.keys(CELEBRATIONS).length)
	})
})

describe('time tester', () => {
	test('reads a real date from the address, at noon', () => {
		expect(getCelebrationDateOverride(`?${CELEBRATION_DATE_PARAMETER}=2027-02-14`)).toEqual(day(2027, 2, 14))
		expect(getCelebrationDateOverride(`?${CELEBRATION_DATE_PARAMETER}=2027-02-30`)).toBeNull()
		expect(getCelebrationDateOverride(`?${CELEBRATION_DATE_PARAMETER}=tomorrow`)).toBeNull()
		expect(getCelebrationDateOverride('')).toBeNull()
	})

	test('otherwise uses the clock', () => {
		const clock = () => day(2026, 12, 13)
		expect(getCelebrationNow('', clock)).toEqual(day(2026, 12, 13))
		expect(getCelebrationNow(`?${CELEBRATION_DATE_PARAMETER}=2027-10-31`, clock)).toEqual(day(2027, 10, 31))
	})
})

describe('celebration calendar in the introduction', () => {
	let element
	beforeEach(() => {
		document.body.innerHTML = '<p id="celebration-calendar" hidden></p>'
		element = document.getElementById('celebration-calendar')
	})

	test('a celebration page says it is open until its last day', () => {
		showCelebrationCalendar('xmas', { now:day(2026, 12, 13), element, locale:'en-GB' })
		expect(element.hidden).toBe(false)
		expect(element.textContent).toMatch(/The Christmas edition is open until Wednesday,? 6 January 2027\./)
		expect(element.querySelector('time').dateTime).toBe('2027-01-06')
		expect(element.querySelector('a')).toBeNull()
	})

	test('out of season it says when it opens and that it can be previewed', () => {
		showCelebrationCalendar('halloween', { now:day(2027, 10, 1), element, locale:'en-GB' })
		expect(element.textContent).toMatch(/The Halloween edition opens on Monday,? 18 October, in 17 days/)
		expect(element.textContent).toContain('early preview')
		expect(element.querySelector('[data-available="false"]')).not.toBeNull()
	})

	test('other pages link to every edition open now', () => {
		showCelebrationCalendar('', { now:day(2026, 12, 30), element, locale:'en-GB', search:'' })
		const links = [...element.querySelectorAll('a')].map(link => link.getAttribute('href'))
		expect(links).toEqual(['/newyear.html', '/xmas.html'])
		expect(element.textContent).toContain('Play the Christmas edition')
	})

	test('or name the next to open, passing the tested date along', () => {
		const search = `?${CELEBRATION_DATE_PARAMETER}=2027-06-01`
		showCelebrationCalendar('', { now:day(2027, 6, 1), element, locale:'en-GB', search })
		expect(element.querySelectorAll('a')).toHaveLength(1)
		expect(element.textContent).toContain('The Halloween edition opens on')
		expect(element.querySelector('a').getAttribute('href')).toBe(`/halloween.html${search}`)
		expect(getCelebrationLink(CELEBRATIONS.easter)).toBe('/easter.html')
	})

	test('does nothing without its paragraph', () => {
		expect(showCelebrationCalendar('xmas', { element:null })).toEqual([])
	})
})
