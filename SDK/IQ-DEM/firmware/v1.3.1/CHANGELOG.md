# DEM firmware v1.3.1

Release date: 14 December 2026. Images: `IQ-DEM1_v1.3.1.bin`, `IQ-DEM2_v1.3.1.bin`,
`IQ-DEM4_v1.3.1.bin` (one per meter model, send each device the image of its own model). Codec:
IQ-DEM 1.3.1. The registers are described in the
[DEM1](https://yobiiq.com/documentation/technical-guides/dem1-technical-reference-manual),
[DEM2](https://yobiiq.com/documentation/technical-guides/dem2-technical-reference-manual) and
[DEM4](https://yobiiq.com/documentation/technical-guides/dem4-technical-reference-manual)
Technical Reference Manuals, the LoRaWAN and BLE behavior common to every device in the
[YOBIIQ LoRaWAN Stack](https://yobiiq.com/documentation/technical-guides/iq-lorawan-stack) guide.

## Action needed

- Update the payload codec to IQ-DEM 1.3.1, which decodes and encodes the new LoRa Antenna Path
  (0x7000).
- Select the external antenna only on a device with an antenna on its SMA connector: without one,
  the device cannot reach the network. To recover, write 0 to LoRa Antenna Path (0x7000) over BLE.

## Changes since v1.3.0

- New LoRa Antenna Path (0x7000): 0 the internal antenna, the factory setting, or 1 an external
  antenna on the SMA connector; other values are refused. It is read and written over LoRaWAN and
  BLE, stored, applied at once without a restart, and applied again at power-up before the radio
  starts.
- Consumption Current User (0xB10C, 0xB20C) counts the import active energy of the meter from a
  saved baseline and is no longer saved every hour: a restart or a power cut loses nothing, and the
  energy used while the LoRaWAN module was off is counted. After the update from v1.3.0, the
  counter goes on from its saved value; the energy used until the first confirmed reading of the
  meter after the update is not counted.
- A meter answer that comes later than the Response Timeout (0x600A) is no longer taken as the
  answer to the next request, which then reported the value of another register: after a request
  the meter did not answer, the device now also waits the Execution Interval (0x6009).
- The update from v1.3.0 keeps every setting, and going back to v1.3.0, by a downgrade or after an
  update that is not confirmed, keeps them too.
