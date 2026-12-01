(function (global) {
  "use strict";

  const DATABASE_NAME = "dot-capture-prototype";
  const STORE_NAME = "records";
  let databasePromise;

  function openDatabase() {
    if (!("indexedDB" in global)) {
      return Promise.reject(new Error("IndexedDB is unavailable in this browser"));
    }
    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        const request = global.indexedDB.open(DATABASE_NAME, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Could not open IndexedDB"));
        request.onblocked = () => reject(new Error("IndexedDB upgrade is blocked by another tab"));
      });
    }
    return databasePromise;
  }

  async function transact(mode, action) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const store = transaction.objectStore(STORE_NAME);
      let value;
      let request;
      try {
        request = action(store, transaction);
      } catch (error) {
        reject(error);
        transaction.abort();
        return;
      }
      if (request) {
        request.onsuccess = () => {
          value = request.result;
        };
        request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
      }
      transaction.oncomplete = () => resolve(value);
      transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed"));
      transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction was aborted"));
    });
  }

  function sampleKey(sessionId, sampleIndex) {
    return `sample:${sessionId}:${String(sampleIndex).padStart(16, "0")}`;
  }

  const api = {
    saveCapture(capture) {
      return transact("readwrite", (store) =>
        store.put({ key: "active-capture", ...capture }),
      );
    },

    saveSample(sessionId, sample) {
      return transact("readwrite", (store) =>
        store.put({
          key: sampleKey(sessionId, sample.sampleIndex),
          sessionId,
          sample,
        }),
      );
    },

    saveBatch(sessionId, batch) {
      return transact("readwrite", (store) =>
        store.put({ key: `batch:${sessionId}`, sessionId, batch }),
      );
    },

    async loadCapture() {
      return transact("readonly", (store) => store.get("active-capture"));
    },

    async loadSamples(sessionId) {
      const records = await transact("readonly", (store) => store.getAll());
      return records
        .filter((record) => record.sessionId === sessionId && record.sample)
        .map((record) => record.sample)
        .sort((left, right) => left.sampleIndex - right.sampleIndex);
    },

    async loadBatch(sessionId) {
      const record = await transact("readonly", (store) =>
        store.get(`batch:${sessionId}`),
      );
      return record ? record.batch : null;
    },

    acknowledgeBatch(sessionId, sampleIndexes, acknowledgedCount) {
      return transact("readwrite", (store, transaction) => {
        const captureRequest = store.get("active-capture");
        captureRequest.addEventListener("success", () => {
          const capture = captureRequest.result;
          if (!capture || capture.sessionId !== sessionId) return;
          store.put({ ...capture, acknowledged: acknowledgedCount });
        });
        for (const index of sampleIndexes) {
          store.delete(sampleKey(sessionId, index));
        }
        store.delete(`batch:${sessionId}`);
        return captureRequest;
      });
    },

    clearCapture(sessionId) {
      return transact("readwrite", (store) => {
        const request = store.getAll();
        request.addEventListener("success", () => {
          for (const record of request.result) {
            if (
              record.key === "active-capture" ||
              record.sessionId === sessionId
            ) {
              store.delete(record.key);
            }
          }
        });
        return request;
      });
    },
  };

  global.CaptureQueueStore = api;
})(window);
