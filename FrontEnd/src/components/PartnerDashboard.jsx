import { useEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowLeft, ArrowRight, BarChart3, Check, ChevronDown, ChevronRight, CircleDollarSign, Copy, CreditCard, Download, Eye, FileSpreadsheet, FolderOpen, GripVertical, History, ImagePlus, LoaderCircle, LogOut, Megaphone, Menu, MessageCircle, Package, Pencil, Plus, Printer, RefreshCw, Save, Sparkles, Store, ToggleLeft, ToggleRight, Trash2, Users, UserPlus, Volume2, VolumeX, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { apiRequest } from '../lib/api.js'
import { businessFontOptions, getBusinessFontVariables } from '../lib/businessStyle.js'
import { optimizeImageFile } from '../lib/image.js'
import { currency } from '../data/menu.js'
import CatalogImport from './CatalogImport.jsx'
import SupportButton from './SupportButton.jsx'
import AddonGroupsManager from './AddonGroupsManager.jsx'
import LocalStorefront from './LocalStorefront.jsx'
import styles from './PartnerDashboard.module.css'

const sections = [
  { id: 'store', label: 'Mi local', icon: Store },
  { id: 'products', label: 'Productos', icon: CircleDollarSign },
  { id: 'rewards', label: 'Canjes', icon: Check },
  { id: 'preview', label: 'Vista cliente', icon: Eye },
  { id: 'orders', label: 'Pedidos', icon: Package },
  { id: 'customers', label: 'Clientes', icon: Users },
  { id: 'stats', label: 'Estadísticas', icon: BarChart3 },
  { id: 'bonus-points', label: 'Puntos dobles', icon: Sparkles },
  { id: 'custom-notifications', label: 'Notificaciones personalizadas', icon: Megaphone },
  { id: 'referrals', label: 'Invitar amigos', icon: UserPlus },
  { id: 'catalog-import', label: 'Importar catálogo', icon: FileSpreadsheet },
  { id: 'billing', label: 'Suscripción', icon: CreditCard },
]

const weekDays = [
  { value: 1, label: 'Lunes' },
  { value: 2, label: 'Martes' },
  { value: 3, label: 'Miércoles' },
  { value: 4, label: 'Jueves' },
  { value: 5, label: 'Viernes' },
  { value: 6, label: 'Sábado' },
  { value: 0, label: 'Domingo' },
]

const orderStatuses = [
  { id: 'in_process', label: 'Pedidos entrantes' },
  { id: 'confirmed', label: 'Confirmados' },
  { id: 'sent', label: 'Enviados' },
  { id: 'cancelled', label: 'Cancelados' },
]
const mobileOrderLabels = { in_process: 'Entrantes', confirmed: 'Confirmados', sent: 'Enviados', cancelled: 'Cancelados' }

function playOrderTone(context) {
  if (context.state !== 'running') throw new Error('El navegador pausó el audio.')
  const start = context.currentTime
  const partials = [
    { frequency: 1568, volume: 0.2, decay: 0.6 },
    { frequency: 2650, volume: 0.08, decay: 0.4 },
    { frequency: 3950, volume: 0.04, decay: 0.25 },
  ]
  for (const { frequency, volume, decay } of partials) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(frequency, start)
    for (let repetition = 0; repetition < 3; repetition += 1) {
      const strike = start + repetition * 0.65
      gain.gain.setValueAtTime(0.0001, strike)
      gain.gain.exponentialRampToValueAtTime(volume, strike + 0.005)
      gain.gain.exponentialRampToValueAtTime(0.0001, strike + decay)
    }
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(start)
    oscillator.stop(start + 1.9)
  }
}

const planLabels = { basic: 'Básico', vip: 'VIP', vip_plus: 'VIP PLUS' }
const isVipPlan = (plan) => plan === 'vip' || plan === 'vip_plus'
const isValidHexColor = (value) => /^#[0-9a-fA-F]{6}$/.test(value)

const emptyProduct = { name: '', description: '', category: '', price: '', pointsPerUnit: '0', imageDataUrl: '', imageScale: 1, imagePositionX: 50, imagePositionY: 50 }
const emptyReward = { name: '', description: '', imageDataUrl: '', rewardType: 'product', discountType: 'fixed', discountScope: 'total', discountCategory: '', discountValue: '', pointsCost: '', availableDays: null }
const openingDayLabels = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const openingDayNames = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

function createEmptyOpeningSchedule() {
  return openingDayLabels.map((day) => ({ day, isOpen: false, firstStart: '', firstEnd: '', hasSecondShift: false, secondStart: '', secondEnd: '' }))
}

function parseOpeningSchedule(value) {
  if (!value) return createEmptyOpeningSchedule()
  const entries = value.split(' · ')
  if (entries.length !== openingDayLabels.length) return null
  const schedule = []
  for (const day of openingDayLabels) {
    const entry = entries.find((item) => item.startsWith(`${day}: `))
    if (!entry) return null
    const hours = entry.slice(day.length + 2)
    if (hours.toLowerCase() === 'cerrado') {
      schedule.push({ day, isOpen: false, firstStart: '', firstEnd: '', hasSecondShift: false, secondStart: '', secondEnd: '' })
      continue
    }
    const ranges = [...hours.matchAll(/(\d{2}:\d{2})–(\d{2}:\d{2})/g)]
    if (ranges.length < 1 || ranges.length > 2) return null
    schedule.push({
      day,
      isOpen: true,
      firstStart: ranges[0][1],
      firstEnd: ranges[0][2],
      hasSecondShift: ranges.length === 2,
      secondStart: ranges[1]?.[1] || '',
      secondEnd: ranges[1]?.[2] || '',
    })
  }
  return schedule
}

function serializeOpeningSchedule(schedule) {
  if (!schedule.some((day) => day.isOpen)) return ''
  return schedule.filter((day) => day.isOpen).map((day) => {
    const shifts = [`${day.firstStart}–${day.firstEnd}`]
    if (day.hasSecondShift) shifts.push(`${day.secondStart}–${day.secondEnd}`)
    return `${day.day}: ${shifts.join(' y ')}`
  }).concat(schedule.filter((day) => !day.isOpen).map((day) => `${day.day}: Cerrado`))
    .sort((left, right) => openingDayLabels.indexOf(left.slice(0, left.indexOf(':'))) - openingDayLabels.indexOf(right.slice(0, right.indexOf(':'))))
    .join(' · ')
}

function openingScheduleError(schedule) {
  for (const day of schedule) {
    if (!day.isOpen) continue
    if (!day.firstStart || !day.firstEnd || day.firstStart >= day.firstEnd) return `Completá correctamente el primer turno del ${day.day}.`
    if (day.hasSecondShift && (!day.secondStart || !day.secondEnd || day.secondStart >= day.secondEnd || day.secondStart < day.firstEnd)) {
      return `Revisá el segundo turno del ${day.day}: debe empezar después del primero.`
    }
  }
  return ''
}

function cropProductImage(imageDataUrl, imageScale, imagePositionX, imagePositionY) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const baseSize = Math.min(image.naturalWidth, image.naturalHeight)
      const cropSize = baseSize / imageScale
      const sourceX = (image.naturalWidth - baseSize) * imagePositionX / 100 + (baseSize - cropSize) / 2
      const sourceY = (image.naturalHeight - baseSize) * imagePositionY / 100 + (baseSize - cropSize) / 2
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(cropSize))
      canvas.height = Math.max(1, Math.round(cropSize))
      const context = canvas.getContext('2d')
      if (!context) {
        reject(new Error('No se pudo procesar el recorte de la foto.'))
        return
      }
      context.drawImage(image, sourceX, sourceY, cropSize, cropSize, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/webp', 0.88))
    }
    image.onerror = () => reject(new Error('No se pudo cargar la foto para recortarla.'))
    image.src = imageDataUrl
  })
}

function CategoryModeField({ idPrefix, value, onChange }) {
  const parts = Number(value)
  return <div className={styles.categoryMode}>
    <label className={styles.checkRow}>
      <input type="checkbox" checked={parts > 0} onChange={(event) => onChange(event.target.checked ? '2' : '0')} />
      <span>Se vende combinando gustos <small>(ej. pizza mitad y mitad)</small></span>
    </label>
    {parts > 0 && <>
      <small className={styles.addonRuleHelp}>El cliente tiene que elegir todas las partes para poder agregarlo al carrito: no se puede comprar una parte suelta. Cargá en cada producto el precio de una parte; el total es la suma de las partes elegidas.</small>
      <label className={styles.fieldLabel} htmlFor={`${idPrefix}-parts`}>¿En cuántas partes se divide?</label>
      <select className={styles.textInput} id={`${idPrefix}-parts`} value={value} onChange={(event) => onChange(event.target.value)}>
        {Array.from({ length: 11 }, (_, index) => index + 2).map((count) => <option key={count} value={count}>{count === 2 ? '2 (mitad y mitad)' : `${count} partes`}</option>)}
      </select>
    </>}
  </div>
}

