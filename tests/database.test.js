const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { query, closePool } = require('../server/db');

describe('Phase 1 - Database Schema, Seed & Overlap Exclusion (FR-16, NFR-13)', () => {
  let courtId;
  let playerId;
  const createdBookingNumbers = [];

  before(async () => {
    const courtRes = await query(
      `SELECT id FROM courts WHERE status = 'APPROVED' AND is_deleted = FALSE ORDER BY id ASC LIMIT 1`
    );
    assert.ok(courtRes.rows.length > 0, 'Expected at least one seeded APPROVED court');
    courtId = courtRes.rows[0].id;

    const playerRes = await query(
      `SELECT id FROM users WHERE role = 'PLAYER' AND is_deleted = FALSE ORDER BY id ASC LIMIT 1`
    );
    assert.ok(playerRes.rows.length > 0, 'Expected at least one seeded PLAYER');
    playerId = playerRes.rows[0].id;
  });

  after(async () => {
    if (createdBookingNumbers.length > 0) {
      await query(
        `DELETE FROM bookings WHERE booking_number = ANY($1::varchar[])`,
        [createdBookingNumbers]
      );
    }
    await closePool();
  });

  it('Seed data contains required counts (2 areas, 6 sports, 5 users, 2 venues, 3 APPROVED courts)', async () => {
    const seededAreas = ['Nasr City', 'Dokki'];
    const seededSports = ['padel', 'football', 'volleyball', 'tennis', 'table-tennis', 'basketball'];
    const seededEmails = [
      'superadmin@slotify.eg',
      'support@slotify.eg',
      'moderator@slotify.eg',
      'owner@slotify.eg',
      'player@slotify.eg'
    ];
    const seededVenues = ['Cairo Sports Hub', 'Nile Padel & Turf Club'];
    const seededCourts = ['Padel Court A', 'Football 5v5 Pitch', 'Nile Basketball Court'];

    const [areas, sports, users, venues, courts] = await Promise.all([
      query('SELECT COUNT(*)::int AS count FROM areas WHERE name = ANY($1::varchar[])', [seededAreas]),
      query('SELECT COUNT(*)::int AS count FROM sports WHERE slug = ANY($1::varchar[])', [seededSports]),
      query('SELECT COUNT(*)::int AS count FROM users WHERE LOWER(email) = ANY($1::text[])', [seededEmails]),
      query(
        'SELECT COUNT(*)::int AS count FROM venues WHERE name = ANY($1::varchar[]) AND is_deleted = FALSE',
        [seededVenues]
      ),
      query(
        "SELECT COUNT(*)::int AS count FROM courts WHERE name = ANY($1::varchar[]) AND status = 'APPROVED' AND is_deleted = FALSE",
        [seededCourts]
      )
    ]);

    assert.equal(areas.rows[0].count, 2);
    assert.equal(sports.rows[0].count, 6);
    assert.equal(users.rows[0].count, 5);
    assert.equal(venues.rows[0].count, 2);
    assert.equal(courts.rows[0].count, 3);
  });

  it('FR-16 / NFR-13: overlapping CONFIRMED bookings on the same court fail, non-overlapping succeeds', async () => {
    const baseNum = `SLT-TEST-${Date.now()}`;
    const b1 = `${baseNum}-1`;
    const b2 = `${baseNum}-2`;
    const b3 = `${baseNum}-3`;
    createdBookingNumbers.push(b1, b2, b3);

    // 1. Insert initial CONFIRMED booking: 2027-06-10 14:00 - 15:00 Africa/Cairo
    await query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status
       )
       VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', 'ONLINE', 400, 400, 60, 'PAID')`,
      [b1, courtId, playerId, '2027-06-10T14:00:00+03:00', '2027-06-10T15:00:00+03:00']
    );

    // 2. Attempt overlapping CONFIRMED booking: 14:30 - 15:30 -> must fail with 23P01
    await assert.rejects(
      () =>
        query(
          `INSERT INTO bookings (
             booking_number, court_id, player_id, start_at, end_at, status, source,
             price_per_hour, total_price, deposit_amount, deposit_status
           )
           VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', 'ONLINE', 400, 400, 60, 'PAID')`,
          [b2, courtId, playerId, '2027-06-10T14:30:00+03:00', '2027-06-10T15:30:00+03:00']
        ),
      (err) => {
        assert.equal(err.code, '23P01');
        return true;
      }
    );

    // 3. Adjacent non-overlapping CONFIRMED booking: 15:00 - 16:00 -> must succeed
    const nonOverlapping = await query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status
       )
       VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', 'ONLINE', 400, 400, 60, 'PAID')
       RETURNING id, status`,
      [b3, courtId, playerId, '2027-06-10T15:00:00+03:00', '2027-06-10T16:00:00+03:00']
    );

    assert.equal(nonOverlapping.rows[0].status, 'CONFIRMED');
  });

  it('NFR-13: CANCELLED booking does not block the slot and duration/range CHECK constraints are enforced', async () => {
    const baseNum = `SLT-CHK-${Date.now()}`;
    const bCancelled = `${baseNum}-C`;
    const bConfirmed = `${baseNum}-F`;
    const bInvalidRange = `${baseNum}-R`;
    const bInvalidDuration = `${baseNum}-D`;
    createdBookingNumbers.push(bCancelled, bConfirmed, bInvalidRange, bInvalidDuration);

    // Insert a CANCELLED booking from 10:00 to 11:00
    await query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status
       )
       VALUES ($1, $2, $3, $4, $5, 'CANCELLED', 'ONLINE', 400, 400, 60, 'RETURNED')`,
      [bCancelled, courtId, playerId, '2027-06-11T10:00:00+03:00', '2027-06-11T11:00:00+03:00']
    );

    // A CONFIRMED booking in the same slot succeeds because EXCLUDE only applies WHERE status = 'CONFIRMED'
    const res = await query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status
       )
       VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', 'ONLINE', 400, 400, 60, 'PAID')
       RETURNING id`,
      [bConfirmed, courtId, playerId, '2027-06-11T10:00:00+03:00', '2027-06-11T11:00:00+03:00']
    );
    assert.ok(res.rows[0].id);

    // CHECK (end_at > start_at)
    await assert.rejects(
      () =>
        query(
          `INSERT INTO bookings (
             booking_number, court_id, player_id, start_at, end_at, status, source,
             price_per_hour, total_price, deposit_amount, deposit_status
           )
           VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', 'ONLINE', 400, 400, 60, 'PAID')`,
          [bInvalidRange, courtId, playerId, '2027-06-11T12:00:00+03:00', '2027-06-11T12:00:00+03:00']
        ),
      (err) => {
        assert.equal(err.code, '23514');
        return true;
      }
    );

    // CHECK (duration is a multiple of 30 minutes): 45 minutes must fail
    await assert.rejects(
      () =>
        query(
          `INSERT INTO bookings (
             booking_number, court_id, player_id, start_at, end_at, status, source,
             price_per_hour, total_price, deposit_amount, deposit_status
           )
           VALUES ($1, $2, $3, $4, $5, 'CONFIRMED', 'ONLINE', 400, 300, 45, 'PAID')`,
          [bInvalidDuration, courtId, playerId, '2027-06-11T13:00:00+03:00', '2027-06-11T13:45:00+03:00']
        ),
      (err) => {
        assert.equal(err.code, '23514');
        return true;
      }
    );
  });
});
