# SD2001 smoke detector - YOBIIQ B.V.

Codec for the SD2001 battery smoke detectors with LoRaWAN: SD2001, SD2001-RF (wireless interlink) and SD2001-TH (temperature and humidity). One codec covers the three products.

## Files

File | Content
---|---
[IQ-SD.js](IQ-SD.js) | Codec, version 1.0.0
[IQ-SD.txt](IQ-SD.txt) | Downlink examples
[IQ-SD.examples.json](IQ-SD.examples.json) | Payload examples: uplinks with their decoded output, downlinks with their bytes
`firmware/` | Signed firmware images for over-the-air updates

## Codec

- Version **1.0.0**, written for the SD2001 firmware **v1.0.0**. The codec version follows the firmware version.
- One codec for the three products: they run the same firmware and send the same payloads, and the `detectorModel` register (the model the smoke detector reports) tells them apart; `deviceModel` is the model of the LoRaWAN module, the same on the three. `ambientTemperature` and `ambientHumidity` are sent by every product whose smoke detector reports them.
- Entry points: `decodeUplink` and `encodeDownlink` (LoRa Alliance TS013-1.0.0) for The Things Stack, ChirpStack v4, LORIOT, ThingPark; `Decode` and `Encode` for ChirpStack v3.
- Written in ES3 syntax without ES5+ library calls, so it runs on every network server engine, including the ChirpStack v3 one.
- Every decoded uplink also carries the codec information: `codecVersion`, `genericModel`, `manufacturer`.
- The detector events decode as one object with one key per event E-01 to E-18, `TRUE` while the event is true, for example `{"baseConnected": "TRUE", "smokeDetected": "TRUE", ...}`.

The product is described on the [SD2001 product page](https://yobiiq.com/documentation/products/sd2001). Its Technical Reference Manual is not published yet.

### Uplinks

fPort | Content
---|---
0 | MAC commands (reported as such, no data)
1-10 | Periodic uplinks: timestamp and the configured registers (by default the events, the battery, the temperature and the humidity on fPort 1, once a day)
11 | Alarms: changes of the events, of the battery status and of the serial link to the smoke detector; the battery status is also sent once after each start, and the serial link alarm before a restart when the daily check of the link fails
50 | Device information sent after each join, answers to configuration commands
100 | Answers to register reads
200-202 | FUOTA session packages (reported as such, no data)
203 | Firmware Management Protocol answers (firmware version, image status)

A one byte answer (`00` or `01`) on the fPort of a downlink reports that the command succeeded or failed.

### Downlinks

fPort | `Type` | Content
---|---|---
1-10 | `Periodic` | Periodic uplink configuration of the fPort: interval, confirmed, enabled, registers
50 | `Config` | Register writes (remote test, remote silence, LoRaWAN settings and commands)
100 | `Reading` | Register reads, answered on fPort 100

[IQ-SD.txt](IQ-SD.txt) lists ready to use commands: the JSON object to pass to the encoder, with notes on the parameters.

[IQ-SD.examples.json](IQ-SD.examples.json) lists payload examples checked against the codec: each uplink (`payload`, also as `payloadHex` without spaces, ready to paste) with its decoded output, and each downlink command with the bytes it encodes to.

## Firmware OTA package

One firmware for the three products: every released version has one signed image, `IQ-SD2001_v<x.y.z>.bin`, for the SD2001, SD2001-RF and SD2001-TH smoke detectors, in the folder of that version.

```
firmware/
  v<x.y.z>/
    IQ-SD2001_v<x.y.z>.bin      signed firmware image for LoRaWAN FUOTA
    SHA256SUMS                  SHA-256 checksums of the image
    CHANGELOG.md                changes of this version
```

- Send the signed `.bin` image to the devices with the LoRa Alliance FUOTA packages, see [FUOTA deployment with ChirpStack](https://yobiiq.com/documentation/technical-guides/fuota-deployment-chirpstack). The device checks the signature of the image before it installs it.
- The same image updates the three products: their devices can share one multicast session.
- Check the images before sending them: `sha256sum -c SHA256SUMS` in the version folder.
- Use the codec of the same version as the firmware: after an update, update the codec in the network server too. One codec decodes every product.

Firmware | Codec | Image | Changes
---|---|---|---
v1.0.0 | 1.0.0 | Not published yet | -
