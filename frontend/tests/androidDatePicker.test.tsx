import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  platform: 'android',
  pick: vi.fn(),
  registerPlugin: vi.fn(),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => mocks.platform,
    isNativePlatform: () => mocks.platform !== 'web',
  },
  registerPlugin: mocks.registerPlugin,
}))

describe('shared Android date spinner integration', () => {
  let uninstall: () => void

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.platform = 'android'
    mocks.registerPlugin.mockReturnValue({ pick: mocks.pick })
    mocks.pick.mockResolvedValue({ cancelled: false, value: '2028-02-29' })
    uninstall = () => undefined
  })

  afterEach(() => {
    uninstall()
    cleanup()
    vi.restoreAllMocks()
  })

  it('updates controlled React dates and delegated form handlers using the selected ISO date', async () => {
    const formChanged = vi.fn()
    function Form() {
      const [value, setValue] = useState('2026-01-01')
      return (
        <form onChange={formChanged}>
          <label>Birth date<input type="date" min="1900-01-01" max="2030-12-31"
            value={value} onChange={(event) => setValue(event.target.value)} /></label>
          <output>{value}</output>
        </form>
      )
    }
    const { installAndroidDatePickers } = await import('../src/native/androidDatePicker')
    uninstall = installAndroidDatePickers()
    render(<Form />)
    const input = screen.getByLabelText('Birth date')
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    act(() => input.dispatchEvent(event))

    await waitFor(() => expect(screen.getByText('2028-02-29')).toBeTruthy())
    expect(event.defaultPrevented).toBe(true)
    expect(mocks.pick).toHaveBeenCalledWith({
      mode: 'date', value: '2026-01-01', min: '1900-01-01', max: '2030-12-31',
    })
    expect(formChanged).toHaveBeenCalledOnce()
  })

  it('handles dynamically added month fields and keyboard activation without adding a day', async () => {
    mocks.pick.mockResolvedValue({ cancelled: false, value: '2027-03' })
    const { installAndroidDatePickers } = await import('../src/native/androidDatePicker')
    uninstall = installAndroidDatePickers()
    render(<input aria-label="Reporting month" type="month" defaultValue="2026-12"
      min="2020-01" max="2030-12" />)
    const input = screen.getByLabelText<HTMLInputElement>('Reporting month')
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(input.value).toBe('2027-03'))
    expect(mocks.pick).toHaveBeenCalledWith({
      mode: 'month', value: '2026-12', min: '2020-01', max: '2030-12',
    })
  })

  it('preserves cancellation and lets required fields be cleared for existing validation', async () => {
    mocks.pick.mockResolvedValueOnce({ cancelled: true })
      .mockResolvedValueOnce({ cancelled: false, value: '' })
    const { openAndroidDatePicker } = await import('../src/native/androidDatePicker')
    render(<input aria-label="Due date" type="date" defaultValue="2026-12-31" required />)
    const input = screen.getByLabelText<HTMLInputElement>('Due date')
    openAndroidDatePicker(input)
    await waitFor(() => expect(mocks.pick).toHaveResolvedTimes(1))
    expect(input.value).toBe('2026-12-31')
    openAndroidDatePicker(input)
    await waitFor(() => expect(input.value).toBe(''))
    expect(input.validity.valueMissing).toBe(true)
  })

  it('ignores disabled/read-only fields and non-date inputs', async () => {
    const { installAndroidDatePickers } = await import('../src/native/androidDatePicker')
    uninstall = installAndroidDatePickers()
    render(<>
      <input aria-label="Disabled" type="date" disabled />
      <input aria-label="Read only" type="month" readOnly />
      <input aria-label="Amount" type="number" />
    </>)
    for (const label of ['Disabled', 'Read only', 'Amount']) {
      fireEvent.click(screen.getByLabelText(label))
    }
    expect(mocks.pick).not.toHaveBeenCalled()
  })

  it('allows only one picker and ignores results for fields removed during navigation', async () => {
    let finish!: (result: { cancelled: false; value: string }) => void
    mocks.pick.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const { openAndroidDatePicker } = await import('../src/native/androidDatePicker')
    const view = render(<input aria-label="Date" type="date" defaultValue="2026-12-31" />)
    const input = screen.getByLabelText<HTMLInputElement>('Date')
    const changed = vi.fn()
    input.addEventListener('change', changed)
    openAndroidDatePicker(input)
    openAndroidDatePicker(input)
    expect(mocks.pick).toHaveBeenCalledOnce()
    view.unmount()
    await act(async () => finish({ cancelled: false, value: '2028-02-29' }))
    expect(input.value).toBe('2026-12-31')
    expect(changed).not.toHaveBeenCalled()
  })

  it.each(['2028-02-30', '2031-01-01'])('reports invalid or out-of-range results (%s)', async (value) => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined)
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.pick.mockResolvedValue({ cancelled: false, value })
    const { openAndroidDatePicker } = await import('../src/native/androidDatePicker')
    render(<input aria-label="Bounded date" type="date" defaultValue="2026-12-31" max="2030-12-31" />)
    const input = screen.getByLabelText<HTMLInputElement>('Bounded date')
    openAndroidDatePicker(input)
    await waitFor(() => expect(alert).toHaveBeenCalledOnce())
    expect(input.value).toBe('2026-12-31')
    expect(log).toHaveBeenCalledWith('[DatePicker] Android date selection failed:', expect.any(Error))
  })

  it('notifies the user on native failures and permits retrying', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.pick.mockRejectedValueOnce(new Error('Native picker unavailable'))
    const { openAndroidDatePicker } = await import('../src/native/androidDatePicker')
    render(<input aria-label="Date" type="date" />)
    const input = screen.getByLabelText<HTMLInputElement>('Date')
    openAndroidDatePicker(input)
    await waitFor(() => expect(alert).toHaveBeenCalledOnce())
    openAndroidDatePicker(input)
    await waitFor(() => expect(input.value).toBe('2028-02-29'))
  })

  it.each(['ios', 'web'])('leaves %s date controls unchanged', async (platform) => {
    mocks.platform = platform
    const { installAndroidDatePickers, openAndroidDatePicker } = await import('../src/native/androidDatePicker')
    uninstall = installAndroidDatePickers()
    render(<input aria-label="Date" type="date" />)
    const input = screen.getByLabelText<HTMLInputElement>('Date')
    expect(openAndroidDatePicker(input)).toBe(false)
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    fireEvent(input, event)
    expect(event.defaultPrevented).toBe(false)
    expect(mocks.registerPlugin).not.toHaveBeenCalled()
  })
})
