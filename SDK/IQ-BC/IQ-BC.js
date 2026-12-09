/**
 *__   _____  ____ ___ ___ ___
 *\ \ / / _ \| __ )_ _|_ _/ _ \
 * \ V / | | |  _ \| | | | | | |
 * | || |_| | |_) | | | | |_| |
 * |_| \___/|____/___|___\__\_\
 *
 *
 * @brief This YOBIIQ JS payload decoder/encoder follows the LoRa Alliance Payload Codec API specs (TS013-1.0.0).
 *
 * @compatibility ChirpStack v3 (Decode/Encode, otto ES5 engine), ChirpStack v4 (decodeUplink/encodeDownlink,
 *                QuickJS), TTN, TTI, LORIOT, ThingPark and any LNS that follows LoRa Alliance API specs.
 *                Written in ES3 syntax without ES5+ library calls, console or global state between calls.
 *
 * @author      Fostin Kpodar <f.kpodar@yobiiq.com>
 * @version     1.0.0
 * @copyright   YOBIIQ B.V. | https://www.yobiiq.com
 *
 * @release     07-11-2026
 * @update      02-12-2026
 *
 * @product     P1002004   IQ BC (Boiler Controller: OpenTherm gateway between a room thermostat
 *              and a boiler, with a controller mode that computes the boiler setpoint)
 *
 * @firmware    IQ BC v1.0.0
 *
 */


// Added to every decoded uplink, without overwriting decoded fields.
var CODEC_INFO = {
    codecVersion: "1.0.0",
    genericModel: "IQ BC",
    productCode: "P1002004",
    manufacturer: "YOBIIQ B.V."
};

var FPORT = {
    MAC: 0,
    PERIODIC_MIN: 1,
    PERIODIC_MAX: 10,
    ALARM: 11,
    GENERIC: 50,
    READING: 100,
    FUOTA_MIN: 200,
    FUOTA_MAX: 202,
    FMP: 203
};

var MESSAGES = {
    MAC: "MAC COMMAND RECEIVED",
    FUOTA: "FUOTA DATA RECEIVED",
    FMP: "FIRMWARE MANAGEMENT DATA RECEIVED",
    DOWNLINK_SUCCESS: "DOWNLINK COMMAND SUCCEEDED",
    DOWNLINK_FAILURE: "DOWNLINK COMMAND FAILED",
    FPORT_INCORRECT: "Incorrect fPort",
    CMD_INVALID: "Invalid command",
    CMD_REGISTER_NOT_FOUND: "Register not found in the device registers",
    CMD_REGISTER_NOT_WRITABLE: "Register not writable",
    CMD_REGISTER_NOT_READABLE: "Register not readable",
    CMD_REGISTER_NUMBER_INVALID: "Invalid number of registers",
    CMD_DATA_INVALID: "Invalid data in the command",
    CMD_FPORT_INVALID: "Invalid fPort in the command",
    CMD_TOO_LONG: "Command too long"
};

var LIMITS = {
    COMMAND_REGISTERS: 10,      // registers per Config, Reading or Periodic command
    STRING_LENGTH: 15,          // firmware rejects strings longer than 15 characters
    DOWNLINK_SIZE: 64           // firmware drops longer downlinks without a status uplink
};

var FUNCTION_VALUES = {0: "DISABLED", 1: "ENABLED"};
var ALARM_VALUES = {0: "NORMAL", 1: "ALARM"};
var WARNING_VALUES = {0: "NORMAL", 1: "WARNING"};

// Modbus RTU settings of the RS485 port
var MODBUS_PARITY_VALUES = {0: "NONE", 1: "ODD", 2: "EVEN"};
var MODBUS_BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

/*
 * OpenTherm circuits: register address 0xGCNN, with G the register group, C the circuit (1 for OTC1,
 * 2 for OTC2) and NN the register in the group. An OTC2 address is the OTC1 address plus 0x0100.
 * The registers of a circuit decode into the object channel1 (OTC1) or channel2 (OTC2), and commands
 * name them channel1.<name> or channel2.<name>.
 */
var CIRCUIT = {
    FIRST: 1,
    LAST: 2,
    PREFIX: "channel",
    SEPARATOR: "."
};

/*
 * OpenTherm Data-IDs: register 0x5C00 + Data-ID (0 to 127) of circuit C. The value is always 3 bytes:
 * a status byte, then the 16-bit data word of the last OpenTherm frame (high byte first).
 * Each Data-ID decodes as {status: ..., value: ...}, value null when the Data-ID is unavailable.
 */
var DATA_POINT = {
    FIRST: 0x5000,              // Data-ID 0, circuit digit 0 (add 0x0100 per circuit)
    LAST: 0x507F,               // Data-ID 127
    NAME_PREFIX: "dataId",      // name of a Data-ID without its own name below: dataId<Data-ID>
    UNAVAILABLE: 0x00,          // no value: the data word reads 0000
    REFRESHED: 0xAA,            // updated within the refresh window (the smallest interval of the uplinks with it)
    NOT_REFRESHED: 0xAB         // available, but not updated within the refresh window
};

var DATA_POINT_STATUS = {0: "UNAVAILABLE", 170: "REFRESHED", 171: "NOT_REFRESHED"};

// Value of an input, of the heating curve value and of the calculated setpoint without a value
// (-327.68, outside every range). It decodes as null; writing null to an input clears it.
var NO_DATA = 0x8000;

/* OpenTherm 2.2 flags, bit 0 first */
var MASTER_STATUS_FLAGS = [
    {NAME: "centralHeating", BIT: 0, VALUES: ["DISABLED", "ENABLED"]},
    {NAME: "domesticHotWater", BIT: 1, VALUES: ["DISABLED", "ENABLED"]},
    {NAME: "cooling", BIT: 2, VALUES: ["DISABLED", "ENABLED"]},
    {NAME: "outsideTemperatureCompensation", BIT: 3, VALUES: ["DISABLED", "ENABLED"]},
    {NAME: "centralHeating2", BIT: 4, VALUES: ["DISABLED", "ENABLED"]}
];

var SLAVE_STATUS_FLAGS = [
    {NAME: "faultIndication", BIT: 0, VALUES: ["NO_FAULT", "FAULT"]},
    {NAME: "centralHeatingMode", BIT: 1, VALUES: ["INACTIVE", "ACTIVE"]},
    {NAME: "domesticHotWaterMode", BIT: 2, VALUES: ["INACTIVE", "ACTIVE"]},
    {NAME: "flame", BIT: 3, VALUES: ["OFF", "ON"]},
    {NAME: "coolingMode", BIT: 4, VALUES: ["INACTIVE", "ACTIVE"]},
    {NAME: "centralHeating2Mode", BIT: 5, VALUES: ["INACTIVE", "ACTIVE"]},
    {NAME: "diagnosticIndication", BIT: 6, VALUES: ["NO_DIAGNOSTICS", "DIAGNOSTIC_EVENT"]}
];

var SLAVE_CONFIGURATION_FLAGS = [
    {NAME: "domesticHotWater", BIT: 0, VALUES: ["NOT_PRESENT", "PRESENT"]},
    {NAME: "controlType", BIT: 1, VALUES: ["MODULATING", "ON_OFF"]},
    {NAME: "cooling", BIT: 2, VALUES: ["NOT_SUPPORTED", "SUPPORTED"]},
    {NAME: "domesticHotWaterConfiguration", BIT: 3, VALUES: ["INSTANTANEOUS_OR_NOT_SPECIFIED", "STORAGE_TANK"]},
    {NAME: "masterLowOffAndPumpControl", BIT: 4, VALUES: ["ALLOWED", "NOT_ALLOWED"]},
    {NAME: "centralHeating2", BIT: 5, VALUES: ["NOT_PRESENT", "PRESENT"]}
];

var APPLICATION_FAULT_FLAGS = [
    {NAME: "serviceRequest", BIT: 0, VALUES: ["NOT_REQUIRED", "REQUIRED"]},
    {NAME: "remoteReset", BIT: 1, VALUES: ["DISABLED", "ENABLED"]},
    {NAME: "lowWaterPressure", BIT: 2, VALUES: ["NO_FAULT", "FAULT"]},
    {NAME: "gasOrFlameFault", BIT: 3, VALUES: ["NO_FAULT", "FAULT"]},
    {NAME: "airPressureFault", BIT: 4, VALUES: ["NO_FAULT", "FAULT"]},
    {NAME: "waterOverTemperature", BIT: 5, VALUES: ["NO_FAULT", "FAULT"]}
];

var REMOTE_PARAMETER_TRANSFER_FLAGS = [
    {NAME: "domesticHotWaterSetpoint", BIT: 0, VALUES: ["DISABLED", "ENABLED"]},
    {NAME: "maximumCentralHeatingSetpoint", BIT: 1, VALUES: ["DISABLED", "ENABLED"]}
];

