const bcrypt = require('bcrypt');
const { withTransaction, closePool } = require('../server/db');

const DEMO_PASSWORD = 'Password123';
const BCRYPT_ROUNDS = 10;

/**
 * Reset and seed the database with baseline Greater Cairo areas, sports,
 * demo users, venues, courts, closed periods, bookings, and payments.
 * Safe to run repeatedly (idempotent via TRUNCATE ... RESTART IDENTITY CASCADE).
 */
async function seedDatabase() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, BCRYPT_ROUNDS);

  await withTransaction(async (client) => {
    await client.query(`
      TRUNCATE TABLE
        otp_codes,
        complaints,
        favorites,
        reviews,
        payments,
        bookings,
        closed_periods,
        courts,
        venues,
        users,
        sports,
        areas,
        platform_settings
      RESTART IDENTITY CASCADE
    `);

    // Platform settings (default 10% commission)
    await client.query(
      `INSERT INTO platform_settings (key, value) VALUES ($1, $2)`,
      ['commission_rate', '10']
    );

    // 2 Greater Cairo areas
    const areasRes = await client.query(
      `INSERT INTO areas (name, name_ar, city, city_ar)
       VALUES
         ($1, $2, $3, $4),
         ($5, $6, $7, $8)
       RETURNING id, name`,
      [
        'Nasr City', 'مدينة نصر', 'Cairo', 'القاهرة',
        'Dokki', 'الدقي', 'Giza', 'الجيزة'
      ]
    );
    const nasrCityId = areasRes.rows[0].id;
    const dokkiId = areasRes.rows[1].id;

    // 6 sports from SRS
    const sportsData = [
      ['padel', 'Padel', 'بادل'],
      ['football', 'Football', 'كرة قدم'],
      ['volleyball', 'Volleyball', 'كرة طائرة'],
      ['tennis', 'Tennis', 'تنس'],
      ['table-tennis', 'Table Tennis', 'تنس طاولة'],
      ['basketball', 'Basketball', 'كرة سلة']
    ];
    const sportIds = {};
    for (const [slug, name, nameAr] of sportsData) {
      const res = await client.query(
        `INSERT INTO sports (slug, name, name_ar) VALUES ($1, $2, $3) RETURNING id`,
        [slug, name, nameAr]
      );
      sportIds[slug] = res.rows[0].id;
    }

    // 5 demo users: Super Admin, Support Admin, Moderator, Court Owner, Player
    const usersToInsert = [
      ['Super Admin', 'superadmin@slotify.eg', '01000000001', 'ADMIN', 'SUPER_ADMIN'],
      ['Support Admin', 'support@slotify.eg', '01000000002', 'ADMIN', 'SUPPORT_ADMIN'],
      ['Content Moderator', 'moderator@slotify.eg', '01000000003', 'ADMIN', 'MODERATOR'],
      ['Karim El-Masry', 'owner@slotify.eg', '01000000004', 'OWNER', null],
      ['Omar Hassan', 'player@slotify.eg', '01000000005', 'PLAYER', null]
    ];

    const userIds = {};
    for (const [name, email, mobile, role, adminType] of usersToInsert) {
      const res = await client.query(
        `INSERT INTO users (
           name, email, mobile, password_hash, date_of_birth, role, admin_type,
           is_verified, is_active, is_deleted
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, TRUE, FALSE)
         RETURNING id`,
        [name, email, mobile, passwordHash, '1998-05-15', role, adminType]
      );
      userIds[email] = res.rows[0].id;
    }

    const ownerId = userIds['owner@slotify.eg'];
    const playerId = userIds['player@slotify.eg'];

    // 2 venues
    const venuesRes = await client.query(
      `INSERT INTO venues (owner_id, area_id, name, name_ar, address)
       VALUES
         ($1, $2, $3, $4, $5),
         ($6, $7, $8, $9, $10)
       RETURNING id`,
      [
        ownerId, nasrCityId, 'Cairo Sports Hub', 'مركز القاهرة الرياضي', '14 Makram Ebeid St, Nasr City, Cairo',
        ownerId, dokkiId, 'Nile Padel & Turf Club', 'نادي النيل للبادل والملاعب', '28 Tahrir St, Dokki, Giza'
      ]
    );
    const hubVenueId = venuesRes.rows[0].id;
    const nileVenueId = venuesRes.rows[1].id;

    // 3 APPROVED courts
    const courtsRes = await client.query(
      `INSERT INTO courts (
         venue_id, sport_id, name, name_ar, price_per_hour, open_time, close_time, status
       )
       VALUES
         ($1, $2, $3, $4, $5, $6, $7, 'APPROVED'),
         ($8, $9, $10, $11, $12, $13, $14, 'APPROVED'),
         ($15, $16, $17, $18, $19, $20, $21, 'APPROVED')
       RETURNING id`,
      [
        hubVenueId, sportIds.padel, 'Padel Court A', 'ملعب بادل أ', 400.00, '08:00', '23:00',
        hubVenueId, sportIds.football, 'Football 5v5 Pitch', 'ملعب كرة قدم خماسي', 500.00, '09:00', '23:30',
        nileVenueId, sportIds.basketball, 'Nile Basketball Court', 'ملعب سلة النيل', 350.00, '10:00', '22:00'
      ]
    );
    const padelCourtId = courtsRes.rows[0].id;
    const footballCourtId = courtsRes.rows[1].id;
    const basketballCourtId = courtsRes.rows[2].id;

    // 1 maintenance closed period (tomorrow 12:00-13:00 Cairo time on basketball court)
    await client.query(
      `INSERT INTO closed_periods (court_id, start_at, end_at, reason)
       VALUES (
         $1,
         (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') + interval '1 day 12 hours') AT TIME ZONE 'Africa/Cairo',
         (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') + interval '1 day 13 hours') AT TIME ZONE 'Africa/Cairo',
         $2
       )`,
      [basketballCourtId, 'Scheduled court surface maintenance']
    );

    // 3 sample bookings (2 upcoming CONFIRMED, 1 past COMPLETED) + payments
    const booking1Res = await client.query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status, commission_rate, commission_amount
       )
       VALUES (
         $1, $2, $3,
         (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') + interval '1 day 18 hours') AT TIME ZONE 'Africa/Cairo',
         (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') + interval '1 day 19 hours') AT TIME ZONE 'Africa/Cairo',
         'CONFIRMED', 'ONLINE', 400.00, 400.00, 60.00, 'PAID', 10.00, 40.00
       )
       RETURNING id`,
      ['SLT-1001', padelCourtId, playerId]
    );
    await client.query(
      `INSERT INTO payments (booking_id, amount, method, status) VALUES ($1, $2, $3, $4)`,
      [booking1Res.rows[0].id, 60.00, 'CARD', 'SUCCESS']
    );

    const booking2Res = await client.query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status, commission_rate, commission_amount
       )
       VALUES (
         $1, $2, $3,
         (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') + interval '2 days 20 hours') AT TIME ZONE 'Africa/Cairo',
         (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') + interval '2 days 21 hours 30 minutes') AT TIME ZONE 'Africa/Cairo',
         'CONFIRMED', 'ONLINE', 500.00, 750.00, 112.50, 'PAID', 10.00, 75.00
       )
       RETURNING id`,
      ['SLT-1002', footballCourtId, playerId]
    );
    await client.query(
      `INSERT INTO payments (booking_id, amount, method, status) VALUES ($1, $2, $3, $4)`,
      [booking2Res.rows[0].id, 112.50, 'INSTAPAY', 'SUCCESS']
    );

    const booking3Res = await client.query(
      `INSERT INTO bookings (
         booking_number, court_id, player_id, start_at, end_at, status, source,
         price_per_hour, total_price, deposit_amount, deposit_status, commission_rate, commission_amount
       )
       VALUES (
         $1, $2, $3,
         (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') - interval '3 days' + interval '16 hours') AT TIME ZONE 'Africa/Cairo',
         (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') - interval '3 days' + interval '17 hours') AT TIME ZONE 'Africa/Cairo',
         'COMPLETED', 'ONLINE', 400.00, 400.00, 60.00, 'PAID', 10.00, 40.00
       )
       RETURNING id`,
      ['SLT-1003', padelCourtId, playerId]
    );
    await client.query(
      `INSERT INTO payments (booking_id, amount, method, status) VALUES ($1, $2, $3, $4)`,
      [booking3Res.rows[0].id, 60.00, 'VODAFONE_CASH', 'SUCCESS']
    );
  });
}

if (require.main === module) {
  seedDatabase()
    .then(async () => {
      console.log('Database seeded successfully.');
      await closePool();
    })
    .catch(async (err) => {
      console.error('Database seed failed:', err.message);
      await closePool();
      process.exit(1);
    });
}

module.exports = { seedDatabase, DEMO_PASSWORD };
