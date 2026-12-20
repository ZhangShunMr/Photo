import '@fontsource-variable/outfit/index.css'
import './style.css'
import {
  createIcons,
  Camera,
  CameraOff,
  Settings,
  Grid3x3,
  Maximize,
  Minimize,
  ImagePlus,
  SwitchCamera,
  UserRound,
  ScanFace,
  X,
  Blend,
  Volume2,
  Timer,
  Sparkles,
  Scan,
  Sun,
  MoveDiagonal,
  SlidersHorizontal,
  RotateCcw,
  Share,
  Download,
} from 'lucide'
import { crop, project, visible, face, guide, light, clamp, bones, Stability } from './analysis.js'
import { css, style, presets, enhance } from './filters.js'
import { detector } from './pose.js'
import demoPose from './coast-pose.json'

const $ = (selector) => document.querySelector(selector)
const all = (selector) => [...document.querySelectorAll(selector)]
const icons = {
  Camera,
  CameraOff,
  Settings,
  Grid3x3,
  Maximize,
  Minimize,
  ImagePlus,
  SwitchCamera,
  UserRound,
  ScanFace,
  X,
  Blend,
  Volume2,
  Timer,
  Sparkles,
  Scan,
  Sun,
  MoveDiagonal,
  SlidersHorizontal,
  RotateCcw,
  Share,
  Download,
}
const paintIcons = () => createIcons({ icons })
paintIcons()
const frame = $('#frame'),
  video = $('#video'),
  photo = $('#photo'),
  sheet = $('#sheet'),
  result = $('#result')
const demoImage = window.dailyAssets?.photo || './coast.jpg'
const mobile = matchMedia('(max-width:740px)')
const ratios = ['4:3', '3:4', '1:1', '9:16', '16:9']
let ratio,
  chosenRatio,
  zoom = 1,
  preset = 0,
  stream,
  front = false,
  source = 'demo',
  mode = 'portrait'
let currentPose = demoPose,
  reference,
  targetPose,
  analysis,
  busy = false
let poseError = false,
  model,
  generation = 0,
  refGeneration = 0,
  tilt = 0,
  stats = { mean: 140, deviation: 57 }
const enabled = { voice: false, auto: false }
const stability = new Stability()
const scratch = document.createElement('canvas')
const small = scratch.getContext('2d', { willReadFrequently: true })
let toastTimeout
function toast(msg, ms = 3500) {
  clearTimeout(toastTimeout)
  $('#toast').textContent = msg
  $('#toast').hidden = false
  toastTimeout = setTimeout(() => ($('#toast').hidden = true), ms)
}

function showPanel(name, title) {
  const node = $(name)
  const marker = document.createComment('panel')
  const hidden = node.hidden
  node.hidden = false
  node.before(marker)
  $('#content').append(node)
  $('#sheet strong').textContent = title
  sheet.showModal()
  sheet.addEventListener(
    'close',
    () => {
      node.hidden = hidden
      marker.replaceWith(node)
    },
    { once: true },
  )
}
$('#settings').onclick = () => showPanel('#prefs', '相机设置')
$('#open-look').onclick = () => showPanel('#looks', '滤镜与影调')
$('#tune').onclick = () => showPanel('#adjust', '影调调节')
$('#mini-score').onclick = () => showPanel('#advice', '拍摄建议')
for (const dialog of [sheet, result]) {
  dialog.querySelector('.close').onclick = () => dialog.close()
  dialog.onclick = (e) => {
    const r = dialog.getBoundingClientRect()
    if (
      e.target === dialog &&
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    )
      dialog.close()
  }
}

