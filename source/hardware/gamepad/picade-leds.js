import { setElectronPicadeSerialPortsResolver } from 'audiobus/hardware/gamepad/picade-leds.ts'
import { getElectronPicadeSerialPorts } from './picade-serial-electron.js'

setElectronPicadeSerialPortsResolver(getElectronPicadeSerialPorts)

export {
	PICADE_DEFAULT_FILTERS,
	PICADE_MAX_BUTTONS,
	PICADE_MAX_BUTTON_FRAME_LEDS,
	PICADE_MAX_BUTTON_LED_GROUP_SIZE,
	isPicadeSerialPort,
	PicadeLeds,
	picadeColor,
} from 'audiobus/hardware/gamepad/picade-leds.ts'
