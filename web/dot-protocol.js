(function (global) {
  "use strict";

  const PACKET_SIZE = 40;
  const DATA_SIZE = 28;
  const RATE_QUANTITIES_MODE = 21;

  function isDocumentedFirmware(firmwareVersion) {
    return (
      typeof firmwareVersion === "string" &&
      /^2\.\d+\.\d+$/.test(firmwareVersion)
    );
  }

  function decodeRateQuantities(view) {
    if (!(view instanceof DataView)) {
      throw new TypeError("DOT notification must be a DataView");
    }
    if (view.byteLength !== PACKET_SIZE) {
      throw new RangeError(`Rate quantities notification must be ${PACKET_SIZE} bytes`);
    }

    for (let offset = DATA_SIZE; offset < PACKET_SIZE; offset += 1) {
      if (view.getUint8(offset) !== 0) {
        throw new RangeError("DOT notification has non-zero reserved padding");
      }
    }

    const acceleration = {
      x: view.getFloat32(4, true),
      y: view.getFloat32(8, true),
      z: view.getFloat32(12, true),
    };
    const gyroscope = {
      x: view.getFloat32(16, true),
      y: view.getFloat32(20, true),
      z: view.getFloat32(24, true),
    };

    for (const [sensor, axes] of Object.entries({ acceleration, gyroscope })) {
      for (const [axis, value] of Object.entries(axes)) {
        if (!Number.isFinite(value)) {
          throw new RangeError(`DOT ${sensor}.${axis} is not finite`);
        }
      }
    }

    const timestampBytes = new Uint8Array(
      view.buffer,
      view.byteOffset,
      4,
    );
    const rawTimestamp = Array.from(timestampBytes, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");

    return {
      deviceTimestamp: `0x${rawTimestamp}`,
      acceleration,
      gyroscope,
      packetMetadata: {
        payloadMode: RATE_QUANTITIES_MODE,
        notificationLength: view.byteLength,
      },
    };
  }

  global.decodeDotRateQuantities = decodeRateQuantities;
  global.isDocumentedDotFirmware = isDocumentedFirmware;
})(window);
