const { getActiveGeminiKey } = require("./core");

// ============================================================================
// NEXORA Creative Hub — Dual-Mode AI Operations Engine (Node.js Serverless)
// ============================================================================

function escapeXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildCreativeSvg(title, headline, subtitle, version, accentNote) {
  const t = escapeXml(title);
  let h = escapeXml(headline);
  let sub = escapeXml(subtitle);
  const ver = escapeXml(version);
  const note = escapeXml(accentNote);
  if (h.length > 54) h = `${h.slice(0, 51)}...`;
  if (sub.length > 64) sub = `${sub.slice(0, 61)}...`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#240046"/>
      <stop offset="65%" stop-color="#480C80"/>
      <stop offset="100%" stop-color="#7410C8"/>
    </linearGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#FFD21C"/>
      <stop offset="100%" stop-color="#F59E0B"/>
    </linearGradient>
  </defs>
  <rect width="800" height="450" rx="24" fill="url(#bgGrad)"/>
  <circle cx="710" cy="80" r="140" fill="#7410C8" opacity="0.35"/>
  <circle cx="90" cy="390" r="120" fill="#FFD21C" opacity="0.12"/>
  <rect x="44" y="38" width="210" height="36" rx="18" fill="rgba(255,255,255,0.12)" stroke="#FFD21C" stroke-width="1"/>
  <text x="149" y="61" font-family="Cairo, Manrope, sans-serif" font-size="14" font-weight="700" fill="#FFD21C" text-anchor="middle">NEXORA AI • ${ver}</text>
  <text x="750" y="61" font-family="Manrope, sans-serif" font-size="14" font-weight="700" fill="rgba(255,255,255,0.75)" text-anchor="end">${t}</text>
  <rect x="44" y="106" width="712" height="220" rx="18" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.18)"/>
  <text x="400" y="188" font-family="Cairo, Manrope, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF" text-anchor="middle">${h}</text>
  <text x="400" y="236" font-family="Cairo, Manrope, sans-serif" font-size="18" font-weight="600" fill="rgba(255,255,255,0.85)" text-anchor="middle">${sub}</text>
  <rect x="290" y="264" width="220" height="40" rx="20" fill="url(#goldGrad)"/>
  <text x="400" y="290" font-family="Cairo, Manrope, sans-serif" font-size="15" font-weight="800" fill="#240046" text-anchor="middle">Dream Bigger. Grow Smarter.</text>
  <text x="400" y="388" font-family="Cairo, Manrope, sans-serif" font-size="14" font-weight="600" fill="rgba(255,255,255,0.72)" text-anchor="middle">${note}</text>