function PartnerDashboard({ token, user, onSignOut }) {
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 900px)').matches)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const sectionStorageKey = `sabor-vivo-section-${user.id}`
  const [section, setSection] = useState(() => {
    const isMobileViewport = window.matchMedia('(max-width: 900px)').matches
    const savedSection = window.sessionStorage.getItem(sectionStorageKey)
    if (savedSection && sections.some((item) => item.id === savedSection)) return savedSection
    return isMobileViewport ? 'store' : 'orders'
  })
  const [business, setBusiness] = useState(null)
  const [colorDrafts, setColorDrafts] = useState({ primaryColor: '', secondaryColor: '' })
  const [openingHoursSchedule, setOpeningHoursSchedule] = useState(null)
  const [categories, setCategories] = useState([])
  const [categoryAddons, setCategoryAddons] = useState([])
  const [products, setProducts] = useState([])
  const [rewards, setRewards] = useState([])
  const [orders, setOrders] = useState([])
  const [billing, setBilling] = useState(null)
  const [customNotificationDraft, setCustomNotificationDraft] = useState('')
  const [shiftStartedAt, setShiftStartedAt] = useState(null)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [isStartingShift, setIsStartingShift] = useState(false)
  const [orderSoundEnabled, setOrderSoundEnabled] = useState(false)
  const [statistics, setStatistics] = useState(null)
  const [statisticsLoading, setStatisticsLoading] = useState(true)
  const [statisticsError, setStatisticsError] = useState('')
  const [customers, setCustomers] = useState([])
  const [productDraft, setProductDraft] = useState(emptyProduct)
  const [cropImageRatio, setCropImageRatio] = useState(1)
  const [rewardDraft, setRewardDraft] = useState(emptyReward)
  const [editingProductId, setEditingProductId] = useState(null)
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [editingCategory, setEditingCategory] = useState(null)
  const [isCreatingCategory, setIsCreatingCategory] = useState(false)
  const [categoryDraft, setCategoryDraft] = useState('')
  const [categoryPartsDraft, setCategoryPartsDraft] = useState('0')
  const [isReorderingCategories, setIsReorderingCategories] = useState(false)
  const [editingRewardId, setEditingRewardId] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isUploadingVideo, setIsUploadingVideo] = useState(false)
  const [busyCategory, setBusyCategory] = useState(null)
  const [busyOrderId, setBusyOrderId] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const cropDragRef = useRef(null)
  const draggedCategoryRef = useRef(null)
  const audioContextRef = useRef(null)
  const orderSoundEnabledRef = useRef(false)
  const knownOrderIdsRef = useRef(null)

  useEffect(() => () => {
    const context = audioContextRef.current
    if (context && context.state !== 'closed') {
      context.close().catch((error) => console.error('No se pudo cerrar el audio de pedidos:', error))
    }
  }, [])

  useEffect(() => {
    window.sessionStorage.setItem(sectionStorageKey, section)
  }, [section, sectionStorageKey])

  useEffect(() => {
    const intervalId = window.setInterval(() => setCurrentTime(Date.now()), 60_000)
    return () => window.clearInterval(intervalId)
  }, [])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 900px)')
    const updateViewport = (event) => {
      setIsMobile(event.matches)
      if (event.matches) {
        setIsMobileMenuOpen(false)
      }
    }
    mediaQuery.addEventListener('change', updateViewport)
    return () => mediaQuery.removeEventListener('change', updateViewport)
  }, [])

  useEffect(() => {
    let isCurrent = true
    setIsLoading(true)
    setError('')
    knownOrderIdsRef.current = null
    apiRequest('/partner/overview', { token })
      .then(async (overviewResult) => {
        if (overviewResult.business.slugUpdated) setMessage('El link de tu tienda se actualizó con el nombre actual. Compartí el nuevo link; los anteriores y sus códigos QR ya no funcionan.')
        if (!isCurrent) return
        setBusiness(overviewResult.business)
        setColorDrafts({
          primaryColor: overviewResult.business.primaryColor || '#c95031',
          secondaryColor: overviewResult.business.secondaryColor || '#58705e',
        })
        setOpeningHoursSchedule(parseOpeningSchedule(overviewResult.business.openingHours))
        setBilling(overviewResult.billing)
        if (overviewResult.billing.status === 'suspended' || overviewResult.billing.requiresInitialPayment) {
          setSection('billing')
          return
        }
        const [categoryResult, categoryAddonResult, productResult, rewardResult, orderResult, customerResult] = await Promise.all([
          apiRequest('/partner/categories', { token }),
          apiRequest('/partner/category-addons', { token }),
          apiRequest('/partner/products', { token }),
          apiRequest('/partner/rewards', { token }),
          apiRequest('/partner/orders', { token }),
          apiRequest('/partner/customers', { token }),
        ])
        if (!isCurrent) return
        setCategories(categoryResult.categories)
        setCategoryAddons(categoryAddonResult.addons)
        setProducts(productResult.products)
        setRewards(rewardResult.rewards)
        knownOrderIdsRef.current = new Set(orderResult.orders.map((order) => order.id))
        setOrders(orderResult.orders)
        setShiftStartedAt(orderResult.shiftStartedAt)
        setCustomers(customerResult.customers)
      })
      .catch((requestError) => { if (isCurrent) setError(requestError.message) })
      .finally(() => { if (isCurrent) setIsLoading(false) })
    return () => { isCurrent = false }
  }, [token])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('billing') !== 'return') return
    const paymentId = params.get('payment_id') || params.get('collection_id')
    window.history.replaceState(null, '', window.location.pathname)
    setSection('billing')
    if (!paymentId || paymentId === 'null') return
    apiRequest('/partner/billing/confirm', { method: 'POST', token, body: { paymentId } })
      .then((result) => {
        setBilling(result.billing)
        if (!result.billing.requiresInitialPayment) {
          window.location.reload()
          return
        }
        flash(result.applied ? '¡Pago recibido! Tu suscripción fue renovada.' : result.paymentStatus === 'approved' ? 'Este pago ya estaba registrado.' : 'Todavía no vemos el pago aprobado. Si ya pagaste, se va a acreditar en unos minutos.')
      })
      .catch((confirmError) => setError(confirmError.message))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  useEffect(() => {
    if (section !== 'billing' || isLoading || !billing) return
    let isCurrent = true
    function refreshBilling() {
      if (document.hidden) return
      apiRequest('/partner/billing', { token })
        .then((result) => {
          if (!isCurrent) return
          const wasRestricted = billing.requiresInitialPayment || billing.status === 'suspended'
          const isRestricted = result.billing.requiresInitialPayment || result.billing.status === 'suspended'
          if (wasRestricted && !isRestricted) {
            window.location.reload()
            return
          }
          setBilling(result.billing)
        })
        .catch((requestError) => { if (isCurrent) setError(requestError.message) })
    }
    document.addEventListener('visibilitychange', refreshBilling)
    return () => {
      isCurrent = false
      document.removeEventListener('visibilitychange', refreshBilling)
    }
  }, [token, section, isLoading, billing])

  useEffect(() => {
    if (isLoading || billing?.requiresInitialPayment) return
    let isCurrent = true
    apiRequest('/partner/stats', { token })
      .then((result) => { if (isCurrent) { setStatistics(result); setStatisticsError('') } })
      .catch((requestError) => { if (isCurrent) setStatisticsError(requestError.message) })
      .finally(() => { if (isCurrent) setStatisticsLoading(false) })
    return () => { isCurrent = false }
  }, [token, isLoading, billing?.requiresInitialPayment])

  const busyOrderIdRef = useRef(null)
  busyOrderIdRef.current = busyOrderId

  useEffect(() => {
    if (isLoading || billing?.requiresInitialPayment || billing?.status === 'suspended') return
    let isCurrent = true
    async function refreshOrders() {
      if (document.hidden) return
      try {
        const result = await apiRequest('/partner/orders', { token })
        // Evita pisar un cambio de estado en curso con datos anteriores.
        if (!isCurrent || document.hidden || busyOrderIdRef.current !== null) return
        const knownOrderIds = knownOrderIdsRef.current
        const hasNewOrder = knownOrderIds && result.orders.some((order) => order.status === 'in_process' && !knownOrderIds.has(order.id))
        if (knownOrderIds) {
          result.orders.forEach((order) => knownOrderIds.add(order.id))
        } else {
          knownOrderIdsRef.current = new Set(result.orders.map((order) => order.id))
        }
        setOrders(result.orders)
        setShiftStartedAt(result.shiftStartedAt)
        if (hasNewOrder && orderSoundEnabledRef.current) {
          try {
            playOrderTone(audioContextRef.current)
          } catch (soundError) {
            orderSoundEnabledRef.current = false
            setOrderSoundEnabled(false)
            setError(`No pudimos reproducir la alerta: ${soundError.message} Activá el sonido nuevamente.`)
          }
        }
        const customerResult = await apiRequest('/partner/customers', { token })
        if (isCurrent) setCustomers(customerResult.customers)
      } catch {
        // El próximo ciclo vuelve a intentarlo.
      }
    }
    const intervalId = window.setInterval(refreshOrders, 10_000)
    document.addEventListener('visibilitychange', refreshOrders)
    return () => {
      isCurrent = false
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', refreshOrders)
    }
  }, [token, isLoading, billing?.requiresInitialPayment, billing?.status])

  async function refreshStatistics() {
    setStatisticsLoading(true)
    setStatisticsError('')
    try {
      setStatistics(await apiRequest('/partner/stats', { token }))
    } catch (requestError) {
      setStatisticsError(requestError.message)
    } finally {
      setStatisticsLoading(false)
    }
  }

  async function refreshImportedCatalog() {
    const [categoryResult, productResult, rewardResult] = await Promise.all([
      apiRequest('/partner/categories', { token }),
      apiRequest('/partner/products', { token }),
      apiRequest('/partner/rewards', { token }),
    ])
    setCategories(categoryResult.categories)
    setProducts(productResult.products)
    setRewards(rewardResult.rewards)
  }

  function flash(text) {
    setMessage(text)
    window.setTimeout(() => setMessage(''), 2800)
  }

  async function sendCustomNotification(event) {
    event.preventDefault()
    const text = customNotificationDraft.trim()
    if (!text || text.length > 200) {
      setError('Escribí un mensaje de entre 1 y 200 caracteres.')
      return
    }
    setIsSaving(true)
    setError('')
    try {
      const result = await apiRequest('/partner/notifications/custom', { method: 'POST', token, body: { message: text } })
      if (result.eligible === 0) {
        flash('No hay clientes con pedidos y notificaciones push activas para este local.')
      } else {
        setCustomNotificationDraft('')
        flash(result.failed
          ? `Notificación enviada a ${result.sent} de ${result.eligible} dispositivos elegibles; no se pudo enviar al resto.`
          : `Notificación enviada a ${result.sent} dispositivos de clientes elegibles.`)
      }
    } catch (sendError) { setError(sendError.message) } finally { setIsSaving(false) }
  }

  const safeCropRatio = cropImageRatio || 1
  const cropStageWidth = Math.min(300, 300 * safeCropRatio)
  const cropWindowWidth = Math.min(1, 1 / safeCropRatio)
  const cropWindowHeight = Math.min(1, safeCropRatio)
  const cropShiftX = (50 - (productDraft.imagePositionX ?? 50)) * productDraft.imageScale * (1 - cropWindowWidth)
  const cropShiftY = (50 - (productDraft.imagePositionY ?? 50)) * productDraft.imageScale * (1 - cropWindowHeight)
  async function saveBusiness(event) {
    event.preventDefault()
    if (business.whatsapp && !/^\+?[0-9]{8,15}$/.test(business.whatsapp.replace(/[\s()-]/g, ''))) {
      setError('Ingresá un WhatsApp válido de 8 a 15 dígitos, con código de país.')
      return
    }
    if (!isValidHexColor(colorDrafts.primaryColor) || !isValidHexColor(colorDrafts.secondaryColor)) {
      setError('Ingresá colores hexadecimales válidos, por ejemplo #C95031.')
      return
    }
    if (!business.bannerDataUrl) {
      setError('Completá los campos obligatorios: falta cargar el banner de la página.')
      return
    }
    if (openingHoursSchedule) {
      const scheduleError = openingScheduleError(openingHoursSchedule)
      if (scheduleError) {
        setError(scheduleError)
        return
      }
    }
    setIsSaving(true)
    setError('')
    try {
      const result = await apiRequest('/partner/business', {
        method: 'PATCH', token,
        body: {
          name: business.name,
          description: business.description,
          address: business.address,
          openingHours: openingHoursSchedule ? serializeOpeningSchedule(openingHoursSchedule) : business.openingHours,
          whatsapp: business.whatsapp,
          logoDataUrl: business.logoDataUrl,
          logoScale: business.logoScale,
          bannerDataUrl: business.bannerDataUrl,
          primaryColor: business.primaryColor,
          secondaryColor: business.secondaryColor,
          fontFamily: business.fontFamily || 'original',
          deliveryEnabled: business.deliveryEnabled !== false,
          addonsEnabled: business.addonsEnabled !== false,
        },
      })
      setBusiness((current) => ({ ...result.business, promoVideos: current.promoVideos || [] }))
      setColorDrafts({ primaryColor: result.business.primaryColor, secondaryColor: result.business.secondaryColor })
      setOpeningHoursSchedule(parseOpeningSchedule(result.business.openingHours))
      flash(result.business.slug !== business.slug
        ? 'Perfil actualizado. El link cambió: compartí el nuevo con tus clientes.'
        : 'Perfil del local actualizado.')
    } catch (saveError) { setError(saveError.message) } finally { setIsSaving(false) }
  }

  async function uploadPromoVideo(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) {
      setError('Elegí un archivo MP4, WebM o MOV.')
      return
    }
    if (file.size > 30 * 1024 * 1024) {
      setError('Cada video puede ocupar hasta 30 MB.')
      return
    }
    setIsUploadingVideo(true)
    setError('')
    try {
      const result = await apiRequest('/partner/business/videos', {
        method: 'POST', token, rawBody: file,
        headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) },
      })
      setBusiness((current) => ({ ...current, promoVideos: [...(current.promoVideos || []), result.video] }))
      flash('Video agregado al carrusel.')
    } catch (uploadError) { setError(uploadError.message) } finally { setIsUploadingVideo(false) }
  }

  async function removePromoVideo(videoId) {
    try {
      await apiRequest(`/partner/business/videos/${videoId}`, { method: 'DELETE', token })
      setBusiness((current) => ({ ...current, promoVideos: (current.promoVideos || []).filter((video) => video.id !== videoId) }))
      flash('Video quitado del carrusel.')
    } catch (deleteError) { setError(deleteError.message) }
  }

  function toggleBonusDay(day) {
    const selectedDays = new Set(business.bonusPointsDays || [])
    if (selectedDays.has(day)) selectedDays.delete(day)
    else selectedDays.add(day)
    updateBusiness('bonusPointsDays', [...selectedDays].sort((first, second) => first - second))
  }

  async function saveBonusDays() {
    setIsSaving(true)
    setError('')
    try {
      const result = await apiRequest('/partner/bonus-days', {
        method: 'PATCH', token,
        body: { days: business.bonusPointsDays || [] },
      })
      setBusiness((current) => ({
        ...current,
        bonusPointsDays: result.bonusPointsDays,
        bonusPointsActiveToday: result.bonusPointsActiveToday,
      }))
      flash('Días de puntos dobles guardados.')
    } catch (saveError) { setError(saveError.message) } finally { setIsSaving(false) }
  }

  async function saveReferrals() {
    const points = Number(business.referralPoints)
    if (business.referralEnabled && (!Number.isInteger(points) || points < 1)) {
      setError('Ingresá cuántos puntos recibe quien invita (mínimo 1).')
      return
    }
    setIsSaving(true)
    setError('')
    try {
      const result = await apiRequest('/partner/referrals', {
        method: 'PATCH', token,
        body: { enabled: Boolean(business.referralEnabled), points: Number.isInteger(points) ? points : 0 },
      })
      setBusiness((current) => ({ ...current, ...result }))
      flash('Programa de invitar amigos guardado.')
    } catch (saveError) { setError(saveError.message) } finally { setIsSaving(false) }
  }

  async function saveProduct(event) {
    event.preventDefault()
    setIsSaving(true)
    setError('')
    const body = { ...productDraft, price: Number(productDraft.price), pointsPerUnit: Number(productDraft.pointsPerUnit) }
    try {
      if (body.imageDataUrl) {
        body.imageDataUrl = await cropProductImage(
          body.imageDataUrl,
          Number(body.imageScale) || 1,
          Number(body.imagePositionX ?? 50),
          Number(body.imagePositionY ?? 50),
        )
        body.imageScale = 1
        body.imagePositionX = 50
        body.imagePositionY = 50
      }
      const result = editingProductId
        ? await apiRequest(`/partner/products/${editingProductId}`, { method: 'PATCH', token, body })
        : await apiRequest('/partner/products', { method: 'POST', token, body })
      setProducts((current) => editingProductId
        ? current.map((product) => product.id === editingProductId ? result.product : product)
        : [result.product, ...current])
      setSelectedCategory(result.product.category)
      setProductDraft({ ...emptyProduct, category: result.product.category })
      setEditingProductId(null)
      flash(editingProductId ? 'Producto actualizado.' : 'Producto agregado.')
    } catch (saveError) { setError(saveError.message) } finally { setIsSaving(false) }
  }

  async function removeProduct(productId) {
    try {
      await apiRequest(`/partner/products/${productId}`, { method: 'DELETE', token })
      const remainingProducts = products.filter((product) => product.id !== productId)
      setProducts(remainingProducts)
      flash('Producto quitado del menú.')
    } catch (deleteError) { setError(deleteError.message) }
  }

  async function toggleProductAvailability(product) {
    setBusyCategory(`product-${product.id}`)
    setError('')
    try {
      const result = await apiRequest(`/partner/products/${product.id}/availability`, {
        method: 'PATCH', token, body: { isAvailable: !product.isAvailable },
      })
      setProducts((current) => current.map((item) => item.id === product.id ? result.product : item))
      flash(result.product.isAvailable ? 'Producto disponible en el menú.' : 'Producto marcado como no disponible.')
    } catch (requestError) { setError(requestError.message) } finally { setBusyCategory(null) }
  }

  async function saveCategory(event) {
    event.preventDefault()
    const nextName = categoryDraft.trim()
    if (!nextName || nextName.length > 60) {
      setError('El nombre de la categoría debe tener entre 1 y 60 caracteres.')
      return
    }
    const fractionalParts = Number(categoryPartsDraft)
    if (!Number.isInteger(fractionalParts) || (fractionalParts !== 0 && (fractionalParts < 2 || fractionalParts > 12))) {
      setError('Elegí venta tradicional o entre 2 y 12 partes combinables.')
      return
    }
    setBusyCategory(editingCategory)
    setError('')
    try {
      const result = await apiRequest('/partner/categories', {
        method: 'PATCH', token,
        body: { currentName: editingCategory, name: nextName, fractionalParts },
      })
      setCategories(result.categories)
      setProducts((current) => current.map((product) => product.category === editingCategory ? { ...product, category: nextName } : product))
      setSelectedCategory((current) => current === editingCategory ? nextName : current)
      setProductDraft((current) => current.category === editingCategory ? { ...current, category: nextName } : current)
      setEditingCategory(null)
      setCategoryDraft('')
      setCategoryPartsDraft('0')
      flash('Categoría actualizada.')
    } catch (saveError) { setError(saveError.message) } finally { setBusyCategory(null) }
  }

  async function createCategory(event) {
    event.preventDefault()
    const name = categoryDraft.trim()
    if (!name || name.length > 60) {
      setError('El nombre de la categoría debe tener entre 1 y 60 caracteres.')
      return
    }
    setIsSaving(true)
    setError('')
    try {
      const result = await apiRequest('/partner/categories', { method: 'POST', token, body: { name, fractionalParts: Number(categoryPartsDraft) } })
      setCategories(result.categories)
      setCategoryDraft('')
      setCategoryPartsDraft('0')
      setIsCreatingCategory(false)
      flash('Categoría creada.')
    } catch (saveError) { setError(saveError.message) } finally { setIsSaving(false) }
  }

  async function removeCategory(category) {
    const fallbackCategory = category.toLocaleLowerCase('es') === 'general' ? 'Sin categoría' : 'General'
    const productCount = products.filter((product) => product.category === category).length
    const confirmation = productCount
      ? `¿Eliminar la categoría "${category}"? Sus ${productCount} productos se moverán a "${fallbackCategory}".`
      : `¿Eliminar la categoría vacía "${category}"?`
    if (!window.confirm(confirmation)) return
    setBusyCategory(category)
    setError('')
    try {
      const result = await apiRequest('/partner/categories', { method: 'DELETE', token, body: { name: category } })
      setCategories(result.categories)
      setProducts((current) => current.map((product) => product.category === category ? { ...product, category: fallbackCategory } : product))
      setSelectedCategory(null)
      setEditingCategory(null)
      setCategoryDraft('')
      flash(result.productsMoved > 0 ? `Productos movidos a ${fallbackCategory}.` : 'Categoría eliminada.')
    } catch (deleteError) { setError(deleteError.message) } finally { setBusyCategory(null) }
  }

  async function moveCategory(name, targetIndex) {
    if (isReorderingCategories || isCreatingCategory || editingCategory || busyCategory || isSaving) return
    const sourceIndex = categories.findIndex((category) => category.name === name)
    if (sourceIndex < 0 || targetIndex < 0 || targetIndex >= categories.length || sourceIndex === targetIndex) return
    const ordered = [...categories]
    ordered.splice(targetIndex, 0, ordered.splice(sourceIndex, 1)[0])
    setIsReorderingCategories(true)
    setError('')
    setMessage('')
    try {
      const result = await apiRequest('/partner/categories/order', { method: 'PUT', token, body: { categories: ordered.map((category) => category.name) } })
      setCategories(result.categories)
      flash('Orden de categorías actualizado.')
    } catch (requestError) { setError(requestError.message) } finally { setIsReorderingCategories(false) }
  }

  async function saveReward(event) {
    event.preventDefault()
    setIsSaving(true)
    setError('')
    const isDiscount = rewardDraft.rewardType === 'discount'
    if (Array.isArray(rewardDraft.availableDays) && rewardDraft.availableDays.length === 0) {
      setError('Elegí al menos un día para el canje o desmarcá "Solo en días específicos".')
      setIsSaving(false)
      return
    }
    const body = {
      ...rewardDraft,
      productId: (rewardDraft.rewardType === 'product' || (isDiscount && rewardDraft.discountScope === 'product')) && rewardDraft.productId ? Number(rewardDraft.productId) : null,
      discountScope: isDiscount ? rewardDraft.discountScope || 'total' : 'total',
      discountCategory: isDiscount && rewardDraft.discountScope === 'category' ? rewardDraft.discountCategory : '',
      discountValue: rewardDraft.rewardType === 'discount' ? Number(rewardDraft.discountValue) : 0,
      pointsCost: Number(rewardDraft.pointsCost),
      availableDays: Array.isArray(rewardDraft.availableDays) && rewardDraft.availableDays.length ? rewardDraft.availableDays : null,
    }
    try {
      const result = editingRewardId
        ? await apiRequest(`/partner/rewards/${editingRewardId}`, { method: 'PATCH', token, body })
        : await apiRequest('/partner/rewards', { method: 'POST', token, body })
      setRewards((current) => editingRewardId
        ? current.map((reward) => reward.id === editingRewardId ? result.reward : reward)
        : [result.reward, ...current])
      setRewardDraft(emptyReward)
      setEditingRewardId(null)
      flash(editingRewardId ? 'Canje actualizado.' : 'Canje agregado.')
    } catch (saveError) { setError(saveError.message) } finally { setIsSaving(false) }
  }

  async function removeReward(rewardId) {
    try {
      await apiRequest(`/partner/rewards/${rewardId}`, { method: 'DELETE', token })
      setRewards((current) => current.filter((reward) => reward.id !== rewardId))
      flash('Canje quitado.')
    } catch (deleteError) { setError(deleteError.message) }
  }

  async function startNewShift() {
    const pending = boardOrders.filter((order) => order.status === 'in_process').length
    const confirmed = boardOrders.filter((order) => order.status === 'confirmed').length
    const warning = `${pending ? ` Tenés ${pending} pedido${pending === 1 ? '' : 's'} entrante${pending === 1 ? '' : 's'} que se ${pending === 1 ? 'cancelará' : 'cancelarán'} automáticamente (se revierten los puntos y canjes).` : ''}${confirmed ? ` ${confirmed} confirmado${confirmed === 1 ? '' : 's'} también se ${confirmed === 1 ? 'quitará' : 'quitarán'} del tablero.` : ''}`
    if (!window.confirm(`¿Comenzar una nueva jornada? El tablero quedará vacío.${warning} Los pedidos siguen guardados en el historial.`)) return
    setIsStartingShift(true)
    setError('')
    try {
      const result = await apiRequest('/partner/orders/new-shift', { method: 'POST', token })
      setShiftStartedAt(result.shiftStartedAt)
      if (result.cancelledOrderIds?.length) setOrders((current) => current.map((order) => result.cancelledOrderIds.includes(order.id) ? { ...order, status: 'cancelled' } : order))
      flash('Nueva jornada iniciada. Los pedidos anteriores están en el historial.')
    } catch (shiftError) { setError(shiftError.message) } finally { setIsStartingShift(false) }
  }

  async function toggleOrderSound() {
    if (orderSoundEnabledRef.current) {
      orderSoundEnabledRef.current = false
      setOrderSoundEnabled(false)
      return
    }
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext
      if (!AudioContext) throw new Error('Tu navegador no admite audio para las alertas.')
      if (!audioContextRef.current || audioContextRef.current.state === 'closed') audioContextRef.current = new AudioContext()
      await audioContextRef.current.resume()
      playOrderTone(audioContextRef.current)
      orderSoundEnabledRef.current = true
      setOrderSoundEnabled(true)
      setError('')
    } catch (soundError) {
      setError(`No pudimos activar el sonido: ${soundError.message}`)
    }
  }

  async function changeOrderStatus(order, status) {
    if (status === 'cancelled' && !window.confirm(`¿Cancelar el pedido #${order.id}? Se restarán ${order.pointsAwarded} puntos al cliente.`)) return
    setBusyOrderId(order.id)
    setError('')
    try {
      await apiRequest(`/partner/orders/${order.id}`, { method: 'PATCH', token, body: { status } })
      setOrders((current) => current.map((item) => item.id === order.id ? { ...item, status } : item))
      await refreshStatistics()
      flash(status === 'cancelled' ? 'Pedido cancelado y puntos revertidos.' : status === 'confirmed' ? 'Pedido confirmado. Ya podés avisarle al cliente.' : 'Pedido marcado como enviado.')
    } catch (statusError) { setError(statusError.message) } finally { setBusyOrderId(null) }
  }

  async function selectImage(event, onImage) {
    const [file] = event.target.files || []
    if (!file) return
    try {
      onImage(await optimizeImageFile(file))
      setError('')
    } catch (imageError) { setError(imageError.message) }
    event.target.value = ''
  }

  function startProductImageDrag(event) {
    if (event.button !== 0 || event.target.closest('button')) return
    const stage = event.currentTarget
    const { width: stageWidth, height: stageHeight } = stage.getBoundingClientRect()
    cropDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      positionX: productDraft.imagePositionX,
      positionY: productDraft.imagePositionY,
      overflowX: stageWidth * productDraft.imageScale * (1 - cropWindowWidth),
      overflowY: stageHeight * productDraft.imageScale * (1 - cropWindowHeight),
    }
    stage.setPointerCapture(event.pointerId)
  }

  function moveProductImage(event) {
    const drag = cropDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const positionX = drag.overflowX ? drag.positionX - ((event.clientX - drag.startX) / drag.overflowX) * 100 : drag.positionX
    const positionY = drag.overflowY ? drag.positionY - ((event.clientY - drag.startY) / drag.overflowY) * 100 : drag.positionY
    setProductDraft((current) => ({
      ...current,
      imagePositionX: Math.max(0, Math.min(100, positionX)),
      imagePositionY: Math.max(0, Math.min(100, positionY)),
    }))
  }

  function stopProductImageDrag() {
    cropDragRef.current = null
  }

  function updateBusiness(field, value) {
    setBusiness((current) => ({ ...current, [field]: value }))
  }

  function updateColor(field, value) {
    setColorDrafts((current) => ({ ...current, [field]: value }))
    if (isValidHexColor(value)) updateBusiness(field, value)
  }

  async function toggleBusinessOption(field, value) {
    setIsSaving(true)
    setError('')
    try {
      const result = await apiRequest('/partner/business/options', { method: 'PATCH', token, body: { [field]: value } })
      setBusiness((current) => ({ ...current, ...result.business }))
      flash(value ? 'Opción activada.' : 'Opción desactivada.')
    } catch (requestError) { setError(requestError.message) } finally { setIsSaving(false) }
  }

  function startEditingProduct(product) {
    setEditingProductId(product.id)
    setSelectedCategory(product.category)
    setProductDraft({ ...product, price: String(product.price), pointsPerUnit: String(product.pointsPerUnit), imageScale: product.imageScale || 1, imagePositionX: product.imagePositionX ?? 50, imagePositionY: product.imagePositionY ?? 50 })
    setSection('products')
  }

  function startEditingCategory(category) {
    setEditingCategory(category.name)
    setCategoryDraft(category.name)
    setCategoryPartsDraft(String(category.fractionalParts || 0))
    setIsCreatingCategory(false)
  }

  function startEditingReward(reward) {
    setEditingRewardId(reward.id)
    const linkedProduct = products.find((product) => String(product.id) === String(reward.productId))
    setRewardDraft({
      ...emptyReward,
      ...reward,
      category: linkedProduct?.category || '',
      productId: linkedProduct ? String(linkedProduct.id) : '',
      discountValue: reward.discountValue ? String(reward.discountValue) : '',
      pointsCost: String(reward.pointsCost),
    })
    setSection('rewards')
  }

  const categoryProducts = products.filter((product) => product.category === selectedCategory)

  const boardOrders = shiftStartedAt ? orders.filter((order) => new Date(order.createdAt) >= new Date(shiftStartedAt)) : orders
  const incomingOrderCount = boardOrders.filter((order) => order.status === 'in_process').length
  const isPastGracePeriod = billing && currentTime > new Date(billing.graceEndsAt).getTime()
  const isInGracePeriod = billing && currentTime > new Date(billing.dueAt).getTime() && !isPastGracePeriod
  const isSuspended = billing?.status === 'suspended' || isPastGracePeriod
  const isPaymentRequired = billing?.requiresInitialPayment === true
  const visibleSections = isSuspended || isPaymentRequired
    ? sections.filter((item) => item.id === 'billing')
    : sections
  const daysToDue = billing ? calendarDaysBetween(new Date(currentTime), new Date(billing.dueAt)) : null
  const billingAlert = !billing || isSuspended ? '' : billing.status === 'grace'
    ? `Tu suscripción venció. Tenés hasta el ${formatLongDate(billing.graceEndsAt)} para pagar; después tu cuenta se suspende.`
    : isInGracePeriod ? `Tu suscripción venció. Tenés hasta el ${formatLongDate(billing.graceEndsAt)} para pagar; después tu cuenta se suspende.`
      : daysToDue <= 5 ? `Tu suscripción vence ${daysToDue <= 0 ? 'hoy' : daysToDue === 1 ? 'mañana' : `en ${daysToDue} días`} (${formatLongDate(billing.dueAt)}).` : ''

  if (isLoading) return <main className={styles.loading}><LoaderCircle size={21} className={styles.spinner} /> Preparando el panel del local...</main>
  if (!business) return <main className={styles.loading}><p>{error || 'No encontramos el local de esta cuenta.'}</p><button className={styles.logoutButton} type="button" onClick={onSignOut}><LogOut size={16} /> Cerrar sesión</button></main>

  return (
    <main className={styles.shell} style={{ ...getBusinessFontVariables(business.fontFamily), '--store-primary': business.primaryColor || '#c95031', '--store-secondary': business.secondaryColor || '#58705e', '--logo-scale': business.logoScale || 1 }}>
      <aside className={styles.sidebar}>
        <div className={styles.mobileSidebarHeader}>
          <a className={styles.brand} href={`/local/${business.slug}`} target="_blank" rel="noreferrer">
            <span className={styles.brandMark}>{business.logoDataUrl ? <img src={business.logoDataUrl} alt="" /> : <Store size={18} />}</span>
            <span><strong>{business.name}</strong><small>Panel del local</small></span>
          </a>
          <SupportButton token={token} />
          <button className={styles.mobileMenuToggle} type="button" aria-label={`${isMobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}${incomingOrderCount ? `, ${incomingOrderCount} pedido${incomingOrderCount === 1 ? '' : 's'} entrante${incomingOrderCount === 1 ? '' : 's'}` : ''}`} aria-expanded={isMobileMenuOpen} onClick={() => setIsMobileMenuOpen((open) => !open)}>
            {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            {incomingOrderCount > 0 && <span className={styles.mobileMenuCount} aria-hidden="true">{incomingOrderCount}</span>}
          </button>
        </div>
        <span className={styles.sidebarLabel}>GESTIÓN</span>
        <nav className={`${styles.navigation} ${isMobileMenuOpen ? styles.navigationOpen : ''}`} aria-label="Secciones del panel">
          {visibleSections.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`${styles.navItem} ${section === id ? styles.navActive : ''}`} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => { setSection(id); setIsMobileMenuOpen(false) }}>
              <Icon size={17} /><span className={styles.navLabel}>{label}</span>
              {(id === 'bonus-points' || id === 'catalog-import') && <span className={styles.navVip}>VIP</span>}
              {id === 'custom-notifications' && <span className={styles.navVipPlus}>PLUS</span>}
              {id === 'orders' && incomingOrderCount > 0 && <span className={styles.navCount}>{incomingOrderCount}</span>}
            </button>
          ))}
        </nav>
        <div className={styles.sidebarBottom}>
          <span className={styles.planPill}>Plan {planLabels[business.plan] || 'Básico'}</span>
          <span className={styles.ownerName}>{user.firstName} {user.lastName}</span>
          <button className={styles.logoutButton} type="button" onClick={onSignOut}><LogOut size={16} /> Cerrar sesión</button>
        </div>
      </aside>

      <section className={styles.content}>
        <header className={styles.topbar}>
          <div><span className={styles.eyebrow}>{business.name}</span><h1>{sections.find((item) => item.id === section)?.label}</h1></div>
          {section === 'store' && <button className={styles.topbarSaveButton} type="submit" form="business-settings-form" disabled={isSaving}><Save size={16} /> {isSaving ? 'Guardando...' : 'Guardar cambios'}</button>}
        </header>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {message && <p className={styles.toast} role="status">{message}</p>}
        {billingAlert && section !== 'billing' && <button type="button" className={styles.billingAlert} onClick={() => setSection('billing')}><AlertCircle size={16} /> {billingAlert} <strong>Ver suscripción</strong></button>}

        {section === 'billing' && <BillingPanel token={token} billing={billing} setBilling={setBilling} onPlanChange={(plan) => setBusiness((current) => ({ ...current, plan }))} isSuspended={isSuspended} onError={setError} />}
        {section === 'orders' && <>
          <div className={styles.ordersToolbar}>
            <button type="button" className={styles.shiftButton} disabled={isStartingShift} onClick={startNewShift}>{isStartingShift ? <LoaderCircle size={15} className={styles.spinner} /> : <RefreshCw size={15} />} Nueva jornada</button>
            <button type="button" className={styles.historyButton} onClick={() => setIsHistoryOpen(true)}><History size={15} /> Historial</button>
            <button type="button" className={styles.historyButton} aria-pressed={orderSoundEnabled} onClick={toggleOrderSound}>{orderSoundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />} {orderSoundEnabled ? 'Sonido activado' : 'Activar sonido'}</button>
          </div>
          <p className={styles.orderSoundHint}>Activá el sonido para recibir una alerta por pedidos nuevos mientras el panel esté visible. Se desactiva al recargar la página.</p>
          <OrdersBoard orders={boardOrders} businessName={business.name} busyOrderId={busyOrderId} onChangeStatus={changeOrderStatus} isMobile={isMobile} />
          {isHistoryOpen && <OrderHistory orders={orders} onClose={() => setIsHistoryOpen(false)} />}
        </>}
        {section === 'stats' && <StatisticsDashboard data={statistics} isLoading={statisticsLoading} error={statisticsError} onRefresh={refreshStatistics} />}
        {section === 'catalog-import' && <CatalogImport token={token} plan={business.plan} onImported={refreshImportedCatalog} />}
        {section === 'store' && <ShareLink slug={business.slug} onError={setError} />}
        {section === 'store' && <NotificationPointsSettings token={token} business={business} onSaved={(result) => setBusiness((current) => ({ ...current, notificationPointsEnabled: result.notificationPointsEnabled, notificationPoints: result.notificationPoints }))} onError={setError} onMessage={flash} />}
        {section === 'store' && <section className={styles.optionToggleCard}>
          <div><strong>Envíos a domicilio</strong><small>Si lo desactivás, los clientes solo podrán elegir retiro en el local.</small></div>
          <label className={styles.switchRow}>
            <span className={styles.switchLabel}>{business.deliveryEnabled !== false ? 'Activado' : 'Desactivado'}</span>
            <input className={styles.switchInput} type="checkbox" checked={business.deliveryEnabled !== false} disabled={isSaving} onChange={(event) => toggleBusinessOption('deliveryEnabled', event.target.checked)} aria-label="Activar envíos a domicilio" />
            <span className={styles.switchTrack} />
          </label>
        </section>}
        {section === 'store' && <form id="business-settings-form" className={styles.settingsGrid} onSubmit={saveBusiness}>
          <section className={styles.formSection}>
            <div className={styles.sectionHeading}><h2>Identidad y página</h2><p>Estos datos se muestran en la página pública de tu local.</p></div>
            <label className={styles.fieldLabel} htmlFor="business-name">Nombre del local</label>
            <input className={styles.textInput} id="business-name" maxLength={100} value={business.name} onChange={(event) => updateBusiness('name', event.target.value)} required />
            <small>Al cambiar el nombre y guardar, puede cambiar el link de tu tienda. Si cambia, los links y códigos QR anteriores dejarán de apuntar a tu local; compartí el nuevo.</small>
            <label className={styles.fieldLabel} htmlFor="business-description">Descripción</label>
            <textarea className={styles.textArea} id="business-description" maxLength={1000} rows={3} value={business.description} onChange={(event) => updateBusiness('description', event.target.value)} />
            <label className={styles.fieldLabel} htmlFor="business-address">Dirección</label>
            <input className={styles.textInput} id="business-address" maxLength={200} value={business.address} onChange={(event) => updateBusiness('address', event.target.value)} />
            <OpeningHoursEditor value={business.openingHours} schedule={openingHoursSchedule} isMobile={isMobile} onChange={setOpeningHoursSchedule} />
            <label className={styles.fieldLabel} htmlFor="business-whatsapp">WhatsApp</label>
            <input className={styles.textInput} id="business-whatsapp" type="tel" maxLength={20} value={business.whatsapp} onChange={(event) => updateBusiness('whatsapp', event.target.value)} />
            <small>Este número recibe los pedidos. Incluí el código de país, por ejemplo +54 9 11 1234 5678. No cambia el email de acceso.</small>
          </section>
          <section className={styles.formSection}>
            <div className={styles.sectionHeading}><h2>Portada y colores</h2><p>El banner encabeza tu web; el primario marca títulos y botones, el secundario resalta puntos y detalles.</p></div>
            <label className={styles.fieldLabel} htmlFor="business-banner">Banner de la página <span className={styles.requiredMark}>Obligatorio</span></label>
            <label className={styles.bannerPreview} htmlFor="business-banner">
              {business.bannerDataUrl ? <img src={business.bannerDataUrl} alt="Vista previa del banner" /> : <span><ImagePlus size={19} /> Subir foto de banner</span>}
              {business.bannerDataUrl && <span className={styles.bannerChange}><ImagePlus size={15} /> Cambiar banner</span>}
            </label>
            <input className={styles.fileInput} id="business-banner" type="file" accept="image/*" onChange={(event) => selectImage(event, (image) => updateBusiness('bannerDataUrl', image))} />
            {!business.bannerDataUrl && <p className={styles.bannerRequired}>Subí una foto para poder guardar el perfil.</p>}

            <label className={styles.fieldLabel} htmlFor="business-promo-video-file">Videos debajo de los puntos</label>
            <input className={styles.fileInput} id="business-promo-video-file" type="file" accept="video/mp4,video/webm,video/quicktime" onChange={uploadPromoVideo} disabled={isUploadingVideo || (business.promoVideos || []).length >= 5} />
            <small className={styles.logoHelp}>Subí hasta 5 videos MP4, WebM o MOV. Cada uno puede ocupar hasta 30 MB y el total del local hasta 90 MB. En celulares, el carrusel avanza al terminar cada video.</small>
            {(business.promoVideos || []).length > 0 && <ul className={styles.promoVideoList}>{business.promoVideos.map((video) => <li key={video.id}><span>{video.name}<small>{(video.sizeBytes / 1024 / 1024).toFixed(1)} MB</small></span><button className={styles.textButton} type="button" onClick={() => removePromoVideo(video.id)}>Quitar</button></li>)}</ul>}
            {isUploadingVideo && <small className={styles.logoHelp}>Subiendo video...</small>}
            <div className={styles.colorFields}>
              <div className={styles.colorField}>
                <label className={styles.fieldLabel} htmlFor="business-primary-color">Color primario</label>
                <div className={styles.colorControl}>
                  <input type="color" aria-label="Elegir color primario" value={business.primaryColor || '#c95031'} onChange={(event) => updateColor('primaryColor', event.target.value)} />
                  <input id="business-primary-color" type="text" value={colorDrafts.primaryColor} onChange={(event) => updateColor('primaryColor', event.target.value)} maxLength={7} pattern="#[0-9a-fA-F]{6}" title="Ingresá un color hexadecimal de 6 dígitos, por ejemplo #C95031." aria-describedby="primary-color-hint" aria-invalid={!isValidHexColor(colorDrafts.primaryColor)} spellCheck={false} required />
                </div>
                <small id="primary-color-hint">{isValidHexColor(colorDrafts.primaryColor) ? 'Títulos y botones principales. Formato: #C95031.' : 'Ingresá # seguido de 6 dígitos hexadecimales.'}</small>
              </div>
              <div className={styles.colorField}>
                <label className={styles.fieldLabel} htmlFor="business-secondary-color">Color secundario</label>
                <div className={styles.colorControl}>
                  <input type="color" aria-label="Elegir color secundario" value={business.secondaryColor || '#58705e'} onChange={(event) => updateColor('secondaryColor', event.target.value)} />
                  <input id="business-secondary-color" type="text" value={colorDrafts.secondaryColor} onChange={(event) => updateColor('secondaryColor', event.target.value)} maxLength={7} pattern="#[0-9a-fA-F]{6}" title="Ingresá un color hexadecimal de 6 dígitos, por ejemplo #58705E." aria-describedby="secondary-color-hint" aria-invalid={!isValidHexColor(colorDrafts.secondaryColor)} spellCheck={false} required />
                </div>
                <small id="secondary-color-hint">{isValidHexColor(colorDrafts.secondaryColor) ? 'Puntos, etiquetas y acentos. Formato: #58705E.' : 'Ingresá # seguido de 6 dígitos hexadecimales.'}</small>
              </div>
            </div>

            <label className={styles.fieldLabel} htmlFor="business-font">Tipografía de la página</label>
            <select className={styles.textInput} id="business-font" value={business.fontFamily || 'original'} onChange={(event) => updateBusiness('fontFamily', event.target.value)}>
              {businessFontOptions.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}
            </select>

            <div className={styles.sectionHeading}><h2>Logo del local</h2><p>Se muestra junto al nombre en la navegación.</p></div>
            <label className={styles.logoPreview} htmlFor="business-logo">
              {business.logoDataUrl ? <img src={business.logoDataUrl} alt="Vista previa del logo" style={{ '--logo-scale': business.logoScale || 1 }} /> : <Store size={30} />}
              <span><ImagePlus size={16} /> Cambiar logo</span>
            </label>
            <input className={styles.fileInput} id="business-logo" type="file" accept="image/*" onChange={(event) => selectImage(event, (image) => updateBusiness('logoDataUrl', image))} />
            <div className={styles.logoZoomLabel}><label htmlFor="business-logo-scale">Encuadre del logo</label><output htmlFor="business-logo-scale">{Number(business.logoScale || 1).toFixed(2)}×</output></div>
            <input className={styles.logoZoom} id="business-logo-scale" type="range" min="1" max="3" step="0.05" value={business.logoScale || 1} onChange={(event) => updateBusiness('logoScale', Number(event.target.value))} />
            <small className={styles.logoHelp}>Acercá la imagen para recortar los márgenes sobrantes.</small>
            {business.logoDataUrl && <button className={styles.textButton} type="button" onClick={() => updateBusiness('logoDataUrl', '')}>Quitar logo</button>}
            <div className={styles.planSummary}><span>Plan asignado</span><strong>{planLabels[business.plan] || 'Básico'}</strong></div>
          </section>
        </form>}

        {section === 'preview' && <LocalStorefront
          slug={business.slug}
          session={null}
          onAuthenticate={() => {}}
          onSignOut={() => {}}
          isPreview
          previewData={{ business, products, rewards, addons: categoryAddons, categories, promoVideos: business.promoVideos || [] }}
        />}

        {section === 'products' && (selectedCategory ? <section className={styles.categoryDetail}>
          <header className={styles.categoryDetailHeader}>
            <div>
              <button className={styles.backButton} type="button" onClick={() => { setSelectedCategory(null); setEditingProductId(null); setProductDraft(emptyProduct) }}><ArrowLeft size={17} /> Volver a categorías</button>
              <h2>{selectedCategory}</h2>
              <p>{categoryProducts.length} productos</p>
            </div>
            <span className={styles.categoryContext}><FolderOpen size={15} /> Categoría seleccionada</span>
          </header>
          <AddonGroupsManager
            category={selectedCategory}
            products={products}
            addons={categoryAddons}
            token={token}
            enabled={business.addonsEnabled !== false}
            isFractional={Number(categories.find((category) => category.name === selectedCategory)?.fractionalParts || 0) > 0}
            isSaving={isSaving}
            onToggleEnabled={(value) => toggleBusinessOption('addonsEnabled', value)}
            onAddonsChange={setCategoryAddons}
            onError={setError}
            onSuccess={flash}
          />
          <div className={styles.managementGrid}>
            <form className={styles.formSection} onSubmit={saveProduct}>
              <div className={styles.sectionHeading}><h2>{editingProductId ? 'Editar producto' : 'Agregar producto'}</h2><p>Se guardará en {selectedCategory}.</p></div>
              <label className={styles.fieldLabel} htmlFor="product-name">Nombre</label><input className={styles.textInput} id="product-name" maxLength={100} value={productDraft.name} onChange={(event) => setProductDraft({ ...productDraft, name: event.target.value })} required />
              <label className={styles.fieldLabel} htmlFor="product-description">Descripción</label><textarea className={styles.textArea} id="product-description" maxLength={500} rows={3} value={productDraft.description} onChange={(event) => setProductDraft({ ...productDraft, description: event.target.value })} />
              <div className={styles.twoFields}><div><label className={styles.fieldLabel} htmlFor="product-price">{Number(categories.find((category) => category.name === selectedCategory)?.fractionalParts) > 0 ? 'Precio de una parte' : 'Precio'}</label><input className={styles.textInput} id="product-price" type="number" min="1" step="1" value={productDraft.price} onChange={(event) => setProductDraft({ ...productDraft, price: event.target.value })} required /></div><div><label className={styles.fieldLabel} htmlFor="product-points">Puntos por unidad</label><input className={styles.textInput} id="product-points" type="number" min="0" step="1" value={productDraft.pointsPerUnit} onChange={(event) => setProductDraft({ ...productDraft, pointsPerUnit: event.target.value })} required /></div></div>
              <label className={styles.fieldLabel} htmlFor="product-image">Foto</label><input className={styles.fileInput} id="product-image" type="file" accept="image/*" onChange={(event) => selectImage(event, (image) => { setProductDraft((current) => ({ ...current, imageDataUrl: image, imageScale: 1, imagePositionX: 50, imagePositionY: 50 })); setCropImageRatio(1) })} />
              {productDraft.imageDataUrl && <>
                <div className={styles.imageCropStage} style={{ width: `${cropStageWidth}px`, aspectRatio: safeCropRatio }} onPointerDown={startProductImageDrag} onPointerMove={moveProductImage} onPointerUp={stopProductImageDrag} onPointerCancel={stopProductImageDrag}>
                  <img className={styles.imageCropFull} src={productDraft.imageDataUrl} alt="" draggable="false" style={{ transform: `translate(${cropShiftX}%, ${cropShiftY}%) scale(${productDraft.imageScale})` }} onLoad={(event) => setCropImageRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)} />
                  <div className={styles.imageCropWindow} style={{ width: `${cropWindowWidth * 100}%`, height: `${cropWindowHeight * 100}%` }}>
                    <img src={productDraft.imageDataUrl} alt="Vista del recorte del producto" draggable="false" style={{ '--image-scale': productDraft.imageScale, '--image-position-x': `${productDraft.imagePositionX}%`, '--image-position-y': `${productDraft.imagePositionY}%` }} />
                  </div>
                  <button type="button" aria-label="Quitar foto" onClick={() => setProductDraft({ ...productDraft, imageDataUrl: '' })}><X size={16} /></button>
                </div>
                <small className={styles.imageZoomHelp}>Arrastrá la foto para elegir el encuadre. El área dentro del marco es la que se guarda.</small>
              </>}
              {productDraft.imageDataUrl && <>
                <div className={styles.imageZoomLabel}><label htmlFor="product-image-scale">Encuadre de la foto</label><output htmlFor="product-image-scale">{Number(productDraft.imageScale).toFixed(2)}×</output></div>
                <input className={styles.imageZoom} id="product-image-scale" type="range" min="1" max="3" step="0.05" value={productDraft.imageScale} onChange={(event) => setProductDraft({ ...productDraft, imageScale: Number(event.target.value) })} />
              </>}
              <div className={styles.formActions}><button className={styles.primaryButton} type="submit" disabled={isSaving}>{isSaving ? 'Guardando...' : editingProductId ? 'Guardar producto' : 'Agregar producto'}</button>{editingProductId && <button className={styles.textButton} type="button" onClick={() => { setEditingProductId(null); setProductDraft({ ...emptyProduct, category: selectedCategory }) }}>Cancelar edición</button>}</div>
            </form>
            <div className={styles.listSection}>
              <div className={styles.sectionHeading}><h2>Productos</h2><p>{categoryProducts.filter((product) => product.isAvailable).length} disponibles · {categoryProducts.filter((product) => !product.isAvailable).length} pausados</p></div>
              {categoryProducts.length === 0 ? <p className={styles.empty}>Todavía no hay productos en esta categoría.</p> : categoryProducts.map((product) => (
                <article className={styles.productRow} key={product.id}>
                  <div className={styles.productThumb}>{product.imageDataUrl ? <img src={product.imageDataUrl} alt="" style={{ '--image-scale': product.imageScale || 1, '--image-position-x': `${product.imagePositionX ?? 50}%`, '--image-position-y': `${product.imagePositionY ?? 50}%` }} /> : <Package size={18} />}</div>
                  <div className={styles.rowMain}><strong>{product.name}</strong><span>{currency.format(product.price)} · {product.pointsPerUnit} pts/u · {product.isAvailable ? 'Disponible' : 'No disponible'}</span></div>
                  <button className={styles.iconButton} type="button" title={product.isAvailable ? 'Marcar como no disponible' : 'Volver a activar'} aria-label={product.isAvailable ? `Desactivar ${product.name}` : `Activar ${product.name}`} disabled={busyCategory === `product-${product.id}`} onClick={() => toggleProductAvailability(product)}>{product.isAvailable ? <ToggleRight size={19} /> : <ToggleLeft size={19} />}</button>
                  <button className={styles.iconButton} type="button" title="Editar producto" aria-label={`Editar ${product.name}`} onClick={() => startEditingProduct(product)}><Pencil size={16} /></button>
                  <button className={styles.deleteButton} type="button" title="Eliminar producto" aria-label={`Eliminar ${product.name}`} onClick={() => removeProduct(product.id)}><Trash2 size={16} /></button>
                </article>
              ))}
            </div>
          </div>
        </section> : <section className={styles.categoryPage}>
          <header className={styles.categoryPageHeader}>
            <div><span className={styles.eyebrow}>CATÁLOGO</span><h2>Categorías</h2><p>Arrastrá las categorías o usá las flechas para ordenar el menú de tu tienda.</p></div>
            <button className={styles.primaryButton} type="button" onClick={() => { setIsCreatingCategory(true); setEditingCategory(null); setCategoryDraft(''); setCategoryPartsDraft('0'); setError('') }} disabled={isCreatingCategory || isReorderingCategories}><Plus size={16} /> Nueva categoría</button>
          </header>
          {isCreatingCategory && <form className={styles.categoryCreateForm} onSubmit={createCategory}>
            <div><label className={styles.fieldLabel} htmlFor="new-category-name">Nombre de la categoría</label><input className={styles.textInput} id="new-category-name" maxLength={60} value={categoryDraft} onChange={(event) => setCategoryDraft(event.target.value)} autoFocus required /></div>
            <CategoryModeField idPrefix="new-category" value={categoryPartsDraft} onChange={setCategoryPartsDraft} />
            <button className={styles.primaryButton} type="submit" disabled={isSaving}>{isSaving ? 'Guardando...' : 'Crear categoría'}</button>
            <button className={styles.textButton} type="button" onClick={() => { setIsCreatingCategory(false); setCategoryDraft('') }}>Cancelar</button>
          </form>}
          {categories.length === 0 && !isCreatingCategory ? <p className={styles.empty}>Todavía no hay categorías. Creá una para empezar el menú.</p> : <div className={styles.categoriesGrid}>
            {categories.map((category, index) => {
              const coverProduct = products.find((product) => product.category === category.name && product.imageDataUrl)
              const productCount = products.filter((product) => product.category === category.name).length
              const reorderDisabled = isReorderingCategories || isCreatingCategory || Boolean(editingCategory) || Boolean(busyCategory) || isSaving
              return <article className={styles.categoryCard} key={category.name}
                onDragOver={(event) => { if (draggedCategoryRef.current && !reorderDisabled) event.preventDefault() }}
                onDrop={(event) => { event.preventDefault(); if (draggedCategoryRef.current) moveCategory(draggedCategoryRef.current, index); draggedCategoryRef.current = null }}>
                {editingCategory === category.name ? <form className={styles.categoryEditForm} onSubmit={saveCategory}>
                  <label className={styles.fieldLabel} htmlFor={`edit-category-${category.name}`}>Nombre de la categoría</label>
                  <input className={styles.textInput} id={`edit-category-${category.name}`} maxLength={60} value={categoryDraft} onChange={(event) => setCategoryDraft(event.target.value)} autoFocus required />
                  <CategoryModeField idPrefix={`edit-category-${category.name}`} value={categoryPartsDraft} onChange={setCategoryPartsDraft} />                  <div className={styles.formActions}><button className={styles.primaryButton} type="submit" disabled={busyCategory === category.name}>Guardar</button><button className={styles.textButton} type="button" onClick={() => { setEditingCategory(null); setCategoryDraft(''); setCategoryPartsDraft('0') }}>Cancelar</button></div>
                </form> : <>
                  <button className={styles.categoryCardOpen} type="button" onClick={() => { setSelectedCategory(category.name); setProductDraft({ ...emptyProduct, category: category.name }); setEditingProductId(null) }}>
                    <span className={styles.categoryCover}>{coverProduct ? <img src={coverProduct.imageDataUrl} alt="" style={{ '--image-scale': coverProduct.imageScale || 1, '--image-position-x': `${coverProduct.imagePositionX ?? 50}%`, '--image-position-y': `${coverProduct.imagePositionY ?? 50}%` }} /> : <FolderOpen size={30} />}</span>
                    <span className={styles.categoryCardInfo}><strong>{category.name}</strong><small>{Number(category.fractionalParts) > 0 ? `${productCount} opciones · requiere ${category.fractionalParts} partes` : `${productCount} ${productCount === 1 ? 'producto' : 'productos'}`}</small></span>
                    <ChevronRight size={18} />
                  </button>
                  <div className={styles.categoryCardActions}>
                    <span className={styles.categoryDragHandle} draggable={!reorderDisabled} title="Arrastrar para ordenar" aria-hidden="true"
                      onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', category.name); draggedCategoryRef.current = category.name }}
                      onDragEnd={() => { draggedCategoryRef.current = null }}><GripVertical size={18} /></span>
                    <button className={styles.iconButton} type="button" title="Mover antes" aria-label={`Mover ${category.name} antes`} disabled={reorderDisabled || index === 0} onClick={() => moveCategory(category.name, index - 1)}><ArrowLeft size={16} /></button>
                    <button className={styles.iconButton} type="button" title="Mover después" aria-label={`Mover ${category.name} después`} disabled={reorderDisabled || index === categories.length - 1} onClick={() => moveCategory(category.name, index + 1)}><ArrowRight size={16} /></button>
                    <button className={styles.iconButton} type="button" title="Editar categoría" aria-label={`Editar categoría ${category.name}`} disabled={isReorderingCategories} onClick={() => startEditingCategory(category)}><Pencil size={16} /></button>
                    <button className={styles.deleteButton} type="button" title="Eliminar categoría" aria-label={`Eliminar categoría ${category.name}`} disabled={isReorderingCategories} onClick={() => removeCategory(category.name)}><Trash2 size={16} /></button>
                  </div>
                </>}
              </article>
            })}
          </div>}
        </section>)}

        {section === 'rewards' && <div className={styles.managementGrid}>
          <form className={styles.formSection} onSubmit={saveReward}>
            <div className={styles.sectionHeading}><h2>{editingRewardId ? 'Editar canje' : 'Nuevo canje'}</h2><p>Define qué recompensa pueden obtener los clientes con puntos.</p></div>
            <label className={styles.fieldLabel} htmlFor="reward-type">Tipo de canje</label><select className={styles.textInput} id="reward-type" value={rewardDraft.rewardType || 'product'} onChange={(event) =>             setRewardDraft({ ...rewardDraft, rewardType: event.target.value, category: '', productId: '', imageDataUrl: '', discountValue: '', discountScope: 'total', discountCategory: '' })}><option value="product">Producto</option><option value="discount">Descuento sobre una compra</option></select>
                        {rewardDraft.rewardType === 'discount' && <>
                          <label className={styles.fieldLabel} htmlFor="reward-discount-scope">El descuento se aplica a</label>
                          <select className={styles.textInput} id="reward-discount-scope" value={rewardDraft.discountScope || 'total'} onChange={(event) => setRewardDraft({ ...rewardDraft, discountScope: event.target.value, category: '', productId: '', discountCategory: '' })}>
                            <option value="total">El total de la compra</option>
                            <option value="product">Un producto específico</option>
                            <option value="category">Una categoría</option>
                          </select>
                          {rewardDraft.discountScope === 'category' && <>
                            <label className={styles.fieldLabel} htmlFor="reward-discount-category">Categoría con descuento</label>
                            <select className={styles.textInput} id="reward-discount-category" value={rewardDraft.discountCategory || ''} onChange={(event) => setRewardDraft({ ...rewardDraft, discountCategory: event.target.value })} required>
                              <option value="">Elegí una categoría</option>
                              {categories.map((category) => <option key={category.name} value={category.name}>{category.name}</option>)}
                            </select>
                          </>}
                        </>}
                        {(rewardDraft.rewardType === 'product' || (rewardDraft.rewardType === 'discount' && rewardDraft.discountScope === 'product')) && <>
              <label className={styles.fieldLabel} htmlFor="reward-category">Categoría del producto</label>
              <select className={styles.textInput} id="reward-category" value={rewardDraft.category || ''} onChange={(event) => setRewardDraft({ ...rewardDraft, category: event.target.value, productId: '', imageDataUrl: '' })} required>
                <option value="">Elegí una categoría</option>
                {categories.map((category) => <option key={category.name} value={category.name}>{category.name}</option>)}
              </select>
              <label className={styles.fieldLabel} htmlFor="reward-product">Producto a canjear</label>
              <select className={styles.textInput} id="reward-product" value={rewardDraft.productId || ''} onChange={(event) => { const product = products.find((item) => String(item.id) === event.target.value); setRewardDraft((current) => ({ ...current, productId: event.target.value, imageDataUrl: product?.imageDataUrl || '' })) }} required disabled={!rewardDraft.category}>
                <option value="">Elegí un producto</option>
                {products.filter((product) => product.category === rewardDraft.category).map((product) => <option key={product.id} value={product.id}>{product.name} · {currency.format(product.price)}</option>)}
              </select>
              {rewardDraft.category && products.every((product) => product.category !== rewardDraft.category) && <small className={styles.imageZoomHelp}>Esta categoría todavía no tiene productos disponibles.</small>}
            </>}
            <label className={styles.fieldLabel} htmlFor="reward-name">{rewardDraft.rewardType === 'discount' ? 'Nombre del descuento' : 'Recompensa'}</label><input className={styles.textInput} id="reward-name" maxLength={100} value={rewardDraft.name} onChange={(event) => setRewardDraft({ ...rewardDraft, name: event.target.value })} required />
            <label className={styles.fieldLabel} htmlFor="reward-description">Descripción</label><textarea className={styles.textArea} id="reward-description" rows={3} maxLength={500} value={rewardDraft.description} onChange={(event) => setRewardDraft({ ...rewardDraft, description: event.target.value })} />
            {rewardDraft.rewardType === 'discount' && <>
              <label className={styles.fieldLabel} htmlFor="reward-discount-type">Tipo de descuento</label><select className={styles.textInput} id="reward-discount-type" value={rewardDraft.discountType || 'fixed'} onChange={(event) => setRewardDraft({ ...rewardDraft, discountType: event.target.value, discountValue: '' })}><option value="fixed">Monto fijo</option><option value="percentage">Porcentaje</option></select>
              <label className={styles.fieldLabel} htmlFor="reward-discount-value">{rewardDraft.discountType === 'percentage' ? 'Porcentaje' : 'Monto en pesos'}</label><input className={styles.textInput} id="reward-discount-value" type="number" min="1" max={rewardDraft.discountType === 'percentage' ? '100' : '100000000'} step="1" value={rewardDraft.discountValue} onChange={(event) => setRewardDraft({ ...rewardDraft, discountValue: event.target.value })} required />
              <small className={styles.imageZoomHelp}>{rewardDraft.discountScope === 'product' ? 'Se aplica solo a ese producto cuando está en el pedido.' : rewardDraft.discountScope === 'category' ? 'Se aplica a todos los productos de esa categoría que estén en el pedido.' : 'Se aplica sobre la compra al confirmar el pedido.'}</small>
            </>}
            <label className={styles.fieldLabel} htmlFor="reward-image">Foto opcional</label><input className={styles.fileInput} id="reward-image" type="file" accept="image/*" onChange={(event) => selectImage(event, (image) => setRewardDraft((current) => ({ ...current, imageDataUrl: image })))} />
            {rewardDraft.imageDataUrl && <div className={styles.rewardPhotoPreview}><img src={rewardDraft.imageDataUrl} alt="Vista previa del canje" /><button type="button" aria-label="Quitar foto del canje" onClick={() => setRewardDraft((current) => ({ ...current, imageDataUrl: '' }))}><X size={15} /></button></div>}
            <label className={styles.fieldLabel} htmlFor="reward-cost">Puntos necesarios</label><input className={styles.textInput} id="reward-cost" type="number" min="1" step="1" value={rewardDraft.pointsCost} onChange={(event) => setRewardDraft({ ...rewardDraft, pointsCost: event.target.value })} required />
            <label className={styles.weekdayOption} htmlFor="reward-specific-days"><input id="reward-specific-days" type="checkbox" checked={Array.isArray(rewardDraft.availableDays)} onChange={(event) => setRewardDraft({ ...rewardDraft, availableDays: event.target.checked ? [] : null })} /><span>Solo en días específicos</span></label>
            {Array.isArray(rewardDraft.availableDays) && <>
              <div className={styles.weekdayGrid}>{weekDays.map((day) => {
                const selected = rewardDraft.availableDays.includes(day.value)
                return <label className={`${styles.weekdayOption} ${selected ? styles.weekdaySelected : ''}`} key={day.value}>
                  <input type="checkbox" checked={selected} onChange={() => setRewardDraft((current) => ({ ...current, availableDays: selected ? current.availableDays.filter((value) => value !== day.value) : [...current.availableDays, day.value] }))} />
                  <span>{day.label}</span>
                </label>
              })}</div>
              <small className={styles.imageZoomHelp}>Los clientes solo podrán usar este canje los días elegidos (horario de Argentina).</small>
            </>}
            <div className={styles.formActions}><button className={styles.primaryButton} type="submit" disabled={isSaving}>{isSaving ? 'Guardando...' : editingRewardId ? 'Guardar canje' : 'Agregar canje'}</button>{editingRewardId && <button className={styles.textButton} type="button" onClick={() => { setEditingRewardId(null); setRewardDraft(emptyReward) }}>Cancelar edición</button>}</div>
          </form>
          <div className={styles.listSection}><div className={styles.sectionHeading}><h2>Canjes disponibles</h2><p>{rewards.length} opciones</p></div>{rewards.length === 0 ? <p className={styles.empty}>Todavía no configuraste canjes.</p> : rewards.map((reward) => { const linkedProduct = products.find((product) => String(product.id) === String(reward.productId)); return <article className={styles.rewardRow} key={reward.id}>{reward.imageDataUrl && <span className={styles.rewardThumb}><img src={reward.imageDataUrl} alt="" /></span>}<div className={styles.rewardPoints}>{reward.pointsCost}<small>pts</small></div><div className={styles.rowMain}><strong>{reward.name}</strong><span>{reward.rewardType === 'discount' ? `Descuento ${reward.discountType === 'percentage' ? `${reward.discountValue}%` : currency.format(reward.discountValue)} · ${reward.discountScope === 'product' ? `en ${linkedProduct?.name || 'un producto'}` : reward.discountScope === 'category' ? `en ${reward.discountCategory}` : 'en el total'} · ${reward.description || 'aplicable a una compra'}` : linkedProduct ? `Producto: ${linkedProduct.name} · ${reward.description || 'Canje por puntos'}` : reward.description || 'Producto'}{reward.availableDays?.length ? ` · Solo ${weekDays.filter((day) => reward.availableDays.includes(day.value)).map((day) => day.label.slice(0, 3)).join(', ')}` : ''}</span></div><button className={styles.rowButton} type="button" onClick={() => startEditingReward(reward)}>Editar</button><button className={styles.deleteButton} type="button" aria-label={`Quitar ${reward.name}`} onClick={() => removeReward(reward.id)}><Trash2 size={16} /></button></article>})}</div>
        </div>}

        {section === 'customers' && <section className={styles.formSection}><div className={styles.sectionHeading}><h2>Clientes del local</h2><p>Personas que hicieron al menos un pedido en tu local. Se muestran los datos del primer pedido y la primera dirección de entrega.</p></div>{customers.length === 0 ? <p className={styles.empty}>Todavía no hay clientes registrados.</p> : <div className={styles.tableWrap}><table className={styles.customerTable}><thead><tr><th>Nombre</th><th>Apellido</th><th>Celular</th><th>Dirección</th></tr></thead><tbody>{customers.map((customer) => <tr key={customer.phone}><td>{customer.firstName}</td><td>{customer.lastName}</td><td><a href={`tel:${customer.phone}`}>{customer.phone}</a></td><td>{customer.deliveryAddress || '—'}</td></tr>)}</tbody></table></div>}</section>}

        {section === 'referrals' && <section className={styles.formSection}>
          <div className={styles.referralCard}>
            <div className={styles.referralHead}>
              <span className={styles.referralIcon}><UserPlus size={20} /></span>
              <div>
                <h2>Programa de invitados</h2>
                <p>Tus clientes comparten un link y, cuando la persona invitada hace su primera compra y el pedido se marca como enviado, quien invitó suma los puntos que definas.</p>
              </div>
              <label className={styles.switchRow}>
                <input className={styles.switchInput} type="checkbox" role="switch" aria-label="Activar programa de invitados" checked={Boolean(business.referralEnabled)} onChange={(event) => updateBusiness('referralEnabled', event.target.checked)} />
                <span className={styles.switchTrack} aria-hidden="true" />
                <span className={styles.switchLabel}>{business.referralEnabled ? 'Activado' : 'Desactivado'}</span>
              </label>
            </div>
            {business.referralEnabled && <div className={styles.referralBody}>
              <label className={styles.referralPoints}>
                <span>Puntos que recibe quien invita</span>
                <div className={styles.referralPointsField}><input type="number" min="1" max="100000" step="1" inputMode="numeric" placeholder="Ej: 50" value={business.referralPoints || ''} onChange={(event) => updateBusiness('referralPoints', event.target.value.replace(/\D/g, '').slice(0, 6))} /><em>puntos</em></div>
              </label>
            </div>}
            <div className={styles.referralFooter}>
              <button className={styles.primaryButton} type="button" disabled={isSaving} onClick={saveReferrals}>{isSaving ? 'Guardando...' : 'Guardar cambios'}</button>
            </div>
          </div>
        </section>}

        {section === 'bonus-points' && <section className={`${styles.listSection} ${!isVipPlan(business.plan) ? styles.vipLocked : ''}`}>
          {isVipPlan(business.plan) ? <>
            <div className={styles.sectionHeading}><h2>Puntos dobles por día</h2><p>Elegí cuándo tus clientes acumulan el doble de los puntos habituales. Se aplica a los pedidos confirmados en horario de Argentina.</p></div>
            <div className={styles.weekdayGrid}>{weekDays.map((day) => {
              const selected = (business.bonusPointsDays || []).includes(day.value)
              return <label className={`${styles.weekdayOption} ${selected ? styles.weekdaySelected : ''}`} key={day.value}>
                <input type="checkbox" checked={selected} onChange={() => toggleBonusDay(day.value)} />
                <span>{day.label}</span>
              </label>
            })}</div>
            <div className={styles.bonusActions}><p>{business.bonusPointsActiveToday ? 'La promoción está activa hoy.' : 'La promoción no está activa hoy.'}</p><button className={styles.primaryButton} type="button" disabled={isSaving} onClick={saveBonusDays}>{isSaving ? 'Guardando...' : 'Guardar días'}</button></div>
          </> : <div className={styles.vipLock}>
            <span className={styles.vipLockIcon}><Sparkles size={23} /></span>
            <span className={styles.planPill}>Exclusivo VIP y VIP PLUS</span>
            <h2>Puntos dobles por día</h2>
            <p>Elegí días para que tus clientes acumulen el doble de puntos por cada pedido. La acumulación y los canjes habituales siguen disponibles en el Plan Básico.</p>
            <button className={styles.lockedAction} type="button" disabled>Disponible con Plan VIP o VIP PLUS</button>
          </div>}
        </section>}
        {section === 'custom-notifications' && <section className={`${styles.listSection} ${business.plan !== 'vip_plus' ? styles.vipLocked : ''}`}>
          {business.plan === 'vip_plus' ? <form className={styles.customNotificationForm} onSubmit={sendCustomNotification}>
            <div className={styles.sectionHeading}>
              <h2>Promocioná tu local</h2>
              <p>Al enviar, mandaremos una notificación push ahora a tus clientes elegibles. No se guarda ni se envía de nuevo automáticamente.</p>
            </div>
            <label className={styles.fieldLabel} htmlFor="custom-notification-message">Mensaje promocional</label>
            <textarea
              className={styles.textArea}
              id="custom-notification-message"
              maxLength={200}
              rows={4}
              value={customNotificationDraft}
              onChange={(event) => setCustomNotificationDraft(event.target.value)}
              placeholder="Contales a tus clientes qué hay de nuevo en tu local..."
            />
            <div className={styles.customNotificationActions}>
              <small>{customNotificationDraft.length}/200 caracteres</small>
              <button className={styles.primaryButton} type="submit" disabled={isSaving || !customNotificationDraft.trim()}>
                {isSaving ? <LoaderCircle size={15} className={styles.spinner} /> : <Megaphone size={15} />}
                {isSaving ? 'Enviando...' : 'Enviar notificación'}
              </button>
            </div>
            <p className={styles.customNotificationHint}>Solo la recibirán clientes con al menos un pedido no cancelado en este local y que hayan habilitado las notificaciones push en su dispositivo.</p>
          </form> : <div className={styles.vipLock}>
            <span className={styles.vipLockIcon}><Megaphone size={23} /></span>
            <span className={styles.planPill}>Exclusivo VIP PLUS</span>
            <h2>Notificaciones personalizadas</h2>
            <p>Enviá promociones breves a los clientes que ya realizaron pedidos en tu local.</p>
            <button className={styles.lockedAction} type="button" disabled>Disponible con Plan VIP PLUS</button>
          </div>}
        </section>}
      </section>
    </main>
  )
}

