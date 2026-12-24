/* ===== The current profile (Max) =====
 *
 * The profile Max opens: the last one whose dashboard was opened, or the last one
 * created. Kept in this browser (localStorage), not on the server: each device
 * remembers its own. Only the profile id is kept.
 */

const MaxCurrentProfile = (() => {
  const STORAGE_KEY = 'liberty-finance-max-current-profile';
  let inMemory = null;

  // The id, or null when none was chosen (or storage is blocked and none was chosen on this page).
  function read() {
    try {
      return Number(localStorage.getItem(STORAGE_KEY)) || inMemory;
    } catch (storageError) {
      return inMemory;
    }
  }

  // profileId: a number, or null to forget it.
  function save(profileId) {
    inMemory = profileId || null;
    try {
      if (profileId) localStorage.setItem(STORAGE_KEY, String(profileId));
      else localStorage.removeItem(STORAGE_KEY);
    } catch (storageError) {
      // kept for this page only
    }
  }

  return { read, save };
})();
