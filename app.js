/* ==========================================================
   app.js — مكتبة الأنمي العربية
   عرض الأعمال، البحث، الفلاتر، الترتيب، التقييم، والمفضلة
   ========================================================== */

/* ============================================================
   ⚙️  FB_CONFIG — إعدادات Firebase (الجزء الوحيد اللي تعدّل فيه)
   ------------------------------------------------------------
   من Firebase Console: Project settings ← Your apps ← Web app
   انسخ ٣ قيم بس وحطهم تحت مكان النصوص اللي بين علامات التنصيص:

   apiKey       → يبدأ بـ AIza...
   projectId    → اسم المشروع (زي my-anime-app)
   databaseURL  → https://PROJECT_ID-default-rtdb.firebaseio.com

   authDomain و storageBucket بيتحسبوا لوحدهم من projectId.
   ============================================================ */
window.FB_CONFIG = {
    apiKey: "AIzaSyCH7q9d_cVmB9UTChOvpWIPmqB4lyfL-WU",
    projectId: "exodia-anime-3a6c3",
    databaseURL: "https://exodia-anime-3a6c3-default-rtdb.firebaseio.com"
};
/* ============================================================ */

(function () {
    "use strict";

    /* ---------- تجهيز الإعدادات ---------- */
    var cfg = window.FB_CONFIG || {};
    if (cfg.projectId && !cfg.authDomain) cfg.authDomain = cfg.projectId + ".firebaseapp.com";
    if (cfg.projectId && !cfg.storageBucket) cfg.storageBucket = cfg.projectId + ".appspot.com";

    var READY = !!(cfg.apiKey && cfg.projectId && cfg.databaseURL) &&
        !/PUT_YOUR/i.test(cfg.apiKey + cfg.projectId + cfg.databaseURL);

    /* ---------- طبقة Firebase (REST) ---------- */
    function dbUrl(path) {
        return String(cfg.databaseURL || "").replace(/\/$/, "") + "/" + path + ".json";
    }

    function token() {
        if (window.Auth && window.Auth.getIdToken) return window.Auth.getIdToken();
        return Promise.resolve(null);
    }

    function dbGet(path) {
        if (!READY) return Promise.resolve(null);
        return fetch(dbUrl(path))
            .then(function (res) { return res.ok ? res.json() : null; })
            .catch(function () { return null; });
    }

    function dbPut(path, value) {
        if (!READY) return Promise.resolve(null);
        return token().then(function (idToken) {
            var url = dbUrl(path) + (idToken ? "?auth=" + encodeURIComponent(idToken) : "");
            return fetch(url, { method: "PUT", body: JSON.stringify(value) })
                .then(function (res) { return res.ok ? res.json() : null; });
        }).catch(function () { return null; });
    }

    window.FB = { ready: READY, config: cfg, get: dbGet, put: dbPut, url: dbUrl };

    /* ---------- أدوات صغيرة ---------- */
    function $(sel, root) { return (root || document).querySelector(sel); }
    function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

    var LS = {
        get: function (key, fallback) {
            try {
                var raw = localStorage.getItem(key);
                return raw === null ? fallback : JSON.parse(raw);
            } catch (e) { return fallback; }
        },
        set: function (key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
        }
    };

    var PLACEHOLDER_COVER = "icons/icon-512.png";

    var state = {
        titles: {},      // id -> بيانات العمل
        views: {},       // id -> عدد المشاهدات
        ratings: {},     // id -> { avg, count }
        rawRatings: {},  // id -> { uid: vote }
        cat: "all",
        tag: "all",
        status: "all",
        q: "",
        sort: "new"
    };

    /* ---------- أدوات نصية ---------- */
    function normalizeText(str) {
        if (!str) return "";
        return String(str).toLowerCase()
            .replace(/[إأآا]/g, "ا")
            .replace(/ة/g, "ه")
            .replace(/ى/g, "ي")
            .replace(/[\u064b-\u065f]/g, "")
            .trim();
    }

    function escapeHtml(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function safeUrl(url) {
        var value = String(url || "").trim();
        if (!value) return "";
        // نقبل الروابط الكاملة والمسارات النسبية (زي covers/x.jpg)
        if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:/i.test(value)) return "";
        if (/^\/\//.test(value)) return "";
        return value;
    }

    function toList(value) {
        if (!value) return [];
        if (Array.isArray(value)) return value.filter(Boolean);
        if (typeof value === "string") return [value];
        return Object.keys(value).map(function (k) { return value[k]; }).filter(Boolean);
    }

    function tagList(title) {
        return toList(title && title.tags).map(function (t) { return String(t).trim(); }).filter(Boolean);
    }

    function episodeList(title) {
        if (!title || !title.episodes) return [];
        var raw = title.episodes;
        var list = Array.isArray(raw)
            ? raw.map(function (ep, i) { var o = { id: String(i) }; for (var k in ep) o[k] = ep[k]; return o; })
            : Object.keys(raw).map(function (key) {
                var o = { id: key };
                var ep = raw[key] || {};
                for (var k in ep) o[k] = ep[k];
                return o;
            });
        return list
            .filter(function (ep) { return ep && (ep.title || ep.url); })
            .sort(function (a, b) { return (Number(a.ts) || 0) - (Number(b.ts) || 0); });
    }

    function toast(message) {
        var el = document.createElement("div");
        el.className = "toast";
        el.textContent = message;
        document.body.appendChild(el);
        setTimeout(function () { el.style.transition = "opacity .5s"; el.style.opacity = "0"; }, 2200);
        setTimeout(function () { el.remove(); }, 2800);
    }

    /* ---------- المفضلة (محفوظة على الجهاز) ---------- */
    function favMap() { return LS.get("favs", {}) || {}; }
    function isFav(id) { return favMap()[id] === true; }

    function toggleFav(id) {
        var map = favMap();
        var nowFav = !map[id];
        if (nowFav) { map[id] = true; } else { delete map[id]; }
        LS.set("favs", map);
        if (nowFav && window.Auth && window.Auth.addXP) window.Auth.addXP(5);
        return nowFav;
    }

    /* ---------- البيانات ---------- */
    function computeRatings(raw) {
        var out = {};
        Object.keys(raw || {}).forEach(function (titleId) {
            var votes = raw[titleId] || {};
            var values = Object.keys(votes).map(function (uid) { return Number(votes[uid]); })
                .filter(function (n) { return n >= 1 && n <= 5; });
            if (!values.length) return;
            var sum = values.reduce(function (a, b) { return a + b; }, 0);
            out[titleId] = { avg: sum / values.length, count: values.length };
        });
        return out;
    }

    function loadData() {
        if (!READY) {
            $("#setupBanner").classList.remove("hidden");
            renderAll();
            return;
        }

        Promise.all([dbGet("titles"), dbGet("views"), dbGet("ratings")]).then(function (res) {
            state.titles = res[0] || {};
            state.views = res[1] || {};
            state.rawRatings = res[2] || {};
            state.ratings = computeRatings(state.rawRatings);
            renderAll();
            if (currentDetailId) renderDetail(currentDetailId);
        });
    }

    /* ---------- العرض ---------- */
    function renderAll() {
        renderTrending();
        renderFilterChips();
        renderGrid();
        applyFilters();
    }

    function renderTrending() {
        var wrap = $("#trendingWrap");
        var bar = $("#trendingBar");
        var ids = Object.keys(state.titles)
            .filter(function (id) { return Number(state.views[id]) > 0; })
            .sort(function (a, b) { return Number(state.views[b]) - Number(state.views[a]); })
            .slice(0, 8);

        if (!ids.length) {
            wrap.classList.add("hidden");
            bar.innerHTML = "";
            return;
        }

        wrap.classList.remove("hidden");
        bar.innerHTML = ids.map(function (id) {
            var title = state.titles[id] || {};
            var name = title.title || "بدون اسم";
            var cover = safeUrl(title.cover) || PLACEHOLDER_COVER;
            return '<button class="trending-item" data-open="' + escapeHtml(id) + '">' +
                '<img loading="lazy" src="' + escapeHtml(cover) + '" alt="' + escapeHtml(name) + '">' +
                '<div class="tr-name">' + escapeHtml(name) + '</div></button>';
        }).join("");
    }

    function renderFilterChips() {
        var box = $("#filterBtns");
        var tags = [];
        Object.keys(state.titles).forEach(function (id) {
            tagList(state.titles[id]).forEach(function (tag) {
                if (tags.indexOf(tag) === -1) tags.push(tag);
            });
        });

        var chips = [{ value: "all", label: "🔥 الكل" }, { value: "fav", label: "⭐ المفضلة" }];
        tags.slice(0, 10).forEach(function (tag) { chips.push({ value: tag, label: tag }); });

        box.innerHTML = chips.map(function (chip) {
            return '<button class="filter-btn ' + (state.tag === chip.value ? "active" : "") +
                '" data-tag="' + escapeHtml(chip.value) + '">' + escapeHtml(chip.label) + '</button>';
        }).join("");
    }

    function renderGrid() {
        var grid = $("#mangaGrid");
        var ids = Object.keys(state.titles);

        if (!ids.length) {
            grid.innerHTML = "";
            showLibraryEmpty();
            return;
        }

        $("#libraryEmpty").classList.remove("show");
        grid.innerHTML = ids.map(function (id) { return renderCard(id, state.titles[id] || {}); }).join("");
        applySort();
        revealCards();
    }

    function showLibraryEmpty() {
        var empty = $("#libraryEmpty");
        var icon = $(".empty-icon", empty);
        var title = $(".empty-title", empty);
        var sub = $(".empty-sub", empty);
        var btn = $("#guideBtn");

        if (!READY) {
            icon.textContent = "🔧";
            title.textContent = "لسه محتاج تظبط الإعدادات";
            sub.textContent = "افتح ملف app.js وحط apiKey و projectId و databaseURL بتوع مشروع Firebase بتاعك في بلوك FB_CONFIG اللي فوق، وبعد كده الأعمال اللي تضيفها هتظهر هنا.";
            btn.classList.add("hidden");
        } else {
            icon.textContent = "📚";
            title.textContent = "المكتبة لسه فاضية";
            sub.textContent = "مفيش أعمال متضافة لحد دلوقتي. أول ما تضيف أول عمل وحلقاته في قاعدة البيانات هيظهر هنا على طول.";
            btn.classList.remove("hidden");
        }
        empty.classList.add("show");
    }

    function renderCard(id, title) {
        var name = title.title || "بدون اسم";
        var type = title.type || "الأنمي";
        var status = title.status || "مستمرة";
        var cover = safeUrl(title.cover) || PLACEHOLDER_COVER;
        var eps = episodeList(title).length;
        var views = Number(state.views[id]) || 0;
        var rating = state.ratings[id];
        var isNew = title.ts && (Date.now() - Number(title.ts) < 14 * 24 * 60 * 60 * 1000);
        var tags = tagList(title);
        var desc = String(title.desc || "").trim();

        return '<article class="manga-card"' +
            ' data-id="' + escapeHtml(id) + '"' +
            ' data-cat="' + escapeHtml(type) + '"' +
            ' data-status="' + escapeHtml(status) + '"' +
            ' data-tag="' + escapeHtml(tags[0] || "") + '"' +
            ' data-ts="' + (Number(title.ts) || 0) + '"' +
            ' data-views="' + views + '"' +
            ' data-rating="' + (rating ? rating.avg : 0) + '"' +
            ' data-name="' + escapeHtml(normalizeText(name + " " + desc + " " + tags.join(" "))) + '"' +
            ' data-desc="' + escapeHtml(desc.slice(0, 220)) + '">' +
            '<div class="image-container">' +
            '<span class="badge-type">' + escapeHtml(type) + '</span>' +
            '<span class="badge-free">مجاني 🎁</span>' +
            (isNew ? '<span class="badge-new">جديد 🔥</span>' : "") +
            '<button class="fav-btn ' + (isFav(id) ? "active" : "") + '" data-fav="' + escapeHtml(id) + '" aria-label="إضافة للمفضلة">⭐</button>' +
            '<img loading="lazy" src="' + escapeHtml(cover) + '" alt="' + escapeHtml(name) + '">' +
            '</div>' +
            '<h3 class="manga-title">' + escapeHtml(name) + '</h3>' +
            '<div class="manga-info">' + (eps > 0 ? eps + " حلقة متاحة" : "لسه من غير حلقات") +
            ' | <span class="view-count-text">👁️ ' + views + ' مشاهدة</span>' +
            ' <span class="rate-text">' + (rating && rating.count ? "⭐ " + rating.avg.toFixed(1) : "") + '</span></div>' +
            '<div class="chapters-row"><button class="chapter-btn" data-open="' + escapeHtml(id) + '">' +
            (eps > 0 ? "عرض الحلقات" : "تفاصيل العمل") + '</button></div>' +
            '</article>';
    }

    function renderMeta() {
        $$(".manga-card").forEach(function (card) {
            var id = card.dataset.id;
            var views = Number(state.views[id]) || 0;
            var rating = state.ratings[id];
            var viewEl = $(".view-count-text", card);
            var rateEl = $(".rate-text", card);
            if (viewEl) viewEl.textContent = "👁️ " + views + " مشاهدة";
            if (rateEl) rateEl.textContent = rating && rating.count ? "⭐ " + rating.avg.toFixed(1) : "";
        });
    }

    /* ---------- الفلترة والترتيب ---------- */
    function applyFilters() {
        var cards = $$(".manga-card");
        var shown = 0;

        cards.forEach(function (card) {
            var ok = true;

            if (state.q) {
                var haystack = card.dataset.name || "";
                var words = normalizeText(state.q).split(/\s+/).filter(Boolean);
                ok = words.every(function (word) { return haystack.indexOf(word) !== -1; });
            }
            if (ok && state.cat !== "all") ok = card.dataset.cat === state.cat;
            if (ok && state.status !== "all") ok = card.dataset.status === state.status;
            if (ok && state.tag === "fav") ok = isFav(card.dataset.id);
            else if (ok && state.tag !== "all") ok = card.dataset.tag === state.tag;

            card.style.display = ok ? "" : "none";
            if (ok) shown++;
        });

        $("#emptyFilter").style.display = (shown === 0 && cards.length > 0) ? "block" : "none";
    }

    function applySort() {
        var grid = $("#mangaGrid");
        var cards = $$(".manga-card", grid);
        if (!cards.length) return;

        function num(card, key) { return Number(card.dataset[key]) || 0; }

        cards.sort(function (a, b) {
            if (state.sort === "views") return num(b, "views") - num(a, "views");
            if (state.sort === "rating") return num(b, "rating") - num(a, "rating");
            if (state.sort === "name") return String(a.dataset.name).localeCompare(String(b.dataset.name), "ar");
            return num(b, "ts") - num(a, "ts");
        });

        cards.forEach(function (card) { grid.appendChild(card); });
    }

    function setCategory(cat) {
        var btn = $('.category-btn[data-cat="' + cat + '"]');
        var wasActive = state.cat === cat;
        $$(".category-btn").forEach(function (b) { b.classList.remove("active"); });
        if (wasActive) {
            state.cat = "all";
        } else {
            state.cat = cat;
            if (btn) btn.classList.add("active");
        }
        applyFilters();
        $("#mangaGrid").scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function setTag(tag) {
        state.tag = tag;
        $$(".filter-btn").forEach(function (b) { b.classList.toggle("active", b.dataset.tag === tag); });
        applyFilters();
    }

    /* ---------- نافذة تفاصيل العمل ---------- */
    var currentDetailId = null;

    function openDetail(id) {
        if (!state.titles[id]) return;
        currentDetailId = id;
        renderDetail(id);
        openModal("detailModal");
        addView(id);
    }

    function myVote(id) {
        var user = window.Auth && window.Auth.getUser ? window.Auth.getUser() : null;
        if (!user || !user.uid) return 0;
        var votes = state.rawRatings[id] || {};
        return votes[user.uid] ? Number(votes[user.uid]) : 0;
    }

    function renderDetail(id) {
        var title = state.titles[id] || {};
        var body = $("#detailBody");
        var name = title.title || "بدون اسم";
        var cover = safeUrl(title.cover) || PLACEHOLDER_COVER;
        var eps = episodeList(title);
        var rating = state.ratings[id];
        var vote = myVote(id);
        var views = Number(state.views[id]) || 0;
        var tags = tagList(title);

        var stars = [1, 2, 3, 4, 5].map(function (n) {
            return '<button class="star ' + (n <= vote ? "on" : "") + '" data-rate="' + n + '" aria-label="' + n + ' نجوم">★</button>';
        }).join("");

        var episodesHtml = eps.length
            ? '<div class="ep-list">' + eps.map(function (ep) {
                var url = safeUrl(ep.url);
                var label = escapeHtml(ep.title || "حلقة");
                return url
                    ? '<a class="ep-item" href="' + escapeHtml(url) + '" target="_blank" rel="noopener"><span>' + label + '</span><span class="ep-play">▶ مشاهدة</span></a>'
                    : '<div class="ep-item"><span>' + label + '</span><span class="ep-play">🔒 الرابط لسه</span></div>';
            }).join("") + '</div>'
            : '<div class="mini-empty">لسه مفيش حلقات مضافة للعمل دا.<br>أول ما تنزل حلقاته هتظهر هنا.</div>';

        body.innerHTML =
            '<img class="detail-cover" src="' + escapeHtml(cover) + '" alt="' + escapeHtml(name) + '">' +
            '<h3 class="detail-title">' + escapeHtml(name) + '</h3>' +
            '<div class="detail-meta">' +
            '<span class="pill">' + escapeHtml(title.type || "الأنمي") + '</span>' +
            '<span class="pill">' + escapeHtml(title.status || "مستمرة") + '</span>' +
            '<span class="pill">👁️ ' + views + ' مشاهدة</span>' +
            tags.map(function (tag) { return '<span class="pill">' + escapeHtml(tag) + '</span>'; }).join("") +
            '</div>' +
            (title.desc ? '<p class="detail-desc">' + escapeHtml(title.desc) + '</p>' : "") +
            '<div class="stars">' + stars + '</div>' +
            '<div class="rate-note">' + (rating && rating.count
                ? "متوسط التقييم " + rating.avg.toFixed(1) + " من 5 — " + rating.count + " تقييم"
                : "كن أول واحد يقيّم العمل") + '</div>' +
            episodesHtml;
    }

    function rate(id, value) {
        var user = window.Auth && window.Auth.getUser ? window.Auth.getUser() : null;
        if (!user || !user.uid) {
            toast("سجّل دخول الأول عشان تقيّم ⭐");
            if (window.Auth && window.Auth.openAuth) window.Auth.openAuth("login");
            return;
        }
        dbPut("ratings/" + id + "/" + user.uid, value).then(function () {
            if (!state.rawRatings[id]) state.rawRatings[id] = {};
            state.rawRatings[id][user.uid] = value;
            state.ratings = computeRatings(state.rawRatings);
            if (window.Auth.addXP) window.Auth.addXP(10);
            renderDetail(id);
            renderMeta();
            toast("تم تسجيل تقييمك: " + value + "/5 ⭐");
        });
    }

    function addView(id) {
        var seen = LS.get("view_ts", {}) || {};
        var now = Date.now();
        if (seen[id] && now - seen[id] < 30 * 60 * 1000) return;
        seen[id] = now;
        LS.set("view_ts", seen);

        var next = (Number(state.views[id]) || 0) + 1;
        state.views[id] = next;
        dbPut("views/" + id, next);
    }

    /* ---------- النوافذ ---------- */
    function openModal(id) {
        var modal = document.getElementById(id);
        if (!modal) return;
        modal.classList.add("show");
        document.body.classList.add("no-scroll");
    }

    function closeModal(id) {
        var modal = document.getElementById(id);
        if (!modal) return;
        modal.classList.remove("show");
        if (!$$(".modal-overlay.show").length) document.body.classList.remove("no-scroll");
    }

    /* ---------- الإضاءة والسمة وحجم الخط ---------- */
    function initTheme() {
        $("#themeBtn").addEventListener("click", function () {
            var next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
            document.documentElement.setAttribute("data-theme", next);
            LS.set("theme", next);
        });

        var skinSel = $("#skinSel");
        skinSel.value = document.documentElement.getAttribute("data-skin") || "neon";
        skinSel.addEventListener("change", function () {
            document.documentElement.setAttribute("data-skin", skinSel.value);
            LS.set("skin", skinSel.value);
            toast("✨ تم تطبيق السمة");
        });
    }

    function initFontControl() {
        var scale = parseFloat(LS.get("xfs", 1)) || 1;
        function apply() { document.documentElement.style.setProperty("--xfs", scale); }
        apply();

        $$("#fontCtl .xtra-btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                var delta = parseFloat(btn.dataset.fs) || 0;
                scale = Math.min(1.5, Math.max(0.85, Math.round((scale + delta) * 100) / 100));
                LS.set("xfs", scale);
                apply();
            });
        });
    }

    /* ---------- الأزرار العائمة ---------- */
    function initFloats() {
        var backTop = $("#backTop");
        backTop.addEventListener("click", function () { window.scrollTo({ top: 0, behavior: "smooth" }); });

        window.addEventListener("scroll", function () {
            backTop.classList.toggle("show", window.scrollY > 400);
            var bar = $(".progress-bar");
            if (bar) {
                var height = document.documentElement.scrollHeight - window.innerHeight;
                bar.style.width = (height > 0 ? (window.scrollY / height) * 100 : 0) + "%";
            }
        });

        $("#shareBtn").addEventListener("click", function () {
            var data = { title: document.title, url: location.href };
            if (navigator.share) {
                navigator.share(data).catch(function () {});
                return;
            }
            if (navigator.clipboard) {
                navigator.clipboard.writeText(location.href).then(function () {
                    toast("✅ تم نسخ رابط الموقع");
                }).catch(function () { toast("انسخ الرابط من شريط العنوان"); });
            }
        });
    }

    /* ---------- الشريط السفلي ---------- */
    function initBottomBar() {
        var items = $$(".bb-item");

        items.forEach(function (item) {
            item.addEventListener("click", function () {
                var nav = item.dataset.nav;
                items.forEach(function (other) { other.classList.toggle("active", other === item); });

                if (nav === "home") {
                    state.cat = "all";
                    $$(".category-btn").forEach(function (b) { b.classList.remove("active"); });
                    setTag("all");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                }
                if (nav === "fav") {
                    setTag("fav");
                    $("#mangaGrid").scrollIntoView({ behavior: "smooth", block: "start" });
                }
                if (nav === "search") {
                    $("#searchInput").focus();
                    window.scrollTo({ top: 0, behavior: "smooth" });
                }
                if (nav === "account" && window.Auth && window.Auth.openMenu) {
                    window.Auth.openMenu();
                }
            });
        });
    }

    /* ---------- ربط عناصر الصفحة ---------- */
    function initControls() {
        var search = $("#searchInput");
        search.addEventListener("input", function () {
            state.q = search.value;
            applyFilters();
        });

        $("#statusFilter").addEventListener("change", function (e) {
            state.status = e.target.value;
            applyFilters();
        });

        var sortSel = $("#sortSel");
        var savedSort = LS.get("sort_mode", "new");
        if (savedSort) { sortSel.value = savedSort; state.sort = savedSort; }
        sortSel.addEventListener("change", function () {
            state.sort = sortSel.value;
            LS.set("sort_mode", state.sort);
            applySort();
        });

        $("#categoryMenu").addEventListener("click", function (e) {
            var btn = e.target.closest(".category-btn");
            if (btn) setCategory(btn.dataset.cat);
        });

        $("#filterBtns").addEventListener("click", function (e) {
            var btn = e.target.closest(".filter-btn");
            if (btn) setTag(btn.dataset.tag);
        });

        $("#mangaGrid").addEventListener("click", function (e) {
            var favBtn = e.target.closest(".fav-btn");
            if (favBtn) {
                var id = favBtn.dataset.fav;
                var nowFav = toggleFav(id);
                favBtn.classList.toggle("active", nowFav);
                toast(nowFav ? "⭐ اتضاف للمفضلة" : "شيلناه من المفضلة");
                if (state.tag === "fav") applyFilters();
                return;
            }
            var opener = e.target.closest("[data-open]");
            if (opener) openDetail(opener.dataset.open);
        });

        $("#trendingBar").addEventListener("click", function (e) {
            var item = e.target.closest("[data-open]");
            if (item) openDetail(item.dataset.open);
        });

        $("#detailBody").addEventListener("click", function (e) {
            var star = e.target.closest("[data-rate]");
            if (star && currentDetailId) rate(currentDetailId, Number(star.dataset.rate));
        });

        $$(".modal-close").forEach(function (btn) {
            btn.addEventListener("click", function () { closeModal(btn.dataset.close); });
        });
        $$(".modal-overlay").forEach(function (overlay) {
            overlay.addEventListener("click", function (e) {
                if (e.target === overlay) closeModal(overlay.id);
            });
        });

        $("#guideBtn").addEventListener("click", function () { openModal("guideModal"); });

        document.addEventListener("keydown", function (e) {
            var tag = e.target && e.target.tagName;
            var typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
            if (e.key === "Escape") {
                if ($$(".modal-overlay.show").length) {
                    $$(".modal-overlay.show").forEach(function (m) { m.classList.remove("show"); });
                    document.body.classList.remove("no-scroll");
                    return;
                }
                if (window.Auth && window.Auth.closeMenu) window.Auth.closeMenu();
                if (document.activeElement === search) {
                    search.value = ""; state.q = ""; search.blur(); applyFilters();
                }
            }
            if (!typing && e.key === "/" && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                search.focus();
            }
        });
    }

    /* ---------- تأثير الظهور ---------- */
    function revealCards() {
        var cards = $$(".manga-card");
        if (!("IntersectionObserver" in window)) return;
        var observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting) {
                    entry.target.classList.add("in");
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.08 });

        cards.forEach(function (card) {
            card.classList.add("reveal");
            observer.observe(card);
        });
        setTimeout(function () {
            cards.forEach(function (card) { card.classList.add("in"); });
        }, 2500);
    }

    /* ---------- شريط تقدم القراءة ---------- */
    function initProgressBar() {
        var bar = document.createElement("div");
        bar.className = "progress-bar";
        document.body.appendChild(bar);
    }

    /* ---------- ورد الخلفية ---------- */
    function startParticles() {
        if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        var canvas = document.createElement("canvas");
        canvas.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:-1;pointer-events:none";
        document.body.insertBefore(canvas, document.body.firstChild);

        var ctx = canvas.getContext("2d");
        var w = 0, h = 0;
        var petals = [];

        function resize() { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; }
        resize();
        window.addEventListener("resize", resize);

        function makePetal(startAnywhere) {
            var isPetal = Math.random() < 0.6;
            return {
                x: Math.random() * w,
                y: startAnywhere ? Math.random() * h : -20,
                size: isPetal ? 4 + Math.random() * 5 : 1 + Math.random() * 1.5,
                speed: isPetal ? 0.5 + Math.random() * 0.9 : 0.1 + Math.random() * 0.25,
                angle: Math.random() * 6.28,
                sway: Math.random() * 0.02 + 0.005,
                petal: isPetal,
                twinkle: Math.random() * 6.28
            };
        }

        for (var i = 0; i < 36; i++) petals.push(makePetal(true));

        function loop() {
            if (document.hidden) { requestAnimationFrame(loop); return; }
            ctx.clearRect(0, 0, w, h);

            petals.forEach(function (p, index) {
                p.angle += p.sway;
                p.twinkle += 0.03;
                p.y += p.speed;
                p.x += Math.sin(p.angle) * (p.petal ? 0.8 : 0.15);

                if (p.y > h + 20) { petals[index] = makePetal(false); return; }

                if (p.petal) {
                    ctx.save();
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.angle * 2);
                    ctx.fillStyle = "rgba(255,170,190,0.55)";
                    ctx.beginPath();
                    ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, 6.283);
                    ctx.fill();
                    ctx.restore();
                } else {
                    ctx.fillStyle = "rgba(255,255,255," + (0.25 + 0.35 * Math.abs(Math.sin(p.twinkle))) + ")";
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.size, 0, 6.283);
                    ctx.fill();
                }
            });

            requestAnimationFrame(loop);
        }
        loop();
    }


    /* ---------- طبقة العمق 3D (ميل باللمس + بارالاكس خفيف) ---------- */
    function init3D() {
        var root = document.documentElement;
        var grid = $("#mangaGrid");
        if (!grid) return;

        var MAX_CARDS = 30;
        var force = /[?&]fx=on(&|$)/.test(location.search);
        var fxLow = false;
        var probed = false;

        function markLow() {
            if (fxLow || force) return;
            fxLow = true;
            document.body.classList.add("fx-low");
        }

        if (!force && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) markLow();

        /* ---- ميل الكارت مع الصباع أو الماوس ---- */
        var active = null;
        var box = null;
        var gain = 7;
        var px = 0, py = 0, downX = 0, downY = 0;

        function clearTilt(card) {
            if (!card) return;
            card.classList.remove("tilt-on");
            card.style.removeProperty("--rx");
            card.style.removeProperty("--ry");
            card.style.removeProperty("--mx");
            card.style.removeProperty("--my");
        }

        function reset() {
            clearTilt(active);
            active = null;
            box = null;
        }

        function paint() {
            if (!active || !box) return;
            var cx = box.left + box.width / 2;
            var cy = box.top + box.height / 2;
            var dx = Math.max(-1, Math.min(1, (px - cx) / (box.width / 2)));
            var dy = Math.max(-1, Math.min(1, (py - cy) / (box.height / 2)));
            active.style.setProperty("--ry", (dx * gain).toFixed(2) + "deg");
            active.style.setProperty("--rx", (-dy * gain).toFixed(2) + "deg");
            active.style.setProperty("--mx", (px - box.left).toFixed(0) + "px");
            active.style.setProperty("--my", (py - box.top).toFixed(0) + "px");
        }

        function activate(card, x, y, deg) {
            if (fxLow || !card) return;
            if ($$(".manga-card").length > MAX_CARDS) return;
            px = x; py = y;
            if (active === card) { paint(); return; }
            reset();
            active = card;
            gain = deg;
            card.classList.remove("reveal", "in");
            card.classList.add("tilt-on");
            box = card.getBoundingClientRect();
            paint();   /* أول لمسة تتطبق فورًا من غير ما تستنى فريم */
        }

        function cardOf(e) {
            var t = e.target;
            return t && t.closest ? t.closest(".manga-card") : null;
        }

        grid.addEventListener("pointerdown", function (e) {
            var card = cardOf(e);
            if (!card) return;
            downX = e.clientX; downY = e.clientY;
            if (e.pointerType !== "mouse") activate(card, e.clientX, e.clientY, 4);
        }, { passive: true });

        grid.addEventListener("pointermove", function (e) {
            var card = cardOf(e);
            if (e.pointerType === "mouse") {
                if (card) activate(card, e.clientX, e.clientY, 7);
                else reset();
                return;
            }
            if (!active || card !== active) return;
            if (Math.abs(e.clientX - downX) > 10 || Math.abs(e.clientY - downY) > 10) { reset(); return; }
            px = e.clientX; py = e.clientY;
            paint();
        }, { passive: true });

        grid.addEventListener("pointerup", reset, { passive: true });
        grid.addEventListener("pointercancel", reset, { passive: true });
        grid.addEventListener("pointerleave", function (e) {
            if (e.pointerType === "mouse" || !active) reset();
        }, { passive: true });

        /* ---- بارالاكس خفيف ---- */
        var lastY = -1;

        function onScroll() {
            if (fxLow) return;
            var y = window.scrollY || window.pageYOffset || 0;
            if (Math.abs(y - lastY) < 2) return;
            lastY = y;
            root.style.setProperty("--par-bg", (y * 0.18).toFixed(1) + "px");
            if (y < 300) root.style.setProperty("--par-hdr", (-y * 0.30).toFixed(1) + "px");
        }

        window.addEventListener("scroll", onScroll, { passive: true });
        onScroll();

        /* ---- قياس خفيف: جهاز مش ماسك الفريمات = ظل ثابت بدون حركة ---- */
        function probe() {
            if (probed || fxLow) return;
            var samples = [];
            var last = 0;
            function tick(now) {
                if (probed || fxLow) return;
                if (last) {
                    var dt = now - last;
                    if (dt > 0 && dt < 400) samples.push(dt);
                }
                last = now;
                if (samples.length >= 30) {
                    probed = true;
                    samples.sort(function (a, b) { return a - b; });
                    if (samples[Math.floor(samples.length / 2)] > 40) markLow();
                    return;
                }
                requestAnimationFrame(tick);
            }
            setTimeout(function () { if (!probed && !fxLow) requestAnimationFrame(tick); }, 1600);
        }
        probe();
    }

    /* ---------- التشغيل ---------- */
    document.addEventListener("DOMContentLoaded", function () {
        initTheme();
        initFontControl();
        initFloats();
        initProgressBar();
        initControls();
        initBottomBar();
        init3D();
        startParticles();
        loadData();

        window.addEventListener("authchange", function () {
            renderGrid();
            applyFilters();
            if (currentDetailId) renderDetail(currentDetailId);
        });

        // تحديث خفيف لما يرجع للموقع بعد شوية
        document.addEventListener("visibilitychange", function () {
            if (!document.hidden && READY) loadData();
        });
    });

    window.SiteApp = { openDetail: openDetail, toast: toast, refresh: loadData };
})();
