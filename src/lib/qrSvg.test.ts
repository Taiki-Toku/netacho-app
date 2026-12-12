import { describe, expect, it } from 'vitest'
import { qrPathOf } from './qrSvg.ts'

const SVG =
  '<?xml version="1.0"?>\n<svg width="12" height="12" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">\n' +
  '<rect x="3" y="3" width="3" height="3" style="fill:black;stroke:none" />\n' +
  '<rect x="6" y="3" width="3" height="3" style="fill:white;stroke:none" />\n' +
  '<rect x="6" y="6" width="3" height="3" style="fill:black;stroke:none" />\n</svg>'

describe('qrPathOf(詳細設計 9.3)', () => {
  it('黒いマスの位置だけを path にする(data: の頭があってもよい)', () => {
    const expected = { size: 12, path: 'M3 3h3v3h-3zM6 6h3v3h-3z' }
    expect(qrPathOf(SVG)).toEqual(expected)
    expect(qrPathOf(`data:image/svg+xml;utf-8,${SVG}`)).toEqual(expected)
  })

  it('数値でない属性・はみ出し・SVG でないものは null(画面には何も入れない)', () => {
    expect(qrPathOf(SVG.replace('x="3"', 'x="3);alert(1"'))).toBeNull()
    expect(qrPathOf(SVG.replace('x="6" y="6"', 'x="11" y="6"'))).toBeNull()
    expect(qrPathOf('<html><script>alert(1)</script></html>')).toBeNull()
    expect(qrPathOf('not xml')).toBeNull()
    expect(qrPathOf('')).toBeNull()
    expect(qrPathOf(undefined)).toBeNull()
  })
})
