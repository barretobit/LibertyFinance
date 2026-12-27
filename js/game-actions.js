/* ===== Doing something in the game (js/game-actions.js) =====
 *
 * Messages at the edge of the page, the question before something large, and perform(): sends an
 * action to the server, takes over the game it answers with and says how it went.
 */

const GameActions = (() => {
  const { make } = GameElements;
  const SIGN_IN_PAGE = 'sign-in.html';
  const MESSAGE_SECONDS = 6;
  const MESSAGES_SHOWN = 4;
  let messages = null;

  // tone: 'up', 'down' or 'flat' for money, 'done' or 'problem' for what the player did.
  // A problem is told by the server.
  function say(text, tone = 'flat') {
    if (!messages) {
      messages = make('div', { class: 'game-messages', role: 'status' });
      document.body.append(messages);
    }
    const message = make('p', { class: 'game-message game-message-' + tone, text: tone === 'problem' ? GameFormat.serverText(text) : text });
    messages.append(message);
    while (messages.children.length > MESSAGES_SHOWN) messages.firstChild.remove();
    setTimeout(() => message.remove(), MESSAGE_SECONDS * 1000);
  }

  // A window over the page. Closes with Escape, the X or a click beside it.
  function openDialog(title, content, className = '') {
    const dialog = make('dialog', { class: ('game-dialog ' + className).trim(), 'aria-label': title },
      make('div', { class: 'game-dialog-head' },
        make('h2', { class: 'game-panel-title', text: title }),
        make('button', { class: 'game-icon-button', 'aria-label': 'Close', text: '×', onclick: () => dialog.close() })),
      content);
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  // Resolves to true once the player agrees. rows: see GameElements.figures.
  function ask({ title, rows = [], text, action, isDanger = false }) {
    return new Promise((resolve) => {
      let agreed = false;
      const dialog = openDialog(title, make('div', { class: 'game-dialog-body' },
        rows.length ? GameElements.figures(rows) : null,
        text ? GameElements.note(text) : null,
        make('div', { class: 'game-actions' },
          make('button', { class: 'game-button ' + (isDanger ? 'game-button-danger' : 'game-button-primary'), text: action, onclick: () => {
            agreed = true;
            dialog.close();
          } }),
          make('button', { class: 'game-button', text: 'Cancel', onclick: () => dialog.close() }))));
      dialog.addEventListener('close', () => resolve(agreed));
    });
  }

  function isSignedOut(error) {
    if (!error || error.status !== 401) return false;
    location.replace(SIGN_IN_PAGE);
    return true;
  }

  // send: () => a promise of the game afterwards. Answers whether it worked.
  async function perform(button, send, done) {
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }
    try {
      GameStore.setGame(await send());
      if (done) say(done, 'done');
      return true;
    } catch (error) {
      if (!isSignedOut(error)) say(error.message, 'problem');
      return false;
    } finally {
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
  }

  return { say, openDialog, ask, perform, isSignedOut };
})();
