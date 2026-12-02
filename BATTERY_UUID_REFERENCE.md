# Battery Service UUID - Standard vs Xsens DOT

## The Confusion

The **Xsens DOT does NOT use standard Bluetooth Battery Service UUIDs**.

### Standard Bluetooth Battery Service (most devices)
```
Service UUID:          180f
Characteristic UUID:   2a19
Data:                  1 byte (0-100%)
```

### Xsens DOT Custom Battery Service
```
Service UUID:          0x3000
Characteristic UUID:   0x3001
Data:                  2 bytes (level 0-100%, charging status 0-1)
```

## Why We Failed (Before)

We were trying to use the **standard UUIDs** that most Bluetooth devices expose:

```javascript
// WRONG - These are for standard Bluetooth devices
batteryService: "180f",
batteryLevel: "2a19",
```

The Xsens DOT doesn't have these UUIDs, so:
1. ❌ Browser couldn't find the service
2. ❌ Error caught silently: `"Battery service not available"`
3. ❌ Battery display showed "--"

## Why It Works Now

We use the **Xsens DOT custom UUIDs** from the official documentation:

```javascript
// CORRECT - These are Xsens DOT custom UUIDs
batteryService: "0x3000",
battery: "0x3001",
```

Now:
1. ✅ Browser finds the custom service
2. ✅ Reads the 2-byte characteristic
3. ✅ Extracts battery level (byte 0) and charging status (byte 1)
4. ✅ Battery percentage displays correctly

## Quick Reference Table

| Property | Standard BLE | Xsens DOT |
|----------|--------------|-----------|
| Service UUID | 180f | 0x3000 |
| Characteristic UUID | 2a19 | 0x3001 |
| Data Length | 1 byte | 2 bytes |
| Byte 0 | Battery % (0-100) | Battery % (0-100) |
| Byte 1 | N/A | Charging status (0/1) |
| Read | Yes | Yes |
| Notify | Yes | Yes |

## Official Documentation

From **Xsens DOT User Manual** (Section 4):

> "The Battery Service provides battery information such as battery level and charging status. The sensor will periodically read the fuel gauge to give an up-to-date value. This service will explicitly notify the battery level when battery level percentage changes."

> "The UUID of this service is **0x3000** and relevant characteristics are given in Table 20."

**Table 20: Battery characteristic structure**
| Characteristic | UUID | Description | Length | Properties |
|---|---|---|---|---|
| Battery | 0x3001 | Battery level and charging status | 2 | Read, Notify |

**Table 21: Battery characteristic structure fields**
| Field name | Size | Description | Values |
|---|---|---|---|
| Battery level | 1 | Battery level in percentage | 0~100 |
| Charging status | 1 | Charging status of the battery | 0: Not charging, 1: Charging |

## Console Debug Output

After connecting, you should see:
```
Battery service found, reading battery level
Battery: 72%, Charging: No
```

This confirms:
- Service found at UUID 0x3000 ✅
- Characteristic accessible at UUID 0x3001 ✅
- Byte 0 = 72 (battery %) ✅
- Byte 1 = 0 (not charging) ✅

## If Battery Still Shows "--"

Check console (F12):
```
Battery service not available: NotFoundError
```

This would mean:
- Your firmware might not expose the Battery Service
- Try reconnecting
- Verify firmware version supports it
- The app works fine without it - not critical for capture

## Code Changes Summary

```javascript
// OLD (standard BLE, doesn't work for Xsens DOT)
batteryService: "180f",
batteryLevel: "2a19",

// NEW (Xsens DOT custom, works correctly)
batteryService: "0x3000",
battery: "0x3001",
```

That's it! Same two lines, but with the **correct UUIDs for Xsens DOT**.
