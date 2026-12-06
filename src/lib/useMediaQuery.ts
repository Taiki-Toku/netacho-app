// メディアクエリに今あてはまるか。画面の幅が変わったら(回転など)描画し直す
import { useEffect, useState } from 'react'

function matches(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches
}

export function useMediaQuery(query: string): boolean {
  const [value, setValue] = useState(() => matches(query))
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const handleChange = () => {
      setValue(list.matches)
    }
    handleChange()
    // 試験の差し替え(matches だけの物)や古いブラウザでは知らせを受けられない。そのときは最初の値のまま
    if (typeof list.addEventListener !== 'function') return
    list.addEventListener('change', handleChange)
    return () => {
      list.removeEventListener('change', handleChange)
    }
  }, [query])
  return value
}