function StatisticsDashboard({ data, isLoading, error, onRefresh }) {
  const [period, setPeriod] = useState('daily')
  const values = data?.[period] || []
  const maxRevenue = Math.max(1, ...values.map((item) => Number(item.revenue) || 0))
  const monthName = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(new Date())

  function getPeriodLabel(item) {
    const dateValue = period === 'daily' ? item.date : `${item.month}-01`
    const date = new Date(`${dateValue}T12:00:00`)
    return new Intl.DateTimeFormat('es-AR', period === 'daily' ? { day: 'numeric', month: 'short' } : { month: 'short' }).format(date)
  }

  if (isLoading && !data) return <div className={styles.statsLoading}><LoaderCircle size={20} className={styles.spinner} /> Cargando estadísticas...</div>

  return <section className={styles.statsDashboard} aria-busy={isLoading}>
    <header className={styles.statsHeader}>
      <div><span className={styles.eyebrow}>RESUMEN DEL NEGOCIO</span><h2>{monthName}</h2></div>
      <button className={styles.statsRefresh} type="button" onClick={onRefresh} disabled={isLoading}><RefreshCw size={15} /> Actualizar</button>
    </header>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {data && <>
      <div className={styles.statsKpis}>
        <article className={styles.statsKpi}><span>Ventas del mes</span><strong>{currency.format(data.summary.revenue)}</strong><small>Pedidos no cancelados</small></article>
        <article className={styles.statsKpi}><span>Pedidos</span><strong>{data.summary.orders.toLocaleString('es-AR')}</strong><small>Registrados este mes</small></article>
        <article className={styles.statsKpi}><span>Unidades vendidas</span><strong>{data.summary.unitsSold.toLocaleString('es-AR')}</strong><small>Productos en pedidos válidos</small></article>
        <article className={styles.statsKpi}><span>Ticket promedio</span><strong>{currency.format(data.summary.averageOrder)}</strong><small>Por pedido no cancelado</small></article>
      </div>

      <section className={styles.statsPanel}>
        <header className={styles.statsPanelHeader}>
          <div><h3>Ventas</h3><p>{period === 'daily' ? 'Últimos 14 días' : 'Últimos 12 meses'}</p></div>
          <div className={styles.statsPeriod} role="tablist" aria-label="Período de ventas">
            <button type="button" role="tab" aria-selected={period === 'daily'} className={period === 'daily' ? styles.statsPeriodActive : ''} onClick={() => setPeriod('daily')}>Días</button>
            <button type="button" role="tab" aria-selected={period === 'monthly'} className={period === 'monthly' ? styles.statsPeriodActive : ''} onClick={() => setPeriod('monthly')}>Meses</button>
          </div>
        </header>
        {values.length > 0 ? <div className={styles.statsChart}>
          {values.map((item) => {
            const revenue = Number(item.revenue) || 0
            const barHeight = revenue ? Math.max(3, revenue / maxRevenue * 100) : 0
            return <div className={styles.statsBarColumn} key={period === 'daily' ? item.date : item.month} title={`${getPeriodLabel(item)} · ${currency.format(revenue)} · ${item.orders} pedidos`}>
              <div className={styles.statsBarTrack}><span className={styles.statsBar} style={{ height: `${barHeight}%` }} /></div>
              <span className={styles.statsBarLabel}>{getPeriodLabel(item)}</span>
            </div>
          })}
        </div> : <p className={styles.statsEmpty}>Todavía no hay ventas para mostrar.</p>}
        <p className={styles.statsNote}>{data.summary.cancelledOrders} pedidos cancelados este mes, excluidos de las ventas.</p>
      </section>

      <div className={styles.statsRankings}>
        <SalesRanking title="Por categoría" rows={data.categories} nameKey="category" />
        <SalesRanking title="Productos más vendidos" rows={data.products} nameKey="name" />
      </div>
    </>}
  </section>
}

