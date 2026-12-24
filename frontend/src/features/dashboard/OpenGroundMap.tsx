import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { CROWDING_LABELS, OPEN_BELOW, OPEN_GROUND_MIN_SCORE, crowding, isOpenGround } from '@/lib/scores'
import type { Trend } from '@/features/trends/types'

interface Props {
  trends: Trend[]
  /** Ids shown as numbered markers, in list order. */
  ranked: number[]
}

const HEIGHT = 340
const MARGIN = { top: 14, right: 16, bottom: 40, left: 40 }
const HIT_RADIUS = 28

/**
 * Plots every recent trend by how crowded it is (x) against its score (y).
 * The marked zone, top left, is the product's whole point: topics that score
 * well and that few sources cover yet.
 */
export function OpenGroundMap({ trends, ranked }: Props) {
  const navigate = useNavigate()
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [activeId, setActiveId] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)

  useEffect(() => {
    const el = frame.current
    if (!el) return

    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)

    return () => observer.disconnect()
  }, [asTable])

  const scale = useMemo(() => {
    const maxX = Math.max(60, ...trends.map((t) => Math.ceil(t.scores.saturation / 10) * 10))
    const minY = Math.min(40, ...trends.map((t) => Math.floor(t.scores.trend / 10) * 10))
    const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right)
    const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom

    return {
      maxX,
      minY,
      x: (value: number) => MARGIN.left + (value / maxX) * innerWidth,
      y: (value: number) => MARGIN.top + (1 - (value - minY) / (100 - minY)) * innerHeight,
    }
  }, [trends, width])

  const active = trends.find((t) => t.id === activeId) ?? null
  const openCount = trends.filter((t) => isOpenGround(t.scores)).length

  function nearest(event: PointerEvent<SVGSVGElement>): number | null {
    const box = event.currentTarget.getBoundingClientRect()
    const px = event.clientX - box.left
    const py = event.clientY - box.top
    let best: { id: number; distance: number } | null = null

    for (const trend of trends) {
      const distance = Math.hypot(
        scale.x(trend.scores.saturation) - px,
        scale.y(trend.scores.trend) - py,
      )
      if (distance <= HIT_RADIUS && (best === null || distance < best.distance)) {
        best = { id: trend.id, distance }
      }
    }

    return best?.id ?? null
  }

  const yTicks = [scale.minY, OPEN_GROUND_MIN_SCORE, 75, 100]
  // Draw ranked markers last so their numbers stay readable.
  const ordered = [...trends].sort((a, b) => Number(ranked.includes(a.id)) - Number(ranked.includes(b.id)))
  const tooltipLeft = active ? scale.x(active.scores.saturation) : 0
  const tooltipFlips = tooltipLeft > width / 2

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-full bg-map-open" />
            On open ground ({openCount})
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-full bg-map-rest" />
            Everything else ({trends.length - openCount})
          </li>
        </ul>
        <Button variant="ghost" size="xs" onClick={() => setAsTable((v) => !v)}>
          {asTable ? 'Show map' : 'Show as table'}
        </Button>
      </div>

      {asTable ? (
        <div className="max-h-[340px] overflow-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-muted text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Topic</th>
                <th className="px-3 py-2 text-right font-medium">Score</th>
                <th className="px-3 py-2 text-right font-medium">Crowding</th>
              </tr>
            </thead>
            <tbody>
              {trends.map((trend) => (
                <tr key={trend.id} className="border-t border-border">
                  <td className="px-3 py-2">
                    <Link to={`/trends?trend=${trend.id}`} className="hover:underline">
                      {trend.title}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-right">{Math.round(trend.scores.trend)}</td>
                  <td className="px-3 py-2 text-right">{Math.round(trend.scores.saturation)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={frame} className="relative" style={{ height: HEIGHT }}>
          {width > 0 ? (
            <svg
              width={width}
              height={HEIGHT}
              role="img"
              aria-label={`${trends.length} trends by crowding and score. ${openCount} are on open ground. Use Show as table for the values.`}
              className={active ? 'cursor-pointer' : undefined}
              onPointerMove={(e) => setActiveId(nearest(e))}
              onPointerDown={(e) => setActiveId(nearest(e))}
              onPointerLeave={() => setActiveId(null)}
              onClick={() => active && navigate(`/trends?trend=${active.id}`)}
            >
              <rect
                x={MARGIN.left}
                y={MARGIN.top}
                width={scale.x(OPEN_BELOW) - MARGIN.left}
                height={scale.y(OPEN_GROUND_MIN_SCORE) - MARGIN.top}
                className="fill-map-zone"
              />

              {yTicks.map((tick) => (
                <g key={tick}>
                  <line
                    x1={MARGIN.left}
                    x2={width - MARGIN.right}
                    y1={scale.y(tick)}
                    y2={scale.y(tick)}
                    className="stroke-border"
                  />
                  <text
                    x={MARGIN.left - 8}
                    y={scale.y(tick)}
                    dy="0.32em"
                    textAnchor="end"
                    className="fill-muted-foreground text-xs"
                  >
                    {tick}
                  </text>
                </g>
              ))}

              <text
                x={MARGIN.left + 10}
                y={MARGIN.top + 20}
                className="fill-foreground text-[13px] font-semibold"
              >
                Open ground
              </text>
              <text x={MARGIN.left} y={HEIGHT - 12} className="fill-muted-foreground text-xs">
                Few sources cover it
              </text>
              <text
                x={width - MARGIN.right}
                y={HEIGHT - 12}
                textAnchor="end"
                className="fill-muted-foreground text-xs"
              >
                Already everywhere
              </text>

              {ordered.map((trend) => {
                const rank = ranked.indexOf(trend.id) + 1
                const isActive = trend.id === activeId

                return (
                  <g
                    key={trend.id}
                    transform={`translate(${scale.x(trend.scores.saturation)} ${scale.y(trend.scores.trend)})`}
                  >
                    <circle
                      r={rank > 0 ? 11 : isActive ? 7 : 5}
                      strokeWidth={2}
                      className={
                        rank > 0 || isOpenGround(trend.scores)
                          ? 'fill-map-open stroke-surface'
                          : 'fill-map-rest stroke-surface'
                      }
                    />
                    {isActive ? (
                      <circle r={rank > 0 ? 14 : 10} fill="none" strokeWidth={2} className="stroke-foreground" />
                    ) : null}
                    {rank > 0 ? (
                      <text
                        dy="0.35em"
                        textAnchor="middle"
                        className="fill-white text-xs font-bold dark:fill-[#06231a]"
                      >
                        {rank}
                      </text>
                    ) : null}
                  </g>
                )
              })}
            </svg>
          ) : null}

          {active ? (
            <div
              className="pointer-events-none absolute z-10 w-60 rounded-md border border-border bg-popover p-3 text-xs shadow-overlay"
              style={{
                left: tooltipFlips ? undefined : tooltipLeft + 18,
                right: tooltipFlips ? width - tooltipLeft + 18 : undefined,
                top: Math.min(Math.max(scale.y(active.scores.trend) - 24, 0), HEIGHT - 110),
              }}
            >
              <p className="line-clamp-3 text-sm leading-snug font-medium">{active.title}</p>
              <p className="mt-1.5 text-muted-foreground">
                Score {Math.round(active.scores.trend)}, crowding{' '}
                {Math.round(active.scores.saturation)} (
                {CROWDING_LABELS[crowding(active.scores.saturation)].toLowerCase()})
              </p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