const dimensions = (el) => [el.videoWidth || el.naturalWidth, el.videoHeight || el.naturalHeight]
const input = () => (stream ? video : photo)
const mirror = () => !!stream && front
function renderCrop(ctx, el, box, mirrored) {
  const { width: w, height: h } = ctx.canvas
  ctx.save()
  if (mirrored) {
    ctx.translate(w, 0)
    ctx.scale(-1, 1)
  }
  ctx.drawImage(el, box.x, box.y, box.width, box.height, 0, 0, w, h)
  ctx.restore()
}
function layout() {
  const el = input(),
    [w, h] = dimensions(el)
  if (!w || !ratio) return
  const box = crop(w, h, ratio, zoom)
  Object.assign(el.style, {
    width: (w / box.width) * 100 + '%',
    height: (h / box.height) * 100 + '%',
    left: (-box.x / box.width) * 100 + '%',
    top: (-box.y / box.height) * 100 + '%',
    transform: mirror() ? 'scaleX(-1)' : 'none',
  })
  if (!stream) sample()
  update()
}
function setRatio(name) {
  const [w, h] = name.split(':').map(Number)
  ratio = w / h
  $('#ratio').textContent = name
  frame.style.setProperty('--ratio', ratio)
  stability.reset()
  overlay()
  layout()
}
function setZoom(value, manual = false) {
  if (manual) $('#autozoom').checked = false
  zoom = value
  for (const btn of all('[data-z]')) btn.setAttribute('aria-pressed', +btn.dataset.z === zoom)
  stability.reset()
  layout()
}
$('#ratio').onclick = () => {
  chosenRatio = ratios[(ratios.indexOf($('#ratio').textContent) + 1) % ratios.length]
  setRatio(chosenRatio)
}
mobile.addEventListener('change', () => {
  if (!chosenRatio) setRatio(mobile.matches ? '3:4' : '4:3')
})
for (const btn of all('[data-z]')) btn.onclick = () => setZoom(+btn.dataset.z, true)
$('#grid-btn').onclick = () => {
  $('#grid').hidden = !$('#grid').hidden
  $('#grid-btn').setAttribute('aria-pressed', !$('#grid').hidden)
}
$('#expand').onclick = () => {
  const expanded = document.body.classList.toggle('expanded')
  $('#expand').setAttribute('aria-label', expanded ? '退出放大' : '放大取景框')
  $('#expand').innerHTML = expanded ? '<i data-lucide="minimize"></i>' : '<i data-lucide="maximize"></i>'
  paintIcons()
}
document.addEventListener('keydown', (e) => {
  if (sheet.open || result.open) return
  if (e.key === 'Escape' && document.body.classList.contains('expanded')) $('#expand').click()
  if (e.code === 'Space' && e.target === document.body) {
    e.preventDefault()
    capture()
  }
})

function look() {
  return style(preset, {
    auto: $('#optimize').checked,
    brightness: +$('#brightness').value,
    contrast: +$('#contrast').value,
    ...stats,
  })
}
function renderFilter() {
  input().style.filter = css(look())
  for (const key of ['brightness', 'contrast']) $('#' + key + ' + output').value = $('#' + key).value
}
presets.forEach(([name], i) => {
  const btn = document.createElement('button')
  btn.innerHTML = '<div><img src="' + demoImage + '" alt=""></div>' + name
  btn.querySelector('img').style.filter = css(style(i))
  btn.setAttribute('aria-pressed', i === preset)
  btn.onclick = () => {
    preset = i
    all('#presets button').forEach((b) => b.setAttribute('aria-pressed', b === btn))
    renderFilter()
  }
  $('#presets').append(btn)
})
for (const el of all('#adjust input')) el.oninput = renderFilter
$('#reset').onclick = () => {
  $('#brightness').value = $('#contrast').value = 0
  $('#optimize').checked = true
  renderFilter()
}
function sample() {
  const el = input(),
    [w, h] = dimensions(el)
  if (!w) return
  scratch.width = 64
  scratch.height = Math.round(64 / ratio)
  renderCrop(small, el, crop(w, h, ratio, zoom), mirror())
  const value = light(small.getImageData(0, 0, scratch.width, scratch.height).data)
  for (const k in stats) stats[k] += (value[k] - stats[k]) * (stream?.active ? 0.28 : 1)
  renderFilter()
}

