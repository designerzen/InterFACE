import { TIMER_TYPE_ROLLING, TIMER_TYPE_SET_INTERVAL, TIMER_TYPE_SET_TIMEOUT } from 'netronome'

// netronome finds its own workers from import.meta.url, which Parcel rewrites to
// a file: address, so each one is spelled out here for the bundler to include.
export const TIMING_WORKERS = {
	[TIMER_TYPE_SET_TIMEOUT]: () => new Worker(new URL('../../node_modules/netronome/dist/workers/timing.settimeout.worker.js', import.meta.url), { type: 'module' }),
	[TIMER_TYPE_SET_INTERVAL]: () => new Worker(new URL('../../node_modules/netronome/dist/workers/timing.setinterval.worker.js', import.meta.url), { type: 'module' }),
	[TIMER_TYPE_ROLLING]: () => new Worker(new URL('../../node_modules/netronome/dist/workers/timing.rolling.worker.js', import.meta.url), { type: 'module' })
}
