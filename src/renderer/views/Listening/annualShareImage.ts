import type { AnnualReportData } from '@common/utils/annualReport'

const roundRectPath = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) => {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

const fitText = (ctx: CanvasRenderingContext2D, raw: string, maxWidth: number): string => {
  const chars = Array.from(String(raw || '').replace(/\s+/g, ' ').trim())
  let out = chars.join('')
  if (ctx.measureText(out).width <= maxWidth) return out
  while (chars.length && ctx.measureText(chars.join('') + '…').width > maxWidth) chars.pop()
  return chars.join('') + '…'
}

/**
 * Render a 1080x1920 QQ-Music-inspired Annual Music Personality Summary Poster as a crisp PNG data URL.
 * Pure local Canvas vector rendering avoids CORS tainting and guarantees instant offline export.
 */
export const renderAnnualPersonalityPoster = (
  data: AnnualReportData,
  includeNames = true,
): string => {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable')

  const font = '"Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif'
  ctx.textBaseline = 'top'

  // Soft pastel lavender-peach backdrop (QQ Music editorial glow)
  const bgGrad = ctx.createLinearGradient(0, 0, 1080, 1920)
  bgGrad.addColorStop(0, '#F5F1FF')
  bgGrad.addColorStop(0.45, '#FDF3F7')
  bgGrad.addColorStop(1, '#FFF3E8')
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, 1080, 1920)

  const orb1 = ctx.createRadialGradient(160, 220, 40, 160, 220, 520)
  orb1.addColorStop(0, 'rgba(186, 164, 255, 0.36)')
  orb1.addColorStop(1, 'rgba(186, 164, 255, 0)')
  ctx.fillStyle = orb1
  ctx.fillRect(0, 0, 1080, 1920)

  const orb2 = ctx.createRadialGradient(920, 1650, 40, 920, 1650, 540)
  orb2.addColorStop(0, 'rgba(255, 166, 128, 0.32)')
  orb2.addColorStop(1, 'rgba(255, 166, 128, 0)')
  ctx.fillStyle = orb2
  ctx.fillRect(0, 0, 1080, 1920)

  // Header eyebrow
  ctx.font = `700 32px ${font}`
  ctx.fillStyle = '#2B2438'
  ctx.fillText(`你的 ${data.year} 年度音乐人格`, 84, 88)

  ctx.font = `600 22px ${font}`
  ctx.fillStyle = '#7E7494'
  ctx.fillText('LX FLOW MUSIC · ANNUAL REPORT', 84, 138)

  // Main warm coral/orange personality card
  const cx = 64
  const cy = 204
  const cw = 952
  const ch = 1520
  ctx.save()
  ctx.shadowColor = 'rgba(232, 92, 52, 0.24)'
  ctx.shadowBlur = 46
  ctx.shadowOffsetY = 22
  roundRectPath(ctx, cx, cy, cw, ch, 48)
  const cardGrad = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch)
  cardGrad.addColorStop(0, '#FFA36B')
  cardGrad.addColorStop(0.32, '#FA7A48')
  cardGrad.addColorStop(0.75, '#F25F3A')
  cardGrad.addColorStop(1, '#FF9B69')
  ctx.fillStyle = cardGrad
  ctx.fill()
  ctx.restore()

  // Subtle decorative sheen inside card
  ctx.save()
  roundRectPath(ctx, cx, cy, cw, ch, 48)
  ctx.clip()
  const sheen = ctx.createRadialGradient(cx + cw * 0.85, cy + 160, 20, cx + cw * 0.85, cy + 160, 540)
  sheen.addColorStop(0, 'rgba(255, 245, 220, 0.36)')
  sheen.addColorStop(1, 'rgba(255, 245, 220, 0)')
  ctx.fillStyle = sheen
  ctx.fillRect(cx, cy, cw, ch)
  ctx.restore()

  const p = data.personality
  const padX = cx + 60

  // Top badge pill
  roundRectPath(ctx, cx + cw - 208, cy + 46, 148, 48, 24)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)'
  ctx.fill()
  ctx.font = `700 22px ${font}`
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText(`${data.year} · ${p.soulColorName}`, cx + cw - 190, cy + 58)

  // Big MBTI Personality Heading
  ctx.font = `800 84px ${font}`
  ctx.fillStyle = '#1E1620'
  ctx.fillText(fitText(ctx, `${p.code}-${p.title}`, cw - 120), padX, cy + 106)

  ctx.font = `600 28px ${font}`
  ctx.fillStyle = 'rgba(30, 22, 32, 0.82)'
  ctx.fillText(fitText(ctx, p.tagline, cw - 120), padX, cy + 216)

  // Three trait percentages row
  const dimY = cy + 286
  const dimW = (cw - 120) / 3
  p.dimensions.forEach((d, idx) => {
    const x = padX + idx * dimW
    ctx.font = `700 28px ${font}`
    ctx.fillStyle = '#FFFFFF'
    ctx.fillText(`${d.percent}% ${d.label}`, x, dimY)
    roundRectPath(ctx, x, dimY + 42, dimW - 26, 8, 4)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
    ctx.fill()
    roundRectPath(ctx, x, dimY + 42, Math.max(12, ((dimW - 26) * d.percent) / 100), 8, 4)
    ctx.fillStyle = '#FFFFFF'
    ctx.fill()
  })

  // Divider
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padX, cy + 370)
  ctx.lineTo(cx + cw - 60, cy + 370)
  ctx.stroke()

  // Middle Left: 2x2 Key Metrics Grid | Middle Right: Vinyl Disc Art
  const gridY = cy + 408
  const stats = [
    { label: '灵魂底色', value: p.soulColorName },
    { label: '音乐年龄', value: `${p.musicAge} 岁` },
    { label: '听歌时长', value: `${data.totalMinutes} 分钟` },
    { label: '听歌首数', value: `${data.uniqueTracks} 首` },
  ]
  stats.forEach((item, idx) => {
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const sx = padX + col * 265
    const sy = gridY + row * 142
    ctx.font = `500 24px ${font}`
    ctx.fillStyle = 'rgba(30, 22, 32, 0.72)'
    ctx.fillText(item.label, sx, sy)
    ctx.font = `800 44px ${font}`
    ctx.fillStyle = '#1E1620'
    ctx.fillText(fitText(ctx, item.value, 245), sx, sy + 36)
  })

  // Vinyl Disc Graphic on the right
  const vx = cx + cw - 196
  const vy = gridY + 132
  ctx.save()
  ctx.translate(vx, vy)
  ctx.beginPath()
  ctx.arc(0, 0, 126, 0, Math.PI * 2)
  ctx.fillStyle = '#1B1822'
  ctx.fill()
  for (let r = 56; r <= 114; r += 10) {
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(0, 0, 44, 0, Math.PI * 2)
  ctx.fillStyle = p.soulColorHex
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, 0, 12, 0, Math.PI * 2)
  ctx.fillStyle = '#FFF7F0'
  ctx.fill()
  ctx.restore()

  // Divider 2
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.beginPath()
  ctx.moveTo(padX, cy + 716)
  ctx.lineTo(cx + cw - 60, cy + 716)
  ctx.stroke()

  // Annual Song
  const topSong = data.topTracks[0]
  const topArtist = data.topArtists[0]
  ctx.font = `500 25px ${font}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.fillText('年度歌曲', padX, cy + 754)
  ctx.font = `800 58px ${font}`
  ctx.fillStyle = '#FFFFFF'
  const songLabel = includeNames && topSong ? topSong.name : `全年最沉浸单曲 · ${data.totalHoursText} 小时`
  ctx.fillText(fitText(ctx, songLabel, cw - 120), padX, cy + 798)
  if (includeNames && topSong) {
    ctx.font = `600 28px ${font}`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
    ctx.fillText(
      fitText(ctx, `${topSong.singer} · 循环 ${topSong.plays} 遍`, cw - 120),
      padX,
      cy + 874,
    )
  }

  // Divider 3
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)'
  ctx.beginPath()
  ctx.moveTo(padX, cy + 948)
  ctx.lineTo(cx + cw - 60, cy + 948)
  ctx.stroke()

  // Annual Artist
  ctx.font = `500 25px ${font}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.fillText('年度歌手', padX, cy + 986)
  ctx.font = `800 58px ${font}`
  ctx.fillStyle = '#FFFFFF'
  const artistLabel = includeNames && topArtist ? topArtist.name : `共遇见 ${data.uniqueArtists} 位声音挚友`
  ctx.fillText(fitText(ctx, artistLabel, cw - 120), padX, cy + 1030)
  if (includeNames && topArtist) {
    ctx.font = `600 26px ${font}`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
    ctx.fillText(
      fitText(ctx, `陪伴 ${Math.max(1, Math.round(topArtist.seconds / 60))} 分钟 · ${topArtist.trackCount} 首作品`, cw - 120),
      padX,
      cy + 1106,
    )
  }

  // Divider 4
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)'
  ctx.beginPath()
  ctx.moveTo(padX, cy + 1178)
  ctx.lineTo(cx + cw - 60, cy + 1178)
  ctx.stroke()

  // Active Time + Keywords + Achievement strip
  ctx.font = `500 24px ${font}`
  ctx.fillStyle = 'rgba(30, 22, 32, 0.72)'
  ctx.fillText('活跃时间 & 年度关键词', padX, cy + 1216)

  ctx.font = `800 42px ${font}`
  ctx.fillStyle = '#1E1620'
  ctx.fillText(`${data.peakPeriodName} · ${data.peakHourRange}`, padX, cy + 1260)

  ctx.font = `700 22px ${font}`
  ctx.fillStyle = 'rgba(30, 22, 32, 0.6)'
  ctx.fillText(p.activePeriodEn, cx + cw - 250, cy + 1272)

  // Keyword pills
  let pillX = padX
  const pillY = cy + 1344
  for (const kw of data.keywords.slice(0, 4)) {
    const label = `# ${kw.word}`
    ctx.font = `700 24px ${font}`
    const tw = ctx.measureText(label).width + 44
    if (pillX + tw > cx + cw - 60) break
    roundRectPath(ctx, pillX, pillY, tw, 50, 25)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)'
    ctx.fill()
    ctx.fillStyle = '#1E1620'
    ctx.fillText(label, pillX + 22, pillY + 11)
    pillX += tw + 16
  }

  // Achievement line
  const badge = data.achievements[0]
  if (badge) {
    ctx.font = `600 24px ${font}`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.fillText(
      fitText(ctx, `★ 解锁成就「${badge.title}」 · ${badge.metric}`, cw - 120),
      padX,
      cy + 1430,
    )
  }

  // Footer
  ctx.font = `600 24px ${font}`
  ctx.fillStyle = '#7E7494'
  ctx.fillText(`全年活跃 ${data.activeDays} 天 · 最长连续 ${data.longestStreak} 天 · 最爱 ${data.dominantSeason.label}季`, 84, 1776)
  ctx.font = `700 22px ${font}`
  ctx.fillStyle = '#B84A39'
  ctx.fillText('LX FLOW MUSIC · 把一年的声音装订成册', 84, 1824)

  return canvas.toDataURL('image/png')
}
