export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

// Use one crop for preview, landmark projection, analysis and export.
export function crop(w, h, ratio, zoom = 1) {
  const base = Math.min(w, h * ratio)
  const width = base / zoom,
    height = width / ratio
  const x = (w - width) / 2
  const y = (h - base / ratio) * 0.13 + (base / ratio - height) * 0.32
  return { x, y, width, height }
}

export function project(points, w, h, box, mirror = false) {
  return points?.map((p) => {
    const x = (p.x * w - box.x) / box.width
    return { ...p, x: mirror ? 1 - x : x, y: (p.y * h - box.y) / box.height }
  })
}
export const visible = (p) => p && p.visibility > 0.48 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
export function face(points, ratio) {
  if (!points || !visible(points[0]) || !visible(points[2]) || !visible(points[5])) return null
  const [left, right] = [points[2], points[5]]
  const eyes = Math.hypot((right.x - left.x) * ratio, right.y - left.y)
  const size = Math.max(eyes * 3.25, Math.abs(points[7].x - points[8].x) * ratio * 1.78, 0.045)
  return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, size }
}

export const bones = [
  [2, 5],
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [24, 26],
  [25, 27],
  [26, 28],
]
function poseDiff(current, target, ratio, mirror) {
  // A mirrored preview also swaps the visual left and right limb chains.
  if (mirror) {
    current = current.slice()
    for (const [a, b] of [
      [2, 5],
      [11, 12],
      [13, 14],
      [15, 16],
      [23, 24],
      [25, 26],
      [27, 28],
    ]) {
      const temp = current[a]
      current[a] = current[b]
      current[b] = temp
    }
  }
  let error = 0,
    n = 0,
    largest = 0.065,
    tip = ''
  for (const [i, j] of bones) {
    const pts = [current[i], current[j], target[i], target[j]]
    if (!pts.every(visible)) continue
    const angle = (a, b) => Math.atan2(b.y - a.y, (b.x - a.x) * ratio)
    const distance =
      Math.acos(clamp(Math.cos(angle(pts[0], pts[1]) - angle(pts[2], pts[3])), -1, 1)) / Math.PI
    error += distance
    n++
    if (distance > largest) {
      largest = distance
      tip =
        i === 2
          ? '调整头部倾斜'
          : j === 12
            ? '调整肩膀角度'
            : j <= 16
              ? '手臂对齐叠影'
              : j <= 24
                ? '调整身体朝向'
                : '双腿对齐叠影'
    }
  }
  return { error: n ? error / n : 0.5, tip: n ? tip : '请露出肩膀' }
}

export function light(data) {
  let sum = 0,
    square = 0
  for (let i = 0; i < data.length; i += 4) {
    const v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    sum += v
    square += v * v
  }
  const mean = (sum * 4) / data.length
  return { mean, deviation: Math.sqrt(Math.max(0, (square * 4) / data.length - mean * mean)) }
}

export function guide({ points, reference, ratio, mirror, mean, tilt = 0 }) {
  const person = face(points, ratio)
  const ref = face(reference, ratio)
  const lightTip = mean < 72 ? '移到亮处' : mean > 207 ? '避开强光' : ''
  if (!person) return { score: null, hint: '请让人物正对镜头', tips: [null, lightTip, null] }
  const x = person.x - (ref?.x ?? 0.5),
    y = person.y - (ref?.y ?? 0.32)
  const distance = Math.log(person.size / (ref?.size ?? 0.29))
  let position = ''
  if (Math.abs(tilt) > 5) position = tilt > 0 ? '手机向左转正' : '手机向右转正'
  else if (Math.abs(x) > 0.068) position = x > 0 !== mirror ? '镜头向右移' : '镜头向左移'
  else if (Math.abs(y) > 0.067) position = y < 0 ? '镜头稍向上抬' : '镜头稍向下移'
  const scale = distance > 0.23 ? '后退一点' : distance < -0.27 ? '靠近一点' : ''
  const pose = ref ? poseDiff(points, reference, ratio, mirror) : null
  const penalty =
    Math.min(42, Math.hypot(x, y) * 138) +
    Math.min(30, Math.abs(distance) * 29) +
    Math.min(18, Math.max(0, Math.abs(mean - 140) - 24) * 0.24) +
    Math.min(18, Math.abs(tilt) * 1.7)
  const score = Math.round(
    clamp(ref ? 100 - penalty * 0.72 - Math.min(30, pose.error * 135) : 100 - penalty, 0, 100),
  )
  const tips = [position, pose ? pose.tip : lightTip, scale]
  const instruction = position || scale || pose?.tip || lightTip
  return {
    score,
    tips,
    hint: instruction || (ref ? '姿势很匹配' : '构图很棒'),
    ready: !instruction && score >= 85,
    person,
  }
}

// Automatic captures require a continuous run of similarly framed observations.
export class Stability {
  reset() {
    this.anchor = null
  }
  check(frame, now) {
    const a = this.anchor,
      p = frame.person
    if (!frame.ready) {
      this.reset()
      return false
    }
    if (
      !a ||
      now - this.last > 800 ||
      Math.hypot(p.x - a.x, p.y - a.y) > 0.023 ||
      Math.abs(p.size - a.size) > 0.025
    ) {
      this.anchor = p
      this.since = now
    }
    this.last = now
    return now - this.since >= 1800
  }
}
