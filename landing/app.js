/* Interacciones de la página de Michi */
(() => {
  'use strict';

  const STORAGE_THEME = 'michi-landing-theme';
  const STORAGE_FESTIVE = 'michi-landing-festive';

  const STAGE_LABELS = {
    0: '01 / 06 · Mini-muesca & Gatito',
    1: '02 / 06 · Agentes IA & Chat Dual',
    2: '03 / 06 · Música & Letras LRCLIB',
    3: '04 / 06 · IA que usa tu PC & Dictado',
    4: '05 / 06 · Suite Home Bento 4×2',
    5: '06 / 06 · AirPods Pro 2 & Light Engine',
  };

  const root = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const canAnimate = () => root.dataset.motion === 'on' || (root.dataset.motion !== 'paused' && !reducedMotion.matches);

  function swapUseIcon(btn, iconId) {
    const useEl = btn && btn.querySelector('use');
    if (useEl) useEl.setAttribute('href', iconId);
  }

  /* 0. Navegación adaptativa de una fila + Popover nativo en anchos estrechos */
  function initNavbar() {
    const header = document.getElementById('site-header');
    const shell = document.getElementById('nav-shell');
    const menu = document.getElementById('site-menu');
    if (!header || !shell || !menu) return;

    const trigger = header.querySelector('[popovertarget="site-menu"]');
    if (trigger && typeof menu.showPopover !== 'function') {
      menu.classList.add('local-popover');
      const toggleFallback = open => {
        menu.classList.toggle(':popover-open', open);
        trigger.setAttribute('aria-expanded', String(open));
      };
      trigger.addEventListener('click', () => toggleFallback(!menu.classList.contains(':popover-open')));
      document.addEventListener('click', event => {
        if (!menu.contains(event.target) && !trigger.contains(event.target)) toggleFallback(false);
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && menu.classList.contains(':popover-open')) { toggleFallback(false); trigger.focus(); }
      });
      menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => toggleFallback(false)));
    }

    let isWide = false;
    let collapsedAtWidth = 0;

    function isMenuOpen() {
      if (!menu.hasAttribute('popover')) return false;
      try {
        return menu.matches(':popover-open') || menu.classList.contains(':popover-open');
      } catch (_) {
        return menu.classList.contains(':popover-open');
      }
    }

    function measureAndLayout() {
      const currentWidth = header.clientWidth;
      if (!isWide && collapsedAtWidth > 0 && currentWidth <= collapsedAtWidth) {
        return;
      }

      const wasOpen = isMenuOpen();

      header.classList.add('is-measuring');
      header.classList.add('is-wide');
      menu.removeAttribute('popover');

      const fits = shell.scrollWidth <= shell.clientWidth;
      isWide = fits;
      collapsedAtWidth = fits ? 0 : currentWidth;

      if (!fits) {
        header.classList.remove('is-wide');
        menu.setAttribute('popover', 'auto');
        if (wasOpen && typeof menu.showPopover === 'function') {
          try {
            menu.showPopover();
          } catch (_) {}
        }
      }

      requestAnimationFrame(() => {
        header.classList.remove('is-measuring');
      });
    }

    menu.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        if (isMenuOpen() && typeof menu.hidePopover === 'function') {
          try {
            menu.hidePopover();
          } catch (_) {}
        }
      });
    });

    measureAndLayout();
    document.fonts?.ready?.then(() => {
      collapsedAtWidth = 0;
      measureAndLayout();
    });
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => measureAndLayout());
      ro.observe(header);
      ro.observe(menu);
    } else {
      window.addEventListener('resize', measureAndLayout, { passive: true });
    }
  }

  /* 0b. Barra: vidrio al bajar, se esconde al leer, reaparece al subir y marca la sección */
  function initNavScroll() {
    const header = document.getElementById('site-header');
    const menu = document.getElementById('site-menu');
    const menuButton = document.getElementById('menu-button');
    const options = document.getElementById('page-options');
    const optionsButton = document.getElementById('page-options-button');
    if (!header) return;

    const darkSections = '.launch-hero, .launch-reveal, .launch-chapters';
    let lastY = window.scrollY;
    let ticking = false;

    const panelOpen = el => {
      if (!el) return false;
      try { return el.matches(':popover-open') || el.classList.contains(':popover-open') || el.classList.contains('is-open'); }
      catch (_) { return el.classList.contains(':popover-open') || el.classList.contains('is-open'); }
    };

    function update() {
      ticking = false;
      const y = Math.max(0, window.scrollY);
      header.dataset.scrolled = String(y > 4);
      const busy = panelOpen(menu) || panelOpen(options) || header.contains(document.activeElement);
      if (busy || y < 360) header.dataset.hidden = 'false';
      else if (y > lastY + 6) header.dataset.hidden = 'true';
      else if (y < lastY - 6) header.dataset.hidden = 'false';
      lastY = y;
      const probe = document.elementFromPoint(Math.round(window.innerWidth / 2), header.offsetHeight + 1);
      header.dataset.over = probe && probe.closest(darkSections) ? 'dark' : 'page';
    }

    const request = () => {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    };
    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request, { passive: true });
    header.addEventListener('focusin', () => { header.dataset.hidden = 'false'; });
    update();

    function syncMenu(open) {
      header.dataset.menuOpen = String(open);
      menuButton?.setAttribute('aria-expanded', String(open));
      menuButton?.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    }
    menu?.addEventListener('toggle', event => syncMenu(event.newState === 'open'));
    if (menu && menuButton && typeof menu.showPopover !== 'function') {
      new MutationObserver(() => syncMenu(menu.classList.contains(':popover-open'))).observe(menu, { attributes: true, attributeFilter: ['class'] });
    }
    syncMenu(false);

    if (options && optionsButton) {
      const syncOptions = open => optionsButton.setAttribute('aria-expanded', String(open));
      options.addEventListener('toggle', event => syncOptions(event.newState === 'open'));
      if (typeof options.showPopover !== 'function') {
        const setOpen = open => { options.classList.toggle('is-open', open); syncOptions(open); };
        optionsButton.addEventListener('click', () => setOpen(!options.classList.contains('is-open')));
        document.addEventListener('click', event => {
          if (!options.contains(event.target) && !optionsButton.contains(event.target)) setOpen(false);
        });
        document.addEventListener('keydown', event => {
          if (event.key === 'Escape' && options.classList.contains('is-open')) { setOpen(false); optionsButton.focus(); }
        });
      }
      syncOptions(false);
    }

    const links = menu ? [...menu.querySelectorAll('a[href^="#"]')] : [];
    const targets = links.map(link => document.getElementById(link.hash.slice(1))).filter(Boolean);
    if (!('IntersectionObserver' in window) || !targets.length) return;
    const visible = new Set();
    const spy = new IntersectionObserver(entries => {
      entries.forEach(entry => (entry.isIntersecting ? visible.add(entry.target) : visible.delete(entry.target)));
      const current = targets.find(target => visible.has(target));
      links.forEach(link => {
        if (current && link.hash === '#' + current.id) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    targets.forEach(target => spy.observe(target));
  }

  /* 1. Tema claro / oscuro / auto */
  function initTheme() {
    const buttons = [...document.querySelectorAll('.theme-btn[data-theme-choice]')];
    if (!buttons.length) return;

    function applyTheme(choice) {
      if (choice === 'light' || choice === 'dark') {
        document.documentElement.setAttribute('data-theme', choice);
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
      buttons.forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.themeChoice === choice));
      });
      try {
        window.michiPrivacy?.save(STORAGE_THEME, choice);
      } catch (_) {}
    }

    let initial = 'auto';
    try {
      const saved = window.michiPrivacy?.read(STORAGE_THEME);
      if (saved === 'light' || saved === 'dark' || saved === 'auto') {
        initial = saved;
      }
    } catch (_) {}

    applyTheme(initial);

    buttons.forEach((btn) => {
      btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice || 'auto'));
    });
  }

  /* 2. Decoración navideña (on/off persistente) */
  function initFestiveToggle() {
    const btn = document.getElementById('festive-toggle');
    if (!btn) return;

    function applyFestive(state) {
      const enabled = state !== 'off';
      document.documentElement.setAttribute('data-festive', enabled ? 'on' : 'off');
      btn.setAttribute('aria-pressed', String(enabled));
      try {
        window.michiPrivacy?.save(STORAGE_FESTIVE, enabled ? 'on' : 'off');
      } catch (_) {}
    }

    let initial = 'on';
    try {
      const saved = window.michiPrivacy?.read(STORAGE_FESTIVE);
      if (saved === 'off' || saved === 'on') initial = saved;
    } catch (_) {}

    applyFestive(initial);

    btn.addEventListener('click', () => {
      const currentlyOn = document.documentElement.getAttribute('data-festive') !== 'off';
      applyFestive(currentlyOn ? 'off' : 'on');
    });
  }

  /* 3. Movimiento de la página y controles de la cinta */
  function initMotionControls() {
    const motionBtn = document.getElementById('motion-toggle');
    const marqueeSection = document.querySelector('.marquee-section');
    const marqueeBtn = document.getElementById('marquee-toggle');
    const track = document.getElementById('feature-ticker');

    if (new URLSearchParams(location.search).get('motion') === 'on') root.dataset.motion = 'on';
    if (track) {
      const copies = Array.from(track.children, chip => {
        const copy = chip.cloneNode(true);
        copy.setAttribute('aria-hidden', 'true');
        copy.setAttribute('data-marquee-copy', '');
        return copy;
      });
      track.append(...copies);
    }

    function syncControls() {
      const enabled = canAnimate();
      root.toggleAttribute('data-motion-active', enabled);
      const action = enabled ? 'Pausar animaciones' : root.dataset.motion === 'paused' ? 'Reanudar animaciones' : 'Activar animaciones';
      if (motionBtn) {
        const label = motionBtn.querySelector('.pill-label');
        if (label) label.textContent = action;
        motionBtn.setAttribute('aria-label', action);
        motionBtn.title = action;
        swapUseIcon(motionBtn, enabled ? '#i-pause' : '#i-play');
      }
      if (marqueeBtn && marqueeSection) {
        const paused = marqueeSection.hasAttribute('data-marquee-paused');
        marqueeBtn.querySelector('span').textContent = enabled ? (paused ? 'Reanudar cinta' : 'Pausar cinta') : action;
        swapUseIcon(marqueeBtn, enabled && !paused ? '#i-pause' : '#i-play');
        marqueeBtn.hidden = !track;
      }
    }

    function resumeMotion() {
      if (reducedMotion.matches) root.dataset.motion = 'on';
      else delete root.dataset.motion;
    }

    motionBtn?.addEventListener('click', () => {
      if (canAnimate()) root.dataset.motion = 'paused';
      else resumeMotion();
      syncControls();
    });
    marqueeBtn?.addEventListener('click', () => {
      if (!marqueeSection) return;
      if (canAnimate()) marqueeSection.toggleAttribute('data-marquee-paused');
      else {
        marqueeSection.removeAttribute('data-marquee-paused');
        resumeMotion();
      }
      syncControls();
    });
    reducedMotion.addEventListener('change', syncControls);
    syncControls();
  }

  /* 4. Cápsula interactiva del Hero (<button aria-expanded>) */
  function initHeroIsland() {
    const island = document.getElementById('hero-mini-island');
    if (!island) return;
    island.addEventListener('click', () => {
      const expanded = island.getAttribute('aria-expanded') === 'true';
      island.setAttribute('aria-expanded', String(!expanded));
    });
  }

  /* 5. Helper accesible de pestañas con teclado */
  function wireTablist(tablistSelector, onActivate) {
    const tablist = document.querySelector(tablistSelector);
    if (!tablist) return;
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    if (!tabs.length) return;

    function selectIndex(idx, moveFocus = false) {
      const normalized = (idx + tabs.length) % tabs.length;
      tabs.forEach((tab, i) => {
        const selected = i === normalized;
        tab.setAttribute('aria-selected', String(selected));
        tab.setAttribute('tabindex', selected ? '0' : '-1');
        const panelId = tab.getAttribute('aria-controls');
        if (panelId) {
          const panel = document.getElementById(panelId);
          if (panel) {
            panel.hidden = !selected;
            panel.classList.toggle('is-active', selected);
          }
        }
      });
      if (moveFocus) tabs[normalized].focus();
      if (typeof onActivate === 'function') onActivate(normalized, tabs[normalized]);
    }

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => selectIndex(idx, false));
      tab.addEventListener('keydown', (e) => {
        const vertical = tablist.getAttribute('aria-orientation') === 'vertical';
        if (e.key === (vertical ? 'ArrowDown' : 'ArrowRight')) {
          e.preventDefault();
          selectIndex(idx + 1, true);
        } else if (e.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) {
          e.preventDefault();
          selectIndex(idx - 1, true);
        } else if (e.key === 'Home') {
          e.preventDefault();
          selectIndex(0, true);
        } else if (e.key === 'End') {
          e.preventDefault();
          selectIndex(tabs.length - 1, true);
        }
      });
    });

    return selectIndex;
  }

  function initHeroDemo() {
    const demo = document.getElementById('focus-demo');
    const pane = document.getElementById('preview-focus');
    const timeEl = document.getElementById('focus-demo-time');
    const statusEl = document.getElementById('focus-demo-status');
    const ring = document.getElementById('focus-demo-ring');
    const toggle = document.getElementById('focus-demo-toggle');
    const toggleLabel = toggle.querySelector('span');
    const resetBtn = document.getElementById('focus-demo-reset');
    const plans = [...demo.querySelectorAll('[data-demo-focus]')];
    const minute = 60000;
    let selected = plans.find(button => button.getAttribute('aria-pressed') === 'true');
    let phase = 'focus';
    let status = 'idle';
    let duration = Number(selected.dataset.demoFocus) * minute;
    let remaining = duration;
    let endsAt = 0;
    let timer = null;
    let onScreen = !('IntersectionObserver' in window);

    function paint() {
      const seconds = Math.ceil(remaining / 1000);
      const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
      const running = status === 'running';
      const locked = running || status === 'paused';
      const message = status === 'finished' ? 'Sesión completada'
        : status === 'paused' ? (phase === 'break' ? 'Descanso en pausa' : 'En pausa')
        : running ? (phase === 'break' ? 'Descanso' : 'Enfoque en curso') : 'Listo para enfocar';
      if (timeEl.textContent !== time) timeEl.textContent = time;
      if (statusEl.textContent !== message) statusEl.textContent = message;
      ring.style.strokeDashoffset = String(100 * remaining / duration);
      if (demo.dataset.phase !== phase) demo.dataset.phase = phase;
      if (demo.dataset.status === status) return;
      demo.dataset.status = status;
      toggleLabel.textContent = running ? 'Pausar' : status === 'paused' ? 'Continuar' : 'Iniciar';
      swapUseIcon(toggle, running ? '#i-pause' : '#i-play');
      resetBtn.disabled = status === 'idle';
      plans.forEach(button => { button.disabled = locked; });
    }

    function sync() {
      clearTimeout(timer);
      timer = null;
      if (status === 'running') {
        const now = Date.now();
        if (phase === 'focus' && now >= endsAt) {
          phase = 'break';
          duration = Number(selected.dataset.demoBreak) * minute;
          endsAt += duration;
        }
        remaining = Math.max(0, endsAt - now);
        if (!remaining) status = 'finished';
      }
      paint();
      if (status === 'running' && onScreen && !document.hidden && !pane.hidden) {
        timer = setTimeout(sync, (remaining % 1000 || 1000) + 16);
      }
    }

    function reset() {
      status = 'idle';
      phase = 'focus';
      duration = Number(selected.dataset.demoFocus) * minute;
      remaining = duration;
      sync();
    }

    const activatePreview = wireTablist('.hero-preview-tabs', sync);
    document.getElementById('try-focus').addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      activatePreview(1);
      document.getElementById('preview-focus-tab').focus({ preventScroll: true });
      pane.closest('.hero-stage-peek').scrollIntoView({ block: 'nearest', behavior: canAnimate() ? 'smooth' : 'instant' });
    });
    plans.forEach(button => button.addEventListener('click', () => {
      if (button.disabled || button === selected) return;
      selected.setAttribute('aria-pressed', 'false');
      selected = button;
      selected.setAttribute('aria-pressed', 'true');
      reset();
    }));
    toggle.addEventListener('click', () => {
      sync();
      if (status === 'running') status = 'paused';
      else {
        if (status === 'finished') reset();
        status = 'running';
        endsAt = Date.now() + remaining;
      }
      sync();
    });
    resetBtn.addEventListener('click', reset);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pageshow', sync);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; sync(); });
      observer.observe(demo);
    }
  }

  function initPremiumShowcase() {
    const showcase = document.getElementById('premium-showcase');
    if (!showcase) return;
    const tabs = showcase.querySelector('.premium-tabs');
    const horizontal = window.matchMedia('(max-width: 740px)');
    const syncOrientation = () => tabs.setAttribute('aria-orientation', horizontal.matches ? 'horizontal' : 'vertical');
    syncOrientation();
    horizontal.addEventListener('change', syncOrientation);
    wireTablist('.premium-tabs', (_index, tab) => { showcase.dataset.feature = tab.dataset.feature; });
  }

  function initAmbientMotion() {
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(entries => {
        for (const entry of entries) entry.target.toggleAttribute('data-ambient-paused', !entry.isIntersecting);
      });
      document.querySelectorAll('.hero-section, .marquee-section, .premium-section, .descent-section, .mascot-section, .pricing-section')
        .forEach(section => observer.observe(section));
    }
    const sync = () => document.documentElement.toggleAttribute('data-page-hidden', document.hidden);
    document.addEventListener('visibilitychange', sync);
    sync();
  }

  /* 6. Sección estrella: Isla que desciende y sub-selector de Control de PC */
  function initDescentStage() {
    const layout = document.querySelector('.descent-layout');
    const hudLabel = document.getElementById('hud-stage-label');
    const chapters = [...document.querySelectorAll('.chapter-card[data-chapter]')];
    const jumpBtns = [...document.querySelectorAll('[data-jump-stage]')];
    if (!layout) return;

    let currentStage = 0;

    function setStage(idx) {
      const next = Math.max(0, Math.min(5, Number(idx) || 0));
      currentStage = next;
      layout.setAttribute('data-stage', String(next));
      if (hudLabel) hudLabel.textContent = STAGE_LABELS[next] || '';

      chapters.forEach((card) => {
        card.classList.toggle('is-active', Number(card.dataset.chapter) === next);
      });

      const tabs = [...document.querySelectorAll('.stage-tablist [role="tab"]')];
      tabs.forEach((tab, i) => {
        const selected = i === next;
        tab.setAttribute('aria-selected', String(selected));
        tab.setAttribute('tabindex', selected ? '0' : '-1');
        const panelId = tab.getAttribute('aria-controls');
        const panel = panelId ? document.getElementById(panelId) : null;
        if (panel) {
          panel.hidden = !selected;
          panel.classList.toggle('is-active', selected);
        }
      });
    }

    wireTablist('.stage-tablist', (idx) => setStage(idx));

    jumpBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = Number(btn.dataset.jumpStage);
        setStage(target);
        const bezel = document.querySelector('.monitor-bezel');
        if (bezel && window.innerWidth <= 860) {
          bezel.scrollIntoView({ behavior: canAnimate() ? 'smooth' : 'instant', block: 'nearest' });
        }
      });
    });

    /* Sub-selector dentro del módulo 04: Control PC en vivo / Interruptor / Dictado */
    const pcBtns = [...document.querySelectorAll('.pc-sub-btn[data-pc-view]')];
    const pcFrames = [...document.querySelectorAll('.rig-pc-frame[data-pc-panel]')];
    pcBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.pcView;
        pcBtns.forEach((b) => {
          const active = b.dataset.pcView === view;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        pcFrames.forEach((frame) => {
          frame.hidden = frame.dataset.pcPanel !== view;
        });
      });
    });

    /* Sincroniza capítulo activo al hacer scroll */
    if ('IntersectionObserver' in window && chapters.length) {
      const obs = new IntersectionObserver(
        (entries) => {
          let best = null;
          for (const entry of entries) {
            if (entry.isIntersecting) {
              if (!best || entry.intersectionRatio > best.intersectionRatio) best = entry;
            }
          }
          if (best) {
            const next = Number(best.target.dataset.chapter);
            if (!Number.isNaN(next) && next !== currentStage) setStage(next);
          }
        },
        { rootMargin: '-30% 0px -48% 0px', threshold: [0.25, 0.55] }
      );
      chapters.forEach((c) => obs.observe(c));
    }
  }

  /* 7. Gatito interactivo (poses navideñas/clásicas + escenas DJ reales de la isla) */
  function initMascotShowcase() {
    const grid = document.getElementById('mascot-cards');
    const liveStatus = document.getElementById('mascot-live-status');
    const stageSvgs = [...document.querySelectorAll('.mascot-svg-stage')];
    const cards = [...document.querySelectorAll('.mascot-state-card')];
    const costumeBtns = [...document.querySelectorAll('.costume-btn[data-costume-choice]')];
    if (!grid) return;

    function messageFor(card, costume) {
      if (costume === 'headphones') return card.dataset.msgHeadphones || '';
      if (costume === 'none') return card.dataset.msgNone || '';
      return card.dataset.msgChristmas || '';
    }

    function syncStatus() {
      const costume = grid.getAttribute('data-costume') || 'christmas';
      const isDj = costume === 'headphones';
      const selected = cards.find((c) => c.classList.contains('is-selected')) || cards[0];

      stageSvgs.forEach((svg) => {
        svg.setAttribute('viewBox', isDj ? '1.5 -1.5 27 24.5' : '4 -1.5 26 21.5');
      });

      cards.forEach((card) => {
        const titleEl = card.querySelector('.mascot-title');
        const descEl = card.querySelector('.mascot-desc');
        const subEl = card.querySelector('.mascot-sub');
        if (titleEl) {
          titleEl.textContent = isDj
            ? card.dataset.titleDj || titleEl.textContent
            : card.dataset.titleDefault || titleEl.textContent;
        }
        if (descEl) {
          descEl.textContent = isDj
            ? card.dataset.descDj || descEl.textContent
            : card.dataset.descDefault || descEl.textContent;
        }
        if (subEl) {
          subEl.textContent = isDj
            ? card.dataset.subDj || subEl.textContent
            : card.dataset.subDefault || subEl.textContent;
        }
      });

      if (liveStatus && selected) {
        const title = selected.querySelector('.mascot-title')?.textContent || 'Gatito';
        const msg = messageFor(selected, costume);
        liveStatus.replaceChildren();
        liveStatus.append('Estado seleccionado: ');
        const strong = document.createElement('strong');
        strong.textContent = title;
        liveStatus.append(strong, ` — «${msg}»`);
      }
    }

    cards.forEach((card) => {
      card.addEventListener('click', () => {
        cards.forEach((c) => c.classList.toggle('is-selected', c === card));
        syncStatus();
      });
    });

    costumeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const costume = btn.dataset.costumeChoice || 'christmas';
        grid.setAttribute('data-costume', costume);
        costumeBtns.forEach((b) => {
          const selected = b.dataset.costumeChoice === costume;
          b.classList.toggle('is-selected', selected);
          b.setAttribute('aria-pressed', String(selected));
        });
        syncStatus();
      });
    });

    syncStatus();
  }

  /* 8. Acabados & Setup Tablists + Copiado de comandos */
  function initTabsAndCopy() {
    wireTablist('.finishes-tabs');
    wireTablist('.setup-tablist');

    const copyFeedback = document.getElementById('copy-feedback');
    const copyBtns = [...document.querySelectorAll('.copy-btn[data-copy-target]')];

    copyBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = document.getElementById(btn.dataset.copyTarget);
        const text = target ? target.textContent.trim() : '';
        if (!text) return;

        let ok = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          try {
            await navigator.clipboard.writeText(text);
            ok = true;
          } catch (_) {}
        }
        if (!ok) {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try {
            ok = document.execCommand('copy');
          } catch (_) {}
          ta.remove();
        }

        const span = btn.querySelector('span');
        const original = span ? span.textContent : '';
        if (span) span.textContent = ok ? '¡Copiado!' : 'Error al copiar';
        if (copyFeedback) {
          copyFeedback.textContent = ok
            ? 'Comandos copiados al portapapeles. Pégalos en tu PowerShell.'
            : 'No se pudo copiar automáticamente; selecciona el bloque manual.';
        }
        setTimeout(() => {
          if (span) span.textContent = original;
        }, 2200);
      });
    });
  }

  /* Revelado de la isla: el desplazamiento la abre de píldora a panel */
  function initLaunchReveal() {
    const section = document.getElementById('revelar');
    const track = section?.querySelector('.launch-reveal-track');
    if (!section || !track) return;
    const roomy = window.matchMedia('(min-width: 701px)');
    let frame = 0;

    function update() {
      frame = 0;
      const live = canAnimate() && roomy.matches;
      section.toggleAttribute('data-live', live);
      if (!live) return;
      const rect = track.getBoundingClientRect();
      const span = rect.height - window.innerHeight;
      const progress = span > 0 ? Math.min(1, Math.max(0, -rect.top / span)) : 1;
      section.style.setProperty('--p', progress.toFixed(4));
    }

    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    roomy.addEventListener('change', schedule);
    new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ['data-motion-active'] });
    update();
  }

  function initSectionMotion() {
    const hero = document.getElementById('top');
    if (hero && !location.hash && window.scrollY <= 150 && canAnimate()) {
      hero.classList.add('is-intro-playing');
    }

    const settle = event => {
      if (event.animationName === 'section-arrive') event.target.classList.remove('is-revealing');
      if (event.animationName === 'hero-stage-arrive') hero?.classList.remove('is-intro-playing');
    };
    document.addEventListener('animationend', settle);
    document.addEventListener('animationcancel', settle);
    if (!('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        if (canAnimate()) target.classList.add('is-revealing');
      }
    }, { rootMargin: '0px 0px -4% 0px', threshold: 0.08 });
    document.querySelectorAll('main .section-head, .reveal-card, .release-card, .premium-header, .premium-showcase, .closing-card')
      .forEach(section => observer.observe(section));
  }

  initNavbar();
  initNavScroll();
  initTheme();
  initFestiveToggle();
  initMotionControls();
  initHeroIsland();
  initHeroDemo();
  initPremiumShowcase();
  initAmbientMotion();
  initDescentStage();
  initMascotShowcase();
  initTabsAndCopy();
  initLaunchReveal();
  initSectionMotion();
})();
