// ==========================================================================
// AgroClima Stat — Lógica Agrometeorológica, Cache IndexedDB e PWA Offline
// ==========================================================================

const STORAGE_KEYS = {
  cities: "agroclima-stat-cities",
  legacyCities: "agroclima_cities",
  theme: "agroclima-stat-theme",
  soilTexture: "agroclima-stat-soil-texture",
  iosHintDismissed: "agroclima-stat-ios-hint-dismissed"
};

const IDB_CONFIG = {
  dbName: "agroclima-stat-db",
  storeName: "snapshots",
  version: 1,
  maxCities: 10
};

const FETCH_TIMEOUT_MS = 5500;

// Estações agrícolas padrão
const DEFAULT_CITIES = [
  { name: "Irecê - BA", lat: -11.3042, lon: -41.8558 },
  { name: "Ibititá - BA", lat: -11.5472, lon: -41.9756 },
  { name: "Barreiras - BA", lat: -12.1528, lon: -44.9900 },
  { name: "Petrolina - PE", lat: -9.3891, lon: -40.5030 },
  { name: "Luís Eduardo Magalhães - BA", lat: -12.0964, lon: -45.7869 }
];

// Limiares volumétricos de referência por textura do solo (FAO-56 Tabela 19, em m³/m³)
const SOIL_TEXTURE_PROFILES = {
  sandy: {
    label: "Arenoso",
    wp: 0.05,
    optLow: 0.09,
    fc: 0.16,
    note: "Retenção baixa (CC ~0,12–0,16 m³/m³); exige regas mais frequentes e menores."
  },
  loam: {
    label: "Médio",
    wp: 0.12,
    optLow: 0.18,
    fc: 0.28,
    note: "Equilíbrio de retenção e drenagem (CC ~0,22–0,28 m³/m³)."
  },
  clay: {
    label: "Argiloso",
    wp: 0.22,
    optLow: 0.28,
    fc: 0.38,
    note: "Alta retenção (CC ~0,32–0,38 m³/m³); abaixo de 0,22 m³/m³ água fica indisponível."
  }
};

// Catálogo de culturas e parâmetros agroclimáticos
const CROPS_CATALOG = [
  {
    id: "citros",
    name: "Limão e Laranja (Citros)",
    category: "Fruticultura",
    tMin: 20,
    tMax: 32,
    waterNeedMm90d: 250,
    droughtTolerance: "Média",
    notes: "Excelente resposta a alporquia e mudas aclimatadas; em períodos secos, cobertura morta e rega localizada mantêm a florada."
  },
  {
    id: "manga",
    name: "Manga",
    category: "Fruticultura",
    tMin: 22,
    tMax: 34,
    waterNeedMm90d: 180,
    droughtTolerance: "Alta",
    notes: "Adapta-se muito bem ao semiárido; um estresse hídrico moderado antes da floração estimula frutos mais doces."
  },
  {
    id: "goiaba",
    name: "Goiaba",
    category: "Fruticultura",
    tMin: 20,
    tMax: 32,
    waterNeedMm90d: 220,
    droughtTolerance: "Média-Alta",
    notes: "Rústica e com ótimo pegamento por alporquia; responde rápido à adubação orgânica e irrigação complementar."
  },
  {
    id: "maracuja",
    name: "Maracujá",
    category: "Fruticultura",
    tMin: 21,
    tMax: 32,
    waterNeedMm90d: 260,
    droughtTolerance: "Média",
    notes: "Exige alta insolação e solo bem drenado; pede proteção contra ventos fortes e rega constante."
  },
  {
    id: "uva",
    name: "Uva (Videira)",
    category: "Fruticultura",
    tMin: 20,
    tMax: 33,
    waterNeedMm90d: 200,
    droughtTolerance: "Média-Alta",
    notes: "Baixa umidade relativa reduz doenças fúngicas; estacas enraizadas elevam o teor de açúcar sob sol pleno."
  },
  {
    id: "feijao",
    name: "Feijão e Milho",
    category: "Grãos",
    tMin: 18,
    tMax: 30,
    waterNeedMm90d: 280,
    droughtTolerance: "Baixa-Média",
    notes: "Ideais para a janela chuvosa; exigem umidade regular no solo durante o florescimento e enchimento de grãos."
  },
  {
    id: "mandioca",
    name: "Mandioca e Mamona",
    category: "Raízes / Oleaginosas",
    tMin: 20,
    tMax: 35,
    waterNeedMm90d: 140,
    droughtTolerance: "Muito Alta",
    notes: "Altíssima resistência à estiagem e ao déficit hídrico elevado, aproveitando qualquer recarga de chuva no solo."
  },
  {
    id: "cebola",
    name: "Cebola e Hortaliças",
    category: "Horticultura",
    tMin: 16,
    tMax: 28,
    waterNeedMm90d: 240,
    droughtTolerance: "Baixa",
    notes: "Tradição regional com irrigação; prefere temperaturas amenas à noite e controle rigoroso da lâmina de água."
  },
  {
    id: "milho",
    name: "Milho Verde",
    category: "Grãos",
    tMin: 20,
    tMax: 30,
    waterNeedMm90d: 300,
    droughtTolerance: "Baixa",
    notes: "Exige boa umidade no solo durante o pendoamento e enchimento de grãos; prefere solos férteis."
  },
  {
    id: "tomate",
    name: "Tomate",
    category: "Horticultura",
    tMin: 18,
    tMax: 27,
    waterNeedMm90d: 320,
    droughtTolerance: "Baixa",
    notes: "Exige irrigação regular e solo bem drenado; sensível a excesso de umidade foliar e oscilações bruscas de água."
  }
];

const CROP_CATEGORIES = ["Todas", "Fruticultura", "Grãos", "Horticultura", "Raízes"];

// Estado global da aplicação
let savedCities = loadSavedCities();
let cachedCityKeys = new Set();
let currentCity = savedCities[0];
let activeSnapshot = null; // { cityKey, name, lat, lon, fetchedAt, daily, hourly, current, source }
let selectedCrop = CROPS_CATALOG[0];
let activeCropCategory = "Todas";
let selectedSoilTexture = loadSoilTexture();
let lastComputedStats = null;
let lastComputedWindowSeries = null;

// Instâncias dos gráficos Chart.js v4
let tempChartInstance = null;
let waterChartInstance = null;
let histChartInstance = null;

// Controle de UI / PWA
let deferredInstallPrompt = null;
let toastTimer = null;
let isLoadingData = false;

// ==========================================================================
// Helpers de armazenamento local e IndexedDB
// ==========================================================================

function getCityKey(lat, lon) {
  return `${Number(lat).toFixed(3)}_${Number(lon).toFixed(3)}`;
}

function loadSavedCities() {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEYS.cities) ||
      localStorage.getItem(STORAGE_KEYS.legacyCities);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (_) {}
  return [...DEFAULT_CITIES];
}

function persistSavedCities() {
  try {
    localStorage.setItem(STORAGE_KEYS.cities, JSON.stringify(savedCities));
  } catch (_) {}
}

function loadSoilTexture() {
  try {
    const val = localStorage.getItem(STORAGE_KEYS.soilTexture);
    if (val && SOIL_TEXTURE_PROFILES[val]) return val;
  } catch (_) {}
  return "loam";
}

function openClimateDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB indisponível"));
      return;
    }
    const req = indexedDB.open(IDB_CONFIG.dbName, IDB_CONFIG.version);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(IDB_CONFIG.storeName)) {
        const store = db.createObjectStore(IDB_CONFIG.storeName, { keyPath: "cityKey" });
        store.createIndex("fetchedAt", "fetchedAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveSnapshotToIDB(snapshot) {
  try {
    const db = await openClimateDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_CONFIG.storeName, "readwrite");
      const store = tx.objectStore(IDB_CONFIG.storeName);
      store.put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // Mantém no máximo IDB_CONFIG.maxCities municípios mais recentes (LRU)
    const all = await getAllSnapshotsFromIDB();
    if (all.length > IDB_CONFIG.maxCities) {
      all.sort((a, b) => (b.fetchedAt || 0) - (a.fetchedAt || 0));
      const toDelete = all.slice(IDB_CONFIG.maxCities);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_CONFIG.storeName, "readwrite");
        const store = tx.objectStore(IDB_CONFIG.storeName);
        toDelete.forEach((item) => store.delete(item.cityKey));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    db.close();
    await refreshCachedCityKeys();

    // Solicita armazenamento persistente silenciosamente
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persisted().then((already) => {
        if (!already) navigator.storage.persist().catch(() => {});
      }).catch(() => {});
    }
  } catch (err) {
    console.warn("Não foi possível salvar snapshot no IndexedDB:", err);
  }
}

