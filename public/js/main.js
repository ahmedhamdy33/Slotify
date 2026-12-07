/**
 * Fetch server health status and update the status badge on the home page.
 */
async function checkHealth() {
  const statusEl = document.getElementById('health-status');
  if (!statusEl) return;

  try {
    const response = await fetch('/api/health');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    statusEl.textContent = `Server status: ${data.status.toUpperCase()} (${data.timezone})`;
  } catch (err) {
    statusEl.textContent = 'Server status: unavailable';
  }
}

document.addEventListener('DOMContentLoaded', checkHealth);
