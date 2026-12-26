/* ===== Form helpers shared by Max's pages =====
 *
 * A form shows a field's message in its [data-error-for="<field name>"] slot, under the
 * field, and any other message in its .auth-error box, above the button. Messages are
 * written with textContent only, never as HTML.
 */

const MaxForms = (() => {
  // Larger numbers do not fit the API's fields.
  const LARGEST_AMOUNT = 1e15;

  function generalError(form) {
    return form.querySelector('.auth-error');
  }

  function clearErrors(form) {
    form.querySelectorAll('[data-error-for]').forEach((slot) => {
      slot.textContent = '';
      slot.hidden = true;
    });
    form.querySelectorAll('[aria-invalid]').forEach((input) => input.removeAttribute('aria-invalid'));
    generalError(form).textContent = '';
    generalError(form).hidden = true;
  }

  // `error` is an ApiError or anything with a message and, optionally, fieldErrors
  // ({ name: 'message' }). Field messages go under their field; when no field can show
  // one, the message shows above the button.
  function showErrors(form, error) {
    let fieldMessageShown = false;
    for (const [field, message] of Object.entries(error.fieldErrors || {})) {
      const slot = form.querySelector('[data-error-for="' + CSS.escape(field) + '"]');
      const input = form.elements.namedItem(field);
      if (!slot || !input) continue;
      slot.textContent = message;
      slot.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      fieldMessageShown = true;
    }
    if (!fieldMessageShown) {
      generalError(form).textContent = error.message;
      generalError(form).hidden = false;
    }
  }

  // Typing in a field clears that field's error.
  function clearFieldErrorOnInput(form) {
    form.addEventListener('input', (event) => {
      const input = event.target;
      if (!input.name) return;
      input.removeAttribute('aria-invalid');
      const slot = form.querySelector('[data-error-for="' + CSS.escape(input.name) + '"]');
      if (slot) slot.hidden = true;
    });
  }

  function setBusy(form, busy, busyText) {
    const button = form.querySelector('[type="submit"]');
    if (busy) {
      button.dataset.idleText = button.textContent;
      button.textContent = busyText;
    } else if (button.dataset.idleText) {
      button.textContent = button.dataset.idleText;
    }
    button.disabled = busy;
    form.setAttribute('aria-busy', String(busy));
  }

  // A number typed in a field, from 0 up, rounded to `decimals`: "1250.50", "1'250,50" and
  // "1,250.50" alike. null for an empty field, NaN for anything else or a number too large.
  function parseNumber(text, decimals) {
    let cleaned = text.trim().replace(/[\s'’]/g, '');
    if (!cleaned) return null;
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const commaCount = cleaned.split(',').length - 1;
    // The last separator is the decimal one; commas alone are, when there is one only.
    if (lastComma > lastDot && (lastDot >= 0 || commaCount === 1)) cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    else cleaned = cleaned.replace(/,/g, '');
    if (!/^\d+(\.\d+)?$/.test(cleaned)) return NaN;
    const factor = 10 ** decimals;
    const number = Math.round(Number(cleaned) * factor) / factor;
    return number < LARGEST_AMOUNT ? number : NaN;
  }

  // SHOW / HIDE inside a password field.
  function setPasswordVisible(button, visible) {
    const input = button.parentElement.querySelector('input');
    input.type = visible ? 'text' : 'password';
    button.textContent = visible ? 'Hide' : 'Show';
    button.setAttribute('aria-pressed', String(visible));
    button.setAttribute('aria-label', visible ? 'Hide Password' : 'Show Password');
  }

  function connectPasswordReveals(form) {
    form.querySelectorAll('.auth-reveal').forEach((button) => {
      button.addEventListener('click', () => setPasswordVisible(button, button.getAttribute('aria-pressed') !== 'true'));
    });
  }

  function hidePasswords(form) {
    form.querySelectorAll('.auth-reveal').forEach((button) => setPasswordVisible(button, false));
  }

  function fieldValue(form, name) {
    return form.elements.namedItem(name).value;
  }

  return { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, parseNumber, connectPasswordReveals, hidePasswords, fieldValue };
})();
