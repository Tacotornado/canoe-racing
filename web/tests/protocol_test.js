(function () {
  "use strict";

  const result = document.querySelector("#result");

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function makeFixture() {
    const buffer = new ArrayBuffer(40);
    const view = new DataView(buffer);
    new Uint8Array(buffer).set([0x87, 0xd6, 0x12, 0x00]);
    [1.25, -2.5, 0, 10.5, 20.25, -30].forEach((value, index) => {
      view.setFloat32(4 + index * 4, value, true);
    });
    return view;
  }

  try {
    const decoded = window.decodeDotRateQuantities(makeFixture());
    assert(decoded.deviceTimestamp === "0x87d61200", "raw device timestamp bytes");
    assert(decoded.acceleration.x === 1.25, "acceleration x");
    assert(decoded.acceleration.y === -2.5, "acceleration y");
    assert(decoded.acceleration.z === 0, "measured zero is preserved");
    assert(decoded.gyroscope.x === 10.5, "gyroscope x");
    assert(decoded.gyroscope.y === 20.25, "gyroscope y");
    assert(decoded.gyroscope.z === -30, "gyroscope z");
    assert(decoded.packetMetadata.payloadMode === 21, "rate quantities mode");
    assert(window.isDocumentedDotFirmware("2.4.0"), "documented firmware is allowed");
    assert(!window.isDocumentedDotFirmware("3.0.0"), "unlisted firmware is blocked");

    let rejectedShortPacket = false;
    try {
      window.decodeDotRateQuantities(new DataView(new ArrayBuffer(39)));
    } catch (error) {
      rejectedShortPacket = error instanceof RangeError;
    }
    assert(rejectedShortPacket, "short notifications are rejected");

    const invalidPadding = makeFixture();
    invalidPadding.setUint8(39, 1);
    let rejectedPadding = false;
    try {
      window.decodeDotRateQuantities(invalidPadding);
    } catch (error) {
      rejectedPadding = error instanceof RangeError;
    }
    assert(rejectedPadding, "non-zero reserved padding is rejected");

    const nonFinite = makeFixture();
    nonFinite.setFloat32(4, Number.NaN, true);
    let rejectedNonFinite = false;
    try {
      window.decodeDotRateQuantities(nonFinite);
    } catch (error) {
      rejectedNonFinite = error instanceof RangeError;
    }
    assert(rejectedNonFinite, "non-finite measurements are rejected");

    result.textContent = "PASS: decoder checks passed with a spec-shaped fixture (not a real sensor packet).";
    result.dataset.status = "passed";
  } catch (error) {
    result.textContent = `FAIL: ${error.message}`;
    result.dataset.status = "failed";
  }
})();
