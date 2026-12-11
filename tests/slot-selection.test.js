const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  isSlotSelectable,
  updateSlotSelection,
  computeSelectionSummary
} = require('../public/js/slot-selection');

describe('Court Availability Grid - Pure Slot Range Selection', () => {
  const NOW_MS = new Date('2028-06-10T10:00:00.000Z').getTime(); // 13:00 Cairo (summer)

  const sampleSlots = [
    // 0: Past slot (12:00 Cairo = 09:00Z < NOW_MS)
    { startTime: '12:00', endTime: '12:30', startAt: '2028-06-10T09:00:00.000Z', status: 'AVAILABLE', bookable: false },
    // 1: Starting in 30 mins (< 1 hr notice: 13:30 Cairo = 10:30Z)
    { startTime: '13:30', endTime: '14:00', startAt: '2028-06-10T10:30:00.000Z', status: 'AVAILABLE', bookable: false },
    // 2: Selectable AVAILABLE (15:00 Cairo = 12:00Z)
    { startTime: '15:00', endTime: '15:30', startAt: '2028-06-10T12:00:00.000Z', status: 'AVAILABLE', bookable: true },
    // 3: Selectable AVAILABLE (15:30)
    { startTime: '15:30', endTime: '16:00', startAt: '2028-06-10T12:30:00.000Z', status: 'AVAILABLE', bookable: true },
    // 4: Selectable AVAILABLE (16:00)
    { startTime: '16:00', endTime: '16:30', startAt: '2028-06-10T13:00:00.000Z', status: 'AVAILABLE', bookable: true },
    // 5: BOOKED gap (16:30)
    { startTime: '16:30', endTime: '17:00', startAt: '2028-06-10T13:30:00.000Z', status: 'BOOKED', bookable: false },
    // 6: Selectable AVAILABLE after gap (17:00)
    { startTime: '17:00', endTime: '17:30', startAt: '2028-06-10T14:00:00.000Z', status: 'AVAILABLE', bookable: true },
    // 7: CLOSED gap (17:30)
    { startTime: '17:30', endTime: '18:00', startAt: '2028-06-10T14:30:00.000Z', status: 'CLOSED', bookable: false }
  ];

  it('selects a contiguous range between two AVAILABLE slots and computes duration, total price, and 15% deposit', () => {
    // Click index 2 -> start selection [2, 2]
    const step1 = updateSlotSelection(sampleSlots, null, 2, NOW_MS);
    assert.equal(step1.errorCode, null);
    assert.deepEqual(step1.selection, { startIndex: 2, endIndex: 2 });

    // Click index 4 -> contiguous range [2, 4] (90 minutes)
    const step2 = updateSlotSelection(sampleSlots, step1.selection, 4, NOW_MS);
    assert.equal(step2.errorCode, null);
    assert.deepEqual(step2.selection, { startIndex: 2, endIndex: 4 });

    const summary = computeSelectionSummary(sampleSlots, step2.selection, 400);
    assert.deepEqual(summary, {
      startTime: '15:00',
      endTime: '16:30',
      slotCount: 3,
      durationMinutes: 90,
      totalPrice: 600,
      depositAmount: 90,
      remainingAmount: 510
    });
  });

  it('rejects extending across a BOOKED or CLOSED gap and keeps existing selection', () => {
    const startSel = { startIndex: 3, endIndex: 3 };
    const attempt = updateSlotSelection(sampleSlots, startSel, 6, NOW_MS);

    assert.equal(attempt.errorCode, 'RANGE_NOT_CONTIGUOUS');
    assert.deepEqual(attempt.selection, startSel);
  });

  it('shrinks a multi-slot range when clicking inside it and clears when clicking the only selected slot', () => {
    const multi = { startIndex: 2, endIndex: 4 };

    // Clicking inside (index 3) shrinks to [3, 3]
    const shrunk = updateSlotSelection(sampleSlots, multi, 3, NOW_MS);
    assert.equal(shrunk.errorCode, null);
    assert.deepEqual(shrunk.selection, { startIndex: 3, endIndex: 3 });

    // Clicking the only selected slot (index 3) clears selection
    const cleared = updateSlotSelection(sampleSlots, shrunk.selection, 3, NOW_MS);
    assert.equal(cleared.errorCode, null);
    assert.equal(cleared.selection, null);
    assert.equal(computeSelectionSummary(sampleSlots, cleared.selection, 400), null);
  });

  it('disables past slots and slots starting in less than 1 hour from now', () => {
    // Past slot
    assert.equal(isSlotSelectable(sampleSlots[0], NOW_MS), false);
    // < 1 hour notice slot (even if bookable flag were omitted)
    assert.equal(
      isSlotSelectable(
        { startTime: '13:30', endTime: '14:00', startAt: '2028-06-10T10:30:00.000Z', status: 'AVAILABLE' },
        NOW_MS
      ),
      false
    );
    // >= 1 hour notice slot
    assert.equal(isSlotSelectable(sampleSlots[2], NOW_MS), true);

    const pastClick = updateSlotSelection(sampleSlots, null, 0, NOW_MS);
    assert.equal(pastClick.errorCode, 'SLOT_NOT_SELECTABLE');
    assert.equal(pastClick.selection, null);

    const soonClick = updateSlotSelection(sampleSlots, null, 1, NOW_MS);
    assert.equal(soonClick.errorCode, 'SLOT_NOT_SELECTABLE');
    assert.equal(soonClick.selection, null);
  });
});
