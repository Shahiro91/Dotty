import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createECDH, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { test } from 'node:test'
import jwt from 'jsonwebtoken'
import pg from 'pg'
import webPush from 'web-push'

test('push subscriptions and publication stay scoped to eligible customers and locals', { skip: !process.env.TEST_DATABASE_URL, timeout: 30000 }, async (t) => {
  const schema = `push_test_${randomBytes(8).toString('hex')}`
  const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const db = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` })
  let server
  t.after(async () => {
    if (server && server.exitCode === null) {
      server.kill()
      await once(server, 'exit')
    }
    await db.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  })

  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise((resolve) => socket.close(resolve))
  const secret = 'test-secret-with-at-least-32-characters'
  const vapid = webPush.generateVAPIDKeys()
  server = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, PGOPTIONS: `-c search_path=${schema}`,
      PGSSL: 'false', JWT_SECRET: secret, ADMIN_PASSWORD_1: 'admin-test-password', PORT: String(port),
      VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:test@example.test',
      NODE_OPTIONS: `--import ${new URL('./fixtures/push-mock.js', import.meta.url).href}`,
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  let output = ''
  server.stdout.on('data', (data) => { output += data })
  server.stderr.on('data', (data) => { output += data })
  const notifications = []
  server.on('message', (message) => notifications.push(message))
  const base = `http://127.0.0.1:${port}/api`
  async function request(path, token, body, method = 'POST') {
    const response = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() }
  }
  let ready = false
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Backend exited: ${output}`)
    try { await fetch(`${base}/health`); ready = true; break } catch { await new Promise((resolve) => setTimeout(resolve, 100)) }
  }
  assert.ok(ready, output)
  const { rows: [business] } = await db.query("INSERT INTO businesses (name, slug, plan) VALUES ('Local', 'local-test', 'vip_plus') RETURNING id")
  const { rows: [otherBusiness] } = await db.query("INSERT INTO businesses (name, slug) VALUES ('Otro', 'otro-test') RETURNING id")
  const { rows: [customer] } = await db.query("INSERT INTO customers (phone, role) VALUES ('11112222', 'customer') RETURNING id")
  const { rows: [otherCustomer] } = await db.query("INSERT INTO customers (phone, role) VALUES ('77778888', 'customer') RETURNING id")
  const { rows: [owner] } = await db.query("INSERT INTO customers (phone, role, business_id) VALUES ('33334444', 'local_owner', $1) RETURNING id", [business.id])
  const { rows: [basicOwner] } = await db.query("INSERT INTO customers (phone, role, business_id) VALUES ('55556666', 'local_owner', $1) RETURNING id", [otherBusiness.id])
  const token = jwt.sign({ sub: String(customer.id), phoneOnly: true }, secret)
  const otherCustomerToken = jwt.sign({ sub: String(otherCustomer.id), phoneOnly: true }, secret)
  const partnerToken = jwt.sign({ sub: String(owner.id) }, secret)
  const basicPartnerToken = jwt.sign({ sub: String(basicOwner.id) }, secret)
  const key = createECDH('prime256v1')
  key.generateKeys()
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/test',
    keys: { p256dh: key.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  }
  const otherKey = createECDH('prime256v1')
  otherKey.generateKeys()
  const otherSubscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/other',
    keys: { p256dh: otherKey.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  }
  const path = '/public/businesses/local-test/push'
  assert.equal((await request(`${path}/subscribe`, token, { subscription })).status, 403)
  const { rows: [order] } = await db.query(
    "INSERT INTO customer_orders (customer_id, business_id, total, points_awarded, items) VALUES ($1, $2, 1, 0, '[]') RETURNING id",
    [customer.id, business.id],
  )
  await db.query(
    "INSERT INTO customer_orders (customer_id, business_id, total, points_awarded, items) VALUES ($1, $2, 1, 0, '[]')",
    [otherCustomer.id, otherBusiness.id],
  )
  const waitForCount = async (count) => {
    for (let attempt = 0; attempt < 100 && notifications.length < count; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(notifications.length, count)
  }
  const firstSubscription = await request(`${path}/subscribe`, token, { subscription })
  assert.equal(firstSubscription.status, 200)
  assert.equal(firstSubscription.data.pointsAwarded, 0)
  await db.query('DELETE FROM notification_point_activations WHERE customer_id = $1 AND business_id = $2', [customer.id, business.id])
  assert.equal((await request('/public/businesses/otro-test/push/subscribe', token, { subscription })).status, 403)
  assert.equal((await request('/public/businesses/otro-test/push/subscribe', otherCustomerToken, { subscription: otherSubscription })).status, 200)
  assert.equal((await request(`${path}/status`, token, { endpoint: subscription.endpoint })).data.subscribed, true)
  const settingsPath = '/partner/notification-points'
  assert.equal((await request(settingsPath, token, { enabled: true, points: 40 }, 'PATCH')).status, 403)
  assert.equal((await request(settingsPath, partnerToken, { enabled: true, points: 0 }, 'PATCH')).status, 400)
  assert.equal((await request(settingsPath, partnerToken, { enabled: true, points: 100001 }, 'PATCH')).status, 400)
  const enabled = await request(settingsPath, partnerToken, { enabled: true, points: 40 }, 'PATCH')
  assert.equal(enabled.status, 200, `${JSON.stringify(enabled.data)} ${output}`)
  assert.equal(enabled.data.awarded, 1)
  const balance = async (customerId, businessId) => {
    const { rows } = await db.query('SELECT points FROM customer_business_points WHERE customer_id = $1 AND business_id = $2', [customerId, businessId])
    return rows[0]?.points || 0
  }
  assert.equal(await balance(customer.id, business.id), 40)
  assert.equal((await request(settingsPath, partnerToken, { enabled: true, points: 50 }, 'PATCH')).data.awarded, 0)
  assert.equal((await request(`${path}/unsubscribe`, token, { endpoint: subscription.endpoint })).status, 200)
  assert.equal((await request(`${path}/subscribe`, token, { subscription })).data.pointsAwarded, 0)
  assert.equal(await balance(customer.id, business.id), 40)

  await db.query(
    "INSERT INTO customer_orders (customer_id, business_id, total, points_awarded, items) VALUES ($1, $2, 1, 0, '[]')",
    [otherCustomer.id, business.id],
  )
  assert.equal((await request(`${path}/status`, otherCustomerToken, { endpoint: otherSubscription.endpoint })).data.incentivePoints, 50)
  const secondDevice = { ...otherSubscription, endpoint: 'https://fcm.googleapis.com/fcm/send/second-device' }
  const concurrent = await Promise.all([
    request(`${path}/subscribe`, otherCustomerToken, { subscription: otherSubscription }),
    request(`${path}/subscribe`, otherCustomerToken, { subscription: secondDevice }),
  ])
  assert.deepEqual(concurrent.map((result) => result.data.pointsAwarded).sort((a, b) => a - b), [0, 50])
  assert.equal(await balance(otherCustomer.id, business.id), 50)
  assert.equal((await request(settingsPath, basicPartnerToken, { enabled: true, points: 20 }, 'PATCH')).data.awarded, 1)
  assert.equal(await balance(otherCustomer.id, otherBusiness.id), 20)
  await request(`${path}/unsubscribe`, otherCustomerToken, { endpoint: otherSubscription.endpoint })
  await request(`${path}/unsubscribe`, otherCustomerToken, { endpoint: secondDevice.endpoint })

  const { rows: [thirdCustomer] } = await db.query("INSERT INTO customers (phone, role) VALUES ('99990000', 'customer') RETURNING id")
  const thirdToken = jwt.sign({ sub: String(thirdCustomer.id), phoneOnly: true }, secret)
  await db.query(
    "INSERT INTO customer_orders (customer_id, business_id, total, points_awarded, items) VALUES ($1, $2, 1, 0, '[]')",
    [thirdCustomer.id, business.id],
  )
  const thirdSubscription = { ...otherSubscription, endpoint: 'https://fcm.googleapis.com/fcm/send/third-device' }
  assert.equal((await request(settingsPath, partnerToken, { enabled: false, points: 50 }, 'PATCH')).status, 200)
  assert.equal((await request(`${path}/subscribe`, thirdToken, { subscription: thirdSubscription })).data.pointsAwarded, 0)
  await request(`${path}/unsubscribe`, thirdToken, { endpoint: thirdSubscription.endpoint })
  assert.equal((await request(settingsPath, partnerToken, { enabled: true, points: 50 }, 'PATCH')).data.awarded, 0)
  assert.equal((await request(`${path}/status`, thirdToken, { endpoint: thirdSubscription.endpoint })).data.incentivePoints, 0)
  assert.equal((await request(`${path}/subscribe`, thirdToken, { subscription: thirdSubscription })).data.pointsAwarded, 0)
  assert.equal(await balance(thirdCustomer.id, business.id), 0)
  await request(`${path}/unsubscribe`, thirdToken, { endpoint: thirdSubscription.endpoint })
  assert.equal((await request('/partner/notifications/custom', partnerToken, { message: '   ' })).status, 400)
  assert.equal((await request('/partner/notifications/custom', partnerToken, { message: 'x'.repeat(201) })).status, 400)
  assert.equal((await request('/partner/notifications/custom', basicPartnerToken, { message: 'Oferta' })).status, 403)
  const customNotification = await request('/partner/notifications/custom', partnerToken, { message: 'Oferta especial para vos' })
  assert.equal(customNotification.status, 200)
  assert.deepEqual(customNotification.data, { eligible: 1, sent: 1, failed: 0 })
  await waitForCount(1)
  assert.deepEqual(notifications[0], { endpoint: subscription.endpoint, payload: { title: 'Local', body: 'Oferta especial para vos', url: '/local/local-test' } })
  const reward = { name: 'Descuento', rewardType: 'discount', discountType: 'fixed', discountValue: 1, pointsCost: 1 }
  assert.equal((await request('/partner/rewards', partnerToken, reward)).status, 201)
  await waitForCount(2)
  assert.deepEqual(notifications[1], { endpoint: subscription.endpoint, payload: { title: 'Local', body: 'Nuevo canje: Descuento', url: '/local/local-test' } })
  assert.equal((await request('/partner/bonus-days', partnerToken, { days: [1, 2] }, 'PATCH')).status, 200)
  await waitForCount(3)
  assert.equal((await request('/partner/bonus-days', partnerToken, { days: [2, 1] }, 'PATCH')).status, 200)
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(notifications.length, 3)
  const importedReward = { ...reward, name: 'Importado' }
  assert.equal((await request('/partner/import-catalog', partnerToken, { rewards: [importedReward] })).status, 200)
  await waitForCount(4)
  assert.equal((await request('/partner/import-catalog', partnerToken, { rewards: [importedReward] })).status, 200)
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(notifications.length, 4)
  const { rows: [imported] } = await db.query("SELECT id FROM business_rewards WHERE business_id = $1 AND name = 'Importado'", [business.id])
  await db.query('UPDATE business_rewards SET is_available = FALSE WHERE id = $1', [imported.id])
  assert.equal((await request('/partner/import-catalog', partnerToken, { rewards: [importedReward] })).status, 200)
  await waitForCount(5)
  await db.query("UPDATE customer_orders SET status = 'cancelled' WHERE id = $1", [order.id])
  const ineligibleNotification = await request('/partner/notifications/custom', partnerToken, { message: 'Oferta' })
  assert.equal(ineligibleNotification.status, 200)
  assert.deepEqual(ineligibleNotification.data, { eligible: 0, sent: 0, failed: 0 })
  assert.equal((await request('/partner/rewards', partnerToken, { ...reward, name: 'Otro canje' })).status, 201)
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(notifications.length, 5)
  assert.equal((await request(`${path}/unsubscribe`, token, { endpoint: subscription.endpoint })).status, 200)
  assert.equal((await request(`${path}/status`, token, { endpoint: subscription.endpoint })).data.subscribed, false)
})
