import { pool } from '../../database/pool.js'
import { businessSlug, slugMatchesBusinessName } from './business.rules.js'

async function setUniqueBusinessSlug(client, businessId, name) {
  for (let attempt = 1; attempt <= 100; attempt += 1) {
    const suffix = `-${businessId}${attempt > 1 ? `-${attempt}` : ''}`
    const slug = businessSlug(name, suffix)
    await client.query('SAVEPOINT business_slug')
    try {
      await client.query('UPDATE businesses SET slug = $1 WHERE id = $2', [slug, businessId])
      await client.query('RELEASE SAVEPOINT business_slug')
      return slug
    } catch (error) {
      if (error.code !== '23505' || error.constraint !== 'businesses_slug_key' || attempt === 100) throw error
      await client.query('ROLLBACK TO SAVEPOINT business_slug')
      await client.query('RELEASE SAVEPOINT business_slug')
    }
  }
}

async function synchronizeBusinessSlug(businessId) {
  const client = await pool.connect()
  let transactionStarted = false
  try {
    await client.query('BEGIN')
    transactionStarted = true
    const business = await readOverview(client, businessId, true)
    if (business && !slugMatchesBusinessName(business.name, business.slug)) {
      business.slug = await setUniqueBusinessSlug(client, businessId, business.name)
      business.slugUpdated = true
    }
    await client.query('COMMIT')
    transactionStarted = false
    return business
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function readOverview(client, businessId, lock = false) {
  const { rows } = await client.query(
    `SELECT id, name, slug, plan, description, logo_data_url AS "logoDataUrl",
            logo_scale AS "logoScale", font_family AS "fontFamily",
            bonus_points_days AS "bonusPointsDays",
            referral_enabled AS "referralEnabled", referral_points AS "referralPoints",
            notification_points_enabled AS "notificationPointsEnabled", notification_points AS "notificationPoints",
            delivery_enabled AS "deliveryEnabled", addons_enabled AS "addonsEnabled",
            banner_data_url AS "bannerDataUrl", primary_color AS "primaryColor",
            secondary_color AS "secondaryColor", address, opening_hours AS "openingHours", whatsapp,
            subscription_due_at AS "subscriptionDueAt"
     FROM businesses WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [businessId],
  )
  return rows[0]
}

export async function getOverview(businessId) {
  const business = await readOverview(pool, businessId)
  if (business && !slugMatchesBusinessName(business.name, business.slug)) {
    return synchronizeBusinessSlug(businessId)
  }
  return business
}

export async function listVideos(businessId) {
  const { rows } = await pool.query('SELECT id, original_name AS name, size_bytes AS "sizeBytes" FROM business_videos WHERE business_id = $1 ORDER BY created_at, id', [businessId])
  return rows
}

export async function getPlan(businessId) {
  const { rows } = await pool.query('SELECT plan FROM businesses WHERE id = $1', [businessId])
  return rows[0]
}

export async function setBonusDays(businessId, days) {
  const { rows } = await pool.query(
    `WITH previous AS (SELECT bonus_points_days FROM businesses WHERE id = $2 FOR UPDATE)
     UPDATE businesses SET bonus_points_days = $1 FROM previous WHERE id = $2
     RETURNING businesses.bonus_points_days AS "bonusPointsDays",
       NOT (previous.bonus_points_days @> businesses.bonus_points_days AND previous.bonus_points_days <@ businesses.bonus_points_days) AS changed`,
    [days, businessId],
  )
  return rows[0]
}

export async function setReferrals(businessId, enabled, points) {
  const { rows } = await pool.query(
    `UPDATE businesses SET referral_enabled = $1, referral_points = $2 WHERE id = $3
     RETURNING referral_enabled AS "referralEnabled", referral_points AS "referralPoints"`,
    [enabled, points, businessId],
  )
  return rows[0]
}

export async function setNotificationPoints(businessId, enabled, points) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      `UPDATE businesses SET notification_points_enabled = $1, notification_points = $2 WHERE id = $3
       RETURNING notification_points_enabled AS "notificationPointsEnabled", notification_points AS "notificationPoints"`,
      [enabled, points, businessId],
    )
    if (!rows[0]) {
      await client.query('ROLLBACK')
      return null
    }
    let awarded = 0
    if (enabled) {
      const result = await client.query(
        `WITH awards AS (
           INSERT INTO notification_point_activations (customer_id, business_id, awarded_points)
           SELECT DISTINCT s.customer_id, s.business_id, $2::integer
           FROM push_subscriptions s JOIN customers c ON c.id = s.customer_id
           WHERE s.business_id = $1 AND c.role = 'customer' AND EXISTS (
             SELECT 1 FROM customer_orders o WHERE o.customer_id = s.customer_id
               AND o.business_id = s.business_id AND o.status <> 'cancelled'
           )
           ON CONFLICT (customer_id, business_id) DO UPDATE SET awarded_points = EXCLUDED.awarded_points
             WHERE notification_point_activations.awarded_points = 0
           RETURNING customer_id, business_id, awarded_points
         )
         INSERT INTO customer_business_points (customer_id, business_id, points)
         SELECT customer_id, business_id, awarded_points FROM awards
         ON CONFLICT (customer_id, business_id) DO UPDATE SET points = customer_business_points.points + EXCLUDED.points
         RETURNING customer_id`,
        [businessId, points],
      )
      awarded = result.rowCount
    }
    await client.query('COMMIT')
    return { ...rows[0], awarded }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function getReferralSetting(slug) {
  const { rows } = await pool.query('SELECT referral_enabled FROM businesses WHERE slug = $1', [slug])
  return rows[0]
}

export async function assignReferralCode(customerId, code) {
  const { rows } = await pool.query(
    'UPDATE customers SET referral_code = COALESCE(referral_code, $2) WHERE id = $1 RETURNING referral_code',
    [customerId, code],
  )
  return rows[0]?.referral_code
}

export async function updateBusiness(businessId, input) {
  const { name, description, address, openingHours, whatsapp, logoDataUrl, bannerDataUrl, primaryColor, secondaryColor, logoScale, fontFamily, deliveryEnabled, addonsEnabled } = input
  const client = await pool.connect()
  let transactionStarted = false
  try {
    await client.query('BEGIN')
    transactionStarted = true
    const { rows: current } = await client.query('SELECT name, slug FROM businesses WHERE id = $1 FOR UPDATE', [businessId])
    if (!current[0]) {
      await client.query('ROLLBACK')
      transactionStarted = false
      return null
    }
    const { rows } = await client.query(
      `UPDATE businesses SET name = $1, description = $2, address = $3,
         opening_hours = $4, whatsapp = $5, logo_data_url = $6,
         banner_data_url = $7, primary_color = $8, secondary_color = $9,
         logo_scale = $10, font_family = $11, delivery_enabled = $12, addons_enabled = $13
       WHERE id = $14
       RETURNING id, name, slug, plan, description, logo_data_url AS "logoDataUrl",
                 logo_scale AS "logoScale", font_family AS "fontFamily",
                 notification_points_enabled AS "notificationPointsEnabled", notification_points AS "notificationPoints",
                 banner_data_url AS "bannerDataUrl", primary_color AS "primaryColor",
                 secondary_color AS "secondaryColor", address, opening_hours AS "openingHours", whatsapp,
                 delivery_enabled AS "deliveryEnabled", addons_enabled AS "addonsEnabled"`,
      [name, description, address, openingHours, whatsapp, logoDataUrl, bannerDataUrl, primaryColor, secondaryColor, logoScale, fontFamily, deliveryEnabled, addonsEnabled, businessId],
    )
    const updated = rows[0]
    if (name !== current[0].name) updated.slug = await setUniqueBusinessSlug(client, businessId, name)
    await client.query('COMMIT')
    transactionStarted = false
    return updated
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function updateOption(businessId, field, column, value) {
  const { rows } = await pool.query(
    `UPDATE businesses SET ${column} = $1 WHERE id = $2 RETURNING ${column} AS "${field}"`,
    [value, businessId],
  )
  return rows[0]
}
