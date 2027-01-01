import { Capacitor, registerPlugin } from '@capacitor/core'

interface DatePickerOptions {
  mode: 'date' | 'month'
  value: string
  min: string
  max: string
}

type DatePickerResult = { cancelled: true } | { cancelled: false; value: string }

interface AndroidDatePickerPlugin {
  pick(options: DatePickerOptions): Promise<DatePickerResult>
}

let picker: AndroidDatePickerPlugin | undefined
let pickerOpen = false

function isAndroidDateInput(input: HTMLInputElement): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform()
    && (input.type === 'date' || input.type === 'month')
}

export function openAndroidDatePicker(input: HTMLInputElement): boolean {
  if (!isAndroidDateInput(input)) return false
  if (input.disabled || input.readOnly || pickerOpen) return true

  pickerOpen = true
  const mode = input.type === 'month' ? 'month' : 'date'
  const previousValue = input.value

  void (async () => {
    try {
      picker ??= registerPlugin<AndroidDatePickerPlugin>('AndroidDatePicker')
      const result = await picker.pick({
        mode,
        value: previousValue,
        min: input.min,
        max: input.max,
      })
      if (result.cancelled === true || !input.isConnected || input.disabled || input.readOnly
        || input.type !== mode || input.value !== previousValue) return

      // Use the native setter so React observes the changed value in its input event.
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      if (!setter) throw new Error('The date field cannot be updated.')
      setter.call(input, result.value)
      if (input.value !== result.value || input.validity.rangeUnderflow
        || input.validity.rangeOverflow || input.validity.stepMismatch) {
        setter.call(input, previousValue)
        throw new Error('The selected date is outside the permitted range.')
      }
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    } catch (error) {
      console.error('[DatePicker] Android date selection failed:', error)
      window.alert('Unable to select this date. Please try again.')
    } finally {
      pickerOpen = false
    }
  })()

  return true
}

export function installAndroidDatePickers(): () => void {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isNativePlatform()) {
    return () => undefined
  }

  const handleActivation = (event: MouseEvent | KeyboardEvent) => {
    const input = event.target
    if (!(input instanceof HTMLInputElement) || !isAndroidDateInput(input)) return
    if (event instanceof KeyboardEvent && !['Enter', ' ', 'ArrowDown'].includes(event.key)) return

    event.preventDefault()
    openAndroidDatePicker(input)
  }

  document.addEventListener('click', handleActivation, true)
  document.addEventListener('keydown', handleActivation, true)
  return () => {
    document.removeEventListener('click', handleActivation, true)
    document.removeEventListener('keydown', handleActivation, true)
  }
}
