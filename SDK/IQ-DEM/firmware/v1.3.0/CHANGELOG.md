# DEM firmware v1.3.0

Release date: 4 December 2026. Images: `IQ-DEM1_v1.3.0.bin`, `IQ-DEM2_v1.3.0.bin`,
`IQ-DEM4_v1.3.0.bin` (one per meter model, send each device the image of its own model). Codec:
IQ-DEM 1.3.0. The registers are described in the
[DEM1](https://yobiiq.com/documentation/technical-guides/dem1-technical-reference-manual),
[DEM2](https://yobiiq.com/documentation/technical-guides/dem2-technical-reference-manual) and
[DEM4](https://yobiiq.com/documentation/technical-guides/dem4-technical-reference-manual)
Technical Reference Manuals, the LoRaWAN and BLE behavior common to every device in the
[YOBIIQ LoRaWAN Stack](https://yobiiq.com/documentation/technical-guides/iq-lorawan-stack) guide.

## Action needed

- BLE: pair each phone or tool with the passkey of the device before reading or writing
  registers or updating the firmware over BLE. A phone that has not paired 60 seconds after it
  connected is disconnected. The device keeps the pairings of up to 3 phones.
- Update the payload codec to IQ-DEM 1.3.0, which decodes the new registers 0xFF70 to 0xFF74 and
  Meter Model (0xEE3F).

## Changes since v1.2.0

- Device Model (0xFF67) is the firmware variant of the LoRaWAN module (DEM1, DEM2 or DEM4); the
  model of the meter is in the new Meter Model (0xEE3F).
- New registers: SDK Version (0xFF70), HW Watchdog Status (0xFF71), Last Reset Cause (0xFF72),
  LoRa Radio Status (0xFF73) and SoC Part (0xFF74). A hardware watchdog restarts the device after
  a firmware fault or a stuck task.
- Overheat Threshold (0xB0EC) accepts 1 to 75 °C and Current Limit (0xB10A, 0xB20A) 1 to 20 A: 0
  is rejected, and a 0 saved by an earlier firmware is replaced by the default at the start. DEM4:
  CT Primary (0x5002) accepts 5 to 9999 A, the range of the meter.
- The overheat protection never trips, since the device has no temperature input: a threshold of
  1 to 25 °C switched digital output 2 OFF before.
- Writing 0 to Consumption Current User (0xB10C, 0xB20C) resets the counter of that output channel
  only. The counter is saved at least once an hour while it grows.
- Momentary Request ID (0xB211) written without Momentary Duration (0xB210) starts a momentary
  toggle of 5 seconds. An invalid week timer schedule no longer switches digital output 2.
- BLE starts once the meter has answered, at the latest 60 seconds after the start, so that the
  device advertises with the BLE address of the meter.
- Max demand logging: when the oldest logged value is more than 65535 minutes old, the time of the
  fPort 20 uplink moves back so that the age of every value fits.
- With a limit on the join attempts (0xFFA4), new rounds of join attempts start until a join
  succeeds. The LoRaWAN relay watchdog follows the same network loss rules: a later successful
  join releases digital output 2, and a device that has not joined since its last restart does not
  start the hold.
- A LoRa radio that does not answer no longer makes the device restart again and again: LoRaWAN
  stops until the next restart, the other functions keep running and LoRa Radio Status (0xFF73)
  reads 2.
- Fixes in the control of digital output 2, the meter settings sync (DO2 Multiplier 0x1028
  included), the alarm uplinks, the max demand logging, the periodic transmissions, the register
  sessions, and the link checks, time synchronization and join of the YOBIIQ LoRaWAN Stack. A
  command whose device settings cannot be saved is answered with an error and changes nothing.