function overlay() {
  const canvas = $('#target')
  const w = (canvas.width = 840),
    h = (canvas.height = Math.round(840 / ratio))
  targetPose = null
  if (mode !== 'match' || !reference) return
  const ctx = canvas.getContext('2d')
  const [iw, ih] = dimensions(reference.image)
  const box = crop(iw, ih, ratio)
  targetPose = project(reference.pose, iw, ih, box)
  const alpha = +$('#opacity input').value / 100
  if (!alpha) return
  ctx.globalAlpha = alpha
  renderCrop(ctx, reference.image, box, false)
  if (!targetPose) return
  ctx.globalAlpha = Math.min(0.9, alpha * 2)
  ctx.strokeStyle = '#efe5ff'
  ctx.fillStyle = '#c7a7ff'
  ctx.lineWidth = 3
  ctx.setLineDash([9, 6])
  for (const [a, b] of bones) {
    const p = targetPose[a],
      q = targetPose[b]
    if (!visible(p) || !visible(q)) continue
    ctx.beginPath()
    ctx.moveTo(p.x * w, p.y * h)
    ctx.lineTo(q.x * w, q.y * h)
    ctx.stroke()
  }
  for (const p of targetPose.slice(11, 29).filter(visible)) {
    ctx.beginPath()
    ctx.arc(p.x * w, p.y * h, 5, 0, Math.PI * 2)
    ctx.fill()
  }
}
function changeMode(value) {
  mode = value
  stability.reset()
  for (const key of ['match', 'portrait']) $('#' + key).setAttribute('aria-pressed', key === mode)
  $('#ref').hidden = mode !== 'match'
  const image = $('#pick img')
  $('#opacity').hidden = $('#clear').hidden = image.hidden = !reference
  if (reference) image.src = reference.image.src
  else image.removeAttribute('src')
  $('#pick span').textContent = reference ? '更换' : '选择参考照'
  overlay()
  update()
}
$('#match').onclick = () => changeMode('match')
$('#portrait').onclick = () => changeMode('portrait')
$('#opacity input').oninput = overlay
$('#clear').onclick = () => {
  ++refGeneration
  URL.revokeObjectURL(reference.image.src)
  reference = null
  changeMode(mode)
}

let lastVoice = '',
  lastSpoken = 0
function speak(text, force = false) {
  if (!enabled.voice || !window.speechSynthesis) return
  if (!force && (text === lastVoice || Date.now() - lastSpoken < 3700 || sheet.open || result.open))
    return
  speechSynthesis.cancel()
  const speech = new SpeechSynthesisUtterance(text)
  speech.lang = 'zh-CN'
  speechSynthesis.speak(speech)
  lastVoice = text
  lastSpoken = Date.now()
}
function toggle(key, on) {
  if (key === 'voice' && on && !window.speechSynthesis) return toast('浏览器不支持语音指导')
  enabled[key] = on
  for (const btn of all('[data-toggle=' + key + ']')) {
    btn.setAttribute('aria-checked', on)
    btn.setAttribute('role', 'switch')
  }
  if (key === 'voice') {
    if (on) speak(analysis?.hint || '已开启语音指导', true)
    else window.speechSynthesis?.cancel()
  } else {
    stability.reset()
    if (on)
      toast(stream ? '构图达 85 分并稳定约 2 秒后拍摄' : '开启相机后，构图达标并稳定约 2 秒将自动拍摄')
  }
}
for (const el of all('[data-toggle]')) {
  const key = el.dataset.toggle
  el.setAttribute('aria-checked', false)
  el.setAttribute('role', 'switch')
  el.onclick = () => toggle(key, !enabled[key])
}

