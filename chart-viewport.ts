export interface LogicalRange {
  from: number;
  to: number;
}

export interface PriceRange {
  minValue: number;
  maxValue: number;
}

export interface TimeframeSwitchViewportParams {
  fromTimeSec: number;
  toTimeSec: number;
  anchorTimeSec: number;
  atRightEdge: boolean;
  rightPadBars: number;
  nextCandlesLength: number;
  mapTimeToLogical: (timeSec: number) => number | null;
}

export function computeTimeframeSwitchLogicalRange(
  params: TimeframeSwitchViewportParams
): LogicalRange | null {
  const {
    fromTimeSec,
    toTimeSec,
    anchorTimeSec,
    atRightEdge,
    rightPadBars,
    nextCandlesLength,
    mapTimeToLogical,
  } = params;

  if (!Number.isFinite(nextCandlesLength) || nextCandlesLength <= 0) {
    return null;
  }

  const mappedFrom = Number.isFinite(fromTimeSec) ? mapTimeToLogical(fromTimeSec) : null;
  const mappedTo = Number.isFinite(toTimeSec) ? mapTimeToLogical(toTimeSec) : null;
  const mappedAnchor = Number.isFinite(anchorTimeSec) ? mapTimeToLogical(anchorTimeSec) : null;

  const minBars = Math.min(Math.max(4, nextCandlesLength + 1), 10);
  const maxBars = 650;

  let rawSpan = 60;
  if (mappedFrom !== null && mappedTo !== null && Number.isFinite(mappedFrom) && Number.isFinite(mappedTo)) {
    rawSpan = mappedTo - mappedFrom;
  }
  if (!Number.isFinite(rawSpan) || rawSpan <= 0) {
    rawSpan = 60;
  }
  const clampedSpan = Math.max(minBars, Math.min(maxBars, rawSpan));

  let nextFrom: number;
  let nextTo: number;

  if (atRightEdge) {
    const pad = Number.isFinite(rightPadBars)
      ? (rightPadBars >= 0 ? Math.min(30, Math.max(1.5, rightPadBars)) : Math.max(-0.5, rightPadBars))
      : 4;
    nextTo = (nextCandlesLength - 1) + pad;
    const dataRightEdge = nextCandlesLength - 0.5;
    const dataSpan = (mappedFrom !== null && Number.isFinite(mappedFrom))
      ? (dataRightEdge - mappedFrom + Math.max(0, pad))
      : rawSpan;
    const targetRightSpan = Math.max(minBars, Math.min(maxBars, Number.isFinite(dataSpan) && dataSpan > 0 ? dataSpan : clampedSpan));
    nextFrom = nextTo - targetRightSpan;
  } else if (
    mappedFrom !== null &&
    mappedTo !== null &&
    Number.isFinite(mappedFrom) &&
    Number.isFinite(mappedTo) &&
    rawSpan >= minBars &&
    rawSpan <= maxBars
  ) {
    nextFrom = mappedFrom;
    nextTo = mappedTo;
  } else {
    let centerIdx: number;
    if (mappedAnchor !== null && Number.isFinite(mappedAnchor)) {
      centerIdx = mappedAnchor;
    } else if (mappedFrom !== null && mappedTo !== null && Number.isFinite(mappedFrom + mappedTo)) {
      centerIdx = (mappedFrom + mappedTo) / 2;
    } else {
      centerIdx = Math.max(0, (nextCandlesLength - 1) / 2);
    }
    centerIdx = Math.max(0, Math.min(nextCandlesLength - 1, centerIdx));
    nextFrom = centerIdx - clampedSpan / 2;
    nextTo = centerIdx + clampedSpan / 2;
  }

  if (nextTo < 1.5) {
    const shift = 1.5 - nextTo;
    nextFrom += shift;
    nextTo += shift;
  } else if (nextFrom > nextCandlesLength - 2.5) {
    const shift = nextFrom - (nextCandlesLength - 2.5);
    nextFrom -= shift;
    nextTo -= shift;
  }

  return { from: nextFrom, to: nextTo };
}

export function computeJumpToStartRange(
  totalBars: number,
  currentRange: LogicalRange | null | undefined,
  leftPadDefault = 2
): LogicalRange | null {
  if (!Number.isFinite(totalBars) || totalBars <= 0) return null;
  const currentSpan = currentRange && Number.isFinite(currentRange.to - currentRange.from)
    ? Math.max(12, Math.min(650, currentRange.to - currentRange.from))
    : Math.min(120, Math.max(24, totalBars + leftPadDefault * 2));
  const from = -Math.max(0, leftPadDefault);
  const to = from + currentSpan;
  return { from, to };
}

export function computeJumpToEndRange(
  totalBars: number,
  currentRange: LogicalRange | null | undefined,
  rightPadDefault = 4
): LogicalRange | null {
  if (!Number.isFinite(totalBars) || totalBars <= 0) return null;
  const lastIdx = Math.max(0, totalBars - 1);
  const currentSpan = currentRange && Number.isFinite(currentRange.to - currentRange.from)
    ? Math.max(12, Math.min(650, currentRange.to - currentRange.from))
    : Math.min(120, Math.max(24, totalBars + rightPadDefault));
  const pad = Math.max(0, rightPadDefault);
  const to = lastIdx + pad;
  const from = to - currentSpan;
  return { from, to };
}

export function shiftPriceRangeByDeltaPx(
  range: PriceRange,
  deltaYPx: number,
  plotHeightPx: number
): PriceRange {
  if (
    !range ||
    !Number.isFinite(range.minValue) ||
    !Number.isFinite(range.maxValue) ||
    !Number.isFinite(deltaYPx) ||
    !Number.isFinite(plotHeightPx) ||
    plotHeightPx <= 1
  ) {
    return range;
  }
  const span = range.maxValue - range.minValue;
  if (!Number.isFinite(span) || span <= 0) return range;
  const deltaPrice = (deltaYPx / plotHeightPx) * span;
  return {
    minValue: range.minValue + deltaPrice,
    maxValue: range.maxValue + deltaPrice,
  };
}

export function zoomPriceRangeAroundCenter(
  range: PriceRange,
  deltaYPx: number
): PriceRange {
  if (
    !range ||
    !Number.isFinite(range.minValue) ||
    !Number.isFinite(range.maxValue) ||
    !Number.isFinite(deltaYPx)
  ) {
    return range;
  }
  const span = range.maxValue - range.minValue;
  if (!Number.isFinite(span) || span <= 0) return range;
  const center = (range.minValue + range.maxValue) / 2;
  const halfSpan = span / 2;
  const clampedDelta = Math.max(-120, Math.min(120, deltaYPx));
  const factor = Math.exp(clampedDelta * 0.006);
  const nextHalf = Math.max(1e-8, halfSpan * factor);
  return {
    minValue: center - nextHalf,
    maxValue: center + nextHalf,
  };
}
