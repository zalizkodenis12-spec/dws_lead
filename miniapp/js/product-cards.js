/**
 * DWS Lead — Product Cards Tab Controller (Вакансії / Замовлення ↔ Пошук клієнтів)
 * 1-to-1 DWS Lead visual & AI logic tailored specifically for Product Card Filling / Content Management.
 */

(function () {
  'use strict';

  const PC_STORAGE_KEY = 'dws_pc_client_jobs_v1';

  const PC_CLIENT_CATS = [
    { key: 'hot_stores', label: '🔥 Гарячі магазини (TG / Viber / Тел)' },
    { key: 'catalog_growth', label: '📦 Магазини під розширення (Сайт / Email)' },
    { key: 'wholesale_b2b', label: '🏭 Опт & Постачальники (Ретейнер)' },
    { key: 'global_agencies', label: '🌍 Західні Shopify / Агенції (White-Label)' }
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
    platform: 'all',
    sortBy: 'ai', // 'ai' | 'budget_desc' | 'budget_asc' | 'newest'
    search: '',
    expandedAll: false,
    // Client tables (Mode 2)
    jobs: [],
    openJobs: new Set(),
    openCats: new Set(),
    scraping: false,
    selectedSource: 'prom_ua',
    selectedLimit: 20,
    activeModalItem: null,
    activeModalIsClient: false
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
    return d.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' }) + ' ' +
      d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  }

  // -------------------------------------------------------------------------
  // MODE SWITCHER
  // -------------------------------------------------------------------------
  function setPcMode(mode) {
    pcState.mode = mode === 'clients' ? 'clients' : 'vacancies';
    pcHaptic('light');

    document.querySelectorAll('#pcModeToggle .nfc-mode-oval-btn').forEach(btn => {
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
  // MODE 1: VACANCIES / ORDERS
  // -------------------------------------------------------------------------
  function getFilteredPcJobs() {
    const q = (pcState.search || '').trim().toLowerCase();
    let list = (pcState.items || []).filter(item => {
      if (pcState.market !== 'all' && item.market !== pcState.market) return false;
      if (pcState.jobType !== 'all' && item.jobType !== pcState.jobType) return false;
      if (pcState.platform !== 'all' && !(item.platforms || []).includes(pcState.platform)) return false;
      if (q) {
        const hay = `${item.title} ${item.text} ${item.sourceName} ${item.authorName} ${(item.platforms || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list = list.slice();
    if (pcState.sortBy === 'budget_desc') {
      list.sort((a, b) => (b.budgetUah || 0) - (a.budgetUah || 0) || (b.initialRating || 0) - (a.initialRating || 0));
    } else if (pcState.sortBy === 'budget_asc') {
      list.sort((a, b) => {
        const av = a.budgetUah > 0 ? a.budgetUah : 9999999;
        const bv = b.budgetUah > 0 ? b.budgetUah : 9999999;
        return av - bv;
      });
    } else if (pcState.sortBy === 'newest') {
      list.sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
    } else {
      list.sort((a, b) => (b.initialRating || 0) - (a.initialRating || 0));
    }
    return list;
  }

  function renderPcSourcesStatus() {
    const summaryEl = document.getElementById('pcStatusSummary');
    const gridEl = document.getElementById('pcStatusGrid');
    if (!summaryEl || !gridEl) return;

    const stats = pcState.sources || [];
    if (!stats.length) {
      summaryEl.textContent = pcState.loading ? 'Йде живий парсинг бірж та каналів...' : 'Живий парсинг джерел: натисніть Скан';
      return;
    }

    const activeCnt = stats.filter(s => s.status === 'online' && s.count > 0).length;
    summaryEl.textContent = `Джерела (${stats.length}): ${activeCnt} активні · знайдено ${pcState.items.length}`;

    gridEl.innerHTML = stats.map(s => {
      const dot = s.status === 'online' && s.count > 0 ? '#10B981' : (s.status === 'offline' ? '#EF4444' : '#94A3B8');
      return `<div class="bounty-status-chip" style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;border-radius:8px;background:var(--gray);font-size:0.74rem;">
        <span><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${dot};margin-right:6px;"></span>${pcEsc(s.name)}</span>
        <strong>${s.count || 0}</strong>
      </div>`;
    }).join('');
  }

  function renderPcVacancies() {
    const listEl = document.getElementById('pcLeadsList');
    if (!listEl) return;

    renderPcSourcesStatus();
    updatePcHeaderCounter();

    if (pcState.loading && !pcState.items.length) {
      listEl.innerHTML = [1, 2, 3].map(() => `
        <article class="lead-card">
          <div class="skeleton skeleton-text" style="width:72%;height:16px;margin-bottom:10px;"></div>
          <div class="skeleton skeleton-text" style="width:95%;"></div>
          <div class="skeleton skeleton-text" style="width:65%;"></div>
        </article>`).join('');
      return;
    }

    const filtered = getFilteredPcJobs();
    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="empty-state" style="text-align:center;padding:32px 16px;color:var(--muted);">
          <div style="font-size:1.5rem;margin-bottom:8px;">📦</div>
          <div style="font-weight:700;color:var(--text);margin-bottom:4px;">Нічого не знайдено за цими фільтрами</div>
          <div style="font-size:0.82rem;">Спробуйте скинути фільтр платформи або натисніть «Скан» для оновлення.</div>
        </div>`;
      return;
    }

    const crmSet = new Set((window.state?.crm || []).map(c => c.leadId));

    listEl.innerHTML = filtered.map(item => {
      const inCrm = crmSet.has('pc-' + item.id);
      const letter = (item.authorName || item.sourceName || 'К').charAt(0).toUpperCase();
      const shortText = pcState.expandedAll
        ? item.text
        : (item.text.length > 220 ? item.text.slice(0, 220) + '…' : item.text);
      const platBadges = (item.platforms || []).map(p => `<span class="lead-tag" style="background:rgba(0,102,255,0.1);color:#0066FF;">${pcEsc(p)}</span>`).join('');

      return `
        <article class="lead-card" data-pc-id="${pcEsc(item.id)}">
          <div class="lead-card-header">
            <div class="lead-author-avatar">${pcEsc(letter)}</div>
            <div class="lead-header-info">
              <div class="lead-card-title">${pcEsc(item.title)}</div>
              <div class="lead-card-subline">${pcEsc(formatDateShort(item.createdAt))} · ${pcEsc(item.sourceName)}</div>
            </div>
            <button type="button" class="ai-rating-square-btn" data-pc-act="ai-offer" data-pc-id="${pcEsc(item.id)}">
              <span style="font-size:0.78rem;font-weight:900;">${item.initialRating || 75}</span>
              <span style="font-size:0.62rem;">AI</span>
            </button>
          </div>
          <div class="lead-text">${pcEsc(shortText)}</div>
          <div class="lead-tags-row">
            <span class="lead-tag budget">${pcEsc(item.budgetLabel || 'Договірний')}</span>
            <span class="lead-tag country">${pcEsc(item.country || '🇺🇦 Україна')}</span>
            <span class="lead-tag">${pcEsc(item.jobTypeLabel || 'Вакансія')}</span>
            ${platBadges}
          </div>
          <div class="pc-card-actions">
            <button type="button" class="btn btn--fill" data-pc-act="ai-offer" data-pc-id="${pcEsc(item.id)}" style="padding:10px 8px;font-size:0.76rem;font-weight:800;">
              AI-ВІДГУК
            </button>
            <button type="button" class="btn ${inCrm ? 'btn--out' : 'btn--take-crm'}" data-pc-act="take-crm" data-pc-id="${pcEsc(item.id)}" style="padding:10px 8px;font-size:0.76rem;font-weight:800;" ${inCrm ? 'disabled' : ''}>
              ${inCrm ? 'В CRM ✓' : 'ВЗЯТИ В CRM'}
            </button>
            <button type="button" class="btn btn--out" data-pc-act="open-url" data-pc-id="${pcEsc(item.id)}" style="padding:10px 10px;font-size:0.76rem;font-weight:800;" title="Відкрити джерело">
              ↗
            </button>
          </div>
        </article>`;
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
        if (force) pcToast(`Оновлено: знайдено ${pcState.items.length} реальних вакансій`);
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
  // MODE 2: CLIENT STORE FINDER (TABLES)
  // -------------------------------------------------------------------------
  function renderPcClientJobs() {
    const container = document.getElementById('pcScrapeJobsList');
    if (!container) return;
    updatePcHeaderCounter();

    if (pcState.scraping) {
      container.innerHTML = `
        <div class="scrape-job" style="padding:18px;text-align:center;">
          <div style="font-weight:800;margin-bottom:6px;">🔍 Шукаю реальні магазини та витягую контакти...</div>
          <div style="font-size:0.8rem;color:var(--muted);">Парсимо телефони, Viber, Telegram, Email та платформи. Зачекайте 5–10 сек.</div>
        </div>` + container.innerHTML;
      return;
    }

    if (!pcState.jobs.length) {
      container.innerHTML = `
        <div class="empty-state" style="text-align:center;padding:30px 16px;color:var(--muted);">
          <div style="font-size:1.6rem;margin-bottom:8px;">🏪</div>
          <div style="font-weight:700;color:var(--text);margin-bottom:6px;">Поки немає збережених таблиць клієнтів</div>
          <div style="font-size:0.82rem;">Натисніть кнопку вище, оберіть нішу (наприклад, «автотовари» на Prom.ua або Shopify) — система збере таблицю магазинів із живими контактами!</div>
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
                    <th>КОНТАКТИ (ПИСАТИ / ДЗВОНИТИ)</th>
                    <th>ПЛАТФОРМА & ПРИЧИНА</th>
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
                      contactBtns.push(`<a class="pc-contact-pill" href="https://instagram.com/${pcEsc(igH)}" target="_blank" rel="noopener">IG</a>`);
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
                        <td>
                          <div style="font-weight:700;font-size:0.74rem;color:#0066FF;">${pcEsc(st.platform)}</div>
                          <div style="font-size:0.72rem;color:var(--muted);max-width:210px;">${pcEsc(st.pain)}</div>
                        </td>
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
            ${catsHtml || '<div style="padding:12px;color:var(--muted);font-size:0.82rem;">Не знайдено контактів</div>'}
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
    const niche = (document.getElementById('pcScrapeNicheInput')?.value || 'автотовари').trim();
    const region = (document.getElementById('pcScrapeRegionInput')?.value || 'Україна').trim();
    if (!niche) {
      pcToast('Введіть нішу товарів');
      return;
    }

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
        pcToast(`Готово! Знайдено ${job.total} магазинів із контактами`);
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
  // AI OFFER MODAL + CRM INTEGRATION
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

  async function openPcOfferModal(item, isClientStore) {
    pcState.activeModalItem = item;
    pcState.activeModalIsClient = isClientStore;

    const titleEl = document.getElementById('pcOfferModalTitle');
    const scoreBox = document.getElementById('pcOfferScoreBox');
    const skel = document.getElementById('pcOfferSkeleton');
    const ta = document.getElementById('pcOfferTextarea');
    const contactsRow = document.getElementById('pcOfferContactsRow');

    if (titleEl) titleEl.textContent = isClientStore ? `AI-лист: ${item.name}` : `AI-відгук (${item.initialRating || 80}/100)`;
    if (scoreBox) {
      if (!isClientStore) {
        scoreBox.style.display = 'block';
        scoreBox.innerHTML = `<strong>AI-оцінка: ${item.initialRating || 80}/100</strong> · ${pcEsc(item.budgetLabel || 'Договірний')} · ${pcEsc(item.jobTypeLabel || '')}<br><span style="color:var(--muted);">Позиціонування: від імені студії DenisWeb Studio + 5 безкоштовних тестових карток.</span>`;
      } else {
        scoreBox.style.display = 'block';
        scoreBox.innerHTML = `<strong>${pcEsc(item.platform)}</strong> · ${pcEsc(item.region || '')}<br><span style="color:var(--muted);">${pcEsc(item.pain || '')}</span>`;
      }
    }

    // Direct contact quick buttons
    if (contactsRow) {
      const btns = [];
      const tg = isClientStore ? item.telegram : item.contacts?.telegram;
      const phone = isClientStore ? item.phone : item.contacts?.phone;
      const viber = isClientStore ? item.viber : (phone && /^\+380/.test(phone) ? phone : '');
      const email = isClientStore ? item.email : item.contacts?.email;
      const url = isClientStore ? item.website : item.url;

      if (tg) btns.push(`<a class="pc-contact-pill pc-contact-pill--tg" href="https://t.me/${pcEsc(tg.replace(/^@/, ''))}" target="_blank" rel="noopener">Написати в TG (${pcEsc(tg)})</a>`);
      if (viber) btns.push(`<a class="pc-contact-pill pc-contact-pill--viber" href="viber.html?phone=${pcEsc(viber.replace(/[^\d]/g, ''))}" target="_blank" rel="noopener">Написати у Viber</a>`);
      if (phone) btns.push(`<a class="pc-contact-pill pc-contact-pill--tel" href="tel:${pcEsc(phone)}">Подзвонити ${pcEsc(phone)}</a>`);
      if (email) btns.push(`<a class="pc-contact-pill pc-contact-pill--mail" href="mailto:${pcEsc(email)}">Email: ${pcEsc(email)}</a>`);
      if (url) btns.push(`<a class="pc-contact-pill" href="${pcSafeUrl(url)}" target="_blank" rel="noopener">Відкрити джерело ↗</a>`);
      contactsRow.innerHTML = btns.join('');
    }

    if (ta) { ta.value = ''; ta.style.display = 'none'; }
    if (skel) skel.style.display = 'block';
    if (typeof openModal === 'function') openModal('modalPcOffer');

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
    } catch {
      if (ta) {
        ta.value = 'Помилка генерації. Спробуйте ще раз.';
        ta.style.display = 'block';
      }
    } finally {
      if (skel) skel.style.display = 'none';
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

    // Mode switcher
    document.getElementById('pcModeToggle')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.nfc-mode-oval-btn');
      if (!btn) return;
      setPcMode(btn.dataset.pcMode);
    });

    // Refresh button
    document.getElementById('pcRefreshJobsBtn')?.addEventListener('click', () => {
      if (pcState.mode === 'vacancies') fetchPcJobs(true);
      else if (typeof openModal === 'function') openModal('modalPcScrape');
    });

    // Quick filters (market, type, sort)
    document.getElementById('pcQuickFilters')?.addEventListener('click', (e) => {
      const mBtn = e.target.closest('[data-pc-market]');
      if (mBtn) {
        pcState.market = mBtn.dataset.pcMarket;
        document.querySelectorAll('[data-pc-market]').forEach(b => b.classList.toggle('active', b === mBtn));
        pcHaptic('light');
        renderPcVacancies();
        return;
      }
      const tBtn = e.target.closest('[data-pc-type]');
      if (tBtn) {
        const val = tBtn.dataset.pcType;
        pcState.jobType = pcState.jobType === val ? 'all' : val;
        document.querySelectorAll('[data-pc-type]').forEach(b => b.classList.toggle('active', b.dataset.pcType === pcState.jobType));
        pcHaptic('light');
        renderPcVacancies();
        return;
      }
      if (e.target.closest('#pcSortBtn')) {
        const order = ['ai', 'budget_desc', 'budget_asc', 'newest'];
        const labels = { ai: 'Сорт: AI ↓', budget_desc: 'Оплата ↓', budget_asc: 'Оплата ↑', newest: 'Нові ↓' };
        const nextIdx = (order.indexOf(pcState.sortBy) + 1) % order.length;
        pcState.sortBy = order[nextIdx];
        document.getElementById('pcSortBtn').textContent = labels[pcState.sortBy];
        pcHaptic('light');
        renderPcVacancies();
      }
    });

    // Platform filter pills
    document.getElementById('pcPlatformPills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pc-plat]');
      if (!btn) return;
      pcState.platform = btn.dataset.pcPlat;
      document.querySelectorAll('#pcPlatformPills [data-pc-plat]').forEach(b => b.classList.toggle('active', b === btn));
      pcHaptic('light');
      renderPcVacancies();
    });

    // Search & expand all
    document.getElementById('pcSearchInput')?.addEventListener('input', (e) => {
      pcState.search = e.target.value || '';
      renderPcVacancies();
    });
    document.getElementById('pcToggleExpandBtn')?.addEventListener('click', () => {
      pcState.expandedAll = !pcState.expandedAll;
      pcHaptic('light');
      renderPcVacancies();
    });

    // Status panel toggle
    document.getElementById('pcStatusToggleBtn')?.addEventListener('click', () => {
      const grid = document.getElementById('pcStatusGrid');
      if (!grid) return;
      grid.style.display = grid.style.display === 'none' ? 'grid' : 'none';
    });

    // Vacancy cards actions
    document.getElementById('pcLeadsList')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pc-act]');
      if (!btn) return;
      const item = pcState.items.find(x => x.id === btn.dataset.pcId);
      if (!item) return;
      const act = btn.dataset.pcAct;
      if (act === 'ai-offer') openPcOfferModal(item, false);
      else if (act === 'take-crm') addPcItemToCrm(item, false);
      else if (act === 'open-url') pcOpenUrl(item.url);
    });

    // Mode 2 launch buttons
    document.querySelectorAll('[data-pc-scrape-source]').forEach(btn => {
      btn.addEventListener('click', () => {
        pcState.selectedSource = btn.dataset.pcScrapeSource || 'prom_ua';
        document.querySelectorAll('#pcScrapeSourceSeg .pc-src-btn').forEach(b => b.classList.toggle('active', b.dataset.val === pcState.selectedSource));
        if (pcState.selectedSource === 'shopify_global') {
          const rIn = document.getElementById('pcScrapeRegionInput');
          const nIn = document.getElementById('pcScrapeNicheInput');
          if (rIn) rIn.value = 'USA';
          if (nIn && /^[а-яіїє]/i.test(nIn.value)) nIn.value = 'auto parts';
        }
        if (typeof openModal === 'function') openModal('modalPcScrape');
      });
    });

    // Modal: source selector, presets, limit, submit
    document.getElementById('pcScrapeSourceSeg')?.addEventListener('click', (e) => {
      const b = e.target.closest('.pc-src-btn');
      if (!b) return;
      pcState.selectedSource = b.dataset.val;
      document.querySelectorAll('#pcScrapeSourceSeg .pc-src-btn').forEach(x => x.classList.toggle('active', x === b));
    });
    document.getElementById('pcNichePresets')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-niche]');
      if (!b) return;
      const inp = document.getElementById('pcScrapeNicheInput');
      if (inp) inp.value = b.dataset.niche;
    });
    document.getElementById('pcScrapeLimitSeg')?.addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn');
      if (!b) return;
      pcState.selectedLimit = Number(b.dataset.val) || 20;
      document.querySelectorAll('#pcScrapeLimitSeg .seg-btn').forEach(x => x.classList.toggle('active', x === b));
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

    // Offer modal buttons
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
    document.getElementById('pcOfferCrmBtn')?.addEventListener('click', () => {
      if (pcState.activeModalItem) {
        addPcItemToCrm(pcState.activeModalItem, pcState.activeModalIsClient);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProductCardsModule);
  } else {
    initProductCardsModule();
  }
})();