function SalesRanking({ title, rows, nameKey }) {
  const maxUnits = Math.max(1, ...rows.map((row) => Number(row.units) || 0))
  return <section className={styles.statsPanel}>
    <header className={styles.statsPanelHeader}><div><h3>{title}</h3><p>Unidades vendidas este mes</p></div></header>
    {rows.length ? <div className={styles.statsRankingList}>{rows.map((row) => <div className={styles.statsRankingRow} key={row[nameKey]}>
      <div className={styles.statsRankingHeading}><strong>{row[nameKey]}</strong><span>{row.units} u. · {currency.format(Number(row.revenue))}</span></div>
      <div className={styles.statsRankTrack}><span style={{ width: `${Number(row.units) / maxUnits * 100}%` }} /></div>
    </div>)}</div> : <p className={styles.statsEmpty}>Todavía no hay productos vendidos este mes.</p>}
  </section>
}

function OrderTicket({ order, businessName }) {
  const money = (value) => currency.format(value)
  const date = new Date(order.createdAt)
  const zone = 'America/Argentina/Buenos_Aires'
  const datePart = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: zone }).format(date)
  const timePart = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(date)
  const groups = new Map()
  for (const item of order.items) {
    const category = item.isReward ? 'Canje' : item.category || 'Otros'
    groups.set(category, [...(groups.get(category) || []), item])
  }
  const isDelivery = order.fulfillmentType === 'delivery'
  const mapUrl = order.deliveryLat != null
    ? `https://www.google.com/maps?q=${order.deliveryLat},${order.deliveryLng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.deliveryAddress)}`
  return <div className={styles.printTicket}>
    <header><strong>{businessName}</strong></header>
    <p><b>Pedido:</b> #{order.id}{order.publicCode ? ` / ${order.publicCode}` : ''}</p>
    <p><b>Fecha:</b> {datePart} - {timePart}hs</p>
    <p><b>Nombre:</b> {order.firstName} {order.lastName}</p>
    <p><b>Teléfono:</b> {order.phone}</p>
    {order.paymentMethod && <p className={styles.ticketGap}><b>Forma de pago:</b> {order.paymentMethod === 'mercado_pago' ? 'Mercado Pago' : 'Efectivo'}</p>}
    {order.paymentMethod === 'cash' && order.cashPaymentAmount && <p><b>Paga con:</b> {money(order.cashPaymentAmount)} (vuelto {money(order.cashPaymentAmount - order.total)})</p>}
    <p><b>Total:</b> {money(order.total)}</p>
    {order.fulfillmentType && <p className={styles.ticketGap}><b>Entrega:</b> {isDelivery ? 'Delivery' : 'Retira en el local'}</p>}
    {isDelivery && <>
      <p><b>Dirección:</b> {order.deliveryAddress}</p>
      {order.deliveryFloor && <p><b>Piso:</b> {order.deliveryFloor}</p>}
      {order.deliveryApartment && <p><b>Depto:</b> {order.deliveryApartment}</p>}
      {order.deliveryReference && <p><b>Referencia:</b> {order.deliveryReference}</p>}
      <div className={styles.ticketQr}>
        <QRCodeSVG value={mapUrl} size={110} marginSize={1} />
        <span>Escaneá para abrir la ubicación{order.deliveryLat != null ? ' exacta' : ''}</span>
      </div>
    </>}
    {order.customerNotes && <p><b>Aclaraciones:</b> {order.customerNotes}</p>}
    <p className={styles.ticketGap}><i>Detalle del pedido</i></p>
    {[...groups].map(([category, items]) => <div className={styles.ticketGroup} key={category}>
      <b>{category}</b>
      {items.map((item, index) => <div key={`${item.id}-${index}`}>
        <p>{item.quantity}x {item.name}: {money(item.unitPrice * item.quantity)}{item.isReward ? ` (canje por ${item.pointsSpent} puntos)` : ''}</p>
        {item.addOns?.length > 0 && <div className={styles.ticketAddons}><span>Agregados:</span>{item.addOns.map((addon) => <span key={addon.id}>- {addon.name}{addon.price ? ` (+${money(addon.price)})` : ''}</span>)}</div>}
      </div>)}
    </div>)}
    {Number(order.discountAmount) > 0 && <>
      <p className={styles.ticketGap}>Subtotal: {money(order.subtotal || order.total)}</p>
      <p>Descuento {order.discountName}: -{money(order.discountAmount)} ({order.discountPointsSpent} puntos)</p>
    </>}
    <p className={styles.ticketTotal}>TOTAL: {money(order.total)}</p>
  </div>
}

