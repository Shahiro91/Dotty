import { useEffect, useState } from 'react'
import { apiRequest } from '../lib/api.js'
import styles from './PushNotifications.module.css'

function decodeKey(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
  return Uint8Array.from(raw, (character) => character.charCodeAt(0))
}

export default function PushNotifications({ slug, token, orderId, onPointsAwarded }) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [awardedPoints, setAwardedPoints] = useState(0)
  const path = `/public/businesses/${encodeURIComponent(slug)}/push`

  useEffect(() => {
    setAwardedPoints(0)
  }, [path, token])

  useEffect(() => {
    setStatus(null)
    setError('')
    if (!window.isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return
    let active = true
    async function load() {
      try {
        const registration = await navigator.serviceWorker.register('/push-sw.js')
        const subscription = await registration.pushManager.getSubscription()
        const result = await apiRequest(`${path}/status`, { method: 'POST', token, body: { endpoint: subscription?.endpoint || '' } })
        if (active) setStatus(result)
      } catch (requestError) {
        if (active) setError(`No pudimos consultar las notificaciones: ${requestError.message}`)
      }
    }
    load()
    return () => { active = false }
  }, [path, token, orderId])

  async function enable() {
    setBusy(true)
    setError('')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('El navegador no permitió las notificaciones. Podés cambiarlo en sus ajustes.')
      const registration = await navigator.serviceWorker.ready
      let subscription = await registration.pushManager.getSubscription()
      if (subscription) {
        const currentKey = subscription.options.applicationServerKey
        const expected = decodeKey(status.publicKey)
        if (currentKey && (new Uint8Array(currentKey).length !== expected.length
          || new Uint8Array(currentKey).some((byte, index) => byte !== expected[index]))) {
          throw new Error('La configuración de notificaciones cambió. Borrá los datos de este sitio en el navegador y volvé a activarlas.')
        }
      } else {
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(status.publicKey) })
      }
      const result = await apiRequest(`${path}/subscribe`, { method: 'POST', token, body: { subscription: subscription.toJSON() } })
      setStatus((current) => ({ ...current, subscribed: true, incentivePoints: 0 }))
      setAwardedPoints(result.pointsAwarded)
      if (result.pointsAwarded) onPointsAwarded(result.points)
    } catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }

  if (!error && (!status?.enabled || (status.subscribed ? !awardedPoints : !status.eligible))) return null
  return <section className={styles.notifications} aria-label="Notificaciones del local">
    {status?.enabled && status.eligible && !status.subscribed && <>
      <div>
        <strong>¿Querés enterarte de los nuevos canjes y ofertas de este local?</strong>
        <p>Recibí novedades en este dispositivo.</p>
        {status.incentivePoints > 0 && <p>¡Sumá {status.incentivePoints} puntos al activar las notificaciones por primera vez!</p>}
      </div>
      <button type="button" disabled={busy} onClick={enable}>
        {busy ? 'Guardando...' : 'Activar notificaciones'}
      </button>
    </>}
    {status?.subscribed && awardedPoints > 0 && <p role="status">¡Sumaste {awardedPoints} puntos por activar las notificaciones!</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </section>
}
