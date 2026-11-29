// --- Install-as-app prompt (mobile browser) + landscape notice (installed app) ---
(function () {
  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true;

  const isMobile = () =>
    window.matchMedia('(pointer: coarse)').matches &&
    Math.min(window.screen.width, window.screen.height) <= 820;

  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

  let deferredPrompt = null;

  // Chrome fires this when the site is installable; keep it so Install can open Chrome's dialog
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    const overlay = document.getElementById('install-overlay');
    if (overlay) overlay.style.display = 'none';
  });

  document.addEventListener('DOMContentLoaded', () => {
    // Installed app: ask for landscape (the notice itself is CSS-driven, see #landscape-overlay)
    if (isStandalone()) {
      if (isMobile() && screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
      return;
    }

    const overlay = document.getElementById('install-overlay');
    const installBtn = document.getElementById('install-btn');
    const dismissBtn = document.getElementById('install-dismiss-btn');
    const text = document.getElementById('install-text');
    if (!overlay || !isMobile()) return;
    if (sessionStorage.getItem('rs_install_dismissed') === '1') return;

    overlay.style.display = 'flex';

    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        sessionStorage.setItem('rs_install_dismissed', '1');
        overlay.style.display = 'none';
      });
    }

    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (deferredPrompt) {
          deferredPrompt.prompt();           // Chrome's "Install app" dialog
          await deferredPrompt.userChoice;
          deferredPrompt = null;
          overlay.style.display = 'none';
        } else if (text) {
          text.textContent = isIOS()
            ? 'Tap the Share button, then "Add to Home Screen".'
            : 'Open your browser menu, then tap "Install app" or "Add to Home screen".';
        }
      });
    }
  });
})();