const statusLabels = { in_process: 'Entrante', confirmed: 'Confirmado', sent: 'Enviado', cancelled: 'Cancelado' }

function formatLongDate(value) {
  return new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(value))
}

function calendarDaysBetween(from, to) {
  const partsForArgentina = (date) => {
    const parts = new Intl.DateTimeFormat('en', {
      year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Argentina/Buenos_Aires',
    }).formatToParts(date)
    return Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  }
  const fromParts = partsForArgentina(from)
  const toParts = partsForArgentina(to)
  const fromDay = Date.UTC(Number(fromParts.year), Number(fromParts.month) - 1, Number(fromParts.day))
  const toDay = Date.UTC(Number(toParts.year), Number(toParts.month) - 1, Number(toParts.day))
  return Math.round((toDay - fromDay) / 86_400_000)
}

function NotificationPointsSettings({ token, business, onSaved, onError, onMessage }) {
  const [enabled, setEnabled] = useState(Boolean(business.notificationPointsEnabled))
  const [points, setPoints] = useState(String(business.notificationPoints || ''))
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    const amount = enabled ? Number(points) : Number(business.notificationPoints || 0)
    if (!Number.isInteger(amount) || amount < 0 || amount > 100000 || (enabled && amount < 1)) {
      onError('Ingresá una cantidad de puntos entre 1 y 100.000 para activar el incentivo.')
      return
    }
    setSaving(true)
    onError('')
    try {
      const result = await apiRequest('/partner/notification-points', { method: 'PATCH', token, body: { enabled, points: amount } })
      onSaved(result)
      setPoints(String(result.notificationPoints || ''))
      onMessage(result.awarded ? `Incentivo guardado. Se acreditaron puntos a ${result.awarded} clientes con notificaciones activas.` : 'Incentivo de notificaciones guardado.')
    } catch (error) {
      onError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return <form className={`${styles.formSection} ${styles.notificationPointsSettings}`} onSubmit={save}>
    <div className={styles.sectionHeading}>
      <h2>Puntos por activar notificaciones</h2>
      <p>Premiá una sola vez por local a los clientes con un pedido no cancelado. Al activar el incentivo, también reciben puntos quienes ya tienen notificaciones activas y todavía no recibieron este premio.</p>
    </div>
    <label className={styles.switchRow}>
      <input className={styles.switchInput} type="checkbox" role="switch" aria-label="Activar puntos por notificaciones" checked={enabled} disabled={saving} onChange={(event) => setEnabled(event.target.checked)} />
      <span className={styles.switchTrack} aria-hidden="true" />
      <span className={styles.switchLabel}>{enabled ? 'Activado' : 'Desactivado'}</span>
    </label>
    {enabled && <label className={styles.referralPoints}>
      <span>Puntos por cliente</span>
      <div className={styles.referralPointsField}><input type="number" min="1" max="100000" step="1" inputMode="numeric" placeholder="Ej: 50" value={points} onChange={(event) => setPoints(event.target.value)} disabled={saving} required /><em>puntos</em></div>
    </label>}
    <button className={styles.primaryButton} type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar incentivo'}</button>
  </form>
}

function ShareLink({ slug, onError }) {
  const [copied, setCopied] = useState(false)
  const qrRef = useRef(null)
  const url = `${window.location.origin}/local/${slug}`

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      const input = document.getElementById('share-link-input')
      input.select()
      document.execCommand('copy')
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  function downloadQr() {
    if (!qrRef.current) {
      onError('No pudimos generar el código QR. Intentá nuevamente.')
      return
    }
    const svg = new XMLSerializer().serializeToString(qrRef.current)
    const link = document.createElement('a')
    link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    link.download = `qr-${slug}.svg`
    link.click()
  }

  return <section className={styles.shareLink}>
    <div className={styles.sectionHeading}><h2>Link de tu local</h2><p>Copialo y pegalo en WhatsApp o redes para que tus clientes hagan pedidos.</p></div>
    <div className={styles.shareRow}>
      <input id="share-link-input" className={styles.textInput} value={url} readOnly aria-label="Link de tu local" onFocus={(event) => event.target.select()} />
      <button type="button" className={styles.copyButton} onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? '¡Copiado!' : 'Copiar link'}</button>
    </div>
    <div className={styles.shareQr}>
      <QRCodeSVG ref={qrRef} value={url} size={160} marginSize={4} role="img" aria-label="Código QR del link de tu local" />
      <div>
        <strong>Código QR de tu local</strong>
        <p>Descargalo para imprimirlo y compartirlo con tus clientes.</p>
        <button type="button" className={styles.copyButton} onClick={downloadQr}><Download size={16} /> Descargar QR (SVG)</button>
      </div>
    </div>
  </section>
}

