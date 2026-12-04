import { useEffect, useState, lazy, Suspense } from 'react'
import { ArrowRight, Award, Clock3, Flame, Gift, LoaderCircle, LogIn, MapPin, MessageCircle, Minus, Plus, Printer, ShoppingBag, Store, X } from 'lucide-react'
import { apiRequest, apiUrl } from '../lib/api.js'
import { getBusinessFontVariables } from '../lib/businessStyle.js'
import { currency } from '../data/menu.js'
import AuthModal from './AuthModal.jsx'
import PushNotifications from './PushNotifications.jsx'
import styles from './LocalStorefront.module.css'

const LocationPicker = lazy(() => import('./LocationPicker.jsx'))

const paymentLabels = { mercado_pago: 'Mercado Pago', cash: 'Efectivo' }
const dayNames = { 0: 'domingos', 1: 'lunes', 2: 'martes', 3: 'miércoles', 4: 'jueves', 5: 'viernes', 6: 'sábados' }
function formatRewardDays(days = []) {
  const names = [1, 2, 3, 4, 5, 6, 0].filter((day) => days.includes(day)).map((day) => dayNames[day])
  return `los ${names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`   : names[0]}`
}

function calculateCartDiscount(reward, cart) {
  const lineTotal = (item) => Number(item.price) * item.quantity
  const scope = reward.discountScope || 'total'
  const eligible = cart.reduce((sum, item) => {
    if (scope === 'total') return sum + lineTotal(item)
    if (scope === 'category') return item.category === reward.discountCategory ? sum + lineTotal(item) : sum
    if (item.partProducts?.length) {
      return sum + item.partProducts.filter((part) => String(part.id) === String(reward.productId)).reduce((partSum, part) => partSum + part.price, 0) * item.quantity
    }
    return String(item.id) === String(reward.productId) ? sum + lineTotal(item) : sum
  }, 0)
  return reward.discountType === 'percentage'
    ? Math.round(eligible * Number(reward.discountValue) / 100)
    : Math.min(eligible, Number(reward.discountValue))
}
const fulfillmentLabel = (order) => order.fulfillmentType === 'delivery' ? `Delivery - ${order.deliveryAddress}` : 'Retira en el local'
const formatOrderDate = (value) => new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(value))
const isValidWhatsapp = (value) => typeof value === 'string' && /^\+?[0-9]{8,15}$/.test(value.replace(/[\s()-]/g, ''))
const orderTrackingCopy = {
  in_process: { title: 'Pedido recibido', message: 'Esperando la confirmación del local.' },
  confirmed: { title: '¡Pedido confirmado!', message: 'El local ya está preparando tu pedido.' },
  sent: { title: 'Pedido enviado', message: 'El local marcó tu pedido como enviado o listo para retirar.' },
  cancelled: { title: 'Pedido cancelado', message: 'Contactá al local si tenés alguna duda.' },
}
function formatTodaysOpeningHours(openingHours) {
  if (!openingHours) return ''
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
  const dayCodes = { Mon: 'Lun', Tue: 'Mar', Wed: 'Mié', Thu: 'Jue', Fri: 'Vie', Sat: 'Sáb', Sun: 'Dom' }
  const today = openingHours.split(' · ').find((entry) => entry.startsWith(`${dayCodes[weekday]}: `))
  return today ? `Hoy: ${today.slice(today.indexOf(':') + 2)}` : openingHours
}

function buildWhatsappMessage(order, user, business) {
  const money = (value) => currency.format(value)
  const date = new Date(order.createdAt)
  const datePart = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }).format(date)
  const timePart = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' }).format(date)
  const groups = new Map()
  for (const item of order.items) {
    const category = item.isReward ? 'Canje' : item.category || 'Otros'
    groups.set(category, [...(groups.get(category) || []), item])
  }
  const itemBlocks = [...groups].map(([category, items]) => [
    `*${category}*`,
    ...items.flatMap((item) => [
      `${item.quantity}x ${item.name}: ${money(item.unitPrice * item.quantity)}${item.isReward ? ` (canje por ${item.pointsSpent} puntos)` : ''}`,
      ...(item.addOns?.length ? ['   Agregados:', ...item.addOns.map((addon) => `   - ${addon.name}${addon.price ? ` (+${money(addon.price)})` : ''}`)] : []),
    ]),
  ].join('\n'))
  const isDelivery = order.fulfillmentType === 'delivery'
  const mapUrl = order.deliveryLat != null && order.deliveryLng != null
    ? `https://www.google.com/maps?q=${order.deliveryLat},${order.deliveryLng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.deliveryAddress)}`
  const cashLine = order.paymentMethod === 'cash' && order.cashPaymentAmount
    ? [`*Paga con:* ${money(order.cashPaymentAmount)} (vuelto ${money(order.cashPaymentAmount - order.total)})`]
    : []
  const lines = [
    `Hola ${business.name}! Quiero hacerte un pedido`,
    '',
    `*Pedido:* #${order.id} / ${order.publicCode}`,
    `*Fecha:* ${datePart} - ${timePart}hs`,
    `*Nombre:* ${order.customerFirstName} ${order.customerLastName}`.trim(),
    `*Teléfono:* ${user.phone}`,
    '',
    `*Forma de pago:* ${paymentLabels[order.paymentMethod]}`,
    ...cashLine,
    `*Total:* ${money(order.total)}`,
    '',
    `*Entrega:* ${isDelivery ? 'Delivery' : 'Retira en el local'}`,
    ...(isDelivery ? [`*Dirección:* ${order.deliveryAddress}`, ...(order.deliveryFloor ? [`*Piso:* ${order.deliveryFloor}`] : []), ...(order.deliveryApartment ? [`*Depto:* ${order.deliveryApartment}`] : []), ...(order.deliveryReference ? [`*Referencia:* ${order.deliveryReference}`] : []), `*Ubicación${order.deliveryLat != null ? ' exacta' : ''}:* ${mapUrl}`] : business.address ? [`*Retira en:* ${business.address}`] : []),
    ...(order.customerNotes ? [`*Aclaraciones:* ${order.customerNotes}`] : []),
    '',
    '_Detalle del pedido_',
    '',
    itemBlocks.join('\n\n'),
    '',
    ...(order.discountAmount ? [`Subtotal: ${money(order.subtotal)}`, `Descuento ${order.discountName}: -${money(order.discountAmount)} (${order.discountPointsSpent} puntos)`] : []),
    `*TOTAL: ${money(order.total)}*`,
    '',
    '_Quedo atento/a a tu confirmación y al horario estimado de entrega. Gracias!_',
  ]
  return lines.join('\n')
}

