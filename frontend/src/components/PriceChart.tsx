import { useEffect, useMemo, useRef } from 'react'
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  type CandlestickData,
  type HistogramData,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { Candle, Decision, Position } from '../api/types'
import { formatMoney, formatQuantity, toUnixSeconds } from '../lib/format'
import { useThemeColors, withAlpha } from '../lib/theme'

export function PriceChart({
  bars,
  decisions = [],
  position,
  height = 430,
}: {
  bars: Candle[]
  decisions?: Decision[]
  position?: Position | null
  height?: number
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const colors = useThemeColors()

  const markers = useMemo<SeriesMarker<Time>[]>(() => {
    if (!bars.length) return []
    const first = toUnixSeconds(bars[0].time)
    const last = toUnixSeconds(bars[bars.length - 1].time)
    return decisions
      .filter((decision) => decision.action !== 'HOLD')
      .map((decision) => {
        const seconds = Math.floor(new Date(decision.created_at).getTime() / 1000)
        return {
          time: seconds as UTCTimestamp,
          position: decision.action === 'BUY' ? 'belowBar' : 'aboveBar',
          color: decision.action === 'BUY' ? colors.positive : colors.danger,
          shape: decision.action === 'BUY' ? 'arrowUp' : 'arrowDown',
          text: `AI ${decision.action}`,
        } satisfies SeriesMarker<Time>
      })
      .filter((marker) => {
        const seconds = marker.time as number
        return seconds >= first && seconds <= last
      })
      .sort((left, right) => (left.time as number) - (right.time as number))
  }, [bars, decisions, colors.positive, colors.danger])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !bars.length) return

    const chart = createChart(container, {
      width: container.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: colors.muted,
        fontFamily:
          "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: withAlpha(colors.border, 0.55) },
        horzLines: { color: withAlpha(colors.border, 0.55) },
      },
      crosshair: {
        mode: 1,
        vertLine: {
          color: colors.mutedSoft,
          width: 1,
          style: 2,
          labelBackgroundColor: colors.panelStrong,
        },
        horzLine: {
          color: colors.mutedSoft,
          width: 1,
          style: 2,
          labelBackgroundColor: colors.panelStrong,
        },
      },
      rightPriceScale: {
        borderColor: withAlpha(colors.border, 0.8),
        scaleMargins: { top: 0.1, bottom: 0.24 },
      },
      timeScale: {
        borderColor: withAlpha(colors.border, 0.8),
        timeVisible: true,
        secondsVisible: false,
      },
      localization: {
        priceFormatter: (price: number) =>
          new Intl.NumberFormat('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }).format(price),
      },
    })

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: colors.positive,
      downColor: colors.danger,
      borderUpColor: colors.positive,
      borderDownColor: colors.danger,
      wickUpColor: colors.positive,
      wickDownColor: colors.danger,
      priceLineColor: colors.warning,
      priceLineWidth: 1,
    })

    const candleData: CandlestickData<Time>[] = bars.map((bar) => ({
      time: toUnixSeconds(bar.time) as UTCTimestamp,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    }))
    candleSeries.setData(candleData)

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      color: withAlpha(colors.info, 0.45),
    })
    const volumeData: HistogramData<Time>[] = bars.map((bar) => ({
      time: toUnixSeconds(bar.time) as UTCTimestamp,
      value: bar.volume,
      color:
        bar.close >= bar.open
          ? withAlpha(colors.positive, 0.3)
          : withAlpha(colors.danger, 0.3),
    }))
    volumeSeries.setData(volumeData)
    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    })

    if (markers.length) {
      createSeriesMarkers(candleSeries, markers)
    }

    if (position && position.average_entry_price > 0) {
      candleSeries.createPriceLine({
        price: position.average_entry_price,
        color: colors.warning,
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: `Avg ${formatQuantity(position.quantity)} sh @ ${formatMoney(position.average_entry_price)}`,
      })
    }

    chart.timeScale().fitContent()

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (width) chart.applyOptions({ width })
    })
    observer.observe(container)

    return () => {
      observer.disconnect()
      chart.remove()
    }
  }, [bars, markers, position, height, colors])

  if (!bars.length) {
    return (
      <div className="price-chart-empty" style={{ height }}>
        <p>No candle data is available for this timeframe.</p>
      </div>
    )
  }

  return <div ref={containerRef} className="price-chart" style={{ height }} />
}