function OpeningHoursEditor({ value, schedule, isMobile, onChange }) {
  if (!schedule) {
    return <div className={styles.hoursLegacy}>
      <span className={styles.fieldLabel}>Horarios de atención</span>
      <p>Horario actual: {value}</p>
      <button className={styles.textButton} type="button" onClick={() => onChange(createEmptyOpeningSchedule())}>Configurar horarios por día</button>
    </div>
  }

  function updateDay(index, changes) {
    onChange(schedule.map((day, dayIndex) => dayIndex === index ? { ...day, ...changes } : day))
  }

  return <div className={styles.hoursEditor}>
    <span className={styles.fieldLabel}>Horarios de atención</span>
    <p className={styles.hoursHint}>Elegí los días y cargá uno o dos turnos. Por ejemplo, mañana y noche.</p>
    <div className={styles.hoursDays}>
      {schedule.map((day, index) => <details className={styles.hoursDay} key={day.day} open={!isMobile}>
        <summary className={styles.hoursDaySummary}>
          <strong>{openingDayNames[index]}</strong>
          <span>{day.isOpen ? [day.firstStart && day.firstEnd ? `${day.firstStart}–${day.firstEnd}` : 'Horario incompleto', day.hasSecondShift && day.secondStart && day.secondEnd ? `${day.secondStart}–${day.secondEnd}` : day.hasSecondShift ? 'Segundo turno incompleto' : ''].filter(Boolean).join(' · ') : 'Cerrado'}</span>
        </summary>
        <div className={styles.hoursDayContent}>
          <label className={styles.hoursOpenToggle}><input type="checkbox" checked={day.isOpen} onChange={(event) => updateDay(index, { isOpen: event.target.checked })} /> Abierto este día</label>
          {day.isOpen && <div className={styles.hoursShifts}>
          <div className={styles.hoursShift}>
            <strong>Turno 1</strong>
            <label>Desde<input className={styles.textInput} type="time" value={day.firstStart} onChange={(event) => updateDay(index, { firstStart: event.target.value })} /></label>
            <label>Hasta<input className={styles.textInput} type="time" value={day.firstEnd} onChange={(event) => updateDay(index, { firstEnd: event.target.value })} /></label>
          </div>
          {day.hasSecondShift ? <>
            <div className={styles.hoursShift}>
              <strong>Turno 2</strong>
              <label>Desde<input className={styles.textInput} type="time" value={day.secondStart} onChange={(event) => updateDay(index, { secondStart: event.target.value })} /></label>
              <label>Hasta<input className={styles.textInput} type="time" value={day.secondEnd} onChange={(event) => updateDay(index, { secondEnd: event.target.value })} /></label>
            </div>
            <button className={styles.textButton} type="button" onClick={() => updateDay(index, { hasSecondShift: false, secondStart: '', secondEnd: '' })}>Quitar segundo turno</button>
          </> : <button className={styles.textButton} type="button" onClick={() => updateDay(index, { hasSecondShift: true })}>+ Agregar segundo turno</button>}
          </div>}
        </div>
      </details>)}
    </div>
  </div>
}

