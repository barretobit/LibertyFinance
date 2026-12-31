/* ===== Form helpers shared by Max's pages =====
 *
 * A form shows a field's message in its [data-error-for="<field name>"] slot, under the
 * field, and any other message in its .auth-error box, above the button. Messages are
 * written with textContent only, never as HTML.
 */

const MaxForms = (() => {
  const { translate } = MaxLanguage;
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
    form.querySelectorAll('.number-read').forEach((hint) => hint.remove());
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

  // ----- Numbers typed in a field -----

  // Up to this many decimals a number is an amount of money; with more it is grams or shares.
  const AMOUNT_DECIMALS = 4;
  // "12,500" or "12.500": the mark alone does not say whether it starts the decimals.
  const LONE_MARK = /^[1-9]\d{0,2}([.,])\d{3}$/;

  // The signs numbers are shown with ({ group, decimal }), as picked in the settings.
  function numberSigns() {
    const picked = typeof MaxPreferences === 'undefined' ? null : MaxPreferences.CHOICES.numbers.find((option) => option.id === MaxPreferences.current().numbers);
    return picked || { group: ',', decimal: '.' };
  }

  function cleanNumber(text) {
    return text.trim().replace(/[\s'’]/g, '');
  }

  // Whether the only mark of a number like "12,500" groups thousands: it does when numbers are
  // shown that way. A mark they are never shown with groups an amount of money, as none has three
  // decimals, but starts the decimals of grams or shares.
  function groupsThousands(mark, decimals) {
    const { group, decimal } = numberSigns();
    if (mark === decimal) return false;
    return mark === group || decimals <= AMOUNT_DECIMALS;
  }

  function roundedNumber(cleaned, decimals) {
    if (!/^\d+(\.\d+)?$/.test(cleaned)) return NaN;
    const factor = 10 ** decimals;
    const number = Math.round(Number(cleaned) * factor) / factor;
    return number < LARGEST_AMOUNT ? number : NaN;
  }

  // A number typed in a field, from 0 up, rounded to `decimals`: "1250.50", "1'250,50" and
  // "1,250.50" alike. With both marks the last one starts the decimals; a mark that comes several
  // times groups thousands; "12,500" is read as numbers are shown (groupsThousands()). null for an
  // empty field, NaN for anything else or a number too large.
  function parseNumber(text, decimals) {
    const cleaned = cleanNumber(text);
    if (!cleaned) return null;
    const lone = LONE_MARK.exec(cleaned);
    if (lone) return roundedNumber(cleaned.replace(lone[1], groupsThousands(lone[1], decimals) ? '' : '.'), decimals);
    const commaCount = cleaned.split(',').length - 1;
    if (!commaCount && /^\d{1,3}(\.\d{3}){2,}$/.test(cleaned)) return roundedNumber(cleaned.replace(/\./g, ''), decimals);
    const lastDot = cleaned.lastIndexOf('.');
    if (cleaned.lastIndexOf(',') > lastDot && (lastDot >= 0 || commaCount === 1)) return roundedNumber(cleaned.replace(/\./g, '').replace(',', '.'), decimals);
    return roundedNumber(cleaned.replace(/,/g, ''), decimals);
  }

  // A percent typed in a field, with or without its sign: it has no thousands, so a mark always
  // starts the decimals. null and NaN as parseNumber().
  function parsePercent(text, decimals) {
    const cleaned = cleanNumber(text.replace('%', ''));
    return cleaned ? roundedNumber(cleaned.replace(',', '.'), decimals) : null;
  }

  // A stored number back in a field, with the decimal mark numbers are shown with, so that it is
  // read as the same number: "" for none.
  function numberText(value) {
    return value == null ? '' : String(value).replace('.', numberSigns().decimal);
  }

  // Under a field of the account's forms that holds a number like "12,500": how it is read.
  // data-number says what the field holds: "quantity", "percent" (nothing to say), or nothing for
  // an amount.
  function showNumberRead(input) {
    const kind = input.dataset.number;
    let hint = input.parentElement.querySelector('.number-read');
    if (kind === 'percent' || !LONE_MARK.test(cleanNumber(input.value))) {
      if (hint) hint.remove();
      return;
    }
    if (!hint) {
      hint = document.createElement('small');
      hint.className = 'auth-hint number-read';
      hint.setAttribute('role', 'status');
      input.after(hint);
    }
    const decimals = kind === 'quantity' ? 6 : AMOUNT_DECIMALS;
    const { decimal } = numberSigns();
    const value = parseNumber(input.value, decimals);
    const hasDecimals = value < 1000;
    const number = MaxFormat.number(value, hasDecimals ? { minimumFractionDigits: 3 } : {});
    if (hasDecimals) hint.textContent = translate('Read as {number}.', { number });
    else hint.textContent = decimal === ',' ? translate('Read as {number}. For decimals, type a comma.', { number }) : translate('Read as {number}. For decimals, type a point.', { number });
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('input', (event) => {
      if (event.target.matches('.auth-input[inputmode="decimal"]')) showNumberRead(event.target);
    });
  }

  // SHOW / HIDE inside a password field.
  function setPasswordVisible(button, visible) {
    const input = button.parentElement.querySelector('input');
    input.type = visible ? 'text' : 'password';
    button.textContent = visible ? translate('Hide') : translate('Show');
    button.setAttribute('aria-pressed', String(visible));
    button.setAttribute('aria-label', visible ? translate('Hide password') : translate('Show password'));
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

  return { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, parseNumber, parsePercent, numberText, connectPasswordReveals, hidePasswords, fieldValue };
})();
