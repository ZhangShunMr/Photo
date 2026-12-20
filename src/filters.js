import { clamp } from './analysis.js'

// brightness, contrast, saturation, warm tint
export const presets = [
  ['原图', 1, 1, 1, 0],
  ['清透', 1.09, 1.04, 1.13, -0.08],
  ['胶片', 0.93, 1.16, 0.76, 0.27],
  ['暖阳', 1.065, 1.04, 1.18, 0.43],
  ['黑白', 1, 1.16, 0, 0],
]
export function style(index, { auto, brightness, contrast, mean, deviation } = {}) {
  const [, b, c, s, t] = presets[index]
  return {
    b: b * (1 + (brightness || 0) / 100) * (auto ? clamp(1 + (135 - mean) / 500, 0.92, 1.17) : 1),
    c: c * (1 + (contrast || 0) / 100) * (auto ? clamp(1 + (57 - deviation) / 250, 0.97, 1.14) : 1),
    s,
    t,
  }
}
export function css({ b, c, s, t }) {
  return (
    'brightness(' +
    b +
    ') contrast(' +
    c +
    ') saturate(' +
    s +
    ') ' +
    (t > 0 ? 'sepia(' + t + ')' : t < 0 ? 'hue-rotate(-6deg)' : '')
  )
}

// CanvasRenderingContext2D.filter is missing on several iOS versions.
// Apply the same sRGB matrices to the captured pixels instead.
export function enhance(ctx, { b, c, s, t }) {
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height)
  const d = image.data
  const channel = (v) => clamp((Math.min(255, v * b) - 127.5) * c + 127.5, 0, 255)
  for (let i = 0; i < d.length; i += 4) {
    let r = channel(d[i]),
      g = channel(d[i + 1]),
      a = channel(d[i + 2])
    const grey = (0.213 * r + 0.715 * g + 0.072 * a) * (1 - s)
    r = clamp(grey + r * s, 0, 255)
    g = clamp(grey + g * s, 0, 255)
    a = clamp(grey + a * s, 0, 255)
    if (t < 0) {
      d[i] = 0.9734 * r - 0.0708 * g + 0.0974 * a
      d[i + 1] = 0.0162 * r + 1.0134 * g - 0.0296 * a
      d[i + 2] = -0.0811 * r + 0.0786 * g + 1.0025 * a
    } else {
      d[i] = r + t * (-0.607 * r + 0.769 * g + 0.189 * a)
      d[i + 1] = g + t * (0.349 * r - 0.314 * g + 0.168 * a)
      d[i + 2] = a + t * (0.272 * r + 0.534 * g - 0.869 * a)
    }
  }
  ctx.putImageData(image, 0, 0)
}