async function getSnapshotFromIDB(cityKey) {
  try {
    const db = await openClimateDB();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_CONFIG.storeName, "readonly");
      const req = tx.objectStore(IDB_CONFIG.storeName).get(cityKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch (_) {
    return null;
  }
}

async function getAllSnapshotsFromIDB() {
  try {
    const db = await openClimateDB();
    const records = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_CONFIG.storeName, "readonly");
      const req = tx.objectStore(IDB_CONFIG.storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return records;
  } catch (_) {
    return [];
  }
}

async function refreshCachedCityKeys() {
  const all = await getAllSnapshotsFromIDB();
  cachedCityKeys = new Set(all.map((item) => item.cityKey));
  renderQuickCities();
}

// ==========================================================================
// Inicialização da página
// ==========================================================================

document.addEventListener("DOMContentLoaded", async () => {
  initThemeToggle();
  initSoilTextureSelector();
  initPwaInstallUI();
  registerServiceWorker();
  renderCropCategoryFilters();
  await refreshCachedCityKeys();

  document.getElementById("searchBtn").addEventListener("click", handleCitySearch);
  document.getElementById("citySearchInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleCitySearch();
  });
  document.getElementById("saveCityBtn").addEventListener("click", saveCurrentCity);
  document.getElementById("windowSelect").addEventListener("change", () => updateDashboard(false));
  document.getElementById("refreshDataBtn").addEventListener("click", () => {
    loadClimateData(currentCity.lat, currentCity.lon, currentCity.name, true);
  });

  window.addEventListener("online", () => {
    showToast("Conexão restabelecida. Atualizando estação ativa...");
    loadClimateData(currentCity.lat, currentCity.lon, currentCity.name, true);
  });

  window.addEventListener("offline", () => {
    showToast("Sem internet. Exibindo dados salvos localmente quando disponíveis.");
    if (activeSnapshot) {
      updateConnectivityUI("offline-cache", activeSnapshot.fetchedAt);
    }
  });

  // Carrega dados da cidade inicial
  loadClimateData(currentCity.lat, currentCity.lon, currentCity.name, false);
});

// ==========================================================================
// Tema (Modo Noturno / Modo Campo Alto Contraste)
// ==========================================================================

function isFieldThemeActive() {
  return document.documentElement.getAttribute("data-theme") === "field";
}

function applyTheme(themeName) {
  const isField = themeName === "field";
  if (isField) {
    document.documentElement.setAttribute("data-theme", "field");
  } else {
    document.documentElement.removeAttribute("data-theme");
  }

  try {
    localStorage.setItem(STORAGE_KEYS.theme, isField ? "field" : "dark");
  } catch (_) {}

  const meta = document.getElementById("themeColorMeta");
  if (meta) meta.setAttribute("content", isField ? "#f6f7f4" : "#0c1311");

  const btn = document.getElementById("themeToggleBtn");
  const icon = document.getElementById("themeToggleIcon");
  const label = document.getElementById("themeToggleLabel");
  if (btn && icon && label) {
    btn.setAttribute("aria-pressed", String(isField));
    icon.textContent = isField ? "☾" : "☀";
    label.textContent = isField ? "Modo Noturno" : "Modo Campo";
  }

  // Reaplica cores de alto contraste nos gráficos sem recriar instâncias
  if (lastComputedWindowSeries && tempChartInstance) {
    syncChartsTheme();
  }
}

function initThemeToggle() {
  const btn = document.getElementById("themeToggleBtn");
  applyTheme(isFieldThemeActive() ? "field" : "dark");
  if (btn) {
    btn.addEventListener("click", () => {
      applyTheme(isFieldThemeActive() ? "dark" : "field");
    });
  }
}

// ==========================================================================
// Seletor de Textura do Solo (FAO-56)
// ==========================================================================

function initSoilTextureSelector() {
  const container = document.getElementById("soilTextureSelector");
  if (!container) return;

  const buttons = container.querySelectorAll(".texture-btn");
  const syncButtons = () => {
    buttons.forEach((btn) => {
      const isSelected = btn.dataset.texture === selectedSoilTexture;
      btn.setAttribute("aria-checked", String(isSelected));
    });
  };

  syncButtons();

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const tex = btn.dataset.texture;
      if (!SOIL_TEXTURE_PROFILES[tex]) return;
      selectedSoilTexture = tex;
      try {
        localStorage.setItem(STORAGE_KEYS.soilTexture, tex);
      } catch (_) {}
      syncButtons();
      if (activeSnapshot) {
        renderFieldIndicators(activeSnapshot);
      }
    });
  });
}

// ==========================================================================
// Toast, PWA Install e Service Worker
// ==========================================================================

function showToast(message, durationMs = 3600) {
  const el = document.getElementById("appToast");
  if (!el) return;
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add("hidden");
  }, durationMs);
}

function initPwaInstallUI() {
  const installBtn = document.getElementById("installPwaBtn");

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (installBtn) {
      installBtn.classList.remove("hidden");
      installBtn.classList.add("inline-flex");
    }
  });

  if (installBtn) {
    installBtn.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") {
        showToast("AgroClima Stat instalado para acesso offline.");
      }
      deferredInstallPrompt = null;
      installBtn.classList.add("hidden");
      installBtn.classList.remove("inline-flex");
    });
  }

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (installBtn) {
      installBtn.classList.add("hidden");
      installBtn.classList.remove("inline-flex");
    }
  });

  // Dica dispensável para iOS Safari fora do modo standalone
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean(window.navigator.standalone);
  let dismissed = false;
  try {
    dismissed = localStorage.getItem(STORAGE_KEYS.iosHintDismissed) === "1";
  } catch (_) {}

  const iosHint = document.getElementById("iosInstallHint");
  const dismissBtn = document.getElementById("dismissIosHintBtn");
  if (isIos && !isStandalone && !dismissed && iosHint) {
    iosHint.classList.remove("hidden");
  }
  if (dismissBtn && iosHint) {
    dismissBtn.addEventListener("click", () => {
      iosHint.classList.add("hidden");
      try {
        localStorage.setItem(STORAGE_KEYS.iosHintDismissed, "1");
      } catch (_) {}
    });
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const isSecure =
    window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!isSecure) return;

  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js", { scope: "./" });
      let refreshing = false;

      const showUpdateBanner = (worker) => {
        const banner = document.getElementById("swUpdateBanner");
        const updateBtn = document.getElementById("swUpdateBtn");
        if (!banner || !updateBtn || !worker) return;
        banner.classList.remove("hidden");
        updateBtn.onclick = () => {
          navigator.serviceWorker.addEventListener("controllerchange", () => {
            if (refreshing) return;
            refreshing = true;
            window.location.reload();
          });
          worker.postMessage({ type: "SKIP_WAITING" });
        };
      };

      if (registration.waiting) {
        showUpdateBanner(registration.waiting);
      }

      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            showUpdateBanner(installing);
          }
        });
      });
    } catch (err) {
      console.warn("Falha ao registrar Service Worker:", err);
    }
  });
}

// ==========================================================================
// Cidades Rápidas e Busca com Timeout
// ==========================================================================

