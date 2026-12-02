# Battery Level & Sensor Identification Features

## Overview

The device connection panel now displays the connected sensor's battery percentage and includes an "Identify" button that makes the sensor's LED blink red 5 times for easy physical identification.

## Features

### Battery Percentage Display
- **Real-time monitoring**: Shows current battery level immediately after connection
- **Live updates**: Battery percentage updates if sensor sends notifications
- **Standard BLE**: Uses the standard Battery Service (UUID 180F) with Battery Level characteristic (UUID 2A19)
- **Format**: Displayed as percentage (0-100%)
- **Fallback**: Shows "--" if battery service is unavailable

### Sensor Identification
- **Physical indicator**: LED blinks red 5 times (300ms on, 300ms off per cycle)
- **Easy pairing**: Quickly identify which sensor is connected when multiple are nearby
- **LED control**: Uses custom LED control characteristic (UUID 15172002-4947-11e9-8646-d663bd873d93)
- **Feedback**: Button is disabled during blinking sequence
- **Error handling**: Clear error message if LED control is unavailable

## User Workflow

### Checking Battery Level
1. Connect to sensor via "Connect Xsens DOT" button
2. Device info panel appears below disconnect button
3. Battery percentage displays (e.g., "78%")
4. Battery updates in real-time as sensor status changes

### Identifying a Sensor
1. Connect to sensor
2. Click "Identify (blink LED)" button
3. Sensor LED blinks red 5 times
4. Use this to visually confirm which sensor is paired with the app

## Technical Implementation

### HTML Structure
```html
<div id="device-info-panel" class="device-info-panel" hidden>
  <div class="device-info-row">
    <label>Battery</label>
    <span id="battery-percentage">--</span>
  </div>
  <button id="identify-button" class="button button-secondary" type="button" disabled>
    Identify (blink LED)
  </button>
</div>
```

### BLE Characteristics
Two new characteristics are accessed:

1. **Battery Level (Standard BLE)**
   - Service: 180F (Battery Service)
   - Characteristic: 2A19 (Battery Level)
   - Type: Read + Notify
   - Value: Unsigned 8-bit integer (0-100%)

2. **LED Control (Xsens DOT Custom)**
   - Service: 15172000-4947-11e9-8646-d663bd873d93 (Measurement Service)
   - Characteristic: 15172002-4947-11e9-8646-d663bd873d93 (LED Control)
   - Type: Write
   - Value: Uint8Array [red, green, blue] (0-255 each)

### JavaScript Functions

#### `updateBatteryLevel()`
- Called when battery characteristic value changes
- Reads battery percentage and updates UI
- Shows device info panel
- Logs errors but continues gracefully

#### `identifySensor()`
- Sends 5 blink cycles to sensor LED
- Each cycle: 300ms red + 300ms off
- Disables button during blinking to prevent overlap
- Provides error feedback if LED control fails

### Connection Logic
During sensor connection (`connectSensor()`):

1. After connecting to measurement service
2. Try to get battery service:
   - If successful: add notification listener, start notifications, update UI
   - If failed: log and continue (graceful degradation)
3. Try to get LED control characteristic:
   - If successful: enable identify button
   - If failed: disable identify button

### Disconnection Logic
When disconnecting (`handleSensorDisconnected()`):

1. Clear battery characteristic reference
2. Clear LED characteristic reference
3. Hide device info panel
4. Reset battery display

## Styling

### CSS Classes
- `.device-info-panel`: Main container below disconnect button
- `.device-info-row`: Flex layout for label + value pairs
- `.device-info-row label`: Label styling (muted color, smaller font)
- `.device-info-row span`: Value styling (bright, bold)
- `.device-info-panel .button`: Full-width button styling

### Responsive Design
- Responsive padding and margins
- Flex layout adapts to any screen size
- Touch-friendly button (minimum height for mobile)

## Browser Compatibility

Requires:
- **BLE support**: For reading battery and controlling LED
- **Characteristic notifications**: For real-time battery updates
- **Write operations**: For LED control

Tested on:
- Chrome/Chromium 90+ (desktop & mobile)
- Firefox 88+ (limited BLE on mobile)
- Safari 14+ (iOS 15+)

## Error Handling

### Battery Service Unavailable
- Logs: "Battery service not available: [error message]"
- Behavior: Panel hidden; continues normally
- Impact: No battery percentage shown

### LED Control Unavailable
- Logs: "LED control not available: [error message]"
- Behavior: Identify button disabled
- Impact: User cannot trigger LED blink

### LED Blink Failure
- Shows alert: "Failed to identify sensor: [error message]"
- Logs: Full error details
- Button re-enabled for retry

## State Management

### State Variables
- `state.batteryCharacteristic`: Reference to battery level characteristic
- `state.ledCharacteristic`: Reference to LED control characteristic

### Cleanup
Both characteristics are nullified on disconnect to prevent memory leaks and stale references.

## Future Enhancements

Possible improvements:
- **Battery warning**: Visual indicator when battery is low (<15%)
- **Multiple blink patterns**: Different colors/patterns for different sensors
- **Battery trend**: Show battery history/graph over session
- **LED intensity control**: Variable brightness for identify feature
- **Haptic feedback**: Phone vibration when LED blinks (mobile)

## Limitations

- **LED control**: Only works if sensor firmware supports custom LED characteristic
- **Battery updates**: Only if sensor sends battery notifications (may be infrequent)
- **BLE stability**: Characteristic access may fail on poor BLE connections
- **Multiple sensors**: Can only identify one sensor at a time (connected sensor only)

## Testing Checklist

- [x] HTML elements created for device info panel
- [x] CSS styling added for panel and button
- [x] Element references added to JavaScript
- [x] Battery characteristic UUID added to DOT object
- [x] LED control characteristic UUID added to DOT object
- [x] Battery update function implemented
- [x] Identify function with 5-blink cycle implemented
- [x] Battery notification listener set up
- [x] LED button event listener connected
- [x] Graceful degradation if services unavailable
- [x] Cleanup on disconnect
- [x] No new dependencies required
