import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { UpdateNotice } from './UpdateNotice.tsx'

describe('UpdateNotice', () => {
  it('TST-UPD-03b 案内を読み上げの欄に出し、押すと読み込み直す', () => {
    const onReload = vi.fn()
    render(<UpdateNotice onReload={onReload} />)
    expect(screen.getByRole('status')).toHaveTextContent('新しい版があります。')
    fireEvent.click(screen.getByRole('button', { name: '読み込み直す' }))
    expect(onReload).toHaveBeenCalledTimes(1)
  })
})