function BillingPanel({ token, billing, setBilling, onPlanChange, isSuspended, onError }) {
  const [isPaying, setIsPaying] = useState(false)
  const [isChangingPlan, setIsChangingPlan] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState('')
  if (!billing) return <p className={styles.columnEmpty}>Cargando tu suscripción...</p>
  const daysToDue = Math.ceil((new Date(billing.dueAt) - Date.now()) / 86_400_000)
  const statusText = billing.initialTrial && billing.status !== 'suspended' ? 'Período inicial' : billing.requiresInitialPayment ? 'Pago inicial pendiente' : billing.status === 'suspended'
    ? 'Cuenta suspendida'
    : billing.status === 'grace' ? 'Vencida, con plazo para pagar' : 'Al día'

  async function pay() {
    onError('')
    const paymentTab = window.open('', '_blank')
    if (!paymentTab) {
      onError('El navegador bloqueó la pestaña de pago. Permití las ventanas emergentes e intentá de nuevo.')
      return
    }
    paymentTab.opener = null
    setIsPaying(true)
    try {
      const result = await apiRequest('/partner/billing/checkout', { method: 'POST', token })
      if (paymentTab.closed) throw new Error('La pestaña de pago se cerró. Intentá nuevamente.')
      paymentTab.location.href = result.url
    } catch (payError) {
      paymentTab.close()
      onError(payError.message)
    } finally {
      setIsPaying(false)
    }
  }

  async function changePlan(plan) {
    setIsChangingPlan(true)
    onError('')
    try {
      const result = await apiRequest('/partner/billing/plan', { method: 'PUT', token, body: { plan } })
      setBilling(result.billing)
      onPlanChange(result.billing.plan)
      setSelectedPlan('')
    } catch (changeError) {
      onError(changeError.message)
    } finally {
      setIsChangingPlan(false)
    }
  }

  return <section className={styles.billingPanel}>
    {isSuspended && <div className={styles.billingSuspended}><AlertCircle size={18} /><div><strong>Tu cuenta está suspendida por falta de pago.</strong><p>No se borró nada: tus productos, clientes, puntos y pedidos siguen guardados. Apenas pagues, vas a poder volver a usarla y tu tienda vuelve a estar disponible.</p></div></div>}
    <div className={styles.billingCard}>
      <div className={styles.billingHead}>
        <span className={styles.planPill}>Plan {billing.planLabel}</span>
        <em className={`${styles.billingStatus} ${styles[`billing_${billing.status === 'payment_required' ? 'suspended' : billing.status}`]}`}>{statusText}</em>
      </div>
      <dl className={styles.billingFacts}>
        <div><dt>Importe mensual</dt><dd>{currency.format(billing.price)}</dd></div>
        {!billing.requiresInitialPayment && <div><dt>{billing.status === 'active' ? 'Próximo vencimiento' : 'Venció el'}</dt><dd>{formatLongDate(billing.dueAt)}</dd></div>}
        {billing.status === 'active' && <div><dt>Faltan</dt><dd>{daysToDue <= 0 ? 'Vence hoy' : `${daysToDue} día${daysToDue === 1 ? '' : 's'}`}</dd></div>}
        {billing.status === 'grace' && <div><dt>Pagá hasta el</dt><dd>{formatLongDate(billing.graceEndsAt)}</dd></div>}
      </dl>
      <div className={styles.planChange}>
        <label htmlFor="billing-plan">Cambiar plan ahora</label>
        <div className={styles.planChangeControls}>
          <select id="billing-plan" value={selectedPlan} onChange={(event) => setSelectedPlan(event.target.value)} disabled={isChangingPlan}>
            <option value="">Elegí un plan</option>
            {(billing.availablePlans || []).map((plan) => <option key={plan.id} value={plan.id} disabled={billing.plan === plan.id}>{plan.label} · {currency.format(plan.price)}/mes</option>)}
          </select>
          <button type="button" className={styles.textButton} disabled={!selectedPlan || isChangingPlan} onClick={() => changePlan(selectedPlan)}>{isChangingPlan ? 'Guardando...' : 'Cambiar ahora'}</button>
        </div>
        <p>El plan elegido queda activo de inmediato. El próximo pago se cobrará con el importe mensual de ese plan.</p>
      </div>
      <button type="button" className={styles.payButton} disabled={isPaying || !billing.canPay || !billing.paymentsConfigured} onClick={pay}>
        {isPaying ? <LoaderCircle size={16} className={styles.spinner} /> : <CreditCard size={16} />} Pagar {currency.format(billing.price)} con Mercado Pago
      </button>
      {billing.initialTrial && billing.status !== 'suspended' && <p className={styles.billingHint}>Tenés 30 días de prueba gratis. Aboná antes del {formatLongDate(billing.dueAt)} para evitar la suspensión.</p>}
      {!billing.paymentsConfigured && <p className={styles.billingHint}>{billing.paymentConfigurationMessage || 'El pago online todavía no está habilitado. Contactá a Dotty.'}</p>}
      {billing.paymentsConfigured && !billing.canPay && <p className={styles.billingHint}>El botón de pago se habilita 10 días antes del vencimiento.</p>}
      <p className={styles.billingHint}>Si no pagás dentro de los 5 días posteriores al vencimiento, la cuenta se suspende. No se elimina ningún dato.</p>
    </div>
    <div className={styles.billingCard}>
      <h2>Pagos realizados</h2>
      {(billing.payments || []).length === 0 ? <p className={styles.billingHint}>Todavía no registramos pagos.</p> : <ul className={styles.billingPayments}>
        {billing.payments.map((payment) => <li key={payment.id}><span>{formatLongDate(payment.paidAt)}        <small>Plan {planLabels[payment.plan] || 'Básico'}{payment.periodEnd ? ` · cubre hasta el ${formatLongDate(payment.periodEnd)}` : ''}</small></span><strong>{currency.format(payment.amount)}</strong></li>)}
      </ul>}
    </div>
  </section>
}