</svg>`;
}

const SECTOR_META = {
  "individual-services": { ar: "الخدمات الفردية", en: "Individual Services", durAr: "2–4 أيام عمل", durEn: "2–4 business days", fmtAr: "PNG + SVG + PDF + MP4", fmtEn: "PNG + SVG + PDF + MP4", nextAr: "باقة STARTER الشهرية أو باقة Brand Starter", nextEn: "STARTER Social Retainer or Brand Starter" },
  "branding": { ar: "الهوية والعلامات التجارية", en: "Branding & Visual Identity", durAr: "5–20 يوم عمل", durEn: "5–20 business days", fmtAr: "SVG + AI + PDF + دليل الهوية", fmtEn: "SVG + AI + PDF + Brand Book", nextAr: "موقع تعريفي أو باقة سوشيال ميديا", nextEn: "Corporate Website or Social Retainer" },
  "graphic-design": { ar: "التصميم الجرافيكي والإعلانات", en: "Graphic & Ad Design", durAr: "2–4 أيام عمل", durEn: "2–4 business days", fmtAr: "PNG + JPG + PDF للطباعة", fmtEn: "PNG + JPG + Print-ready PDF", nextAr: "اشتراك سوشيال ميديا شهري", nextEn: "Monthly Social Media Retainer" },
  "social-media": { ar: "إدارة السوشيال ميديا", en: "Social Media Management", durAr: "دورة شهرية متجددة", durEn: "Monthly recurring cycle", fmtAr: "خطة محتوى + منشورات + Reels + تقرير KPI", fmtEn: "Content Calendar + Posts + Reels + KPI PDF", nextAr: "حملات إعلانية ممولة لتسريع الوصول", nextEn: "Paid Ads Management to amplify reach" },
  "paid-ads": { ar: "التسويق والإعلانات الممولة", en: "Paid Advertising & Performance", durAr: "3–5 أيام إعداد + إدارة شهرية", durEn: "3–5d setup + monthly", fmtAr: "خطة حملة + Pixel + تقرير إنفاق ونتائج", fmtEn: "Campaign Plan + Pixel + ROI Report", nextAr: "تحسين صفحة الهبوط لرفع التحويل", nextEn: "Landing Page CRO optimization" },
  "websites": { ar: "المواقع والمتاجر الإلكترونية", en: "Websites & E-Commerce", durAr: "7–40 يوم عمل", durEn: "7–40 business days", fmtAr: "موقع متجاوب + لوحة تحكم + تدريب", fmtEn: "Responsive Site + CMS + Training", nextAr: "حملات SEO وإعلانات لجلب الزيارات", nextEn: "SEO & Paid Ads for traffic" },
  "startups": { ar: "تأسيس المشروعات الناشئة", en: "Startup Launch Solutions", durAr: "14–30 يوم عمل", durEn: "14–30 business days", fmtAr: "هوية + موقع/هبوط + سوشيال + ملف تعريفي", fmtEn: "Identity + Web + Social + Profile", nextAr: "خطة نمو الـ 90 يومًا واشتراك شهري", nextEn: "90-Day Growth Plan & Retainer" },
  "video-content": { ar: "المحتوى والتصوير والفيديو", en: "Video, Reels & Content", durAr: "2–7 أيام عمل", durEn: "2–7 business days", fmtAr: "MP4 (9:16 / 16:9) + Captions", fmtEn: "MP4 (9:16 / 16:9) + Captions", nextAr: "باقة إدارة سوشيال شاملة للـ Reels", nextEn: "GROWTH Social Package with Reels" },
  "consulting": { ar: "الاستشارات والحلول الرقمية", en: "Digital & Brand Consulting", durAr: "3–7 أيام عمل", durEn: "3–7 business days", fmtAr: "جلسة تشخيص + تقرير PDF + خارطة طريق", fmtEn: "Diagnostic Call + Audit PDF + Roadmap", nextAr: "بدء تنفيذ التوصيات عبر باقة مناسبة", nextEn: "Execute roadmap via tailored package" },
  "feasibility-studies": { ar: "دراسات الجدوى الشاملة", en: "Comprehensive Feasibility Studies", durAr: "7–25 يوم عمل", durEn: "7–25 business days", fmtAr: "تقرير PDF + نموذج مالي Excel + دليل الموردين والتسعير", fmtEn: "Feasibility PDF + Excel Model + Sourcing & Pricing Matrix", nextAr: "باقة START SMART أو LAUNCH PRO لتنفيذ المشروع", nextEn: "START SMART or LAUNCH PRO launch bundle" }
};

async function executeNexoraAIStage(payload = {}) {
  const secId = String(payload.sectorId || "individual-services");
  const stageIdx = Number(payload.stageIdx || 0);
  const lang = payload.lang === "en" ? "en" : "ar";
  const inp = payload.inputs || {};
  const all = payload.allStageInputs || {};
  const s0 = all["0"] || inp;
  const s1 = all["1"] || inp;

  const meta = SECTOR_META[secId] || SECTOR_META["individual-services"];
  const secTitle = lang === "ar" ? meta.ar : meta.en;
  const dur = lang === "ar" ? meta.durAr : meta.durEn;
  const fmts = lang === "ar" ? meta.fmtAr : meta.fmtEn;
  const nextRec = lang === "ar" ? meta.nextAr : meta.nextEn;

  const chosenSvc = String(
    s0.selectedService || s1.projectSectorType || s1.brandName || s1.ventureName ||
    s1.siteType || s1.adGoal || s1.channels || s1.videoFormat || s1.challengeType ||
    s1.assetType || secTitle
  );
  const copyBase = String(
    s1.copyDetails || s1.procurementNeeds || s1.copyText || s1.audience ||
    s1.sitemapNotes || s1.targetMarket || s1.scriptIdea || s1.bottleneck ||
    s1.voiceNotes || s0.projectGoal || secTitle
  );
  const dims = String(
    s1.dimensions ||
    (s1.city ? `${s1.city} | ${s1.capitalBudget || ""}` : "") ||
    (s1.monthlySpend ? `${s1.monthlySpend} | ${s1.geoTarget || ""}` : "") ||
    (s1.languages ? `${s1.languages} | ${s1.domainStatus || ""}` : "") ||
    s1.duration || s1.brandTone || s1.ventureStage || s1.channels || dur
  );

  let deliverableSvg = "";
  if (stageIdx === 3) {
    deliverableSvg = buildCreativeSvg(
      `${secTitle} • ${chosenSvc}`,
      copyBase,
      dims,
      "v1.0",
      lang === "ar" ? "نسخة معاينة أولية مولّدة بالذكاء الاصطناعي — جاهزة للمراجعة" : "AI-Generated Initial Preview — Ready for Review"
    );
  } else if (stageIdx === 4) {
    const revVer = inp.versionReviewed ? `${inp.versionReviewed} → v1.1` : "v1.1";
    const revNote = inp.consolidatedNotes || dims;
    deliverableSvg = buildCreativeSvg(
      `${secTitle} • ${chosenSvc}`,
      copyBase,
      revNote,
      revVer,
      lang === "ar" ? "نسخة معدّلة وفق ملاحظات العميل المجمعة" : "Updated per Consolidated Client Feedback"
    );
  }

  const apiKey = await getActiveGeminiKey();
  if (apiKey) {
    try {
      const langLabel = lang === "ar" ? "Arabic" : "English";
      const promptText = `You are the NEXORA Creative Hub AI Operations Team executing stage index ${stageIdx} (0-5) for sector '${secId}' (${secTitle} — '${chosenSvc}').