function renderQuickCities() {
  const container = document.getElementById("quickCitiesContainer");
  if (!container) return;
  container.innerHTML = "";

  savedCities.forEach((city) => {
    const isActive = city.name === currentCity.name;
    const key = getCityKey(city.lat, city.lon);
    const hasOfflineCache = cachedCityKeys.has(key);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `min-h-10 px-3 py-1.5 rounded-full text-xs font-semibold transition shrink-0 inline-flex items-center gap-1.5 ${
      isActive ? "chip-btn-active" : "chip-btn"
    }`;
    btn.title = hasOfflineCache
      ? `${city.name} (salvo para consulta offline)`
      : `${city.name} (requer conexão na primeira consulta)`;

    const dotHtml = hasOfflineCache
      ? `<span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-label="Salvo offline"></span>`
      : "";
    btn.innerHTML = `${dotHtml}<span>${escapeHtml(city.name)}</span>`;

    btn.addEventListener("click", () => {
      currentCity = city;
      renderQuickCities();
      loadClimateData(city.lat, city.lon, city.name, false);
    });
    container.appendChild(btn);
  });
}

async function fetchJsonWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function handleCitySearch() {
  const input = document.getElementById("citySearchInput");
  const rawQuery = input.value.trim();
  if (!rawQuery) return;

  if (!navigator.onLine) {
    showToast("Sem internet para buscar novos municípios. Selecione uma cidade com ponto verde já salva.");
    return;
  }

  const cleanName = rawQuery.split(/[-,/]/)[0].trim();

  try {
    document.getElementById("activeLocationTitle").textContent = `Buscando "${rawQuery}"...`;
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanName)}&count=5&language=pt&format=json`;
    const data = await fetchJsonWithTimeout(url, FETCH_TIMEOUT_MS);

    if (!data.results || data.results.length === 0) {
      document.getElementById("activeLocationTitle").textContent = currentCity.name;
      showToast("Município não encontrado. Digite apenas o nome da cidade (ex: Ibititá).");
      return;
    }

    const place = data.results[0];
    const stateAbbr = place.admin1 ? ` - ${place.admin1}` : "";
    const formattedName = `${place.name}${stateAbbr}`;

    currentCity = {
      name: formattedName,
      lat: place.latitude,
      lon: place.longitude
    };

    input.value = "";
    renderQuickCities();
    loadClimateData(currentCity.lat, currentCity.lon, currentCity.name, true);
  } catch (err) {
    console.warn("Erro ao buscar cidade:", err);
    document.getElementById("activeLocationTitle").textContent = currentCity.name;
    showToast("Não foi possível consultar o serviço de busca agora. Tente novamente.");
  }
}

function saveCurrentCity() {
  const exists = savedCities.some(
    (c) => c.name.toLowerCase() === currentCity.name.toLowerCase()
  );
  if (!exists) {
    savedCities.push({ ...currentCity });
    persistSavedCities();
    renderQuickCities();
    showToast(`${currentCity.name} salvo nos atalhos.`);
  } else {
    showToast(`${currentCity.name} já está nos seus atalhos.`);
  }
}

// ==========================================================================
// Consulta Open-Meteo com Fallback Inteligente via IndexedDB
// ==========================================================================

function buildForecastUrl(lat, lon, includeHourly = true) {
  const base =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,et0_fao_evapotranspiration` +
    `&timezone=auto&past_days=92&forecast_days=14`;
  if (!includeHourly) return base;
  return (
    base +
    `&hourly=vapour_pressure_deficit,soil_moisture_0_to_1cm,soil_moisture_9_to_27cm,soil_moisture_27_to_81cm` +
    `&current=vapour_pressure_deficit`
  );
}

async function loadClimateData(lat, lon, label, forceNetwork = false) {
  if (isLoadingData) return;
  isLoadingData = true;
  setRefreshLoading(true);

  const cityKey = getCityKey(lat, lon);
  document.getElementById("activeLocationTitle").textContent = label;
  updateConnectivityUI("loading", null);

  // Carrega snapshot prévio imediatamente para evitar tela vazia em conexão lenta
  const cachedRecord = await getSnapshotFromIDB(cityKey);
  if (cachedRecord && !forceNetwork) {
    activeSnapshot = { ...cachedRecord, source: "cache-preview" };
    updateDashboard(false);
  }

  try {
    if (!navigator.onLine) {
      throw new Error("Offline");
    }

    let data;
    try {
      data = await fetchJsonWithTimeout(buildForecastUrl(lat, lon, true), FETCH_TIMEOUT_MS);
    } catch (err) {
      // Fallback caso o endpoint recuse alguma variável horária com HTTP 400
      if (String(err.message).includes("HTTP 400")) {
        data = await fetchJsonWithTimeout(buildForecastUrl(lat, lon, false), FETCH_TIMEOUT_MS);
      } else {
        throw err;
      }
    }

    if (!data || !data.daily || !Array.isArray(data.daily.time)) {
      throw new Error("Resposta incompleta da API");
    }

    const snapshot = {
      cityKey,
      name: label,
      lat,
      lon,
      fetchedAt: Date.now(),
      timezone: data.timezone || "auto",
      daily: data.daily,
      hourly: data.hourly || null,
      current: data.current || null
    };

    await saveSnapshotToIDB(snapshot);
    activeSnapshot = { ...snapshot, source: "online" };
    updateConnectivityUI("online", snapshot.fetchedAt);
    updateDashboard(false);
  } catch (err) {
    console.warn("Falha de rede/API; tentando fallback IndexedDB:", err);

    if (cachedRecord) {
      activeSnapshot = { ...cachedRecord, source: "offline-cache" };
      updateConnectivityUI("offline-cache", cachedRecord.fetchedAt);
      updateDashboard(false);
      if (forceNetwork) {
        showToast("Sem resposta da rede. Mantendo a última consulta salva.");
      }
    } else {
      updateConnectivityUI("offline-empty", null);
      document.getElementById("activeLocationMeta").textContent =
        `Sem sinal para baixar ${label}. Escolha uma cidade com ponto verde já salva offline ou conecte-se para a primeira consulta.`;
      showToast(`Sem dados offline salvos para ${label}.`);
    }
  } finally {
    isLoadingData = false;
    setRefreshLoading(false);
  }
}

function setRefreshLoading(loading) {
  const btn = document.getElementById("refreshDataBtn");
  const label = document.getElementById("refreshBtnLabel");
  if (btn) btn.disabled = loading;
  if (label) label.textContent = loading ? "Atualizando..." : "Atualizar";
}

function updateConnectivityUI(state, fetchedAt) {
  const badge = document.getElementById("connectivityBadge");
  const text = document.getElementById("connectivityText");
  const offlineBanner = document.getElementById("offlineCacheBanner");
  if (!badge || !text || !offlineBanner) return;

  badge.classList.remove("status-good", "status-warn", "status-danger", "status-neutral");
  offlineBanner.classList.add("hidden");

  if (state === "loading") {
    badge.classList.add("status-neutral");
    text.textContent = "Sincronizando...";
    return;
  }

  if (state === "online") {
    badge.classList.add("status-good");
    text.textContent = `Online • ${formatTimeBR(fetchedAt)}`;
    return;
  }

  if (state === "offline-cache") {
    badge.classList.add("status-warn");
    text.textContent = "Modo offline (cache)";
    offlineBanner.textContent = `Exibindo última consulta salva em ${formatDateTimeBR(fetchedAt)}.`;
    offlineBanner.classList.remove("hidden");
    return;
  }

  badge.classList.add("status-danger");
  text.textContent = "Sem conexão e sem cache";
}

// ==========================================================================
// Atualização do Painel Principal
// ==========================================================================