function OrderHistory({ orders, onClose }) {
  const [selected, setSelected] = useState(null)
  const zone = 'America/Argentina/Buenos_Aires'
  const dateTime = (value) => new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(new Date(value))

  return <div className={styles.historyBackdrop} role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className={styles.historyDialog} role="dialog" aria-modal="true" aria-labelledby="history-title">
      <header>
        {selected && <button type="button" className={styles.historyBack} onClick={() => setSelected(null)}><ArrowLeft size={15} /> Volver</button>}
        <h2 id="history-title">{selected ? `Pedido #${selected.id}` : 'Historial de pedidos'}</h2>
        <button type="button" className={styles.historyClose} aria-label="Cerrar" onClick={onClose}><X size={16} /></button>
      </header>
      {!selected
        ? orders.length === 0 ? <p className={styles.columnEmpty}>Todavía no hay pedidos.</p> : <ul className={styles.historyList}>
          {orders.map((order) => <li key={order.id}><button type="button" onClick={() => setSelected(order)}>
            <span><strong>#{order.id}</strong> · {order.firstName} {order.lastName}<small>{dateTime(order.createdAt)}{order.fulfillmentType ? ` · ${order.fulfillmentType === 'delivery' ? 'Delivery' : 'Retiro'}` : ''}</small></span>
            <span className={styles.historyRight}><strong>{currency.format(order.total)}</strong><em className={`${styles.historyStatus} ${styles[`status_${order.status}`] || ''}`}>{statusLabels[order.status]}</em></span>
          </button></li>)}
        </ul>
        : <div className={styles.historyDetail}>
          <dl>
            <div><dt>Fecha</dt><dd>{dateTime(selected.createdAt)}hs</dd></div>
            {selected.publicCode && <div><dt>Código</dt><dd>{selected.publicCode}</dd></div>}
            <div><dt>Estado</dt><dd>{statusLabels[selected.status]}</dd></div>
            <div><dt>Cliente</dt><dd>{selected.firstName} {selected.lastName}</dd></div>
            <div><dt>Teléfono</dt><dd><a href={`tel:${selected.phone}`}>{selected.phone}</a></dd></div>
            {selected.fulfillmentType && <div><dt>Entrega</dt><dd>{selected.fulfillmentType === 'delivery' ? 'Delivery' : 'Retira en el local'}</dd></div>}
            {selected.deliveryAddress && <div><dt>Dirección</dt><dd>{selected.deliveryAddress}{selected.deliveryFloor ? `, piso ${selected.deliveryFloor}` : ''}{selected.deliveryApartment ? `, depto ${selected.deliveryApartment}` : ''}</dd></div>}
            {selected.deliveryReference && <div><dt>Referencia</dt><dd>{selected.deliveryReference}</dd></div>}
            {selected.deliveryLat != null && <div><dt>Ubicación</dt><dd><a href={`https://www.google.com/maps?q=${selected.deliveryLat},${selected.deliveryLng}`} target="_blank" rel="noreferrer">Ver ubicación exacta</a></dd></div>}
            {selected.paymentMethod && <div><dt>Pago</dt><dd>{selected.paymentMethod === 'mercado_pago' ? 'Mercado Pago' : 'Efectivo'}{selected.cashPaymentAmount ? ` · paga con ${currency.format(selected.cashPaymentAmount)} (vuelto ${currency.format(selected.cashPaymentAmount - selected.total)})` : ''}</dd></div>}
            {selected.customerNotes && <div><dt>Aclaraciones</dt><dd>{selected.customerNotes}</dd></div>}
          </dl>
          <ul className={styles.historyItems}>{selected.items.map((item, index) => <li key={`${item.id}-${index}`}><span>{item.quantity} x {item.name}{item.addOns?.length > 0 && <small>Agregados: {item.addOns.map((addon) => addon.name).join(', ')}</small>}{item.isReward && <small>Canje por {item.pointsSpent} puntos</small>}</span><strong>{currency.format(item.unitPrice * item.quantity)}</strong></li>)}</ul>
          {Number(selected.discountAmount) > 0 && <p className={styles.historyLine}><span>Descuento · {selected.discountName}</span><strong>−{currency.format(selected.discountAmount)}</strong></p>}
          <p className={`${styles.historyLine} ${styles.historyTotal}`}><span>Total</span><strong>{currency.format(selected.total)}</strong></p>
          <p className={styles.pointsEarned}>{selected.status === 'cancelled' ? `${selected.pointsAwarded} puntos revertidos` : `+${selected.pointsAwarded} puntos acreditados`}</p>
        </div>}
    </section>
  </div>
}

function OrdersBoard({ orders, businessName, busyOrderId, onChangeStatus, isMobile }) {
  const [printingOrderId, setPrintingOrderId] = useState(null)
  const [expandedOrderId, setExpandedOrderId] = useState(null)
  const [mobileStatus, setMobileStatus] = useState('in_process')

  function toggleOrder(event, orderId) {
    if (event.target.closest('a, button')) return
    setExpandedOrderId((current) => (current === orderId ? null : orderId))
  }

  useEffect(() => {
    const clearPrintingOrder = () => setPrintingOrderId(null)
    window.addEventListener('afterprint', clearPrintingOrder)
    return () => window.removeEventListener('afterprint', clearPrintingOrder)
  }, [])

  function printTicket(orderId) {
    setPrintingOrderId(orderId)
    window.setTimeout(() => window.print(), 50)
  }

  return <>
    {isMobile && <nav className={styles.mobileOrderTabs} aria-label="Estados de pedidos">
      {orderStatuses.map((status) => <button key={status.id} type="button" className={mobileStatus === status.id ? styles.mobileOrderTabActive : ''} aria-pressed={mobileStatus === status.id} onClick={() => setMobileStatus(status.id)}>
        <span>{mobileOrderLabels[status.id]}</span><strong>{orders.filter((order) => order.status === status.id).length}</strong>
      </button>)}
    </nav>}
    <div className={styles.board}>
    {orderStatuses.filter((status) => !isMobile || status.id === mobileStatus).map((status) => {
      const columnOrders = orders.filter((order) => order.status === status.id)
      const columnHasPrintingOrder = columnOrders.some((order) => order.id === printingOrderId)
      return <section className={`${styles.orderColumn} ${columnHasPrintingOrder ? styles.printingOrderColumn : ''}`} key={status.id}>
        <header className={styles.columnHeader}><h2>{status.label}</h2><span>{columnOrders.length}</span></header>
        {columnOrders.length === 0 ? <p className={styles.columnEmpty}>Sin pedidos</p> : <div className={styles.columnScroll}>{columnOrders.map((order) => {
          const collapsible = order.status !== 'in_process'
          const showDetails = !collapsible || expandedOrderId === order.id
          return (
          <article className={`${styles.orderCard} ${collapsible ? styles.collapsibleOrder : ''} ${printingOrderId === order.id ? styles.printingOrder : ''}`} key={order.id} onClick={collapsible ? (event) => toggleOrder(event, order.id) : undefined}>
            <OrderTicket order={order} businessName={businessName} />
            <div className={styles.orderHeading}><strong>Pedido #{order.id}</strong><time>{new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' }).format(new Date(order.createdAt))}</time></div>
            <p className={styles.customerName}>{order.firstName} {order.lastName}</p>
            <a className={styles.orderPhone} href={`tel:${order.phone}`}>{order.phone}</a>
            {order.publicCode && <p className={styles.orderPhone}>Código: {order.publicCode}</p>}
            {order.fulfillmentType === 'pickup' && <p className={styles.orderPhone}>🏪 Retira en el local</p>}
            {order.deliveryAddress && <p className={styles.orderPhone}>🛵 Delivery: {order.deliveryAddress}{order.deliveryFloor ? `, piso ${order.deliveryFloor}` : ''}{order.deliveryApartment ? `, depto ${order.deliveryApartment}` : ''}{order.deliveryReference ? ` (${order.deliveryReference})` : ''}</p>}
            {order.deliveryLat != null && <a className={styles.orderPhone} href={`https://www.google.com/maps?q=${order.deliveryLat},${order.deliveryLng}`} target="_blank" rel="noreferrer">Ver ubicación exacta</a>}
            {order.paymentMethod && <p className={styles.orderPhone}>💳 {order.paymentMethod === 'mercado_pago' ? 'Mercado Pago' : 'Efectivo'}{order.cashPaymentAmount ? ` · paga con ${currency.format(order.cashPaymentAmount)} (vuelto ${currency.format(order.cashPaymentAmount - order.total)})` : ''}</p>}
            {order.customerNotes && <p className={styles.orderPhone}>📝 {order.customerNotes}</p>}
            {isMobile && collapsible && <button className={styles.orderDetailsButton} type="button" aria-expanded={showDetails} onClick={() => setExpandedOrderId(showDetails ? null : order.id)}>{showDetails ? 'Ocultar productos' : 'Ver productos'} <ChevronDown size={16} /></button>}
            {showDetails && <ul>{order.items.map((item, index) => <li key={`${item.id}-${index}`}><span>{item.quantity} x {item.name}{item.addOns?.length > 0 && <small>Agregados: {item.addOns.map((addon) => `${addon.name} (+${currency.format(addon.price)})`).join(', ')}</small>}{item.isReward && <small>Canje por {item.pointsSpent} puntos</small>}</span><strong>{currency.format(item.unitPrice * item.quantity)}</strong></li>)}</ul>}
            {Number(order.discountAmount) > 0 && <>
              <div className={styles.orderTotal}><span>Subtotal</span><strong>{currency.format(order.subtotal || order.total)}</strong></div>
              <div className={styles.orderDiscount}><span>Descuento · {order.discountName} ({order.discountPointsSpent} pts)</span><strong>−{currency.format(order.discountAmount)}</strong></div>
            </>}
            <div className={styles.orderTotal}><span>Total</span><strong>{currency.format(order.total)}</strong></div>
            <p className={styles.pointsEarned}>{order.status === 'cancelled' ? `${order.pointsAwarded} puntos revertidos` : `+${order.pointsAwarded} puntos acreditados`}</p>
            <div className={styles.orderActions}>
              <button className={styles.printTicketButton} type="button" aria-label={`Imprimir ticket del pedido ${order.id}`} title="Imprimir ticket" onClick={() => printTicket(order.id)}><Printer size={14} /></button>
              {order.status !== 'cancelled' && <>
                {order.status === 'in_process' && <button className={styles.confirmButton} type="button" disabled={busyOrderId === order.id} onClick={() => onChangeStatus(order, 'confirmed')}><Check size={14} /> Confirmar pedido</button>}
                {order.status === 'confirmed' && <>
                  <button className={styles.sendButton} type="button" disabled={busyOrderId === order.id} onClick={() => onChangeStatus(order, 'sent')}><Check size={14} /> Marcar enviado</button>
                  <a className={styles.whatsappButton} href={`https://wa.me/${String(order.phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(`¡Pedido confirmado! Hola ${order.firstName}, confirmamos tu pedido #${order.id} en ${businessName}. Ya lo estamos preparando.`)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Avisar por WhatsApp</a>
                </>}
                <button className={styles.cancelButton} type="button" disabled={busyOrderId === order.id} onClick={() => onChangeStatus(order, 'cancelled')}><X size={14} /> Cancelar pedido</button>
              </>}
              {busyOrderId === order.id && <LoaderCircle size={16} className={styles.spinner} />}
            </div>
          </article>
          )
        })}</div>}
      </section>
    })}
    </div>
  </>
}

export default PartnerDashboard
