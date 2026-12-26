/* ===== Max version label =====
 *
 * Max keeps its own changelog (version.txt); its first line names the current version.
 * Every page shows it in #max-version, small, in the bottom right corner of the screen.
 */

(async () => {
  const label = document.getElementById('max-version');
  if (!label) return;
  try {
    const response = await fetch('version.txt', { cache: 'no-cache' });
    if (!response.ok) return;
    const firstLine = (await response.text()).trim().split(/\r?\n/)[0].trim();
    const versionMatch = firstLine.match(/^v(\d+(?:\.\d+)*)/i);
    if (versionMatch) label.textContent = 'v' + versionMatch[1];
  } catch (error) {
    // no label
  }
})();
