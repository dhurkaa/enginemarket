// This static, nonced bootstrap runs before the first paint. React effects are too late for
// pagereveal. No click is intercepted, no URL is stored, and navigation never waits on a promise.
export const engineTransition = `
document.documentElement.classList.add('js');
if ('onpageswap' in window && 'onpagereveal' in window) {
  (() => {
    let selected;
    const key = 'em-photo-transition';
    const allowed = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.addEventListener('click', event => {
      selected = event.target.closest?.('a[data-engine-link]');
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) selected = null;
    }, true);
    addEventListener('pageswap', event => {
      const vt = event.viewTransition;
      if (!vt) return;
      const photo = selected?.querySelector('[data-engine-photo]') ||
        selected?.closest('.card, .compare__head')?.querySelector('[data-engine-photo]');
      if (!photo || !allowed() || selected.href !== event.activation?.entry?.url) return vt.skipTransition();
      try { sessionStorage.setItem(key, String(Date.now())); } catch { return vt.skipTransition(); }
      photo.style.viewTransitionName = 'inspected-engine';
      vt.finished.finally(() => { photo.style.viewTransitionName = ''; selected = null; });
    });
    addEventListener('pagereveal', event => {
      const vt = event.viewTransition;
      let recent = false;
      try {
        recent = Date.now() - Number(sessionStorage.getItem(key)) < 4000;
        sessionStorage.removeItem(key);
      } catch { /* Storage is optional. */ }
      if (!vt) return;
      if (!recent || !allowed() || !document.querySelector('.pdp__media .stage')) return vt.skipTransition();
      document.documentElement.dataset.engineTransition = '';
      vt.finished.finally(() => delete document.documentElement.dataset.engineTransition);
    });
  })();
}`;
