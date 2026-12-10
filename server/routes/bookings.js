const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const emailService = require('../services/emailService');
const {
  BookingError,
  getBookingQuote,
  createOnlineBooking,
  getBookingReceipt
} = require('../services/bookingService');

const router = express.Router();

/**
 * Format BookingError instances into structured JSON HTTP responses.
 */
function handleBookingRouteError(err, res, next) {
  if (err instanceof BookingError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      field: err.field || undefined
    });
  }
  return next(err);
}

/**
 * FR-14, FR-15: Calculate booking price, 15% deposit, and 85% remaining venue balance.
 * Supports both GET query parameters and POST JSON payloads.
 */
async function quoteHandler(req, res, next) {
  try {
    const source = req.method === 'GET' ? req.query : req.body || {};
    const quote = await getBookingQuote(source);
    return res.status(200).json({ quote });
  } catch (err) {
    return handleBookingRouteError(err, res, next);
  }
}

router.get('/quote', requireRole('PLAYER'), quoteHandler);
router.post('/quote', requireRole('PLAYER'), quoteHandler);

/**
 * FR-16 to FR-21: Create a booking with simulated payment (CARD, VODAFONE_CASH, INSTAPAY, FAWRY).
 * On SUCCESS, creates booking (CONFIRMED) + payment (SUCCESS) in one transaction and emails confirmation.
 * On FAILURE, creates no booking row and keeps the slot free.
 */
router.post('/', requireRole('PLAYER'), async (req, res, next) => {
  try {
    const booking = await createOnlineBooking({
      player: req.user,
      payload: req.body || {}
    });

    try {
      await emailService.sendBookingConfirmationEmail({
        to: req.user.email,
        name: req.user.name,
        booking
      });
    } catch (mailErr) {
      console.error('Failed to send booking confirmation email:', mailErr.message);
    }

    return res.status(201).json({
      message: 'Booking confirmed successfully',
      booking
    });
  } catch (err) {
    return handleBookingRouteError(err, res, next);
  }
});

/**
 * FR-22, FR-23: View booking receipt by numeric ID or booking number (SLT-...).
 */
router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const booking = await getBookingReceipt({
      identifier: req.params.id,
      requester: req.user
    });
    return res.status(200).json({ booking });
  } catch (err) {
    return handleBookingRouteError(err, res, next);
  }
});

module.exports = router;
