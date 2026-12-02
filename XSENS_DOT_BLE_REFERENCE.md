# Xsens DOT BLE Services - Complete Reference

## Services and Characteristics Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                     Xsens DOT BLE GATT Structure                     │
└─────────────────────────────────────────────────────────────────────┘

Configuration Service (15171000-4947-11e9-8646-d663bd873d93)
├─ Device Info (15171001-...)          Read device product code & firmware
└─ Device Control (15171002-...)       Write to identify/configure sensor
   └─ [0x01, 0x01, ...] → LED blinks!

Measurement Service (15172000-4947-11e9-8646-d663bd873d93)
├─ Control (15172001-...)              Read/Write measurement commands
│  └─ [0x01, 0x01, 0x15] → Start capture (mode 21)
│  └─ [0x01, 0x00, 0x15] → Stop capture
└─ Payload (15172003-...)              Notify with sensor data
   └─ 28 bytes: timestamp + 6 floats (acc_x, acc_y, acc_z, gyr_x, gyr_y, gyr_z)

Battery Service (0x3000)                              ← CUSTOM SERVICE!
└─ Battery Level (0x3001)              Read/Notify battery info
   └─ 2 bytes: [battery%, charging_status]
```

## Connection Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│                         Connection Sequence                          │
└─────────────────────────────────────────────────────────────────────┘

1. Browser Picker
   requestDevice({
     filters: [namePrefix: "Movella DOT", ...],
     optionalServices: [
       "15171000...",  // Configuration
       "15172000...",  // Measurement
       "0x3000"        // Battery ← REQUIRED for battery!
     ]
   })

2. User selects DOT Sensor

3. GATT Connect
   server.connect()

4. Get Services
   configuration = server.getPrimaryService("15171000...")
   measurement = server.getPrimaryService("15172000...")
   battery = server.getPrimaryService("0x3000")        ← Custom service

5. Get Characteristics
   configControl = configuration.getCharacteristic("15171002...")
   control = measurement.getCharacteristic("15172001...")
   payload = measurement.getCharacteristic("15172003...")
   batteryLevel = battery.getCharacteristic("0x3001")  ← Custom characteristic

6. Ready to Use
   ✓ Identify: configControl.write([0x01, 0x01, ...])
   ✓ Start: control.write([0x01, 0x01, 0x15])
   ✓ Battery: batteryLevel.read() → [72%, 0]
   ✓ Notify: payload.startNotifications() → streaming data
```

## Battery Service - Detailed

```
┌─────────────────────────────────────────────────────────────────────┐
│                    Battery Service Details                           │
└─────────────────────────────────────────────────────────────────────┘

Service UUID: 0x3000
Characteristic: 0x3001
Data: 2 bytes

Format:
┌──────────────┬──────────────────────┐
│ Byte 0       │ Byte 1               │
├──────────────┼──────────────────────┤
│ Battery %    │ Charging Status      │
│ 0-100        │ 0 = Not Charging     │
│              │ 1 = Charging         │
└──────────────┴──────────────────────┘

Example Values:
Fully charged, not charging:    [100, 0]
Halfway, charging:              [50, 1]
Low battery, not charging:      [15, 0]

Properties:
- Read: Yes (get current value)
- Notify: Yes (get updates when value changes)
- Write: No (read-only)
```

## Identify (Visit) Command - Detailed

```
┌─────────────────────────────────────────────────────────────────────┐
│                   Device Control Command Format                      │
└─────────────────────────────────────────────────────────────────────┘

Characteristic: 15171002-4947-11e9-8646-d663bd873d93
Data: 32 bytes (minimum)

Format:
┌──────────────┬──────────────┬────────┬────────┬─────┐
│ Byte 0       │ Byte 1       │ Byte 2 │ Byte 3 │ ... │
├──────────────┼──────────────┼────────┼────────┼─────┤
│ Visit Index  │ Enable Flag  │ Unused │ Unused │  0  │
│ (0x01)       │ (0x01)       │        │        │     │
└──────────────┴──────────────┴────────┴────────┴─────┘

For Identify:
byte[0] = 0x01  → Select the "visit/identify" field
byte[1] = 0x01  → Enable it (0x00 would disable)
byte[2:31] = 0  → Pad with zeros

Result: Sensor LED blinks to identify itself
```

## Standard vs Xsens DOT Battery Service

```
┌──────────────────────┬──────────────────────┬──────────────────────┐
│ Property             │ Standard BLE (180f)  │ Xsens DOT (0x3000)   │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Service UUID         │ 180f                 │ 0x3000               │
│ Characteristic UUID  │ 2a19                 │ 0x3001               │
│ Data Length          │ 1 byte               │ 2 bytes              │
│ Byte 0               │ Battery % (0-100)    │ Battery % (0-100)    │
│ Byte 1               │ N/A                  │ Charging Status      │
│ Read                 │ ✓                    │ ✓                    │
│ Notify               │ ✓                    │ ✓                    │
│ Write                │ N/A                  │ N/A                  │
└──────────────────────┴──────────────────────┴──────────────────────┘

❌ WRONG: Using 180f/2a19 (doesn't work for Xsens DOT)
✅ CORRECT: Using 0x3000/0x3001 (official Xsens DOT)
```

## Code Implementation Summary

```javascript
// Connection setup
const DOT = {
  batteryService: "0x3000",    // ✅ Correct Xsens UUID
  battery: "0x3001",           // ✅ Correct Xsens UUID
  configControl: "15171002-...", // ✅ For identify command
};

// Connect with battery service
navigator.bluetooth.requestDevice({
  optionalServices: [
    DOT.batteryService,  // ← REQUIRED
  ]
});

// Read battery
const batteryChar = battery.getCharacteristic(DOT.battery);
const data = await batteryChar.readValue();
const percent = data.getUint8(0);     // Byte 0
const charging = data.getUint8(1);    // Byte 1

// Identify sensor
const command = new Uint8Array(32);
command[0] = 0x01;  // Visit Index
command[1] = 0x01;  // Enable
await configControl.writeValue(command);
```

## Common Issues and Solutions

```
Issue: Battery shows "--"
└─ Check: Is "0x3000" in optionalServices? ✓
└─ Check: Console message "Battery service not available"?
└─ Solution: Some firmware versions don't expose battery service
└─ Impact: App works fine without it - not critical

Issue: Identify doesn't work
└─ Check: Using configControl characteristic? ✓
└─ Check: Command bytes correct [0x01, 0x01]? ✓
└─ Check: Console for error message
└─ Solution: Very rare - try reconnecting

Issue: Battery reads wrong value
└─ Likely: Reading only byte 0 (old code)
└─ Solution: Now reads both bytes correctly ✓

Issue: Sensor won't connect
└─ Check: Device is powered on and blinking?
└─ Check: Browser supports Web Bluetooth?
└─ Solution: Try official DOT app to verify sensor works
```

## Files and References

**Implementation:** `web/app.js`
**Working Reference:** `dragon-boat/webapp/lib/xsens-dot-ble.ts`
**Documentation:** Xsens DOT User Manual (Sections 3-4)

**Key Sections:**
- Section 3: Configuration Service & Device Control
- Section 4: Battery Service (Table 20-21)
- Figure 3: Best practice for battery services

---

**Status:** ✅ Fully implemented with correct Xsens DOT protocols
