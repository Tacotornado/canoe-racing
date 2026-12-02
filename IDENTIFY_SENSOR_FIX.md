# Identify Sensor Fix - Using Correct Xsens DOT Protocol

## Problem
The identify button was not working because it was using the wrong BLE characteristic and command structure. The app was attempting to use an LED control characteristic that doesn't exist on the Xsens DOT.

## Root Cause
Compared with your working implementation in `dragon-boat/webapp/lib/xsens-dot-ble.ts`, the original approach was:
- Using non-existent UUID `15172002` (LED control)
- Trying to write RGB color values directly
- No response from sensor

The correct approach (from dragon-boat) uses:
- Configuration Service UUID `15171000-4947-11e9-8646-d663bd873d93`
- Device Control characteristic UUID `15171002-4947-11e9-8646-d663bd873d93`
- 32-byte command structure with Visit Index in byte 0 and enable flag in byte 1

## Changes Made

### 1. Updated DOT Constants (web/app.js, lines 15-24)

**Before:**
```javascript
ledControl: "15172002-4947-11e9-8646-d663bd873d93",
```

**After:**
```javascript
configControl: "15171002-4947-11e9-8646-d663bd873d93",
```

### 2. Updated State Variables (web/app.js, line 147)

**Before:**
```javascript
ledCharacteristic: null,
```

**After:**
```javascript
configControlCharacteristic: null,
```

### 3. Updated Connection Logic (web/app.js, ~line 1143)

**Before:**
```javascript
try {
  const ledCharacteristic = await measurement.getCharacteristic(DOT.ledControl);
  state.ledCharacteristic = ledCharacteristic;
  elements.identifyButton.disabled = false;
} catch (ledError) {
  console.log("LED control not available:", ledError.message);
  elements.identifyButton.disabled = true;
}
```

**After:**
```javascript
try {
  const configControlCharacteristic = await configuration.getCharacteristic(DOT.configControl);
  state.configControlCharacteristic = configControlCharacteristic;
  elements.identifyButton.disabled = false;
} catch (configError) {
  console.log("Config control not available:", configError.message);
  elements.identifyButton.disabled = true;
}
```

### 4. Updated identifySensor() Function (web/app.js, lines 1227-1242)

**Before:**
```javascript
async function identifySensor() {
  if (!state.ledCharacteristic) {
    alert("LED control is not available on this sensor.");
    return;
  }
  
  elements.identifyButton.disabled = true;
  
  try {
    for (let blink = 0; blink < 5; blink++) {
      const redColor = new Uint8Array([255, 0, 0]);
      if (typeof state.ledCharacteristic.writeValueWithResponse === "function") {
        await state.ledCharacteristic.writeValueWithResponse(redColor);
      } else {
        await state.ledCharacteristic.writeValue(redColor);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      
      const off = new Uint8Array([0, 0, 0]);
      if (typeof state.ledCharacteristic.writeValueWithResponse === "function") {
        await state.ledCharacteristic.writeValueWithResponse(off);
      } else {
        await state.ledCharacteristic.writeValue(off);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  } catch (error) {
    console.error("Failed to identify sensor:", error.message);
    alert(`Failed to identify sensor: ${error.message}`);
  } finally {
    elements.identifyButton.disabled = false;
  }
}
```

**After:**
```javascript
async function identifySensor() {
  if (!state.configControlCharacteristic) {
    alert("Device control is not available on this sensor.");
    return;
  }
  
  elements.identifyButton.disabled = true;
  
  try {
    // Device Control is a 32-byte write-only configuration structure.
    // Visit Index bit 0 selects the identifying field; byte 1 enables it.
    const command = new Uint8Array(32);
    command[0] = 0x01;
    command[1] = 0x01;
    console.log("Sending identify command to sensor");
    await state.configControlCharacteristic.writeValue(command);
  } catch (error) {
    console.error("Failed to identify sensor:", error.message);
    alert(`Failed to identify sensor: ${error.message}`);
  } finally {
    elements.identifyButton.disabled = false;
  }
}
```

### 5. Updated Cleanup References

Updated all cleanup/disconnect handlers to reference `configControlCharacteristic` instead of `ledCharacteristic`.

## Why This Works

The Xsens DOT uses a **32-byte Device Control structure** in the Configuration Service. The visit index (byte 0) selects which field to control, and byte 1 is the enable flag:

- `command[0] = 0x01` - Select the identifying/visiting mode field
- `command[1] = 0x01` - Enable the visit/identify mode

This causes the sensor's LED to blink to identify which physical sensor is connected.

## Battery Display Issue

The battery should display if the Battery Service (UUID `180f`) is available on your sensor. If battery still shows as "--", it may mean:
1. Your sensor doesn't expose the Battery Service
2. The Battery Service is not responding
3. The service requires additional setup

The code gracefully handles both cases - if the Battery Service is unavailable, the app continues to work and just shows "--" instead of a percentage.

## Testing

To verify the fix works:
1. Open the app in your browser over HTTPS
2. Click "Connect Xsens DOT"
3. Select your sensor from the browser's BLE device picker
4. After connection, you should see:
   - Device name displayed at the top
   - Battery percentage (if available)
   - Identify button appears next to Disconnect
5. Click "Identify (blink LED)" button
6. The sensor should blink to identify itself

## Files Modified

- `web/app.js` - Updated constants, state, connection logic, and identify function

## Related Code

Comparison with working implementation:
- Reference: `dragon-boat/webapp/lib/xsens-dot-ble.ts` lines 56-66
- Implementation: `canoe-racing/web/app.js` identifySensor() function
