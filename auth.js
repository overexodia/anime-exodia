/* ==========================================================
   auth.js — الحساب والنقاط (XP) على Firebase Auth
   تسجيل حقيقي بالبريد وكلمة المرور، ونفس واجهة الحساب القديمة
   ========================================================== */

(function () {
    "use strict";

    /* ---------- حالة Firebase Auth ---------- */
    var FBA = { ready: false, auth: null, sdkTried: false, lastError: "" };
    var SDK_VERSION = "10.12.2";

    function $(sel, root) { return (root || document).querySelector(sel); }
    function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

    function fbCfg() {
        var c = window.FB_CONFIG || {};
        if (c.projectId && !c.authDomain) c.authDomain = c.projectId + ".firebaseapp.com";
        if (c.projectId && !c.storageBucket) c.storageBucket = c.projectId + ".appspot.com";
        return c;
    }

    function fbConfigured() {
        var c = fbCfg();
        return !!(c.apiKey && c.databaseURL && c.projectId) &&
            !/PUT_YOUR/i.test(c.apiKey + c.databaseURL + c.projectId);
    }

    /* تحميل SDK الـ compat عند الحاجة بس */
    function fbLoad(cb) {
        if (window.firebase && window.firebase.auth) return cb();
        if (FBA.sdkTried) return cb();
        FBA.sdkTried = true;

        var s1 = document.createElement("script");
        s1.src = "https://www.gstatic.com/firebasejs/" + SDK_VERSION + "/firebase-app-compat.js";
        s1.onload = function () {
            var s2 = document.createElement("script");
            s2.src = "https://www.gstatic.com/firebasejs/" + SDK_VERSION + "/firebase-auth-compat.js";
            s2.onload = cb;
            s2.onerror = cb;
            document.head.appendChild(s2);
        };
        s1.onerror = cb;
        document.head.appendChild(s1);
    }

    function fbInit() {
        if (FBA.ready) return true;
        if (!fbConfigured() || !window.firebase) return false;
        try {
            if (!window.firebase.apps || !window.firebase.apps.length) window.firebase.initializeApp(fbCfg());
            FBA.auth = window.firebase.auth();
            FBA.ready = true;
            FBA.auth.onAuthStateChanged(function (fu) {
                if (fu) pullProfile(fu); else clearUser();
            });
            return true;
        } catch (e) {
            FBA.lastError = (e && (e.code || e.message)) || "init-failed";
            return false;
        }
    }

    /* ---------- قراءة/كتابة قاعدة البيانات ---------- */
    function dbGet(path) {
        if (window.FB && window.FB.get) return window.FB.get(path);
        var cfg = fbCfg();
        return fetch(String(cfg.databaseURL || "").replace(/\/$/, "") + "/" + path + ".json")
            .then(function (r) { return r.ok ? r.json() : null; })
            .catch(function () { return null; });
    }

    function dbPut(path, value) {
        if (window.FB && window.FB.put) return window.FB.put(path, value);
        return Promise.resolve(null);
    }

    function getIdToken() {
        try {
            if (FBA.auth && FBA.auth.currentUser) return FBA.auth.currentUser.getIdToken();
        } catch (e) {}
        return Promise.resolve(null);
    }

    /* ---------- البروفايل ---------- */
    var DEFAULT_BIO = "مرحباً! أنا أوتاكو بعشق الأنمي والمتابعة المستمرة.";
    var DEFAULT_AVATAR = "🧑‍🎤";
    var profile = null;

    function readLocalUser() {
        try { return JSON.parse(localStorage.getItem("anime_user") || "null"); } catch (e) { return null; }
    }

    function writeLocalUser(user) {
        try { localStorage.setItem("anime_user", JSON.stringify(user)); } catch (e) {}
    }

    function clearUser() {
        profile = null;
        try { localStorage.removeItem("anime_user"); } catch (e) {}
        renderSideUser();
        window.dispatchEvent(new CustomEvent("authchange"));
    }

    function pullProfile(fu) {
        return dbGet("users/" + fu.uid).then(function (data) {
            data = data || {};
            profile = {
                uid: fu.uid,
                email: fu.email || "",
                username: data.username || fu.displayName || String(fu.email || "").split("@")[0] || "مستخدم",
                bio: data.bio || DEFAULT_BIO,
                avatar: data.avatar || DEFAULT_AVATAR,
                xp: Number(data.xp) || 0
            };
            writeLocalUser(profile);
            renderSideUser();
            window.dispatchEvent(new CustomEvent("authchange"));
            return profile;
        });
    }

    /* ---------- الرتب ---------- */
    function rankOf(xp) {
        var n = Number(xp) || 0;
        if (n >= 6000) return "⚡🔥 أسطورة الأنمي الكبرى";
        if (n >= 3500) return "👑 ملك الأنمي";
        if (n >= 2000) return "👹 متوحش الأنمي";
        if (n >= 1200) return "🔱 أسطورة الأنمي";
        if (n >= 800)  return "🔥 أوتاكو محترف";
        if (n >= 500)  return "🥷 نينجا أسطوري";
        if (n >= 300)  return "⚔️ مقاتل مخضرم";
        if (n >= 150)  return "🌟 عضو متفاعل";
        if (n >= 50)   return "🥋 مبتدئ أنمي";
        return "⛩️ عضو جديد";
    }

    /* ---------- رسائل الأخطاء ---------- */
    function fbErr(e) {
        var c = (e && e.code) || "";
        if (c === "auth/email-already-in-use") return "البريد ده مستخدم قبل كده — جرّب تسجيل الدخول.";
        if (c === "auth/invalid-email") return "البريد الإلكتروني مش مظبوط.";
        if (c === "auth/missing-email") return "اكتب البريد الإلكتروني الأول.";
        if (c === "auth/weak-password") return "كلمة السر ضعيفة — 6 حروف أو أرقام على الأقل.";
        if (c === "auth/missing-password") return "اكتب كلمة السر.";
        if (c === "auth/user-not-found" || c === "auth/wrong-password" ||
            c === "auth/invalid-credential" || c === "auth/invalid-login-credentials") return "البريد أو كلمة السر غلط.";
        if (c === "auth/too-many-requests") return "محاولات كتير — استنى شوية وجرّب تاني.";
        if (c === "auth/network-request-failed") return "النت مش شغال — جرّب تاني.";
        if (c === "auth/operation-not-allowed") return "لازم تفعّل Email/Password من Firebase Console ← Authentication ← Sign-in method.";
        if (c === "auth/user-disabled") return "الحساب ده متوقف.";
        if (c === "auth/invalid-api-key" || c.indexOf("api-key-not-valid") > -1) return "بيانات المشروع غلط — راجع apiKey اللي في app.js.";
        if (c === "auth/configuration-not-found") return "المشروع مش مظبوط — اتأكد من projectId في app.js.";
        if (c === "no-firebase") return "مش قادر أوصل لـFirebase — اتأكد من بيانات المشروع.";
        return "حصل خطأ: " + (c || (e && e.message) || "حاول تاني");
    }

    function toast(message) {
        if (window.SiteApp && window.SiteApp.toast) { window.SiteApp.toast(message); return; }
        var el = document.createElement("div");
        el.className = "toast";
        el.textContent = message;
        document.body.appendChild(el);
        setTimeout(function () { el.remove(); }, 2600);
    }

    function escapeHtml(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    /* ---------- واجهة الحساب ---------- */
    function renderSideUser() {
        var box = $("#sideUser");
        if (!box) return;

        if (!fbConfigured()) {
            box.innerHTML = '<div class="su-hint">⚙️ إعدادات Firebase لسه متظبطة — حط apiKey و projectId و databaseURL في أول app.js الأول.</div>';
            return;
        }

        if (!profile) {
            box.innerHTML = '<div class="su-hint">سجّل دخولك عشان تحفظ تقييماتك وتجمع نقاط XP.</div>';
            return;
        }

        var xp = Number(profile.xp) || 0;
        box.innerHTML =
            '<div class="su-avatar">' + escapeHtml(profile.avatar) + '</div>' +
            '<div class="su-name">' + escapeHtml(profile.username) + '</div>' +
            '<div class="su-bio">"' + escapeHtml(profile.bio) + '"</div>' +
            '<div class="su-rank">الرتبة: ' + rankOf(xp) + '</div>' +
            '<div class="su-xp">⚡ النقاط: ' + xp + ' XP</div>' +
            '<button class="su-edit" id="openProfileBtn">⚙️ تعديل الملف الشخصي</button>';

        var editBtn = $("#openProfileBtn");
        if (editBtn) editBtn.addEventListener("click", function () { closeMenu(); openProfile(); });

        $("#authBtn").classList.add("hidden");
        $("#logoutBtn").classList.remove("hidden");
    }

    function openMenu() {
        $("#sideMenu").classList.add("open");
        $("#sideOverlay").classList.add("show");
        document.body.classList.add("no-scroll");
    }

    function closeMenu() {
        $("#sideMenu").classList.remove("open");
        $("#sideOverlay").classList.remove("show");
        if (!$(".modal-overlay.show")) document.body.classList.remove("no-scroll");
    }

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
        if (!$(".modal-overlay.show") && !$("#sideMenu.open")) document.body.classList.remove("no-scroll");
    }

    /* ---------- نافذة الدخول ---------- */
    var authMode = "login";

    function setAuthMode(mode) {
        authMode = mode;
        $$("#authModal .tab").forEach(function (tab) {
            tab.classList.toggle("active", tab.dataset.mode === mode);
        });
        $("#authName").classList.toggle("hidden", mode !== "register");
        $("#authSubmit").textContent = mode === "register" ? "إنشاء الحساب" : "دخول";
        $("#authErr").textContent = "";
    }

    function openAuth(mode) {
        if (!fbConfigured()) {
            toast("ظبّط بيانات Firebase في أول app.js الأول");
            return;
        }
        setAuthMode(mode || "login");
        openModal("authModal");
        fbLoad(function () { fbInit(); });
    }

    function say(text, ok) {
        var box = $("#authErr");
        if (!box) return;
        box.textContent = text;
        box.style.color = ok ? "#4ade80" : "#f87171";
    }

    function submitAuth(e) {
        if (e) e.preventDefault();

        var email = $("#authEmail").value.trim().toLowerCase();
        var pass = $("#authPass").value;
        var name = $("#authName").value.trim();
        var btn = $("#authSubmit");

        if (!fbConfigured()) { say("الحسابات لسه مش مفعّلة — حط بيانات Firebase في app.js."); return; }
        if (!email || email.indexOf("@") < 0) { say("اكتب بريد إلكتروني صح."); return; }
        if (!pass || pass.length < 6) { say("كلمة السر 6 حروف على الأقل."); return; }
        if (authMode === "register" && name.length < 3) { say("اسم المستخدم 3 حروف على الأقل."); return; }

        btn.disabled = true;
        btn.style.opacity = ".6";
        say("لحظة...", true);

        fbLoad(function () {
            if (!fbInit()) {
                btn.disabled = false; btn.style.opacity = "1";
                say("مش قادر أوصل لـFirebase — راجع بيانات المشروع.");
                return;
            }

            var action = authMode === "register"
                ? FBA.auth.createUserWithEmailAndPassword(email, pass)
                : FBA.auth.signInWithEmailAndPassword(email, pass);

            action.then(function (cred) {
                var user = cred.user;
                var afterProfile = authMode === "register"
                    ? user.updateProfile({ displayName: name }).then(function () {
                        return dbPut("users/" + user.uid, {
                            username: name,
                            avatar: DEFAULT_AVATAR,
                            bio: DEFAULT_BIO,
                            xp: 0,
                            created: Date.now()
                        });
                    })
                    : Promise.resolve();

                return afterProfile.then(function () { return pullProfile(user); });
            }).then(function () {
                btn.disabled = false; btn.style.opacity = "1";
                say(authMode === "register" ? "🎉 تم إنشاء حسابك — أهلاً بيك!" : "👋 أهلاً بيك تاني", true);
                setTimeout(function () {
                    closeModal("authModal");
                    $("#authForm").reset();
                    toast(authMode === "register" ? "🎉 تم إنشاء حسابك" : "👋 أهلاً بيك");
                }, 700);
            }).catch(function (err) {
                btn.disabled = false; btn.style.opacity = "1";
                say(fbErr(err));
            });
        });
    }

    function resetPassword() {
        var email = $("#authEmail").value.trim().toLowerCase();
        if (!email || email.indexOf("@") < 0) {
            say("اكتب بريدك الإلكتروني الأول، وبعدين اضغط نسيت كلمة السر.");
            return;
        }
        fbLoad(function () {
            if (!fbInit()) { say("مش قادر أوصل لـFirebase."); return; }
            FBA.auth.sendPasswordResetEmail(email).then(function () {
                say("📧 بعتنا رابط إعادة تعيين كلمة السر على بريدك.", true);
            }).catch(function (err) {
                say(fbErr(err));
            });
        });
    }

    /* ---------- الملف الشخصي ---------- */
    function openProfile() {
        if (!profile) { openAuth("login"); return; }
        $("#profAvatar").value = profile.avatar || DEFAULT_AVATAR;
        $("#profName").value = profile.username || "";
        $("#profBio").value = profile.bio || "";
        $("#profMsg").textContent = "";
        openModal("profileModal");
    }

    function saveProfile(e) {
        if (e) e.preventDefault();
        if (!profile || !FBA.auth || !FBA.auth.currentUser) { openAuth("login"); return; }

        var avatar = $("#profAvatar").value.trim().slice(0, 4) || DEFAULT_AVATAR;
        var username = $("#profName").value.trim().slice(0, 30);
        var bio = $("#profBio").value.trim().slice(0, 100);
        var msg = $("#profMsg");

        if (username.length < 3) { msg.textContent = "اسم المستخدم 3 حروف على الأقل."; return; }

        FBA.auth.currentUser.updateProfile({ displayName: username })
            .then(function () { return dbPut("users/" + profile.uid, { username: username, avatar: avatar, bio: bio }); })
            .then(function () {
                profile.username = username;
                profile.avatar = avatar;
                profile.bio = bio;
                writeLocalUser(profile);
                renderSideUser();
                msg.style.color = "#4ade80";
                msg.textContent = "✅ تم الحفظ";
                toast("✅ اتحدثت بياناتك");
                setTimeout(function () { closeModal("profileModal"); }, 700);
            })
            .catch(function () {
                msg.style.color = "#f87171";
                msg.textContent = "مش عارف أحفظ دلوقتي، جرب تاني.";
            });
    }

    /* ---------- النقاط ---------- */
    function addXP(amount) {
        var points = Number(amount) || 0;
        if (!profile || points <= 0) return;
        profile.xp = (Number(profile.xp) || 0) + points;
        writeLocalUser(profile);
        renderSideUser();
        dbPut("users/" + profile.uid + "/xp", profile.xp);
    }

    function logout() {
        var done = function () {
            clearUser();
            closeMenu();
            toast("👋 تم تسجيل الخروج");
        };
        if (FBA.auth) {
            FBA.auth.signOut().then(done).catch(done);
        } else {
            done();
        }
    }

    /* ---------- التشغيل ---------- */
    function init() {
        $("#menuBtn").addEventListener("click", openMenu);
        $("#closeSideBtn").addEventListener("click", closeMenu);
        $("#sideOverlay").addEventListener("click", closeMenu);
        $("#authBtn").addEventListener("click", function () { closeMenu(); openAuth("login"); });
        $("#logoutBtn").addEventListener("click", logout);

        $$("#sideMenu .side-link").forEach(function (link) {
            link.addEventListener("click", function () {
                var action = link.dataset.side;
                closeMenu();
                if (action === "home") {
                    var homeBtn = $('.bb-item[data-nav="home"]');
                    if (homeBtn) homeBtn.click();
                }
                if (action === "fav") {
                    var favBtn = $('.bb-item[data-nav="fav"]');
                    if (favBtn) favBtn.click();
                }
                if (action === "profile") openProfile();
            });
        });

        $$("#authModal .tab").forEach(function (tab) {
            tab.addEventListener("click", function () { setAuthMode(tab.dataset.mode); });
        });
        $("#authForm").addEventListener("submit", submitAuth);
        $("#resetPass").addEventListener("click", resetPassword);
        $("#profileForm").addEventListener("submit", saveProfile);

        $$(".modal-close").forEach(function (btn) {
            btn.addEventListener("click", function () { closeModal(btn.dataset.close); });
        });
        $$(".modal-overlay").forEach(function (overlay) {
            overlay.addEventListener("click", function (e) {
                if (e.target === overlay) closeModal(overlay.id);
            });
        });

        setAuthMode("login");
        renderSideUser();

        // لو فيه مستخدم مسجل من قبل، نكمّل معاه
        var cached = readLocalUser();
        if (cached && cached.uid) { profile = cached; renderSideUser(); }
        if (fbConfigured()) {
            fbLoad(function () {
                fbInit();
                if (FBA.auth && FBA.auth.currentUser) pullProfile(FBA.auth.currentUser);
            });
        }
    }

    document.addEventListener("DOMContentLoaded", init);

    /* ---------- الواجهة اللي بيستخدمها app.js ---------- */
    window.Auth = {
        configured: fbConfigured,
        init: function (cb) { fbLoad(function () { cb && cb(fbInit()); }); },
        lastError: function () { return FBA.lastError; },
        getUser: function () { return profile; },
        getProfile: function () { return profile; },
        setUser: function (u) { profile = u; writeLocalUser(u); renderSideUser(); },
        getIdToken: getIdToken,
        getRank: rankOf,
        rank: rankOf,
        addXP: addXP,
        logout: logout,
        openAuth: openAuth,
        openMenu: openMenu,
        closeMenu: closeMenu,
        openProfile: openProfile
    };
})();
