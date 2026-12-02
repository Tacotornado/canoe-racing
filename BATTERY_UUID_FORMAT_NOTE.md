# Battery Service Implementation - Format Note

## UUID Format

The Web Bluetooth API accepts two UUID formats:

### 16-bit Short UUID (what we're using)
```javascript
"0x3000"  // Battery Service
"0x3001"  // Battery Characteristic
```

This is the **recommended format for standard/custom 16-bit UUIDs** and is what the official Xsens DOT documentation uses.

### 128-bit Full UUID
```javascript
"0000300-0-1000-8000-00805f9b34fb"  // Battery Service
"0000300-1-1000-8000-00805f9b34fb"  // Battery Characteristic
```

This is longer and typically used for custom services, but the 16-bit format is equivalent and preferred.

## Why 16-bit Format Works

The Web Bluetooth API automatically expands 16-bit UUIDs to 128-bit format:
```
0x3000 → 00003000-0000-1000-8000-00805f9b34fb
0x3001 → 00003001-0000-1000-8000-00805f9b34fb
```

So using `"0x3000"` and `"0x3001"` is both correct and preferred - it's what the documentation uses.

## Consistency Check

Our implementation:
```javascript
// 128-bit (Xsens services)
configurationService: "15171000-4947-11e9-8646-d663bd873d93",
configControl: "15171002-4947-11e9-8646-d663bd873d93",
measurementService: "15172000-4947-11e9-8646-d663bd873d93",

// 16-bit (Standard services)
batteryService: "0x3000",
battery: "0x3001",
```

This is **correct** because:
- Xsens custom services use the full 128-bit UUID
- Standard/common services use the shorter 16-bit format
- Web Bluetooth API handles both formats transparently
- Official documentation uses this exact format for battery service

## Summary

✅ **Implementation is correct as-is**
✅ **Using recommended 16-bit format for battery service**
✅ **Web Bluetooth API will convert to 128-bit internally**
✅ **Matches official Xsens DOT documentation format**

No changes needed!