var REMOTE_PARAMETER_READ_WRITE_FLAGS = [
    {NAME: "domesticHotWaterSetpoint", BIT: 0, VALUES: ["READ_ONLY", "READ_WRITE"]},
    {NAME: "maximumCentralHeatingSetpoint", BIT: 1, VALUES: ["READ_ONLY", "READ_WRITE"]}
];

var REMOTE_OVERRIDE_FLAGS = [
    {NAME: "manualChangePriority", BIT: 0, VALUES: ["DISABLED", "ENABLED"]},
    {NAME: "programChangePriority", BIT: 1, VALUES: ["DISABLED", "ENABLED"]}
];

var REMOTE_COMMANDS = {1: "BOILER_LOCKOUT_RESET", 2: "CENTRAL_HEATING_WATER_FILLING"};

var DAYS_OF_WEEK = {0: "NOT_AVAILABLE", 1: "MONDAY", 2: "TUESDAY", 3: "WEDNESDAY", 4: "THURSDAY", 5: "FRIDAY",
    6: "SATURDAY", 7: "SUNDAY"};

// Last reset cause (0xFF72): bit n is set when the reset that started this boot had that cause, several
// bits can be set together, none when the device reports no cause. Bits 17 to 31 are not decoded.
var RESET_CAUSE_VALUES = ["FALSE", "TRUE"];
var RESET_CAUSE_FLAGS = [
    {NAME: "pin", BIT: 0, VALUES: RESET_CAUSE_VALUES},
    {NAME: "software", BIT: 1, VALUES: RESET_CAUSE_VALUES},
    {NAME: "brownout", BIT: 2, VALUES: RESET_CAUSE_VALUES},
    {NAME: "powerOn", BIT: 3, VALUES: RESET_CAUSE_VALUES},
    {NAME: "watchdog", BIT: 4, VALUES: RESET_CAUSE_VALUES},
    {NAME: "debug", BIT: 5, VALUES: RESET_CAUSE_VALUES},
    {NAME: "security", BIT: 6, VALUES: RESET_CAUSE_VALUES},
    {NAME: "lowPowerWake", BIT: 7, VALUES: RESET_CAUSE_VALUES},
    {NAME: "cpuLockup", BIT: 8, VALUES: RESET_CAUSE_VALUES},
    {NAME: "parity", BIT: 9, VALUES: RESET_CAUSE_VALUES},
    {NAME: "pll", BIT: 10, VALUES: RESET_CAUSE_VALUES},
    {NAME: "clock", BIT: 11, VALUES: RESET_CAUSE_VALUES},
    {NAME: "hardware", BIT: 12, VALUES: RESET_CAUSE_VALUES},
    {NAME: "user", BIT: 13, VALUES: RESET_CAUSE_VALUES},
    {NAME: "temperature", BIT: 14, VALUES: RESET_CAUSE_VALUES},
    {NAME: "bootloader", BIT: 15, VALUES: RESET_CAUSE_VALUES},
    {NAME: "flash", BIT: 16, VALUES: RESET_CAUSE_VALUES}
];

/*
 * Register tables: one entry per register, used to decode uplinks AND to encode downlinks, so
 * the two directions can never disagree on an address. REGISTERS holds the device-wide registers
 * by address, CIRCUIT_REGISTERS the registers of an OpenTherm circuit by address with the circuit
 * digit 0 (0xG0NN), for both circuits.
 *
 *   NAME        key in the decoded object (in channel1 or channel2 for a circuit register),
 *               Param / Registers name in commands (channel1.<NAME> or channel2.<NAME>)
 *   TYPE        U8 U16 U24 U32 I8 I16 I32 F32 F64 STR VER VER3 ENUM FLAGS HEX STRUCT DP
 *   RW          what the firmware accepts over LoRaWAN: "R", "W", "RW" or "" (uplink only)
 *   RESOLUTION  decoded value = raw * RESOLUTION (and raw = value / RESOLUTION when encoding)
 *   DECIMALS    rounding of scaled and float values (default 3, F64 default 6)
 *   NO_DATA     true: the raw value 0x8000 means "no value" and decodes as null; a write of null
 *               sends 0x8000 (clears an input)
 *   VALUES      ENUM labels by raw value; unknown values decode as "UNKNOWN (<raw>)"
 *   FLAGS       FLAGS bits: [{NAME: ..., BIT: n, VALUES: [label when 0, label when 1]}]
 *   SIZE        byte size of FLAGS, HEX and STRUCT registers
 *   SIZE_OF     STRUCT of variable size: function (bytes, index) returning its size, -1 when truncated
 *   DECODE      STRUCT decoder: function (bytes, index) returning the decoded value
 *   MIN, MAX    accepted range of written values (in decoded units; ENUM: raw values); STR: MAX length
 *   STEP        written values must be a multiple of STEP (in decoded units)
 *   ALLOWED     list of the only accepted written values (for example serial baud rates)
 *
 * OpenTherm Data-IDs (TYPE DP) describe their two data bytes with:
 *   DP          F88 (signed fixed point, 1/256), U16, S16, U8_HB (high byte only), U8_U8, S8_S8,
 *               FLAGS_FLAGS, FLAGS_U8, U8_FLAGS, DAY_TIME, DATE, COMMAND, RAW (hexadecimal)
 *   HB, LB      key of the high byte and of the low byte in the value object (U8_U8, S8_S8, *FLAGS*)
 *   HB_FLAGS, LB_FLAGS  flag bits of the high byte and of the low byte
 */
