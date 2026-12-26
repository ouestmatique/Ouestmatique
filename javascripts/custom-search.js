(function () {
  // Repère automatiquement la racine du site (marche en local ET sur /Ouestmatique/)
  const CURRENT_SCRIPT = document.currentScript;
  const SITE_ROOT = CURRENT_SCRIPT
    ? new URL("../", CURRENT_SCRIPT.src).href
    : "./";
  const INDEX_URL = new URL("courses_index.json", SITE_ROOT).href;

  let miniSearch = null;
  let allDocs = [];
  let activeLevel = "ALL";
  let selectedIndex = 0;
  let currentResults = [];
  let modalEl = null;

  function normalize(str) {
    return (str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function escapeHtml(str) {
    return (str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function loadIndex() {
    if (miniSearch) return;
    const response = await fetch(INDEX_URL);
    if (!response.ok) {
      throw new Error("Impossible de charger courses_index.json");
    }
    allDocs = await response.json();

    miniSearch = new window.MiniSearch({
      fields: ["title", "aliases", "chapter"],
      storeFields: ["title", "chapter", "level", "kind", "url"],
      processTerm: (term) => normalize(term),
      searchOptions: {
        boost: { title: 3, aliases: 2.5, chapter: 1 },
        prefix: true,
        // Tolérance aux fautes sur les mots de plus de 3 lettres
        fuzzy: (term) => (term.length > 3 ? 0.25 : false),
        combineWith: "AND",
      },
    });
    miniSearch.addAll(allDocs);
  }

  function buildModal() {
    if (modalEl) return modalEl;

    modalEl = document.createElement("div");
    modalEl.id = "om-search-backdrop";
    modalEl.className = "om-search-backdrop om-hidden";
    modalEl.innerHTML = `
      <div class="om-search-modal" role="dialog" aria-modal="true" aria-label="Rechercher un cours">
        <div class="om-search-top">
          <input
            type="search"
            id="om-search-input"
            placeholder="Rechercher un théorème, un chapitre, un sigle (TCD, DL, EVN)..."
            autocomplete="off"
            spellcheck="false"
          />
          <button type="button" class="om-search-close" aria-label="Fermer">Échap</button>
        </div>

        <div class="om-search-filters" role="group" aria-label="Filtrer par classe">
          <button type="button" class="om-filter active" data-level="ALL">Tout</button>
          <button type="button" class="om-filter" data-level="MPSI">MPSI</button>
          <button type="button" class="om-filter" data-level="MP">MP</button>
        </div>

        <ul id="om-search-results" class="om-search-results"></ul>

        <div class="om-search-footer">
          <span>↑↓ naviguer</span>
          <span>↵ ouvrir le cours</span>
          <span>Échap fermer</span>
        </div>
      </div>
    `;
    document.body.appendChild(modalEl);

    const input = modalEl.querySelector("#om-search-input");
    const closeBtn = modalEl.querySelector(".om-search-close");

    // Fermer au clic en dehors ou sur le bouton Échap
    modalEl.addEventListener("click", (e) => {
      if (e.target === modalEl) closeModal();
    });
    closeBtn.addEventListener("click", closeModal);

    // Filtres Tout / MPSI / MP
    modalEl.querySelectorAll(".om-filter").forEach((btn) => {
      btn.addEventListener("click", () => {
        modalEl.querySelectorAll(".om-filter").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeLevel = btn.dataset.level;
        runSearch(input.value);
        input.focus();
      });
    });

    // Recherche à chaque frappe
    input.addEventListener("input", () => runSearch(input.value));

    // Navigation au clavier dans les résultats
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (currentResults.length) {
          selectedIndex = (selectedIndex + 1) % currentResults.length;
          highlightSelected();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (currentResults.length) {
          selectedIndex = (selectedIndex - 1 + currentResults.length) % currentResults.length;
          highlightSelected();
        }
      } else if (e.key === "Enter" && currentResults[selectedIndex]) {
        e.preventDefault();
        window.location.href = new URL(currentResults[selectedIndex].url, SITE_ROOT).href;
      }
    });

    return modalEl;
  }

  function runSearch(rawQuery) {
    const listEl = modalEl.querySelector("#om-search-results");
    const query = rawQuery.trim();

    if (!miniSearch) {
      listEl.innerHTML = `<li class="om-empty">Chargement de l'index...</li>`;
      return;
    }

    if (!query) {
      currentResults = [];
      listEl.innerHTML = `<li class="om-empty">Essaie par exemple : <strong>TCD</strong>, <strong>Bolzano</strong>, <strong>Gram-Schmidt</strong> ou <strong>DL</strong>.</li>`;
      return;
    }

    // Recherche stricte (AND), puis repli plus souple (OR) si rien ne sort
    let results = miniSearch.search(query);
    if (results.length === 0) {
      results = miniSearch.search(query, { combineWith: "OR" });
    }

    if (activeLevel !== "ALL") {
      results = results.filter((r) => r.level === activeLevel);
    }

    currentResults = results.slice(0, 15);
    selectedIndex = 0;

    if (currentResults.length === 0) {
      listEl.innerHTML = `<li class="om-empty">Aucun résultat pour « ${escapeHtml(query)} ».</li>`;
      return;
    }

    listEl.innerHTML = currentResults
      .map((item, idx) => {
        const href = new URL(item.url, SITE_ROOT).href;
        const levelClass = item.level === "MP" ? "om-badge-mp" : "om-badge-mpsi";
        const subtitle =
          item.kind === "Chapitre"
            ? item.kind
            : `${item.kind} • ${escapeHtml(item.chapter)}`;

        return `
          <li class="om-result-item ${idx === 0 ? "selected" : ""}" data-idx="${idx}">
            <a href="${escapeHtml(href)}">
              <div class="om-result-header">
                <span class="om-result-title">${escapeHtml(item.title)}</span>
                <span class="om-badge ${levelClass}">${escapeHtml(item.level)}</span>
              </div>
              <div class="om-result-meta">${subtitle}</div>
            </a>
          </li>
        `;
      })
      .join("");
  }

  function highlightSelected() {
    const items = modalEl.querySelectorAll(".om-result-item");
    items.forEach((el, idx) => {
      el.classList.toggle("selected", idx === selectedIndex);
    });
    if (items[selectedIndex]) {
      items[selectedIndex].scrollIntoView({ block: "nearest" });
    }
  }

  async function openModal() {
    buildModal();
    modalEl.classList.remove("om-hidden");
    const input = modalEl.querySelector("#om-search-input");
    input.focus();
    input.select();

    try {
      await loadIndex();
      runSearch(input.value);
    } catch (err) {
      modalEl.querySelector("#om-search-results").innerHTML =
        `<li class="om-empty">Erreur lors du chargement de la recherche.</li>`;
      console.error(err);
    }
  }

  function closeModal() {
    if (modalEl) modalEl.classList.add("om-hidden");
  }

  function injectHeaderButton() {
    if (document.getElementById("om-search-trigger")) return;
    const header = document.querySelector(".md-header__inner");
    if (!header) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "om-search-trigger";
    btn.className = "om-search-trigger";
    btn.innerHTML = `
      <span class="om-trigger-icon" aria-hidden="true">🔍</span>
      <span class="om-trigger-text">Rechercher un cours...</span>
      <kbd class="om-trigger-kbd">Ctrl K</kbd>
    `;
    btn.addEventListener("click", openModal);
    header.appendChild(btn);
  }

  // Raccourcis clavier globaux : Ctrl+K, Cmd+K ou /
  document.addEventListener("keydown", (e) => {
    const isInput = ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openModal();
    } else if (e.key === "/" && !isInput) {
      e.preventDefault();
      openModal();
    } else if (e.key === "Escape") {
      closeModal();
    }
  });

  // Lancement au chargement (compatible avec le mode navigation instantanée de MkDocs Material)
  if (typeof document$ !== "undefined") {
    document$.subscribe(() => injectHeaderButton());
  } else {
    document.addEventListener("DOMContentLoaded", injectHeaderButton);
  }
})();