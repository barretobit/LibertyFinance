/* ===== Form helpers shared by Max's pages =====
 *
 * A form shows a field's message in its [data-error-for="<field name>"] slot, under the
 * field, and any other message in its .auth-error box, above the button. Messages are
 * written with textContent only, never as HTML.
 */

const MaxForms = (() => {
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

  function fieldValue(form, name) {
    return form.elements.namedItem(name).value;
  }

  return { clearErrors, showErrors, clearFieldErrorOnInput, setBusy, fieldValue };
})();
