const express = require('express');
const { query } = require('../db');

const router = express.Router();

/**
 * FR-07 / NFR-16: List all Greater Cairo areas stored in the database.
 */
router.get('/areas', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT id, name, name_ar, city, city_ar
       FROM areas
       ORDER BY city ASC, name ASC, id ASC`
    );

    const areas = result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      nameAr: row.name_ar || row.name,
      city: row.city,
      cityAr: row.city_ar || row.city
    }));

    return res.status(200).json({ areas });
  } catch (err) {
    return next(err);
  }
});

/**
 * FR-07: List all supported sports stored in the database.
 */
router.get('/sports', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT id, slug, name, name_ar
       FROM sports
       ORDER BY id ASC`
    );

    const sports = result.rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      nameAr: row.name_ar || row.name
    }));

    return res.status(200).json({ sports });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