function LocalStorefront({ slug, session, onAuthenticate, onSignOut, isPreview = false, previewData = null }) {
  const orderTrackingStorageKey = `sabor-vivo-order-${slug}-${session?.user?.id || 'guest'}`
  const [storeData, setStoreData] = useState(previewData)
  const [cart, setCart] = useState([])
  const [fractionalSelections, setFractionalSelections] = useState([])
  const [customizingProduct, setCustomizingProduct] = useState(null)
  const [selectedAddonIds, setSelectedAddonIds] = useState([])
  const [isAuthOpen, setIsAuthOpen] = useState(false)
  const [isCartOpen, setIsCartOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [redeemingId, setRedeemingId] = useState(null)
  const [selectedRewardId, setSelectedRewardId] = useState(null)
  const [orderReceipt, setOrderReceipt] = useState(null)
  const [trackedOrderId, setTrackedOrderId] = useState(() => window.localStorage.getItem(orderTrackingStorageKey) || '')
  const [trackedOrder, setTrackedOrder] = useState(null)
  const [error, setError] = useState('')
  const [contactError, setContactError] = useState('')
  const [notice, setNotice] = useState('')
  const [deliveryAddress, setDeliveryAddress] = useState(() => window.localStorage.getItem('sabor-vivo-address') || '')
  const [customerFirstName, setCustomerFirstName] = useState(() => window.localStorage.getItem('sabor-vivo-first-name') || session?.user?.firstName || '')
  const [customerLastName, setCustomerLastName] = useState(() => window.localStorage.getItem('sabor-vivo-last-name') || session?.user?.lastName || '')
  const [fulfillmentType, setFulfillmentType] = useState('')
  const [deliveryReference, setDeliveryReference] = useState('')
  const [deliveryFloor, setDeliveryFloor] = useState('')
  const [deliveryApartment, setDeliveryApartment] = useState('')
  const [coordinates, setCoordinates] = useState(null)
  const [isLocating, setIsLocating] = useState(false)
  const [cashAmount, setCashAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [customerNotes, setCustomerNotes] = useState('')
  const [activeCategory, setActiveCategory] = useState(null)
  const [activePromoVideoIndex, setActivePromoVideoIndex] = useState(0)
  const [referralCode, setReferralCode] = useState('')
  const [referralCopied, setReferralCopied] = useState(false)
  const referralStorageKey = `sabor-vivo-ref-${slug}`

  useEffect(() => {
    if (isPreview) return
    const incomingCode = new URLSearchParams(window.location.search).get('ref')
    if (incomingCode && /^[0-9A-Za-z]{10}$/.test(incomingCode)) window.localStorage.setItem(referralStorageKey, incomingCode.toUpperCase())
  }, [isPreview, referralStorageKey])

  useEffect(() => {
    setTrackedOrderId(window.localStorage.getItem(orderTrackingStorageKey) || '')
    setTrackedOrder(null)
  }, [orderTrackingStorageKey])

  useEffect(() => {
    if (isPreview || !trackedOrderId || !session?.token || session.user?.role !== 'customer') return
    let isCurrent = true
    let intervalId
    async function refreshOrderStatus() {
      try {
        const result = await apiRequest(`/orders/${encodeURIComponent(trackedOrderId)}/status`, { token: session.token })
        if (!isCurrent) return
        setTrackedOrder(result)
        if (result.status === 'sent' || result.status === 'cancelled') window.clearInterval(intervalId)
      } catch (statusError) {
        if (!isCurrent || statusError.status !== 404) return
        window.localStorage.removeItem(orderTrackingStorageKey)
        setTrackedOrderId('')
        setTrackedOrder(null)
        window.clearInterval(intervalId)
      }
    }
    refreshOrderStatus()
    intervalId = window.setInterval(refreshOrderStatus, 5000)
    return () => {
      isCurrent = false
      window.clearInterval(intervalId)
    }
  }, [isPreview, orderTrackingStorageKey, session?.token, session?.user?.role, trackedOrderId])

  const canInvite = !isPreview && Boolean(storeData?.business?.referralEnabled) && session?.user?.role === 'customer'
  useEffect(() => {
    if (!canInvite) { setReferralCode(''); return }
    let isCurrent = true
    apiRequest(`/public/businesses/${encodeURIComponent(slug)}/referral-code`, { token: session.token })
      .then((result) => { if (isCurrent) setReferralCode(result.code || '') })
      .catch(() => { if (isCurrent) setReferralCode('') })
    return () => { isCurrent = false }
  }, [canInvite, slug, session?.token])

  async function copyReferralLink() {
    const link = `${window.location.origin}/local/${slug}?ref=${referralCode}`
    try {
      await navigator.clipboard.writeText(link)
      setReferralCopied(true)
      window.setTimeout(() => setReferralCopied(false), 2500)
    } catch { window.prompt('Copiá tu link de invitación:', link) }
  }

  useEffect(() => {
    if (isPreview && previewData) {
      setStoreData(previewData)
      setError('')
      return
    }
    let isCurrent = true
    apiRequest(`/public/businesses/${encodeURIComponent(slug)}`)
      .then((result) => { if (isCurrent) setStoreData(result) })
      .catch((requestError) => { if (isCurrent) setError(requestError.message) })
    return () => { isCurrent = false }
  }, [isPreview, previewData, slug])

  const business = storeData?.business
  const promoVideos = storeData?.promoVideos || []
  const currentPromoVideoIndex = promoVideos.length ? activePromoVideoIndex % promoVideos.length : 0
  useEffect(() => { setActivePromoVideoIndex(0) }, [business?.slug, promoVideos.map((video) => video.id).join('|')])
  const products = storeData?.products || []
  const categories = storeData?.categories || []
  const categoryAddons = storeData?.addons || []
  const rewards = storeData?.rewards || []
  const bestSellerIds = new Set(storeData?.bestSellerIds || [])
  const bestSellers = products.filter((product) => bestSellerIds.has(product.id))
  const productCategoryNames = new Set(products.map((product) => product.category))
  const categoryNames = [
    ...categories.map((category) => category.name).filter((name) => productCategoryNames.delete(name)),
    ...productCategoryNames,
  ]
  const deliveryEnabled = business?.deliveryEnabled !== false
  const addonsEnabled = business?.addonsEnabled !== false
  const currentTab = categoryNames.includes(activeCategory) ? activeCategory : categoryNames[0]
  const visibleProducts = products.filter((product) => product.category === currentTab)
  const currentCategory = categories.find((category) => category.name === currentTab)
  const fractionalParts = Number(currentCategory?.fractionalParts || 0)
  const currentFractionalSelections = fractionalSelections.filter((part) => part.category === currentTab)
  const orderedBestSellers = [...bestSellers].sort((a, b) => (storeData.bestSellerIds.indexOf(a.id) - storeData.bestSellerIds.indexOf(b.id)))

  function renderProduct(product) {
    const productCategory = categories.find((category) => category.name === product.category)
    const productFractionalParts = Number(productCategory?.fractionalParts || 0)
    const selectedPartsForProductCategory = fractionalSelections.filter((part) => part.category === product.category).length
    const selectedProductParts = fractionalSelections.filter((part) => String(part.id) === String(product.id)).length
    const productAddons = addonsEnabled ? categoryAddons.filter((addon) => addon.category === product.category && (addon.productId == null || String(addon.productId) === String(product.id))) : []
    const productCartItems = cart.filter((item) => String(item.id) === String(product.id))
    const productCartCount = productCartItems.reduce((sum, item) => sum + item.quantity, 0)
    const cartItem = productCartItems.find((item) => !(item.selectedAddOns || []).length)
    return <article className={styles.product} key={product.id}>
      {product.imageDataUrl ? <div className={styles.productImageFrame}><img className={styles.productImage} src={product.imageDataUrl} alt={product.name} style={{ '--image-scale': product.imageScale || 1, '--image-position-x': `${product.imagePositionX ?? 50}%`, '--image-position-y': `${product.imagePositionY ?? 50}%` }} /></div> : <div className={styles.productPlaceholder}><Store size={25} /></div>}
      <div className={styles.productInfo}>
        <span className={styles.category}>{product.category}{bestSellerIds.has(product.id) && <em className={styles.bestSellerBadge}><Flame size={11} /> Más vendido</em>}</span><h3>{product.name}</h3>
        <p>{product.description}</p>
        <div className={styles.productBottom}><strong>{currency.format(product.price)}{productFractionalParts > 0 && <small> / parte</small>}</strong><span><Award size={14} /> {pointsMultiplier > 1 && <s className={styles.oldPoints}>+{product.pointsPerUnit} pts</s>} <b className={pointsMultiplier > 1 ? styles.doublePoints : undefined}>+{product.pointsPerUnit * pointsMultiplier} pts</b></span></div>
        {productFractionalParts > 0
          ? <button className={styles.addButton} type="button" disabled={isPreview || selectedPartsForProductCategory >= productFractionalParts} onClick={() => { setActiveCategory(product.category); setFractionalSelections((current) => current.length && current[0].category !== product.category ? [product] : [...current, product]) }}>{selectedProductParts ? `Agregar otra parte · ${selectedProductParts} elegida${selectedProductParts > 1 ? 's' : ''}` : 'Elegir esta parte'} <Plus size={15} /></button>
          : productAddons.length > 0
          ? <button className={styles.addButton} type="button" disabled={isPreview} onClick={() => openProductCustomizer(product)}>{productCartCount ? `Personalizar · ${productCartCount} en pedido` : 'Personalizar'} <Plus size={15} /></button>
          : cartItem ? <div className={styles.quantity}><button type="button" aria-label={`Quitar una unidad de ${product.name}`} onClick={() => changeQuantity(product, -1)}><Minus size={15} /></button><span>{cartItem.quantity}</span><button type="button" aria-label={`Agregar una unidad de ${product.name}`} onClick={() => changeQuantity(product, 1)}><Plus size={15} /></button></div> : <button className={styles.addButton} type="button" disabled={isPreview} onClick={() => changeQuantity(product, 1)}>Agregar <Plus size={15} /></button>}
      </div>
    </article>
  }

  function removeFractionalPart(index) {
    setFractionalSelections((current) => current.filter((_, partIndex) => partIndex !== index))
  }

  function addFractionalCombination() {
    if (!currentCategory || fractionalParts < 2 || currentFractionalSelections.length !== fractionalParts) return
    const selected = currentFractionalSelections
    const partProductIds = selected.map((part) => part.id)
    const sortedIds = [...partProductIds].map(String).sort()
    const cartKey = `fractional:${currentCategory.name}:${sortedIds.join(':')}`
    const totalPrice = selected.reduce((sum, part) => sum + Number(part.price), 0)
    const totalPoints = selected.reduce((sum, part) => sum + Number(part.pointsPerUnit || 0), 0)
    const combinedItem = {
      ...selected[0],
      name: `${currentCategory.name}: ${selected.map((part) => part.name).join(' + ')}`,
      price: totalPrice,
      basePrice: totalPrice,
      pointsPerUnit: totalPoints,
      partProductIds,
      partProducts: selected.map((part) => ({ id: part.id, price: Number(part.price) })),
      partNames: selected.map((part) => part.name),
      selectedAddOns: [],
      cartKey,
    }
    const hasCombinationAddons = addonsEnabled && categoryAddons.some((addon) => addon.category === currentCategory.name && addon.productId == null)
    if (hasCombinationAddons) {
      setCustomizingProduct(combinedItem)
      setSelectedAddonIds([])
      return
    }
    setCart((current) => {
      const existing = current.find((item) => item.cartKey === cartKey)
      return existing
        ? current.map((item) => item.cartKey === cartKey ? { ...item, quantity: item.quantity + 1 } : item)
        : [...current, { ...combinedItem, quantity: 1 }]
    })
    setFractionalSelections([])
    setIsCartOpen(true)
  }
  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const selectedReward = rewards.find((reward) => String(reward.id) === String(selectedRewardId))
  const selectedDiscountReward = selectedReward?.rewardType === 'discount' ? selectedReward : null
  const selectedProductReward = selectedReward?.rewardType === 'product' && selectedReward.productId ? selectedReward : null
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0) + (selectedProductReward ? 1 : 0)
  const discountAmount = selectedDiscountReward ? calculateCartDiscount(selectedDiscountReward, cart) : 0
  const discountNotApplicable = Boolean(selectedDiscountReward) && discountAmount === 0
  const sortedRewardCosts = [...rewards].map((reward) => reward.pointsCost).sort((a, b) => a - b)
  const userPoints = isPreview ? Math.round((sortedRewardCosts[0] || 100) / 2) : Number(session?.user?.points || 0)
  const isCustomer = !isPreview && session?.user?.role === 'customer'
  const suggestedDiscount = isCustomer && !selectedReward
    ? rewards
      .filter((reward) => reward.rewardType === 'discount' && reward.discountScope !== 'total' && reward.pointsCost <= userPoints && reward.availableToday !== false)
      .map((reward) => ({ reward, saving: calculateCartDiscount(reward, cart) }))
      .filter((option) => option.saving > 0)
      .sort((a, b) => b.saving - a.saving)[0]
    : null
  const finalTotal = cartTotal - discountAmount
  const pointsMultiplier = business?.bonusPointsActiveToday ? 2 : 1
  const nextReward = [...rewards].sort((a, b) => a.pointsCost - b.pointsCost).find((reward) => reward.pointsCost > userPoints)
  const pointsTotal = cart.reduce((sum, item) => sum + item.pointsPerUnit * item.quantity, 0) * pointsMultiplier
  useEffect(() => {
    if (business && !deliveryEnabled) setFulfillmentType('pickup')
  }, [business, deliveryEnabled])
  useEffect(() => {
    if (addonsEnabled) return
    setCart((current) => current.map((item) => ({ ...item, price: Number(item.basePrice ?? item.price), selectedAddOns: [] })))
    setCustomizingProduct(null)
    setSelectedAddonIds([])
  }, [addonsEnabled])
  useEffect(() => {
    if (isPreview || !business?.name) return
    const previousTitle = document.title
    document.title = `${business.name} | Dotty`
    return () => { document.title = previousTitle }
  }, [business?.name, isPreview])

  const customizingCombination = Boolean(customizingProduct?.partProductIds)
  const customizerAddons = addonsEnabled && customizingProduct ? categoryAddons.filter((addon) => addon.category === customizingProduct.category && (addon.productId == null || (!customizingCombination && String(addon.productId) === String(customizingProduct.id)))) : []
  const customizerAddonGroups = customizerAddons.reduce((groups, addon) => {
    const name = addon.groupName || 'Opciones adicionales'
    const scope = addon.productId == null ? 'category' : String(addon.productId)
    const key = `${scope}:${name.toLocaleLowerCase('es')}`
    const group = groups.find((item) => item.key === key)
    if (group) group.options.push(addon)
    else groups.push({ key, name, productId: addon.productId, requiredTwo: addon.requiredTwo === true, isRequired: addon.isRequired === true, selectionMode: addon.selectionMode || 'multiple', options: [addon] })
    return groups
  }, [])
  const requiredTwoGroupsReady = customizerAddonGroups.filter((group) => group.requiredTwo).every((group) => group.options.filter((addon) => selectedAddonIds.includes(String(addon.id))).length === 2)
  const mustChooseGroupsReady = customizerAddonGroups.filter((group) => group.isRequired).every((group) => group.options.some((addon) => selectedAddonIds.includes(String(addon.id))))
  const customizerReady = requiredTwoGroupsReady && mustChooseGroupsReady
  const selectedAddonTotal = customizerAddons
    .filter((addon) => selectedAddonIds.includes(String(addon.id)))
    .reduce((sum, addon) => sum + Number(addon.price), 0)

  function changeQuantity(product, amount, addOns = product.selectedAddOns || []) {
    const cartKey = product.cartKey || `${product.id}:${addOns.map((addon) => String(addon.id)).sort().join(',')}`
    const addOnTotal = addOns.reduce((sum, addon) => sum + Number(addon.price), 0)
    setCart((current) => {
      const existing = current.find((item) => item.cartKey === cartKey)
      if (!existing && amount > 0) return [...current, { ...product, cartKey, basePrice: Number(product.basePrice ?? product.price), price: Number(product.basePrice ?? product.price) + addOnTotal, selectedAddOns: addOns, quantity: 1 }]
      return current.map((item) => item.cartKey === cartKey
        ? { ...item, quantity: item.quantity + amount }
        : item).filter((item) => item.quantity > 0)
    })
  }

  function openProductCustomizer(product) {
    const addons = categoryAddons.filter((addon) => addon.category === product.category && (addon.productId == null || String(addon.productId) === String(product.id)))
    if (!addons.length) {
      changeQuantity(product, 1, [])
      return
    }
    setCustomizingProduct(product)
    setSelectedAddonIds([])
  }

  function addCustomizedProduct() {
    if (!customizingProduct) return
    if (!customizerReady) {
      setError('Completá las opciones obligatorias antes de agregar.')
      return
    }
    const addons = customizerAddons.filter((addon) => selectedAddonIds.includes(String(addon.id)))
    if (customizingCombination) {
      const cartKey = `${customizingProduct.cartKey}:${addons.map((addon) => String(addon.id)).sort().join(',')}`
      changeQuantity({ ...customizingProduct, cartKey }, 1, addons)
      setFractionalSelections([])
      setIsCartOpen(true)
    } else changeQuantity(customizingProduct, 1, addons)
    setCustomizingProduct(null)
    setSelectedAddonIds([])
  }

  async function placeOrder() {
    if (isPreview) return
    if (!session?.token || session.user?.role !== 'customer') {
      setIsAuthOpen(true)
      return
    }
    if (!cart.length && !selectedProductReward) return
    if (!customerFirstName.trim()) { setError('Ingresá tu nombre para el pedido.'); return }
    if (!fulfillmentType) { setError('Elegí si querés delivery o retirar en el local.'); return }
    if (fulfillmentType === 'delivery' && !deliveryAddress.trim()) { setError('Ingresá la dirección de entrega.'); return }
    const cashPaymentAmount = paymentMethod === 'cash' && cashAmount ? Number(cashAmount) : null
    if (cashPaymentAmount !== null && (!Number.isSafeInteger(cashPaymentAmount) || cashPaymentAmount < finalTotal)) { setError(`El monto con el que pagás debe ser al menos ${currency.format(finalTotal)}.`); return }
    if (!paymentMethod) { setError('Elegí un método de pago.'); return }
    setIsSubmitting(true)
    setError('')
    try {
      const result = await apiRequest('/orders', {
        method: 'POST',
        token: session.token,
        body: {
          businessSlug: business.slug,
          items: cart.map((item) => ({ id: item.id, quantity: item.quantity, addonIds: (item.selectedAddOns || []).map((addon) => addon.id), ...(item.partProductIds ? { partProductIds: item.partProductIds } : {}) })),
          discountRewardId: selectedDiscountReward?.id ?? null,
          productRewardId: selectedProductReward?.id ?? null,
          customerFirstName,
          customerLastName,
          deliveryAddress,
          deliveryReference,
          deliveryFloor,
          deliveryApartment,
          deliveryLat: coordinates?.lat ?? null,
          deliveryLng: coordinates?.lng ?? null,
          cashPaymentAmount,
          fulfillmentType,
          paymentMethod,
          customerNotes,
          referralCode: window.localStorage.getItem(referralStorageKey) || undefined,
        },
      })
      window.localStorage.removeItem(referralStorageKey)
      window.localStorage.setItem(orderTrackingStorageKey, String(result.order.id))
      setTrackedOrderId(String(result.order.id))
      setTrackedOrder({ id: result.order.id, status: 'in_process' })
      if (fulfillmentType === 'delivery') window.localStorage.setItem('sabor-vivo-address', deliveryAddress.trim())
      window.localStorage.setItem('sabor-vivo-first-name', customerFirstName.trim())
      window.localStorage.setItem('sabor-vivo-last-name', customerLastName.trim())
      onAuthenticate({ ...session, user: result.user })
      setStoreData((current) => ({ ...current, business: { ...current.business, whatsapp: result.businessWhatsapp } }))
      setCart([])
      setSelectedRewardId(null)
      setCustomerNotes('')
      setDeliveryReference('')
      setDeliveryFloor('')
      setDeliveryApartment('')
      setCashAmount('')
      if (isValidWhatsapp(result.businessWhatsapp)) {
        setIsCartOpen(false)
        const phone = result.businessWhatsapp.replace(/\D/g, '')
        const message = buildWhatsappMessage(result.order, result.user, business)
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer')
      } else {
        setError('El pedido quedó registrado, pero el local no tiene un número de WhatsApp válido. Contactá al local para confirmar el pedido.')
      }
    } catch (orderError) { setError(orderError.message) } finally { setIsSubmitting(false) }
  }

  async function openBusinessWhatsapp(event) {
    if (isPreview) return
    event.preventDefault()
    setContactError('')
    try {
      const current = await apiRequest(`/public/businesses/${encodeURIComponent(slug)}`)
      const whatsapp = current.business.whatsapp
      setStoreData(current)
      if (!isValidWhatsapp(whatsapp)) {
        setContactError('El local no tiene un número de WhatsApp válido.')
        return
      }
      window.location.href = `https://wa.me/${whatsapp.replace(/\D/g, '')}`
    } catch (contactRequestError) {
      setContactError(contactRequestError.message)
    }
  }

  async function useCurrentLocation() {
    if (!navigator.geolocation) { setError('Tu navegador no permite obtener la ubicación.'); return }
    setIsLocating(true)
    setError('')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setCoordinates({ lat: Number(coords.latitude.toFixed(6)), lng: Number(coords.longitude.toFixed(6)) }); setIsLocating(false) },
      () => { setError('No pudimos obtener tu ubicación. Revisá el permiso del navegador.'); setIsLocating(false) },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  async function redeemReward(reward) {
    if (isPreview) return
    if (session?.user?.role !== 'customer') {
      setIsAuthOpen(true)
      return
    }
    if (reward.availableToday === false) {
      setError(`Este canje solo está disponible ${formatRewardDays(reward.availableDays)}.`)
      return
    }
    if (session.user.points < reward.pointsCost) {
      setError('Todavía no tenés puntos suficientes para este canje.')
      return
    }
    if (reward.rewardType === 'discount' || (reward.rewardType === 'product' && reward.productId)) {
      const isAlreadySelected = String(selectedRewardId) === String(reward.id)
      setError('')
      setSelectedRewardId(isAlreadySelected ? null : reward.id)
      setNotice(isAlreadySelected
        ? 'Se quitó el canje del pedido.'
        : `${reward.rewardType === 'discount' ? 'El descuento' : `El producto ${reward.productName}`} se aplicará al confirmar el pedido y se descontarán ${reward.pointsCost} puntos.`)
      return
    }
    if (!window.confirm(`¿Canjear ${reward.name} por ${reward.pointsCost} puntos?`)) return
    setRedeemingId(reward.id)
    setError('')
    try {
      const result = await apiRequest(`/public/businesses/${encodeURIComponent(business.slug)}/redeem`, {
        method: 'POST', token: session.token, body: { rewardId: reward.id },
      })
      onAuthenticate({ ...session, user: { ...session.user, points: result.points } })
      setNotice(`Solicitaste ${result.redemption.rewardName}. Restan ${result.points} puntos.`)
    } catch (redeemError) { setError(redeemError.message) } finally { setRedeemingId(null) }
  }

  if (error && !business) return <main className={styles.errorPage}><Store size={28} /><h1>Este local no está disponible</h1><p>{error}</p><a href="/">Ir a Dotty</a></main>
  if (!business) return <main className={styles.loading}><LoaderCircle size={22} className={styles.spinner} /> Cargando el local...</main>

  return (
    <div className={styles.page} style={{ ...getBusinessFontVariables(business.fontFamily), '--store-primary': business.primaryColor || '#c95031', '--store-secondary': business.secondaryColor || '#58705e', '--logo-scale': business.logoScale || 1 }}>
      {isPreview && <div className={styles.previewNotice}><span>Vista previa del cliente</span><small>Los pedidos y canjes están desactivados mientras editás.</small></div>}
      {!isPreview && <header className={styles.header}>
        <div className={styles.headerActions}>
          <button className={styles.mobileCartButton} type="button" onClick={() => setIsCartOpen(true)} aria-label={`Abrir carrito, ${cartCount} productos`}>
            <ShoppingBag size={18} /><span>Mi carrito</span><b>{cartCount}</b>
          </button>
          {session?.user?.role === 'customer' && <span className={styles.points}><Award size={16} /> {session.user.points} pts</span>}
          <button className={styles.accountButton} type="button" onClick={() => session ? onSignOut() : setIsAuthOpen(true)}>
            <LogIn size={16} />{session ? 'Salir' : 'Ingresar'}
          </button>
        </div>
      </header>}
      {isCartOpen && <button className={styles.cartBackdrop} type="button" aria-label="Cerrar carrito" onClick={() => setIsCartOpen(false)} />}

      <section className={`${styles.hero} ${business.bannerDataUrl ? styles.heroWithBanner : ''}`}>
        {business.bannerDataUrl && <img className={styles.heroImage} src={business.bannerDataUrl} alt="" />}
        <div className={styles.heroContent}>
          {business.logoDataUrl && <span className={styles.heroLogoFrame}><img src={business.logoDataUrl} alt={`Logo de ${business.name}`} /></span>}
          <h1>{business.name}</h1>
          {business.description && <p>{business.description}</p>}
          <div className={styles.details}>
            {business.address && <span><MapPin size={15} /> {business.address}</span>}
            {business.openingHours && <span><Clock3 size={15} /> {formatTodaysOpeningHours(business.openingHours)}</span>}
            {business.whatsapp && <a href={`https://wa.me/${business.whatsapp.replace(/\D/g, '')}`} onClick={openBusinessWhatsapp}><MessageCircle size={15} /> WhatsApp</a>}
          </div>
          {contactError && <p role="alert">{contactError}</p>}
        </div>
      </section>
      {business.bonusPointsActiveToday && <div className={styles.bonusNotice}><Award size={16} /><span>Hoy sumás el doble de puntos en todos tus pedidos.</span></div>}
      {!isPreview && session?.user?.role === 'customer' && <PushNotifications slug={slug} token={session.token} orderId={trackedOrderId} onPointsAwarded={(points) => onAuthenticate({ ...session, user: { ...session.user, points } })} />}
      {trackedOrder && <section className={`${styles.orderTrackingNotice} ${styles[`orderTracking_${trackedOrder.status}`] || ''}`} role="status">
        <div><strong>{orderTrackingCopy[trackedOrder.status]?.title || 'Estado del pedido'}</strong><p>Pedido #{trackedOrder.id} · {orderTrackingCopy[trackedOrder.status]?.message || ''}</p></div>
        <button type="button" aria-label="Ocultar seguimiento del pedido" onClick={() => { window.localStorage.removeItem(orderTrackingStorageKey); setTrackedOrderId(''); setTrackedOrder(null) }}><X size={17} /></button>
      </section>}
      {(isPreview || session?.user?.role === 'customer') && <section className={styles.pointsCard} aria-label="Tus puntos">
        <div className={styles.pointsTotal}><span>Tus puntos en {business.name}</span><strong>{userPoints}</strong></div>
        {nextReward
          ? <div className={styles.goal}>
            <div className={styles.goalText}><span>Próximo canje: <b>{nextReward.name}</b></span><span>{userPoints} / {nextReward.pointsCost} pts</span></div>
            <div className={styles.goalBar} role="progressbar" aria-valuemin={0} aria-valuemax={nextReward.pointsCost} aria-valuenow={userPoints}><span style={{ width: `${Math.min(100, userPoints / nextReward.pointsCost * 100)}%` }} /></div>
            <small>Te faltan {nextReward.pointsCost - userPoints} puntos</small>
          </div>
          : rewards.length > 0 && <div className={styles.goal}><div className={styles.goalText}><span>¡Ya podés canjear cualquier recompensa!</span></div><div className={styles.goalBar}><span style={{ width: '100%' }} /></div></div>}
      </section>}

      {promoVideos.length > 0 && <section className={styles.promoVideos} aria-label="Videos del local">
        <div className={styles.promoVideoFrame}>
          <video key={promoVideos[currentPromoVideoIndex].id} className={styles.promoVideo} src={apiUrl(`/public/businesses/${encodeURIComponent(slug)}/videos/${promoVideos[currentPromoVideoIndex].id}`)} controls autoPlay muted playsInline preload="metadata" onEnded={() => setActivePromoVideoIndex((current) => (current + 1) % promoVideos.length)} />
        </div>
        {promoVideos.length > 1 && <div className={styles.promoVideoControls}>
          <button type="button" onClick={() => setActivePromoVideoIndex((current) => (current - 1 + promoVideos.length) % promoVideos.length)}>Anterior</button>
          <div className={styles.promoVideoDots} aria-label={`Video ${currentPromoVideoIndex + 1} de ${promoVideos.length}`}>
            {promoVideos.map((video, index) => <button key={video.id} type="button" className={index === currentPromoVideoIndex ? styles.promoVideoDotActive : ''} aria-label={`Mostrar video ${index + 1}`} aria-current={index === currentPromoVideoIndex ? 'true' : undefined} onClick={() => setActivePromoVideoIndex(index)} />)}
          </div>
          <button type="button" onClick={() => setActivePromoVideoIndex((current) => (current + 1) % promoVideos.length)}>Siguiente</button>
        </div>}
      </section>}

      {business.referralEnabled && Number(business.referralPoints) > 0 && <section className={styles.referralBanner} aria-label="Invitá a un amigo">
        <Gift size={30} />
        <div><strong>¡Invitá a un amigo y sumá {business.referralPoints} puntos!</strong><span>Cuando tu amigo haga su primera compra en {business.name}, los puntos son tuyos.</span></div>
        {!isPreview && <button type="button" onClick={() => (referralCode ? copyReferralLink() : setIsAuthOpen(true))}>{referralCode ? (referralCopied ? 'Link copiado ✓' : 'Copiar mi link') : 'Quiero mi link'}</button>}
      </section>}

      <main className={styles.main}>
        <div className={styles.catalog}>
          {products.length === 0 && <p className={styles.empty}>Este local todavía está preparando su menú.</p>}
          {bestSellers.length > 0 && <section className={styles.bestSellersSection} aria-label="Más vendidos">
            <div className={styles.sectionHead}><div><span className={styles.eyebrow}>Los favoritos</span><h2>Más vendidos</h2></div></div>
            <div className={`${styles.productGrid} ${styles.bestSellersRow}`}>{orderedBestSellers.map(renderProduct)}</div>
          </section>}
          {products.length > 0 && <>
            <div className={styles.sectionHead}><div><span className={styles.eyebrow}>El menú</span><h2>Productos</h2></div><span>{visibleProducts.length} opciones</span></div>
            <nav className={styles.categoryTabs} aria-label="Categorías">
              {categoryNames.map((name) => { const requiredParts = Number(categories.find((category) => category.name === name)?.fractionalParts || 0); return <button type="button" key={name} className={currentTab === name ? styles.categoryTabActive : ''} aria-pressed={currentTab === name} onClick={() => setActiveCategory(name)}>{name}{requiredParts > 0 ? ` · ${requiredParts} partes` : ''}</button> })}
            </nav>
            {fractionalParts > 0 && <section className={styles.fractionalBuilder} aria-label="Armar producto combinable">
              <div><strong>Armá tu producto</strong><p>Elegí {fractionalParts} partes. Se suman los precios de cada una.</p></div>
              <span className={styles.fractionalProgress}>{fractionalSelections.filter((part) => part.category === currentTab).length} / {fractionalParts} elegidas</span>
              {currentFractionalSelections.length > 0 && <ol className={styles.fractionalPartList}>{currentFractionalSelections.map((part, index) => <li key={`${part.id}-${index}`}><span>{part.name} · {currency.format(part.price)}</span><button type="button" aria-label={`Quitar ${part.name}`} onClick={() => removeFractionalPart(fractionalSelections.indexOf(part))}><X size={14} /></button></li>)}</ol>}
              <div className={styles.fractionalBuilderFooter}><strong>Total: {currency.format(currentFractionalSelections.reduce((sum, part) => sum + Number(part.price), 0))}</strong><button className={styles.addButton} type="button" disabled={isPreview || currentFractionalSelections.length !== fractionalParts} onClick={addFractionalCombination}>Agregar combinación <Plus size={15} /></button></div>
            </section>}
            <div className={styles.productGrid}>{visibleProducts.map(renderProduct)}</div>
          </>}

          <section className={styles.rewardsSection}>
            <div className={styles.sectionHead}><div><span className={styles.eyebrow}>Club de clientes</span><h2>Canjeá tus puntos</h2></div></div>
            {rewards.length === 0 ? <p className={styles.empty}>Pronto habrá recompensas disponibles.</p> : <div className={styles.rewardGrid}>{rewards.map((reward) => {
              const isRewardSelected = String(selectedRewardId) === String(reward.id)
              return <article className={styles.reward} key={reward.id}>
                {(reward.imageDataUrl || reward.productImageDataUrl) && <img className={styles.rewardImage} src={reward.imageDataUrl || reward.productImageDataUrl} alt="" />}
                {reward.rewardType === 'discount' && <span className={styles.rewardTypeTag}>{reward.discountType === 'percentage' ? `${reward.discountValue}% de descuento` : `${currency.format(reward.discountValue)} de descuento`}{reward.discountScope === 'product' ? ` en ${reward.productName}` : reward.discountScope === 'category' ? ` en ${reward.discountCategory}` : ''}</span>}
                {reward.rewardType === 'product' && reward.productId && <span className={styles.rewardTypeTag}>Producto: {reward.productName}</span>}
                <span className={styles.rewardCost}><Award size={15} /> {reward.pointsCost} pts</span><h3>{reward.name}</h3><p>{reward.rewardType === 'product' && reward.productId ? `${reward.productName} · ${currency.format(reward.productPrice)}` : reward.description}</p>
                {reward.availableDays?.length > 0 && <small className={styles.rewardDays}>Válido {formatRewardDays(reward.availableDays)}{reward.availableToday === false ? ' · no disponible hoy' : ''}</small>}
                <button className={styles.redeemButton} type="button" aria-pressed={reward.productId || reward.rewardType === 'discount' ? isRewardSelected : undefined} disabled={isPreview || redeemingId === reward.id || (reward.availableToday === false && !isRewardSelected)} onClick={() => redeemReward(reward)}>
                  {redeemingId === reward.id ? 'Solicitando...' : reward.rewardType === 'discount' || reward.productId ? isRewardSelected ? 'Quitar del pedido' : 'Agregar al pedido' : 'Canjear'}
                </button>
              </article>
            })}</div>}
          </section>
          {!isPreview && business.referralEnabled && <section className={styles.referralSection}>
            <div className={styles.sectionHead}><div><span className={styles.eyebrow}>Invitá amigos</span><h2>Ganá {business.referralPoints} puntos por cada amigo</h2></div></div>
            <p>Compartí tu link: cuando tu amigo haga su primera compra en {business.name}, sumás {business.referralPoints} puntos.</p>
            {referralCode
              ? <div className={styles.referralLink}><input type="text" readOnly value={`${window.location.origin}/local/${slug}?ref=${referralCode}`} onFocus={(event) => event.target.select()} /><button type="button" onClick={copyReferralLink}>{referralCopied ? 'Copiado ✓' : 'Copiar link'}</button></div>
              : <button className={styles.redeemButton} type="button" onClick={() => setIsAuthOpen(true)} hidden={session?.user?.role === 'customer'}>Ingresá para obtener tu link</button>}
          </section>}
        </div>

        <aside className={`${styles.orderPanel} ${isCartOpen ? styles.orderPanelOpen : ''}`}>
          <div className={styles.orderTitle}><ShoppingBag size={19} /><h2>Tu pedido</h2><span>{cartCount}</span><button className={styles.closeCartButton} type="button" aria-label="Cerrar carrito" onClick={() => setIsCartOpen(false)}><X size={19} /></button></div>
          {cart.length === 0 && !selectedProductReward ? <p className={styles.emptyCart}>Agregá productos para armar tu pedido.</p> : <>
            {cart.length > 0 && <ul className={styles.cartList}>{cart.map((item) => <li key={item.cartKey || item.id}><span>{item.quantity} × {item.name}{item.selectedAddOns?.length > 0 && <small>Agregados: {item.selectedAddOns.map((addon) => `${addon.name} (+${currency.format(addon.price)})`).join(', ')}</small>}</span><strong>{currency.format(item.price * item.quantity)}</strong><div className={styles.cartLineQuantity}><button type="button" aria-label={`Quitar una unidad de ${item.name}`} onClick={() => changeQuantity(item, -1)}><Minus size={12} /></button><span>{item.quantity}</span><button type="button" aria-label={`Agregar una unidad de ${item.name}`} onClick={() => changeQuantity(item, 1)}><Plus size={12} /></button></div></li>)}</ul>}
            {selectedProductReward && <div className={styles.productRewardLine}>{selectedProductReward.productImageDataUrl && <img src={selectedProductReward.productImageDataUrl} alt="" />}<span>1 × {selectedProductReward.productName}<small>Canje por {selectedProductReward.pointsCost} puntos</small></span><strong>$0</strong><button type="button" aria-label="Quitar producto de canje" onClick={() => setSelectedRewardId(null)}><X size={13} /></button></div>}
            <div className={styles.total}><span>Subtotal</span><strong>{currency.format(cartTotal)}</strong></div>
            {suggestedDiscount && <div className={styles.rewardSuggestion}>
              <Gift size={16} />
              <span>¡Podés canjear <b>{suggestedDiscount.reward.name}</b> ({suggestedDiscount.reward.pointsCost} pts) y ahorrar {currency.format(suggestedDiscount.saving)} en este pedido!</span>
              <button type="button" onClick={() => { setSelectedRewardId(suggestedDiscount.reward.id); setError('') }}>Aplicar</button>
            </div>}
            {selectedDiscountReward && <div className={styles.discountLine}><span>{selectedDiscountReward.name}</span><strong>−{currency.format(discountAmount)}</strong><button type="button" aria-label="Quitar descuento" onClick={() => setSelectedRewardId(null)}><X size={13} /></button></div>}
            {discountNotApplicable && <p className={styles.discountWarning}>Este descuento no aplica a los productos de tu pedido. Agregá {selectedDiscountReward.discountScope === 'category' ? `un producto de ${selectedDiscountReward.discountCategory}` : selectedDiscountReward.productName} para usarlo.</p>}
            <div className={styles.total}><span>Total</span><strong>{currency.format(finalTotal)}</strong></div>
            <div className={styles.earned}><Award size={15} /> Sumás {business.bonusPointsActiveToday && <s className={styles.oldPoints}>{pointsTotal / pointsMultiplier}</s>} <b className={business.bonusPointsActiveToday ? styles.doublePoints : undefined}>{pointsTotal}</b> puntos{business.bonusPointsActiveToday ? ' (dobles hoy)' : ''}</div>
            <div className={styles.checkoutForm}>
              <label><span>Nombre</span><input type="text" autoComplete="given-name" maxLength={60} value={customerFirstName} onChange={(event) => setCustomerFirstName(event.target.value)} /></label>
              <label><span>Apellido (opcional)</span><input type="text" autoComplete="family-name" maxLength={60} value={customerLastName} onChange={(event) => setCustomerLastName(event.target.value)} /></label>
              <fieldset><legend>¿Cómo querés recibirlo?</legend>
                {deliveryEnabled && <label className={styles.paymentOption}><input type="radio" name="fulfillment" value="delivery" checked={fulfillmentType === 'delivery'} onChange={() => setFulfillmentType('delivery')} /><span>Envío a domicilio</span></label>}
                <label className={styles.paymentOption}><input type="radio" name="fulfillment" value="pickup" checked={fulfillmentType === 'pickup'} onChange={() => setFulfillmentType('pickup')} /><span>Retiro en el local</span></label>
              </fieldset>
              {fulfillmentType === 'delivery' && <>
                <label><span>Dirección de entrega</span><input type="text" maxLength={200} placeholder="Calle y número" value={deliveryAddress} onChange={(event) => { setDeliveryAddress(event.target.value); setCoordinates(null) }} /></label>
                <div className={styles.floorApartmentRow}>
                  <label><span>Piso (opcional)</span><input type="text" maxLength={20} value={deliveryFloor} onChange={(event) => setDeliveryFloor(event.target.value)} /></label>
                  <label><span>Depto (opcional)</span><input type="text" maxLength={20} value={deliveryApartment} onChange={(event) => setDeliveryApartment(event.target.value)} /></label>
                </div>
                <button className={styles.locationButton} type="button" onClick={useCurrentLocation} disabled={isLocating}>{isLocating ? 'Buscando ubicación...' : coordinates ? 'Ubicación guardada ✓ (tocá para usar mi ubicación actual)' : 'Compartir mi ubicación exacta (recomendado)'}</button>
                {coordinates && <>
                  <Suspense fallback={<small className={styles.pickupInfo}>Cargando mapa...</small>}><LocationPicker position={coordinates} onChange={setCoordinates} /></Suspense>
                  <small className={styles.pickupInfo}>Arrastrá el pin o tocá el mapa para ajustar el punto exacto de entrega.</small>
                                  </>}
                <label><span>Referencia (opcional)</span><input type="text" maxLength={200} placeholder="Entre calles, edificio, no anda el timbre..." value={deliveryReference} onChange={(event) => setDeliveryReference(event.target.value)} /></label>
              </>}
              {fulfillmentType === 'pickup' && business.address && <p className={styles.pickupInfo}>Retirás en: {business.address}</p>}
              <fieldset><legend>Método de pago</legend>
                {Object.entries(paymentLabels).map(([value, label]) => <label className={styles.paymentOption} key={value}><input type="radio" name="payment-method" value={value} checked={paymentMethod === value} onChange={() => setPaymentMethod(value)} /><span>{label}</span></label>)}
              </fieldset>
              {paymentMethod === 'cash' && <label><span>¿Con cuánto pagás? (opcional, para llevar el vuelto)</span><input type="text" inputMode="numeric" placeholder={`Ej: ${Math.ceil(finalTotal / 1000) * 1000 + 1000}`} value={cashAmount} onChange={(event) => setCashAmount(event.target.value.replace(/\D/g, '').slice(0, 9))} /></label>}
              <label><span>Aclaraciones del pedido (opcional)</span><textarea maxLength={300} rows={2} placeholder="Sin cebolla, cortar en 8..." value={customerNotes} onChange={(event) => setCustomerNotes(event.target.value)} /></label>
            </div>
          </>}
          {error && <p className={styles.inlineError} role="alert">{error}</p>}
          {notice && <div className={styles.success} role="status"><span>{notice}</span>{orderReceipt && <button className={styles.receiptPrintButton} type="button" onClick={() => window.print()}><Printer size={14} /> Imprimir ticket</button>}</div>}
          <button className={styles.checkout} type="button" disabled={isPreview || (!cart.length && !selectedProductReward) || isSubmitting || discountNotApplicable} onClick={placeOrder}>{isSubmitting ? <LoaderCircle size={17} className={styles.spinner} /> : null}{isPreview ? 'Vista previa' : isSubmitting ? 'Registrando...' : 'Confirmar pedido'}{!isSubmitting && !isPreview && <ArrowRight size={16} />}</button>
        </aside>
      </main>
      {orderReceipt && <section className={styles.printReceipt} aria-label={`Ticket del pedido ${orderReceipt.id}`}>
        <header><strong>{business.name}</strong><span>Pedido #{orderReceipt.id}</span>        <time>{formatOrderDate(orderReceipt.createdAt)}</time></header>
                <p>Cliente: {orderReceipt.customerName || 'Cliente'} · {orderReceipt.customerPhone}</p>
                <p>Entrega: {fulfillmentLabel(orderReceipt)}</p>
                <p>Pago: {paymentLabels[orderReceipt.paymentMethod]}</p>
                {orderReceipt.customerNotes && <p>Aclaraciones: {orderReceipt.customerNotes}</p>}
        <ul>{orderReceipt.items.map((item, index) => <li key={`${item.id}-${index}`}>
          <span>{item.quantity} × {item.name}{item.addOns?.length > 0 && <small>Agregados: {item.addOns.map((addon) => `${addon.name} (+${currency.format(addon.price)})`).join(', ')}</small>}{item.isReward && <small>Canje por {item.pointsSpent} puntos</small>}</span>
          <strong>{currency.format(item.unitPrice * item.quantity)}</strong>
        </li>)}</ul>
        <div className={styles.receiptAmount}><span>Subtotal</span><strong>{currency.format(orderReceipt.subtotal)}</strong></div>
        {orderReceipt.discountAmount > 0 && <div className={styles.receiptAmount}><span>Descuento · {orderReceipt.discountName} ({orderReceipt.discountPointsSpent} pts)</span><strong>−{currency.format(orderReceipt.discountAmount)}</strong></div>}
        <div className={`${styles.receiptAmount} ${styles.receiptGrandTotal}`}><span>Total</span><strong>{currency.format(orderReceipt.total)}</strong></div>
        <p>Puntos sumados: {orderReceipt.pointsEarned}</p>
      </section>}
      {customizingProduct && <div className={styles.customizerBackdrop} role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setCustomizingProduct(null)}>
        <section className={styles.customizerDialog} role="dialog" aria-modal="true" aria-labelledby="customizer-title">
          <header><div><span className={styles.eyebrow}>{customizingProduct.category}</span><h2 id="customizer-title">Personalizá tu {customizingProduct.name}</h2><p>Elegí las opciones disponibles; algunas pueden tener un costo extra.</p></div><button className={styles.customizerClose} type="button" aria-label="Cerrar" onClick={() => setCustomizingProduct(null)}><X size={18} /></button></header>
          <div className={styles.addonChoices}>{customizerAddonGroups.map((group) => {
            const groupAddonIds = group.options.map((addon) => String(addon.id))
            return <fieldset className={styles.addonChoiceGroup} key={group.key}>
              <legend>{group.name}{group.isRequired && <em className={styles.requiredTag}> · obligatorio</em>}</legend>
              {group.selectionMode === 'single' && !group.isRequired && <label className={styles.addonChoice}>
                <input type="radio" name={`addon-group-${customizingProduct.id}-${group.key}`} checked={!groupAddonIds.some((id) => selectedAddonIds.includes(id))} onChange={() => setSelectedAddonIds((current) => current.filter((id) => !groupAddonIds.includes(id)))} />
                <span>Sin preferencia</span><strong>Sin cargo</strong>
              </label>}
              {group.options.map((addon) => {
                const selected = selectedAddonIds.includes(String(addon.id))
                return <label className={`${styles.addonChoice} ${selected ? styles.addonChoiceSelected : ''}`} key={addon.id}>
                  <input
                    type={group.selectionMode === 'single' ? 'radio' : 'checkbox'}
                    name={group.selectionMode === 'single' ? `addon-group-${customizingProduct.id}-${group.key}` : undefined}
                    checked={selected}
                    onChange={() => setSelectedAddonIds((current) => {
                      if (group.selectionMode === 'single') return [...current.filter((id) => !groupAddonIds.includes(id)), String(addon.id)]
                      return selected ? current.filter((id) => id !== String(addon.id)) : [...current, String(addon.id)]
                    })}
                  />
                  <span>{addon.name}</span><strong>{addon.price ? `+${currency.format(addon.price)}` : 'Sin cargo'}</strong>
                </label>
              })}
              {group.requiredTwo && <small className={styles.requiredTwoHelp}>Elegí exactamente 2 opciones.</small>}
            </fieldset>
          })}</div>
          <div className={styles.customizerTotal}><span>Precio de tu {customizingProduct.name}</span><strong>{currency.format(Number(customizingProduct.price) + selectedAddonTotal)}</strong></div>
          <footer><button className={styles.customizerCancel} type="button" onClick={() => setCustomizingProduct(null)}>Cancelar</button><button className={styles.addButton} type="button" disabled={!customizerReady} onClick={addCustomizedProduct}>Agregar al pedido <Plus size={15} /></button></footer>
        </section>
      </div>}
      {isAuthOpen && <AuthModal user={session?.user} businessSlug={business?.slug} onAuthenticate={(nextSession) => { onAuthenticate(nextSession); setIsAuthOpen(false) }} onClose={() => setIsAuthOpen(false)} onSignOut={onSignOut} />}
    </div>
  )
}

export default LocalStorefront
