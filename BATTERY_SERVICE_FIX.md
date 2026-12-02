# Battery Service Fix - Using Correct Xsens DOT UUIDs

## Problem
Battery percentage was showing as "--" because we were using **standard Bluetooth Battery Service UUIDs** instead of the **custom Xsens DOT Battery Service UUIDs**.

## Root Cause
The original implementation used:
- ❌ Standard Service UUID: `180f`
- ❌ Standard Characteristic UUID: `2a19`

But the **Xsens DOT uses custom UUIDs** (from official documentation):
- ✅ Custom Service UUID: `0x3000`
- ✅ Custom Characteristic UUID: `0x3001`

## Documentation Reference
From the Xsens DOT documentation (Section 4 - Battery Service):

```
Service: Battery Service
UUID: 0x3000
Characteristics:
  - Battery (UUID: 0x3001)
    Length: 2 bytes
    Properties: Read, Notify
    
Data Structure:
  Byte 0: Battery level (0-100%)
  Byte 1: Charging status (0 = not charging, 1 = charging)
```

## Changes Made

### 1. Updated DOT Constants (web/app.js, lines 15-24)

**Before:**
```javascript
batteryService: "180f",
batteryLevel: "2a19",
```

**After:**
```javascript
batteryService: "0x3000",
battery: "0x3001",
```

### 2. Added Battery Service to Optional Services (web/app.js, line 118)

**Before:**
```javascript
optionalServices: [DOT.configurationService, DOT.measurementService],
```

**After:**
```javascript
optionalServices: [DOT.configurationService, DOT.measurementService, DOT.batteryService],
```

This tells the browser to allow access to the Battery Service during connection.

### 3. Updated Battery Characteristic Reference (web/app.js, line 1133)

**Before:**
```javascript
state.batteryCharacteristic = await batteryService.getCharacteristic(DOT.batteryLevel);
```

**After:**
```javascript
state.batteryCharacteristic = await batteryService.getCharacteristic(DOT.battery);
```

### 4. Enhanced updateBatteryLevel() Function (web/app.js, lines 1223-1231)

**Before:**
```javascript
async function updateBatteryLevel() {
  if (!state.batteryCharacteristic) return;
  try {
    const value = await state.batteryCharacteristic.readValue();
    const batteryPercent = value.getUint8(0);
    elements.batteryDisplay.textContent = `${batteryPercent}%`;
  } catch (error) {
    console.log("Could not read battery level:", error.message);
  }
}
```

**After:**
```javascript
async function updateBatteryLevel() {
  if (!state.batteryCharacteristic) return;
  try {
    const value = await state.batteryCharacteristic.readValue();
    const batteryPercent = value.getUint8(0);
    const chargingStatus = value.getUint8(1);
    console.log(`Battery: ${batteryPercent}%, Charging: ${chargingStatus === 1 ? "Yes" : "No"}`);
    elements.batteryDisplay.textContent = `${batteryPercent}%`;
  } catch (error) {
    console.log("Could not read battery level:", error.message);
  }
}
```

**Improvements:**
- Now reads **both bytes** of the 2-byte characteristic
- Extracts charging status (byte 1)
- Logs both battery percentage and charging status to console
- Display shows battery percentage (can be extended to show charging status in UI)

### 5. Added Console Logging (web/app.js)

Added debugging logs to track when:
- Battery service is found: `"Battery service found, reading battery level"`
- Battery level changes: `"Battery level changed, updating"`
- Battery values are read: `"Battery: 72%, Charging: Yes"`

## Why This Works

The Xsens DOT exposes a **custom Battery Service** in its BLE GATT profile. This is documented in the official Xsens DOT documentation (Table 20).

The 2-byte characteristic contains:
1. **Byte 0**: Battery level as a percentage (0-100)
2. **Byte 1**: Charging status flag (0 = not charging, 1 = charging)

The browser needs to have the service UUID in `optionalServices` during the initial `requestDevice()` call, otherwise it won't be able to access the service after connection.

## Testing

To verify the fix works:

1. Open the app in your browser over HTTPS
2. Click "Connect Xsens DOT"
3. Select your sensor
4. After connection, you should see:
   - **Battery percentage displays** (e.g., "72%")
   - **Console shows charging status** (F12 → Console)
   - **Battery updates** if you unplug/replug the charging cable

## Console Output Expected

```
Battery service found, reading battery level
Battery: 72%, Charging: No
```

If battery service is unavailable:
```
Battery service not available: NotFoundError: Requested GATT service is not available
```

This is graceful - the app continues to work, just shows "--" for battery.

## Files Modified

- `web/app.js` - Updated constants, connection setup, battery read logic

## Related Documentation

Based on official Xsens DOT documentation:
- Path: Movella DOT User Manual
- Section: 4 Battery Service
- Table 20: Battery characteristic structure
- Figure 3: Best practice for battery services

## Status

✅ **Implementation Complete**
✅ **Using Official Xsens DOT UUIDs**
✅ **Ready to Test**

Connect your sensor and check if battery percentage now displays!
