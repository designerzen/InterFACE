export interface PersonInputModeHudConfig {
    readonly noteArc: boolean;
    readonly sideRail: "octaves" | "strings";
}

export interface PersonInputModeData {
    readonly id: string;
    readonly name: string;
    readonly label: string;
    readonly description: string;
    readonly kind: "gate" | "strum";
    readonly tracking: readonly string[];
    readonly usesMouthGate: boolean;
    readonly hud: PersonInputModeHudConfig;
    readonly controlMode: typeof convertHeadOrientationIntoNoteData;
    readonly createState: () => Record<string, any>;
    readonly resetState: (state?: Record<string, any>) => Record<string, any>;
    readonly evaluate?: (context?: Record<string, any>) => Record<string, any>;
    readonly options: Readonly<{
        noteController: string;
        octaveController: string;
        gateController: string;
        pitchbendController: string;
        aftertouchController: string;
        sharpController: string;
    }>;
}

export declare const readFaceControllerValue: (prediction?: Record<string, any>, controller?: string, options?: Record<string, any>) => number;
export declare const readFaceGateSignal: (prediction?: Record<string, any>, gateController?: string) => number;
export declare const convertHeadOrientationIntoNoteData: (prediction: Object, options?: Object) => {
    octaveNumber: number;
    noteNumber: number;
    newOctave: number;
    afterTouch: number;
    pitchBend: number;
    isSharp: boolean;
};

export declare const PERSON_INPUT_MODE_HEAD_UP_DOWN_OCTAVE = 0;
export declare const PERSON_INPUT_MODE_HEAD_LEFT_RIGHT_OCTAVE = 1;
export declare const PERSON_INPUT_MODE_HEAD_STRUM = 2;
export declare const PERSON_INPUT_MODE_EYE_GAZE_NOTES = 3;
export declare const PERSON_INPUT_MODE_EYE_GAZE_FULL = 4;
export declare const PERSON_INPUT_MODE_HEAD_PAN_NOTES = 5;
export declare const PERSON_INPUT_MODE_EYEBROW_OCTAVE = 6;
export declare const PERSON_INPUT_MODE_EYEBROW_GATE = 7;

export declare const PERSON_INPUT_MODE_DATA: readonly PersonInputModeData[];
export declare const PERSON_INPUT_MODE_OPTIONS: readonly (readonly [number, string])[];
export declare const normalisePersonInputMode: (inputMode?: number | string) => number;
export declare const getPersonInputModeData: (inputMode?: number | string) => PersonInputModeData;
export declare const isStrumInputMode: (inputModeOrData: number | string | PersonInputModeData) => boolean;
export declare const convertHeadRollToScaleAndPitchToOctaveAndYawToPitch: (prediction: any) => {
    octaveNumber: number;
    noteNumber: number;
    newOctave: number;
    afterTouch: number;
    pitchBend: number;
    isSharp: boolean;
};
export declare const convertHeadRollToOctaveAndPitchToScaleAndYawToPitch: (prediction: any) => {
    octaveNumber: number;
    noteNumber: number;
    newOctave: number;
    afterTouch: number;
    pitchBend: number;
    isSharp: boolean;
};
