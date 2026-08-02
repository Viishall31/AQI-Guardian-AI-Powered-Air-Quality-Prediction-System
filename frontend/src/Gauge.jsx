const MAX_AQI = 500
const ZONES = [
  { to: 50, color: '#00e400' },
  { to: 100, color: '#a3e635' },
  { to: 200, color: '#facc15' },
  { to: 300, color: '#fb923c' },
  { to: 400, color: '#ef4444' },
  { to: 500, color: '#7f1d1d' },
]

function angleFor(value) {
  const clamped = Math.min(Math.max(value, 0), MAX_AQI)
  return -90 + (clamped / MAX_AQI) * 180
}

function polar(cx, cy, r, angleDeg) {
  const a = (angleDeg * Math.PI) / 180
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) }
}

function arcPath(cx, cy, r, a0, a1) {
  const p0 = polar(cx, cy, r, a0)
  const p1 = polar(cx, cy, r, a1)
  const large = a1 - a0 > 180 ? 1 : 0
  return `M ${p0.x} ${p0.y} A ${r} ${r} 0 ${large} 1 ${p1.x} ${p1.y}`
}

export default function Gauge({ value = 0, color = '#22d3ee' }) {
  const cx = 150
  const cy = 150
  const r = 120
  const needleAngle = angleFor(value)
  const needleTip = polar(cx, cy, r - 18, needleAngle)

  let acc = 0
  const zoneArcs = ZONES.map((z) => {
    const a0 = -90 + (acc / MAX_AQI) * 180
    const a1 = -90 + (z.to / MAX_AQI) * 180
    acc = z.to
    return { d: arcPath(cx, cy, r, a0, a1), color: z.color }
  })

  return (
    <svg viewBox="0 0 300 175" width="280" height="163">
      {zoneArcs.map((z, i) => (
        <path
          key={i}
          d={z.d}
          fill="none"
          stroke={z.color}
          strokeWidth="14"
          strokeLinecap="butt"
          opacity="0.85"
        />
      ))}
      {/* tick marks */}
      {[0, 100, 200, 300, 400, 500].map((t) => {
        const a = angleFor(t)
        const p1 = polar(cx, cy, r + 10, a)
        const p2 = polar(cx, cy, r + 2, a)
        return (
          <line key={t} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y}
                stroke="#6b7684" strokeWidth="1.5" />
        )
      })}
      {/* needle */}
      <line x1={cx} y1={cy} x2={needleTip.x} y2={needleTip.y}
            stroke={color} strokeWidth="3" strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 4px ${color})`, transition: 'all 0.4s ease' }} />
      <circle cx={cx} cy={cy} r="7" fill={color} />
      <circle cx={cx} cy={cy} r="3" fill="#0a0d12" />
    </svg>
  )
}