function updateDashboard(cropOnly = false) {
  if (!activeSnapshot || !activeSnapshot.daily) return;

  const rawDaily = activeSnapshot.daily;
  const windowType = document.getElementById("windowSelect").value;

  // Determina a data de hoje usando a estação (ou data local do aparelho)
  const todayIso =
    (activeSnapshot.current && activeSnapshot.current.time
      ? activeSnapshot.current.time.slice(0, 10)
      : getLocalIsoDate());

  let todayIdx = rawDaily.time.findIndex((d) => d >= todayIso);
  if (todayIdx === -1) {
    todayIdx = Math.max(0, rawDaily.time.length - 14);
  }

  let startIdx = 0;
  let endIdx = rawDaily.time.length;

  if (windowType === "past90") {
    startIdx = Math.max(0, todayIdx - 90);
    endIdx = Math.min(rawDaily.time.length, todayIdx + 1);
  } else if (windowType === "past30") {
    startIdx = Math.max(0, todayIdx - 30);
    endIdx = Math.min(rawDaily.time.length, todayIdx + 1);
  } else if (windowType === "forecast14") {
    startIdx = todayIdx;
    endIdx = rawDaily.time.length;
  }

  const dates = [];
  const isoDates = [];
  const tMax = [];
  const tMin = [];
  const tMean = [];
  const rain = [];
  const et0 = [];

  for (let i = startIdx; i < endIdx; i++) {
    const maxVal = rawDaily.temperature_2m_max[i];
    const minVal = rawDaily.temperature_2m_min[i];
    if (maxVal === null || maxVal === undefined || minVal === null || minVal === undefined) {
      continue;
    }

    const rawMean = rawDaily.temperature_2m_mean ? rawDaily.temperature_2m_mean[i] : null;
    const meanVal = rawMean !== null && rawMean !== undefined ? rawMean : (maxVal + minVal) / 2;

    isoDates.push(rawDaily.time[i]);
    dates.push(formatDateBR(rawDaily.time[i]));
    tMax.push(Number(maxVal.toFixed(1)));
    tMin.push(Number(minVal.toFixed(1)));
    tMean.push(Number(meanVal.toFixed(1)));
    rain.push(Number((rawDaily.precipitation_sum[i] || 0).toFixed(1)));
    et0.push(Number((rawDaily.et0_fao_evapotranspiration[i] || 0).toFixed(2)));
  }

  if (dates.length === 0) return;

  const todayPositionInWindow = isoDates.findIndex((d) => d >= todayIso);
  const stats = calculateDescriptiveStats(tMean, tMax, tMin, rain, et0);

  lastComputedStats = stats;
  lastComputedWindowSeries = {
    dates,
    isoDates,
    tMax,
    tMean,
    tMin,
    rain,
    et0,
    todayPositionInWindow
  };

  if (cropOnly) {
    renderCropRecommendations(stats, tMean);
    updateCropChartsInPlace(lastComputedWindowSeries);
    return;
  }

  renderFieldIndicators(activeSnapshot);
  renderStatsCards(stats, dates.length);
  renderCropRecommendations(stats, tMean);
  renderOrUpdateCharts(lastComputedWindowSeries);
  renderMonthlyHistory(rawDaily);
}

// ==========================================================================
// Indicadores Imediatos de Campo: VPD e Umidade do Solo (Open-Meteo Hourly)
// ==========================================================================

function findNearestHourlyIndex(times, refIsoHour) {
  if (!Array.isArray(times) || times.length === 0) return -1;
  let bestIdx = times.length - 1;
  for (let i = 0; i < times.length; i++) {
    if (times[i] >= refIsoHour) {
      bestIdx = i;
      break;
    }
  }
  return bestIdx;
}

function getLatestNonNullNear(arr, centerIdx, maxRadius = 24) {
  if (!Array.isArray(arr) || centerIdx < 0) return null;
  if (arr[centerIdx] !== null && arr[centerIdx] !== undefined) return arr[centerIdx];
  for (let offset = 1; offset <= maxRadius; offset++) {
    if (centerIdx - offset >= 0 && arr[centerIdx - offset] !== null && arr[centerIdx - offset] !== undefined) {
      return arr[centerIdx - offset];
    }
    if (centerIdx + offset < arr.length && arr[centerIdx + offset] !== null && arr[centerIdx + offset] !== undefined) {
      return arr[centerIdx + offset];
    }
  }
  return null;
}

function computeAverageSlice(arr, startIdx, endIdx) {
  if (!Array.isArray(arr)) return null;
  let sum = 0;
  let count = 0;
  const s = Math.max(0, startIdx);
  const e = Math.min(arr.length, endIdx);
  for (let i = s; i < e; i++) {
    if (arr[i] !== null && arr[i] !== undefined) {
      sum += arr[i];
      count++;
    }
  }
  return count > 0 ? sum / count : null;
}

function classifyVpd(vpd) {
  if (vpd < 0.4) {
    return {
      cls: "status-info",
      badge: "~ Risco fúngico",
      guidance: "Ar muito úmido (< 0,4 kPa): transpiração baixa e maior risco de molhamento foliar e fungos."
    };
  }
  if (vpd < 0.8) {
    return {
      cls: "status-good",
      badge: "✓ Conforto úmido",
      guidance: "Faixa segura (0,4–0,8 kPa): ótima para mudas, pegamento inicial e cultivo protegido."
    };
  }
  if (vpd <= 1.2) {
    return {
      cls: "status-good",
      badge: "✓ Zona ótima",
      guidance: "Faixa ideal (0,8–1,2 kPa): transpiração ativa e absorção equilibrada de água e nutrientes."
    };
  }
  if (vpd <= 1.6) {
    return {
      cls: "status-warn",
      badge: "▲ Demanda moderada",
      guidance: "Ar mais seco (1,2–1,6 kPa): adequado para culturas maduras se houver umidade no solo."
    };
  }
  return {
    cls: "status-danger",
    badge: "! Estresse alto",
    guidance: "Demanda atmosférica intensa (> 1,6 kPa): risco de fechamento estomático; evite pulverizar nas horas quentes."
  };
}

function classifySoilMoisture(val, textureKey) {
  const profile = SOIL_TEXTURE_PROFILES[textureKey] || SOIL_TEXTURE_PROFILES.loam;
  if (val <= profile.wp) {
    return {
      cls: "status-danger",
      badge: "! Ponto crítico",
      guidance: `Solo ${profile.label.toLowerCase()} muito seco (≤ ${profile.wp.toFixed(2)} m³/m³). ${profile.note}`
    };
  }
  if (val < profile.optLow) {
    return {
      cls: "status-warn",
      badge: "▲ Atenção / irrigar",
      guidance: `Umidade reduzida para solo ${profile.label.toLowerCase()}. ${profile.note}`
    };
  }
  if (val <= profile.fc) {
    return {
      cls: "status-good",
      badge: "✓ Umidade adequada",
      guidance: `Boa água disponível na zona radicular (${profile.label.toLowerCase()}). ${profile.note}`
    };
  }
  return {
    cls: "status-info",
    badge: "~ Alta / saturado",
    guidance: `Acima da capacidade de campo (${profile.label.toLowerCase()}). Evite excesso de lâmina e observe drenagem.`
  };
}

