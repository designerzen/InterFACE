/**
 * Layout of the full-screen Settings dialog.
 *
 * Every entry points at a control that already exists in the Options panel or
 * one of its drawers, so the dialog never keeps its own copy of app state:
 *
 * - `control` items are mirrored. The dialog draws its own switch, select or
 *   slider and forwards every change to the original control, which keeps
 *   doing the real work and saving.
 * - `host` sections borrow a whole fieldset (the voice engine, mouth curve
 *   editor and so on) and move it into the dialog while it is open.
 *
 * Item fields:
 *   control      id of the original input, select or button
 *   label        name shown in Settings
 *   description  what it does; when omitted the Options panel description is used
 *   keywords     extra words for search
 *   container    id of the element whose `hidden` or expert-only state decides
 *                whether the setting is available (defaults to the control's label)
 *   showHidden   keep showing the setting even when its Options tile is hidden
 *   requires     { control, text, when } another control that must be set first;
 *                a switch must be on unless `when(control)` says otherwise
 *   format       value => text for slider read-outs without an <output>
 *   emptyText    explanation shown while a select has no choices yet
 *   actionLabel  text on the button for actions (defaults to Open or Run)
 *   confirm      question to ask before running an action
 */

const icon = path => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`

export const SETTINGS_TABS = [
	{
		id: 'sound',
		label: 'Sound',
		summary: 'Volume, mix and voice engine',
		icon: icon('M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z'),
		sections: [
			{
				id: 'sound-volume',
				title: 'Volume and mix',
				intro: 'Balance the parts of the sound. Changes are heard straight away.',
				items: [
					{ control: 'button-mute', label: 'Mute all sound', keywords: ['silence', 'quiet'] },
					{ control: 'mixer-master-volume', label: 'Master volume', keywords: ['loudness', 'output'] },
					{ control: 'mixer-trim-volume', label: 'Player instruments', keywords: ['person', 'trim', 'players'] },
					{ control: 'mixer-percussion-volume', label: 'Beats', keywords: ['drums', 'percussion'] },
					{ control: 'backing-melody-volume', label: 'Backing melody', keywords: ['harmonies'] },
					{ control: 'mixer-sample-volume', label: 'Samples and sound effects', keywords: ['sfx'] },
				]
			},
			{
				id: 'sound-engine',
				title: 'Voice engine',
				intro: 'The synthesiser every player’s instrument runs on, with its reverb and room. Beats use their own engine.',
				keywords: ['synth', 'reverb', 'room', 'gain', 'fm', 'yoshimi', 'supersonic'],
				host: 'engine-settings',
				container: 'control-panel-engine',
			},
		]
	},
	{
		id: 'music',
		label: 'Music',
		summary: 'Key, scale, tempo and accompaniment',
		icon: icon('M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'),
		sections: [
			{
				id: 'music-harmony',
				title: 'Key and scale',
				intro: 'Every player shares these, so whatever anyone plays fits together.',
				items: [
					{ control: 'select-key', label: 'Key', keywords: ['tonic', 'root', 'home note'] },
					{ control: 'select-key-scale', label: 'Scale or mode', keywords: ['major', 'minor', 'pentatonic', 'blues'], showHidden: true, requires: { control: 'select-key', when: key => key.value !== 'free-range', text: 'Choose a key above first. Free Range has no shared scale.' } },
				]
			},
			{
				id: 'music-timing',
				title: 'Tempo and timing',
				intro: 'How fast the music moves and how tightly notes lock to the beat.',
				items: [
					{ control: 'tempo-input-range', label: 'Tempo', keywords: ['bpm', 'speed'], format: value => `${Math.round(Number(value))} BPM` },
					{ control: 'tempo-swing-range', label: 'Swing', keywords: ['shuffle', 'groove'] },
					{ control: 'button-metronome', label: 'Metronome', keywords: ['click'] },
					{ control: 'button-quantise', label: 'Quantise', keywords: ['snap', 'grid', 'rhythm'] },
					{ control: 'select-arp-rate', label: 'Arpeggio speed', keywords: ['arp'] },
					{ control: 'button-mouth-repeat-rate', label: 'Mouth repeats', keywords: ['repeat', 'retrigger', 'speed', 'mouth'] },
				]
			},
			{
				id: 'music-accompaniment',
				title: 'Accompaniment',
				intro: 'Extra music the app plays alongside you.',
				items: [
					{ control: 'backing-melody-player', label: 'Backing melody', keywords: ['ai', 'harmony', 'follow'] },
					{ control: 'button-music-factory', label: 'Music factory', keywords: ['compose', 'generate', 'piece'] },
				]
			},
			{
				id: 'music-factory',
				title: 'Music factory style',
				intro: 'Choose the style of the piece everyone is shaping together.',
				keywords: ['genre', 'phrase', 'piece'],
				host: 'music-factory-settings',
				container: 'music-factory-controls',
				unavailableText: 'Turn on Music factory above to choose its style.',
			},
		]
	},
	{
		id: 'beats',
		label: 'Beats',
		summary: 'Backing drums to play along with',
		icon: icon('M12 4c-5 0-9 1.8-9 4v8c0 2.2 4 4 9 4s9-1.8 9-4V8c0-2.2-4-4-9-4zm0 2c4.4 0 7 1.4 7 2s-2.6 2-7 2-7-1.4-7-2 2.6-2 7-2zM5 10.6c1.6.9 4.2 1.4 7 1.4s5.4-.5 7-1.4V16c0 .6-2.6 2-7 2s-7-1.4-7-2v-5.4z'),
		sections: [
			{
				id: 'beats-pattern',
				title: 'Backing beats',
				intro: 'A drummer that keeps time with you. Pick a ready-made preset, or mix a pattern with a sound.',
				items: [
					{ control: 'button-percussion', label: 'Play backing beats', keywords: ['drums', 'percussion', 'backing track'] },
					{ control: 'button-randomise-percussion', label: 'Remix the beats', actionLabel: 'Remix', description: 'Make a new variation of the current backing beats.', requires: { control: 'button-percussion', text: 'Turn on Play backing beats first.' } },
					{ control: 'select-percussion-preset', label: 'Drum preset' },
					{ control: 'select-percussion-pattern', label: 'Drum pattern', keywords: ['rhythm'] },
					{ control: 'select-percussion-sound', label: 'Drum sounds', keywords: ['kit'] },
					{ control: 'button-rapid-percussion', label: 'Rapid hits', keywords: ['triplets', 'subdivisions'] },
					{ control: 'button-performance-drums', label: 'Drums follow your playing', keywords: ['performance', 'activity'] },
				]
			},
			{
				id: 'beats-mix',
				title: 'Drum sound and routing',
				items: [
					{ control: 'snare-reverb-range', label: 'Snare room', keywords: ['reverb', 'ambience'], showHidden: true, requires: { control: 'button-percussion', text: 'Turn on Play backing beats to hear this.' } },
					{ control: 'select-percussion-panning', label: 'Drum stereo layout', keywords: ['pan', 'stereo', 'left', 'right'] },
					{ control: 'button-midi-percussion', label: 'Send drums to MIDI', keywords: ['midi', 'output'] },
				]
			},
			{
				id: 'beats-display',
				title: 'Beat display',
				items: [
					{ control: 'select-beat-viz', label: 'Show the drum pattern as', keywords: ['visualisation', 'grid', 'clock'] },
				]
			},
		]
	},
	{
		id: 'playing',
		label: 'Playing',
		summary: 'Camera, movement and keyboard',
		icon: icon('M12 2a7 7 0 0 0-7 7v3a7 7 0 0 0 14 0V9a7 7 0 0 0-7-7zm-2.5 7a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm5 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM12 17.5a3.5 3.5 0 0 1-3.2-2h6.4a3.5 3.5 0 0 1-3.2 2zM5 21h14v1H5z'),
		sections: [
			{
				id: 'playing-camera',
				title: 'Camera and lighting',
				intro: 'Choose a feed, adjust lighting and capture, or map face, hand, finger and body movements to music.',
				keywords: ['hands', 'finger', 'pinch', 'body', 'pose', 'movement', 'learn', 'modulation', 'MIDI CC', 'webcam', 'video', 'camera', 'feed', 'source', 'youtube', 'tab', 'window', 'screen', 'url', 'upload', 'file', 'resolution', 'frame rate', 'zoom', 'torch', 'mirror', 'brightness', 'lightness', 'shadows', 'contrast', 'highlights', 'dark', 'face tracking', 'mediapipe', 'webgpu'],
				host: 'camera-lighting-settings',
				container: 'control-panel-lighting',
			},
			{
				id: 'playing-mouth',
				title: 'Mouth: loudness',
				intro: 'How opening your mouth turns into loudness. The marker on the graph follows the open mouth live, so try it while you adjust.',
				keywords: ['curve', 'gate', 'lips', 'volume', 'dynamics'],
				host: 'mouth-dynamics-settings',
				container: 'control-panel-mouth',
			},
			{
				id: 'playing-head',
				title: 'Head: notes and octaves',
				intro: 'How far players move their heads to reach each note and octave. The faces show how much travel each setting asks for.',
				keywords: ['tilt', 'lean', 'nod', 'octave', 'angle', 'tracking'],
				host: 'head-movement-settings',
				container: 'control-panel-head',
			},
			{
				id: 'playing-keyboard',
				title: 'Computer keyboard',
				intro: 'The keyboard can run app shortcuts or play notes, chords, drums or samples.',
				items: [
					{ control: 'select-keyboard-mode', label: 'Keyboard mode', keywords: ['shortcuts', 'keys', 'f1'] },
					{ control: 'button-keyboard-guide', label: 'Keyboard guide', description: 'See what every key does in the current mode.', keywords: ['help', 'keys', 'map'] },
				]
			},
			{
				id: 'playing-automation',
				title: 'Automation',
				items: [
					{ control: 'button-automate', label: 'Supervised automation', keywords: ['automate', 'supervise'] },
				]
			},
		]
	},
	{
		id: 'midi',
		label: 'MIDI',
		summary: 'Controllers, synths and routing',
		icon: icon('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 0 1 3 15.4V17h-6v2.4A8 8 0 0 1 12 4zM7 10.5a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm10 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zM9 6.8a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm6 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm-3-1.1a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z'),
		sections: [
			{
				id: 'midi-routing',
				title: 'MIDI devices',
				intro: 'Connect keyboards, controllers and synthesisers, and choose what each one sends or receives.',
				keywords: ['device', 'controller', 'synth', 'cc', 'channel', 'sympathiser', 'eyebrow'],
				host: 'midi-tabs',
				container: 'control-panel-midi',
			},
		]
	},
	{
		id: 'visuals',
		label: 'Visuals',
		summary: 'Video, face overlays and effects',
		icon: icon('M12 5C6.5 5 2.7 9.4 1.5 12c1.2 2.6 5 7 10.5 7s9.3-4.4 10.5-7C21.3 9.4 17.5 5 12 5zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm0-7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'),
		sections: [
			{
				id: 'visuals-video',
				title: 'Video',
				items: [
					{ control: 'select-display', label: 'Display renderer', keywords: ['2d', '3d', 'webgl'] },
					{ control: 'select-composite-layout', label: 'Composite layout' },
					{ control: 'button-flood', label: 'Fill the screen', keywords: ['flood', 'crop', 'zoom'] },
					{ control: 'button-clear', label: 'Hide the video', keywords: ['clear', 'camera'] },
					{ control: 'button-sync-video', label: 'Synchronise video', keywords: ['synch', 'judder'] },
				]
			},
			{
				id: 'visuals-overlays',
				title: 'Face overlays',
				intro: 'Decorations drawn on every tracked face. Overlay must be on for the others to show.',
				items: [
					{ control: 'button-overlay', label: 'Overlay', keywords: ['augmented', 'ar'] },
					{ control: 'button-meshes', label: 'Face mesh', keywords: ['faces', 'masks'], requires: { control: 'button-overlay', text: 'Turn on Overlay first.' } },
					{ control: 'button-eyebrows', label: 'Eyebrows', keywords: ['brows'], requires: { control: 'button-overlay', text: 'Turn on Overlay first.' } },
					{ control: 'select-eyes', label: 'Eyes', keywords: ['googly'], requires: { control: 'button-overlay', text: 'Turn on Overlay first.' } },
					{ control: 'select-lips', label: 'Lips', keywords: ['lipstick'], requires: { control: 'button-overlay', text: 'Turn on Overlay first.' } },
					{ control: 'select-palette', label: 'Overlay colours', keywords: ['palette', 'neon', 'pastel'], requires: { control: 'button-overlay', text: 'Turn on Overlay first.' } },
					{ control: 'select-subdivisions', label: 'Face detail', keywords: ['subdivisions', 'geometry', 'density'] },
				]
			},
			{
				id: 'visuals-text',
				title: 'Text on screen',
				items: [
					{ control: 'button-subtitles', label: 'Subtitles', keywords: ['captions', 'text'], requires: { control: 'button-overlay', text: 'Turn on Overlay first.' } },
					{ control: 'button-toggle-overlay', label: 'Text and symbols', keywords: ['symbols', 'notes'], requires: { control: 'button-overlay', text: 'Turn on Overlay first.' } },
				]
			},
			{
				id: 'visuals-effects',
				title: 'Effects',
				intro: 'Effects can flash or cycle colour. They stay calm while photosensitive-safe mode is on.',
				items: [
					{ control: 'select-mtv', label: 'MTV video effect', keywords: ['disco', 'butterchurn', 'psychedelic'] },
					{ control: 'mtv-strength', label: 'MTV effect strength', container: 'control-panel-mtv', showHidden: true },
					{ control: 'select-viz', label: 'Audio visualiser', keywords: ['spectrum', 'waveform', 'vu', 'viz'] },
				]
			},
			{
				id: 'visuals-looking-glass',
				title: 'Looking Glass display',
				intro: 'Only shown when a Looking Glass holographic display is connected. These change that display only. Focus moves the holographic focus plane; it does not add blur.',
				keywords: ['hologram', 'holographic', 'focus'],
				host: 'looking-glass-settings',
				container: 'control-panel-looking-glass',
			},
		]
	},
	{
		id: 'interface',
		label: 'Interface',
		summary: 'Themes, reading, accessibility, speech and reset',
		icon: icon('M3 4h18v12H3V4zm2 2v8h14V6H5zm3 12h8v2H8v-2z'),
		sections: [
			{
				id: 'interface-appearance',
				title: 'Themes & reading',
				intro: 'Every theme and reading choice updates the app’s root design tokens immediately and keeps the camera stage clear.',
				items: [
					{ control: 'select-accessibility-preset', label: 'Accessibility preset', keywords: ['preset', 'disability', 'low vision', 'dyslexia', 'colour blind', 'colorblind', 'epilepsy', 'motor', 'cognitive', 'deaf', 'screen reader'], showHidden: true },
					{ control: 'select-theme', label: 'Theme', keywords: ['colours', 'colors', 'skin', 'contrast', 'sepia', 'dark', 'light', 'calm', 'colour blind'] },
					{ control: 'select-font', label: 'Reading font', keywords: ['font', 'typeface', 'dyslexia', 'opendyslexic', 'readex', 'readable'], showHidden: true },
					{ control: 'select-text-size', label: 'Text size', keywords: ['zoom', 'scale', 'magnify', 'large text', 'font size'], showHidden: true },
					{ control: 'button-text-spacing', label: 'Wider text spacing', keywords: ['letter spacing', 'word spacing', 'line height', 'dyslexia'], showHidden: true },
					{ control: 'button-underline-links', label: 'Always underline links', keywords: ['links', 'underline', 'colour blind'], showHidden: true },
				]
			},
			{
				id: 'interface-accessibility',
				title: 'Motion, safety & input',
				intro: 'Protect against flashing visuals, stop interface motion, or adjust controls for switch, speech and keyboard input.',
				items: [
					{ control: 'button-photo-sensitive', label: 'Photosensitive-safe mode', keywords: ['epilepsy', 'flashing', 'strobe', 'seizure', 'migraine', 'mtv', 'disco'], showHidden: true },
					{ control: 'button-reduce-motion', label: 'Reduce motion', keywords: ['animation', 'vestibular', 'wallpaper', 'still'], showHidden: true },
					{ control: 'button-large-targets', label: 'Larger buttons and touch targets', keywords: ['touch', 'target', 'motor', 'dexterity', '48px'], showHidden: true },
					{ control: 'button-strong-focus', label: 'Extra visible keyboard focus', keywords: ['focus', 'outline', 'keyboard', 'ring'], showHidden: true },
					{ control: 'button-disable-shortcuts', label: 'Disable single-key app shortcuts', keywords: ['shortcuts', 'speech', 'switch', 'voice', 'keys', 'wcag'], showHidden: true },
					{ control: 'button-disable-eye-gestures', label: 'Disable eye-blink instrument switching', keywords: ['blink', 'wink', 'eyes', 'gesture'], showHidden: true },
				]
			},
			{
				id: 'interface-feedback',
				title: 'Help while playing',
				items: [
					{ control: 'button-speak', label: 'Read instructions aloud', keywords: ['speech', 'voice', 'tts'] },
					{ control: 'button-hud', label: 'Input device display', keywords: ['hud', 'gamepad'] },
					{ control: 'button-points', label: 'Points and achievements', keywords: ['score', 'game'] },
				]
			},
			{
				id: 'interface-expert',
				title: 'Expert',
				intro: 'Expert mode adds more controls here and in Options. Turn it off to keep things simple.',
				items: [
					{ control: 'button-toggle-advanced', label: 'Expert mode', keywords: ['advanced'] },
					{ control: 'button-stats', label: 'Performance meter', keywords: ['fps', 'profiler', 'stats'] },
					{ control: 'button-reset', label: 'Reset to factory defaults', actionLabel: 'Reset…', keywords: ['restore', 'clear'], confirm: 'Reset every setting to its factory default? This cannot be undone.' },
				]
			},
		]
	},
]