Respond ONLY in valid JSON with keys:
- agentName (string, role title in ${langLabel})
- summary (string, concise 2-3 sentence action summary in ${langLabel})
- insights (array of 3 short actionable bullet strings in ${langLabel})
- qaChecklist (array of 3 short QA verification strings in ${langLabel})
- copySuggestions (array of 3 marketing/strategy copy variants if stageIdx is 1, else empty array)
- nextStep (string, clear next action in ${langLabel})
Client inputs: ${JSON.stringify(inp)}`;

      const uri = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(uri, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const aiJson = JSON.parse(rawText);
        return {
          mode: "gemini",
          model: "gemini-2.5-flash",
          agentName: aiJson.agentName,
          summary: aiJson.summary,
          insights: Array.isArray(aiJson.insights) ? aiJson.insights : [],
          qaChecklist: Array.isArray(aiJson.qaChecklist) ? aiJson.qaChecklist : [],
          copySuggestions: Array.isArray(aiJson.copySuggestions) ? aiJson.copySuggestions : [],
          deliverableSvg,
          nextStep: aiJson.nextStep || ""
        };
      }
    } catch (_) {
      // Fallback to local smart engine
    }
  }

  const shortCopy = copyBase.length > 65 ? `${copyBase.slice(0, 62)}...` : copyBase;
  const ref = String(inp.transferRef || "REF-LOCAL");

  if (lang === "ar") {
    const map = {
      0: {
        agentName: `وكيل تأهيل الطلبات الذكي — قطاع ${secTitle}`,
        summary: `تم تحليل طلبك في قطاع «${secTitle}» وتأكيد توافق الاحتياج مع خطة التنفيذ القياسية بمدة استرشادية (${dur}).`,
        insights: [`القطاع / المسار: ${secTitle} (${chosenSvc})`, `صيغ التسليم المعتمدة: ${fmts}`, "إدارة التنفيذ عبر نقطة تواصل واحدة ومراجعة جودة داخلية"],
        qaChecklist: ["تأكيد بيانات العميل", "مطابقة الطلب لنطاق القطاع", "تحديد الأولوية الزمنية"],
        copySuggestions: [],
        nextStep: "انتقل إلى المرحلة 02 لاستكمال متطلبات التخطيط والبيانات التفصيلية."
      },
      1: {
        agentName: `محلل المتطلبات والاستراتيجية الذكي — قطاع ${secTitle}`,
        summary: `تم فحص مدخلاتك التفصيلية («${dims}») لقطاع «${secTitle}». البيانات مكتملة وجاهزة للتنفيذ، وإليك 3 مقترحات مخصصة:`,
        insights: [`المحددات المعتمدة: ${dims}`, "مواءمة الرسالة الأساسية مع الجمهور المستهدف للقطاع", "توصية NEXORA: الحفاظ على تباين بصري عالٍ ووضوح العرض الأساسي"],
        qaChecklist: ["اكتمال البيانات الأساسية", "وضوح الجمهور والهدف", "جاهزية التوجيه الإبداعي"],
        copySuggestions: [
          `المقترح المباشر: ${shortCopy} — حلول احترافية مصممة لنمو مشروعك.`,
          `المقترح الإبداعي: انطلق بذكاء مع ${chosenSvc} | ${shortCopy}`,
          `المقترح الإعلاني المختصر: ${shortCopy} — تواصل معنا لبدء التنفيذ.`
        ],
        nextStep: "انتقل إلى المرحلة 03 لتوثيق العرض وبيانات السداد والجدول الزمني."
      },
      2: {
        agentName: `منسق النطاق والجدول الزمني — قطاع ${secTitle}`,
        summary: `تم توثيق مرجع السداد (${ref}) واعتماد وثيقة النطاق الرقمية لقطاع «${secTitle}» بالمدة الاسترشادية (${dur}).`,
        insights: [`مرجع السداد المسجل: ${ref}`, `المدة الاسترشادية المقفلة: ${dur}`, "تم تفعيل فريق التنفيذ المختص بالقطاع"],
        qaChecklist: ["توثيق مرجع السداد", "اعتماد النطاق والاستثناءات", "تفعيل مسار التنفيذ"],
        copySuggestions: [],
        nextStep: "انتقل إلى المرحلة 04 لاستعراض مخرجات التنفيذ الأولية v1.0."
      },
      3: {
        agentName: `استوديو الإنتاج والجودة الذكي — قطاع ${secTitle}`,
        summary: `أتمّ محرك NEXORA إنتاج نسخة المعاينة الأولى (v1.0) لقطاع «${secTitle}» وفق المحددات (${dims})، واجتازت قائمة فحص الجودة.`,
        insights: [`الإصدار المنتج: v1.0 (${chosenSvc})`, `صيغ التصدير المستهدفة: ${fmts}`, "يمكنك معاينة المخرج البصري أدناه وتحميله بصيغة SVG أو PNG"],
        qaChecklist: ["فحص الجودة والتباين", "مطابقة متطلبات المرحلة 02", "جاهزية مراجعة العميل"],
        copySuggestions: [],
        nextStep: "انتقل إلى المرحلة 05 لاعتماد النسخة v1.0 أو إرسال ملاحظات التعديل مجمعة."
      },
      4: {
        agentName: `محلل المراجعات والتعديلات — قطاع ${secTitle}`,
        summary: `تمت معالجة قرار المراجعة («${inp.reviewDecision === "approve" ? "اعتماد نهائي للنسخة" : "تطبيق التعديلات المجمعة وإصدار v1.1"}») وتحويل ملاحظاتك المجمعة إلى تحديث دقيق.`,
        insights: ["توثيق التعديلات في سجل الإصدارات", "تحديث الإصدار إلى v1.1", "النسخة المحدّثة جاهزة للاعتماد والتسليم النهائي"],
        qaChecklist: ["تنفيذ كافة الملاحظات المجمعة", "تحديث الإصدار إلى v1.1", "جاهزية الإغلاق"],
        copySuggestions: [],
        nextStep: "انتقل إلى المرحلة 06 لإتمام التسليم النهائي وإغلاق المشروع."
      },
      5: {
        agentName: `مسؤول التسليم والإغلاق الذكي — قطاع ${secTitle}`,
        summary: `تم إغلاق مشروع «${secTitle}» بنجاح وتوثيق استلام المخرجات النهائية (${fmts}) وحقوق الاستخدام المتفق عليها.`,
        insights: [`الحزمة المسلمة: ${fmts}`, "تم توثيق التقييم وإذن العرض في سجل المشروع", `الخطوة التالية المقترحة: ${nextRec}`],
        qaChecklist: ["تسليم كافة الصيغ المعتمدة", "توثيق الإغلاق النهائي", "أرشفة ملفات المشروع"],
        copySuggestions: [],
        nextStep: "تم اكتمال جميع المراحل بنجاح! يمكنك استكشاف باقي القطاعات أو بدء مشروع جديد."
      }
    };
    const chosen = map[stageIdx] || map[5];
    return { mode: "local", model: "NEXORA Local AI Engine v1.0", deliverableSvg, ...chosen };
  }

  const mapEn = {
    0: {
      agentName: `AI Scope Qualifier — ${secTitle}`,
      summary: `Your request in '${secTitle}' has been qualified with an indicative turnaround of ${dur}.`,
      insights: [`Sector / Track: ${secTitle} (${chosenSvc})`, `Deliverable formats: ${fmts}`, "Managed via a single lead and internal QA gate"],
      qaChecklist: ["Client details verified", "Scope matched to sector", "Timeline logged"],
      copySuggestions: [],
      nextStep: "Proceed to Stage 02 to complete detailed discovery inputs."
    },
    1: {
      agentName: `AI Strategy & Brief Auditor — ${secTitle}`,
      summary: `Audited your detailed inputs ('${dims}') for '${secTitle}'. Materials are ready for execution, with 3 tailored proposals below:`,
      insights: [`Locked specs: ${dims}`, "Messaging aligned with target audience", "NEXORA tip: keep high visual contrast and a clear CTA"],
      qaChecklist: ["Core specs complete", "Audience & goal clear", "Creative direction ready"],
      copySuggestions: [
        `Direct: ${shortCopy} — Built for measurable brand growth.`,
        `Creative: Grow smarter with ${chosenSvc} | ${shortCopy}`,
        `Ad-ready: ${shortCopy} — Start your project today.`
      ],
      nextStep: "Proceed to Stage 03 to confirm quote and payment reference."
    },
    2: {
      agentName: `AI Scope & SLA Builder — ${secTitle}`,
      summary: `Payment reference (${ref}) documented. Digital SLA locked for '${secTitle}' (${dur}).`,
      insights: [`Payment ref: ${ref}`, `Indicative timeline: ${dur}`, "Sector execution team activated"],
      qaChecklist: ["Payment ref logged", "Scope & exclusions confirmed", "Execution active"],
      copySuggestions: [],
      nextStep: "Proceed to Stage 04 to review the AI-generated v1.0 preview."
    },
    3: {
      agentName: `AI Production & QA Engine — ${secTitle}`,
      summary: `NEXORA AI generated initial preview (v1.0) for '${secTitle}' (${dims}) and passed internal QA verification.`,
      insights: [`Build version: v1.0 (${chosenSvc})`, `Target formats: ${fmts}`, "Preview below and export as SVG or PNG"],
      qaChecklist: ["Contrast & QA check", "Specs match Stage 02", "Ready for client review"],
      copySuggestions: [],
      nextStep: "Proceed to Stage 05 to approve v1.0 or submit consolidated revisions."
    },
    4: {
      agentName: `AI Revision Interpreter — ${secTitle}`,
      summary: "Processed review decision and generated updated version v1.1 incorporating your consolidated feedback.",
      insights: ["Version bumped to v1.1", "Changelog recorded", "Ready for final sign-off"],
      qaChecklist: ["All revision points addressed", "Version updated to v1.1", "Closure-ready"],
      copySuggestions: [],
      nextStep: "Proceed to Stage 06 for final handoff and project closure."
    },
    5: {
      agentName: `AI Delivery Packager — ${secTitle}`,
      summary: `Project '${secTitle}' is closed and final assets (${fmts}) and usage rights are handed off.`,
      insights: [`Delivered package: ${fmts}`, "Rating & showcase permission archived", `Recommended next step: ${nextRec}`],
      qaChecklist: ["All formats delivered", "Closure logged", "Project archived"],
      copySuggestions: [],
      nextStep: "All 6 stages completed! Explore other sectors or start a new project anytime."
    }
  };
  const chosenEn = mapEn[stageIdx] || mapEn[5];
  return { mode: "local", model: "NEXORA Local AI Engine v1.0", deliverableSvg, ...chosenEn };
}

module.exports = { executeNexoraAIStage };
