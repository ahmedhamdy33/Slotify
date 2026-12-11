(function initSlotSelection(global) {
  const ONE_HOUR_MS = 60 * 60 * 1000;

  /**
   * Determine whether a slot can be selected by a player at the given timestamp.
   * Past slots and slots starting in less than 1 hour are disabled.
   *
   * @param {object} slot
   * @param {number} [nowMs]
   * @returns {boolean}
   */
  function isSlotSelectable(slot, nowMs = Date.now()) {
    if (!slot || slot.status !== 'AVAILABLE') return false;
    if (slot.bookable === false) return false;
    if (slot.startAt) {
      const startMs = new Date(slot.startAt).getTime();
      if (Number.isFinite(startMs) && startMs < nowMs + ONE_HOUR_MS) {
        return false;
      }
    }
    return true;
  }

  /**
   * Pure state transition for range slot selection on a single day.
   *
   * Rules:
   * - Clicking an unselectable slot is rejected.
   * - With no selection, clicking an AVAILABLE slot starts a 1-slot selection.
   * - Clicking the only selected slot clears the selection.
   * - Clicking inside a multi-slot selected range shrinks it to that single slot.
   * - Clicking outside the selection selects the range between them if every slot in
   *   between is selectable (contiguous); otherwise rejects with RANGE_NOT_CONTIGUOUS.
   *
   * @param {Array<object>} slots
   * @param {{ startIndex: number, endIndex: number } | null} currentSelection
   * @param {number} clickedIndex
   * @param {number} [nowMs]
   * @returns {{ selection: { startIndex: number, endIndex: number } | null, errorCode: string | null }}
   */
  function updateSlotSelection(slots, currentSelection, clickedIndex, nowMs = Date.now()) {
    if (!Array.isArray(slots) || clickedIndex < 0 || clickedIndex >= slots.length) {
      return { selection: currentSelection || null, errorCode: 'SLOT_NOT_SELECTABLE' };
    }

    if (!isSlotSelectable(slots[clickedIndex], nowMs)) {
      return { selection: currentSelection || null, errorCode: 'SLOT_NOT_SELECTABLE' };
    }

    if (!currentSelection) {
      return {
        selection: { startIndex: clickedIndex, endIndex: clickedIndex },
        errorCode: null
      };
    }

    const { startIndex, endIndex } = currentSelection;

    // Clicking the only selected slot clears the selection
    if (startIndex === endIndex && clickedIndex === startIndex) {
      return { selection: null, errorCode: null };
    }

    // Clicking inside an existing multi-slot range shrinks it to that slot
    if (clickedIndex >= startIndex && clickedIndex <= endIndex) {
      return {
        selection: { startIndex: clickedIndex, endIndex: clickedIndex },
        errorCode: null
      };
    }

    const minIdx = Math.min(startIndex, clickedIndex);
    const maxIdx = Math.max(endIndex, clickedIndex);

    for (let i = minIdx; i <= maxIdx; i += 1) {
      if (!isSlotSelectable(slots[i], nowMs)) {
        return { selection: currentSelection, errorCode: 'RANGE_NOT_CONTIGUOUS' };
      }
    }

    return {
      selection: { startIndex: minIdx, endIndex: maxIdx },
      errorCode: null
    };
  }

  /**
   * Compute duration, total price, and 15% deposit from a selected slot range.
   *
   * @param {Array<object>} slots
   * @param {{ startIndex: number, endIndex: number } | null} selection
   * @param {number} pricePerHour
   * @returns {{ startTime: string, endTime: string, slotCount: number, durationMinutes: number, totalPrice: number, depositAmount: number, remainingAmount: number } | null}
   */
  function computeSelectionSummary(slots, selection, pricePerHour) {
    if (
      !selection ||
      !Array.isArray(slots) ||
      selection.startIndex < 0 ||
      selection.endIndex >= slots.length ||
      selection.startIndex > selection.endIndex
    ) {
      return null;
    }

    const startSlot = slots[selection.startIndex];
    const endSlot = slots[selection.endIndex];
    const slotCount = selection.endIndex - selection.startIndex + 1;
    const durationMinutes = slotCount * 30;
    const rate = Number(pricePerHour) || 0;
    const totalPrice = Math.round((rate * (durationMinutes / 60) + Number.EPSILON) * 100) / 100;
    const depositAmount = Math.round((totalPrice * 0.15 + Number.EPSILON) * 100) / 100;
    const remainingAmount = Math.round((totalPrice - depositAmount + Number.EPSILON) * 100) / 100;

    return {
      startTime: startSlot.startTime,
      endTime: endSlot.endTime,
      slotCount,
      durationMinutes,
      totalPrice,
      depositAmount,
      remainingAmount
    };
  }

  const api = {
    isSlotSelectable,
    updateSlotSelection,
    computeSelectionSummary
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.Slotify = global.Slotify || {};
    global.Slotify.slotSelection = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
