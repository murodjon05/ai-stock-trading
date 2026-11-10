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
          color: decision.action === 'BUY' ? '#5eead4' : '#ff8095',
          shape: decision.action === 'BUY' ? 'arrowUp' : 'arrowDown',
          text: `AI ${decision.action}`,
        } satisfies SeriesMarker<Time>
      })
      .filter((marker) => {
        const seconds = marker.time as number
        return seconds >= first && seconds <= last
      })
      .sort((left, right) => (left.time as number) - (right.time as number))
  }, [bars, decisions])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !bars.length) return

    const chart = createChart(container, {
      width: container.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#b3a3c2',
        fontFamily:
          "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(60, 45, 71, 0.55)' },
        horzLines: { color: 'rgba(60, 45, 71, 0.55)' },
      },
      crosshair: {
        mode: 1,
        vertLine: { color: '#8d7c9f', width: 1, style: 2, labelBackgroundColor: '#2e2238' },
        horzLine: { color: '#8d7c9f', width: 1, style: 2, labelBackgroundColor: '#2e2238' },
      },
      rightPriceScale: {
        borderColor: 'rgba(60, 45, 71, 0.8)',
        scaleMargins: { top: 0.1, bottom: 0.24 },
      },
      timeScale: {
        borderColor: 'rgba(60, 45, 71, 0.8)',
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
      upColor: '#5eead4',
      downColor: '#ff8095',
      borderUpColor: '#5eead4',
      borderDownColor: '#ff8095',
      wickUpColor: '#5eead4',
      wickDownColor: '#ff8095',
      priceLineColor: '#f8c85e',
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
      color: 'rgba(142, 197, 255, 0.45)',
    })
    const volumeData: HistogramData<Time>[] = bars.map((bar) => ({
      time: toUnixSeconds(bar.time) as UTCTimestamp,
      value: bar.volume,
      color: bar.close >= bar.open ? 'rgba(94, 234, 212, 0.28)' : 'rgba(255, 128, 149, 0.28)',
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
        color: '#f8c85e',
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
  }, [bars, markers, position, height])

  if (!bars.length) {
    return (
      <div className="price-chart-empty" style={{ height }}>
        <p>No candle data is available for this timeframe.</p>
      </div>
    )
  }

  return <div ref={containerRef} className="price-chart" style={{ height }} />
}
