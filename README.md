# AgroClima Stat

Aplicação web progressiva (PWA) **offline-first** para análise estatística climática, indicadores agrometeorológicos de campo (precipitação, ET0, VPD e umidade do solo) e avaliação de aptidão agrícola em tempo real via **Open-Meteo**.

**Produção (GitHub Pages):** https://jerryneves36-ux.github.io/AgroClima-Stat/

---

## Estrutura de Arquivos

Arquitetura 100% estática em **HTML, CSS e JavaScript puro**, sem bundler obrigatório e **sem dependência de CDN externa** (todas as bibliotecas e ícones são servidos localmente com caminhos relativos `./` compatíveis com subdiretórios do GitHub Pages):

```text
AgroClima-Stat/
├── index.html                 # Estrutura da interface, meta tags PWA e carregamento local
├── style.css                  # Tokens de tema (Modo Noturno / Modo Campo) e layout responsivo
├── script.js                  # Estatística climática, aptidão agrícola, API Open-Meteo e cache offline
├── manifest.webmanifest       # Manifesto PWA (standalone, start_url "./", scope "./")
├── sw.js                      # Service Worker Cache-First para app shell e ativos locais
├── favicon.ico                # Favicon padrão
├── assets/
│   └── tailwind.min.css       # Tailwind CSS pré-compilado localmente
├── vendor/
│   └── chart.umd.min.js       # Chart.js v4 vendored localmente
└── icons/                     # Ícones SVG, PNG (192/512), maskable e apple-touch-icon
```

---

## API Open-Meteo e Estratégia Offline

### Variáveis Consultadas

- **Previsão e histórico** (`https://api.open-meteo.com/v1/forecast`, `past_days=92`, `forecast_days=14`, `timezone=auto`):
  - **Diárias (`daily`)**: `temperature_2m_max`, `temperature_2m_min`, `temperature_2m_mean`, `precipitation_sum`, `et0_fao_evapotranspiration` (ET0 FAO).
  - **Horárias (`hourly`)**: `vapour_pressure_deficit` (VPD), `soil_moisture_0_to_1cm`, `soil_moisture_9_to_27cm`, `soil_moisture_27_to_81cm`.
  - **Atual (`current`)**: `vapour_pressure_deficit` (VPD instantâneo).
  - *Fallback*: em caso de resposta `HTTP 400`, a consulta é refeita automaticamente apenas com as variáveis `daily`.
- **Busca de municípios** (`https://geocoding-api.open-meteo.com/v1/search?language=pt`): geocodificação por nome para adicionar novas estações.

### Arquitetura de Cache Offline

1. **App Shell via Service Worker (`sw.js`)**:
   - Pré-cacheia os arquivos críticos (`index.html`, `style.css`, `script.js`, `assets/tailwind.min.css`, `vendor/chart.umd.min.js`, `manifest.webmanifest`) e ícones no cache `agroclima-stat-shell-v1` com estratégia **Cache-First**.
   - Requisições à `open-meteo.com` não são interceptadas pelo Service Worker e passam direto para o `script.js`, onde o controle de timeout e fallback estruturado atua.
2. **Snapshots Climáticos no IndexedDB (`agroclima-stat-db` / store `snapshots`)**:
   - Armazena o payload completo por município (chave `lat_lon` com índice `fetchedAt`), mantendo política **LRU de até 10 municípios** e solicitando `navigator.storage.persist()`.
   - Ao abrir uma cidade, exibe imediatamente o último snapshot salvo enquanto tenta atualizar pela rede com timeout de **5500 ms** contra conexões instáveis (*lie-fi*). Em modo offline ou falha de rede, mantém o snapshot local com indicação da data/hora da última sincronização.
3. **Preferências e Atalhos no `localStorage`**:
   - `agroclima-stat-cities`: municípios salvos nos atalhos rápidos (com fallback de leitura da chave legada `agroclima_cities`).
   - `agroclima-stat-theme`: tema selecionado (`dark` ou `field`).
   - `agroclima-stat-soil-texture`: textura do solo FAO-56 (`sandy`, `loam` ou `clay`).
   - `agroclima-stat-ios-hint-dismissed`: estado de dispensa do aviso de instalação no iOS.

---

## Instalação como PWA no Celular

1. Acesse **https://jerryneves36-ux.github.io/AgroClima-Stat/** no navegador do celular.
2. **Android (Chrome / Edge):** toque no botão **Instalar** no cabeçalho da página ou abra o menu do navegador (`⋮`) → **Instalar aplicativo** / **Adicionar à tela inicial**.
3. **iOS (Safari):** toque no ícone **Compartilhar** (`↑`) na barra do Safari → **Adicionar à Tela de Início** → **Adicionar**.
4. Antes de ir a campo sem sinal, abra ao menos uma vez os municípios desejados com internet (indicador verde no atalho confirma o snapshot salvo offline).

---

## Execução Local e Manutenção de Deploy

Para testar localmente com Service Worker ativo (requer contexto seguro `localhost` ou HTTPS), sirva a raiz com qualquer servidor HTTP estático:

```bash
python -m http.server 8000
# Acesse http://localhost:8000/
```

### Checklist de Atualização (GitHub Pages)

- **Incremente a versão do cache no `sw.js`** (constante `SHELL_CACHE`: `shell-v1` → `shell-v2`, `shell-v3`, etc.) **a cada alteração** em `index.html`, `style.css`, `script.js`, `manifest.webmanifest`, `assets/`, `vendor/` ou `icons/`. Isso garante a invalidação do cache antigo no evento `activate` e exibe o banner de atualização nos dispositivos instalados.
- Mantenha todos os caminhos em `sw.js`, `manifest.webmanifest` e `index.html` como relativos (`./`) para preservar compatibilidade com o subdiretório `/AgroClima-Stat/` no GitHub Pages.
