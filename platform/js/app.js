// ============================================================================
// NEXORA Creative Hub — Main Application Controller (SPA + API Integration)
// ============================================================================

(function () {
  const D = window.NEXORA_DATA;

  const state = {
    lang: localStorage.getItem("nx_lang") || "ar",
    theme: ["light", "dark", "creative"].includes(localStorage.getItem("nx_theme"))
      ? localStorage.getItem("nx_theme")
      : "light",
    currency: "EGP",
    pricingTab: "startups",
    pricingScreen: "projects",
    serviceFilter: "all",
    portfolioFilter: "all",
    portalTab: "dashboard",
    adminTab: "overview",
    sectorStageBySector: {},
    sectorInputs: JSON.parse(localStorage.getItem("nx_sector_inputs") || "{}"),
    aiOutputs: JSON.parse(localStorage.getItem("nx_ai_outputs") || "{}"),
    aiRunning: false,
    aiRoles: [],
    dbStatus: null,
    authToken: localStorage.getItem("nx_token") || "",
    currentUser: JSON.parse(localStorage.getItem("nx_user") || "null"),
    loginTab: "login",
    requests: [],
    auditLog: [
      { time: "2026-12-18 11:20", actor: "مدير النظام", action: "تحديث حالة الطلب NX-2026-1002 إلى «قيد التنفيذ»" },
      { time: "2026-12-17 16:45", actor: "المبيعات", action: "إرسال عرض سعر باقة MARKET READY للطلب NX-2026-1001" }
    ],
    approvals: JSON.parse(JSON.stringify(D.seedPortal.approvals))
  };

  // Helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const t = () => D.ui[state.lang];
  const isAr = () => state.lang === "ar";
  const isManager = () => Boolean(state.currentUser && state.currentUser.role === "manager");
  const authHeaders = (extra = {}) => {
    const h = { ...extra };
    if (state.authToken) h["Authorization"] = `Bearer ${state.authToken}`;
    return h;
  };

  function setSession(token, user) {
    state.authToken = token || "";
    state.currentUser = user || null;
    if (token && user) {
      localStorage.setItem("nx_token", token);
      localStorage.setItem("nx_user", JSON.stringify(user));
    } else {
      localStorage.removeItem("nx_token");
      localStorage.removeItem("nx_user");
    }
  }

  async function verifySession() {
    if (!state.authToken) {
      setSession("", null);
      return;
    }
    try {
      const res = await fetch("/api/auth/me", { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setSession(state.authToken, data.user);
      } else {
        setSession("", null);
      }
    } catch (_) {}
  }

  async function logoutUser() {
    try {
      await fetch("/api/auth/logout", { method: "POST", headers: authHeaders() });
    } catch (_) {}
    setSession("", null);
    state.aiRoles = [];
    state.requests = [];
    applyLanguage();
    location.hash = "#/login";
    showToast(isAr() ? "تم تسجيل الخروج بنجاح" : "Signed out successfully");
  }

  function showToast(msg) {
    const el = $("#app-toast");
    el.textContent = msg;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 3600);
  }

  function openModal(html) {
    $("#modal-body").innerHTML = html;
    const modal = $("#app-modal");
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
  }

  function closeModal() {
    const modal = $("#app-modal");
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }

  // API Helpers (communicates with local PowerShell server, falls back to localStorage)
  async function fetchRequests() {
    try {
      const res = await fetch("/api/requests", { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        state.requests = Array.isArray(data) ? data : [];
        return;
      }
    } catch (_) {}
    state.requests = JSON.parse(localStorage.getItem("nx_requests") || "[]");
  }

  async function submitRequest(payload) {
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const saved = await res.json();
        state.requests.unshift(saved);
        return saved;
      }
    } catch (_) {}
    const fallback = {
      id: "NX-2026-" + Math.floor(1000 + Math.random() * 9000),
      status: "تم الاستلام",
      createdAt: new Date().toISOString().slice(0, 16).replace("T", " "),
      ...payload
    };
    state.requests.unshift(fallback);
    localStorage.setItem("nx_requests", JSON.stringify(state.requests));
    return fallback;
  }

  async function updateRequestStatus(id, status) {
    const item = state.requests.find((r) => r.id === id);
    if (item) item.status = status;
    state.auditLog.unshift({
      time: new Date().toISOString().slice(0, 16).replace("T", " "),
      actor: isAr() ? "إدارة التشغيل" : "Operations Lead",
      action: isAr() ? `تغيير حالة الطلب ${id} إلى «${status}»` : `Updated request ${id} to "${status}"`
    });
    try {
      await fetch(`/api/requests/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ status })
      });
    } catch (_) {
      localStorage.setItem("nx_requests", JSON.stringify(state.requests));
    }
  }

  async function fetchAiKeys() {
    if (!isManager()) {
      state.aiRoles = [];
      return;
    }
    try {
      const res = await fetch("/api/ai/keys", { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        state.aiRoles = Array.isArray(data) ? data : [];
      }
    } catch (_) {}
  }

  async function fetchDbStatus() {
    if (!isManager()) {
      state.dbStatus = null;
      return;
    }
    try {
      const res = await fetch("/api/db/status", { headers: authHeaders() });
      if (res.ok) state.dbStatus = await res.json();
    } catch (_) {}
  }

  async function saveAiRoleKeys(roleId, alternatives) {
    const res = await fetch("/api/ai/keys", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ roleId, alternatives })
    });
    if (res.ok) {
      await fetchAiKeys();
      state.auditLog.unshift({
        time: new Date().toISOString().slice(0, 16).replace("T", " "),
        actor: isAr() ? "مدير المشروع" : "Project Manager",
        action: isAr() ? `تحديث وحفظ بدائل API Key لدور الذكاء الاصطناعي (${roleId})` : `Updated AI API keys for role (${roleId})`
      });
      return true;
    }
    return false;
  }

  // Theme Switcher (Light / Dark / Creative)
  function applyTheme(themeName, notify = false) {
    const valid = ["light", "dark", "creative"].includes(themeName) ? themeName : "light";
    state.theme = valid;
    localStorage.setItem("nx_theme", valid);
    document.documentElement.setAttribute("data-theme", valid);

    const labels = isAr()
      ? { light: "فاتح", dark: "داكن", creative: "إبداعي" }
      : { light: "Light", dark: "Dark", creative: "Creative" };

    $$("[data-theme-pick]").forEach((btn) => {
      const key = btn.dataset.themePick;
      btn.classList.toggle("active", key === valid);
      btn.setAttribute("aria-pressed", key === valid ? "true" : "false");
      const lbl = btn.querySelector(".theme-btn__label");
      if (lbl && labels[key]) lbl.textContent = labels[key];
    });

    if (notify) {
      const msg = isAr()
        ? `تم تفعيل النمط: ${labels[valid]}`
        : `Theme switched to: ${labels[valid]}`;
      showToast(msg);
    }
  }

  // Language & Direction
  function applyLanguage() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = isAr() ? "rtl" : "ltr";
    $("#lang-toggle").textContent = isAr() ? "EN" : "عربي";
    $("#hdr-portal-btn").textContent = t().nav.portal;
    const adminBtn = $("#hdr-admin-btn");
    if (adminBtn) adminBtn.textContent = t().nav.admin;
    $("#hdr-cta-btn").textContent = t().nav.startProject;
    $("#whatsapp-label").textContent = t().whatsappLabel;
    $("#cookie-text").textContent = t().cookieText;
    $("#cookie-accept-btn").textContent = t().cookieAccept;
    applyTheme(state.theme, false);
    renderNav();
    renderFooter();
  }

  function renderAuthSlot() {
    const slot = $("#hdr-auth-slot");
    const adminBtn = $("#hdr-admin-btn");
    if (adminBtn) {
      adminBtn.style.display = isManager() ? "inline-flex" : "none";
    }
    if (!slot) return;
    if (state.currentUser) {
      const roleLabel = isManager()
        ? (isAr() ? "مدير المشروع" : "Project Manager")
        : (isAr() ? "عميل" : "Client");
      slot.innerHTML = `
        <span class="user-pill ${isManager() ? "user-pill--manager" : ""}">
          <span>${isManager() ? "👑" : "👤"}</span>
          <span>${roleLabel}</span>
        </span>
        <button type="button" class="topbar-link" id="hdr-logout-btn">${t().nav.logout}</button>
      `;
    } else {
      slot.innerHTML = `
        <a href="#/login" class="topbar-link">${t().nav.login}</a>
      `;
    }
  }

  function renderNav() {
    const nav = t().nav;
    const mgr = isManager();
    const links = [
      { href: "#/", label: nav.home },
      { href: "#/services", label: nav.services },
      { href: mgr ? "#/pricing" : "#/pricing/individual", label: mgr ? nav.pricing : (isAr() ? "أسعار الخدمات الفردية" : "Individual Pricing") },
      { href: "#/startups", label: nav.startups },
      { href: "#/portfolio", label: nav.portfolio },
      { href: "#/blog", label: nav.blog },
      { href: "#/about", label: nav.about },
      { href: "#/contact", label: nav.contact }
    ];
    if (mgr) {
      links.push({ href: "#/ai-settings", label: nav.aiHub });
    }
    const current = location.hash || "#/";
    $("#desktop-nav").innerHTML = links
      .map((l) => {
        const isActive =
          current === l.href ||
          (l.href === "#/services" && current.startsWith("#/sector/")) ||
          (l.href.startsWith("#/pricing") && current.startsWith("#/pricing"));
        return `<li><a href="${l.href}" class="${isActive ? "active" : ""}">${l.label}</a></li>`;
      })
      .join("");

    const mobileLinks = [
      ...links,
      { href: "#/portal", label: nav.portal }
    ];
    if (mgr) {
      mobileLinks.push({ href: "#/admin", label: nav.admin });
    }
    mobileLinks.push(
      state.currentUser
        ? { href: "#logout", label: `${nav.logout} (${mgr ? (isAr() ? "مدير المشروع" : "Manager") : (isAr() ? "عميل" : "Client")})`, isLogout: true }
        : { href: "#/login", label: nav.login }
    );
    $("#mobile-drawer").innerHTML = mobileLinks
      .map((l) => `<a href="${l.href}" ${l.isLogout ? 'data-logout-link="1"' : ""}>${l.label}</a>`)
      .join("");

    renderAuthSlot();
  }

  function renderFooter() {
    const nav = t().nav;
    $("#site-footer").innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
              <img src="assets/nexora-icon.svg" alt="NEXORA" style="width:44px;height:44px;" />
              <div>
                <strong style="color:#fff;font-size:1.1rem;">NEXORA Creative Hub</strong>
                <div style="color:var(--nx-yellow);font-size:0.82rem;font-weight:700;">Dream Bigger. Grow Smarter.</div>
              </div>
            </div>
            <p style="font-size:0.9rem;color:rgba(255,255,255,0.74);max-width:340px;">${t().footerDesc}</p>
          </div>
          <div>
            <h4 style="color:#fff;margin-top:0;">${isAr() ? "روابط سريعة" : "Quick Links"}</h4>
            <ul class="footer-links">
              <li><a href="#/services">${nav.services}</a></li>
              <li><a href="${isManager() ? "#/pricing" : "#/pricing/individual"}">${isManager() ? nav.pricing : (isAr() ? "أسعار الخدمات الفردية" : "Individual Pricing")}</a></li>
              <li><a href="#/startups">${nav.startups}</a></li>
              <li><a href="#/portfolio">${nav.portfolio}</a></li>
              <li><a href="#/blog">${nav.blog}</a></li>
            </ul>
          </div>
          <div>
            <h4 style="color:#fff;margin-top:0;">${isAr() ? "المنصة والحسابات" : "Platform"}</h4>
            <ul class="footer-links">
              <li><a href="#/portal">${nav.portal}</a></li>
              ${isManager() ? `<li><a href="#/admin">${nav.admin}</a></li><li><a href="#/ai-settings">${nav.aiHub}</a></li>` : ""}
              <li><a href="#/login">${state.currentUser ? nav.logout : nav.login}</a></li>
              <li><a href="#/about">${nav.about}</a></li>
              <li><a href="#/contact">${nav.contact}</a></li>
            </ul>
          </div>
          <div>
            <h4 style="color:#fff;margin-top:0;">${isAr() ? "السياسات القانونية" : "Legal & Policies"}</h4>
            <ul class="footer-links">
              <li><a href="#" data-policy="privacy">${isAr() ? D.policies.privacy.titleAr : D.policies.privacy.titleEn}</a></li>
              <li><a href="#" data-policy="terms">${isAr() ? D.policies.terms.titleAr : D.policies.terms.titleEn}</a></li>
              <li><a href="#" data-policy="refund">${isAr() ? D.policies.refund.titleAr : D.policies.refund.titleEn}</a></li>
              <li><a href="#" data-policy="revisions">${isAr() ? D.policies.revisions.titleAr : D.policies.revisions.titleEn}</a></li>
            </ul>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;padding-top:22px;font-size:0.84rem;color:rgba(255,255,255,0.62);">
          <span>${t().copyright}</span>
          <span><a href="https://wa.me/201064226523" target="_blank" rel="noopener" class="num">+2001064226523</a> • <a href="mailto:mahmoud.albarram@yahoo.com">mahmoud.albarram@yahoo.com</a> • Cairo, Egypt</span>
        </div>
      </div>
    `;
  }

  // Reusable Component Renderers
  function renderServiceCards(items) {
    return items
      .map((s) => {
        const copy = s[state.lang];
        return `
          <article class="card">
            <div class="service-icon">${s.icon}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
              <h3 style="margin:0;">${copy.title}</h3>
            </div>
            <p>${copy.short}</p>
            <a href="#/sector/${s.id}" class="card-link">
              ${t().exploreService} ${isAr() ? "←" : "→"}
            </a>
          </article>
        `;
      })
      .join("");
  }

  function renderPricingCards(list) {
    return list
      .map((pkg) => {
        const copy = pkg[state.lang];
        const price = state.currency === "EGP" ? `${pkg.priceEGP} ${isAr() ? "ج.م" : "EGP"}` : `$${pkg.priceUSD}`;
        const cycle = isAr() ? pkg.cycleAr : pkg.cycleEn;
        return `
          <div class="pricing-card ${pkg.popular ? "pricing-card--popular" : ""}">
            ${pkg.popular ? `<span class="pricing-card__tag">${t().popularLabel}</span>` : ""}
            <h3 style="margin:0;color:var(--nx-deep);font-family:var(--nx-font-en);font-weight:800;">${pkg.name}</h3>
            <p style="margin:6px 0 0;color:var(--nx-ink-muted);font-size:0.9rem;">${copy.desc}</p>
            <div class="pricing-card__price">${price}</div>
            <div class="pricing-card__cycle">${cycle}</div>
            <ul class="pricing-list">
              ${copy.features.map((f) => `<li>${f}</li>`).join("")}
            </ul>
            <div class="pricing-excl">${copy.excl}</div>
            <button type="button" class="btn ${pkg.popular ? "btn--primary" : "btn--outline"}" data-order-pkg="${pkg.name}">
              ${t().orderBtn}
            </button>
          </div>
        `;
      })
      .join("");
  }

  function renderPortfolioCards(items) {
    return items
      .map((p) => {
        const copy = p[state.lang];
        return `
          <article class="portfolio-card">
            <div class="portfolio-thumb" style="background:${p.gradient};">
              <span class="badge badge--dark">${copy.sector}</span>
              <div>
                <h3 style="margin:0 0 4px;color:#fff;font-size:1.25rem;">${copy.title}</h3>
                <span style="font-size:0.86rem;color:rgba(255,255,255,0.85);">${copy.service}</span>
              </div>
            </div>
            <div class="portfolio-body">
              <span class="badge badge--concept" style="align-self:flex-start;">${t().conceptTag}</span>
              <p style="margin:6px 0 10px;color:var(--nx-ink-muted);font-size:0.9rem;flex-grow:1;">${copy.challenge}</p>
              <button type="button" class="card-link" style="background:none;border:none;padding:0;" data-case-id="${p.id}">
                ${t().viewCase} ${isAr() ? "←" : "→"}
              </button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderOrderFormHtml(preselected = "") {
    const servicesOpts = D.services
      .map((s) => {
        const title = s[state.lang].title;
        const sel = preselected && title.includes(preselected) ? "selected" : "";
        return `<option value="${title}" ${sel}>${title}</option>`;
      })
      .join("");

    return `
      <form id="project-order-form" class="form-grid">
        <div class="form-field">
          <label>${isAr() ? "ما اسمك؟ *" : "Your Name *"}</label>
          <input type="text" name="name" required placeholder="${isAr() ? "مثال: محمد أحمد" : "e.g., Karim Hassan"}" />
        </div>
        <div class="form-field">
          <label>${isAr() ? "البريد الإلكتروني *" : "Email Address *"}</label>
          <input type="email" name="email" required placeholder="name@company.com" />
        </div>
        <div class="form-field">
          <label>${isAr() ? "رقم الهاتف / واتساب *" : "Phone / WhatsApp *"}</label>
          <input type="tel" name="phone" required placeholder="+20 100 000 0000" />
        </div>
        <div class="form-field">
          <label>${isAr() ? "الخدمة أو الباقة المطلوبة *" : "Requested Service / Package *"}</label>
          <select name="service" required>
            ${preselected ? `<option value="${preselected}" selected>${preselected}</option>` : ""}
            ${servicesOpts}
            <option value="${isAr() ? "غير متأكد – أحتاج استشارة" : "Not sure – Need consultation"}">${isAr() ? "غير متأكد – أحتاج استشارة" : "Not sure – Need consultation"}</option>
          </select>
        </div>
        <div class="form-field">
          <label>${isAr() ? "طبيعة نشاطك أو فكرتك" : "Business / Industry"}</label>
          <input type="text" name="business" placeholder="${isAr() ? "مثال: متجر ملابس / عيادة / شركة تقنية" : "e.g., E-Commerce / Clinic / SaaS"}" />
        </div>
        <div class="form-field">
          <label>${isAr() ? "الميزانية التقريبية (اختياري)" : "Approximate Budget (Optional)"}</label>
          <select name="budget">
            <option value="">${isAr() ? "اختر النطاق" : "Select range"}</option>
            <option value="< 10,000 EGP">${isAr() ? "أقل من 10,000 ج.م" : "Under 10,000 EGP"}</option>
            <option value="10,000 - 25,000 EGP">10,000 – 25,000 EGP</option>
            <option value="25,000 - 50,000 EGP">25,000 – 50,000 EGP</option>
            <option value="50,000+ EGP">50,000+ EGP / Export USD</option>
          </select>
        </div>
        <div class="form-field form-field--full">
          <label>${isAr() ? "وصف المشروع والهدف المطلوب *" : "Project Brief & Goal *"}</label>
          <textarea name="notes" rows="4" required placeholder="${isAr() ? "أخبرنا عن فكرتك، الجمهور المستهدف، والموعد المرغوب للبدء..." : "Tell us about your idea, target audience, and desired start date..."}"></textarea>
        </div>
        <div class="form-field form-field--full">
          <label style="display:flex;align-items:center;gap:10px;font-weight:600;cursor:pointer;">
            <input type="checkbox" name="consent" required style="width:18px;height:18px;" />
            <span>${isAr() ? "أوافق على استخدام بياناتي للرد على هذا الطلب وفق سياسة الخصوصية." : "I agree to the use of my data to respond to this inquiry per the Privacy Policy."}</span>
          </label>
        </div>
        <div class="form-field form-field--full">
          <button type="submit" class="btn btn--primary btn--lg">${isAr() ? "إرسال الطلب الآن" : "Submit Project Request"}</button>
        </div>
      </form>
    `;
  }

  // Page Views
  function viewHome() {
    const u = t();
    return `
      <!-- Hero -->
      <section class="hero">
        <div class="container hero-grid">
          <div>
            <span class="badge badge--dark">${u.hero.badge}</span>
            <h1 class="hero-title">${u.hero.titleStart}<span>${u.hero.titleHighlight}</span></h1>
            <p class="hero-desc">${u.hero.desc}</p>
            <div class="hero-actions">
              <button type="button" class="btn btn--yellow btn--lg" data-open-order="">${u.hero.ctaPrimary}</button>
              <a href="#/services" class="btn btn--outline-light btn--lg">${u.hero.ctaSecondary}</a>
              <a href="#/portfolio" class="btn btn--outline-light btn--lg">${u.hero.ctaTertiary}</a>
            </div>
            <div class="hero-pillars">
              ${u.hero.pillars.map((p) => `<div class="hero-pillar"><strong>${p.title}</strong><span>${p.desc}</span></div>`).join("")}
            </div>
          </div>
          <div class="hero-visual">
            <div class="hero-card hero-card--logo">
              <img src="assets/nexora-logo.png" alt="NEXORA Creative Hub Logo" />
              <div class="hero-float-badge">
                <div>
                  <small>${u.hero.floatLabel}</small>
                  <strong>${u.hero.floatTitle}</strong>
                </div>
                <span class="badge badge--yellow">NEXORA</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Services -->
      <section class="section">
        <div class="container">
          <div class="section-header">
            <span class="badge">${u.sections.servicesBadge}</span>
            <h2 class="section-title">${u.sections.servicesTitle}</h2>
            <p class="section-subtitle">${u.sections.servicesSub}</p>
          </div>
          <div class="grid-3">${renderServiceCards(D.services)}</div>
        </div>
      </section>

      <!-- How We Work -->
      <section class="section section--lavender">
        <div class="container">
          <div class="section-header section-header--center">
            <span class="badge">${u.sections.howBadge}</span>
            <h2 class="section-title">${u.sections.howTitle}</h2>
            <p class="section-subtitle">${u.sections.howSub}</p>
          </div>
          <div class="grid-4">
            ${u.steps.map((st) => `
              <div class="step-card">
                <div class="step-num">${st.num}</div>
                <h3 style="margin:0 0 8px;color:var(--nx-deep);">${st.title}</h3>
                <p style="margin:0;color:var(--nx-ink-muted);font-size:0.92rem;">${st.desc}</p>
              </div>
            `).join("")}
          </div>
          <div style="text-align:center;margin-top:34px;">
            <button type="button" class="btn btn--primary" data-open-order="${isAr() ? "جلسة استشارية أولية" : "Initial Consultation"}">
              ${isAr() ? "اطلب استشارة أولية" : "Request Initial Consultation"}
            </button>
          </div>
        </div>
      </section>

      <!-- Startup Packages (Manager Only) -->
      ${isManager() ? `
      <section class="section">
        <div class="container">
          <div class="section-header section-header--center">
            <span class="badge badge--yellow">${u.sections.startupsBadge}</span>
            <h2 class="section-title">${u.sections.startupsTitle}</h2>
            <p class="section-subtitle">${u.sections.startupsSub}</p>
          </div>
          <div class="grid-3">${renderPricingCards(D.pricing.startups)}</div>
          <p style="text-align:center;margin-top:24px;font-size:0.86rem;color:var(--nx-ink-muted);">${u.pricingNote}</p>
        </div>
      </section>
      ` : ""}

      <!-- Portfolio -->
      <section class="section section--lavender">
        <div class="container">
          <div class="section-header">
            <span class="badge">${u.sections.portfolioBadge}</span>
            <h2 class="section-title">${u.sections.portfolioTitle}</h2>
            <p class="section-subtitle">${u.sections.portfolioSub}</p>
          </div>
          <div class="grid-3">${renderPortfolioCards(D.portfolio)}</div>
        </div>
      </section>

      <!-- Why NEXORA -->
      <section class="section section--dark">
        <div class="container">
          <div class="section-header">
            <span class="badge badge--dark">${u.sections.whyBadge}</span>
            <h2 class="section-title">${u.sections.whyTitle}</h2>
            <p class="section-subtitle">${u.sections.whySub}</p>
          </div>
          <div class="grid-4">
            ${u.whyPoints.map((w) => `
              <div class="hero-pillar" style="padding:24px;">
                <div style="font-size:1.8rem;margin-bottom:10px;">${w.icon}</div>
                <strong style="font-size:1.05rem;margin-bottom:8px;">${w.title}</strong>
                <span style="font-size:0.9rem;line-height:1.6;">${w.desc}</span>
              </div>
            `).join("")}
          </div>
        </div>
      </section>

      <!-- Insights -->
      <section class="section">
        <div class="container">
          <div class="section-header">
            <span class="badge">${u.sections.blogBadge}</span>
            <h2 class="section-title">${u.sections.blogTitle}</h2>
          </div>
          <div class="grid-3">
            ${D.articles.map((a) => {
              const c = a[state.lang];
              return `
                <article class="card">
                  <span class="badge" style="align-self:flex-start;margin-bottom:12px;">${isAr() ? a.categoryAr : a.categoryEn}</span>
                  <h3>${c.title}</h3>
                  <p>${c.excerpt}</p>
                  <button type="button" class="card-link" style="background:none;border:none;padding:0;" data-article-id="${a.id}">
                    ${u.readMore} ${isAr() ? "←" : "→"}
                  </button>
                </article>
              `;
            }).join("")}
          </div>
        </div>
      </section>

      <!-- FAQ -->
      <section class="section section--lavender">
        <div class="container" style="max-width:900px;">
          <div class="section-header section-header--center">
            <span class="badge">${u.sections.faqBadge}</span>
            <h2 class="section-title">${u.sections.faqTitle}</h2>
          </div>
          <div class="faq-list">
            ${D.faqs.map((f, i) => `
              <div class="faq-item ${i === 0 ? "open" : ""}">
                <button type="button" class="faq-q">
                  <span>${isAr() ? f.qAr : f.qEn}</span>
                  <span>+</span>
                </button>
                <div class="faq-a">${isAr() ? f.aAr : f.aEn}</div>
              </div>
            `).join("")}
          </div>
        </div>
      </section>

      <!-- Closing CTA -->
      <section class="section">
        <div class="container">
          <div style="background:linear-gradient(135deg, var(--nx-deep) 0%, var(--nx-violet) 100%);color:#fff;border-radius:var(--nx-radius-lg);padding:48px 36px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:24px;">
            <div style="max-width:620px;">
              <h2 style="margin:0 0 10px;font-size:clamp(1.5rem,2.6vw,2.1rem);">${u.sections.ctaTitle}</h2>
              <p style="margin:0;color:rgba(255,255,255,0.86);">${u.sections.ctaDesc}</p>
            </div>
            <button type="button" class="btn btn--yellow btn--lg" data-open-order="">${u.sections.ctaBtn}</button>
          </div>
        </div>
      </section>
    `;
  }

  function renderSectorIndex(activeId = "") {
    return `
      <aside class="sector-index" aria-label="${isAr() ? "فهرس القطاعات العشرة" : "10 Sectors Index"}">
        <div class="sector-index__title">
          <span>${isAr() ? "فهرس القطاعات العشرة" : "All 10 Sectors"}</span>
          <span class="badge" style="padding:3px 10px;font-size:0.75rem;">${D.services.length}</span>
        </div>
        <div class="sector-index__list">
          ${D.services.map((s) => {
            const c = s[state.lang];
            const active = s.id === activeId ? "active" : "";
            return `
              <a href="#/sector/${s.id}" class="sector-nav-btn ${active}">
                <span class="sector-nav-btn__icon">${s.icon}</span>
                <span class="sector-nav-btn__meta">
                  <span>${c.title}</span>
                </span>
              </a>
            `;
          }).join("")}
        </div>
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--nx-lavender-border);">
          <button type="button" class="btn btn--primary btn--sm" style="width:100%;" data-open-order="">
            ${t().nav.startProject}
          </button>
        </div>
      </aside>
    `;
  }

  function viewServices() {
    const cats = [
      { id: "all", ar: "الكل", en: "All" },
      { id: "individual", ar: "الخدمات الفردية", en: "Individual Services" },
      { id: "branding", ar: "الهوية والتصميم", en: "Branding & Design" },
      { id: "marketing", ar: "التسويق والسوشيال", en: "Marketing & Social" },
      { id: "web", ar: "المواقع والمتاجر", en: "Web & E-Commerce" },
      { id: "startups", ar: "تأسيس المشروعات", en: "Startups" },
      { id: "content", ar: "المحتوى والفيديو", en: "Video & Content" },
      { id: "consulting", ar: "الاستشارات", en: "Consulting" },
      { id: "feasibility", ar: "دراسات الجدوى", en: "Feasibility Studies" }
    ];
    const filtered = state.serviceFilter === "all" ? D.services : D.services.filter((s) => s.category === state.serviceFilter);
    return `
      <section class="section">
        <div class="container">
          <div class="section-header">
            <span class="badge">${t().sections.servicesBadge}</span>
            <h1 class="section-title">${t().sections.servicesTitle}</h1>
            <p class="section-subtitle">${t().sections.servicesSub}</p>
          </div>
          <div class="sector-layout">
            ${renderSectorIndex()}
            <div>
              <div class="tabs">
                ${cats.map((c) => `<button type="button" class="tab-btn ${state.serviceFilter === c.id ? "active" : ""}" data-svc-filter="${c.id}">${c[state.lang]}</button>`).join("")}
              </div>
              <div class="grid-2">${renderServiceCards(filtered)}</div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  async function runSectorAI(sectorId, stageIdx, inputs) {
    state.aiRunning = true;
    render();
    try {
      const res = await fetch("/api/ai/execute-stage", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          sectorId,
          stageIdx,
          inputs,
          allStageInputs: state.sectorInputs[sectorId] || {},
          lang: state.lang
        })
      });
      if (res.ok) {
        const ai = await res.json();
        if (!state.aiOutputs[sectorId]) state.aiOutputs[sectorId] = {};
        state.aiOutputs[sectorId][stageIdx] = ai;
        localStorage.setItem("nx_ai_outputs", JSON.stringify(state.aiOutputs));
        return ai;
      }
    } catch (_) {} finally {
      state.aiRunning = false;
    }
    return null;
  }

  function renderAIOutputPanel(secId, stageIdx, totalStages) {
    if (state.aiRunning) {
      return `
        <div class="ai-output-panel">
          <strong style="color:var(--nx-violet);">⚡ ${isAr() ? "جارٍ تشغيل فريق NEXORA الذكي وتحليل مدخلاتك..." : "Running NEXORA AI Agent on your inputs..."}</strong>
        </div>
      `;
    }
    const ai = state.aiOutputs[secId] && state.aiOutputs[secId][stageIdx];
    if (!ai) return "";

    const modeBadge = ai.mode === "gemini"
      ? `<span class="badge badge--yellow">✨ Gemini Live AI (${ai.model})</span>`
      : `<span class="badge">🤖 ${ai.model || "NEXORA Local AI"}</span>`;

    return `
      <div class="ai-output-panel">
        <div class="ai-output-header">
          <div>
            <small style="color:var(--nx-violet);font-weight:800;display:block;">${isAr() ? "تنفيذ دور فريق NEXORA عبر الذكاء الاصطناعي" : "NEXORA AI Team Execution"}</small>
            <h3 style="margin:2px 0 0;color:var(--nx-deep);">${ai.agentName}</h3>
          </div>
          ${modeBadge}
        </div>

        <p style="margin:0 0 14px;font-size:0.96rem;color:var(--nx-ink);">${ai.summary}</p>

        ${(ai.insights && ai.insights.length) ? `
          <ul class="pricing-list" style="margin-bottom:14px;">
            ${ai.insights.map((ins) => `<li>${ins}</li>`).join("")}
          </ul>
        ` : ""}

        ${(ai.copySuggestions && ai.copySuggestions.length) ? `
          <div style="margin:14px 0;">
            <strong style="color:var(--nx-deep);font-size:0.92rem;">${isAr() ? "مقترحات الصياغة التسويقية الذكية:" : "AI Marketing Copy Suggestions:"}</strong>
            <div class="ai-copy-grid">
              ${ai.copySuggestions.map((cp) => `
                <div class="ai-copy-card">
                  <span>${cp}</span>
                  <button type="button" class="btn btn--outline btn--sm" data-copy-text="${String(cp).replace(/"/g, "&quot;")}">${isAr() ? "نسخ" : "Copy"}</button>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ""}

        ${ai.deliverableSvg ? `
          <div style="margin:16px 0;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;">
              <strong style="color:var(--nx-deep);">${isAr() ? "معاينة المخرج البصري المولّد:" : "Generated Visual Deliverable Preview:"}</strong>
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn btn--outline btn--sm" data-dl-svg="${secId}-${stageIdx}">⬇ SVG</button>
                <button type="button" class="btn btn--primary btn--sm" data-dl-png="${secId}-${stageIdx}">⬇ PNG</button>
              </div>
            </div>
            <div class="ai-svg-preview" id="ai-svg-box-${secId}-${stageIdx}">
              ${ai.deliverableSvg}
            </div>
          </div>
        ` : ""}

        ${(ai.qaChecklist && ai.qaChecklist.length) ? `
          <div class="ai-qa-row">
            ${ai.qaChecklist.map((q) => `<span class="status-pill status-pill--success">✓ ${q}</span>`).join("")}
          </div>
        ` : ""}

        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-top:16px;padding-top:14px;border-top:1px solid var(--nx-lavender-border);">
          <small style="color:var(--nx-ink-muted);font-weight:700;">${ai.nextStep || ""}</small>
          ${stageIdx < totalStages - 1 ? `
            <button type="button" class="btn btn--yellow btn--sm" data-sector-stage="${stageIdx + 1}" data-sector-id="${secId}">
              ${isAr() ? `الانتقال للمرحلة 0${stageIdx + 2} ←` : `Proceed to Stage 0${stageIdx + 2} →`}
            </button>
          ` : ""}
        </div>
      </div>
    `;
  }

  function renderStageFieldHtml(f, savedVal) {
    const label = isAr() ? f.labelAr : f.labelEn;
    const ph = (isAr() ? f.placeholderAr : f.placeholderEn) || "";
    const req = f.required ? "required" : "";
    const reqStar = f.required ? " *" : "";
    const fullCls = f.full ? "form-field--full" : "";
    const val = savedVal ?? "";

    if (f.type === "checkbox") {
      const checked = savedVal === true || savedVal === "on" ? "checked" : "";
      return `
        <div class="form-field form-field--full">
          <label style="display:flex;align-items:center;gap:10px;font-weight:700;cursor:pointer;background:var(--nx-lavender);padding:12px 14px;border-radius:var(--nx-radius-sm);border:1px solid var(--nx-lavender-border);">
            <input type="checkbox" name="${f.name}" ${checked} ${req} style="width:18px;height:18px;flex-shrink:0;" />
            <span>${label}${reqStar}</span>
          </label>
        </div>
      `;
    }
    if (f.type === "select") {
      return `
        <div class="form-field ${fullCls}">
          <label>${label}${reqStar}</label>
          <select name="${f.name}" ${req}>
            <option value="">${isAr() ? "اختر..." : "Select..."}</option>
            ${(f.options || []).map((o) => `<option value="${o.val}" ${val === o.val ? "selected" : ""}>${isAr() ? o.ar : o.en}</option>`).join("")}
          </select>
        </div>
      `;
    }
    if (f.type === "textarea") {
      return `
        <div class="form-field ${fullCls}">
          <label>${label}${reqStar}</label>
          <textarea name="${f.name}" rows="4" ${req} placeholder="${ph}">${val}</textarea>
        </div>
      `;
    }
    return `
      <div class="form-field ${fullCls}">
        <label>${label}${reqStar}</label>
        <input type="${f.type || "text"}" name="${f.name}" value="${String(val).replace(/"/g, "&quot;")}" ${req} placeholder="${ph}" />
      </div>
    `;
  }

  function viewSector(sectorId) {
    const s = D.services.find((x) => x.id === sectorId) || D.services[0];
    const c = s[state.lang];
    const det = D.sectorDetails[s.id];
    const stages = det.lifecycle || [];
    const activeIdx = Math.min(Math.max(state.sectorStageBySector[s.id] ?? 0, 0), stages.length - 1);
    const activeStage = stages[activeIdx];
    const sectorSaved = state.sectorInputs[s.id] || {};
    const stageSaved = sectorSaved[activeIdx] || {};
    const completedCount = stages.filter((_, idx) => Boolean(sectorSaved[idx] && sectorSaved[idx]._completed)).length;
    const progressPct = Math.round((completedCount / stages.length) * 100);
    const fields = D.getStageInputs(s.id, activeIdx);

    return `
      <section class="section">
        <div class="container">
          <div style="margin-bottom:18px;font-size:0.88rem;color:var(--nx-ink-muted);">
            <a href="#/" style="color:var(--nx-violet);font-weight:700;">${t().nav.home}</a>
            <span> / </span>
            <a href="#/services" style="color:var(--nx-violet);font-weight:700;">${t().nav.services}</a>
            <span> / </span>
            <strong>${c.title}</strong>
          </div>

          <div class="sector-layout">
            ${renderSectorIndex(s.id)}

            <div>
              <!-- Sector Hero -->
              <div class="sector-hero" style="padding:28px;">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
                  <span class="badge badge--dark">${s.icon} ${isAr() ? "مساحة عمل القطاع التفاعلية" : "Interactive Sector Workspace"}</span>
                  <span class="badge badge--yellow">${isAr() ? det.durationAr : det.durationEn}</span>
                </div>
                <h1 style="margin:10px 0 8px;">${c.title}</h1>
                <p style="margin:0;color:rgba(255,255,255,0.88);font-size:0.98rem;max-width:700px;">${c.desc}</p>
              </div>

              ${s.id === "individual-services" ? `
                <div class="card" style="margin-bottom:24px;">
                  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;">
                    <div>
                      <h2 style="margin:0;color:var(--nx-deep);font-size:1.15rem;">${isAr() ? "اختر من بين الخدمات الفردية الـ 13 المشمولة بالقطاع" : "Choose From All 13 Individual Services in This Sector"}</h2>
                      <small style="color:var(--nx-ink-muted);">${isAr() ? "اضغط على أي خدمة لتحديدها تلقائيًا في نموذج طلب الخدمة بالأسفل." : "Click any service below to pre-select it in your client intake screen."}</small>
                    </div>
                    <span class="badge badge--yellow num">13</span>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;gap:8px;">
                    ${D.pricing.individual.map((item, idx) => {
                      const picked = (sectorSaved[0] && sectorSaved[0].selectedService) === item.ar;
                      return `
                        <button type="button" class="tab-btn ${picked ? "active" : ""}" style="padding:8px 14px;font-size:0.84rem;" data-pick-individual="${item.ar}">
                          <span class="num" style="opacity:0.7;">${idx + 1}.</span> ${item[state.lang]}
                        </button>
                      `;
                    }).join("")}
                  </div>
                </div>
              ` : ""}

              ${(det.modules && det.modules.length) ? `
                <div class="card" style="margin-bottom:24px;">
                  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;">
                    <div>
                      <span class="badge badge--yellow">${isAr() ? "هيكل الدراسة الاستشارية الشاملة" : "Comprehensive Study Structure"}</span>
                      <h2 style="margin:8px 0 2px;color:var(--nx-deep);font-size:1.25rem;">${isAr() ? "الأقسام الثمانية المشمولة في دراسة الجدوى" : "8 Modules Covered in Your Feasibility Study"}</h2>
                    </div>
                    <span class="badge num">${det.modules.length}</span>
                  </div>
                  <div class="grid-2" style="gap:14px;">
                    ${det.modules.map((m) => `
                      <div style="background:var(--nx-lavender);border:1px solid var(--nx-lavender-border);border-radius:var(--nx-radius-md);padding:14px 16px;">
                        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
                          <span style="font-size:1.2rem;">${m.icon}</span>
                          <strong style="color:var(--nx-deep);font-size:0.95rem;">${isAr() ? m.titleAr : m.titleEn}</strong>
                        </div>
                        <p style="margin:0;color:var(--nx-ink-muted);font-size:0.85rem;line-height:1.55;">${isAr() ? m.descAr : m.descEn}</p>
                      </div>
                    `).join("")}
                  </div>
                </div>
              ` : ""}

              <!-- Top 6-Stage Stepper Navigation -->
              <div class="stage-stepper-wrap">
                <div class="stage-stepper-head">
                  <div>
                    <strong style="color:var(--nx-deep);font-size:1rem;">${isAr() ? "مراحل تنفيذ الخدمة (من الطلب حتى التسليم النهائي والإغلاق)" : "Service Execution Stages (Request to Final Closure)"}</strong>
                    <div style="font-size:0.82rem;color:var(--nx-ink-muted);">${isManager()
                      ? (isAr() ? "اختر أي مرحلة لعرض دور NEXORA واستكمال مدخلاتك المطلوبة كعميل." : "Select any stage to view NEXORA's role and complete your required client inputs.")
                      : (isAr() ? "اختر أي مرحلة لاستكمال مدخلاتك المطلوبة كعميل ومتابعة تنفيذ طلبك." : "Select any stage to complete your required client inputs and track your order.")}</div>
                  </div>
                  <span class="badge num">${completedCount} / ${stages.length} ${isAr() ? "مكتمل" : "Done"}</span>
                </div>

                <div class="stage-progress-track">
                  <div class="stage-progress-fill" style="width:${progressPct}%;"></div>
                </div>

                <div class="stage-stepper" role="tablist">
                  ${stages.map((st, idx) => {
                    const isDone = Boolean(sectorSaved[idx] && sectorSaved[idx]._completed);
                    const isAct = idx === activeIdx;
                    const rawTitle = isAr() ? st.stageAr : st.stageEn;
                    const cleanTitle = rawTitle.replace(/^\d+\.\s*/, "");
                    return `
                      <button type="button" role="tab" aria-selected="${isAct}" class="stage-step-btn ${isAct ? "active" : ""} ${isDone ? "completed" : ""}" data-sector-stage="${idx}" data-sector-id="${s.id}">
                        <span class="stage-step-btn__top">
                          <span>0${idx + 1}</span>
                          <span>${isDone ? "✓" : isAct ? "●" : ""}</span>
                        </span>
                        <span class="stage-step-btn__label">${cleanTitle}</span>
                      </button>
                    `;
                  }).join("")}
                </div>
              </div>

              <!-- Active Stage Workspace: Client Input Screen -->
              <div class="stage-workspace">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;">
                  <div>
                    <span class="badge">${isAr() ? `المرحلة 0${activeIdx + 1} من 0${stages.length}` : `Stage 0${activeIdx + 1} of 0${stages.length}`}</span>
                    <h2 style="margin:8px 0 0;color:var(--nx-deep);font-size:1.35rem;">${isAr() ? activeStage.stageAr : activeStage.stageEn}</h2>
                  </div>
                  <span class="status-pill status-pill--violet">${isAr() ? `المخرج: ${activeStage.gateAr}` : `Gate: ${activeStage.gateEn}`}</span>
                </div>

                <div class="stage-workspace__banner ${isManager() ? "" : "stage-workspace__banner--single"}">
                  <div>
                    <small>${isAr() ? "المطلوب من العميل في هذه المرحلة" : "Required From Client"}</small>
                    <strong>${isAr() ? activeStage.clientAr : activeStage.clientEn}</strong>
                  </div>
                  ${isManager() ? `
                  <div>
                    <small>${isAr() ? "دور فريق NEXORA" : "NEXORA Team Role"}</small>
                    <strong>${isAr() ? activeStage.teamAr : activeStage.teamEn}</strong>
                  </div>
                  ` : ""}
                </div>

                <h3 style="margin:0 0 14px;color:var(--nx-deep);font-size:1.05rem;">
                  ${isAr() ? "شاشة مدخلات العميل — استكمل البيانات المطلوبة:" : "Client Input Screen — Complete Required Details:"}
                </h3>

                <form id="sector-stage-form" data-sector-id="${s.id}" data-stage-idx="${activeIdx}" class="form-grid">
                  ${fields.map((f) => renderStageFieldHtml(f, stageSaved[f.name])).join("")}

                  <div class="form-field form-field--full">
                    <div class="stage-form-actions">
                      <div style="display:flex;gap:10px;flex-wrap:wrap;">
                        ${activeIdx > 0 ? `<button type="button" class="btn btn--outline btn--sm" data-sector-stage="${activeIdx - 1}" data-sector-id="${s.id}">${isAr() ? "→ المرحلة السابقة" : "← Previous Stage"}</button>` : ""}
                        ${activeIdx < stages.length - 1 ? `<button type="button" class="btn btn--outline btn--sm" data-sector-stage="${activeIdx + 1}" data-sector-id="${s.id}">${isAr() ? "تخطي للمرحلة التالية ←" : "Next Stage →"}</button>` : ""}
                      </div>
                      <button type="submit" class="btn btn--primary">
                        ${isManager()
                          ? (activeIdx === stages.length - 1
                            ? (isAr() ? "اعتماد التسليم وتشغيل وكيل الإغلاق الذكي ✓" : "Confirm Delivery & Run AI Closure ✓")
                            : (isAr() ? "حفظ المدخلات وتشغيل وكيل NEXORA الذكي ⚡" : "Save Inputs & Run NEXORA AI ⚡"))
                          : (activeIdx === stages.length - 1
                            ? (isAr() ? "اعتماد التسليم النهائي وإغلاق المشروع ✓" : "Confirm Final Delivery & Close ✓")
                            : (isAr() ? "حفظ وإرسال مدخلات المرحلة ✓" : "Save & Submit Stage Inputs ✓"))}
                      </button>
                    </div>
                  </div>
                </form>

                ${isManager() ? renderAIOutputPanel(s.id, activeIdx, stages.length) : ""}
              </div>

              <!-- Key Sector Specs & Deliverables Reference -->
              <div class="sector-meta-grid">
                <div class="sector-meta-box">
                  <small>${isAr() ? "مدة التنفيذ الاسترشادية" : "Indicative Timeline"}</small>
                  <strong>${isAr() ? det.durationAr : det.durationEn}</strong>
                </div>
                <div class="sector-meta-box">
                  <small>${isAr() ? "صيغ التسليم النهائية" : "Final Deliverable Formats"}</small>
                  <strong>${isAr() ? det.formatsAr : det.formatsEn}</strong>
                </div>
                <div class="sector-meta-box">
                  <small>${isAr() ? "سياسة الدفع" : "Payment Policy"}</small>
                  <strong>${isAr() ? det.paymentAr : det.paymentEn}</strong>
                </div>
                <div class="sector-meta-box">
                  <small>${isAr() ? "سياسة المراجعات والتعديلات" : "Revision Policy"}</small>
                  <strong>${isAr() ? det.revisionsAr : det.revisionsEn}</strong>
                </div>
              </div>

              <div class="card">
                <h2 style="margin:0 0 14px;color:var(--nx-deep);font-size:1.25rem;">${isAr() ? "ماذا يحصل عليه العميل في هذا القطاع؟" : "What You Receive in This Sector"}</h2>
                <ul class="pricing-list" style="margin-bottom:14px;">
                  ${c.deliverables.map((d) => `<li>${d}</li>`).join("")}
                </ul>
                <div class="pricing-excl" style="margin-bottom:0;">
                  <strong>${isAr() ? "حدود الخدمة والاستثناءات:" : "Scope Boundaries & Exclusions:"}</strong> ${c.limits}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function viewPricing(screen = state.pricingScreen) {
    const mgr = isManager();
    const activeScreen = mgr ? (screen === "individual" ? "individual" : "projects") : "individual";
    state.pricingScreen = activeScreen;

    const projectTabs = [
      { id: "startups", ar: "تأسيس المشروعات", en: "Startup Launch" },
      { id: "feasibility", ar: "دراسات الجدوى الشاملة", en: "Feasibility Studies" },
      { id: "social", ar: "إدارة السوشيال ميديا", en: "Social Media" },
      { id: "branding", ar: "الهوية التجارية", en: "Branding" },
      { id: "websites", ar: "المواقع والمتاجر", en: "Websites" }
    ];

    let bodyHtml = "";
    if (activeScreen === "individual") {
      bodyHtml = `
        <div style="margin-bottom:18px;">
          <h2 style="margin:0 0 6px;color:var(--nx-deep);font-size:1.35rem;">${isAr() ? "شاشة الخدمات الفردية والحملات" : "Individual Services & Ad Campaigns"}</h2>
          <p style="margin:0;color:var(--nx-ink-muted);font-size:0.94rem;">${isAr() ? "اطلب تصميمًا منفردًا أو خدمة إعلانية محددة دون الالتزام بباقة كاملة." : "Order standalone design assets or ad management without committing to a full bundle."}</p>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${isAr() ? "الخدمة" : "Service"}</th>
                <th>${isAr() ? "السعر الاسترشادي" : "Indicative Price"}</th>
                <th>${isAr() ? "الإجراء" : "Action"}</th>
              </tr>
            </thead>
            <tbody>
              ${D.pricing.individual.map((row) => `
                <tr>
                  <td><strong>${row[state.lang]}</strong></td>
                  <td class="num"><strong>${state.currency === "EGP" ? row.egp : row.usd}</strong></td>
                  <td><button type="button" class="btn btn--outline btn--sm" data-order-pkg="${row[state.lang]}">${t().orderBtn}</button></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else {
      const currentTab = projectTabs.some((tb) => tb.id === state.pricingTab) ? state.pricingTab : "startups";
      const list = D.pricing[currentTab] || [];
      bodyHtml = `
        <div style="margin-bottom:18px;">
          <h2 style="margin:0 0 6px;color:var(--nx-deep);font-size:1.35rem;">${isAr() ? "شاشة خدمات المشروعات والباقات المتكاملة" : "Project Services & Integrated Packages"}</h2>
          <p style="margin:0;color:var(--nx-ink-muted);font-size:0.94rem;">${isAr() ? "باقات متكاملة لتأسيس المشروعات، الهوية، المواقع، وإدارة السوشيال ميديا." : "Turnkey bundles for startup launch, branding, websites, and monthly social retainers."}</p>
        </div>
        <div class="tabs">
          ${projectTabs.map((tb) => `<button type="button" class="tab-btn ${currentTab === tb.id ? "active" : ""}" data-pricing-tab="${tb.id}">${tb[state.lang]}</button>`).join("")}
        </div>
        <div class="grid-3">${renderPricingCards(list)}</div>
      `;
    }

    return `
      <section class="section">
        <div class="container">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:18px;margin-bottom:26px;">
            <div>
              <span class="badge badge--yellow">${isAr() ? "كتالوج الأسعار والباقات" : "Pricing & Packages"}</span>
              <h1 class="section-title">${isAr() ? "أسعار واضحة... وخيارات تناسب مرحلة مشروعك" : "Transparent Pricing Tailored to Your Stage"}</h1>
            </div>
            <div style="display:inline-flex;background:var(--nx-lavender);padding:5px;border-radius:var(--nx-radius-pill);border:1px solid var(--nx-lavender-border);">
              <button type="button" class="tab-btn ${state.currency === "EGP" ? "active" : ""}" style="border:none;" data-currency="EGP">${t().currencyEGP}</button>
              <button type="button" class="tab-btn ${state.currency === "USD" ? "active" : ""}" style="border:none;" data-currency="USD">${t().currencyUSD}</button>
            </div>
          </div>

          <!-- Two Separate Screens Switcher (Manager sees both; Client sees Individual only) -->
          ${mgr ? `
          <div class="grid-2" style="margin-bottom:30px;gap:16px;">
            <a href="#/pricing/individual" class="card" style="padding:20px 22px;flex-direction:row;align-items:center;justify-content:space-between;${activeScreen === "individual" ? "background:var(--nx-deep);color:#fff;border-color:var(--nx-deep);box-shadow:var(--nx-shadow-md);" : ""}">
              <div>
                <span class="badge ${activeScreen === "individual" ? "badge--yellow" : ""}" style="margin-bottom:8px;">01</span>
                <h3 style="margin:0 0 4px;${activeScreen === "individual" ? "color:#fff;" : ""}">${isAr() ? "الخدمات الفردية" : "Individual Services"}</h3>
                <p style="margin:0;font-size:0.86rem;${activeScreen === "individual" ? "color:rgba(255,255,255,0.8);" : ""}">${isAr() ? "تصميمات منفردة وإدارة حملات إعلانية" : "Standalone designs & paid ad campaigns"}</p>
              </div>
              <span style="font-size:1.4rem;">🎨</span>
            </a>

            <a href="#/pricing/projects" class="card" style="padding:20px 22px;flex-direction:row;align-items:center;justify-content:space-between;${activeScreen === "projects" ? "background:var(--nx-deep);color:#fff;border-color:var(--nx-deep);box-shadow:var(--nx-shadow-md);" : ""}">
              <div>
                <span class="badge ${activeScreen === "projects" ? "badge--yellow" : ""}" style="margin-bottom:8px;">02</span>
                <h3 style="margin:0 0 4px;${activeScreen === "projects" ? "color:#fff;" : ""}">${isAr() ? "خدمات المشروعات" : "Project Services"}</h3>
                <p style="margin:0;font-size:0.86rem;${activeScreen === "projects" ? "color:rgba(255,255,255,0.8);" : ""}">${isAr() ? "باقات التأسيس، الهوية، المواقع، والسوشيال" : "Startup, branding, web & social packages"}</p>
              </div>
              <span style="font-size:1.4rem;">🚀</span>
            </a>
          </div>
          ` : `
          <div style="margin-bottom:20px;background:var(--nx-lavender);border:1px solid var(--nx-lavender-border);border-radius:var(--nx-radius-md);padding:14px 18px;font-size:0.9rem;color:var(--nx-ink-muted);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
            <span>${isAr() ? "🔒 تظهر لك أسعار الخدمات الفردية فقط. للحصول على عرض سعر مخصص لمشروع متكامل، أرسل تفاصيل مشروعك وسيتواصل معك فريقنا." : "🔒 Showing Individual Services pricing only. For a custom project package quote, please submit your project brief."}</span>
            <button type="button" class="btn btn--primary btn--sm" data-open-order="">${t().nav.startProject}</button>
          </div>
          `}

          ${bodyHtml}

          <div style="margin-top:28px;background:var(--nx-lavender);padding:18px 22px;border-radius:var(--nx-radius-md);font-size:0.9rem;color:var(--nx-ink-muted);">
            ${t().pricingNote}
          </div>
        </div>
      </section>
    `;
  }

  function viewStartups() {
    const stages = isAr()
      ? ["فهم الفكرة والجمهور", "بناء الهوية البصرية", "تجهيز نقاط التواصل", "إعداد مواد الإطلاق", "قياس الاستجابة والنمو"]
      : ["Idea & Audience Clarity", "Brand Identity System", "Digital Touchpoints", "Launch Assets Kit", "Measure & Iterate"];
    return `
      <section class="section">
        <div class="container">
          <div class="section-header">
            <span class="badge badge--yellow">${t().sections.startupsBadge}</span>
            <h1 class="section-title">${t().sections.startupsTitle}</h1>
            <p class="section-subtitle">${t().sections.startupsSub}</p>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin-bottom:44px;">
            ${stages.map((s, idx) => `<div class="step-card"><div class="step-num">0${idx + 1}</div><strong>${s}</strong></div>`).join("")}
          </div>
          ${isManager()
            ? `<div class="grid-3">${renderPricingCards(D.pricing.startups)}</div>`
            : `<div class="card" style="text-align:center;padding:36px 24px;background:var(--nx-lavender);">
                <h3 style="margin:0 0 8px;color:var(--nx-deep);">${isAr() ? "عروض أسعار المشروعات تُحدد حسب نطاق مشروعك" : "Project quotes are tailored to your scope"}</h3>
                <p style="margin:0 auto 18px;max-width:560px;color:var(--nx-ink-muted);">${isAr() ? "يمكنك استعراض أسعار الخدمات الفردية مباشرة أو إرسال فكرة مشروعك للحصول على عرض مخصص." : "Browse Individual Services pricing directly or submit your brief for a tailored project proposal."}</p>
                <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
                  <button type="button" class="btn btn--primary" data-open-order="">${t().nav.startProject}</button>
                  <a href="#/pricing/individual" class="btn btn--outline">${isAr() ? "أسعار الخدمات الفردية" : "Individual Pricing"}</a>
                </div>
              </div>`}
        </div>
      </section>
    `;
  }

  function viewPortfolio() {
    const cats = [
      { id: "all", ar: "الكل", en: "All" },
      { id: "branding", ar: "هوية", en: "Branding" },
      { id: "websites", ar: "مواقع", en: "Websites" },
      { id: "social", ar: "سوشيال", en: "Social" },
      { id: "startups", ar: "مشروعات ناشئة", en: "Startups" },
      { id: "video", ar: "فيديو", en: "Video" }
    ];
    const items = state.portfolioFilter === "all" ? D.portfolio : D.portfolio.filter((p) => p.category === state.portfolioFilter);
    return `
      <section class="section">
        <div class="container">
          <div class="section-header">
            <span class="badge">${t().sections.portfolioBadge}</span>
            <h1 class="section-title">${t().sections.portfolioTitle}</h1>
            <p class="section-subtitle">${t().sections.portfolioSub}</p>
          </div>
          <div class="tabs">
            ${cats.map((c) => `<button type="button" class="tab-btn ${state.portfolioFilter === c.id ? "active" : ""}" data-pf-filter="${c.id}">${c[state.lang]}</button>`).join("")}
          </div>
          <div class="grid-3">${renderPortfolioCards(items)}</div>
        </div>
      </section>
    `;
  }

  function viewBlog() {
    return `
      <section class="section">
        <div class="container">
          <div class="section-header">
            <span class="badge">${t().sections.blogBadge}</span>
            <h1 class="section-title">${t().sections.blogTitle}</h1>
          </div>
          <div class="grid-3">
            ${D.articles.map((a) => {
              const c = a[state.lang];
              return `
                <article class="card">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                    <span class="badge">${isAr() ? a.categoryAr : a.categoryEn}</span>
                    <small style="color:var(--nx-ink-muted);">${isAr() ? a.readTimeAr : a.readTimeEn}</small>
                  </div>
                  <h3>${c.title}</h3>
                  <p>${c.excerpt}</p>
                  <button type="button" class="card-link" style="background:none;border:none;padding:0;" data-article-id="${a.id}">
                    ${t().readMore} ${isAr() ? "←" : "→"}
                  </button>
                </article>
              `;
            }).join("")}
          </div>
        </div>
      </section>
    `;
  }

  function viewAbout() {
    return `
      <section class="section">
        <div class="container" style="max-width:960px;">
          <span class="badge">${isAr() ? "عن NEXORA Creative Hub" : "About NEXORA Creative Hub"}</span>
          <h1 class="section-title">${isAr() ? "نحوّل الفكرة إلى علامة واضحة، والحضور الرقمي إلى نمو مستدام" : "Turning Ideas Into Clear Brands & Measurable Digital Growth"}</h1>
          <p class="section-subtitle" style="margin-bottom:32px;">
            ${isAr()
              ? "NEXORA ليست مجرد صفحة لبيع التصميمات، وليست سوقًا مفتوحًا للمستقلين. إنها وكالة إبداعية رقمية متكاملة بنموذج تشغيل هجين يجمع بين فريق أساسي وشبكة متخصصين لإدارة مشروعك من تحديد الاحتياج وحتى التسليم والمتابعة."
              : "NEXORA is not a template shop or an unmoderated freelance marketplace. We operate as an integrated digital creative agency combining a core management team with vetted specialists."}
          </p>
          <div class="grid-2">
            <div class="card">
              <h3>${isAr() ? "رؤيتنا" : "Our Vision"}</h3>
              <p>${isAr() ? "أن نصبح الشريك الموثوق للأفراد والمشروعات الناشئة والشركات الصغيرة والمتوسطة في بناء هوياتهم وإطلاق حضورهم الرقمي وتسويق خدماتهم." : "To be the trusted single partner for individuals, startups, and SMEs building brands and launching digital experiences."}</p>
            </div>
            <div class="card">
              <h3>${isAr() ? "رسالتنا ومبادئ الشفافية" : "Mission & Transparency"}</h3>
              <p>${isAr() ? "تبسيط الوصول إلى خدمات التصميم والتطوير والتسويق بتجربة شراء واضحة، وأسعار معلنة، ومراحل تنفيذ قابلة للمتابعة، دون وعود مبالغ فيها." : "Simplify creative and digital delivery through transparent pricing, milestone tracking, and honest scope definitions without unrealistic promises."}</p>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function viewContact() {
    return `
      <section class="section">
        <div class="container">
          <div class="grid-2" style="align-items:start;">
            <div>
              <span class="badge">${isAr() ? "ابدأ مشروعك" : "Start Your Project"}</span>
              <h1 class="section-title">${isAr() ? "أخبرنا عن مشروعك، وسنقترح الخطوة الأنسب" : "Tell Us About Your Project"}</h1>
              <p class="section-subtitle" style="margin-bottom:24px;">
                ${isAr() ? "املأ البيانات التالية وسننشئ رقم طلب فوريًا لمتابعته مع فريق المبيعات والمشروعات." : "Complete the brief below to generate an instant request ID for our sales & project team."}
              </p>
              <div class="card" style="background:var(--nx-lavender);">
                <h3>${isAr() ? "مراحل ما بعد الإرسال" : "What Happens Next?"}</h3>
                <ul class="pricing-list" style="margin-bottom:0;">
                  <li>${isAr() ? "تأكيد استلام فوري برقم طلب مرجعي." : "Instant confirmation with a reference ID."}</li>
                  <li>${isAr() ? "مراجعة المتطلبات وتحديد النطاق والميزانية." : "Scope & timeline review by our team."}</li>
                  <li>${isAr() ? "إرسال عرض سعر واضح بمدة الصلاحية وجدول التسليم." : "Transparent quote with delivery milestones."}</li>
                </ul>
              </div>
            </div>
            <div class="card">${renderOrderFormHtml()}</div>
          </div>
        </div>
      </section>
    `;
  }

  function viewPortal() {
    const p = D.seedPortal;
    const tabs = [
      { id: "dashboard", ar: "الرئيسية Dashboard", en: "Dashboard" },
      { id: "requests", ar: "طلباتي My Requests", en: "My Requests" },
      { id: "approvals", ar: "المراجعات Approvals", en: "Approvals" },
      { id: "billing", ar: "الفواتير Billing", en: "Billing" }
    ];

    let content = "";
    if (state.portalTab === "dashboard") {
      content = `
        <div class="kpi-grid">
          <div class="kpi-card"><small>${isAr() ? "مشروعات نشطة" : "Active Projects"}</small><strong>${p.projects.length}</strong></div>
          <div class="kpi-card"><small>${isAr() ? "تنتظر موافقتك" : "Pending Approval"}</small><strong>${state.approvals.filter((a) => a.state === "pending").length}</strong></div>
          <div class="kpi-card"><small>${isAr() ? "فواتير مستحقة" : "Due Invoices"}</small><strong>1</strong></div>
          <div class="kpi-card"><small>${isAr() ? "طلبات مسجلة" : "Total Requests"}</small><strong>${state.requests.length}</strong></div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>${isAr() ? "المشروع" : "Project"}</th><th>${isAr() ? "المسؤول" : "Lead"}</th><th>${isAr() ? "الحالة" : "Status"}</th><th>${isAr() ? "الموعد" : "Due"}</th></tr></thead>
            <tbody>
              ${p.projects.map((pr) => `
                <tr>
                  <td class="num"><strong>${pr.id}</strong></td>
                  <td>${isAr() ? pr.nameAr : pr.nameEn}</td>
                  <td>${pr.lead}</td>
                  <td><span class="status-pill status-pill--violet">${isAr() ? pr.status : pr.statusEn}</span></td>
                  <td class="num">${pr.due}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else if (state.portalTab === "requests") {
      content = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>${isAr() ? "رقم الطلب" : "Request ID"}</th><th>${isAr() ? "الخدمة" : "Service"}</th><th>${isAr() ? "التاريخ" : "Date"}</th><th>${isAr() ? "الحالة" : "Status"}</th></tr></thead>
            <tbody>
              ${state.requests.length ? state.requests.map((r) => `
                <tr>
                  <td class="num"><strong>${r.id}</strong></td>
                  <td>${r.service}</td>
                  <td class="num">${r.createdAt}</td>
                  <td><span class="status-pill status-pill--info">${r.status}</span></td>
                </tr>
              `).join("") : `<tr><td colspan="4">${isAr() ? "لا توجد طلبات مرسلة بعد." : "No submitted requests yet."}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
    } else if (state.portalTab === "approvals") {
      content = `
        <div style="display:flex;flex-direction:column;gap:16px;">
          ${state.approvals.map((a) => `
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
                <h3 style="margin:0;">${isAr() ? a.titleAr : a.titleEn}</h3>
                <span class="status-pill ${a.state === "approved" ? "status-pill--success" : a.state === "changes" ? "status-pill--warning" : "status-pill--violet"}">
                  ${a.state === "approved" ? (isAr() ? "معتمد" : "Approved") : a.state === "changes" ? (isAr() ? "تعديل مطلوب" : "Changes Requested") : (isAr() ? "بانتظار مراجعة العميل" : "Pending Review")}
                </span>
              </div>
              <small style="color:var(--nx-ink-muted);margin-bottom:12px;">${a.project} • ${a.date}</small>
              ${a.notes ? `<p style="background:var(--nx-lavender);padding:10px 14px;border-radius:8px;">${a.notes}</p>` : ""}
              ${a.state === "pending" ? `
                <div style="display:flex;gap:10px;flex-wrap:wrap;">
                  <button type="button" class="btn btn--primary btn--sm" data-approve-id="${a.id}">${isAr() ? "اعتماد النسخة" : "Approve Version"}</button>
                  <button type="button" class="btn btn--outline btn--sm" data-revise-id="${a.id}">${isAr() ? "طلب تعديل" : "Request Revision"}</button>
                </div>
              ` : ""}
            </div>
          `).join("")}
        </div>
      `;
    } else {
      content = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>${isAr() ? "الفاتورة" : "Invoice"}</th><th>${isAr() ? "البيان" : "Description"}</th><th>${isAr() ? "المبلغ" : "Amount"}</th><th>${isAr() ? "الحالة" : "Status"}</th></tr></thead>
            <tbody>
              ${p.invoices.map((inv) => `
                <tr>
                  <td class="num"><strong>${inv.id}</strong></td>
                  <td>${isAr() ? inv.titleAr : inv.titleEn}</td>
                  <td class="num"><strong>${inv.amount}</strong></td>
                  <td><span class="status-pill ${inv.status === "مدفوعة" ? "status-pill--success" : "status-pill--warning"}">${isAr() ? inv.status : inv.statusEn}</span></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    }

    return `
      <section class="section">
        <div class="container">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:24px;">
            <div>
              <span class="badge">${isAr() ? "بوابة العميل (نسخة تفاعلية)" : "Client Portal (Interactive Demo)"}</span>
              <h1 class="section-title" style="margin-bottom:0;">${isAr() ? p.clientName : p.clientNameEn}</h1>
            </div>
            <button type="button" class="btn btn--primary btn--sm" data-open-order="">+ ${isAr() ? "طلب جديد" : "New Request"}</button>
          </div>
          <div class="app-shell">
            <aside class="sidebar-nav">
              ${tabs.map((tb) => `<button type="button" class="${state.portalTab === tb.id ? "active" : ""}" data-portal-tab="${tb.id}">${isAr() ? tb.ar : tb.en}</button>`).join("")}
            </aside>
            <div>${content}</div>
          </div>
        </div>
      </section>
    `;
  }

  function viewAdmin() {
    const statuses = ["تم الاستلام", "قيد المراجعة", "عرض سعر مرسل", "بانتظار الدفعة", "قيد التنفيذ", "بانتظار مراجعة العميل", "مكتمل"];
    return `
      <section class="section">
        <div class="container">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:24px;">
            <div>
              <span class="badge badge--yellow">${isAr() ? "لوحة الإدارة والتشغيل (CRM & Operations)" : "Admin & Operations Panel"}</span>
              <h1 class="section-title" style="margin-bottom:0;">${isAr() ? "متابعة الطلبات والمشروعات وسجل التدقيق" : "Requests, Projects & Audit Log"}</h1>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
              <button type="button" class="btn btn--outline btn--sm" id="btn-toggle-pw-panel">🔑 ${isAr() ? "تغيير كلمة المرور" : "Change Password"}</button>
              <a href="#/ai-settings" class="btn btn--primary btn--sm">🤖 ${t().nav.aiHub}</a>
            </div>
          </div>

          <div class="card" id="admin-change-pw-card" style="display:none;margin-bottom:24px;border-width:1.5px;border-color:var(--nx-violet);">
            <h2 style="margin:0 0 6px;color:var(--nx-deep);font-size:1.1rem;">🔐 ${isAr() ? "تغيير كلمة مرور مدير النظام" : "Change Manager Password"}</h2>
            <small style="display:block;color:var(--nx-ink-muted);margin-bottom:14px;">${isAr() ? "يتم التحقق من كلمة المرور الحالية وتحديثها فورًا في قاعدة بيانات Neon Postgres." : "Verifies your current password and updates it immediately in Neon Postgres."}</small>
            <div class="auth-error" id="admin-pw-error" style="margin-bottom:10px;"></div>
            <form id="admin-change-pw-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;align-items:end;">
              <div class="form-field">
                <label>${isAr() ? "كلمة المرور الحالية" : "Current Password"}</label>
                <input type="password" name="currentPassword" required placeholder="••••••••" />
              </div>
              <div class="form-field">
                <label>${isAr() ? "كلمة المرور الجديدة" : "New Password"}</label>
                <input type="password" name="newPassword" required minlength="6" placeholder="••••••••" />
              </div>
              <div class="form-field">
                <label>${isAr() ? "تأكيد كلمة المرور الجديدة" : "Confirm New Password"}</label>
                <input type="password" name="confirmPassword" required minlength="6" placeholder="••••••••" />
              </div>
              <button type="submit" class="btn btn--primary btn--sm" style="height:44px;">${isAr() ? "حفظ كلمة المرور الجديدة" : "Save New Password"}</button>
            </form>
          </div>
          <div class="kpi-grid">
            <div class="kpi-card"><small>${isAr() ? "إجمالي الطلبات" : "Total Requests"}</small><strong>${state.requests.length}</strong></div>
            <div class="kpi-card"><small>${isAr() ? "فرص مفتوحة" : "Open Leads"}</small><strong>${state.requests.filter((r) => r.status !== "مكتمل").length}</strong></div>
            <div class="kpi-card"><small>${isAr() ? "مشروعات نشطة" : "Active Projects"}</small><strong>2</strong></div>
            <div class="kpi-card"><small>${isAr() ? "إيراد الشهر (تجريبي)" : "Monthly Revenue (Demo)"}</small><strong>68,400 EGP</strong></div>
          </div>

          <div class="card" style="margin-bottom:28px;border-width:1.5px;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
              <div>
                <h2 style="margin:0 0 4px;color:var(--nx-deep);font-size:1.15rem;">🗄️ ${isAr() ? "ربط قاعدة البيانات الخارجية — Neon Postgres" : "External Database — Neon Postgres"}</h2>
                <small style="color:var(--nx-ink-muted);">${isAr() ? "عند ربط رابط الاتصال (Connection String) من Neon، تُنشأ الجداول وتُرحّل البيانات تلقائيًا ويُحفظ الرابط في .env." : "Connect your Neon PostgreSQL URL to auto-create tables, migrate seed data, and persist securely in .env."}</small>
              </div>
              <span class="status-pill ${state.dbStatus?.connected ? "status-pill--success" : "status-pill--warning"}">
                ${state.dbStatus?.connected
                  ? (isAr() ? `متصل: ${state.dbStatus.host}` : `Connected: ${state.dbStatus.host}`)
                  : (isAr() ? "التخزين الحالي: ملفات JSON محلية" : "Current: Local JSON Files")}
              </span>
            </div>
            <form id="neon-connect-form" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
              <input type="password" name="connectionString" autocomplete="off" required placeholder="postgresql://neondb_owner:...@ep-xxx.aws.neon.tech/neondb?sslmode=require" style="flex:1;min-width:260px;padding:10px 14px;border-radius:var(--nx-radius-sm);border:1.5px solid var(--nx-lavender-border);" />
              <button type="submit" class="btn btn--primary btn--sm">${isAr() ? "اختبار الاتصال والربط التلقائي" : "Test & Connect Neon"}</button>
            </form>
          </div>

          <h2 style="color:var(--nx-deep);margin:24px 0 12px;">${isAr() ? "الطلبات الواردة (تُحفظ محليًا على الخادم)" : "Incoming Requests (Persisted on Local Server)"}</h2>
          <div class="table-wrap" style="margin-bottom:32px;">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>${isAr() ? "العميل" : "Client"}</th>
                  <th>${isAr() ? "الهاتف" : "Phone"}</th>
                  <th>${isAr() ? "الخدمة" : "Service"}</th>
                  <th>${isAr() ? "الحالة" : "Status"}</th>
                </tr>
              </thead>
              <tbody>
                ${state.requests.map((r) => `
                  <tr>
                    <td class="num"><strong>${r.id}</strong></td>
                    <td>${r.name}<br><small style="color:var(--nx-ink-muted);">${r.email}</small></td>
                    <td class="num">${r.phone}</td>
                    <td>${r.service}</td>
                    <td>
                      <select data-admin-status="${r.id}" style="padding:6px 10px;border-radius:8px;border:1px solid var(--nx-lavender-border);">
                        ${statuses.map((st) => `<option value="${st}" ${r.status === st ? "selected" : ""}>${st}</option>`).join("")}
                      </select>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>

          <h2 style="color:var(--nx-deep);margin:24px 0 12px;">${isAr() ? "سجل التدقيق (Audit Log)" : "Audit Log"}</h2>
          <div class="table-wrap">
            <table>
              <thead><tr><th>${isAr() ? "الوقت" : "Timestamp"}</th><th>${isAr() ? "المسؤول" : "Actor"}</th><th>${isAr() ? "الإجراء" : "Action"}</th></tr></thead>
              <tbody>
                ${state.auditLog.map((l) => `<tr><td class="num">${l.time}</td><td><strong>${l.actor}</strong></td><td>${l.action}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;
  }

  function viewAiSettings() {
    const roles = state.aiRoles || [];
    const totalSlots = roles.length * 3;
    const savedKeysCount = roles.reduce((acc, r) => acc + (r.alternatives || []).filter((a) => a.hasKey).length, 0);
    const enabledCount = roles.reduce((acc, r) => acc + (r.alternatives || []).filter((a) => a.enabled).length, 0);

    return `
      <section class="section">
        <div class="container">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:26px;">
            <div>
              <span class="badge badge--yellow">🤖 ${isAr() ? "مركز إدارة الذكاء الاصطناعي لمدير المشروع" : "Project Manager AI Control Center"}</span>
              <h1 class="section-title" style="margin-bottom:6px;">${isAr() ? "إعدادات بدائل الذكاء الاصطناعي وربط API Keys" : "AI Roles & 3-Alternative API Key Manager"}</h1>
              <p class="section-subtitle">${isAr() ? "أضف أو عدّل 3 بدائل API Key لكل دور من أدوار المنصة الثمانية بنفس الترتيب المعتمد في الوثيقة مع الحفظ الفوري في قاعدة البيانات." : "Configure 3 API key alternatives per platform role in failover priority order (1 → 2 → 3), persisted to the project database."}</p>
            </div>
            <a href="#/admin" class="btn btn--outline btn--sm">${t().nav.admin}</a>
          </div>

          <div class="kpi-grid">
            <div class="kpi-card"><small>${isAr() ? "الأدوار التشغيلية" : "AI Roles"}</small><strong>${roles.length}</strong></div>
            <div class="kpi-card"><small>${isAr() ? "إجمالي البدائل المتاحة" : "Total Failover Slots"}</small><strong>${totalSlots}</strong></div>
            <div class="kpi-card"><small>${isAr() ? "مفاتيح API المحفوظة" : "Saved API Keys"}</small><strong>${savedKeysCount} / ${totalSlots}</strong></div>
            <div class="kpi-card"><small>${isAr() ? "البدائل المفعّلة" : "Enabled Alternatives"}</small><strong>${enabledCount}</strong></div>
          </div>

          <div style="display:flex;flex-direction:column;gap:22px;">
            ${roles.map((r) => `
              <form class="card ai-role-form" data-role-id="${r.roleId}" style="border-width:1.5px;">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;padding-bottom:14px;margin-bottom:16px;border-bottom:1px solid var(--nx-lavender-border);">
                  <div>
                    <h2 style="margin:0 0 4px;color:var(--nx-deep);font-size:1.2rem;">${isAr() ? r.titleAr : r.titleEn}</h2>
                    <small style="color:var(--nx-ink-muted);">${isAr() ? r.scopeAr : r.scopeEn}</small>
                  </div>
                  <div style="display:flex;align-items:center;gap:10px;">
                    ${r.updatedAt ? `<span class="badge num">${isAr() ? "آخر حفظ:" : "Saved:"} ${r.updatedAt}</span>` : ""}
                    <button type="submit" class="btn btn--primary btn--sm">${isAr() ? "حفظ إعدادات الدور" : "Save Role Keys"}</button>
                  </div>
                </div>

                <div class="grid-3" style="gap:16px;">
                  ${(r.alternatives || []).map((alt) => {
                    const slotLabel = alt.slot === 1
                      ? (isAr() ? "البديل 1 (الأساسي)" : "Alternative 1 (Primary)")
                      : alt.slot === 2
                        ? (isAr() ? "البديل 2 (احتياطي أول)" : "Alternative 2 (Fallback 1)")
                        : (isAr() ? "البديل 3 (احتياطي ثانٍ)" : "Alternative 3 (Fallback 2)");
                    return `
                      <div style="background:var(--nx-lavender);border:1px solid var(--nx-lavender-border);border-radius:var(--nx-radius-md);padding:16px;display:flex;flex-direction:column;gap:10px;" data-slot-box="${alt.slot}">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                          <strong style="color:var(--nx-deep);font-size:0.9rem;">${slotLabel}</strong>
                          <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.8rem;font-weight:700;cursor:pointer;">
                            <input type="checkbox" name="enabled_${alt.slot}" ${alt.enabled ? "checked" : ""} />
                            <span>${isAr() ? "مفعّل" : "Enabled"}</span>
                          </label>
                        </div>

                        <div class="form-field">
                          <label style="font-size:0.8rem;">${isAr() ? "نوع البديل / الأداة" : "Provider / Tool Type"}</label>
                          <select name="provider_${alt.slot}" style="padding:8px 10px;font-size:0.86rem;">
                            ${(r.providerOptions || []).map((opt) => `<option value="${opt}" ${alt.provider === opt ? "selected" : ""}>${opt}</option>`).join("")}
                          </select>
                        </div>

                        <div class="form-field">
                          <label style="font-size:0.8rem;">${isAr() ? "الموديل / Endpoint" : "Model / Endpoint"}</label>
                          <input type="text" name="model_${alt.slot}" value="${String(alt.model || "").replace(/"/g, "&quot;")}" style="padding:8px 10px;font-size:0.86rem;" placeholder="e.g. gemini-2.5-flash" />
                        </div>

                        <div class="form-field">
                          <div style="display:flex;justify-content:space-between;align-items:center;">
                            <label style="font-size:0.8rem;">API Key</label>
                            ${alt.hasKey ? `<span class="status-pill status-pill--success num" style="font-size:0.72rem;">${alt.maskedKey}</span>` : `<span style="font-size:0.74rem;color:var(--nx-ink-muted);">${isAr() ? "غير مضبوط" : "Not set"}</span>`}
                          </div>
                          <input type="password" name="apiKey_${alt.slot}" autocomplete="off" style="padding:8px 10px;font-size:0.86rem;" placeholder="${alt.hasKey ? (isAr() ? "أدخل مفتاحًا جديدًا للاستبدال..." : "Enter new key to replace...") : (isAr() ? "أدخل API Key هنا..." : "Paste API Key...")}" />
                        </div>

                        ${alt.hasKey ? `
                          <button type="button" class="btn btn--outline btn--sm" style="padding:5px 10px;font-size:0.76rem;align-self:flex-start;" data-clear-ai-key="${r.roleId}:${alt.slot}">
                            ${isAr() ? "مسح المفتاح المحفوظ" : "Clear Saved Key"}
                          </button>
                        ` : ""}
                      </div>
                    `;
                  }).join("")}
                </div>
              </form>
            `).join("")}
          </div>
        </div>
      </section>
    `;
  }

  function viewAccessDenied(sectionName) {
    return `
      <section class="section">
        <div class="container">
          <div class="access-denied-card">
            <div style="font-size:3rem;margin-bottom:10px;">🔒</div>
            <span class="badge badge--yellow" style="margin-bottom:12px;">403 — ${isAr() ? "صلاحية غير متاحة" : "Access Restricted"}</span>
            <h1 style="margin:6px 0 12px;color:var(--nx-deep);font-size:1.55rem;">${isAr() ? `هذا القسم مخصص لمدير المشروع فقط (${sectionName})` : `This section is restricted to Project Managers (${sectionName})`}</h1>
            <p style="margin:0 0 24px;color:var(--nx-ink-muted);">
              ${isAr()
                ? "صلاحيات حساب العميل تقتصر على استعراض الخدمات الفردية وإرسال مدخلاتك ومتابعة مشروعاتك من بوابة العميل."
                : "Client permissions are limited to Individual Services pricing, submitting your inputs, and tracking orders in the Client Portal."}
            </p>
            <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
              <a href="#/login" class="btn btn--primary">${isAr() ? "تسجيل الدخول كمدير مشروع" : "Sign In as Manager"}</a>
              <a href="#/pricing/individual" class="btn btn--outline">${isAr() ? "أسعار الخدمات الفردية" : "Individual Pricing"}</a>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function viewLogin() {
    const isReg = state.loginTab === "register";
    return `
      <section class="auth-section">
        <div class="container">
          <div class="auth-card">
            <div class="auth-brand-panel">
              <div>
                <div class="auth-logo-box">
                  <img src="assets/nexora-logo.png" alt="NEXORA Creative Hub" />
                </div>
                <h1 style="margin:26px 0 10px;font-size:clamp(1.5rem,2.6vw,2rem);line-height:1.3;">
                  ${isAr() ? "بوابة الدخول الموحدة والصلاحيات" : "Unified Access & Role Portal"}
                </h1>
                <p style="margin:0;color:rgba(255,255,255,0.82);font-size:0.94rem;">
                  ${isAr()
                    ? "تجربة دخول آمنة تفصل بين صلاحيات إدارة المنصة والذكاء الاصطناعي وبين تجربة العميل المبسّطة."
                    : "Role-based access separating full platform/AI management from the focused client experience."}
                </p>
              </div>

              <div class="auth-role-list">
                <div class="auth-role-item">
                  <strong>👑 ${isAr() ? "مدير المشروع — جميع الصلاحيات" : "Project Manager — Full Access"}</strong>
                  <p>${isAr() ? "الوصول الكامل للباقات وأسعار المشروعات والخدمات الفردية، قسم الذكاء الاصطناعي، لوحة إدارة العملاء (CRM)، وتنفيذ دور المنصة بالذكاء الاصطناعي." : "Full access to all pricing, AI Control Center, CRM Admin Panel, and AI execution."}</p>
                </div>
                <div class="auth-role-item">
                  <strong>👤 ${isAr() ? "العميل — صلاحيات مخصصة" : "Client — Focused Access"}</strong>
                  <p>${isAr() ? "أسعار الخدمات الفردية فقط، واستكمال مدخلات العميل داخل القطاعات ومتابعة الطلبات، مع حجب باقات المشروعات والذكاء الاصطناعي وإدارة العملاء ودور المنصة." : "Individual Services pricing only, client stage inputs, and order tracking. Projects pricing, AI, CRM & platform role hidden."}</p>
                </div>
              </div>
            </div>

            <div class="auth-form-panel">
              <div class="auth-tabs">
                <button type="button" class="${!isReg ? "active" : ""}" data-login-tab="login">${isAr() ? "تسجيل الدخول" : "Sign In"}</button>
                <button type="button" class="${isReg ? "active" : ""}" data-login-tab="register">${isAr() ? "حساب عميل جديد" : "New Client"}</button>
              </div>

              <div class="auth-error" id="auth-error-box"></div>

              ${!isReg ? `
                <form id="nx-login-form" style="display:flex;flex-direction:column;gap:14px;">
                  <div class="form-field">
                    <label>${isAr() ? "اسم المستخدم أو البريد الإلكتروني" : "Username or Email"}</label>
                    <input type="text" name="email" id="login-email" required autocomplete="username" placeholder="admin" />
                  </div>
                  <div class="form-field">
                    <label>${isAr() ? "كلمة المرور" : "Password"}</label>
                    <div class="pw-wrap">
                      <input type="password" name="password" id="login-password" required placeholder="••••••••" />
                      <button type="button" class="pw-toggle" data-toggle-pw="login-password" aria-label="Show/Hide Password">👁</button>
                    </div>
                  </div>
                  <button type="submit" class="btn btn--primary btn--lg" style="margin-top:6px;">
                    ${isAr() ? "دخول إلى المنصة" : "Sign In to Platform"}
                  </button>
                </form>
              ` : `
                <form id="nx-register-form" style="display:flex;flex-direction:column;gap:14px;">
                  <div class="form-field">
                    <label>${isAr() ? "الاسم الكامل / اسم الشركة" : "Full Name / Company"}</label>
                    <input type="text" name="name" required placeholder="${isAr() ? "مثال: أحمد علي" : "e.g., Karim Hassan"}" />
                  </div>
                  <div class="form-field">
                    <label>${isAr() ? "البريد الإلكتروني" : "Email Address"}</label>
                    <input type="email" name="email" required placeholder="name@company.com" />
                  </div>
                  <div class="form-field">
                    <label>${isAr() ? "كلمة المرور (6 أحرف على الأقل)" : "Password (min 6 chars)"}</label>
                    <div class="pw-wrap">
                      <input type="password" name="password" id="reg-password" required minlength="6" placeholder="••••••••" />
                      <button type="button" class="pw-toggle" data-toggle-pw="reg-password" aria-label="Show/Hide Password">👁</button>
                    </div>
                  </div>
                  <button type="submit" class="btn btn--primary btn--lg" style="margin-top:6px;">
                    ${isAr() ? "إنشاء حساب عميل" : "Create Client Account"}
                  </button>
                </form>
              `}
            </div>
          </div>
        </div>
      </section>
    `;
  }

  // Router
  function render() {
    const hash = location.hash || "#/";
    const root = $("#app-root");
    const mgr = isManager();

    if (hash === "#/login") root.innerHTML = viewLogin();
    else if (hash.startsWith("#/sector/")) {
      const sectorId = hash.replace("#/sector/", "").trim();
      root.innerHTML = viewSector(sectorId);
    }
    else if (hash === "#/services") root.innerHTML = viewServices();
    else if (hash === "#/pricing/individual") root.innerHTML = viewPricing("individual");
    else if (hash === "#/pricing/projects") {
      root.innerHTML = mgr ? viewPricing("projects") : viewPricing("individual");
    }
    else if (hash === "#/pricing") root.innerHTML = viewPricing(mgr ? undefined : "individual");
    else if (hash === "#/startups") root.innerHTML = viewStartups();
    else if (hash === "#/portfolio") root.innerHTML = viewPortfolio();
    else if (hash === "#/blog") root.innerHTML = viewBlog();
    else if (hash === "#/about") root.innerHTML = viewAbout();
    else if (hash === "#/contact") root.innerHTML = viewContact();
    else if (hash === "#/portal") root.innerHTML = viewPortal();
    else if (hash === "#/admin") {
      root.innerHTML = mgr ? viewAdmin() : viewAccessDenied(isAr() ? "إدارة العملاء والطلبات" : "CRM & Admin Panel");
    }
    else if (hash === "#/ai-settings") {
      root.innerHTML = mgr ? viewAiSettings() : viewAccessDenied(isAr() ? "الذكاء الاصطناعي" : "AI Hub");
    }
    else root.innerHTML = viewHome();

    renderNav();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // Event Delegation
  document.addEventListener("click", (e) => {
    const themeBtn = e.target.closest("[data-theme-pick]");
    if (themeBtn) {
      applyTheme(themeBtn.dataset.themePick, false);
      return;
    }

    const svcBtn = e.target.closest("[data-service-id]");
    if (svcBtn) {
      const s = D.services.find((x) => x.id === svcBtn.dataset.serviceId);
      if (s) {
        const c = s[state.lang];
        openModal(`
          <span class="badge">${c.starting}</span>
          <h2 style="color:var(--nx-deep);margin:10px 0;">${s.icon} ${c.title}</h2>
          <p>${c.desc}</p>
          <h4 style="color:var(--nx-deep);margin-bottom:8px;">${isAr() ? "ماذا يحصل عليه العميل؟" : "Deliverables"}</h4>
          <ul class="pricing-list">${c.deliverables.map((d) => `<li>${d}</li>`).join("")}</ul>
          <h4 style="color:var(--nx-deep);margin-bottom:6px;">${isAr() ? "آلية التنفيذ" : "Workflow"}</h4>
          <p style="font-size:0.92rem;color:var(--nx-ink-muted);">${c.process}</p>
          <div class="pricing-excl"><strong>${isAr() ? "حدود الخدمة:" : "Scope Notes:"}</strong> ${c.limits}</div>
          <button type="button" class="btn btn--primary" data-order-pkg="${c.title}">${c.cta}</button>
        `);
      }
      return;
    }

    const orderBtn = e.target.closest("[data-open-order], [data-order-pkg]");
    if (orderBtn) {
      const pkg = orderBtn.dataset.orderPkg || "";
      openModal(`
        <span class="badge badge--yellow">${isAr() ? "نموذج طلب مشروع" : "Project Request"}</span>
        <h2 style="color:var(--nx-deep);margin:10px 0 6px;">${isAr() ? "ابدأ مشروعك مع NEXORA" : "Start Your Project With NEXORA"}</h2>
        <p style="color:var(--nx-ink-muted);margin-bottom:20px;">${isAr() ? "أخبرنا عن مشروعك، وسنراجع احتياجاتك ونقترح الخطوة الأنسب." : "Share your brief and our team will respond with clear next steps."}</p>
        ${renderOrderFormHtml(pkg)}
      `);
      return;
    }

    const caseBtn = e.target.closest("[data-case-id]");
    if (caseBtn) {
      const p = D.portfolio.find((x) => x.id === caseBtn.dataset.caseId);
      if (p) {
        const c = p[state.lang];
        openModal(`
          <span class="badge badge--concept">${t().conceptTag}</span>
          <h2 style="color:var(--nx-deep);margin:10px 0 4px;">${c.title}</h2>
          <p style="color:var(--nx-violet);font-weight:700;margin-top:0;">${c.sector} • ${c.service}</p>
          <h4>${isAr() ? "التحدي" : "The Challenge"}</h4>
          <p>${c.challenge}</p>
          <h4>${isAr() ? "الحل ودور NEXORA" : "Solution & NEXORA Role"}</h4>
          <p>${c.solution}</p>
          <h4>${isAr() ? "المخرجات" : "Deliverables"}</h4>
          <ul class="pricing-list">${c.deliverables.map((d) => `<li>${d}</li>`).join("")}</ul>
        `);
      }
      return;
    }

    const artBtn = e.target.closest("[data-article-id]");
    if (artBtn) {
      const a = D.articles.find((x) => x.id === artBtn.dataset.articleId);
      if (a) {
        const c = a[state.lang];
        openModal(`
          <span class="badge">${isAr() ? a.categoryAr : a.categoryEn}</span>
          <h2 style="color:var(--nx-deep);margin:10px 0;">${c.title}</h2>
          <small style="color:var(--nx-ink-muted);">${a.date} • ${isAr() ? a.readTimeAr : a.readTimeEn}</small>
          <p style="margin-top:16px;font-size:1.02rem;line-height:1.85;">${c.body}</p>
          <button type="button" class="btn btn--primary" data-open-order="">${t().nav.startProject}</button>
        `);
      }
      return;
    }

    const polBtn = e.target.closest("[data-policy]");
    if (polBtn) {
      e.preventDefault();
      const pol = D.policies[polBtn.dataset.policy];
      if (pol) {
        openModal(`
          <h2 style="color:var(--nx-deep);margin-top:0;">${isAr() ? pol.titleAr : pol.titleEn}</h2>
          <p style="line-height:1.85;">${isAr() ? pol.bodyAr : pol.bodyEn}</p>
        `);
      }
      return;
    }

    const faqQ = e.target.closest(".faq-q");
    if (faqQ) {
      faqQ.parentElement.classList.toggle("open");
      return;
    }

    if (e.target.closest("#hdr-logout-btn") || e.target.closest("[data-logout-link]")) {
      e.preventDefault();
      logoutUser();
      return;
    }

    const loginTabBtn = e.target.closest("[data-login-tab]");
    if (loginTabBtn) {
      state.loginTab = loginTabBtn.dataset.loginTab;
      render();
      return;
    }

    const pwPanelBtn = e.target.closest("#btn-toggle-pw-panel");
    if (pwPanelBtn) {
      const card = document.getElementById("admin-change-pw-card");
      if (card) card.style.display = card.style.display === "none" ? "block" : "none";
      return;
    }

    const pwToggle = e.target.closest("[data-toggle-pw]");
    if (pwToggle) {
      const input = document.getElementById(pwToggle.dataset.togglePw);
      if (input) input.type = input.type === "password" ? "text" : "password";
      return;
    }

    if (e.target.closest("[data-sector-stage]")) {
      const btn = e.target.closest("[data-sector-stage]");
      const secId = btn.dataset.sectorId;
      state.sectorStageBySector[secId] = Number(btn.dataset.sectorStage);
      render();
      return;
    }

    if (e.target.matches("[data-svc-filter]")) {
      state.serviceFilter = e.target.dataset.svcFilter;
      render();
      return;
    }
    if (e.target.matches("[data-pf-filter]")) {
      state.portfolioFilter = e.target.dataset.pfFilter;
      render();
      return;
    }
    if (e.target.matches("[data-pricing-tab]")) {
      state.pricingTab = e.target.dataset.pricingTab;
      render();
      return;
    }
    if (e.target.matches("[data-currency]")) {
      state.currency = e.target.dataset.currency;
      render();
      return;
    }
    if (e.target.matches("[data-portal-tab]")) {
      state.portalTab = e.target.dataset.portalTab;
      render();
      return;
    }

    const approveBtn = e.target.closest("[data-approve-id]");
    if (approveBtn) {
      const apr = state.approvals.find((a) => a.id === approveBtn.dataset.approveId);
      if (apr) {
        apr.state = "approved";
        apr.notes = isAr() ? "تم الاعتماد رقميًا من العميل" : "Digitally approved by client";
        showToast(isAr() ? "تم اعتماد النسخة بنجاح" : "Version approved");
        render();
      }
      return;
    }

    const pickIndBtn = e.target.closest("[data-pick-individual]");
    if (pickIndBtn) {
      const val = pickIndBtn.dataset.pickIndividual;
      if (!state.sectorInputs["individual-services"]) state.sectorInputs["individual-services"] = {};
      if (!state.sectorInputs["individual-services"][0]) state.sectorInputs["individual-services"][0] = {};
      if (!state.sectorInputs["individual-services"][1]) state.sectorInputs["individual-services"][1] = {};
      state.sectorInputs["individual-services"][0].selectedService = val;
      state.sectorInputs["individual-services"][1].individualItem = val;
      localStorage.setItem("nx_sector_inputs", JSON.stringify(state.sectorInputs));
      state.sectorStageBySector["individual-services"] = 0;
      render();
      const formEl = $("#sector-stage-form");
      if (formEl) formEl.scrollIntoView({ behavior: "smooth", block: "center" });
      showToast(isAr() ? `تم اختيار: ${val}` : `Selected: ${val}`);
      return;
    }

    const copyBtn = e.target.closest("[data-copy-text]");
    if (copyBtn) {
      navigator.clipboard?.writeText(copyBtn.dataset.copyText || "");
      showToast(isAr() ? "تم نسخ النص إلى الحافظة" : "Copied to clipboard");
      return;
    }

    const dlSvgBtn = e.target.closest("[data-dl-svg]");
    if (dlSvgBtn) {
      const box = $(`#ai-svg-box-${dlSvgBtn.dataset.dlSvg}`);
      const svgEl = box && box.querySelector("svg");
      if (svgEl) {
        const blob = new Blob([svgEl.outerHTML], { type: "image/svg+xml;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `nexora-${dlSvgBtn.dataset.dlSvg}.svg`;
        a.click();
      }
      return;
    }

    const dlPngBtn = e.target.closest("[data-dl-png]");
    if (dlPngBtn) {
      const box = $(`#ai-svg-box-${dlPngBtn.dataset.dlPng}`);
      const svgEl = box && box.querySelector("svg");
      if (svgEl) {
        const svgData = new XMLSerializer().serializeToString(svgEl);
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = 1600;
          canvas.height = 900;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, 1600, 900);
          const a = document.createElement("a");
          a.href = canvas.toDataURL("image/png");
          a.download = `nexora-${dlPngBtn.dataset.dlPng}.png`;
          a.click();
        };
        img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgData)));
      }
      return;
    }

    const clearAiBtn = e.target.closest("[data-clear-ai-key]");
    if (clearAiBtn) {
      const [roleId, slotStr] = clearAiBtn.dataset.clearAiKey.split(":");
      const slot = Number(slotStr);
      const role = (state.aiRoles || []).find((r) => r.roleId === roleId);
      if (role) {
        const alternatives = (role.alternatives || []).map((a) => ({
          slot: a.slot,
          provider: a.provider,
          model: a.model,
          enabled: a.enabled,
          clearKey: a.slot === slot
        }));
        saveAiRoleKeys(roleId, alternatives).then((ok) => {
          if (ok) {
            showToast(isAr() ? "تم مسح المفتاح من قاعدة البيانات" : "API key cleared from database");
            render();
          }
        });
      }
      return;
    }

    const revBtn = e.target.closest("[data-revise-id]");
    if (revBtn) {
      const apr = state.approvals.find((a) => a.id === revBtn.dataset.reviseId);
      if (apr) {
        apr.state = "changes";
        apr.notes = isAr() ? "تم إرسال ملاحظات التعديل ضمن الجولة المحددة" : "Revision notes submitted within round";
        showToast(isAr() ? "تم تسجيل طلب التعديل" : "Revision request logged");
        render();
      }
    }
  });

  document.addEventListener("change", async (e) => {
    if (e.target.matches("[data-admin-status]")) {
      const id = e.target.dataset.adminStatus;
      await updateRequestStatus(id, e.target.value);
      showToast(isAr() ? `تم تحديث حالة الطلب ${id}` : `Updated ${id}`);
      render();
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "project-order-form") {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = Object.fromEntries(fd.entries());
      const saved = await submitRequest(payload);
      openModal(`
        <div style="text-align:center;padding:12px 0;">
          <div style="font-size:3rem;margin-bottom:10px;">🎉</div>
          <h2 style="color:var(--nx-deep);margin:0 0 10px;">${isAr() ? "تم استلام طلبك بنجاح" : "Request Received Successfully"}</h2>
          <p style="font-size:1.05rem;">
            ${isAr()
              ? `شكرًا لثقتك في NEXORA. رقم طلبك المرجعي هو: <strong class="num" style="color:var(--nx-violet);">${saved.id}</strong>. سيقوم فريقنا بمراجعته والتواصل معك قريبًا.`
              : `Thank you for choosing NEXORA. Your reference ID is <strong style="color:var(--nx-violet);">${saved.id}</strong>. Our team will reach out shortly.`}
          </p>
          <div style="display:flex;gap:12px;justify-content:center;margin-top:20px;">
            <a href="#/portal" class="btn btn--primary" onclick="document.getElementById('app-modal').classList.remove('open')">${t().nav.portal}</a>
          </div>
        </div>
      `);
      showToast(isAr() ? `تم تسجيل الطلب ${saved.id}` : `Request ${saved.id} saved`);
    }

    if (e.target.id === "sector-stage-form") {
      e.preventDefault();
      const form = e.target;
      const secId = form.dataset.sectorId;
      const stageIdx = Number(form.dataset.stageIdx);
      const fd = new FormData(form);
      const data = Object.fromEntries(fd.entries());
      // Explicitly capture checkboxes
      form.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        data[cb.name] = cb.checked;
      });
      data._completed = true;
      data._savedAt = new Date().toISOString().slice(0, 16).replace("T", " ");

      if (!state.sectorInputs[secId]) state.sectorInputs[secId] = {};
      state.sectorInputs[secId][stageIdx] = data;
      localStorage.setItem("nx_sector_inputs", JSON.stringify(state.sectorInputs));

      const svc = D.services.find((x) => x.id === secId);
      const stages = (D.sectorDetails[secId] && D.sectorDetails[secId].lifecycle) || [];

      // If Stage 0 (Service Request), also persist to /api/requests
      if (stageIdx === 0 && svc) {
        const chosenService = data.selectedService ? `${svc[state.lang].title} — ${data.selectedService}` : svc[state.lang].title;
        const savedReq = await submitRequest({
          name: data.clientName || (state.currentUser?.nameAr || ""),
          email: data.email || (state.currentUser?.email || ""),
          phone: data.phone || "",
          service: chosenService,
          business: secId,
          budget: "",
          notes: data.projectGoal || ""
        });
        showToast(isManager()
          ? (isAr() ? `تم تسجيل الطلب ${savedReq.id} وتشغيل الوكيل الذكي` : `Request ${savedReq.id} saved — Running AI`)
          : (isAr() ? `تم تسجيل طلبك بنجاح برقم ${savedReq.id}` : `Your request ${savedReq.id} was submitted`));
      } else {
        showToast(isManager()
          ? (isAr() ? `تم حفظ المرحلة 0${stageIdx + 1} وتشغيل وكيل NEXORA الذكي` : `Stage 0${stageIdx + 1} saved — Running AI`)
          : (isAr() ? `تم حفظ وإرسال مدخلات المرحلة 0${stageIdx + 1} بنجاح` : `Stage 0${stageIdx + 1} inputs saved`));
      }

      if (isManager()) {
        await runSectorAI(secId, stageIdx, data);
      } else if (stageIdx < stages.length - 1) {
        state.sectorStageBySector[secId] = stageIdx + 1;
      }
      render();
    }

    if (e.target.id === "admin-change-pw-form") {
      e.preventDefault();
      const errBox = $("#admin-pw-error");
      if (errBox) { errBox.classList.remove("show"); errBox.textContent = ""; }
      const fd = new FormData(e.target);
      const currentPassword = String(fd.get("currentPassword") || "");
      const newPassword = String(fd.get("newPassword") || "");
      const confirmPassword = String(fd.get("confirmPassword") || "");
      if (newPassword !== confirmPassword) {
        if (errBox) {
          errBox.textContent = isAr() ? "كلمتا المرور الجديدتان غير متطابقتين" : "New passwords do not match";
          errBox.classList.add("show");
        }
        return;
      }
      try {
        const res = await fetch("/api/auth/change-password", {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ currentPassword, newPassword })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          if (errBox) {
            errBox.textContent = isAr() ? (data.error === "Current password is incorrect" ? "كلمة المرور الحالية غير صحيحة" : (data.error || "فشل تحديث كلمة المرور")) : (data.error || "Password update failed");
            errBox.classList.add("show");
          }
          return;
        }
        e.target.reset();
        const card = document.getElementById("admin-change-pw-card");
        if (card) card.style.display = "none";
        showToast(isAr() ? "تم تغيير كلمة المرور وحفظها في قاعدة البيانات بنجاح" : "Password updated in database successfully");
      } catch (_) {
        if (errBox) {
          errBox.textContent = isAr() ? "تعذر الاتصال بالخادم" : "Network error";
          errBox.classList.add("show");
        }
      }
      return;
    }

    if (e.target.id === "nx-login-form") {
      e.preventDefault();
      const errBox = $("#auth-error-box");
      if (errBox) { errBox.classList.remove("show"); errBox.textContent = ""; }
      const fd = new FormData(e.target);
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          if (errBox) {
            errBox.textContent = isAr() ? "البريد الإلكتروني أو كلمة المرور غير صحيحة" : (data.error || "Invalid credentials");
            errBox.classList.add("show");
          }
          return;
        }
        setSession(data.token, data.user);
        await Promise.all([fetchRequests(), fetchAiKeys(), fetchDbStatus()]);
        applyLanguage();
        showToast(data.user.role === "manager"
          ? (isAr() ? "مرحبًا مدير المشروع — تم تفعيل جميع الصلاحيات" : "Welcome Project Manager — Full access granted")
          : (isAr() ? "مرحبًا بك في بوابة العميل" : "Welcome to the Client Portal"));
        location.hash = data.user.role === "manager" ? "#/admin" : "#/portal";
      } catch (_) {
        if (errBox) {
          errBox.textContent = isAr() ? "تعذر الاتصال بالخادم المحلي" : "Could not reach local server";
          errBox.classList.add("show");
        }
      }
    }

    if (e.target.id === "nx-register-form") {
      e.preventDefault();
      const errBox = $("#auth-error-box");
      if (errBox) { errBox.classList.remove("show"); errBox.textContent = ""; }
      const fd = new FormData(e.target);
      try {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: fd.get("name"), email: fd.get("email"), password: fd.get("password") })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          if (errBox) {
            errBox.textContent = isAr() ? (data.error === "Email already registered" ? "هذا البريد الإلكتروني مسجل بالفعل" : "يرجى التأكد من البيانات (كلمة المرور 6 أحرف على الأقل)") : (data.error || "Registration failed");
            errBox.classList.add("show");
          }
          return;
        }
        setSession(data.token, data.user);
        await fetchRequests();
        applyLanguage();
        showToast(isAr() ? "تم إنشاء حساب العميل بنجاح" : "Client account created");
        location.hash = "#/portal";
      } catch (_) {
        if (errBox) {
          errBox.textContent = isAr() ? "تعذر الاتصال بالخادم المحلي" : "Could not reach local server";
          errBox.classList.add("show");
        }
      }
    }

    if (e.target.classList.contains("ai-role-form")) {
      e.preventDefault();
      const form = e.target;
      const roleId = form.dataset.roleId;
      const fd = new FormData(form);
      const alternatives = [1, 2, 3].map((slot) => ({
        slot,
        provider: fd.get(`provider_${slot}`) || "",
        model: fd.get(`model_${slot}`) || "",
        apiKey: fd.get(`apiKey_${slot}`) || "",
        enabled: form.querySelector(`input[name="enabled_${slot}"]`)?.checked ?? false
      }));
      const ok = await saveAiRoleKeys(roleId, alternatives);
      if (ok) {
        showToast(isAr() ? "تم حفظ بدائل ومفاتيح API في قاعدة البيانات" : "AI alternatives & keys saved to database");
        render();
      } else {
        showToast(isAr() ? "تعذر الحفظ — تأكد من تشغيل الخادم" : "Save failed — check local server");
      }
    }

    if (e.target.id === "neon-connect-form") {
      e.preventDefault();
      const fd = new FormData(e.target);
      const connectionString = String(fd.get("connectionString") || "").trim();
      showToast(isAr() ? "جارٍ اختبار الاتصال بـ Neon وتهيئة الجداول..." : "Testing Neon connection & creating tables...");
      try {
        const res = await fetch("/api/db/connect", {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ connectionString })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          showToast(isAr() ? `فشل الاتصال: ${data.error || "تأكد من الرابط"}` : `Connection failed: ${data.error || "Check URL"}`);
          return;
        }
        await Promise.all([fetchDbStatus(), fetchRequests(), fetchAiKeys()]);
        state.auditLog.unshift({
          time: new Date().toISOString().slice(0, 16).replace("T", " "),
          actor: isAr() ? "مدير المشروع" : "Project Manager",
          action: isAr() ? `ربط قاعدة بيانات Neon Postgres (${data.host})` : `Connected Neon Postgres (${data.host})`
        });
        showToast(isAr() ? `تم الربط بنجاح مع Neon (${data.host})` : `Connected to Neon (${data.host})`);
        render();
      } catch (_) {
        showToast(isAr() ? "تعذر الاتصال بالخادم المحلي" : "Local server unreachable");
      }
    }
  });

  // Init Controls
  $("#lang-toggle").addEventListener("click", () => {
    state.lang = isAr() ? "en" : "ar";
    localStorage.setItem("nx_lang", state.lang);
    applyLanguage();
    render();
  });

  $("#hdr-cta-btn").addEventListener("click", () => {
    openModal(`
      <span class="badge badge--yellow">${isAr() ? "نموذج طلب مشروع" : "Project Request"}</span>
      <h2 style="color:var(--nx-deep);margin:10px 0 6px;">${isAr() ? "ابدأ مشروعك مع NEXORA" : "Start Your Project With NEXORA"}</h2>
      ${renderOrderFormHtml()}
    `);
  });

  $("#mobile-menu-btn").addEventListener("click", () => {
    $("#mobile-drawer").classList.toggle("open");
  });

  $("#mobile-drawer").addEventListener("click", () => {
    $("#mobile-drawer").classList.remove("open");
  });

  $("#modal-close-btn").addEventListener("click", closeModal);
  $("#app-modal").addEventListener("click", (e) => {
    if (e.target.id === "app-modal") closeModal();
  });

  if (localStorage.getItem("nx_cookie_ok")) {
    $("#cookie-bar").classList.add("hidden");
  }
  $("#cookie-accept-btn").addEventListener("click", () => {
    localStorage.setItem("nx_cookie_ok", "1");
    $("#cookie-bar").classList.add("hidden");
  });

  window.addEventListener("scroll", () => {
    $("#site-header").classList.toggle("scrolled", window.scrollY > 12);
  });

  window.addEventListener("hashchange", render);

  // Boot
  (async function init() {
    await verifySession();
    await Promise.all([fetchRequests(), fetchAiKeys(), fetchDbStatus()]);
    applyLanguage();
    render();
  })();
})();