var REGISTERS = {

    /* Uplink header of periodic and alarm uplinks (not a register) */
    "0xFF01": {NAME: "dataloggerTimestamp", TYPE: "U32", RW: ""},

    /* Generic registers, common to every YOBIIQ SDK device */
    "0xFF32": {NAME: "buildingName", TYPE: "STR", RW: "RW"},
    "0xFF33": {NAME: "buildingRoom", TYPE: "STR", RW: "RW"},
    "0xFF34": {NAME: "deviceName", TYPE: "STR", RW: "RW"},
    "0xFF64": {NAME: "deviceStatus", TYPE: "ENUM", RW: "R", VALUES: {0: "NORMAL_MODE", 1: "SPECIAL_MODE"}},
    "0xFF65": {NAME: "manufacturer", TYPE: "STR", RW: "R"},
    "0xFF66": {NAME: "originalEquipmentManufacturer", TYPE: "STR", RW: "R"},
    "0xFF67": {NAME: "deviceModel", TYPE: "STR", RW: "R"},
    "0xFF68": {NAME: "deviceSerialNumber", TYPE: "HEX", RW: "R", SIZE: 4},
    "0xFF69": {NAME: "firmwareVersion", TYPE: "VER", RW: "R"},
    "0xFF6A": {NAME: "hardwareVersion", TYPE: "VER", RW: "R"},
    "0xFF6B": {NAME: "externalPowerStatus", TYPE: "ENUM", RW: "R", VALUES: {0: "BATTERY_POWER", 1: "MAINS_POWER"}},
    "0xFF6C": {NAME: "batteryVoltage", TYPE: "U8", RW: "R", RESOLUTION: 0.1, DECIMALS: 1},
    "0xFF6D": {NAME: "batteryPercentage", TYPE: "U8", RW: "R"},
    "0xFF6F": {NAME: "rebootDevice", TYPE: "U8", RW: "W", MIN: 1, MAX: 1},
    "0xFF70": {NAME: "sdkVersion", TYPE: "VER3", RW: "R"},
    "0xFF71": {NAME: "hardwareWatchdogStatus", TYPE: "ENUM", RW: "R", VALUES: {0: "RUNNING", 1: "STOPPED",
        2: "UNSUPPORTED"}},
    "0xFF72": {NAME: "lastResetCause", TYPE: "FLAGS", RW: "R", SIZE: 4, FLAGS: RESET_CAUSE_FLAGS},
    "0xFF73": {NAME: "loraRadioStatus", TYPE: "ENUM", RW: "R", VALUES: {0: "RUNNING", 1: "STARTING",
        2: "RADIO_ERROR"}},
    "0xFF74": {NAME: "socPart", TYPE: "HEX", RW: "R", SIZE: 4},
    "0xFF78": {NAME: "internalCircuitTemperatureAlarm", TYPE: "ENUM", RW: "R", VALUES: {0: "NORMAL", 1: "ALARM"}},
    "0xFF79": {NAME: "internalCircuitTemperatureNumberOfAlarms", TYPE: "U32", RW: "R"},
    "0xFF7A": {NAME: "internalCircuitTemperature", TYPE: "I16", RW: "R", RESOLUTION: 0.01, DECIMALS: 2},
    "0xFF7B": {NAME: "internalCircuitHumidity", TYPE: "U8", RW: "R"},
    "0xFF82": {NAME: "ambientTemperature", TYPE: "I16", RW: "R", RESOLUTION: 0.01, DECIMALS: 2},
    "0xFF83": {NAME: "ambientHumidity", TYPE: "U8", RW: "R"},
    "0xFF95": {NAME: "restartLoRaWAN", TYPE: "U8", RW: "W", MIN: 1, MAX: 1},
    "0xFF96": {NAME: "joinStatus", TYPE: "ENUM", RW: "R", VALUES: {0: "OFFLINE", 1: "ONLINE"}},
    "0xFF97": {NAME: "radioModule", TYPE: "STR", RW: "R"},
    "0xFF98": {NAME: "lorawanRegion", TYPE: "ENUM", RW: "R", VALUES: {1: "EU868", 2: "AS923-1", 3: "US915",
        4: "AU915", 5: "CN470", 6: "WW2G4", 7: "AS923-2", 8: "AS923-3", 9: "IN865", 10: "KR920", 11: "RU864",
        12: "CN470-RP1.0", 13: "AS923-4"}},
    "0xFF99": {NAME: "lorawanVersion", TYPE: "VER3", RW: "R"},
    "0xFF9D": {NAME: "applicationPort", TYPE: "U8", RW: "R"},
    "0xFF9E": {NAME: "joinType", TYPE: "ENUM", RW: "R", VALUES: {1: "OTAA"}},
    "0xFF9F": {NAME: "deviceClass", TYPE: "ENUM", RW: "RW", VALUES: {0: "CLASS_A", 1: "CLASS_B", 2: "CLASS_C"}},
    "0xFFA0": {NAME: "adr", TYPE: "ENUM", RW: "RW", VALUES: {0: "DISABLED", 1: "ENABLED"}},
    "0xFFA1": {NAME: "sf", TYPE: "ENUM", RW: "RW", VALUES: {0: "SF12BW125", 1: "SF11BW125", 2: "SF10BW125",
        3: "SF9BW125", 4: "SF8BW125", 5: "SF7BW125", 6: "SF7BW250"}},
    "0xFFA2": {NAME: "adrProfile", TYPE: "ENUM", RW: "RW", VALUES: {0: "NETWORK_CONTROLLED",
        1: "MOBILE_LONG_RANGE", 2: "MOBILE_LOW_POWER"}},
    "0xFFA3": {NAME: "radioMode", TYPE: "ENUM", RW: "RW", VALUES: {0: "LORAWAN", 1: "IQ_D2D",
        2: "LORAWAN_AND_IQ_D2D"}},
    "0xFFA4": {NAME: "numberOfJoinAttempts", TYPE: "U8", RW: "RW"},
    "0xFFA5": {NAME: "linkCheckTimeframe", TYPE: "U16", RW: "RW", MIN: 1},
    "0xFFA6": {NAME: "dataRetransmission", TYPE: "ENUM", RW: "RW", VALUES: {0: "DISABLED", 1: "ENABLED"}},
    "0xFFA7": {NAME: "lorawanWatchdogAlarm", TYPE: "ENUM", RW: "R", VALUES: {0: "NORMAL", 1: "ALARM"}},

    /* OpenTherm Port Pairing, device-wide (not per circuit): the thermostat port of each circuit. STRAIGHT
       (factory): OTC1 on Thermostat Port 1 (THERM1 terminal), OTC2 on Thermostat Port 2 (THERM terminal).
       CROSSED: OTC1 on Thermostat Port 2, OTC2 on Thermostat Port 1. A circuit keeps its boiler port, its
       registers, alarms and Data-IDs. A change restarts both enabled circuits at once, without a device restart.
       Two-circuit devices only: the BC-OT1-GBS has no such register */
    "0x3050": {NAME: "openThermPortPairing", TYPE: "ENUM", RW: "RW", VALUES: {0: "STRAIGHT", 1: "CROSSED"}},

    /* LoRa Antenna Path, device-wide (not per circuit): the antenna of the LoRa radio. INTERNAL (firmware
       default): the internal antenna. EXTERNAL: an external antenna on the SMA connector. Stored, and taken at
       once, without a device restart. EXTERNAL without an antenna on the SMA connector cuts the LoRaWAN link:
       write INTERNAL back over BLE or Modbus. Devices with the antenna switch only */
    "0x3051": {NAME: "loraAntennaPath", TYPE: "ENUM", RW: "RW", VALUES: {0: "INTERNAL", 1: "EXTERNAL"}},

    /* Modbus RTU settings of the RS485 port, device-wide (not per circuit). A new value applies after the
       answer of the Modbus request in progress. Factory: Modbus server, 19200 baud, 8 data bits, no parity,
       1 stop bit, address 100 */
    // 0 Modbus server; 1 to 247 slave ID polled by a Modbus client (none in this firmware: stops the server)
    "0xA000": {NAME: "modbusMode", TYPE: "U8", RW: "RW", MIN: 0, MAX: 247},
    "0xA001": {NAME: "modbusBaudRate", TYPE: "U32", RW: "RW", ALLOWED: MODBUS_BAUD_RATES},
    "0xA002": {NAME: "modbusParity", TYPE: "ENUM", RW: "RW", VALUES: MODBUS_PARITY_VALUES},
    "0xA003": {NAME: "modbusStopBits", TYPE: "U8", RW: "RW", MIN: 1, MAX: 2},       // always 8 data bits
    // Address of the BC as a Modbus server
    "0xA004": {NAME: "modbusAddress", TYPE: "U8", RW: "RW", MIN: 1, MAX: 247}
};

