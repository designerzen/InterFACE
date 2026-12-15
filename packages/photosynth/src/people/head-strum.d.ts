export declare const STRUM_STRING_COUNT_AUTO = "auto";
export declare const MIN_STRUM_STRINGS = 6;
export declare const MAX_STRUM_STRINGS = 12;
export declare const DEFAULT_STRUM_STRINGS = "auto";
export declare const DEFAULT_STRUM_ROOT_CONTROLLER = "tonic";
export declare const STRUM_ROOT_CONTROLLER_OPTIONS: readonly (readonly [string, string])[];
export declare const STRUM_STRING_OPTIONS: readonly (readonly [string | number, string])[];

export interface StrumStringDescriptor {
	index: number;
	noteNumber: number;
	noteName: string;
	friendlyName: string;
}

export interface HeadStrumState {
	previousCursor: number | null;
	cursor: number;
	activeStringIndex: number;
	lastDirection: number;
	lastTime: number | null;
	lastPluckedAt: Map<number, number>;
	ringingNotes: Map<number, number>;
	pendingPlucks: Array<Record<string, any>>;
	strings: StrumStringDescriptor[];
	rootNoteNumber: number;
}

export declare const normaliseStrumRootController: (value: any) => string;
export declare const normaliseStrumStringsOption: (value: any) => "auto" | number;
export declare const resolveStrumStringCount: (optionValue?: any, voiceCount?: number) => number;
export declare const createHeadStrumState: () => HeadStrumState;
export declare const resetHeadStrumState: (state?: HeadStrumState) => HeadStrumState;
export declare const resolveStrumRootNoteNumber: (context?: Record<string, any>) => number;
export declare const buildStrumStrings: (context?: Record<string, any>) => StrumStringDescriptor[];
export declare const buildHeadStrumHud: (state: HeadStrumState, time?: number) => Record<string, any>;
export declare const flushHeadStrumQueue: (state: HeadStrumState, time?: number) => {
	plucks: Array<Record<string, any>>;
	events: Array<Record<string, any>>;
};
export declare const evaluateHeadStrum: (context?: Record<string, any>) => Record<string, any>;
