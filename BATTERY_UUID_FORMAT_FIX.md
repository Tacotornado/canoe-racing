# Battery Service UUID Format Fix

## The Error
```
Invalid Service name: '0x3000'. It must be a valid UUID alias 
(e.g. 0x1234), UUID (lowercase hex characters e.g. 
'00001234-0000-1000-8000-00805f9b34fb'), or recognized standard name
```

## Root Cause
The Web Bluetooth API **does not accept** the short `0x3000` format directly.

It requires the **full 128-bit UUID format**.

## The Fix

### Before (❌ WRONG)
```javascript
batteryService: "0x3000",
battery: "0x3001",
```

### After (✅ CORRECT)
```javascript
batteryService: "00003000-0000-1000-8000-00805f9b34fb",
battery: "00003001-0000-1000-8000-00805f9b34fb",
```

## UUID Format Conversion

The Web Bluetooth API uses the **Bluetooth base UUID expansion**:

```
16-bit UUID → 128-bit UUID Format
   0x3000   → 00003000-0000-1000-8000-00805f9b34fb

Pattern: XXXX0000-0000-1000-8000-00805f9b34fb
         ^^^^^^ = Your 16-bit UUID
                       (00003000 for 0x3000)
```

### Standard Bluetooth UUID Suffix
All 16-bit UUIDs expand to:
```
{XXXX0000}-0000-1000-8000-00805f9b34fb
  ^^^^^^^^  ^^^^  ^^^^  ^^^^  ^^^^^^^^^^
  Your ID  Fixed Fixed Fixed  Standard BT suffix
```

Where:
- `XXXX0000` = Your 16-bit UUID (e.g., 3000 → 00003000)
- `0000` = Reserved field (always)
- `1000` = Bluetooth version (always)
- `8000` = Standard Bluetooth flag (always)
- `00805f9b34fb` = Bluetooth SIG namespace (always)

## Why This Matters

The Web Bluetooth API spec requires:
- ✅ Full 128-bit format: `00001234-0000-1000-8000-00805f9b34fb`
- ✅ Short format **only** for specific aliases (like `'heart_rate'`)
- ❌ Hexadecimal short format: `0x1234` (not supported in `requestDevice()`)

## Examples

```javascript
// CORRECT - Full 128-bit format
batteryService: "00003000-0000-1000-8000-00805f9b34fb",

// CORRECT - Standard Bluetooth alias
optionalServices: ["heart_rate", "battery_service"],

// WRONG - Short hex format (causes error)
batteryService: "0x3000",

// WRONG - Uppercase (must be lowercase)
batteryService: "00003000-0000-1000-8000-00805F9B34FB",
```

## The Updated Constants

```javascript
const DOT = {
  // Xsens custom services (128-bit format)
  configurationService: "15171000-4947-11e9-8646-d663bd873d93",
  configControl:       "15171002-4947-11e9-8646-d663bd873d93",
  deviceInfo:          "15171001-4947-11e9-8646-d663bd873d93",
  measurementService:  "15172000-4947-11e9-8646-d663bd873d93",
  control:             "15172001-4947-11e9-8646-d663bd873d93",
  mediumPayload:       "15172003-4947-11e9-8646-d663bd873d93",

  // Standard Bluetooth expanded to 128-bit
  batteryService: "00003000-0000-1000-8000-00805f9b34fb",  // ✅ FIXED
  battery:        "00003001-0000-1000-8000-00805f9b34fb",  // ✅ FIXED

  rateQuantitiesMode: 21,
};
```

## Status

✅ **Fixed**
✅ **Ready to test**

Try connecting again - the error should be gone!