function renderFieldIndicators(snapshot) {
  const hourly = snapshot.hourly;
  const current = snapshot.current;

  const vpdCurrentEl = document.getElementById("statVpdCurrent");
  const vpdPeakEl = document.getElementById("statVpdPeak");
  const vpdPillEl = document.getElementById("vpdStatusPill");
  const vpdMarkerEl = document.getElementById("vpdMarker");
  const vpdGuidanceEl = document.getElementById("vpdGuidanceText");

  const soilRootEl = document.getElementById("statSoilRoot");
  const soilPctEl = document.getElementById("statSoilPct");
  const soilTrendEl = document.getElementById("statSoilTrend");
  const soilPillEl = document.getElementById("soilStatusPill");
  const soilGuidanceEl = document.getElementById("soilGuidanceText");
  const soilSubLayersEl = document.getElementById("soilSubLayers");

  if (!hourly || !Array.isArray(hourly.time) || hourly.time.length === 0) {
    vpdCurrentEl.textContent = "--";
    vpdPeakEl.textContent = "Pico hoje: indisponível";
    setPillState(vpdPillEl, "status-neutral", "Sem dados horários");
    vpdGuidanceEl.textContent = "Dados horários de VPD não retornados para esta estação.";

    soilRootEl.textContent = "--";
    soilPctEl.textContent = "(--% vol.)";
    soilTrendEl.textContent = "7d: --";
    setPillState(soilPillEl, "status-neutral", "Sem dados horários");
    soilGuidanceEl.textContent = "Dados horários de umidade do solo indisponíveis para esta coordenada.";
    soilSubLayersEl.textContent = "Reserva 27–81 cm: --";
    return;
  }

  const refHourIso =
    current && current.time
      ? current.time.slice(0, 13) + ":00"
      : getLocalIsoHour();
  const todayIso = refHourIso.slice(0, 10);
  const nowIdx = findNearestHourlyIndex(hourly.time, refHourIso);

  // --- VPD ---
  const vpdSeries = hourly.vapour_pressure_deficit || [];
  let vpdNow =
    current && current.vapour_pressure_deficit !== null && current.vapour_pressure_deficit !== undefined
      ? Number(current.vapour_pressure_deficit)
      : getLatestNonNullNear(vpdSeries, nowIdx, 12);

  let vpdPeakToday = null;
  for (let i = 0; i < hourly.time.length; i++) {
    if (hourly.time[i].startsWith(todayIso)) {
      const v = vpdSeries[i];
      if (v !== null && v !== undefined) {
        vpdPeakToday = vpdPeakToday === null ? v : Math.max(vpdPeakToday, v);
      }
    }
  }

  if (vpdNow !== null) {
    const info = classifyVpd(vpdNow);
    vpdCurrentEl.textContent = vpdNow.toFixed(2).replace(".", ",");
    vpdPeakEl.textContent =
      vpdPeakToday !== null
        ? `Pico hoje: ${vpdPeakToday.toFixed(2).replace(".", ",")} kPa`
        : "Pico hoje: --";
    setPillState(vpdPillEl, info.cls, info.badge);
    vpdGuidanceEl.textContent = info.guidance;

    const pct = Math.max(2, Math.min(98, (vpdNow / 2.4) * 100));
    if (vpdMarkerEl) vpdMarkerEl.style.left = `${pct}%`;
  } else {
    vpdCurrentEl.textContent = "--";
    setPillState(vpdPillEl, "status-neutral", "Indisponível");
    vpdGuidanceEl.textContent = "Leitura horária de VPD indisponível no momento.";
  }

  // --- Umidade do Solo (9–27 cm principal, 27–81 cm reserva, 0–1 cm superfície) ---
  const rootSeries = hourly.soil_moisture_9_to_27cm || [];
  const deepSeries = hourly.soil_moisture_27_to_81cm || [];
  const surfSeries = hourly.soil_moisture_0_to_1cm || [];

  const rootNow = getLatestNonNullNear(rootSeries, nowIdx, 48);
  const deepNow = getLatestNonNullNear(deepSeries, nowIdx, 48);
  const surfNow = getLatestNonNullNear(surfSeries, nowIdx, 48);

  if (rootNow !== null) {
    const soilInfo = classifySoilMoisture(rootNow, selectedSoilTexture);
    soilRootEl.textContent = rootNow.toFixed(2).replace(".", ",");
    soilPctEl.textContent = `(${Math.round(rootNow * 100)}% vol.)`;
    setPillState(soilPillEl, soilInfo.cls, soilInfo.badge);
    soilGuidanceEl.textContent = soilInfo.guidance;

    // Tendência 7 dias (média últimas 24h vs média de 7 dias atrás)
    const avgRecent = computeAverageSlice(rootSeries, nowIdx - 23, nowIdx + 1);
    const avg7dAgo = computeAverageSlice(rootSeries, nowIdx - 191, nowIdx - 167);
    if (avgRecent !== null && avg7dAgo !== null) {
      const delta = avgRecent - avg7dAgo;
      const arrow = delta > 0.005 ? "↑" : delta < -0.005 ? "↓" : "→";
      const sign = delta >= 0 ? "+" : "";
      soilTrendEl.textContent = `7d: ${arrow} ${sign}${delta.toFixed(2).replace(".", ",")}`;
      soilTrendEl.className = `text-xs font-semibold ml-auto tabular-nums ${
        delta >= 0.005 ? "text-agro-strong" : delta <= -0.01 ? "text-warning-strong" : "text-muted"
      }`;
    } else {
      soilTrendEl.textContent = "7d: --";
      soilTrendEl.className = "text-xs font-semibold ml-auto tabular-nums text-muted";
    }

    const parts = [];
    if (deepNow !== null) parts.push(`Reserva 27–81 cm: ${deepNow.toFixed(2).replace(".", ",")} m³/m³`);
    if (surfNow !== null) parts.push(`Sup. 0–1 cm: ${surfNow.toFixed(2).replace(".", ",")}`);
    soilSubLayersEl.textContent = parts.length > 0 ? parts.join(" • ") : "Camadas extras indisponíveis";
  } else {
    soilRootEl.textContent = "--";
    soilPctEl.textContent = "(--% vol.)";
    soilTrendEl.textContent = "7d: --";
    setPillState(soilPillEl, "status-neutral", "Sem leitura");
    soilGuidanceEl.textContent = "O modelo atmosférico não retornou umidade do solo para esta coordenada.";
    soilSubLayersEl.textContent = "Reserva 27–81 cm: --";
  }
}

function setPillState(el, statusClass, text) {
  if (!el) return;
  el.classList.remove("status-good", "status-info", "status-warn", "status-danger", "status-neutral");
  el.classList.add(statusClass);
  el.textContent = text;
}

// ==========================================================================
// Estatística Descritiva e Cartões de Resumo
// ==========================================================================

function calculateDescriptiveStats(tMean, tMax, tMin, rain, et0) {
  const n = tMean.length;
  const mean = tMean.reduce((acc, v) => acc + v, 0) / n;

  const sorted = [...tMean].sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  const median = n % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  const variance = tMean.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / n;
  const stdDev = Math.sqrt(variance);
  const cv = mean !== 0 ? (stdDev / Math.abs(mean)) * 100 : 0;

  const absMax = Math.max(...tMax);
  const absMin = Math.min(...tMin);
  const amplitude = absMax - absMin;

  const rainSum = rain.reduce((acc, v) => acc + v, 0);
  const rainyDays = rain.filter((v) => v >= 1.0).length;
  const et0Sum = et0.reduce((acc, v) => acc + v, 0);
  const et0DailyMean = et0Sum / n;
  const waterBalance = rainSum - et0Sum;

  return {
    n,
    mean,
    median,
    stdDev,
    cv,
    absMax,
    absMin,
    amplitude,
    rainSum,
    rainyDays,
    et0Sum,
    et0DailyMean,
    waterBalance
  };
}

function renderStatsCards(stats, count) {
  document.getElementById("sampleSizeBadge").textContent = `Amostra: n = ${count} dias`;
  document.getElementById("activeLocationMeta").textContent =
    `Coordenadas: ${currentCity.lat.toFixed(3)}°, ${currentCity.lon.toFixed(3)}° • Mín. absoluta: ${stats.absMin.toFixed(1)} °C • Máx. absoluta: ${stats.absMax.toFixed(1)} °C`;

  document.getElementById("statMeanTemp").textContent = `${stats.mean.toFixed(1)} °C`;
  document.getElementById("statMedianTemp").textContent =
    `Mediana: ${stats.median.toFixed(1)} °C • Amplitude: ${stats.amplitude.toFixed(1)} °C`;

  document.getElementById("statStdTemp").textContent = `±${stats.stdDev.toFixed(2)} °C`;
  document.getElementById("statCvTemp").textContent =
    `CV: ${stats.cv.toFixed(1)}% (${stats.cv < 10 ? "Clima estável" : "Oscilação moderada"})`;

  document.getElementById("statRainSum").textContent = `${stats.rainSum.toFixed(1)} mm`;
  document.getElementById("statRainDays").textContent = `Dias chuvosos (≥ 1 mm): ${stats.rainyDays} d`;

  const balEl = document.getElementById("statWaterBalance");
  const sign = stats.waterBalance >= 0 ? "+" : "";
  balEl.textContent = `${sign}${stats.waterBalance.toFixed(1)} mm`;
  balEl.className = `kpi-number text-2xl sm:text-3xl font-bold tabular-nums ${
    stats.waterBalance >= 0 ? "text-agro-strong" : "text-warning-strong"
  }`;

  document.getElementById("statEt0Sum").innerHTML =
    `ET<sub>0</sub> acum.: ${stats.et0Sum.toFixed(1)} mm (${stats.et0DailyMean.toFixed(1)} mm/d)`;

  const et0Badge = document.getElementById("et0DemandBadge");
  if (stats.et0DailyMean < 3.0) {
    setPillState(et0Badge, "status-info", "ET₀ baixa");
  } else if (stats.et0DailyMean <= 5.0) {
    setPillState(et0Badge, "status-good", "ET₀ moderada");
  } else if (stats.et0DailyMean <= 7.0) {
    setPillState(et0Badge, "status-warn", "ET₀ alta");
  } else {
    setPillState(et0Badge, "status-danger", "ET₀ extrema");
  }
}

