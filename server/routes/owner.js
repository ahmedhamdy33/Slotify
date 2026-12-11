const express = require('express');
const { requireRole } = require('../middleware/auth');
const { BookingError } = require('../services/bookingService');
const ownerService = require('../services/ownerService');

const router = express.Router();

// FR-44 / NFR-07: Enforce OWNER role on every endpoint in this router
router.use(requireRole('OWNER'));

function handleOwnerError(err, res, next) {
  if (err instanceof BookingError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      field: err.field || undefined
    });
  }
  return next(err);
}

router.get('/venues', async (req, res, next) => {
  try {
    const venues = await ownerService.listOwnerVenuesAndCourts(req.user.id);
    return res.status(200).json({ venues });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.post('/venues', async (req, res, next) => {
  try {
    const venue = await ownerService.createVenue(req.user.id, req.body || {});
    return res.status(201).json({ venue });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.post('/courts', async (req, res, next) => {
  try {
    const court = await ownerService.createCourt(req.user.id, req.body || {});
    return res.status(201).json({ court });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.patch('/courts/:id', async (req, res, next) => {
  try {
    const court = await ownerService.updateCourt(req.user.id, req.params.id, req.body || {});
    return res.status(200).json({ court });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.delete('/courts/:id', async (req, res, next) => {
  try {
    const result = await ownerService.softDeleteCourt(req.user.id, req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.get('/closed-periods', async (req, res, next) => {
  try {
    const closedPeriods = await ownerService.listOwnerClosedPeriods(req.user.id);
    return res.status(200).json({ closedPeriods });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.post('/courts/:id/closed-periods', async (req, res, next) => {
  try {
    const closedPeriod = await ownerService.createClosedPeriod(
      req.user.id,
      req.params.id,
      req.body || {}
    );
    return res.status(201).json({ closedPeriod });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.delete('/closed-periods/:id', async (req, res, next) => {
  try {
    const result = await ownerService.deleteClosedPeriod(req.user.id, req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.get('/bookings', async (req, res, next) => {
  try {
    const bookings = await ownerService.listOwnerBookings(req.user.id, req.query || {});
    return res.status(200).json({ bookings });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.post('/bookings/manual', async (req, res, next) => {
  try {
    const booking = await ownerService.createManualBooking(req.user.id, req.body || {});
    return res.status(201).json({ booking });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.post('/bookings/:id/no-show', async (req, res, next) => {
  try {
    const booking = await ownerService.markBookingNoShow(req.user.id, req.params.id);
    return res.status(200).json({ booking });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.get('/revenue', async (req, res, next) => {
  try {
    const report = await ownerService.getOwnerRevenueReport(req.user.id, req.query || {});
    return res.status(200).json(report);
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

router.get('/reviews', async (req, res, next) => {
  try {
    const reviews = await ownerService.listOwnerReviews(req.user.id);
    return res.status(200).json({ reviews });
  } catch (err) {
    return handleOwnerError(err, res, next);
  }
});

module.exports = router;
