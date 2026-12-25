export const bands = [
  [50, 'Good', '#45dba8'], [100, 'Satisfactory', '#b4db6b'],
  [200, 'Moderate', '#ffd263'], [300, 'Poor', '#ff984e'],
  [400, 'Very Poor', '#ff7078'], [600, 'Severe', '#c299fe'],
]
export const tint = value => (bands.find(([high]) => value <= high) || bands.at(-1))[2]

function point(angle, r = 120) {
  const a = Math.PI * angle / 180
  return [160 - r * Math.cos(a), 155 - r * Math.sin(a)]
}

export default function Gauge({value, category}) {
  const angle = v => -22 + 224 * Math.min(1, v / 600)
  const [x,y] = point(angle(value))
  return <svg viewBox="0 0 320 220" role="img" aria-label={`AQI ${value}, ${category}`}>
    {bands.map(([end, name, color], i) => {
      const start = i ? bands[i-1][0] : 0
      return <path key={name} d={`M${point(angle(start)+1.4)} A120 120 0 0 1 ${point(angle(end)-1.4)}`}
        stroke={color} strokeWidth="15" fill="none" strokeLinecap="butt"/>
    })}
    {Array.from({length:61}, (_,i) => {
      const a = angle(i*10)
      const [x1,y1] = point(a,103)
      const [x2,y2] = point(a,i%5 ? 99 : 95)
      return <line key={i} {...{x1,y1,x2,y2}} stroke="#637887"/>
    })}
    <circle cx={x} cy={y} r="11" stroke="#0e1923" strokeWidth="4" fill="white"/>
    <g textAnchor="middle" fill="#acbfcc" fontSize="14">
      <text x="74" y="199">0</text><text x="246" y="199">600</text>
      <text x="160" y="94" letterSpacing="2">AQI</text>
      <text x="160" y="151" fill="white" fontSize="54" fontWeight="650" letterSpacing="-2">{value}</text>
      <text x="160" y="181" fill={tint(value)} fontSize="19" fontWeight="600">{category}</text>
    </g>
  </svg>
}
