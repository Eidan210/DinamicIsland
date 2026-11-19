/* Michi Landing Interactive Controller (Navidad Beta v0.22.0) */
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

  const PLAN_META = {
    pro: {
      label: 'Michi Beta Pro',
      desc: 'Instalador 1-clic, auto-updates semanales y trajes completos de Navidad.',
      oncePrice: '10 €',
      onceCycle: 'Pago único Beta',
      monthlyPrice: '4 € / mes',
      monthlyCycle: 'Suscripción flexible',
      code: 'MICHI-BETA-NAVIDAD-2026',
    },
    team: {
      label: 'Michi Equipos (5 PCs)',
      desc: 'Hasta 5 activaciones en Windows 10/11, plantillas y soporte prioritario.',
      oncePrice: '25 €',
      onceCycle: 'Pago único · 5 PCs',
      monthlyPrice: '9 € / mes',
      monthlyCycle: 'Mensual · 5 equipos',
      code: 'MICHI-EQUIPOS-NAVIDAD-2026',
    },
  };

  const prefersReducedMotion = () =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function swapUseIcon(btn, iconId) {
    const useEl = btn && btn.querySelector('use');
    if (useEl) useEl.setAttribute('href', iconId);
  }

  /* 0. Navegación adaptativa de una fila + Popover nativo en anchos estrechos */
  function initNavbar() {
    if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
      import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
    }

    const header = document.getElementById('site-header');
    const shell = document.getElementById('nav-shell');
    const menu = document.getElementById('site-menu');
    if (!header || !shell || !menu) return;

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
        localStorage.setItem(STORAGE_THEME, choice);
      } catch (_) {}
    }

    let initial = 'auto';
    try {
      const saved = localStorage.getItem(STORAGE_THEME);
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
        localStorage.setItem(STORAGE_FESTIVE, enabled ? 'on' : 'off');
      } catch (_) {}
    }

    let initial = 'on';
    try {
      const saved = localStorage.getItem(STORAGE_FESTIVE);
      if (saved === 'off' || saved === 'on') initial = saved;
    } catch (_) {}

    applyFestive(initial);

    btn.addEventListener('click', () => {
      const currentlyOn = document.documentElement.getAttribute('data-festive') !== 'off';
      applyFestive(currentlyOn ? 'off' : 'on');
    });
  }

  /* 3. Pausa global de animaciones + cinta marquee (WCAG 2.2.2 sin aria-pressed redundante) */
  function initMotionControls() {
    const motionBtn = document.getElementById('motion-toggle');
    const marqueeSection = document.querySelector('.marquee-section');
    const marqueeBtn = document.getElementById('marquee-toggle');

    if (motionBtn) {
      motionBtn.addEventListener('click', () => {
        const paused = document.documentElement.getAttribute('data-motion') === 'paused';
        const nextPaused = !paused;
        if (nextPaused) {
          document.documentElement.setAttribute('data-motion', 'paused');
        } else {
          document.documentElement.removeAttribute('data-motion');
        }
        const label = motionBtn.querySelector('.pill-label');
        const nextText = nextPaused ? 'Reanudar animaciones' : 'Pausar animaciones';
        if (label) label.textContent = nextText;
        motionBtn.setAttribute('aria-label', nextText);
        swapUseIcon(motionBtn, nextPaused ? '#i-play' : '#i-pause');
      });
    }

    if (marqueeBtn && marqueeSection) {
      marqueeBtn.addEventListener('click', () => {
        const paused = marqueeSection.getAttribute('data-marquee-paused') === 'true';
        const nextPaused = !paused;
        marqueeSection.setAttribute('data-marquee-paused', String(nextPaused));
        const span = marqueeBtn.querySelector('span');
        if (span) span.textContent = nextPaused ? 'Reanudar cinta' : 'Pausar cinta';
        swapUseIcon(marqueeBtn, nextPaused ? '#i-play' : '#i-pause');
      });
    }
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
    if (!tablist) return [];
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    if (!tabs.length) return [];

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
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          selectIndex(idx + 1, true);
        } else if (e.key === 'ArrowLeft') {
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

    return tabs;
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
          bezel.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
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
        liveStatus.innerHTML = '';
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

  /* 9. Sección Pago Beta + Pasarela modal nativa (<dialog closedby="any">) */
  function initBetaCheckout() {
    const pricingGrid = document.getElementById('pricing-grid');
    const cycleInputs = [...document.querySelectorAll('input[name="billingCycle"]')];
    const proBtnText = document.querySelector('[data-plan="pro"] .cta-text');
    const teamBtn = document.querySelector('button[data-plan="team"]');
    const dialog = document.getElementById('beta-checkout-dialog');
    const openBtns = [...document.querySelectorAll('[data-open-checkout][data-plan]')];
    const closeBtns = [...document.querySelectorAll('[data-close-checkout]')];
    const form = document.getElementById('beta-checkout-form');
    const successBox = document.getElementById('checkout-success');
    const errBox = document.getElementById('checkout-error');

    let currentCycle = 'once';
    let currentPlan = 'pro';

    function applyBillingCycle(cycle) {
      currentCycle = cycle === 'monthly' ? 'monthly' : 'once';
      if (pricingGrid) pricingGrid.setAttribute('data-billing', currentCycle);

      document.querySelectorAll('[data-price-once], [data-note-once]').forEach((el) => {
        el.hidden = currentCycle !== 'once';
      });
      document.querySelectorAll('[data-price-monthly], [data-note-monthly]').forEach((el) => {
        el.hidden = currentCycle !== 'monthly';
      });

      if (proBtnText) {
        proBtnText.textContent =
          currentCycle === 'once' ? 'Adquirir Pase Beta · 10 €' : 'Adquirir Pase Beta · 4 €/mes';
      }
      if (teamBtn) {
        teamBtn.textContent =
          currentCycle === 'once' ? 'Elegir Plan Equipos · 25 €' : 'Elegir Plan Equipos · 9 €/mes';
      }
    }

    cycleInputs.forEach((input) => {
      input.addEventListener('change', () => {
        if (input.checked) applyBillingCycle(input.value);
      });
    });

    const initialChecked = cycleInputs.find((i) => i.checked);
    if (initialChecked) applyBillingCycle(initialChecked.value);

    function populateDialog(planKey) {
      currentPlan = PLAN_META[planKey] ? planKey : 'pro';
      const meta = PLAN_META[currentPlan];
      const priceText = currentCycle === 'monthly' ? meta.monthlyPrice : meta.oncePrice;
      const cycleText = currentCycle === 'monthly' ? meta.monthlyCycle : meta.onceCycle;

      const labelEl = document.getElementById('checkout-plan-label');
      const descEl = document.getElementById('checkout-plan-sub');
      const priceEl = document.getElementById('checkout-price-label');
      const cycleEl = document.getElementById('checkout-cycle-label');
      const submitEl = document.getElementById('checkout-submit-label');

      if (labelEl) labelEl.textContent = meta.label;
      if (descEl) descEl.textContent = meta.desc;
      if (priceEl) priceEl.textContent = priceText;
      if (cycleEl) cycleEl.textContent = cycleText;
      if (submitEl) submitEl.textContent = `Confirmar Pase Beta · ${priceText}`;
    }

    if (dialog) {
      openBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          populateDialog(btn.dataset.plan || 'pro');
          if (form) {
            form.hidden = false;
            form.reset();
          }
          if (successBox) successBox.hidden = true;
          if (errBox) {
            errBox.hidden = true;
            errBox.textContent = '';
          }
          if (typeof dialog.showModal === 'function') {
            dialog.showModal();
          } else {
            dialog.setAttribute('open', '');
          }
        });
      });

      closeBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          if (typeof dialog.close === 'function') dialog.close();
          else dialog.removeAttribute('open');
        });
      });

      /* Fallback de cierre al hacer clic fuera del cuadro si el navegador no soporta closedby="any" */
      if (!('closedBy' in HTMLDialogElement.prototype)) {
        let downOutside = false;
        const isOutside = (e) => {
          const r = dialog.getBoundingClientRect();
          return (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          );
        };
        dialog.addEventListener('pointerdown', (e) => {
          downOutside = e.target === dialog && isOutside(e);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (downOutside && e.target === dialog && isOutside(e) && dialog.open) {
            dialog.close();
          }
          downOutside = false;
        });
      }

      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const nameInput = document.getElementById('checkout-name');
          const emailInput = document.getElementById('checkout-email');
          const nameVal = (nameInput?.value || '').trim();

          if (!nameVal) {
            if (errBox) {
              errBox.textContent = 'Escribe tu nombre completo para generar la licencia de vista previa.';
              errBox.hidden = false;
            }
            nameInput?.focus();
            return;
          }
          if (!emailInput || !emailInput.value.trim() || !emailInput.checkValidity()) {
            if (errBox) {
              errBox.textContent = 'Introduce un correo electrónico válido.';
              errBox.hidden = false;
            }
            emailInput?.focus();
            return;
          }

          if (errBox) errBox.hidden = true;
          const meta = PLAN_META[currentPlan];
          const priceText = currentCycle === 'monthly' ? meta.monthlyPrice : meta.oncePrice;
          const copyEl = document.getElementById('checkout-success-copy');
          const codeEl = document.getElementById('checkout-license-code');

          if (copyEl) {
            copyEl.textContent = `Simulación completada para ${nameVal} (${meta.label} · ${priceText}). Código Beta de demostración:`;
          }
          if (codeEl) codeEl.textContent = meta.code;

          form.hidden = true;
          if (successBox) successBox.hidden = false;
        });
      }
    }
  }

  /* 10. Fallback progresivo de revelación si scroll-driven animations no está disponible */
  function initScrollRevealFallback() {
    if (prefersReducedMotion()) return;
    const supportsTimeline =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('(animation-timeline: view()) and (animation-range: entry)');
    if (supportsTimeline) return;

    document.documentElement.classList.add('scroll-fallback');
    const cards = [...document.querySelectorAll('.reveal-card')];
    if (!('IntersectionObserver' in window)) {
      cards.forEach((c) => c.classList.add('is-revealed'));
      return;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            obs.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
    );
    cards.forEach((c) => obs.observe(c));
  }

  initNavbar();
  initTheme();
  initFestiveToggle();
  initMotionControls();
  initHeroIsland();
  initDescentStage();
  initMascotShowcase();
  initTabsAndCopy();
  initBetaCheckout();
  initScrollRevealFallback();
})();