// ==========================================================================
// Motor de Aptidão de Culturas
// ==========================================================================

function matchesCropCategory(crop, category) {
  if (category === "Todas") return true;
  if (category === "Raízes") return crop.category.toLowerCase().includes("raízes");
  return crop.category === category;
}

function renderCropCategoryFilters() {
  const container = document.getElementById("cropCategoryFilters");
  if (!container) return;
  container.innerHTML = "";

  CROP_CATEGORIES.forEach((category) => {
    const isActive = activeCropCategory === category;
    const count = CROPS_CATALOG.filter((crop) => matchesCropCategory(crop, category)).length;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(isActive));
    btn.className = `min-h-10 px-3.5 py-1.5 rounded-full text-xs font-semibold transition shrink-0 inline-flex items-center gap-1.5 ${
      isActive ? "chip-btn-active" : "chip-btn"
    }`;
    btn.innerHTML = `<span>${category}</span><span class="opacity-75">(${count})</span>`;
    btn.addEventListener("click", () => {
      activeCropCategory = category;
      renderCropCategoryFilters();
      if (lastComputedStats && lastComputedWindowSeries) {
        renderCropRecommendations(lastComputedStats, lastComputedWindowSeries.tMean);
      }
    });
    container.appendChild(btn);
  });
}

function renderCropRecommendations(stats, tMeanArray) {
  const grid = document.getElementById("cropCardsGrid");
  if (!grid) return;
  grid.innerHTML = "";

  const periodFactor = stats.n / 90;
  const filteredCrops = CROPS_CATALOG.filter((crop) =>
    matchesCropCategory(crop, activeCropCategory)
  );

  filteredCrops.forEach((crop) => {
    const daysInComfort = tMeanArray.filter((t) => t >= crop.tMin && t <= crop.tMax).length;
    const comfortPct = Math.round((daysInComfort / stats.n) * 100);
    const scaledWaterNeed = crop.waterNeedMm90d * periodFactor;

    let badgeText = "";
    let badgeClass = "";

    if (comfortPct >= 70 && stats.rainSum >= scaledWaterNeed * 0.8) {
      badgeText = "✓ Ideal em sequeiro";
      badgeClass = "status-good";
    } else if (comfortPct >= 65) {
      badgeText = "≈ Ideal com irrigação";
      badgeClass = "status-info";
    } else {
      badgeText = "▲ Exige manejo térmico";
      badgeClass = "status-warn";
    }

    const isSelected = selectedCrop.id === crop.id;
    const card = document.createElement("button");
    card.type = "button";
    card.className = `text-left p-4 rounded-2xl transition cursor-pointer flex flex-col justify-between gap-2.5 ${
      isSelected ? "crop-card-selected" : "crop-card"
    }`;

    card.innerHTML = `
      <div>
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[11px] font-medium text-muted">${crop.category}</span>
            <h4 class="text-sm font-bold text-primary leading-snug">${crop.name}</h4>
          </div>
          <span class="status-pill ${badgeClass} text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0">
            ${badgeText}
          </span>
        </div>
        <p class="text-xs text-secondary mt-2 leading-relaxed">${crop.notes}</p>
      </div>
      <div class="pt-2.5 border-t border-subtle flex items-center justify-between text-xs text-secondary tabular-nums w-full">
        <span>Faixa ótima: <strong class="text-primary">${crop.tMin}–${crop.tMax} °C</strong></span>
        <span class="text-agro-strong font-bold">${comfortPct}% dos dias</span>
      </div>
    `;

    card.addEventListener("click", () => {
      selectedCrop = crop;
      document.getElementById("selectedCropIndicator").textContent = `Cultura ativa: ${crop.name}`;
      updateDashboard(true);
    });

    grid.appendChild(card);
  });
}

// ==========================================================================
// Gráficos Responsivos Chart.js v4 (Eixo Y Duplo, Divisor Hoje, Update In-Place)
// ==========================================================================

function getChartPalette() {
  const field = isFieldThemeActive();
  return {
    text: field ? "#0b1714" : "#cbd5e1",
    muted: field ? "#3b524a" : "#94a3b8",
    grid: field ? "rgba(15, 23, 20, 0.10)" : "rgba(148, 163, 184, 0.12)",
    tMean: field ? "#0b1714" : "#f8fafc",
    tMax: field ? "#c2410c" : "#f97316",
    tMin: field ? "#0369a1" : "#38bdf8",
    cropOpt: field ? "#047857" : "#10b981",
    rainPast: field ? "#0284c7" : "#3b82f6",
    rainFuture: field ? "rgba(2, 132, 199, 0.42)" : "rgba(56, 189, 248, 0.45)",
    et0: field ? "#be123c" : "#f43f5e",
    et0Fill: field ? "rgba(190, 18, 60, 0.08)" : "rgba(244, 63, 94, 0.10)",
    todayLine: field ? "rgba(11, 23, 20, 0.45)" : "rgba(241, 245, 243, 0.45)",
    todayBg: field ? "#0b1714" : "#f1f5f3",
    todayText: field ? "#ffffff" : "#0c1311",
    histBelow: field ? "#64748b" : "#64748b",
    histAbove: field ? "#b45309" : "#f59e0b"
  };
}

// Plugin leve inline para desenhar divisor vertical "Hoje" entre histórico e previsão
const todayDividerPlugin = {
  id: "todayDivider",
  afterDatasetsDraw(chart) {
    const opts = chart.options.plugins && chart.options.plugins.todayDivider;
    if (!opts || opts.index === undefined || opts.index <= 0) return;
    const xScale = chart.scales.x;
    const { top, bottom } = chart.chartArea;
    if (!xScale || opts.index >= chart.data.labels.length) return;

    const x = xScale.getPixelForValue(opts.index);
    const ctx = chart.ctx;
    const pal = getChartPalette();

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = pal.todayLine;
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();

    // Etiqueta compacta "Hoje"
    ctx.setLineDash([]);
    ctx.font = '600 10px system-ui, -apple-system, sans-serif';
    const label = "Hoje";
    const w = ctx.measureText(label).width + 10;
    const h = 16;
    const boxX = Math.min(Math.max(x - w / 2, chart.chartArea.left + 2), chart.chartArea.right - w - 2);
    ctx.fillStyle = pal.todayBg;
    ctx.beginPath();
    ctx.roundRect(boxX, top + 4, w, h, 4);
    ctx.fill();

    ctx.fillStyle = pal.todayText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, boxX + w / 2, top + 4 + h / 2);
    ctx.restore();
  }
};

function isCompactViewport() {
  return window.innerWidth < 640;
}

function buildHistogramPayload(tMean) {
  const bins = buildHistogramBins(tMean, 1);
  const pal = getChartPalette();
  const binStates = bins.ranges.map(({ low, high }) => {
    if (low >= selectedCrop.tMin && high <= selectedCrop.tMax) {
      return { color: pal.cropOpt, status: "Dentro da faixa ótima" };
    }
    if (high > selectedCrop.tMax) {
      return { color: pal.histAbove, status: "Acima da faixa ótima" };
    }
    return { color: pal.histBelow, status: "Abaixo da faixa ótima" };
  });

  const histSubtitleEl = document.getElementById("histChartSubtitle");
  if (histSubtitleEl) {
    histSubtitleEl.textContent =
      `Faixa ótima de ${selectedCrop.name} (${selectedCrop.tMin}–${selectedCrop.tMax} °C): verde dentro, cinza abaixo e âmbar acima`;
  }

  return { bins, binStates };
}

