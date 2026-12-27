/**
 * DWS Lead — Product Cards Tab Controller
 * Mode 1 ("Вакансії"): 1-to-1 clone of Tab 1 (Заявки) UI + live content-manager / product-cards feed.
 * Mode 2 ("Магазини"): 1-to-1 clone of Tab 5 (Скрапінг) UI + live Prom.ua / UA / Shopify store contact finder.
 */

(function () {
  'use strict';

  const PC_STORAGE_KEY = 'dws_pc_client_jobs_v1';
  const PC_TEMPLATES_STORAGE_KEY = 'dws_pc_mp_templates_v1';

  const PC_MP_META = {
    prom_ua: { label: 'Prom.ua', safeNoLinks: false },
    rozetka: { label: 'Rozetka', safeNoLinks: false },
    epicentr: { label: 'Епіцентр', safeNoLinks: false },
    horoshop: { label: 'Хорошоп / OpenCart / Сайти', safeNoLinks: false },
    olx_shafa: { label: 'OLX / Shafa (без лінків)', safeNoLinks: true },
    shopify_global: { label: 'Shopify / eBay / Etsy (EN)', safeNoLinks: false }
  };

  const DEFAULT_MP_TEMPLATES = {
    prom_ua: [
      'Привіт! Бачив ваш магазин «{NAME}» на Prom.ua — гарний асортимент. Помітив у картках {DEFECT}, через це товари втрачають покази у пошуку та фільтрах. Можемо безкоштовно оформити 5 тестових карток (фото, характеристики, SEO-опис), щоб ви глянули різницю. Скинете 5 артикулів на тест?',
      'Доброго дня! Переглядав категорію на Prom.ua і натрапив на «{NAME}». Звернув увагу, що в частині карток {DEFECT}. Ми в DenisWeb Studio швидко допрацьовуємо і заливаємо картки під фільтри Prom та ProSale — у 3–5 разів швидше за ручне додавання. Зробимо 5 тестових позицій безкоштовно, цікаво?',
      'Вітаю! Глянув ваш каталог «{NAME}» на Prom.ua. Видно, що магазин живий, але в картках {DEFECT} — це ріже конверсію в замовлення. Забираємо рутину по прайсах і наповненню під ключ. Готові безкоштовно переробити 5 ваших карток для прикладу — актуально зараз?',
      'Привіт! Зайшов у ваш магазин «{NAME}» на Prom.ua. Якщо у вас висять незалиті прайси постачальників або не вистачає рук дооформити картки (помітив, що зараз {DEFECT}) — ми цим займаємось щодня. Можу безкоштовно зробити 5 карток на пробу, щоб оцінили якість.',
      'Доброго дня! Бачу «{NAME}» на Prom.ua. Підкажіть, хто у вас зараз веде наповнення каталогу? Помітив у картках {DEFECT} — якщо це підтягнути, ProSale та органіка починають давати дешевші заявки. Можемо показати рівень на 5 безкоштовних тестових картках.',
      'Вітаю! Аналізував нішу на Prom.ua і зайшов до «{NAME}». Асортимент класний, але через те, що в картках {DEFECT}, частина покупців не знаходить товари через фільтри. Допомагаємо селлерам швидко заливати та оновлювати каталоги. Скинете пару позицій на безкоштовний тест?',
      'Привіт! Пишу по вашому магазину «{NAME}» на Prom.ua. Якщо плануєте розширювати асортимент чи оновлювати старі картки (бачив, що місцями {DEFECT}) — можемо взяти це на себе відрядно або під ключ. Перші 5 карток оформимо безкоштовно для оцінки якості.',
      'Доброго дня! Переглянув «{NAME}» на Prom.ua — сподобався вибір, але звернув увагу, що в товарах {DEFECT}. Ми спеціалізуємось на швидкому наповненні Prom-магазинів: чисті фото, всі характеристики, ключові запити. Хочете, зробимо 5 тестових карток сьогодні безкоштовно?',
      'Вітаю! Бачив ваш магазин «{NAME}» на Prom.ua. Часто у власників просто не вистачає часу доводити до ідеалу кожну позицію — помітив у вас {DEFECT}. Можемо повністю закрити наповнення нових товарів і правку старих. Готові почати з 5 безкоштовних тестових карток?',
      'Привіт! Глянув «{NAME}» на Prom.ua. Є ідея, як швидко підняти видимість ваших карток у каталозі — зараз там {DEFECT}, а це напряму впливає на рейтинг картки. Зробимо 5 тестових товарів безкоштовно, щоб ви самі побачили результат. Підходить такий формат?'
    ],
    rozetka: [
      'Вітаю! Бачив ваш магазин «{NAME}» на Rozetka — класні товари, але звернув увагу на {DEFECT}. На Rozetka фільтри і модерація дуже вимогливі до характеристик та фото. Ми професійно готуємо й заливаємо картки та YML-фіди під стандарти Rozetka. Зробимо 5 тестових карток безкоштовно — актуально?',
      'Доброго дня! Пишу по вашому магазину «{NAME}» на Rozetka. Якщо потрібно швидко додати нові позиції, пройти модерацію без відмов і виправити {DEFECT} — наша команда бере всю рутину на себе (білий фон, характеристики, SEO-описи). Готові зробити 5 карток безкоштовно на тест.',
      'Привіт! Переглядав селлерів на Rozetka і зайшов у «{NAME}». Помітив, що в картках {DEFECT} — через це товари часто губляться у видачі Rozetka. Допомагаємо магазинам швидко масштабувати каталог і оновлювати прайси. Скинете 5 артикулів на безкоштовний тест?',
      'Вітаю! Бачу ваш магазин «{NAME}» активно продає на Rozetka. Підкажіть, чи актуальна зараз допомога з наповненням новинок або доопрацюванням карток (помітив {DEFECT})? Працюємо строго по гайдлайнах Rozetka, можемо показати якість на 5 безкоштовних позиціях.',
      'Доброго дня! Глянув «{NAME}» на Rozetka. Знаю, скільки часу зʼїдає підготовка фото на білому фоні, заповнення всіх параметрів під фільтри та проходження модерації (бачив у вас {DEFECT}). Забираємо це під ключ. Хочете, безкоштовно зробимо 5 тестових карток?',
      'Привіт! Зацікавив ваш магазин «{NAME}» на Rozetka. Якщо у вас накопичились прайси постачальників, які треба перетворити на готові картки для Rozetka без помилок модерації (і підтягнути {DEFECT}) — ми це робимо в рази швидше за ручну роботу. Перші 5 карток — безкоштовно.',
      'Вітаю! Аналізував вашу категорію на Rozetka і зайшов до «{NAME}». У картках помітив {DEFECT}, а на Rozetka це напряму ріже трафік із бічних фільтрів. Можемо оперативно дооформити каталог або залити новинки. Скинете пару товарів на безкоштовний приклад?',
      'Доброго дня! Пишу власнику «{NAME}» на Rozetka. Спеціалізуємось на контент-супроводі селлерів Rozetka: чисті фото без водяних знаків, повні характеристики, XML/YML-прайси. Звернув увагу на {DEFECT} у ваших картках — готові безкоштовно переробити 5 штук для прикладу.',
      'Привіт! Глянув ваші товари «{NAME}» на Rozetka — гарна ніша, але {DEFECT} забирає частину замовлень у конкурентів. Можемо працювати відрядно за картку або вести наповнення постійно. Давайте безкоштовно оформимо 5 тестових позицій, щоб оцінили рівень?',
      'Вітаю! Бачив магазин «{NAME}» на Rozetka. Якщо хочете швидко розширити асортимент на маркетплейсі без найму штатного контентника і закрити питання по {DEFECT} — напишіть, зробимо 5 тестових карток під стандарти Rozetka безкоштовно вже сьогодні.'
    ],
    epicentr: [
      'Вітаю! Бачив ваш магазин «{NAME}» на Епіцентрі. На цьому майданчику дуже жорсткі вимоги до фото, характеристик і структури опису — помітив у картках {DEFECT}. Ми готуємо й заливаємо картки строго під модерацію ЕпіцентрК. Зробимо 5 тестових позицій безкоштовно — актуально?',
      'Доброго дня! Переглядав каталог на Епіцентрі і звернув увагу на «{NAME}». Якщо потрібно швидко залити новий асортимент або доопрацювати старі картки (бачив {DEFECT}) без зайвої рутини — можемо взяти це на себе. Готові показати якість на 5 безкоштовних картках.',
      'Привіт! Пишу по вашому магазину «{NAME}» на маркетплейсі Епіцентр. Часто у постачальників висять сотні позицій у прайсах, які роками не доходять до публікації (а в наявних буває {DEFECT}). Ми переводимо прайси в готові картки під Епіцентр у 4–5 разів швидше. Скинете 5 товарів на безкоштовний тест?',
      'Вітаю! Глянув «{NAME}» на Епіцентрі — класна ніша. Помітив {DEFECT}, через що частина товарів може недоотримувати трафік із фільтрів. Допомагаємо селлерам із чистими фото, характеристиками та фід-вигрузками. Хочете, безкоштовно оформимо 5 карток для прикладу?',
      'Доброго дня! Бачу «{NAME}» продає на Епіцентрі. Підкажіть, чи потрібна зараз допомога з наповненням і підготовкою карток товарів (звернув увагу на {DEFECT})? Працюємо швидко, з перевіркою якості — перші 5 карток зробимо безкоштовно.',
      'Привіт! Аналізував вашу категорію на Епіцентрі і зайшов до «{NAME}». Знаю, як довго модерація завертає картки через дрібниці на кшталт {DEFECT}. Забираємо підготовку контенту та імпорт прайсів під ключ. Готові до швидкого безкоштовного тесту на 5 позиціях?',
      'Вітаю! Переглянув ваші товари «{NAME}» на Епіцентрі. Якщо плануєте масштабувати кількість SKU або оновлювати описи й фото (помітив {DEFECT}) — можемо закрити це відрядно без роздування штату. Зробимо 5 тестових карток сьогодні безкоштовно.',
      'Доброго дня! Пишу по каталогу «{NAME}» на Епіцентрі. Спеціалізуємось на контент-наповненні великих і середніх магазинів: характеристики під кожен фільтр, якісні фото, грамотні описи. Помітив у вас {DEFECT} — дайте 5 артикулів, покажемо різницю безкоштовно.',
      'Привіт! Бачив ваш бренд «{NAME}» на Епіцентрі. Якщо не вистачає рук на рутинне додавання товарів і правку карток (зараз видно {DEFECT}) — ми в DenisWeb Studio закриваємо це швидко і під ключ. Скинете пару посилань на безкоштовний тест?',
      'Вітаю! Глянув «{NAME}» на Епіцентрі — сильний асортимент, але {DEFECT} стримує конверсію. Можемо безкоштовно переробити 5 ваших карток під ідеал Епіцентру, щоб ви оцінили наш підхід. Цікаво глянути приклад?'
    ],
    horoshop: [
      'Привіт! Зайшов на ваш інтернет-магазин «{NAME}» — дуже приємний сайт. Помітив на картках {DEFECT}, через це частина товарів втрачає трафік із Google та фільтрів сайту. Можемо безкоштовно оформити 5 тестових карток (чисті фото, характеристики, SEO-опис), щоб ви оцінили якість. Скинете 5 позицій?',
      'Доброго дня! Переглядав ваш сайт «{NAME}». Якщо у вас регулярно приходять нові прайси від постачальників і не вистачає часу вручну переносити товари (плюс помітив {DEFECT}) — ми забираємо наповнення сайту повністю на себе. Перші 5 карток зробимо безкоштовно для тесту.',
      'Вітаю! Бачив ваш магазин «{NAME}». Працюємо з Хорошоп, OpenCart та WooCommerce — швидко заливаємо товари з прайсів або за списком артикулів, заповнюємо всі фільтри та прибираємо {DEFECT}. Готові безкоштовно зробити 5 тестових карток прямо сьогодні — актуально?',
      'Привіт! Глянув ваш каталог на сайті «{NAME}». Асортимент крутий, але в картках {DEFECT} — якщо це допрацювати, росте і SEO-трафік, і конверсія з реклами. Допомагаємо магазинам без найму штатного контентника. Давайте покажемо рівень на 5 безкоштовних картках?',
      'Доброго дня! Пишу власнику інтернет-магазину «{NAME}». Підкажіть, чи актуальна зараз допомога з наповненням каталогу та оновленням карток (звернув увагу на {DEFECT})? Робимо в 3–5 разів швидше за ручне введення, даємо 5 тестових карток безкоштовно.',
      'Вітаю! Зайшов до «{NAME}» — гарний магазин. Часто буває, що товари від постачальників лежать у таблицях, бо нікому їх красиво оформити, а на сайті лишається {DEFECT}. Беремо все під ключ: фото без водяних знаків, характеристики, SEO. Цікаво протестувати на 5 позиціях безкоштовно?',
      'Привіт! Переглянув ваш інтернет-магазин «{NAME}». Помітив у товарах {DEFECT}. Ми спеціалізуємось на наповненні українських інтернет-магазинів (Хорошоп, OpenCart, Prom) — можемо працювати відрядно за картку або вести новинки щомісяця. Скинете 5 артикулів на безкоштовний тест?',
      'Доброго дня! Бачив сайт «{NAME}». Якщо плануєте розширювати каталог або готуєте вигрузку на Rozetka/Prom (і треба прибрати {DEFECT}) — допоможемо швидко навести лад у картках. Зробимо 5 тестових товарів безкоштовно, щоб ви побачили нашу якість.',
      'Вітаю! Глянув «{NAME}» — сподобався ваш асортимент. Звернув увагу, що в картках {DEFECT}, а це напряму впливає на фільтри та довіру покупця. Готові безкоштовно переробити 5 карток на вибір, щоб ви оцінили різницю. Підходить?',
      'Привіт! Пишу по каталогу вашого магазину «{NAME}». Допомагаємо власникам інтернет-магазинів позбутися рутини з додаванням товарів і виправити {DEFECT}. Можу безкоштовно оформити 5 тестових позицій уже сьогодні — надішлете пару прикладів?'
    ],
    olx_shafa: [
      'Вітаю! Бачив ваші оголошення «{NAME}» — гарний вибір товарів. Маю пропозицію, як швидко розширити кількість оголошень та покращити їхнє оформлення без рутини. Підкажіть, чи актуально зараз обговорити?',
      'Доброго дня! Переглядав ваш каталог «{NAME}». Підкажіть, ви самі зараз займаєтесь додаванням нових позицій та оновленням описів чи користуєтесь допомогою? Є варіант заощадити вам купу часу.',
      'Привіт! Сподобався ваш асортимент «{NAME}». Допомагаю магазинам швидко оформлювати та публікувати великі обсяги товарних карток з якісними описами й фото. Чи цікаво подивитися приклад на кількох ваших позиціях безкоштовно?',
      'Вітаю! Глянув ваші товари «{NAME}». Помітив, що частину оголошень можна сильно підтягнути по фото та опису, щоб отримувати більше переглядів і заявок. Якщо цікаво — розкажу детальніше.',
      'Доброго дня! Пишу по вашому магазину «{NAME}». Спеціалізуюся на швидкому наповненні та оновленні каталогів для продавців. Якщо у вас буває багато новинок і не вистачає рук усе публікувати — чи актуально поспілкуватися?',
      'Привіт! Бачив ваш профіль «{NAME}» — класна ніша. Допомагаю власникам магазинів переносити прайси та швидко викладати десятки й сотні товарів під ключ. Можу безкоштовно зробити кілька тестових карток для прикладу, цікаво?',
      'Вітаю! Переглянув ваші позиції «{NAME}». Чи плануєте найближчим часом додавати нові товари або оновлювати старі оголошення? Можу взяти цю рутину на себе за дуже адекватною ціною за позицію.',
      'Доброго дня! Зайшов у ваш магазин «{NAME}». Знаю, скільки часу забирає ручне додавання кожного товару, підбір фото та написання описів. Якщо потрібна надійна допомога з цим — напишіть, обговоримо умови.',
      'Привіт! Глянув асортимент «{NAME}» — чудові товари. Можу допомогти швидко масштабувати ваш каталог і дооформити картки, щоб вони краще продавали. Чи зручно тут обговорити деталі?',
      'Вітаю! Бачив ваші оголошення «{NAME}». Працюю з продавцями по наповненню та оптимізації карток товарів. Готовий безкоштовно показати якість на кількох ваших позиціях — якщо актуально, дайте знати.'
    ],
    shopify_global: [
      'Hi {NAME} team! I came across your store and really liked your product lineup. I noticed {DEFECT} on a few listings — our team at DenisWeb Studio helps e-commerce stores scale catalogs fast with clean images, SEO copy, and structured attributes. Happy to prepare 5 free sample SKUs today so you can check the quality. Open to a quick test?',
      'Hello {NAME}! Quick question — who currently handles adding new supplier products and updating your catalog? I noticed {DEFECT} on some items. We specialize in bulk Shopify/WooCommerce CSV imports and clean product listings 5x faster than manual entry. Want us to optimize 5 sample products for free?',
      'Hi there! Saw {NAME} while researching your niche. Great products, though {DEFECT} might be costing you organic search visibility and conversions. We handle full product uploads, variants, tags, and SEO descriptions for growing stores. Can I send over 5 free upgraded product listings to show our quality?',
      'Hey {NAME} team! If you have supplier sheets or new inventory waiting to be uploaded (and want to fix {DEFECT} across existing listings), DenisWeb Studio takes catalog management completely off your plate. Send 5 sample SKUs and we will prepare a free sample batch today.',
      'Hi! I checked out {NAME} — awesome niche. Many store owners get stuck spending hours formatting variants, tags, and descriptions (noticed {DEFECT}). Our agency streamlines bulk product listing and catalog migration with strict QA. Interested in 5 free test listings?',
      'Hello {NAME} team! Reaching out from DenisWeb Studio — we help e-commerce brands clean up and scale their product catalogs (noticed {DEFECT} on your store). Faster turnaround, zero formatting errors, better SEO structure. Would you like to see 5 free sample cards from your own catalog?',
      'Hi! Loved browsing {NAME}. If you plan to add new collections or migrate supplier feeds soon — and want to upgrade {DEFECT} — we can handle 100 to 5,000+ SKUs seamlessly. Happy to do 5 products free of charge first so you can inspect the result.',
      'Hey {NAME}! Quick note: I checked a couple of your product pages and saw {DEFECT}. Fixing specs, tags, and clean visuals usually lifts conversion quickly. We specialize in e-commerce product data entry and catalog optimization — open to a free 5-SKU test?',
      'Hi {NAME} team! Do you ever fall behind uploading new products from vendors? We noticed {DEFECT} on a few pages and would love to show how fast our team can upgrade and expand your catalog. Send 5 links or SKUs for a free sample!',
      'Hello! Came across {NAME} and noticed a quick win on your product pages ({DEFECT}). Our agency handles end-to-end product listing, CSV prep, and SEO copywriting for Shopify, eBay, and Etsy sellers. Open to trying 5 free sample products?'
    ]
  };

  function loadPcTemplates() {
    try {
      const raw = localStorage.getItem(PC_TEMPLATES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const merged = {};
          for (const k of Object.keys(DEFAULT_MP_TEMPLATES)) {
            merged[k] = Array.isArray(parsed[k]) && parsed[k].length === 10
              ? parsed[k].map((t, i) => String(t || DEFAULT_MP_TEMPLATES[k][i]))
              : DEFAULT_MP_TEMPLATES[k].slice();
          }
          return merged;
        }
      }
    } catch {}
    const copy = {};
    for (const k of Object.keys(DEFAULT_MP_TEMPLATES)) copy[k] = DEFAULT_MP_TEMPLATES[k].slice();
    return copy;
  }

  function savePcTemplates(tpls) {
    try { localStorage.setItem(PC_TEMPLATES_STORAGE_KEY, JSON.stringify(tpls)); } catch {}
    if (typeof syncAccountToServer === 'function') syncAccountToServer();
  }

  function resolveStoreMarketplaceKey(st) {
    const k = st?.marketplaceKey || '';
    if (DEFAULT_MP_TEMPLATES[k]) return k;
    const p = String(st?.platform || '').toLowerCase();
    if (p.includes('rozetka')) return 'rozetka';
    if (p.includes('епіцентр') || p.includes('epicentr')) return 'epicentr';
    if (p.includes('хорошоп') || p.includes('horoshop') || p.includes('opencart') || p.includes('woocommerce') || p.includes('сайт')) return 'horoshop';
    if (p.includes('olx') || p.includes('shafa')) return 'olx_shafa';
    if (p.includes('shopify') || p.includes('ebay') || p.includes('etsy') || st?.market === 'global') return 'shopify_global';
    return 'prom_ua';
  }

  function renderTemplateText(rawTpl, store) {
    const name = (store?.name || 'ваш магазин').replace(/[«»"]/g, '').trim();
    const defect = store?.mainDefect || 'неповні характеристики та короткий опис';
    return String(rawTpl || '')
      .replace(/\{NAME\}/g, name)
      .replace(/\{DEFECT\}/g, defect);
  }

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
    { key: 'hot_under_2k', label: 'Цільові ≤ 2 000 товарів (З контактами + аудит)' },
    { key: 'medium_audit', label: 'Магазини під аудит / Email / IG' },
    { key: 'marketplace_direct', label: 'Чат маркетплейсу / Пошук ФОП (Rozetka / Епіцентр / OLX)' },
    { key: 'global_shopify', label: 'Західні Shopify / eBay / Etsy' },
    // Backwards-compatible legacy keys for older saved searches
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
    onlyUnder2000: true,
    templates: null,
    editingTplMp: null,
    activeStoreOutreach: null,
    activeStoreTplIdx: 0,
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

  function pcOpenModal(id) {
    if (typeof openModal === 'function') openModal(id);
    else document.getElementById(id)?.classList.add('open');
  }

  function pcCloseModal(id) {
    if (typeof closeModal === 'function') closeModal(id);
    else document.getElementById(id)?.classList.remove('open');
  }

  function pcOpenUrl(url) {
    let safe = pcSafeUrl(url);
    if (!safe && url && /^[a-z0-9_.-]+\.html(\?|$)/i.test(String(url).trim())) {
      try { safe = new URL(String(url).trim(), window.location.origin).href; } catch {}
    }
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
      const rawText = await res.text();
      let json = null;
      try { json = JSON.parse(rawText); } catch {}
      if (res.ok && json && json.ok) {
        pcState.items = Array.isArray(json.items) ? json.items : [];
        pcState.sources = Array.isArray(json.sources) ? json.sources : [];
        pcState.updatedAt = json.updatedAt || new Date().toISOString();
        pcState.loaded = true;
        if (force) pcToast(`Оновлено: знайдено ${pcState.items.length} вакансій`);
      } else {
        pcToast(json?.error || `Помилка завантаження (${res.status})`);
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

    const loadingBanner = pcState.scraping ? `
      <div class="pc-nfc-job open" style="padding:18px;text-align:center;margin-bottom:12px;">
        <div style="font-weight:800;margin-bottom:6px;color:var(--black);">Парсинг магазинів + аудит карток...</div>
        <div style="font-size:0.8rem;color:var(--muted);">Збираємо магазини до 2 000 товарів, перевіряємо картки та контакти (3–7 сек).</div>
      </div>` : '';

    if (!pcState.jobs.length) {
      container.innerHTML = loadingBanner + (pcState.scraping ? '' : `
        <div class="scrape-empty">
          Поки немає збережених пошуків. Оберіть маркетплейс вище, щоб знайти магазини до 2 000 товарів із аудитом карток та контактами.
        </div>`);
      return;
    }

    const crmSet = new Set((window.state?.crm || []).map(c => c.leadId));

    container.innerHTML = loadingBanner + pcState.jobs.map(job => {
      const isOpen = pcState.openJobs.has(job.id);
      const sourceLabelMap = {
        prom_ua: 'Prom.ua',
        bigl_ua: 'Bigl.ua',
        rozetka: 'Rozetka',
        epicentr: 'Епіцентр',
        horoshop: 'Хорошоп',
        olx_shafa: 'OLX / Shafa',
        wholesale_ua: 'Опт',
        ua_stores: 'Укр. сайти',
        shopify_global: 'Shopify / EU'
      };
      const srcLabel = sourceLabelMap[job.source] || job.source;
      const items = Array.isArray(job.items) ? job.items : [];
      const dateStr = formatDateShort(job.createdAt).split(',')[0];
      const subParts = [srcLabel, dateStr];
      if (job.skippedGiants) subParts.push(`Пропущено >2000: ${job.skippedGiants}`);

      let bodyHtml = '';
      if (isOpen) {
        const cardsHtml = items.length ? items.map((st, idx) => {
          const inCrm = crmSet.has('pcc-' + st.id);
          const hasScore = Number.isFinite(st.auditScore);
          const scoreBadgeText = hasScore ? `★ ${st.auditScore}/10` : 'Аудит';
          const skuLine = [
            st.platform || srcLabel,
            st.productCount !== null && st.productCount !== undefined ? `${st.productCount.toLocaleString('uk-UA')} товарів` : '',
            st.reviews ? `${st.reviews} відг.` : '',
            st.region && st.region !== 'Україна' ? st.region : ''
          ].filter(Boolean).join(' · ');

          const contactRows = [];
          if (st.sampleProductUrl) {
            const prodLbl = st.auditedProductTitle
              ? `Картка: ${st.auditedProductTitle.slice(0, 58)}`
              : 'Перевірена картка товару';
            contactRows.push(`
              <div class="pc-nfc-contact-row">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                <a href="${pcSafeUrl(st.sampleProductUrl)}" target="_blank" rel="noopener">${pcEsc(prodLbl)}</a>
              </div>`);
          }
          if (st.phone) {
            const cleanV = (st.viber || st.phone).replace(/[^\d]/g, '');
            const cleanPlus = '+' + cleanV;
            contactRows.push(`
              <div class="pc-nfc-contact-row">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>
                <a href="tel:${pcEsc(st.phone)}">${pcEsc(st.phone)}</a>
                ${st.viber ? `<a class="pc-nfc-inline-tag" href="viber.html?num=${pcEsc(cleanV)}" target="_blank" rel="noopener">Viber</a>` : ''}
              </div>`);
            if (!st.telegram && cleanV.length >= 10) {
              contactRows.push(`
                <div class="pc-nfc-contact-row">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
                  <a href="https://t.me/${pcEsc(cleanPlus)}" target="_blank" rel="noopener">Telegram по номеру (${pcEsc(cleanPlus)})</a>
                </div>`);
            }
          }
          if (st.telegram) {
            contactRows.push(`
              <div class="pc-nfc-contact-row">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
                <a href="https://t.me/${pcEsc(st.telegram.replace(/^@/, ''))}" target="_blank" rel="noopener">${pcEsc(st.telegram)}</a>
              </div>`);
          }
          if (st.instagram) {
            contactRows.push(`
              <div class="pc-nfc-contact-row">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg>
                <a href="https://instagram.com/${pcEsc(st.instagram.replace(/^@/, ''))}" target="_blank" rel="noopener">${pcEsc(st.instagram)}</a>
              </div>`);
          }
          if (st.email) {
            contactRows.push(`
              <div class="pc-nfc-contact-row">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
                <a href="mailto:${pcEsc(st.email)}">${pcEsc(st.email)}</a>
              </div>`);
          }
          if (!st.telegram && !st.phone && !st.email) {
            const gSearch = 'https://www.google.com/search?q=' + encodeURIComponent(`"${st.name}" telegram OR instagram OR телефон`);
            contactRows.push(`
              <div class="pc-nfc-contact-row">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <a href="${pcEsc(gSearch)}" target="_blank" rel="noopener">Знайти TG / ФОП в Google</a>
              </div>`);
          }

          return `
            <div class="pc-nfc-venue-card">
              <div class="pc-nfc-venue-head">
                <a class="pc-nfc-venue-title" href="${pcSafeUrl(st.website) || '#'}" target="_blank" rel="noopener">
                  <span class="pc-nfc-venue-num">#${idx + 1}</span>
                  <span>${pcEsc(st.name)}</span>
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#0066FF" stroke-width="2.2" style="flex-shrink:0;"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                </a>
                <span class="pc-nfc-score-pill">${pcEsc(scoreBadgeText)}</span>
              </div>

              <div class="pc-nfc-venue-sub">${pcEsc(skuLine)}</div>
              <div class="pc-nfc-venue-desc">${pcEsc(st.mainDefect || st.pain || '')}</div>

              <div class="pc-nfc-contacts">${contactRows.join('')}</div>

              <div class="pc-nfc-actions">
                <button type="button" class="pc-nfc-pill-btn pc-nfc-pill-btn--blue" data-pc-client-act="outreach" data-job-id="${pcEsc(job.id)}" data-item-id="${pcEsc(st.id)}">Написати</button>
                <button type="button" class="pc-nfc-pill-btn pc-nfc-pill-btn--white" data-pc-client-act="deep-audit" data-job-id="${pcEsc(job.id)}" data-item-id="${pcEsc(st.id)}">AI-Аудит</button>
                <button type="button" class="pc-nfc-pill-btn pc-nfc-pill-btn--blue" data-pc-client-act="crm" data-job-id="${pcEsc(job.id)}" data-item-id="${pcEsc(st.id)}">${inCrm ? 'CRM ✓' : 'CRM'}</button>
              </div>
            </div>`;
        }).join('') : '<div style="padding:14px;text-align:center;color:var(--muted);font-size:0.84rem;">Магазини не знайдено. Спробуйте іншу нішу.</div>';

        bodyHtml = `
          <div class="pc-nfc-job-body">
            ${cardsHtml}
            ${items.length ? `
              <div style="padding:4px 0 2px;">
                <button type="button" class="btn btn--out btn--block" data-pc-job-act="csv" data-job-id="${pcEsc(job.id)}" style="font-size:0.78rem;padding:10px;border-radius:12px;font-weight:700;">Експорт CSV (${items.length})</button>
              </div>` : ''}
          </div>`;
      }

      return `
        <div class="pc-nfc-job ${isOpen ? 'open' : ''}">
          <div class="pc-nfc-job-head" data-pc-toggle-job="${pcEsc(job.id)}">
            <div class="pc-nfc-job-ico">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><line x1="3" y1="6" x2="21" y2="6"></line><path d="M16 10a4 4 0 0 1-8 0"></path></svg>
            </div>
            <div class="pc-nfc-job-info">
              <div class="pc-nfc-job-title">${pcEsc(job.niche)}</div>
              <div class="pc-nfc-job-sub">${pcEsc(subParts.join(' • '))}</div>
              <span class="pc-nfc-job-badge">${pcEsc(srcLabel)}</span>
            </div>
            <div class="pc-nfc-job-right">
              <span class="pc-nfc-job-count">${job.total || 0}</span>
              <button type="button" class="pc-nfc-job-del" data-pc-job-act="delete" data-job-id="${pcEsc(job.id)}" title="Видалити">&times;</button>
              <svg class="pc-nfc-job-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#0066FF" stroke-width="2.4"><polyline points="6 9 12 15 18 9"></polyline></svg>
            </div>
          </div>
          ${bodyHtml}
        </div>`;
    }).join('');
  }

  async function runPcClientSearch() {
    if (pcState.scraping) return;
    const niche = (document.getElementById('pcScrapeNicheInput')?.value || '').trim();
    if (!niche) {
      pcToast('Введіть нішу товарів');
      return;
    }
    const region = pcState.selectedSource === 'shopify_global' ? 'USA' : 'Україна';

    pcCloseModal('modalPcScrape');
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
          limit: pcState.selectedLimit,
          onlyUnder2000: pcState.onlyUnder2000,
          customGoogleMapsKey: (typeof localStorage !== 'undefined' ? localStorage.getItem('dws_google_maps_key') || '' : '')
        })
      });
      const rawText = await res.text();
      let json = null;
      try { json = JSON.parse(rawText); } catch {}
      if (res.ok && json && json.ok) {
        const job = {
          id: 'pcjob-' + Date.now(),
          source: json.source,
          niche: json.niche,
          region: json.region,
          onlyUnder2000: json.onlyUnder2000 !== false,
          skippedGiants: json.skippedGiants || 0,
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
        pcToast(job.total > 0 ? `Знайдено ${job.total} магазинів із аудитом ✓` : 'Магазинів не знайдено — спробуйте іншу нішу');
      } else {
        pcToast(json?.error || `Помилка пошуку (HTTP ${res.status})`);
      }
    } catch {
      pcToast('Помилка зʼєднання з сервером — перевірте інтернет');
    } finally {
      pcState.scraping = false;
      renderPcClientJobs();
    }
  }

  function exportPcJobCsv(jobId) {
    const job = pcState.jobs.find(j => j.id === jobId);
    if (!job || !job.items?.length) return;
    const header = ['Назва', 'Платформа', 'Товарів', 'Оцінка /10', 'Косяки карток', 'Телефон', 'Telegram', 'Viber', 'Email', 'Instagram', 'Регіон', 'Сайт', 'Тестовий товар'];
    const escCsv = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const lines = [header.map(escCsv).join(',')];
    for (const s of job.items) {
      lines.push([s.name, s.platform, s.productCount ?? '', s.auditScore ?? '', s.mainDefect || s.pain || '', s.phone, s.telegram, s.viber, s.email, s.instagram, s.region, s.website, s.sampleProductUrl || ''].map(escCsv).join(','));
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

  // -------------------------------------------------------------------------
  // SETTINGS TEMPLATES MANAGER (6 MARKETPLACES × 10 VARIANTS)
  // -------------------------------------------------------------------------
  function openPcTemplatesModal(preselectMp = null) {
    if (!pcState.templates) pcState.templates = loadPcTemplates();
    if (preselectMp && DEFAULT_MP_TEMPLATES[preselectMp]) {
      showPcTemplatesEditorForMp(preselectMp);
    } else {
      pcState.editingTplMp = null;
      const listV = document.getElementById('pcTemplatesMpListView');
      const editV = document.getElementById('pcTemplatesEditorView');
      const foot = document.getElementById('pcTemplatesFooter');
      const title = document.getElementById('pcTemplatesModalTitle');
      if (listV) listV.style.display = 'block';
      if (editV) editV.style.display = 'none';
      if (foot) foot.style.display = 'none';
      if (title) title.textContent = 'Шаблони розсилок (6 × 10)';
    }
    if (typeof openModal === 'function') openModal('modalPcTemplates');
  }

  function showPcTemplatesEditorForMp(mpKey) {
    if (!pcState.templates) pcState.templates = loadPcTemplates();
    pcState.editingTplMp = mpKey;
    const listV = document.getElementById('pcTemplatesMpListView');
    const editV = document.getElementById('pcTemplatesEditorView');
    const foot = document.getElementById('pcTemplatesFooter');
    const title = document.getElementById('pcTemplatesModalTitle');
    const wrap = document.getElementById('pcTemplatesCardsContainer');

    if (listV) listV.style.display = 'none';
    if (editV) editV.style.display = 'block';
    if (foot) foot.style.display = 'block';
    if (title) title.textContent = PC_MP_META[mpKey]?.label || mpKey;

    const arr = pcState.templates[mpKey] || DEFAULT_MP_TEMPLATES[mpKey] || [];
    if (wrap) {
      wrap.innerHTML = arr.map((txt, idx) => `
        <div class="pc-tpl-card">
          <div class="pc-tpl-card-head">Варіант ${idx + 1}:</div>
          <textarea data-pc-tpl-idx="${idx}" rows="4">${pcEsc(txt)}</textarea>
        </div>`).join('');
    }
  }

  // -------------------------------------------------------------------------
  // STORE OUTREACH & LEVEL-2 GEMINI VISION AUDIT MODAL
  // -------------------------------------------------------------------------
  function applyStoreTemplateVariant(idx) {
    const st = pcState.activeStoreOutreach;
    if (!st) return;
    if (!pcState.templates) pcState.templates = loadPcTemplates();
    const mpKey = resolveStoreMarketplaceKey(st);
    const list = pcState.templates[mpKey] || DEFAULT_MP_TEMPLATES.prom_ua;
    const safeIdx = ((idx % list.length) + list.length) % list.length;
    pcState.activeStoreTplIdx = safeIdx;

    const ta = document.getElementById('pcStoreOutreachText');
    if (ta) ta.value = renderTemplateText(list[safeIdx], st);
    document.querySelectorAll('#pcStoreTplPicker .pc-tpl-num-btn').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.tplIdx) === safeIdx);
    });
  }

  function openPcStoreOutreachModal(store, autoRunDeepAudit = false) {
    if (!store) return;
    if (!pcState.templates) pcState.templates = loadPcTemplates();
    pcState.activeStoreOutreach = store;

    const titleEl = document.getElementById('pcStoreOutreachTitle');
    const metaEl = document.getElementById('pcStoreOutreachMeta');
    const scoreEl = document.getElementById('pcStoreAuditScoreBadge');
    const descEl = document.getElementById('pcStoreAuditDesc');
    const checkEl = document.getElementById('pcStoreAuditChecklist');
    const photoWrap = document.getElementById('pcStorePhotoPreviewWrap');
    const photoImg = document.getElementById('pcStorePhotoPreviewImg');
    const prodLink = document.getElementById('pcStoreProductLink');
    const pickerEl = document.getElementById('pcStoreTplPicker');
    const contactsBar = document.getElementById('pcStoreContactsBar');

    if (titleEl) titleEl.textContent = store.name || 'Магазин';
    const skuTxt = store.productCount !== null && store.productCount !== undefined ? `${store.productCount.toLocaleString('uk-UA')} товарів` : 'Каталог';
    if (metaEl) metaEl.textContent = `${store.platform || 'Маркетплейс'} · ${skuTxt} · ${store.region || 'Україна'}`;

    const hasScore = Number.isFinite(store.auditScore);
    if (scoreEl) {
      scoreEl.textContent = hasScore ? `${store.auditScore}/10` : 'Аудит';
      scoreEl.className = 'pc-audit-badge';
    }
    if (descEl) {
      const revStr = store.reviews ? ` · ${store.reviews} відгуків${store.rating ? ` (${store.rating})` : ''}` : '';
      const prodStr = store.auditedProductTitle ? ` Товар: «${store.auditedProductTitle}».` : '';
      const parts = [];
      if (store.photosCount !== null && store.photosCount !== undefined) parts.push(`Фото: ${store.photosCount} шт`);
      if (store.descLength !== null && store.descLength !== undefined) parts.push(`Опис: ${store.descLength} симв.`);
      if (store.specsCount !== null && store.specsCount !== undefined) parts.push(`Хар-к: ${store.specsCount}`);
      const statsStr = parts.length ? ` (${parts.join(' · ')})` : '';
      descEl.textContent = `${store.platform || 'Маркетплейс'}${store.productCount ? ` · ${store.productCount} товарів` : ''}${revStr}.${prodStr} ${store.mainDefect || 'Натисніть AI-Аудит для перевірки'}${statsStr}.`;
    }
    if (checkEl) checkEl.innerHTML = '';

    if (photoWrap && photoImg && prodLink) {
      if (store.samplePhotoUrl || store.sampleProductUrl) {
        photoWrap.style.display = 'flex';
        photoImg.src = store.samplePhotoUrl || '';
        photoImg.style.display = store.samplePhotoUrl ? 'block' : 'none';
        prodLink.href = pcSafeUrl(store.sampleProductUrl || store.website) || '#';
      } else {
        photoWrap.style.display = 'none';
      }
    }

    if (pickerEl) {
      pickerEl.innerHTML = Array.from({ length: 10 }, (_, i) =>
        `<button type="button" class="pc-tpl-num-btn" data-tpl-idx="${i}">${i + 1}</button>`
      ).join('');
    }

    if (contactsBar) {
      const pills = [];
      if (store.telegram) pills.push(`<a class="pc-contact-pill pc-contact-pill--tg" href="https://t.me/${pcEsc(store.telegram.replace(/^@/, ''))}" target="_blank" rel="noopener">TG ${pcEsc(store.telegram)}</a>`);
      else if (store.phone) {
        const cleanP = '+' + store.phone.replace(/[^\d]/g, '');
        if (cleanP.length >= 11) pills.push(`<a class="pc-contact-pill pc-contact-pill--tg" href="https://t.me/${pcEsc(cleanP)}" target="_blank" rel="noopener">TG по номеру</a>`);
      }
      if (store.viber) pills.push(`<a class="pc-contact-pill pc-contact-pill--viber" href="viber.html?num=${pcEsc(store.viber.replace(/[^\d]/g, ''))}" target="_blank" rel="noopener">Viber</a>`);
      if (store.phone) pills.push(`<a class="pc-contact-pill pc-contact-pill--tel" href="tel:${pcEsc(store.phone)}">${pcEsc(store.phone)}</a>`);
      if (store.email) pills.push(`<a class="pc-contact-pill pc-contact-pill--mail" href="mailto:${pcEsc(store.email)}">${pcEsc(store.email)}</a>`);
      if (store.instagram) pills.push(`<a class="pc-contact-pill" href="https://instagram.com/${pcEsc(store.instagram.replace(/^@/, ''))}" target="_blank" rel="noopener">IG ${pcEsc(store.instagram)}</a>`);
      const gSearch = 'https://www.google.com/search?q=' + encodeURIComponent(`"${store.name}" telegram OR instagram OR телефон`);
      pills.push(`<a class="pc-contact-pill" href="${pcEsc(gSearch)}" target="_blank" rel="noopener">Пошук TG/ФОП ↗</a>`);
      if (store.website) pills.push(`<a class="pc-contact-pill" href="${pcSafeUrl(store.website)}" target="_blank" rel="noopener">Магазин ↗</a>`);
      contactsBar.innerHTML = pills.join('');
    }

    // Pick a random variant 0..9 automatically so every message feels fresh!
    const randIdx = Math.floor(Math.random() * 10);
    applyStoreTemplateVariant(randIdx);

    if (typeof openModal === 'function') openModal('modalPcStoreOutreach');
    if (autoRunDeepAudit) runPcStoreDeepAudit();
  }

  async function runPcStoreDeepAudit() {
    const store = pcState.activeStoreOutreach;
    if (!store) return;
    const btn = document.getElementById('pcStoreDeepAuditBtn');
    const checkEl = document.getElementById('pcStoreAuditChecklist');
    const descEl = document.getElementById('pcStoreAuditDesc');
    const scoreEl = document.getElementById('pcStoreAuditScoreBadge');
    const ta = document.getElementById('pcStoreOutreachText');

    if (btn) { btn.disabled = true; btn.textContent = 'АНАЛІЗ...'; }
    if (checkEl) checkEl.innerHTML = '<div style="color:var(--muted);">Перевіряю картку та фото через AI-аудитор...</div>';

    try {
      const res = await fetch('/api/product-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'deep-audit', store })
      });
      const json = await res.json();
      const a = json?.audit;
      if (a) {
        if (scoreEl) {
          scoreEl.textContent = `${a.score}/10${a.visionUsed ? ' (Vision)' : ''}`;
          scoreEl.className = 'pc-audit-badge';
        }
        if (descEl) descEl.textContent = a.summary || '';
        if (checkEl) {
          const blocks = [];
          if (a.storeProfile) {
            blocks.push(`<div style="margin-bottom:8px;padding:8px 10px;background:var(--white);border:1px solid var(--border);border-radius:10px;"><strong style="color:var(--black);display:block;margin-bottom:2px;">ПРО МАГАЗИН:</strong>${pcEsc(a.storeProfile)}</div>`);
          }
          if (a.verdictBadge || a.verdictReason) {
            blocks.push(`<div class="pc-verdict-box" style="margin-bottom:8px;"><div class="pc-verdict-title">ВЕРДИКТ: ${pcEsc(a.verdictBadge || 'ВАРТО ПИСАТИ')}</div><div>${pcEsc(a.verdictReason || '')}</div></div>`);
          }
          if (Array.isArray(a.checklist)) {
            blocks.push(a.checklist.map(c => `<div style="margin-bottom:4px;">• ${pcEsc(c)}</div>`).join(''));
          }
          checkEl.innerHTML = blocks.join('');
        }
        if (ta && a.readyPitch) ta.value = a.readyPitch;
        pcHaptic('success');
        pcToast(a.aiPowered ? 'Глибокий AI-аудит готовий ✓' : 'Детальний аудит готовий ✓');
      }
    } catch {
      if (checkEl) checkEl.innerHTML = '<div style="color:#dc2626;">Не вдалося виконати AI-аудит.</div>';
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'AI-АУДИТ'; }
    }
  }

  function initProductCardsModule() {
    loadPcJobsLocal();
    pcState.templates = loadPcTemplates();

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
    document.getElementById('pcOnlyUnder2000Btn')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      pcState.onlyUnder2000 = !pcState.onlyUnder2000;
      btn.classList.toggle('active', pcState.onlyUnder2000);
      pcHaptic('light');
    });
    document.getElementById('pcScrapeLimitSeg')?.addEventListener('click', (e) => {
      const b = e.target.closest('.pc-limit-btn');
      if (!b) return;
      pcState.selectedLimit = Number(b.dataset.val) || 25;
      pcHaptic('light');
      document.querySelectorAll('#pcScrapeLimitSeg .pc-limit-btn').forEach(x => x.classList.toggle('active', x === b));
    });
    document.getElementById('pcSubmitScrapeBtn')?.addEventListener('click', runPcClientSearch);

    // Profile Marketplace Templates buttons (direct click opens that marketplace's 10 variants)
    document.getElementById('pcProfileTemplatesGrid')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pc-tpl-mp]');
      if (!btn) return;
      pcHaptic('light');
      openPcTemplatesModal(btn.dataset.pcTplMp);
    });
    document.getElementById('pcTemplatesMpList')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pc-tpl-mp]');
      if (!btn) return;
      pcHaptic('light');
      showPcTemplatesEditorForMp(btn.dataset.pcTplMp);
    });
    document.getElementById('pcTemplatesBackBtn')?.addEventListener('click', () => {
      pcHaptic('light');
      openPcTemplatesModal(null);
    });
    document.getElementById('pcTemplatesResetMpBtn')?.addEventListener('click', () => {
      const mp = pcState.editingTplMp;
      if (!mp || !DEFAULT_MP_TEMPLATES[mp]) return;
      pcState.templates[mp] = DEFAULT_MP_TEMPLATES[mp].slice();
      savePcTemplates(pcState.templates);
      showPcTemplatesEditorForMp(mp);
      pcToast('Скинуто до 10 стандартних варіантів ✓');
    });
    document.getElementById('pcTemplatesSaveBtn')?.addEventListener('click', () => {
      const mp = pcState.editingTplMp;
      if (!mp) return;
      const areas = [...document.querySelectorAll('#pcTemplatesCardsContainer textarea[data-pc-tpl-idx]')];
      pcState.templates[mp] = areas.map((ta, i) => ta.value.trim() || DEFAULT_MP_TEMPLATES[mp][i]);
      savePcTemplates(pcState.templates);
      pcHaptic('success');
      pcToast(`Збережено 10 варіантів для ${PC_MP_META[mp]?.label || mp} ✓`);
      openPcTemplatesModal(null);
    });

    // Store Outreach modal buttons
    document.getElementById('pcStoreTplPicker')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.pc-tpl-num-btn');
      if (!btn) return;
      pcHaptic('light');
      applyStoreTemplateVariant(Number(btn.dataset.tplIdx) || 0);
    });
    document.getElementById('pcStoreRandomTplBtn')?.addEventListener('click', () => {
      pcHaptic('light');
      applyStoreTemplateVariant((pcState.activeStoreTplIdx + 1 + Math.floor(Math.random() * 8)) % 10);
    });
    document.getElementById('pcStoreDeepAuditBtn')?.addEventListener('click', () => {
      pcHaptic('medium');
      runPcStoreDeepAudit();
    });
    document.getElementById('pcStoreSendDirectBtn')?.addEventListener('click', async () => {
      const st = pcState.activeStoreOutreach;
      const text = document.getElementById('pcStoreOutreachText')?.value || '';
      if (!st) return;
      try { if (text) await navigator.clipboard.writeText(text); } catch {}
      addPcItemToCrm(st, true);
      pcToast('Текст скопійовано! Відкриваю чат...');
      if (st.telegram) {
        pcOpenUrl(`https://t.me/${st.telegram.replace(/^@/, '')}`);
      } else if (st.phone) {
        const cleanDigits = st.phone.replace(/[^\d]/g, '');
        if (cleanDigits.length >= 10) pcOpenUrl(`https://t.me/+${cleanDigits}`);
        else if (st.viber) pcOpenUrl(`viber.html?num=${encodeURIComponent(st.viber.replace(/[^\d]/g, ''))}`);
      } else if (st.viber) {
        pcOpenUrl(`viber.html?num=${encodeURIComponent(st.viber.replace(/[^\d]/g, ''))}`);
      } else if (st.email) {
        window.location.href = `mailto:${st.email}?subject=${encodeURIComponent('Пропозиція по каталогу ' + st.name)}&body=${encodeURIComponent(text)}`;
      } else if (st.website) {
        pcOpenUrl(st.website);
      }
    });
    document.getElementById('pcStoreCopyOnlyBtn')?.addEventListener('click', async () => {
      const st = pcState.activeStoreOutreach;
      const text = document.getElementById('pcStoreOutreachText')?.value || '';
      try { if (text) await navigator.clipboard.writeText(text); } catch {}
      if (st) addPcItemToCrm(st, true);
      pcHaptic('success');
      pcToast('Текст скопійовано та додано в CRM ✓');
    });

    // Client cards accordion & row actions
    document.getElementById('pcScrapeJobsList')?.addEventListener('click', (e) => {
      const jobAct = e.target.closest('[data-pc-job-act]');
      if (jobAct) {
        e.stopPropagation();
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
      const toggleJob = e.target.closest('[data-pc-toggle-job]');
      if (toggleJob) {
        const jid = toggleJob.dataset.pcToggleJob;
        if (pcState.openJobs.has(jid)) pcState.openJobs.delete(jid);
        else pcState.openJobs.add(jid);
        renderPcClientJobs();
        return;
      }
      const cliAct = e.target.closest('[data-pc-client-act]');
      if (cliAct) {
        const job = pcState.jobs.find(j => j.id === cliAct.dataset.jobId);
        const st = job?.items?.find(x => x.id === cliAct.dataset.itemId);
        if (!st) return;
        const act = cliAct.dataset.pcClientAct;
        if (act === 'outreach' || act === 'ai-offer') openPcStoreOutreachModal(st, false);
        else if (act === 'deep-audit') openPcStoreOutreachModal(st, true);
        else if (act === 'crm') addPcItemToCrm(st, true);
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