function update() {
  const [w, h] = dimensions(input())
  if (!w) return
  const points = project(currentPose, w, h, crop(w, h, ratio, zoom), mirror())
  const match = mode === 'match',
    hasTarget = match && face(targetPose, ratio)
  const a = (analysis = guide({
    points,
    reference: targetPose,
    ratio,
    mirror: mirror(),
    mean: stats.mean,
    tilt: stream ? tilt : 0,
  }))
  if (poseError && !currentPose) a.hint = '识别不可用，可手动拍摄'
  else if (!currentPose && !model) a.hint = '正在加载人像模型'
  if (match && !hasTarget) {
    a.hint = !reference ? '请选择参考照' : reference.loading ? '正在识别参考照' : '仅叠影，请手动对齐'
    a.score = null
    a.ready = false
  }
  $('#score-title').textContent = match ? '跟拍匹配度' : '构图评分'
  $('#score').textContent = $('#mini-score b').textContent = a.score ?? '–'
  $('#hint').textContent = $('#mini-score span').textContent = a.hint
  $('#progress').setAttribute('stroke-dasharray', (a.score || 0) + ' 100')
  const status = ['位置合适', hasTarget ? '姿势匹配' : '光线适宜', '距离合适']
  all('#tips b').forEach((el, i) => {
    if (i === 1) el.previousElementSibling.textContent = hasTarget ? '人物姿势' : '画面光线'
    const tip = a.tips[i]
    el.textContent = tip ?? '未识别'
    if (tip === '') el.textContent = status[i]
    el.className = tip === null ? 'unknown' : tip ? '' : 'ok'
  })
  const f = $('#focus')
  f.hidden = !a.person
  if (a.person) {
    const { x, y, size } = a.person,
      width = size / ratio
    Object.assign(f.style, {
      left: (x - width / 2) * 100 + '%',
      top: (y - size * 0.42) * 100 + '%',
      width: width * 100 + '%',
      height: size * 107 + '%',
    })
  }
  if (stream && !busy) speak(a.hint)
}

function detect(el) {
  const [w, h] = dimensions(el)
  const factor = Math.min(1, 512 / Math.max(w, h))
  scratch.width = Math.round(w * factor)
  scratch.height = Math.round(h * factor)
  small.drawImage(el, 0, 0, scratch.width, scratch.height)
  return model.detect(scratch).landmarks[0]
}
async function loadModel() {
  model = await detector()
  poseError = false
}
let lastZoom = 0
function autoZoom() {
  if (!$('#autozoom').checked || !currentPose || performance.now() - lastZoom < 1200) return
  const [w, h] = dimensions(input())
  const person = face(project(currentPose, w, h, crop(w, h, ratio), mirror()), ratio)
  if (!person || Math.abs(person.x - 0.5) > 0.17) return
  const target = face(targetPose, ratio)?.size ?? 0.29
  const scale = target / person.size
  const options = [1, 1.5, 2, 3]
  if (Math.abs(scale / zoom - 1) < 0.24) return
  const nearest = options.reduce((a, b) => (Math.abs(a - scale) < Math.abs(b - scale) ? a : b))
  if (nearest !== zoom && face(project(currentPose, w, h, crop(w, h, ratio, nearest)), ratio)) {
    lastZoom = performance.now()
    setZoom(nearest)
  }
}
$('#autozoom').onchange = autoZoom
async function monitor(id) {
  try {
    await loadModel()
    if (generation !== id) return
    const tick = () => {
      if (generation !== id || !stream) return
      if (!document.hidden && !result.open && !busy && video.readyState >= 2) {
        try {
          currentPose = detect(video)
          autoZoom()
          sample()
          update()
          if (enabled.auto && !sheet.open && stability.check(analysis, performance.now())) capture(true)
        } catch (err) {
          recognitionFailed(err)
          return
        }
      } else stability.reset()
      setTimeout(tick, 185)
    }
    tick()
  } catch (err) {
    if (generation === id) recognitionFailed(err)
  }
}
function recognitionFailed(err) {
  console.warn(err)
  poseError = true
  currentPose = null
  update()
  toast('人像识别暂不可用，请检查网络或浏览器。仍可手动拍照。')
}
function release() {
  ++generation
  stability.reset()
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  video.srcObject = null
  video.hidden = true
  photo.hidden = false
}
function sourceLabel(name) {
  $('#source').textContent = name
  $('#source').classList.toggle('live', !!stream)
  $('#start span').textContent = stream ? '关闭相机' : '开启相机'
  $('#start svg')?.remove()
  $('#start').insertAdjacentHTML(
    'afterbegin',
    stream ? '<i data-lucide="camera-off"></i>' : '<i data-lucide="camera"></i>',
  )
  paintIcons()
}
let savedPose = demoPose
function toPhoto() {
  release()
  currentPose = savedPose
  sourceLabel(source === 'demo' ? '示例画面' : '导入照片')
  setZoom(1)
}
async function camera(facing) {
  if (busy || $('#start').disabled) return
  if (!navigator.mediaDevices?.getUserMedia)
    return toast('无法使用相机，请通过 HTTPS 在 Safari 或 Chrome 中打开')
  $('#start').disabled = $('#flip').disabled = true
  if (stream) toPhoto()
  const token = ++generation
  try {
    const next = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing ? 'user' : 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    })
    if (token !== generation) {
      next.getTracks().forEach((t) => t.stop())
      return
    }
    stream = next
    const track = stream.getVideoTracks()[0]
    front = (track.getSettings().facingMode || (facing ? 'user' : 'environment')) === 'user'
    if (front !== facing) toast('当前设备未提供所选镜头，已使用可用相机')
    track.onended = () => {
      if (stream === next) {
        toPhoto()
        toast('相机已断开')
      }
    }
    video.srcObject = stream
    video.hidden = false
    photo.hidden = true
    await video.play()
    if (token !== generation) return
    currentPose = null
    sourceLabel(front ? '前置相机' : '后置相机')
    setZoom(1)
    monitor(token)
  } catch (err) {
    if (token !== generation) return
    toPhoto()
    toast(
      {
        NotAllowedError: '相机访问被拒绝。请在浏览器的网站设置中允许相机，然后重试。',
        NotFoundError: '未找到摄像头，可以导入照片体验。',
        NotReadableError: '摄像头被占用，请关闭其他相机应用后重试。',
      }[err.name] || '相机启动失败，请使用 HTTPS 并检查相机权限。',
      5500,
    )
  } finally {
    $('#start').disabled = $('#flip').disabled = false
  }
}
video.onresize = layout
$('#start').onclick = () => {
  if (!busy) stream ? toPhoto() : camera(false)
}
$('#flip').onclick = () => camera(!front)
window.addEventListener('pagehide', () => {
  if (stream) toPhoto()
  else ++generation
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stability.reset()
    window.speechSynthesis?.cancel()
  } else if (stream && video.paused) video.play().catch(toPhoto)
})

