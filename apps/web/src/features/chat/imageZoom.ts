export interface Size {
  readonly w: number
  readonly h: number
}

export const IMAGE_MARGIN = 24

const MOST = 8

export const fitScale = (image: Size, view: Size): number =>
  Math.min(
    1,
    Math.max(0.01, (view.w - 2 * IMAGE_MARGIN) / image.w),
    Math.max(0.01, (view.h - 2 * IMAGE_MARGIN) / image.h),
  )

export const wheelZoom = (zoom: number | null, fit: number, deltaY: number): number | null => {
  const next = (zoom ?? fit) * Math.exp(-Math.max(-25, Math.min(25, deltaY)) / 100)
  return next <= fit ? null : Math.min(MOST, next)
}

export const toggledZoom = (zoom: number | null, fit: number): number | null =>
  zoom !== null ? null : fit < 1 ? 1 : 2