function renderOrUpdateCharts(series) {
  if (typeof Chart === "undefined") {
    console.warn("Chart.js ainda não carregado.");
    return;
  }

  const { dates, tMax, tMean, tMin, rain, et0, todayPositionInWindow } = series;
  const pal = getChartPalette();
  const compact = isCompactViewport();
  const dense = dates.length > 24;
  const maxXTicks = compact ? 5 : 9;

  const cropMaxLine = Array(dates.length).fill(selectedCrop.tMax);
  const cropMinLine = Array(dates.length).fill(selectedCrop.tMin);
  const forecastDash = (ctx) =>
    todayPositionInWindow >= 0 && ctx.p0DataIndex >= todayPositionInWindow ? [5, 5] : undefined;

  // 1. Série Térmica
  const tempDatasets = [
    {
      label: "T. máx (°C)",
      data: tMax,
      borderColor: pal.tMax,
      backgroundColor: "transparent",
      borderWidth: 1.8,
      pointRadius: dense ? 0 : 2.5,
      pointHitRadius: 14,
      pointHoverRadius: 5,
      tension: 0.25,
      segment: { borderDash: forecastDash }
    },
    {
      label: "T. média (°C)",
      data: tMean,
      borderColor: pal.tMean,
      backgroundColor: "transparent",
      borderWidth: 2.4,
      pointRadius: dense ? 0 : 3,
      pointHitRadius: 14,
      pointHoverRadius: 5,
      tension: 0.25,
      segment: { borderDash: forecastDash }
    },
    {
      label: "T. mín (°C)",
      data: tMin,
      borderColor: pal.tMin,
      backgroundColor: "transparent",
      borderWidth: 1.8,
      pointRadius: dense ? 0 : 2.5,
      pointHitRadius: 14,
      pointHoverRadius: 5,
      tension: 0.25,
      segment: { borderDash: forecastDash }
    },
    {
      label: `Ótimo máx (${selectedCrop.tMax}°C)`,
      data: cropMaxLine,
      borderColor: pal.cropOpt,
      borderDash: [6, 6],
      borderWidth: 1.5,
      pointRadius: 0,
      pointHitRadius: 0
    },
    {
      label: `Ótimo mín (${selectedCrop.tMin}°C)`,
      data: cropMinLine,
      borderColor: pal.cropOpt,
      borderDash: [6, 6],
      borderWidth: 1.5,
      pointRadius: 0,
      pointHitRadius: 0
    }
  ];

  if (tempChartInstance) {
    tempChartInstance.data.labels = dates;
    tempChartInstance.data.datasets = tempDatasets;
    tempChartInstance.options.plugins.todayDivider = { index: todayPositionInWindow };
    tempChartInstance.options.scales.x.ticks.maxTicksLimit = maxXTicks;
    applyPaletteToOptions(tempChartInstance.options, pal);
    tempChartInstance.update("none");
  } else {
    const ctxTemp = document.getElementById("tempChart").getContext("2d");
    tempChartInstance = new Chart(ctxTemp, {
      type: "line",
      data: { labels: dates, datasets: tempDatasets },
      options: buildLineChartOptions("°C", maxXTicks, pal, todayPositionInWindow),
      plugins: [todayDividerPlugin]
    });
  }

  // 2. Balanço Hídrico (Eixo Y Duplo: Chuva mm à esquerda, ET₀ mm/d à direita)
  const rainBarColors = rain.map((_, idx) =>
    todayPositionInWindow >= 0 && idx >= todayPositionInWindow ? pal.rainFuture : pal.rainPast
  );

  const waterDatasets = [
    {
      type: "line",
      label: "ET₀ (mm/d)",
      yAxisID: "y1",
      data: et0,
      borderColor: pal.et0,
      backgroundColor: pal.et0Fill,
      borderWidth: 2.2,
      pointRadius: dense ? 0 : 2.5,
      pointHitRadius: 14,
      pointHoverRadius: 5,
      tension: 0.25,
      fill: true,
      order: 1,
      segment: { borderDash: forecastDash }
    },
    {
      type: "bar",
      label: "Chuva (mm)",
      yAxisID: "y",
      data: rain,
      backgroundColor: rainBarColors,
      borderRadius: 3,
      order: 2
    }
  ];

  if (waterChartInstance) {
    waterChartInstance.data.labels = dates;
    waterChartInstance.data.datasets = waterDatasets;
    waterChartInstance.options.plugins.todayDivider = { index: todayPositionInWindow };
    waterChartInstance.options.scales.x.ticks.maxTicksLimit = maxXTicks;
    applyPaletteToOptions(waterChartInstance.options, pal);
    waterChartInstance.update("none");
  } else {
    const ctxWater = document.getElementById("waterChart").getContext("2d");
    waterChartInstance = new Chart(ctxWater, {
      data: { labels: dates, datasets: waterDatasets },
      options: buildDualAxisWaterOptions(maxXTicks, pal, todayPositionInWindow),
      plugins: [todayDividerPlugin]
    });
  }

  // 3. Histograma de Frequência Térmica
  const { bins, binStates } = buildHistogramPayload(tMean);
  if (histChartInstance) {
    histChartInstance.data.labels = bins.labels;
    histChartInstance.data.datasets[0].data = bins.counts;
    histChartInstance.data.datasets[0].backgroundColor = binStates.map((s) => s.color);
    histChartInstance.$binStates = binStates;
    applyPaletteToOptions(histChartInstance.options, pal);
    histChartInstance.options.plugins.legend.labels.generateLabels = () =>
      buildHistogramLegendItems(pal);
    histChartInstance.update("none");
  } else {
    const ctxHist = document.getElementById("histChart").getContext("2d");
    histChartInstance = new Chart(ctxHist, {
      type: "bar",
      data: {
        labels: bins.labels,
        datasets: [
          {
            label: "Frequência (dias)",
            data: bins.counts,
            backgroundColor: binStates.map((s) => s.color),
            borderRadius: 6
          }
        ]
      },
      options: buildHistogramOptions(pal, () => (histChartInstance ? histChartInstance.$binStates : binStates))
    });
    histChartInstance.$binStates = binStates;
  }
}

// Atualização leve ao tocar em outra cultura (sem destruir instâncias nem recalcular tabela)
function updateCropChartsInPlace(series) {
  if (!tempChartInstance || !histChartInstance) {
    renderOrUpdateCharts(series);
    return;
  }
  const pal = getChartPalette();
  const len = series.dates.length;

  tempChartInstance.data.datasets[3].label = `Ótimo máx (${selectedCrop.tMax}°C)`;
  tempChartInstance.data.datasets[3].data = Array(len).fill(selectedCrop.tMax);
  tempChartInstance.data.datasets[4].label = `Ótimo mín (${selectedCrop.tMin}°C)`;
  tempChartInstance.data.datasets[4].data = Array(len).fill(selectedCrop.tMin);
  tempChartInstance.update("none");

  const { bins, binStates } = buildHistogramPayload(series.tMean);
  histChartInstance.data.labels = bins.labels;
  histChartInstance.data.datasets[0].data = bins.counts;
  histChartInstance.data.datasets[0].backgroundColor = binStates.map((s) => s.color);
  histChartInstance.$binStates = binStates;
  histChartInstance.options.plugins.legend.labels.generateLabels = () =>
    buildHistogramLegendItems(pal);
  histChartInstance.update("none");
}

function syncChartsTheme() {
  if (!lastComputedWindowSeries) return;
  renderOrUpdateCharts(lastComputedWindowSeries);
}

function applyPaletteToOptions(options, pal) {
  if (options.plugins && options.plugins.legend && options.plugins.legend.labels) {
    options.plugins.legend.labels.color = pal.text;
  }
  Object.values(options.scales || {}).forEach((scale) => {
    if (scale.ticks) scale.ticks.color = pal.muted;
    if (scale.grid && scale.grid.drawOnChartArea !== false) {
      scale.grid.color = pal.grid;
    }
    if (scale.title) scale.title.color = pal.muted;
  });
}