function orientation(e) {
  if (e.gamma === null) return
  tilt = Math.abs(e.gamma) > 90 ? Math.sign(e.gamma) * (180 - Math.abs(e.gamma)) : e.gamma
}
$('#level').onchange = async (e) => {
  const box = e.target
  if (!box.checked) {
    window.removeEventListener('deviceorientation', orientation)
    tilt = 0
    return
  }
  try {
    if (!window.DeviceOrientationEvent) throw Error()
    if (
      DeviceOrientationEvent.requestPermission &&
      (await DeviceOrientationEvent.requestPermission()) !== 'granted'
    )
      throw Error()
    window.addEventListener('deviceorientation', orientation)
  } catch {
    box.checked = false
    sheet.close()
    toast('方向传感器不可用，请在手机上授权后重试')
  }
}

const files = $('#files')
let choosingRef = false
function pick(ref) {
  if (busy) return
  choosingRef = ref
  files.value = ''
  files.click()
}
$('#import').onclick = () => pick(false)
$('#pick').onclick = () => pick(true)
async function usePhoto(image, demo = false) {
  const old = photo.src
  release()
  const id = generation
  if (old !== demoImage && old.startsWith('blob:')) URL.revokeObjectURL(old)
  source = demo ? 'demo' : 'file'
  photo.src = image.src
  poseError = false
  currentPose = savedPose = demo ? demoPose : null
  sourceLabel(demo ? '示例画面' : '导入照片')
  try {
    await photo.decode()
  } catch {
    if (generation === id) toast('照片解码失败')
    return
  }
  if (id !== generation) return
  setZoom(1)
  if (!demo) {
    try {
      await loadModel()
      if (id !== generation) return
      currentPose = savedPose = detect(photo)
      autoZoom()
      update()
    } catch (err) {
      if (id === generation) recognitionFailed(err)
    }
  }
}
$('#sample').onclick = () => {
  sheet.close()
  usePhoto({ src: demoImage }, true)
}
files.onchange = async () => {
  const file = files.files[0]
  if (!file) return
  const isRef = choosingRef,
    image = new Image()
  image.src = URL.createObjectURL(file)
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(image.src)
    return toast('图片无法读取，请选择 JPG、PNG 或浏览器支持的照片')
  }
  if (!isRef) return usePhoto(image)
  const id = ++refGeneration
  if (reference) URL.revokeObjectURL(reference.image.src)
  reference = { image, loading: true }
  changeMode('match')
  try {
    await loadModel()
    if (id !== refGeneration) return
    reference.pose = detect(image)
  } catch (err) {
    console.warn(err)
  }
  if (id !== refGeneration) return
  reference.loading = false
  overlay()
  update()
  if (!face(targetPose, ratio)) toast('参考照中未识别到完整人脸，可调整画幅或用叠影手动对齐')
}