var CIRCUIT_REGISTERS = {

    /* Boiler control. Temperatures and temperature differences in degC, factors in degC/degC */
    "0x1020": {NAME: "controlStrategy", TYPE: "ENUM", RW: "RW", VALUES: {1: "FIXED_SETPOINT",
        2: "OPENTHERM_MASTER", 3: "HEATING_CURVE", 4: "HEATING_CURVE_ROOM_COMPENSATION",
        5: "HEATING_CURVE_DEWPOINT_FLOOR", 6: "EXTERNAL_HEAT_DEMAND"}},
    "0x1021": {NAME: "fixedSetpoint", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2, MIN: 0, MAX: 100},

    /* Inputs of the control strategies. null: the input is missing (never written, cleared, or not written
       again within the input timeout); writing null clears the input */
    "0x1022": {NAME: "outsideTemperatureInput", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2, NO_DATA: true,
        MIN: -40, MAX: 60},
    "0x1023": {NAME: "dewpointTemperatureInput", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        NO_DATA: true, MIN: -40, MAX: 60},
    // Setting: the dewpoint floor of the dewpoint strategy is the dewpoint plus this offset, in degC
    "0x1024": {NAME: "dewpointOffset", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2, MIN: 0, MAX: 20},
    // Room setpoint minus room temperature, in degC; with the thermostat enabled, also taken from the thermostat
    "0x1025": {NAME: "deltaRoomTemperatureInput", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        NO_DATA: true, MIN: -50, MAX: 50},
    "0x1026": {NAME: "externalHeatDemand", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2, NO_DATA: true,
        MIN: 0, MAX: 100},
    // Sent to the boiler while an input of the control strategy is missing
    "0x1027": {NAME: "defaultBoilerSetpoint", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: 0.01, MAX: 100},

    /* Heating curve, in degC: a line through point 1 (outside temperature 1, supply temperature 1) and
       point 2 (outside temperature 2, supply temperature 2), limited to the minimum and maximum */
    "0x1030": {NAME: "heatingCurveMaximumTemperature", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: 0, MAX: 100},
    "0x1031": {NAME: "heatingCurveMinimumTemperature", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: 0, MAX: 100},
    "0x1032": {NAME: "heatingCurveOutsideTemperature1", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: -40, MAX: 60},
    "0x1033": {NAME: "heatingCurveSupplyTemperature1", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: 0, MAX: 100},
    "0x1034": {NAME: "heatingCurveOutsideTemperature2", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: -40, MAX: 60},
    "0x1035": {NAME: "heatingCurveSupplyTemperature2", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: 0, MAX: 100},

    /* Room compensation of the room compensation strategy: factor x deltaR, limited to the compensation minimum
       and maximum (in degC). Factor high (CFH) when the room is colder than its setpoint, factor low (CFL) when it
       is warmer; factors in degC/degC, -5 to 5 in steps of 0.5 */
    "0x1040": {NAME: "compensationFactorHigh", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: -5, MAX: 5, STEP: 0.5},
    "0x1041": {NAME: "compensationFactorLow", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: -5, MAX: 5, STEP: 0.5},
    "0x1042": {NAME: "compensationMinimum", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: -100, MAX: 100},
    "0x1043": {NAME: "compensationMaximum", TYPE: "I16", RW: "RW", RESOLUTION: 0.01, DECIMALS: 2,
        MIN: -100, MAX: 100},

    /* Results, in degC, read only. heatingCurveValue is null outside the heating curve strategies, while an
       input is missing or with the circuit disabled; calculatedBoilerSetpoint is null in passthrough mode or
       with the circuit disabled */
    "0x1050": {NAME: "heatingCurveValue", TYPE: "I16", RW: "R", RESOLUTION: 0.01, DECIMALS: 2, NO_DATA: true},
    "0x1051": {NAME: "calculatedBoilerSetpoint", TYPE: "I16", RW: "R", RESOLUTION: 0.01, DECIMALS: 2,
        NO_DATA: true},

    /* OpenTherm settings. Watchdog timeouts in seconds; the thermostat watchdog runs in passthrough mode only */
    "0x3000": {NAME: "operationMode", TYPE: "ENUM", RW: "RW", VALUES: {0: "PASSTHROUGH", 1: "CONTROLLER"}},
    // DISABLED: no OpenTherm traffic, alarms NORMAL, Data-IDs unavailable
    "0x3001": {NAME: "circuitEnabled", TYPE: "ENUM", RW: "RW", VALUES: FUNCTION_VALUES},
    "0x3010": {NAME: "thermostatWatchdogTimeout", TYPE: "U16", RW: "RW", MIN: 60, MAX: 65535},
    "0x3011": {NAME: "boilerWatchdogTimeout", TYPE: "U16", RW: "RW", MIN: 60, MAX: 65535},
    /* Thermostat presence, read only and not stored: PRESENT while OpenTherm frames come from the thermostat of
       the circuit, in both operation modes; NOT_PRESENT after 10 s (firmware default) without one, after a restart
       and while the circuit is disabled. Not the thermostat communication alarm */
    "0x3012": {NAME: "thermostatPresent", TYPE: "ENUM", RW: "R", VALUES: {0: "NOT_PRESENT", 1: "PRESENT"}},
    /* Boiler Reset, not stored: write 1 (or PENDING) to send the OpenTherm boiler lockout reset (Data-ID 4) once
       to the boiler of the circuit, in both operation modes; any other value is refused. The device refuses the
       write while the circuit is disabled and within 60 s (firmware default) of the last reset sent. A read gives
       the result of the last reset: NONE after a start, a circuit restart and while the circuit is disabled,
       PENDING until the boiler answers, COMPLETED (acknowledged), REFUSED (refused or data invalid),
       NOT_SUPPORTED (unknown Data-ID), NO_ANSWER. A new result sends no uplink */
    "0x3040": {NAME: "boilerReset", TYPE: "ENUM", RW: "RW", VALUES: {0: "NONE", 1: "PENDING", 2: "COMPLETED",
        3: "REFUSED", 4: "NOT_SUPPORTED", 5: "NO_ANSWER"}, MIN: 1, MAX: 1},

    /* Controller mode: thermostat, and the boiler functions requested from the boiler */
    "0x4000": {NAME: "thermostatEnabled", TYPE: "ENUM", RW: "RW", VALUES: FUNCTION_VALUES},
    "0x4030": {NAME: "boilerCentralHeating", TYPE: "ENUM", RW: "RW", VALUES: FUNCTION_VALUES},
    "0x4031": {NAME: "boilerDomesticHotWater", TYPE: "ENUM", RW: "RW", VALUES: FUNCTION_VALUES},
    "0x4032": {NAME: "boilerCooling", TYPE: "ENUM", RW: "RW", VALUES: FUNCTION_VALUES},
    "0x4033": {NAME: "boilerOutsideTemperatureCompensation", TYPE: "ENUM", RW: "RW", VALUES: FUNCTION_VALUES},
    // Second central heating circuit of the boiler, not the second OpenTherm circuit
    "0x4034": {NAME: "boilerCentralHeating2", TYPE: "ENUM", RW: "RW", VALUES: FUNCTION_VALUES},

    /* Alarms and warnings, also sent on fPort 11 when they change. The configuration alarm names the missing
       input of the control strategy (controller mode only). A raised boiler fault alarm is followed by the
       application faults Data-ID (Data-ID 5) of the circuit in the alarm uplink */
    "0xE000": {NAME: "configurationAlarm", TYPE: "ENUM", RW: "R", VALUES: {0: "NORMAL",
        2: "OUTSIDE_TEMPERATURE_MISSING", 4: "DEWPOINT_TEMPERATURE_MISSING", 5: "DELTA_ROOM_TEMPERATURE_MISSING",
        6: "EXTERNAL_HEAT_DEMAND_MISSING"}},
    "0xE001": {NAME: "boilerCommunicationAlarm", TYPE: "ENUM", RW: "R", VALUES: ALARM_VALUES},
    "0xE002": {NAME: "thermostatCommunicationAlarm", TYPE: "ENUM", RW: "R", VALUES: ALARM_VALUES},
    "0xE003": {NAME: "boilerFaultAlarm", TYPE: "ENUM", RW: "R", VALUES: ALARM_VALUES},
    // Controller mode with the OpenTherm master strategy while the thermostat is disabled
    "0xE005": {NAME: "thermostatSourceWarning", TYPE: "ENUM", RW: "R", VALUES: WARNING_VALUES},

    /* OpenTherm 2.2 Data-IDs (0x5C00 + Data-ID), read only. Temperatures in degC, levels in %, pressure in
       bar, flow rate in l/min, capacity in kW. Other Data-IDs decode as dataId<Data-ID>, the value in hexadecimal */
    "0x5000": {NAME: "masterSlaveStatus", TYPE: "DP", RW: "R", DP: "FLAGS_FLAGS", HB: "masterStatus",
        HB_FLAGS: MASTER_STATUS_FLAGS, LB: "slaveStatus", LB_FLAGS: SLAVE_STATUS_FLAGS},
    "0x5001": {NAME: "controlSetpoint", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5002": {NAME: "masterConfiguration", TYPE: "DP", RW: "R", DP: "U8_U8", HB: "masterConfigurationFlags",
        LB: "masterMemberId"},
    "0x5003": {NAME: "slaveConfiguration", TYPE: "DP", RW: "R", DP: "FLAGS_U8", HB: "slaveConfigurationFlags",
        HB_FLAGS: SLAVE_CONFIGURATION_FLAGS, LB: "slaveMemberId"},
    "0x5004": {NAME: "remoteCommand", TYPE: "DP", RW: "R", DP: "COMMAND"},
    "0x5005": {NAME: "applicationFaults", TYPE: "DP", RW: "R", DP: "FLAGS_U8", HB: "applicationSpecificFaultFlags",
        HB_FLAGS: APPLICATION_FAULT_FLAGS, LB: "oemFaultCode"},
    "0x5006": {NAME: "remoteParameterFlags", TYPE: "DP", RW: "R", DP: "FLAGS_FLAGS", HB: "transferEnable",
        HB_FLAGS: REMOTE_PARAMETER_TRANSFER_FLAGS, LB: "readWrite", LB_FLAGS: REMOTE_PARAMETER_READ_WRITE_FLAGS},
    "0x5007": {NAME: "coolingControlSignal", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5008": {NAME: "controlSetpoint2", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5009": {NAME: "remoteOverrideRoomSetpoint", TYPE: "DP", RW: "R", DP: "F88"},
    "0x500A": {NAME: "transparentSlaveParameterCount", TYPE: "DP", RW: "R", DP: "U8_HB"},
    "0x500B": {NAME: "transparentSlaveParameter", TYPE: "DP", RW: "R", DP: "U8_U8", HB: "index", LB: "value"},
    "0x500C": {NAME: "faultHistoryBufferSize", TYPE: "DP", RW: "R", DP: "U8_HB"},
    "0x500D": {NAME: "faultHistoryBufferEntry", TYPE: "DP", RW: "R", DP: "U8_U8", HB: "index", LB: "value"},
    "0x500E": {NAME: "maximumRelativeModulationLevel", TYPE: "DP", RW: "R", DP: "F88"},
    "0x500F": {NAME: "boilerCapacityAndModulation", TYPE: "DP", RW: "R", DP: "U8_U8", HB: "maximumBoilerCapacity",
        LB: "minimumModulationLevel"},
    "0x5010": {NAME: "roomSetpoint", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5011": {NAME: "relativeModulationLevel", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5012": {NAME: "centralHeatingWaterPressure", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5013": {NAME: "domesticHotWaterFlowRate", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5014": {NAME: "dayOfWeekAndTime", TYPE: "DP", RW: "R", DP: "DAY_TIME"},
    "0x5015": {NAME: "calendarDate", TYPE: "DP", RW: "R", DP: "DATE"},
    "0x5016": {NAME: "calendarYear", TYPE: "DP", RW: "R", DP: "U16"},
    "0x5017": {NAME: "roomSetpoint2", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5018": {NAME: "roomTemperature", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5019": {NAME: "boilerFlowWaterTemperature", TYPE: "DP", RW: "R", DP: "F88"},
    "0x501A": {NAME: "domesticHotWaterTemperature", TYPE: "DP", RW: "R", DP: "F88"},
    "0x501B": {NAME: "outsideTemperature", TYPE: "DP", RW: "R", DP: "F88"},
    "0x501C": {NAME: "returnWaterTemperature", TYPE: "DP", RW: "R", DP: "F88"},
    "0x501D": {NAME: "solarStorageTemperature", TYPE: "DP", RW: "R", DP: "F88"},
    "0x501E": {NAME: "solarCollectorTemperature", TYPE: "DP", RW: "R", DP: "F88"},
    "0x501F": {NAME: "flowWaterTemperature2", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5020": {NAME: "domesticHotWaterTemperature2", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5021": {NAME: "boilerExhaustTemperature", TYPE: "DP", RW: "R", DP: "S16"},
    "0x5030": {NAME: "domesticHotWaterSetpointBounds", TYPE: "DP", RW: "R", DP: "S8_S8", HB: "upperBound",
        LB: "lowerBound"},
    "0x5031": {NAME: "maximumCentralHeatingSetpointBounds", TYPE: "DP", RW: "R", DP: "S8_S8", HB: "upperBound",
        LB: "lowerBound"},
    "0x5032": {NAME: "heatCurveRatioBounds", TYPE: "DP", RW: "R", DP: "S8_S8", HB: "upperBound", LB: "lowerBound"},
    "0x5038": {NAME: "domesticHotWaterSetpoint", TYPE: "DP", RW: "R", DP: "F88"},
    "0x5039": {NAME: "maximumCentralHeatingSetpoint", TYPE: "DP", RW: "R", DP: "F88"},
    "0x503A": {NAME: "heatCurveRatio", TYPE: "DP", RW: "R", DP: "F88"},
    // Data-ID 100: reserved high byte, flags in the low byte (OpenTherm 2.2 Data-ID 100 definition)
    "0x5064": {NAME: "remoteOverrideFunction", TYPE: "DP", RW: "R", DP: "U8_FLAGS", HB: "reserved",
        LB: "remoteOverrideFlags", LB_FLAGS: REMOTE_OVERRIDE_FLAGS},
    "0x5073": {NAME: "oemDiagnosticCode", TYPE: "DP", RW: "R", DP: "U16"},
    "0x5074": {NAME: "burnerStarts", TYPE: "DP", RW: "R", DP: "U16"},
    "0x5075": {NAME: "centralHeatingPumpStarts", TYPE: "DP", RW: "R", DP: "U16"},
    "0x5076": {NAME: "domesticHotWaterPumpStarts", TYPE: "DP", RW: "R", DP: "U16"},
    "0x5077": {NAME: "domesticHotWaterBurnerStarts", TYPE: "DP", RW: "R", DP: "U16"},
    "0x5078": {NAME: "burnerOperationHours", TYPE: "DP", RW: "R", DP: "U16"},
    "0x5079": {NAME: "centralHeatingPumpOperationHours", TYPE: "DP", RW: "R", DP: "U16"},
    "0x507A": {NAME: "domesticHotWaterPumpOperationHours", TYPE: "DP", RW: "R", DP: "U16"},
    "0x507B": {NAME: "domesticHotWaterBurnerOperationHours", TYPE: "DP", RW: "R", DP: "U16"},
    "0x507C": {NAME: "masterOpenThermVersion", TYPE: "DP", RW: "R", DP: "F88"},
    "0x507D": {NAME: "slaveOpenThermVersion", TYPE: "DP", RW: "R", DP: "F88"},
    "0x507E": {NAME: "masterProductVersion", TYPE: "DP", RW: "R", DP: "U8_U8", HB: "productType",
        LB: "productVersion"},
    "0x507F": {NAME: "slaveProductVersion", TYPE: "DP", RW: "R", DP: "U8_U8", HB: "productType",
        LB: "productVersion"}
};

var HEX_DIGITS = "0123456789ABCDEF";

var TYPE_SIZES = {U8: 1, U16: 2, U24: 3, U32: 4, I8: 1, I16: 2, I32: 4, F32: 4, F64: 8, VER: 2, VER3: 3, ENUM: 1,
    DP: 3};

// Register name -> "0xABCD" key ({device: ..., circuit: ...}), for the encoder only. registerKeys() builds it on first use:
// ChirpStack v3 parses and runs the whole codec for every uplink within a 100 ms limit, so
// uplinks skip this work. It only caches the constant REGISTERS table.
var REGISTER_KEYS = null;

// Periodic uplink configuration fields (downlink on fPorts 1-10).
var PERIODIC = {
    CHANNEL: 0xFF,
    INTERVAL: 0x14,
    MODE: 0x15,
    STATUS: 0x16,
    REGISTERS: 0x17
};

var READING = {
    CHANNEL: 0xFF,
    TYPE: 0xCC
};

// fPort used by encodeDownlink() when the command has none.
var COMMAND_FPORTS = {
    Config: FPORT.GENERIC,
    Reading: FPORT.READING
};

/************************************************************************************************************/
/* Uplink decoding                                                                                          */
/************************************************************************************************************/

function decodePayload(fPort, bytes) {
    var result = {data: {}, errors: [], warnings: []};
    if (fPort === FPORT.MAC) {
        result.data.mac = MESSAGES.MAC;
        result.data.fPort = fPort;
    } else if (fPort >= FPORT.FUOTA_MIN && fPort <= FPORT.FUOTA_MAX) {
        result.data.info = MESSAGES.FUOTA;
    } else if (fPort === FPORT.FMP) {
        decodeFmpAnswers(bytes, result);
        result.data.info = MESSAGES.FMP;
    } else if (bytes.length === 1 && (bytes[0] === 0 || bytes[0] === 1)) {
        // One byte status reply to a downlink, on the fPort of the command.
        if (bytes[0] === 0) {
            result.data.info = MESSAGES.DOWNLINK_SUCCESS;
        } else {
            addWarning(result, MESSAGES.DOWNLINK_FAILURE);
        }
    } else if ((fPort >= FPORT.PERIODIC_MIN && fPort <= FPORT.PERIODIC_MAX) || fPort === FPORT.ALARM ||
            fPort === FPORT.GENERIC || fPort === FPORT.READING) {
        decodeRecords(bytes, 0, result);
    } else {
        result.data.fPort = fPort;
        addError(result, MESSAGES.FPORT_INCORRECT);
    }
    for (var key in CODEC_INFO) {
        if (has(CODEC_INFO, key) && !has(result.data, key)) {
            result.data[key] = CODEC_INFO[key];
        }
    }
    return result;
}

/* <addr16><value> records until the end of the payload. */
function decodeRecords(bytes, index, result) {
    while (index < bytes.length) {
        var key = registerKey(bytes, index);
        if (key === null) {
            addError(result, "Incomplete register address at index " + index);
            return;
        }
        var reg = registerAt(key);
        if (reg === null) {
            addError(result, "Unknown register " + key + " at index " + index);
            return;
        }
        if (reg.TYPE === "DP" && index + 2 < bytes.length && !has(DATA_POINT_STATUS, bytes[index + 2])) {
            addError(result, "Invalid Data-ID status 0x" + byteToHex(bytes[index + 2]) + " for register " + key +
                " at index " + index);
            return;
        }
        var decoded = decodeValue(bytes, index + 2, reg);
        if (decoded === null) {
            addError(result, "Payload too short for register " + key + " at index " + index);
            return;
        }
        var target = result.data;
        if (reg.CHANNEL) {
            if (!has(result.data, reg.CHANNEL)) {
                result.data[reg.CHANNEL] = {};
            }
            target = result.data[reg.CHANNEL];
        }
        target[reg.NAME] = decoded.value;
        index = index + 2 + decoded.size;
    }
}

/* LoRa Alliance FUOTA firmware management (FMP) answers, little endian. */
function decodeFmpAnswers(bytes, result) {
    var index = 0;
    while (index < bytes.length) {
        var cid = bytes[index];
        index = index + 1;
        if (cid === 0 && index + 2 <= bytes.length) {
            result.data.fmpPackageVersionAns = {id: bytes[index], version: bytes[index + 1]};
            index = index + 2;
        } else if (cid === 1 && index + 8 <= bytes.length) {
            result.data.fmpDevVersionAns = {
                firmware: fmpVersion(bytes, index),
                hardware: fmpVersion(bytes, index + 4)
            };
            index = index + 8;
        } else if (cid === 2 && index + 4 <= bytes.length) {
            result.data.fmpDevRebootTimeAns = readUintLE(bytes, index, 4);
            index = index + 4;
        } else if (cid === 3 && index + 3 <= bytes.length) {
            result.data.fmpDevRebootCountdownAns = readUintLE(bytes, index, 3);
            index = index + 3;
        } else if (cid === 4 && index + 1 <= bytes.length) {
            var status = bytes[index];
            var answer = {};
            index = index + 1;
            if (status === 3 && index + 4 <= bytes.length) {
                answer = fmpVersion(bytes, index);
                index = index + 4;
            }
            answer.status = enumLabel({0: "NO_FIRMWARE_UPGRADE_IMAGE", 1: "FIRMWARE_UPGRADE_IMAGE_INVALID",
                2: "FIRMWARE_UPGRADE_IMAGE_MISMATCH", 3: "FIRMWARE_UPGRADE_IMAGE_VALID"}, status);
            result.data.fmpDevUpgradeImageAns = answer;
        } else if (cid === 5 && index + 1 <= bytes.length) {
            result.data.fmpDevDeleteImageAns = {
                status: bytes[index],
                meaning: bytes[index] === 0 ? "DELETE_IMAGE_SUCCESS" : "DELETE_IMAGE_FAILED"
            };
            index = index + 1;
        } else {
            return;
        }
    }
}

/* major << 24 | minor << 16 | revision, little endian on air */
function fmpVersion(bytes, index) {
    var answer = {
        major: bytes[index + 3],
        minor: bytes[index + 2],
        revision: readUintLE(bytes, index, 2)
    };
    answer.version = "v" + answer.major + "." + answer.minor + "." + answer.revision;
    return answer;
}

/* @returns {value, size} or null when the payload is too short */
function decodeValue(bytes, index, reg) {
    var size = valueSize(bytes, index, reg);
    if (size < 0 || index + size > bytes.length) {
        return null;
    }
    var value;
    switch (reg.TYPE) {
    case "U8":
    case "U16":
    case "U24":
    case "U32":
        value = scale(readUint(bytes, index, size), reg);
        break;
    case "I8":
    case "I16":
    case "I32":
        if (reg.NO_DATA && readUint(bytes, index, size) === NO_DATA) {
            value = null;
        } else {
            value = scale(readInt(bytes, index, size), reg);
        }
        break;
    case "F32":
        value = scaleFloat(readFloat32(bytes, index), reg, 3);
        break;
    case "F64":
        value = scaleFloat(readFloat64(bytes, index), reg, 6);
        break;
    case "STR":
        value = readString(bytes, index + 1, bytes[index]);
        break;
    case "VER":
        value = "v" + bytes[index] + "." + bytes[index + 1];
        break;
    case "VER3":
        value = "v" + bytes[index] + "." + bytes[index + 1] + "." + bytes[index + 2];
        break;
    case "ENUM":
        value = enumLabel(reg.VALUES, bytes[index]);
        break;
    case "FLAGS":
        value = decodeFlags(readUint(bytes, index, size), reg.FLAGS);
        break;
    case "HEX":
        value = readHex(bytes, index, size);
        break;
    case "STRUCT":
        value = reg.DECODE(bytes, index);
        break;
    case "DP":
        value = decodeDataPoint(bytes, index, reg);
        break;
    default:
        return null;
    }
    return {value: value, size: size};
}

function valueSize(bytes, index, reg) {
    if (reg.TYPE === "STR") {
        return index < bytes.length ? 1 + bytes[index] : -1;
    }
    if (reg.SIZE_OF) {
        return reg.SIZE_OF(bytes, index);
    }
    if (reg.TYPE === "FLAGS" || reg.TYPE === "HEX" || reg.TYPE === "STRUCT") {
        return reg.SIZE;
    }
    return has(TYPE_SIZES, reg.TYPE) ? TYPE_SIZES[reg.TYPE] : -1;
}

function decodeFlags(value, flags) {
    var decoded = {};
    for (var i = 0; i < flags.length; i = i + 1) {
        var bit = Math.floor(value / Math.pow(2, flags[i].BIT)) % 2;
        decoded[flags[i].NAME] = flags[i].VALUES[bit];
    }
    return decoded;
}

/*
 * OpenTherm Data-ID: status byte, then the two data bytes (0000 when unavailable).
 * @returns {status, value}, value null when the Data-ID is unavailable
 */
function decodeDataPoint(bytes, index, reg) {
    var status = bytes[index];
    var point = {status: DATA_POINT_STATUS[status], value: null};
    if (status !== DATA_POINT.UNAVAILABLE) {
        point.value = decodeDataPointValue(bytes[index + 1], bytes[index + 2], reg);
    }
    return point;
}

function decodeDataPointValue(high, low, reg) {
    var value = {};
    switch (reg.DP) {
    case "F88":
        // f8.8: two's complement, 1/256 degC (or %, bar, l/min) resolution
        return round(signedByte(high) + low / 256, 2);
    case "U16":
        return high * 256 + low;
    case "S16":
        return signedByte(high) * 256 + low;
    case "U8_HB":
        return high;
    case "U8_U8":
        value[reg.HB] = high;
        value[reg.LB] = low;
        return value;
    case "S8_S8":
        value[reg.HB] = signedByte(high);
        value[reg.LB] = signedByte(low);
        return value;
    case "U8_FLAGS":
        value[reg.HB] = high;
        value[reg.LB] = decodeFlags(low, reg.LB_FLAGS);
        return value;
    case "FLAGS_FLAGS":
        value[reg.HB] = decodeFlags(high, reg.HB_FLAGS);
        value[reg.LB] = decodeFlags(low, reg.LB_FLAGS);
        return value;
    case "FLAGS_U8":
        value[reg.HB] = decodeFlags(high, reg.HB_FLAGS);
        value[reg.LB] = low;
        return value;
    case "DAY_TIME":
        // day of week in bits 7-5, hours in bits 4-0 of the high byte, minutes in the low byte
        return {dayOfWeek: enumLabel(DAYS_OF_WEEK, Math.floor(high / 32)), hours: high % 32, minutes: low};
    case "DATE":
        return {month: high, dayOfMonth: low};
    case "COMMAND":
        // response code 128 to 255: command completed, 0 to 127: command failed
        return {command: enumLabel(REMOTE_COMMANDS, high), response: low >= 128 ? "COMPLETED" : "FAILED",
            responseCode: low};
    default:
        return byteToHex(high) + byteToHex(low);
    }
}

function signedByte(value) {
    return value >= 128 ? value - 256 : value;
}

/*
 * Register of an address: the device-wide entry, or for an address 0xGCNN of circuit C (1 or 2) a copy of
 * the circuit entry 0xG0NN (or of a Data-ID without a name) with CHANNEL, the key of its circuit object.
 * @returns the register, or null for an unknown address
 */
function registerAt(key) {
    if (has(REGISTERS, key)) {
        return REGISTERS[key];
    }
    var address = parseInt(key, 16);
    var circuit = Math.floor(address / 256) % 16;
    if (circuit < CIRCUIT.FIRST || circuit > CIRCUIT.LAST) {
        return null;
    }
    var circuitKey = addressKey(address - circuit * 256);
    var entry;
    if (has(CIRCUIT_REGISTERS, circuitKey)) {
        entry = CIRCUIT_REGISTERS[circuitKey];
    } else if (address - circuit * 256 >= DATA_POINT.FIRST && address - circuit * 256 <= DATA_POINT.LAST) {
        entry = {NAME: DATA_POINT.NAME_PREFIX + (address - circuit * 256 - DATA_POINT.FIRST), TYPE: "DP", RW: "R",
            DP: "RAW"};
    } else {
        return null;
    }
    var reg = {CHANNEL: CIRCUIT.PREFIX + circuit};
    for (var field in entry) {
        if (has(entry, field)) {
            reg[field] = entry[field];
        }
    }
    return reg;
}

function enumLabel(values, raw) {
    return has(values, raw) ? values[raw] : "UNKNOWN (" + raw + ")";
}

function scale(raw, reg) {
    if (reg.RESOLUTION) {
        return round(raw * reg.RESOLUTION, reg.DECIMALS === undefined ? 3 : reg.DECIMALS);
    }
    return raw;
}

/* NaN and infinities (read errors) decode as null. */
function scaleFloat(raw, reg, defaultDecimals) {
    if (raw === null) {
        return null;
    }
    if (reg.RESOLUTION) {
        raw = raw * reg.RESOLUTION;
    }
    return round(raw, reg.DECIMALS === undefined ? defaultDecimals : reg.DECIMALS);
}

function round(value, decimals) {
    return parseFloat(value.toFixed(decimals));
}

/************************************************************************************************************/
/* Byte helpers (no DataView, typed arrays or 32-bit shifts on values above 2^31)                          */
/************************************************************************************************************/

function registerKey(bytes, index) {
    if (index + 2 > bytes.length) {
        return null;
    }
    return "0x" + byteToHex(bytes[index]) + byteToHex(bytes[index + 1]);
}

/* "0xABCD" key of a 16-bit address */
function addressKey(address) {
    return "0x" + byteToHex(Math.floor(address / 256)) + byteToHex(address % 256);
}

function byteToHex(value) {
    var hex = value.toString(16).toUpperCase();
    return hex.length === 1 ? "0" + hex : hex;
}

function readUint(bytes, index, size) {
    var value = 0;
    for (var i = 0; i < size; i = i + 1) {
        value = value * 256 + bytes[index + i];
    }
    return value;
}

function readUintLE(bytes, index, size) {
    var value = 0;
    for (var i = size - 1; i >= 0; i = i - 1) {
        value = value * 256 + bytes[index + i];
    }
    return value;
}

function readInt(bytes, index, size) {
    var value = readUint(bytes, index, size);
    var range = Math.pow(2, 8 * size);
    return value >= range / 2 ? value - range : value;
}

function readHex(bytes, index, size) {
    var text = "";
    for (var i = 0; i < size; i = i + 1) {
        text = text + byteToHex(bytes[index + i]);
    }
    return text;
}

function readString(bytes, index, length) {
    var text = "";
    for (var i = 0; i < length; i = i + 1) {
        text = text + String.fromCharCode(bytes[index + i]);
    }
    return text;
}

/* IEEE 754 single precision, big endian. */
function readFloat32(bytes, index) {
    var bits = readUint(bytes, index, 4);
    var sign = bits >= 0x80000000 ? -1 : 1;
    var exponent = Math.floor(bits / 0x800000) % 0x100;
    var mantissa = bits % 0x800000;
    if (exponent === 0xFF) {
        return null;
    }
    if (exponent === 0) {
        return sign * mantissa * Math.pow(2, -149);
    }
    return sign * (1 + mantissa / 0x800000) * Math.pow(2, exponent - 127);
}

/* IEEE 754 double precision, big endian. */
function readFloat64(bytes, index) {
    var high = readUint(bytes, index, 4);
    var low = readUint(bytes, index + 4, 4);
    var sign = high >= 0x80000000 ? -1 : 1;
    var exponent = Math.floor(high / 0x100000) % 0x800;
    var mantissa = (high % 0x100000) * 0x100000000 + low;
    if (exponent === 0x7FF) {
        return null;
    }
    if (exponent === 0) {
        return sign * mantissa * Math.pow(2, -1074);
    }
    return sign * (1 + mantissa / Math.pow(2, 52)) * Math.pow(2, exponent - 1023);
}

function writeUint(out, value, size) {
    for (var i = size - 1; i >= 0; i = i - 1) {
        out.push(Math.floor(value / Math.pow(2, 8 * i)) % 256);
    }
}

/************************************************************************************************************/
/* Downlink encoding                                                                                        */
/************************************************************************************************************/

/*
 * Commands (see IQ-BC.txt for examples). A circuit register is named channel1.<name> (OTC1) or
 * channel2.<name> (OTC2), a device-wide register by its name:
 *   {"fPort": 50, "Type": "Config", "Config": [{"Param": "channel1.controlStrategy", "Value": 3}]}
 *       (an input takes null as its Value to clear it)
 *   {"fPort": 100, "Type": "Reading", "Reading": ["adr", "channel2.boilerFlowWaterTemperature"]}
 *   {"fPort": 1-10, "Type": "Periodic", "Periodic": {"UplinkInterval": 15, "Mode": 0, "Status": 1,
 *       "Registers": ["channel1.roomTemperature"]}}      (any subset of the four fields)
 */
function encodeCommand(fPort, command) {
    var result = {bytes: [], fPort: fPort, errors: [], warnings: []};
    if (!command || typeof command !== "object" || !has(command, "Type")) {
        addError(result, MESSAGES.CMD_INVALID + ": please add Type to the command");
    } else if (command.Type === "Config") {
        if (fPort !== FPORT.GENERIC) {
            addError(result, MESSAGES.CMD_FPORT_INVALID);
        } else {
            encodeConfig(command.Config, result);
        }
    } else if (command.Type === "Reading") {
        if (fPort !== FPORT.READING) {
            addError(result, MESSAGES.CMD_FPORT_INVALID);
        } else {
            encodeReading(command.Reading, result);
        }
    } else if (command.Type === "Periodic") {
        if (fPort < FPORT.PERIODIC_MIN || fPort > FPORT.PERIODIC_MAX) {
            addError(result, MESSAGES.CMD_FPORT_INVALID);
        } else {
            encodePeriodic(command.Periodic, result);
        }
    } else {
        addError(result, MESSAGES.CMD_INVALID + ": please check " + command.Type + " in the command");
    }
    if (result.errors.length === 0 && result.bytes.length > LIMITS.DOWNLINK_SIZE) {
        addError(result, MESSAGES.CMD_TOO_LONG + ": " + result.bytes.length + " bytes, the device accepts at most " +
            LIMITS.DOWNLINK_SIZE);
    }
    if (result.errors.length > 0) {
        result.bytes = [];
    }
    return result;
}

function encodeConfig(list, result) {
    if (!isArray(list) || list.length < 1 || list.length > LIMITS.COMMAND_REGISTERS) {
        addError(result, MESSAGES.CMD_REGISTER_NUMBER_INVALID + ": please check Config in the command");
        return;
    }
    for (var i = 0; i < list.length; i = i + 1) {
        var item = list[i];
        if (!item || typeof item !== "object" || !has(item, "Param") || !has(item, "Value")) {
            addError(result, MESSAGES.CMD_INVALID + ": please add Param and Value to each object in the Config array");
            return;
        }
        var key = lookupRegister(item.Param, "W", result);
        if (key === null) {
            return;
        }
        var value = encodeValue(registerAt(key), item.Value);
        if (value === null) {
            addError(result, MESSAGES.CMD_DATA_INVALID + ": please check " + item.Param + " in the command");
            return;
        }
        writeUint(result.bytes, parseInt(key, 16), 2);
        for (var j = 0; j < value.length; j = j + 1) {
            result.bytes.push(value[j]);
        }
    }
}

function encodeReading(list, result) {
    if (!isArray(list) || list.length < 1 || list.length > LIMITS.COMMAND_REGISTERS) {
        addError(result, MESSAGES.CMD_REGISTER_NUMBER_INVALID + ": please check Reading in the command");
        return;
    }
    result.bytes.push(READING.CHANNEL);
    result.bytes.push(READING.TYPE);
    for (var i = 0; i < list.length; i = i + 1) {
        var key = lookupRegister(list[i], "R", result);
        if (key === null) {
            return;
        }
        writeUint(result.bytes, parseInt(key, 16), 2);
    }
}

function encodePeriodic(config, result) {
    if (!config || typeof config !== "object") {
        addError(result, MESSAGES.CMD_INVALID + ": please add Periodic object to the command");
        return;
    }
    var fields = 0;
    if (has(config, "UplinkInterval")) {
        // Minutes; the firmware rejects 0.
        if (!isInterval(config.UplinkInterval)) {
            addError(result, MESSAGES.CMD_DATA_INVALID + ": please check UplinkInterval in the command");
            return;
        }
        result.bytes.push(PERIODIC.CHANNEL, PERIODIC.INTERVAL);
        writeUint(result.bytes, config.UplinkInterval, 2);
        fields = fields + 1;
    }
    if (has(config, "Mode")) {
        if (config.Mode !== 0 && config.Mode !== 1) {
            addError(result, MESSAGES.CMD_DATA_INVALID + ": please check Mode in the command");
            return;
        }
        result.bytes.push(PERIODIC.CHANNEL, PERIODIC.MODE, config.Mode);
        fields = fields + 1;
    }
    if (has(config, "Status")) {
        if (config.Status !== 0 && config.Status !== 1) {
            addError(result, MESSAGES.CMD_DATA_INVALID + ": please check Status in the command");
            return;
        }
        result.bytes.push(PERIODIC.CHANNEL, PERIODIC.STATUS, config.Status);
        fields = fields + 1;
    }
    if (has(config, "Registers")) {
        var list = config.Registers;
        if (!isArray(list) || list.length < 1 || list.length > LIMITS.COMMAND_REGISTERS) {
            addError(result, MESSAGES.CMD_REGISTER_NUMBER_INVALID + ": please check Registers in the command");
            return;
        }
        result.bytes.push(PERIODIC.CHANNEL, PERIODIC.REGISTERS, list.length * 2);
        for (var i = 0; i < list.length; i = i + 1) {
            var key = lookupRegister(list[i], "R", result);
            if (key === null) {
                return;
            }
            writeUint(result.bytes, parseInt(key, 16), 2);
        }
        fields = fields + 1;
    }
    if (fields === 0) {
        addError(result, MESSAGES.CMD_INVALID + ": please add UplinkInterval, Mode, Status or Registers");
    }
}

/* Interval in minutes: 1 to 65535. */
function isInterval(value) {
    return isInteger(value) && value >= 1 && value <= 0xFFFF;
}

/* Any OpenTherm Data-ID as dataId<Data-ID> (dataId0 to dataId127). @returns the circuit register key or null */
function dataPointKey(name) {
    if (typeof name !== "string" || name.substring(0, DATA_POINT.NAME_PREFIX.length) !== DATA_POINT.NAME_PREFIX) {
        return null;
    }
    var digits = name.substring(DATA_POINT.NAME_PREFIX.length);
    if (digits.length < 1 || digits.length > 3 || (digits.length > 1 && digits.charAt(0) === "0")) {
        return null;
    }
    for (var i = 0; i < digits.length; i = i + 1) {
        if (HEX_DIGITS.indexOf(digits.charAt(i)) < 0 || HEX_DIGITS.indexOf(digits.charAt(i)) > 9) {
            return null;
        }
    }
    var id = parseInt(digits, 10);
    if (id > DATA_POINT.LAST - DATA_POINT.FIRST) {
        return null;
    }
    return addressKey(DATA_POINT.FIRST + id);
}

/* Register key of a command name: a device-wide name, or channel<C>.<name> of circuit C. @returns the key or null */
function commandKey(name) {
    var keys = registerKeys();
    if (typeof name !== "string") {
        return null;
    }
    if (has(keys.device, name)) {
        return keys.device[name];
    }
    var separator = name.indexOf(CIRCUIT.SEPARATOR);
    if (separator !== CIRCUIT.PREFIX.length + 1 || name.substring(0, CIRCUIT.PREFIX.length) !== CIRCUIT.PREFIX) {
        return null;
    }
    var circuit = HEX_DIGITS.indexOf(name.charAt(CIRCUIT.PREFIX.length));
    if (circuit < CIRCUIT.FIRST || circuit > CIRCUIT.LAST) {
        return null;
    }
    var field = name.substring(separator + 1);
    var key = has(keys.circuit, field) ? keys.circuit[field] : dataPointKey(field);
    return key === null ? null : addressKey(parseInt(key, 16) + circuit * 256);
}

/* @returns the register key, or null after adding an error */
function lookupRegister(name, access, result) {
    var key = commandKey(name);
    if (key === null) {
        addError(result, MESSAGES.CMD_REGISTER_NOT_FOUND + ": please check " + name + " in the command");
        return null;
    }
    if (registerAt(key).RW.indexOf(access) < 0) {
        addError(result, (access === "W" ? MESSAGES.CMD_REGISTER_NOT_WRITABLE : MESSAGES.CMD_REGISTER_NOT_READABLE) +
            ": please check " + name + " in the command");
        return null;
    }
    return key;
}

/* @returns the value bytes, or null when the value is not acceptable */
function encodeValue(reg, value) {
    var out = [];
    if (reg.TYPE === "STR") {
        var maxLength = reg.MAX === undefined ? LIMITS.STRING_LENGTH : reg.MAX;
        if (typeof value !== "string" || value.length > maxLength) {
            return null;
        }
        out.push(value.length);
        for (var i = 0; i < value.length; i = i + 1) {
            if (value.charCodeAt(i) > 0x7F) {
                return null; // ASCII only
            }
            out.push(value.charCodeAt(i));
        }
        return out;
    }
    if (reg.TYPE === "HEX") {
        return parseHex(value, reg.SIZE);
    }
    if (reg.TYPE === "ENUM") {
        var raw = enumValue(reg.VALUES, value);
        if (raw === null || (reg.MIN !== undefined && raw < reg.MIN) || (reg.MAX !== undefined && raw > reg.MAX)) {
            return null;
        }
        out.push(raw);
        return out;
    }
    if (!has(TYPE_SIZES, reg.TYPE) || (reg.TYPE.charAt(0) !== "U" && reg.TYPE.charAt(0) !== "I")) {
        return null; // F32, F64, VER, VER3, FLAGS and STRUCT registers are not writable here
    }
    if (reg.NO_DATA && value === null) {
        writeUint(out, NO_DATA, TYPE_SIZES[reg.TYPE]);
        return out; // no data: clears the input
    }
    if (typeof value !== "number" || !isFinite(value) ||
            (reg.MIN !== undefined && value < reg.MIN) || (reg.MAX !== undefined && value > reg.MAX) ||
            (reg.ALLOWED !== undefined && !contains(reg.ALLOWED, value))) {
        return null;
    }
    var size = TYPE_SIZES[reg.TYPE];
    var number = reg.RESOLUTION ? Math.round(value / reg.RESOLUTION) : value;
    var range = Math.pow(2, 8 * size);
    var signed = reg.TYPE.charAt(0) === "I";
    if (!isInteger(number) || number < (signed ? -range / 2 : 0) || number > (signed ? range / 2 - 1 : range - 1)) {
        return null;
    }
    if (reg.STEP !== undefined && number % Math.round(reg.STEP / (reg.RESOLUTION ? reg.RESOLUTION : 1)) !== 0) {
        return null; // not a multiple of the step
    }
    if (reg.NO_DATA && (number < 0 ? number + range : number) === NO_DATA) {
        return null; // the raw value 0x8000 is "no value": write null instead
    }
    writeUint(out, number < 0 ? number + range : number, size);
    return out;
}

/* HEX writes: exactly 2 * size hexadecimal digits, upper or lower case. @returns the bytes or null */
function parseHex(value, size) {
    if (typeof value !== "string" || value.length !== 2 * size) {
        return null;
    }
    var out = [];
    for (var i = 0; i < value.length; i = i + 2) {
        var high = HEX_DIGITS.indexOf(value.charAt(i).toUpperCase());
        var low = HEX_DIGITS.indexOf(value.charAt(i + 1).toUpperCase());
        if (high < 0 || low < 0) {
            return null;
        }
        out.push(high * 16 + low);
    }
    return out;
}

/* ENUM writes accept the raw value (1) or its label ("ENABLED"). */
function enumValue(values, value) {
    if (typeof value === "number" && has(values, value)) {
        return value;
    }
    for (var raw in values) {
        if (has(values, raw) && values[raw] === value) {
            return parseInt(raw, 10);
        }
    }
    return null;
}

/************************************************************************************************************/
/* Shared helpers                                                                                           */
/************************************************************************************************************/

function registerKeys() {
    if (REGISTER_KEYS === null) {
        REGISTER_KEYS = {device: indexRegisterNames(REGISTERS), circuit: indexRegisterNames(CIRCUIT_REGISTERS)};
    }
    return REGISTER_KEYS;
}

function indexRegisterNames(registers) {
    var names = {};
    for (var key in registers) {
        if (has(registers, key)) {
            names[registers[key].NAME] = key;
        }
    }
    return names;
}

function contains(list, value) {
    for (var i = 0; i < list.length; i = i + 1) {
        if (list[i] === value) {
            return true;
        }
    }
    return false;
}

function has(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
}

// ChirpStack v3 (otto) passes the lists of the Encode() object as Go slices: they inherit
// Array.prototype, but Object.prototype.toString reports them as "[object GoArray]".
function isArray(value) {
    return Object.prototype.toString.call(value) === "[object Array]" || value instanceof Array;
}

function isInteger(value) {
    return typeof value === "number" && isFinite(value) && Math.floor(value) === value;
}

/* Errors mean "nothing decoded / nothing encoded": ChirpStack v4 drops an uplink whose errors array is not empty. */
function addError(result, message) {
    result.errors.push(message);
    if (result.data) {
        result.data.error = message;
    }
}

function addWarning(result, message) {
    result.warnings.push(message);
    if (result.data) {
        result.data.warning = message;
    }
}

/************************************************************************************************************/
/* Entry points                                                                                             */
/************************************************************************************************************/

// LoRa Alliance TS013: ChirpStack v4, TTN/TTI, LORIOT, ThingPark.
// input = {bytes: [..], fPort: n, recvTime: Date, variables: {..}}
function decodeUplink(input) {
    return decodePayload(input.fPort, input.bytes);
}

// input = {data: {fPort: n, Type: "...", ...}, variables: {..}}; without fPort, the command Type chooses it.
function encodeDownlink(input) {
    var command = input.data;
    var fPort = FPORT.GENERIC;
    if (command && command.fPort) {
        fPort = command.fPort;
    } else if (command && typeof command.Type === "string" && has(COMMAND_FPORTS, command.Type)) {
        fPort = COMMAND_FPORTS[command.Type];
    }
    return encodeCommand(fPort, command);
}

// ChirpStack v3 (otto): returns the decoded object.
function Decode(fPort, bytes, variables) {
    return decodePayload(fPort, bytes).data;
}

// ChirpStack v3 (otto): fPort is the downlink queue item's fPort; returns the byte array.
function Encode(fPort, obj, variables) {
    return encodeCommand(fPort, obj).bytes;
}
