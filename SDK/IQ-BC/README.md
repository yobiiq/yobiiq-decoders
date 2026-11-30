# BC Boiler Controller (OpenTherm gateway) - YOBIIQ B.V.

Codec for the BC Boiler Controller (P1002004), the LoRaWAN OpenTherm gateway placed between room thermostats and boilers, with two OpenTherm circuits (OTC1 and OTC2). In passthrough mode a circuit passes the thermostat requests to its boiler and reports the OpenTherm Data-IDs; in controller mode it sends its own boiler setpoint: a fixed setpoint, the thermostat setpoint, a heating curve, a heating curve with room compensation or with a dewpoint floor, or an external heat demand.

## Files

File | Content
---|---
[IQ-BC.js](IQ-BC.js) | Codec, version 1.0.0
[IQ-BC.txt](IQ-BC.txt) | Downlink examples
[IQ-BC.examples.json](IQ-BC.examples.json) | Payload examples: uplinks with their decoded output, downlinks with their bytes

## Codec

- Version **1.0.0**, written for the BC firmware **v1.0.0**. The codec version follows the firmware version.
- Entry points: `decodeUplink` and `encodeDownlink` (LoRa Alliance TS013-1.0.0) for The Things Stack, ChirpStack v4, LORIOT, ThingPark; `Decode` and `Encode` for ChirpStack v3.
- Written in ES3 syntax without ES5+ library calls, so it runs on every network server engine, including the ChirpStack v3 one.
- Every decoded uplink also carries the codec information: `codecVersion`, `genericModel`, `productCode`, `manufacturer`.
- The registers of a circuit decode into the object `channel1` (OTC1) or `channel2` (OTC2), and commands name them `channel1.<name>` or `channel2.<name>`; the generic registers keep their names at the top level.
- The Modbus settings of the RS485 port are device-wide and also keep their names at the top level: `modbusMode` (0 Modbus server, the factory value; 1 to 247 the slave ID of a Modbus client, which stops the Modbus server in this firmware), `modbusBaudRate` (the baud rate itself: 1200, 2400, 4800, 9600, 19200, 38400, 57600 or 115200), `modbusParity` (`NONE`, `ODD`, `EVEN`), `modbusStopBits` (1 or 2) and `modbusAddress` (1 to 247). Factory: Modbus server, 19200 baud, no parity, 1 stop bit, address 100. The encoder refuses any other value.
- The OpenTherm Port Pairing is device-wide too: `openThermPortPairing` selects the thermostat port of each circuit, `STRAIGHT` (0, the factory value: OTC1 on Thermostat Port 1, OTC2 on Thermostat Port 2) or `CROSSED` (1: OTC1 on Thermostat Port 2, OTC2 on Thermostat Port 1). A circuit keeps its boiler port, registers, alarms and Data-IDs. The BC-OT1-GBS, with one circuit, does not have it.
- The LoRa Antenna Path is device-wide too: `loraAntennaPath` selects the antenna of the LoRa radio, `INTERNAL` (0, the firmware default: the internal antenna) or `EXTERNAL` (1: an external antenna on the SMA connector). The new antenna is used at once, without a device restart; `EXTERNAL` without an antenna on the SMA connector cuts the LoRaWAN link, write `INTERNAL` back over BLE or Modbus.
- Each OpenTherm Data-ID decodes as `{"status": ..., "value": ...}`: `REFRESHED` (updated within the uplink interval), `NOT_REFRESHED` or `UNAVAILABLE` (value `null`). Data-IDs follow OpenTherm 2.2; other Data-IDs decode as `dataId<Data-ID>`, the value in hexadecimal.
- An input, the heating curve value or the calculated setpoint without a value decodes as `null`; a `null` written to an input clears it.

This codec replaces the OTM codec of the firmware 1.x (IQ-OPENTHERM-LRW): the payload of the firmware 1.0.0 is not compatible with it.

No Technical Reference Manual is published for this device yet.

### Uplinks

fPort | Content
---|---
0 | MAC commands (reported as such, no data)
1-10 | Periodic uplinks: timestamp and the configured registers (factory: fPort 1 OTC1 boiler status, fPort 2 OTC1 temperatures and levels, fPorts 3 and 4 the same for OTC2)
11 | Alarms of both circuits: configuration, boiler and thermostat communication, boiler fault (with the application faults Data-ID), thermostat source warning
50 | Device information sent after each join, answers to configuration commands
100 | Answers to register reads
200-202 | FUOTA session packages (reported as such, no data)
203 | Firmware Management Protocol answers (firmware version, image status)

A one byte answer (`00` or `01`) on the fPort of a downlink reports that the command succeeded or failed.

### Downlinks

fPort | `Type` | Content
---|---|---
1-10 | `Periodic` | Periodic uplink configuration of the fPort: interval, confirmation, status, registers
50 | `Config` | Register writes (circuit settings, boiler reset, control strategy inputs, heating curve, OpenTherm Port Pairing, LoRa Antenna Path, Modbus settings, LoRaWAN settings and commands)
100 | `Reading` | Register reads, answered on fPort 100

[IQ-BC.txt](IQ-BC.txt) lists ready to use commands: the JSON object to pass to the encoder, with notes on the parameters.

[IQ-BC.examples.json](IQ-BC.examples.json) lists payload examples checked against the codec: each uplink (`payload`, also as `payloadHex` without spaces, ready to paste) with its decoded output, and each downlink command with the bytes it encodes to.

## Firmware OTA package

Each released firmware version has its own folder:

```
firmware/
  v<x.y.z>/
    IQ-BC_v<x.y.z>.bin    signed firmware image for LoRaWAN FUOTA
    SHA256SUMS             SHA-256 checksums of the images
    CHANGELOG.md           changes of this version
```

- Send the signed `.bin` image to the devices with the LoRa Alliance FUOTA packages, see [FUOTA deployment with ChirpStack](https://yobiiq.com/documentation/technical-guides/fuota-deployment-chirpstack). The device checks the signature of the image before it installs it.
- Check the images before sending them: `sha256sum -c SHA256SUMS` in the version folder.
- Use the codec of the same version as the firmware: after an update, update the codec in the network server too.

Firmware | Codec | Image | Changes
---|---|---|---
v1.0.0 | 1.0.0 | Not published yet | First firmware on the YOBIIQ SDK, new payload format
