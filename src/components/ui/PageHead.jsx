// The teal band that opens every page, matching the mastheads on the public site (semaje-site).
// The wave is the loudness of the recording on the site's home page. It is decoration, not a level meter.
const WAVE = [0.005, 0.165, 0.628, 0.234, 0.644, 0.053, 0.589, 0.622, 0.582, 0.045, 0.005, 0.59, 0.077, 0.438, 0.285, 0.121, 0.002, 0.002, 0, 0.071, 0.056, 0.806, 0.252, 0.09, 0.64, 0.461, 0.107, 0.027, 0.009, 0.005, 0.002, 0.246, 0.877, 0.867, 0.041, 0.364, 0.309, 0.156, 0.01, 0.005, 0.003, 0.226, 0.009, 0.478, 0.696, 0.515, 0.012, 0.478, 0.313, 0.062, 0.589, 0.616, 0.343, 0.631, 0.65, 0.045, 0.198, 0.153, 0.156, 0.375, 0.287, 0.057, 0.008, 0.004, 0, 0.045, 0.096, 0.489, 0.337, 0.111, 0.376, 0.031, 0.269, 0.318, 0.634, 0.37, 0.344, 0.272, 0.017, 0.009, 0.005, 0.003, 0.001, 0.569, 0.932, 0.117, 0.007, 0.729, 0.138, 0.719, 0.682, 0.585, 0.326, 0.019, 0.015, 0.01, 0.004, 0.009, 0.629, 0.705, 0.348, 0.537, 0.689, 0.477, 0.04, 0.729, 0.406, 0.316, 0.177, 0.018, 0.001, 0, 0.209, 0.219, 0.601, 0.355, 0.839, 0.185, 0.343, 0.294, 0.509, 0.436, 0.24, 0.404, 0.374, 0.259, 0.207, 0.005, 0.003, 0.001, 0.064, 0.091, 0.264, 0.265, 0.569, 0.404, 0.02, 0.694, 0.168, 0.024, 0.205, 0.273, 0.244, 0.003, 0.003]

function Wave() {
  return (
    <svg className="page-head-wave" viewBox={`0 0 ${WAVE.length * 8} 100`} preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      {WAVE.map((v, i) => {
        const h = Math.max(4, v * 96)
        return <rect key={i} x={i * 8} y={50 - h / 2} width="4.5" height={h} rx="2.2" />
      })}
    </svg>
  )
}

/** title: the page's h1. lede: one line under it. children: details or actions that belong to the title. */
export default function PageHead({ title, lede, id, width, children }) {
  return (
    <div className="page-head">
      <Wave />
      <div className="page-head-inner" style={width ? { maxWidth: width } : undefined}>
        <div className="page-head-copy">
          <h1 id={id}>{title}</h1>
          {lede && <p className="lede">{lede}</p>}
        </div>
        {children && <div className="page-head-extra">{children}</div>}
      </div>
    </div>
  )
}
