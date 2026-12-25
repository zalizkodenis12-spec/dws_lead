/**
 * DWS Lead — Product Cards Tab Controller
 * Mode 1 ("Вакансії"): 1-to-1 clone of Tab 1 (Заявки) UI + live content-manager / product-cards feed.
 * Mode 2 ("Магазини"): 1-to-1 clone of Tab 5 (Скрапінг) UI + live Prom.ua / UA / Shopify store contact finder.
 */

(function () {
  'use strict';

  const PC_STORAGE_KEY = 'dws_pc_client_jobs_v1';

  const PC_PLATFORM_LABELS = {
    all: 'Платформи',
    rozetka: 'Rozetka',
    prom: 'Prom.ua',
    horoshop: 'Хорошоп',
    olx: 'OLX',
    opencart: 'OpenCart',
    shopify: 'Shopify',
    woocommerce: 'WooCommerce',
    amazon: 'Amazon',
    ebay: 'eBay',
    etsy: 'Etsy'
  };

  const PC_CLIENT_CATS = [
    { key: 'hot_stores', label: 'Гарячі магазини (TG / Viber / Тел)' },
    { key: 'catalog_growth', label: 'Магазини під розширення (Сайт / Email)' },
    { key: 'wholesale_b2b', label: 'Опт & Постачальники (Ретейнер)' },
    { key: 'global_agencies', label: 'Західні Shopify / Агенції' }
  ];

  const pcState = {
    mode: 'vacancies', // 'vacancies' | 'clients'
    loaded: false,
    loading: false,
    items: [],
    sources: [],
    updatedAt: null,
    market: 'all', // 'all' | 'ua' | 'global'
    jobType: 'all', // 'all' | 'permanent' | 'oneoff'
    platforms: new Set(), // multi-select Set of platform IDs (empty = all)
    sortBy: 'ai', // 'ai' | 'budget_desc' | 'newest'
    search: '',
    expandedAll: false,
    // Mode 2 (Магазини / Таблиці)
    jobs: [],
    openJobs: new Set(),
    openCats: new Set(),
    scraping: false,
    selectedSource: 'prom_ua',
    selectedLimit: 25,
    activeModalItem: null,
    activeModalIsClient: false,
    aiOfferGeneratedForId: null
  };

  function pcEsc(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(str ?? ''));
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pcSafeUrl(url) {
    if (typeof safeHttpUrl === 'function') return safeHttpUrl(url, '');
    const s = String(url || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  function pcToast(msg) {
    if (typeof showToast === 'function') showToast(msg);
  }

  function pcHaptic(kind = 'light') {
    if (typeof haptic === 'function') haptic(kind);
  }

  function pcOpenUrl(url) {
    const safe = pcSafeUrl(url);
    if (!safe) return;
    pcHaptic('light');
    try {
      if (window.Telegram?.WebApp?.openLink) {
        window.Telegram.WebApp.openLink(safe);
        return;
      }
    } catch {}
    window.open(safe, '_blank', 'noopener,noreferrer');
  }

  function loadPcJobsLocal() {
    try {
      const raw = localStorage.getItem(PC_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) pcState.jobs = parsed;
      }
    } catch {}
  }

  function savePcJobsLocal() {
    try {
      localStorage.setItem(PC_STORAGE_KEY, JSON.stringify(pcState.jobs));
    } catch {}
  }

  function formatDateShort(iso) {
    if (!iso) return 'Сьогодні';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Сьогодні';
    return d.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' }) + ', ' +
      d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  }

  function firstSentence(text = '') {
    if (typeof getFirstSentence === 'function') return getFirstSentence(text);
    const s = String(text || '').trim();
    if (s.length <= 160) return s;
    const m = s.match(/^[^.!?\n]+[.!?]/);
    if (m && m[0].length >= 30 && m[0].length <= 210) return m[0];
    return s.slice(0, 165).trim() + '…';
  }

  // -------------------------------------------------------------------------
  // MODE SWITCHER (Вакансії | Магазини)
  // -------------------------------------------------------------------------
  function setPcMode(mode) {
    pcState.mode = mode === 'clients' ? 'clients' : 'vacancies';
    pcHaptic('light');

    document.querySelectorAll('#pcModeToggle .pc-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.pcMode === pcState.mode);
    });

    const vacView = document.getElementById('pcVacanciesView');
    const cliView = document.getElementById('pcClientsView');
    if (vacView) vacView.style.display = pcState.mode === 'vacancies' ? '' : 'none';
    if (cliView) cliView.style.display = pcState.mode === 'clients' ? '' : 'none';

    updatePcHeaderCounter();
    if (pcState.mode === 'vacancies') renderPcVacancies();
    else renderPcClientJobs();
  }

  function updatePcHeaderCounter() {
    const numEl = document.getElementById('pcTotalNum');
    const lblEl = document.getElementById('pcTotalLabel');
    if (!numEl || !lblEl) return;
    if (pcState.mode === 'vacancies') {
      numEl.textContent = String(getFilteredPcJobs().length);
      lblEl.textContent = 'вакансій';
    } else {
      const totalStores = pcState.jobs.reduce((acc, j) => acc + (j.total || 0), 0);
      numEl.textContent = String(totalStores);
      lblEl.textContent = 'магазинів';
    }
  }

  // -------------------------------------------------------------------------
  // MODE 1: ВАКАНСІЇ (1-в-1 клон Заявок)
  // -------------------------------------------------------------------------
  function getFilteredPcJobs() {
    const q = (pcState.search || '').trim().toLowerCase();
    let list = (pcState.items || []).filter(item => {
      if (pcState.market !== 'all' && item.market !== pcState.market) return false;
      if (pcState.jobType !== 'all' && item.jobType !== pcState.jobType) return false;
      if (pcState.platforms.size > 0) {
        const itemPlats = item.platforms || [];
        let matched = false;
        for (const p of pcState.platforms) {
          if (itemPlats.includes(p)) { matched = true; break; }
        }
        if (!matched) return false;
      }
      if (q) {
        const hay = `${item.title} ${item.text} ${item.sourceName} ${item.authorName} ${(item.platforms || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list = list.slice();
    if (pcState.sortBy === 'budget_desc') {
      list.sort((a, b) => (b.budgetUah || 0) - (a.budgetUah || 0) || (b.initialRating || 0) - (a.initialRating || 0));
    } else if (pcState.sortBy === 'newest') {
      list.sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
    } else {
      list.sort((a, b) => (b.initialRating || 0) - (a.initialRating || 0));
    }
    return list;
  }

  function syncPcPlatformButtonsUI() {
    const allActive = pcState.platforms.size === 0;
    document.querySelectorAll('#pcPlatformModalList [data-pc-plat]').forEach(btn => {
      const p = btn.dataset.pcPlat;
      if (p === 'all') btn.classList.toggle('active', allActive);
      else btn.classList.toggle('active', pcState.platforms.has(p));
    });
  }

  function syncPcFilterButtonsUI() {
    document.querySelectorAll('#pcFilterMarketSeg [data-pc-market]').forEach(b => b.classList.toggle('active', b.dataset.pcMarket === pcState.market));
    document.querySelectorAll('#pcFilterTypeSeg [data-pc-type]').forEach(b => b.classList.toggle('active', b.dataset.pcType === pcState.jobType));
    document.querySelectorAll('#pcFilterSortSeg [data-pc-sort]').forEach(b => b.classList.toggle('active', b.dataset.pcSort === pcState.sortBy));
  }

  function renderPcActiveFilterChips() {
    const row = document.getElementById('pcActiveFiltersContainer');
    const platLbl = document.getElementById('pcActivePlatformLabel');
    if (platLbl) {
      if (pcState.platforms.size === 0) platLbl.textContent = 'Платформи';
      else if (pcState.platforms.size === 1) {
        const only = [...pcState.platforms][0];
        platLbl.textContent = PC_PLATFORM_LABELS[only] || only;
      } else {
        platLbl.textContent = `Платформи (${pcState.platforms.size})`;
      }
    }
    if (!row) return;

    const chips = [];
    for (const p of pcState.platforms) {
      chips.push(`<span class="active-chip">${pcEsc(PC_PLATFORM_LABELS[p] || p)} <button type="button" data-pc-clear="platform" data-pc-val="${pcEsc(p)}">×</button></span>`);
    }
    if (pcState.market !== 'all') {
      chips.push(`<span class="active-chip">${pcState.market === 'ua' ? 'Україна' : 'Захід'} <button type="button" data-pc-clear="market">×</button></span>`);
    }
    if (pcState.jobType !== 'all') {
      chips.push(`<span class="active-chip">${pcState.jobType === 'oneoff' ? 'Разові' : 'Постійна'} <button type="button" data-pc-clear="jobType">×</button></span>`);
    }
    if (pcState.sortBy !== 'ai') {
      chips.push(`<span class="active-chip">${pcState.sortBy === 'budget_desc' ? 'За бюджетом' : 'Спочатку нові'} <button type="button" data-pc-clear="sortBy">×</button></span>`);
    }

    if (chips.length) {
      row.innerHTML = chips.join('');
      row.style.display = 'flex';
    } else {
      row.innerHTML = '';
      row.style.display = 'none';
    }
  }

  function renderPcVacancies() {
    const listEl = document.getElementById('pcLeadsList');
    if (!listEl) return;

    renderPcActiveFilterChips();
    updatePcHeaderCounter();

    if (pcState.loading && !pcState.items.length) {
      listEl.innerHTML = [1, 2, 3].map(() => `
        <div class="lead-card">
          <div class="skeleton skeleton-text" style="width:72%;height:16px;margin-bottom:10px;"></div>
          <div class="skeleton skeleton-text" style="width:95%;"></div>
          <div class="skeleton skeleton-text" style="width:65%;"></div>
        </div>`).join('');
      return;
    }

    const filtered = getFilteredPcJobs();
    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="empty-state" style="text-align:center; padding: 40px 20px; color: var(--muted);">
          <p style="font-weight:600; font-size:1.02rem; color: var(--text);">Вакансії за обраними фільтрами відсутні</p>
          <p style="font-size:0.84rem; margin-top:6px;">Спробуйте скинути фільтри або натисніть кнопку оновлення зверху</p>
        </div>`;
      return;
    }

    const crmSet = new Set((window.state?.crm || []).map(c => c.leadId));

    // Exact 1-to-1 clone of renderLeads() card markup from Заявки
    listEl.innerHTML = filtered.map(item => {
      const inCrm = crmSet.has('pc-' + item.id);
      const authorUser = item.contacts?.telegram || item.sourceName || '@source';
      const authorInitial = (item.authorName || item.sourceName || 'К').replace('@', '').charAt(0).toUpperCase();
      const subline = `${formatDateShort(item.createdAt)} , ${authorUser}`;
      const displayText = pcState.expandedAll ? item.text : firstSentence(item.text);
      const cleanCountry = item.market === 'global' ? 'Захід' : 'Україна';

      return `
        <div class="lead-card" data-pc-id="${pcEsc(item.id)}">
          <div class="lead-card-header">
            <div class="lead-author-avatar">${pcEsc(authorInitial)}</div>
            <div class="lead-card-header-middle">
              <div class="lead-card-title">${pcEsc(item.title)}</div>
              <div class="lead-card-subline">${pcEsc(subline)}</div>
            </div>
            <button type="button" class="ai-rating-square-btn" data-pc-act="ai-offer" data-pc-id="${pcEsc(item.id)}" title="AI оцінка: ${item.initialRating || 75}/100">
              AI<br>оцінка
            </button>
          </div>

          <div class="lead-text" data-pc-act="toggle-text" data-pc-id="${pcEsc(item.id)}">${pcEsc(displayText)}</div>

          <div class="lead-tags-row">
            <span class="lead-tag budget">Бюджет: ${pcEsc(item.budgetLabel || 'Договірний')}</span>
            <span class="lead-tag country">${pcEsc(cleanCountry)}</span>
          </div>

          <div class="lead-actions-row">
            <button type="button" class="btn btn--fill btn--block btn--take-crm ${inCrm ? 'btn--out' : ''}" data-pc-act="ai-offer" data-pc-id="${pcEsc(item.id)}">
              ${inCrm ? 'В РОБОТІ ✓' : 'ВЗЯТИ В РОБОТУ'}
            </button>
          </div>
        </div>`;
    }).join('');
  }

  async function fetchPcJobs(force = false) {
    if (pcState.loading) return;
    pcState.loading = true;
    const btn = document.getElementById('pcRefreshJobsBtn');
    if (btn) btn.classList.add('loading');
    renderPcVacancies();

    try {
      const res = await fetch('/api/product-cards' + (force ? '?force=1' : ''));
      const json = await res.json();
      if (json && json.ok) {
        pcState.items = Array.isArray(json.items) ? json.items : [];
        pcState.sources = Array.isArray(json.sources) ? json.sources : [];
        pcState.updatedAt = json.updatedAt || new Date().toISOString();
        pcState.loaded = true;
        if (force) pcToast(`Оновлено: знайдено ${pcState.items.length} вакансій`);
      } else {
        pcToast(json?.error || 'Не вдалося завантажити вакансії');
      }
    } catch {
      pcToast('Помилка зʼєднання з /api/product-cards');
    } finally {
      pcState.loading = false;
      if (btn) btn.classList.remove('loading');
      renderPcVacancies();
    }
  }

  // -------------------------------------------------------------------------
  // MODE 2: МАГАЗИНИ (1-в-1 клон Скрапінгу + контакти куди написати)
  // -------------------------------------------------------------------------
  function renderPcClientJobs() {
    const container = document.getElementById('pcScrapeJobsList');
    if (!container) return;
    updatePcHeaderCounter();

    if (pcState.scraping) {
      container.innerHTML = `
        <div class="scrape-job" style="padding:18px;text-align:center;">
          <div style="font-weight:800;margin-bottom:6px;">Шукаю реальні магазини та витягую контакти...</div>
          <div style="font-size:0.8rem;color:var(--muted);">Збираємо телефони, Viber, Telegram, Email та Instagram. Зачекайте 5–10 сек.</div>
        </div>` + container.innerHTML;
      return;
    }

    if (!pcState.jobs.length) {
      container.innerHTML = `
        <div class="scrape-empty">
          Поки немає збережених пошуків. Натисніть «Prom.ua / Укр.» або «Опт / Захід» вище, щоб зібрати таблицю магазинів із контактами (телефон, Telegram, Viber, Email).
        </div>`;
      return;
    }

    container.innerHTML = pcState.jobs.map(job => {
      const isOpen = pcState.openJobs.has(job.id);
      const sourceLabelMap = {
        prom_ua: 'Prom.ua',
        wholesale_ua: 'Опт / Постачальники',
        ua_stores: 'Укр. магазини',
        shopify_global: 'Shopify / Захід'
      };
      const srcLabel = sourceLabelMap[job.source] || job.source;

      let bodyHtml = '';
      if (isOpen) {
        const catsHtml = PC_CLIENT_CATS.map(cat => {
          const rows = (job.groups && job.groups[cat.key]) || [];
          if (!rows.length) return '';
          const catKey = `${job.id}:${cat.key}`;
          const catOpen = pcState.openCats.has(catKey);

          const tableRowsHtml = catOpen ? `
            <div class="scrape-table-wrap">
              <table class="scrape-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>МАГАЗИН</th>
                    <th>КОНТАКТИ (КУДИ НАПИСАТИ)</th>
                    <th>ПЛАТФОРМА</th>
                    <th>РЕГІОН</th>
                    <th>ДІЇ</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.map((st, idx) => {
                    const contactBtns = [];
                    if (st.telegram) {
                      const tgHandle = st.telegram.replace(/^@/, '');
                      contactBtns.push(`<a class="pc-contact-pill pc-contact-pill--tg" href="https://t.me/${pcEsc(tgHandle)}" target="_blank" rel="noopener">TG ${pcEsc(st.telegram)}</a>`);
                    }
                    if (st.viber) {
                      const cleanV = st.viber.replace(/[^\d]/g, '');
                      contactBtns.push(`<a class="pc-contact-pill pc-contact-pill--viber" href="viber.html?phone=${pcEsc(cleanV)}" target="_blank" rel="noopener">Viber</a>`);
                    }
                    if (st.phone) {
                      contactBtns.push(`<a class="pc-contact-pill pc-contact-pill--tel" href="tel:${pcEsc(st.phone)}">${pcEsc(st.phone)}</a>`);
                    }
                    if (st.email) {
                      contactBtns.push(`<a class="pc-contact-pill pc-contact-pill--mail" href="mailto:${pcEsc(st.email)}">${pcEsc(st.email)}</a>`);
                    }
                    if (st.instagram) {
                      const igH = st.instagram.replace(/^@/, '');
                      contactBtns.push(`<a class="pc-contact-pill" href="https://instagram.com/${pcEsc(igH)}" target="_blank" rel="noopener">IG ${pcEsc(st.instagram)}</a>`);
                    }
                    if (!contactBtns.length && st.website) {
                      contactBtns.push(`<a class="pc-contact-pill" href="${pcSafeUrl(st.website)}" target="_blank" rel="noopener">Сайт ↗</a>`);
                    }

                    return `
                      <tr>
                        <td>${idx + 1}</td>
                        <td>
                          <strong><a href="${pcSafeUrl(st.website)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none;">${pcEsc(st.name)} ↗</a></strong>
                          ${st.productHint ? `<div style="font-size:0.7rem;color:var(--muted);">${pcEsc(st.productHint)}</div>` : ''}
                        </td>
                        <td><div class="pc-contact-pills">${contactBtns.join('')}</div></td>
                        <td style="font-weight:700;font-size:0.74rem;color:var(--accent);">${pcEsc(st.platform)}</td>
                        <td style="font-size:0.75rem;">${pcEsc(st.region || '—')}</td>
                        <td>
                          <div style="display:flex;gap:5px;flex-wrap:nowrap;">
                            <button type="button" class="btn btn--fill" data-pc-client-act="ai-offer" data-job-id="${pcEsc(job.id)}" data-item-id="${pcEsc(st.id)}" style="padding:5px 8px;font-size:0.7rem;font-weight:800;">AI-лист</button>
                            <button type="button" class="btn btn--out" data-pc-client-act="crm" data-job-id="${pcEsc(job.id)}" data-item-id="${pcEsc(st.id)}" style="padding:5px 8px;font-size:0.7rem;font-weight:800;">+ CRM</button>
                          </div>
                        </td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>` : '';

          return `
            <div class="scrape-cat">
              <button type="button" class="scrape-cat-head" data-pc-toggle-cat="${pcEsc(catKey)}">
                <span>${cat.label}</span>
                <span class="scrape-cat-cnt">${rows.length}</span>
              </button>
              ${tableRowsHtml}
            </div>`;
        }).join('');

        bodyHtml = `
          <div class="scrape-job-body">
            ${catsHtml || '<div style="padding:12px;color:var(--muted);font-size:0.82rem;">Контакти не знайдено</div>'}
            <div class="scrape-job-actions" style="display:flex;gap:8px;padding:10px 12px;flex-wrap:wrap;">
              <button type="button" class="btn btn--out" data-pc-job-act="csv" data-job-id="${pcEsc(job.id)}" style="font-size:0.75rem;padding:8px 12px;">Експорт CSV</button>
              <button type="button" class="btn btn--out" data-pc-job-act="delete" data-job-id="${pcEsc(job.id)}" style="font-size:0.75rem;padding:8px 12px;color:#EF4444;border-color:rgba(239,68,68,0.35);">Видалити</button>
            </div>
          </div>`;
      }

      return `
        <div class="scrape-job ${isOpen ? 'open' : ''}">
          <button type="button" class="scrape-job-head" data-pc-toggle-job="${pcEsc(job.id)}">
            <div>
              <div style="font-weight:800;font-size:0.9rem;">${pcEsc(job.niche)} · ${pcEsc(srcLabel)}</div>
              <div style="font-size:0.74rem;color:var(--muted);">${pcEsc(job.region)} · ${pcEsc(formatDateShort(job.createdAt))}</div>
            </div>
            <span class="scrape-job-count">${job.total || 0}</span>
          </button>
          ${bodyHtml}
        </div>`;
    }).join('');
  }

  async function runPcClientSearch() {
    if (pcState.scraping) return;
    const niche = (document.getElementById('pcScrapeNicheInput')?.value || '').trim();
    const rawRegion = (document.getElementById('pcScrapeRegionInput')?.value || '').trim();
    if (!niche) {
      pcToast('Введіть нішу товарів');
      return;
    }
    const region = rawRegion || (pcState.selectedSource === 'shopify_global' ? 'USA' : 'Україна');

    if (typeof closeModal === 'function') closeModal('modalPcScrape');
    pcState.scraping = true;
    renderPcClientJobs();

    try {
      const res = await fetch('/api/product-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search-clients',
          source: pcState.selectedSource,
          niche,
          region,
          limit: pcState.selectedLimit
        })
      });
      const json = await res.json();
      if (json && json.ok) {
        const job = {
          id: 'pcjob-' + Date.now(),
          source: json.source,
          niche: json.niche,
          region: json.region,
          total: json.total || 0,
          groups: json.groups || {},
          items: json.items || [],
          createdAt: new Date().toISOString()
        };
        pcState.jobs.unshift(job);
        pcState.openJobs.add(job.id);
        PC_CLIENT_CATS.forEach(c => {
          if ((job.groups[c.key] || []).length > 0) pcState.openCats.add(`${job.id}:${c.key}`);
        });
        savePcJobsLocal();
        pcHaptic('success');
        pcToast(`Знайдено ${job.total} магазинів із контактами`);
      } else {
        pcToast(json?.error || 'Помилка пошуку клієнтів');
      }
    } catch {
      pcToast('Помилка зʼєднання з сервером');
    } finally {
      pcState.scraping = false;
      renderPcClientJobs();
    }
  }

  function exportPcJobCsv(jobId) {
    const job = pcState.jobs.find(j => j.id === jobId);
    if (!job || !job.items?.length) return;
    const header = ['Назва', 'Платформа', 'Телефон', 'Telegram', 'Viber', 'Email', 'Instagram', 'Регіон', 'Сайт', 'Причина'];
    const escCsv = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const lines = [header.map(escCsv).join(',')];
    for (const s of job.items) {
      lines.push([s.name, s.platform, s.phone, s.telegram, s.viber, s.email, s.instagram, s.region, s.website, s.pain].map(escCsv).join(','));
    }
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const fileName = `dws-cards-${job.niche.replace(/[^a-zа-яіїє0-9]+/gi, '_')}.csv`;

    if (typeof triggerCsvDownload === 'function') {
      triggerCsvDownload(csvContent, fileName);
      pcToast('CSV-таблицю завантажено ✓');
    } else {
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      pcToast('CSV-таблицю завантажено ✓');
    }
  }

  // -------------------------------------------------------------------------
  // DETAIL / AI OFFER MODAL + CRM INTEGRATION
  // -------------------------------------------------------------------------
  function addPcItemToCrm(item, isClientStore) {
    if (!item || !window.state?.crm) return;
    const leadId = (isClientStore ? 'pcc-' : 'pc-') + item.id;
    if (window.state.crm.some(c => c.leadId === leadId)) {
      pcToast('Вже є у твоїй CRM ✓');
      return;
    }

    const name = isClientStore ? item.name : (item.authorName || item.title.slice(0, 45));
    const contact = isClientStore
      ? (item.telegram || item.phone || item.email || item.website)
      : (item.contacts?.telegram || item.contacts?.phone || item.contacts?.email || item.url);

    window.state.crm.unshift({
      id: 'crm-' + Date.now(),
      leadId,
      name,
      username: contact || '',
      avatarLetter: (name || 'К').charAt(0).toUpperCase(),
      status: 'in_progress',
      statusLabel: 'В процесі',
      service: 'product_cards',
      serviceLabel: 'Картки товарів',
      niche: isClientStore ? `${item.platform} · ${item.niche}` : item.title,
      budget: Number(item.budgetUah || 0),
      currency: item.market === 'global' ? '$' : '₴',
      source: isClientStore ? 'pc_client_table' : ('pc_' + (item.sourceType || 'jobs')),
      sourceLabel: isClientStore ? item.platform : item.sourceName,
      notes: isClientStore
        ? `Магазин: ${item.name}\nПлатформа: ${item.platform}\nТел: ${item.phone || '—'}\nTG: ${item.telegram || '—'}\nEmail: ${item.email || '—'}\nСайт: ${item.website}\n\n${item.pain}`
        : `${item.title}\n\nДжерело: ${item.sourceName}\nПосилання: ${item.url}\n\n${item.text}`,
      orders: []
    });

    try { localStorage.setItem('dws_crm', JSON.stringify(window.state.crm)); } catch {}
    if (typeof renderCrm === 'function') renderCrm();
    if (typeof syncAccountToServer === 'function') syncAccountToServer();
    pcHaptic('success');
    pcToast('Додано в CRM ✓');
    if (pcState.mode === 'vacancies') renderPcVacancies();
  }

  async function generatePcOfferInModal() {
    const item = pcState.activeModalItem;
    const isClientStore = pcState.activeModalIsClient;
    if (!item) return;

    const drawer = document.getElementById('pcOfferAiDrawer');
    const skel = document.getElementById('pcOfferSkeleton');
    const ta = document.getElementById('pcOfferTextarea');
    if (drawer) drawer.style.display = 'block';

    if (pcState.aiOfferGeneratedForId === item.id && ta && ta.value.trim()) {
      drawer?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    if (ta) { ta.value = ''; ta.style.display = 'none'; }
    if (skel) skel.style.display = 'block';
    drawer?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    try {
      const res = await fetch('/api/product-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ai-offer', item, isClientStore })
      });
      const json = await res.json();
      if (ta) {
        ta.value = json?.offer || 'Не вдалося згенерувати текст.';
        ta.style.display = 'block';
      }
      pcState.aiOfferGeneratedForId = item.id;
    } catch {
      if (ta) {
        ta.value = 'Помилка генерації. Спробуйте ще раз.';
        ta.style.display = 'block';
      }
    } finally {
      if (skel) skel.style.display = 'none';
    }
  }

  function openPcOfferModal(item, isClientStore) {
    pcState.activeModalItem = item;
    pcState.activeModalIsClient = isClientStore;
    pcState.aiOfferGeneratedForId = null;

    const titleEl = document.getElementById('pcOfferModalTitle');
    const metaEl = document.getElementById('pcOfferModalMeta');
    const aiSumEl = document.getElementById('pcOfferAiSummary');
    const fullTextEl = document.getElementById('pcOfferFullText');
    const drawer = document.getElementById('pcOfferAiDrawer');
    const ta = document.getElementById('pcOfferTextarea');
    const skel = document.getElementById('pcOfferSkeleton');

    if (isClientStore) {
      if (titleEl) titleEl.textContent = item.name || 'Магазин';
      if (metaEl) metaEl.textContent = `${item.platform || 'Магазин'} , ${item.region || 'Україна'}`;
      if (aiSumEl) aiSumEl.textContent = item.pain || 'Потенційний клієнт на наповнення карток товарів.';
      const lines = [
        item.phone ? `Телефон: ${item.phone}` : '',
        item.telegram ? `Telegram: ${item.telegram}` : '',
        item.viber ? `Viber: ${item.viber}` : '',
        item.email ? `Email: ${item.email}` : '',
        item.instagram ? `Instagram: ${item.instagram}` : '',
        item.website ? `Сайт: ${item.website}` : ''
      ].filter(Boolean);
      if (fullTextEl) fullTextEl.textContent = lines.join('\n') || item.website || 'Контакти на сайті';
    } else {
      const authorUser = item.contacts?.telegram || item.sourceName || '@source';
      if (titleEl) titleEl.textContent = item.title || 'Вакансія';
      if (metaEl) metaEl.textContent = `${formatDateShort(item.createdAt)} , ${authorUser}`;
      if (aiSumEl) aiSumEl.textContent = item.aiSummary || `Вакансія (${item.sourceName || 'джерело'}): наповнення та ведення карток товарів.`;
      if (fullTextEl) fullTextEl.textContent = item.text || item.title || '';
    }

    if (ta) { ta.value = ''; ta.style.display = 'none'; }
    if (skel) skel.style.display = 'none';
    if (drawer) drawer.style.display = 'none';

    if (typeof openModal === 'function') openModal('modalPcOffer');
    if (isClientStore) {
      generatePcOfferInModal();
    }
  }

  // -------------------------------------------------------------------------
  // SETUP & EVENT LISTENERS
  // -------------------------------------------------------------------------
  function openProductCardsTab() {
    if (pcState.mode === 'vacancies') {
      if (!pcState.loaded && !pcState.loading) fetchPcJobs(false);
      else renderPcVacancies();
    } else {
      renderPcClientJobs();
    }
  }

  window.openProductCardsTab = openProductCardsTab;

  function initProductCardsModule() {
    loadPcJobsLocal();

    // Slim mode switcher (Вакансії | Магазини)
    document.getElementById('pcModeToggle')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.pc-mode-btn');
      if (!btn) return;
      setPcMode(btn.dataset.pcMode);
    });

    // Open Platforms / Filters modals
    document.getElementById('pcOpenPlatformsBtn')?.addEventListener('click', () => {
      pcHaptic('light');
      if (typeof openModal === 'function') openModal('modalPcPlatforms');
    });
    document.getElementById('pcOpenFiltersBtn')?.addEventListener('click', () => {
      pcHaptic('light');
      if (typeof openModal === 'function') openModal('modalPcFilters');
    });

    // Platforms modal multi-select (full-width rows, blue active with white text)
    document.getElementById('pcPlatformModalList')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pc-plat]');
      if (!btn) return;
      const plat = btn.dataset.pcPlat || 'all';
      if (plat === 'all') {
        pcState.platforms.clear();
      } else {
        if (pcState.platforms.has(plat)) pcState.platforms.delete(plat);
        else pcState.platforms.add(plat);
      }
      pcHaptic('light');
      syncPcPlatformButtonsUI();
      renderPcVacancies();
    });

    // Filters modal full-width checkbox rows
    document.getElementById('pcFilterMarketSeg')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pc-market]');
      if (!b) return;
      pcState.market = b.dataset.pcMarket;
      pcHaptic('light');
      syncPcFilterButtonsUI();
    });
    document.getElementById('pcFilterTypeSeg')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pc-type]');
      if (!b) return;
      pcState.jobType = b.dataset.pcType;
      pcHaptic('light');
      syncPcFilterButtonsUI();
    });
    document.getElementById('pcFilterSortSeg')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pc-sort]');
      if (!b) return;
      pcState.sortBy = b.dataset.pcSort;
      pcHaptic('light');
      syncPcFilterButtonsUI();
    });
    document.getElementById('pcApplyFiltersBtn')?.addEventListener('click', () => {
      pcHaptic('light');
      if (typeof closeModal === 'function') closeModal('modalPcFilters');
      renderPcVacancies();
    });
    document.getElementById('pcResetFiltersBtn')?.addEventListener('click', () => {
      pcState.market = 'all';
      pcState.jobType = 'all';
      pcState.sortBy = 'ai';
      pcState.platforms.clear();
      syncPcFilterButtonsUI();
      syncPcPlatformButtonsUI();
      pcHaptic('light');
      if (typeof closeModal === 'function') closeModal('modalPcFilters');
      renderPcVacancies();
    });

    // Clear individual active filter chips
    document.getElementById('pcActiveFiltersContainer')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pc-clear]');
      if (!btn) return;
      const key = btn.dataset.pcClear;
      if (key === 'platform') {
        const val = btn.dataset.pcVal;
        if (val) pcState.platforms.delete(val);
        else pcState.platforms.clear();
        syncPcPlatformButtonsUI();
      } else if (key === 'market') {
        pcState.market = 'all';
        syncPcFilterButtonsUI();
      } else if (key === 'jobType') {
        pcState.jobType = 'all';
        syncPcFilterButtonsUI();
      } else if (key === 'sortBy') {
        pcState.sortBy = 'ai';
        syncPcFilterButtonsUI();
      }
      renderPcVacancies();
    });

    // Refresh & Expand buttons
    document.getElementById('pcRefreshJobsBtn')?.addEventListener('click', () => {
      pcHaptic('medium');
      fetchPcJobs(true);
    });
    document.getElementById('pcToggleExpandBtn')?.addEventListener('click', () => {
      pcState.expandedAll = !pcState.expandedAll;
      pcHaptic('light');
      renderPcVacancies();
    });

    // Search bar (live filter + Enter key + ПОШУК button)
    const searchInp = document.getElementById('pcSearchInput');
    searchInp?.addEventListener('input', (e) => {
      pcState.search = e.target.value || '';
      renderPcVacancies();
    });
    searchInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        pcState.search = searchInp.value || '';
        pcHaptic('light');
        if (!pcState.loaded) fetchPcJobs(true);
        else renderPcVacancies();
      }
    });
    document.getElementById('pcSearchBtn')?.addEventListener('click', () => {
      pcState.search = searchInp?.value || '';
      pcHaptic('light');
      if (!pcState.loaded) fetchPcJobs(true);
      else renderPcVacancies();
    });

    // Vacancy cards actions
    document.getElementById('pcLeadsList')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pc-act]');
      if (!btn) return;
      const item = pcState.items.find(x => x.id === btn.dataset.pcId);
      if (!item) return;
      const act = btn.dataset.pcAct;
      if (act === 'ai-offer') {
        openPcOfferModal(item, false);
      } else if (act === 'toggle-text') {
        if (btn.textContent.length < item.text.length) btn.textContent = item.text;
        else btn.textContent = firstSentence(item.text);
      }
    });

    // Mode 2 launch buttons
    document.querySelectorAll('[data-pc-scrape-source]').forEach(btn => {
      btn.addEventListener('click', () => {
        pcState.selectedSource = btn.dataset.pcScrapeSource || 'prom_ua';
        document.querySelectorAll('#pcScrapeSourceSeg .pc-src-btn').forEach(b => b.classList.toggle('active', b.dataset.val === pcState.selectedSource));
        if (typeof openModal === 'function') openModal('modalPcScrape');
      });
    });

    // Scrape modal controls
    document.getElementById('pcScrapeSourceSeg')?.addEventListener('click', (e) => {
      const b = e.target.closest('.pc-src-btn');
      if (!b) return;
      pcState.selectedSource = b.dataset.val;
      document.querySelectorAll('#pcScrapeSourceSeg .pc-src-btn').forEach(x => x.classList.toggle('active', x === b));
    });
    document.getElementById('pcScrapeLimitSeg')?.addEventListener('click', (e) => {
      const b = e.target.closest('.pc-limit-btn');
      if (!b) return;
      pcState.selectedLimit = Number(b.dataset.val) || 25;
      pcHaptic('light');
      document.querySelectorAll('#pcScrapeLimitSeg .pc-limit-btn').forEach(x => x.classList.toggle('active', x === b));
    });
    document.getElementById('pcSubmitScrapeBtn')?.addEventListener('click', runPcClientSearch);

    // Client tables accordion & row actions
    document.getElementById('pcScrapeJobsList')?.addEventListener('click', (e) => {
      const toggleJob = e.target.closest('[data-pc-toggle-job]');
      if (toggleJob) {
        const jid = toggleJob.dataset.pcToggleJob;
        if (pcState.openJobs.has(jid)) pcState.openJobs.delete(jid);
        else pcState.openJobs.add(jid);
        renderPcClientJobs();
        return;
      }
      const toggleCat = e.target.closest('[data-pc-toggle-cat]');
      if (toggleCat) {
        const ck = toggleCat.dataset.pcToggleCat;
        if (pcState.openCats.has(ck)) pcState.openCats.delete(ck);
        else pcState.openCats.add(ck);
        renderPcClientJobs();
        return;
      }
      const jobAct = e.target.closest('[data-pc-job-act]');
      if (jobAct) {
        const jid = jobAct.dataset.jobId;
        if (jobAct.dataset.pcJobAct === 'csv') exportPcJobCsv(jid);
        else if (jobAct.dataset.pcJobAct === 'delete') {
          pcState.jobs = pcState.jobs.filter(j => j.id !== jid);
          savePcJobsLocal();
          renderPcClientJobs();
          pcToast('Пошук видалено');
        }
        return;
      }
      const cliAct = e.target.closest('[data-pc-client-act]');
      if (cliAct) {
        const job = pcState.jobs.find(j => j.id === cliAct.dataset.jobId);
        const st = job?.items?.find(x => x.id === cliAct.dataset.itemId);
        if (!st) return;
        if (cliAct.dataset.pcClientAct === 'ai-offer') openPcOfferModal(st, true);
        else if (cliAct.dataset.pcClientAct === 'crm') addPcItemToCrm(st, true);
      }
    });

    // Offer modal buttons (1-to-1 with Заявки modal)
    document.getElementById('pcOfferDirectBtn')?.addEventListener('click', () => {
      const item = pcState.activeModalItem;
      const isClient = pcState.activeModalIsClient;
      if (!item) return;
      addPcItemToCrm(item, isClient);
      const tg = isClient ? item.telegram : item.contacts?.telegram;
      const email = isClient ? item.email : item.contacts?.email;
      const phone = isClient ? item.phone : item.contacts?.phone;
      const url = isClient ? item.website : item.url;
      if (tg) pcOpenUrl(`https://t.me/${tg.replace(/^@/, '')}`);
      else if (url) pcOpenUrl(url);
      else if (email) window.location.href = `mailto:${email}`;
      else if (phone) window.location.href = `tel:${phone}`;
      else pcToast('Контакт додано в CRM ✓');
    });

    document.getElementById('pcOfferGenAiBtn')?.addEventListener('click', () => {
      pcHaptic('light');
      generatePcOfferInModal();
    });

    document.getElementById('pcOfferSourceBtn')?.addEventListener('click', () => {
      const item = pcState.activeModalItem;
      const url = pcState.activeModalIsClient ? item?.website : item?.url;
      if (url) pcOpenUrl(url);
      else pcToast('Посилання на джерело відсутнє');
    });

    document.getElementById('pcOfferCopyBtn')?.addEventListener('click', async () => {
      const text = document.getElementById('pcOfferTextarea')?.value || '';
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        pcHaptic('success');
        pcToast('Текст скопійовано ✓');
      } catch {
        pcToast('Скопіюйте текст вручну');
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProductCardsModule);
  } else {
    setTimeout(initProductCardsModule, 60);
  }
})();