const jpeg = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('照片编码失败'))), 'image/jpeg', 0.95),
  )
let versions = [],
  selected = 0
function selectVersion(index) {
  selected = index
  const { url, file } = versions[index]
  $('#output').src = $('#save').href = url
  $('#save').download = file.name
  all('#versions button').forEach((btn, i) => btn.setAttribute('aria-pressed', i === index))
  $('#share').hidden = !navigator.canShare?.({ files: [file] })
}
async function capture(auto = false) {
  if (busy || sheet.open || result.open) return
  const id = generation
  stability.reset()
  busy = true
  $('#shutter').classList.add('busy')
  try {
    for (let n = auto ? 0 : +$('#delay').value; n > 0; n--) {
      $('#count').textContent = n
      $('#count').hidden = false
      await new Promise((resolve) => setTimeout(resolve, 1000))
      if (id !== generation || document.hidden || sheet.open) return
    }
    $('#count').hidden = true
    const el = input(),
      [w, h] = dimensions(el)
    if (!w || (stream && video.readyState < 2)) throw Error('未获取画面')
    const box = crop(w, h, ratio, zoom)
    const canvas = document.createElement('canvas')
    const factor = Math.min(1, 3072 / Math.max(box.width, box.height))
    canvas.width = Math.round(box.width * factor)
    canvas.height = Math.round(box.height * factor)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    renderCrop(ctx, el, box, mirror())
    const settings = look()
    frame.animate([{ opacity: 0.2 }, { opacity: 1 }], 220)
    if (enabled.auto && stream) toggle('auto', false)
    const raw = await jpeg(canvas)
    enhance(ctx, settings)
    const processed = await jpeg(canvas)
    canvas.width = canvas.height = 1
    const name = 'Daily-' + Date.now()
    versions = [processed, raw].map((blob, i) => ({
      url: URL.createObjectURL(blob),
      file: new File([blob], name + (i ? '-original' : '') + '.jpg', { type: 'image/jpeg' }),
    }))
    selectVersion(0)
    result.showModal()
  } catch (err) {
    console.warn(err)
    toast('拍摄失败，请等待画面就绪后重试')
  } finally {
    $('#count').hidden = true
    $('#shutter').classList.remove('busy')
    busy = false
  }
}
all('#versions button').forEach((btn, i) => (btn.onclick = () => selectVersion(i)))
$('#again').onclick = () => result.close()
$('#share').onclick = async () => {
  try {
    await navigator.share({ files: [versions[selected].file] })
  } catch (err) {
    if (err.name !== 'AbortError') $('#result p').textContent = '分享不可用，可长按照片保存'
  }
}
result.onclose = () => {
  versions.forEach((v) => URL.revokeObjectURL(v.url))
  versions = []
  $('#output').removeAttribute('src')
  $('#save').removeAttribute('href')
}
$('#shutter').onclick = () => capture()
setRatio(mobile.matches ? '3:4' : '4:3')
photo.decode().then(layout)

if (import.meta.env.PROD && !window.dailyAssets && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('离线缓存不可用', err))
}
