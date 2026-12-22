export default defineNuxtPlugin(() => {
  const isField = (target: EventTarget | null): target is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
    target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement

  document.addEventListener('invalid', event => {
    if (!isField(event.target)) return
    const field = event.target
    const validity = field.validity
    if (validity.customError) return
    let message = 'Check this value and try again.'
    if (validity.valueMissing) message = field instanceof HTMLSelectElement ? 'Select an option.' : 'This field is required.'
    else if (validity.typeMismatch) message = field instanceof HTMLInputElement && field.type === 'email' ? 'Enter a valid email address.' : 'Enter a valid value.'
    else if (validity.rangeUnderflow) message = `The value must be at least ${(field as HTMLInputElement).min}.`
    else if (validity.rangeOverflow) message = `The value must be no more than ${(field as HTMLInputElement).max}.`
    else if (validity.stepMismatch || validity.badInput) message = 'Enter a valid number.'
    else if (validity.tooLong) message = 'This value is too long.'
    field.setCustomValidity(message)
  }, true)
  const clearMessage = (event: Event) => { if (isField(event.target)) event.target.setCustomValidity('') }
  document.addEventListener('input', clearMessage, true)
  document.addEventListener('change', clearMessage, true)
})