function buildLineChartOptions(unitSuffix, maxXTicks, pal, todayIdx) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      todayDivider: { index: todayIdx },
      legend: {
        position: "top",
        labels: {
          color: pal.text,
          usePointStyle: true,
          boxWidth: 8,
          padding: 10,
          font: { size: 11 }
        }
      }
    },
    scales: {
      x: {
        ticks: {
          color: pal.muted,
          autoSkip: true,
          maxTicksLimit: maxXTicks,
          maxRotation: 0,
          minRotation: 0,
          font: { size: 11 }
        },
        grid: { color: pal.grid }
      },
      y: {
        ticks: {
          color: pal.muted,
          maxTicksLimit: 6,
          font: { size: 11 },
          callback: (val) => `${val}${unitSuffix}`
        },
        grid: { color: pal.grid }
      }
    }
  };
}

function buildDualAxisWaterOptions(maxXTicks, pal, todayIdx) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      todayDivider: { index: todayIdx },
      legend: {
        position: "top",
        labels: {
          color: pal.text,
          usePointStyle: true,
          boxWidth: 8,
          padding: 10,
          font: { size: 11 }
        }
      }
    },
    scales: {
      x: {
        ticks: {
          color: pal.muted,
          autoSkip: true,
          maxTicksLimit: maxXTicks,
          maxRotation: 0,
          minRotation: 0,
          font: { size: 11 }
        },
        grid: { color: pal.grid }
      },
      y: {
        type: "linear",
        position: "left",
        beginAtZero: true,
        ticks: {
          color: pal.muted,
          maxTicksLimit: 5,
          font: { size: 11 },
          callback: (val) => `${val} mm`
        },
        grid: { color: pal.grid }
      },
      y1: {
        type: "linear",
        position: "right",
        beginAtZero: true,
        suggestedMax: 8,
        ticks: {
          color: pal.et0,
          maxTicksLimit: 5,
          font: { size: 11 },
          callback: (val) => `${val} mm/d`
        },
        grid: { drawOnChartArea: false }
      }
    }
  };
}

function buildHistogramLegendItems(pal) {
  return [
    {
      text: `Ótima (${selectedCrop.tMin}–${selectedCrop.tMax}°C)`,
      fillStyle: pal.cropOpt,
      strokeStyle: pal.cropOpt,
      fontColor: pal.text,
      hidden: false
    },
    {
      text: `Abaixo (< ${selectedCrop.tMin}°C)`,
      fillStyle: pal.histBelow,
      strokeStyle: pal.histBelow,
      fontColor: pal.text,
      hidden: false
    },
    {
      text: `Acima (> ${selectedCrop.tMax}°C)`,
      fillStyle: pal.histAbove,
      strokeStyle: pal.histAbove,
      fontColor: pal.text,
      hidden: false
    }
  ];
}

function buildHistogramOptions(pal, getBinStates) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        position: "top",
        onClick: () => {},
        labels: {
          color: pal.text,
          usePointStyle: true,
          boxWidth: 8,
          padding: 10,
          font: { size: 11 },
          generateLabels: () => buildHistogramLegendItems(pal)
        }
      },
      tooltip: {
        callbacks: {
          afterLabel: (context) => {
            const states = getBinStates();
            const info = states && states[context.dataIndex];
            return info ? `Status: ${info.status}` : "";
          }
        }
      }
    },
    scales: {
      x: {
        ticks: {
          color: pal.muted,
          autoSkip: true,
          maxTicksLimit: isCompactViewport() ? 5 : 8,
          maxRotation: 0,
          minRotation: 0,
          font: { size: 10 }
        },
        grid: { color: pal.grid }
      },
      y: {
        beginAtZero: true,
        ticks: {
          color: pal.muted,
          maxTicksLimit: 5,
          font: { size: 11 },
          callback: (val) => `${val} d`
        },
        grid: { color: pal.grid }
      }
    }
  };
}

function buildHistogramBins(values, step = 1) {
  const min = Math.floor(Math.min(...values));
  let max = Math.ceil(Math.max(...values));
  if (max <= min) max = min + step;

  const labels = [];
  const counts = [];
  const ranges = [];

  for (let b = min; b < max; b += step) {
    const low = b;
    const high = b + step;
    const isLast = high >= max;
    const count = values.filter((v) => v >= low && (isLast ? v <= high : v < high)).length;
    labels.push(`${low}–${high}°C`);
    counts.push(count);
    ranges.push({ low, high });
  }
  return { labels, counts, ranges };
}

// ==========================================================================
// Tabela Mensal e Formatadores
// ==========================================================================

function renderMonthlyHistory(rawDailyData) {
  const tbody = document.getElementById("monthlyTableBody");
  if (!tbody) return;
  tbody.innerHTML = "";

  const monthsMap = {};

  rawDailyData.time.forEach((dateStr, i) => {
    const max = rawDailyData.temperature_2m_max[i];
    const min = rawDailyData.temperature_2m_min[i];
    if (max === null || max === undefined || min === null || min === undefined) return;

    const rawMean = rawDailyData.temperature_2m_mean ? rawDailyData.temperature_2m_mean[i] : null;
    const mean = rawMean !== null && rawMean !== undefined ? rawMean : (max + min) / 2;

    const rain = rawDailyData.precipitation_sum[i] || 0;
    const et0 = rawDailyData.et0_fao_evapotranspiration[i] || 0;
    const yearMonth = dateStr.substring(0, 7);

    if (!monthsMap[yearMonth]) {
      monthsMap[yearMonth] = { temps: [], maxs: [], rainSum: 0, et0Sum: 0 };
    }

    monthsMap[yearMonth].temps.push(mean);
    monthsMap[yearMonth].maxs.push(max);
    monthsMap[yearMonth].rainSum += rain;
    monthsMap[yearMonth].et0Sum += et0;
  });

  const monthNames = {
    "01": "Janeiro", "02": "Fevereiro", "03": "Março", "04": "Abril",
    "05": "Maio", "06": "Junho", "07": "Julho", "08": "Agosto",
    "09": "Setembro", "10": "Outubro", "11": "Novembro", "12": "Dezembro"
  };

  Object.keys(monthsMap)
    .sort()
    .forEach((ym) => {
      const data = monthsMap[ym];
      const [year, monthNum] = ym.split("-");
      const monthLabel = `${monthNames[monthNum] || monthNum}/${year}`;

      const n = data.temps.length;
      const meanTemp = data.temps.reduce((a, b) => a + b, 0) / n;
      const maxAbsolute = Math.max(...data.maxs);
      const balance = data.rainSum - data.et0Sum;

      const tr = document.createElement("tr");
      tr.className = "table-row transition";
      tr.innerHTML = `
        <td class="sticky-col py-3 px-3 sm:px-4 font-semibold text-primary whitespace-nowrap">${monthLabel}</td>
        <td class="py-3 px-3 sm:px-4 whitespace-nowrap">${meanTemp.toFixed(1)} °C</td>
        <td class="py-3 px-3 sm:px-4 text-warning-strong font-medium whitespace-nowrap">${maxAbsolute.toFixed(1)} °C</td>
        <td class="py-3 px-3 sm:px-4 text-water-strong font-medium whitespace-nowrap">${data.rainSum.toFixed(1)} mm</td>
        <td class="py-3 px-3 sm:px-4 text-danger-strong font-medium whitespace-nowrap">${data.et0Sum.toFixed(1)} mm</td>
        <td class="py-3 px-3 sm:px-4 font-bold whitespace-nowrap ${balance >= 0 ? "text-agro-strong" : "text-warning-strong"}">
          ${balance >= 0 ? "+" : ""}${balance.toFixed(1)} mm
        </td>
      `;
      tbody.appendChild(tr);
    });
}

function formatDateBR(isoDate) {
  const parts = isoDate.split("-");
  return `${parts[2]}/${parts[1]}`;
}

function formatTimeBR(ts) {
  if (!ts) return "--:--";
  const d = new Date(ts);
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function formatDateTimeBR(ts) {
  if (!ts) return "--/-- --:--";
  const d = new Date(ts);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getLocalIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getLocalIsoHour() {
  const d = new Date();
  const h = String(d.getHours()).padStart(2, "0");
  return `${getLocalIsoDate()}T${h}:00`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
