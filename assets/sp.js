/* Shifter Punkz — shared Supabase client + helpers for the beta pages.
 * The publishable key is meant to live in the browser; Row Level Security protects the data. */
(function () {
  'use strict';
  var URL_ = 'https://iarvmztizrcerxwjtazz.supabase.co';
  var KEY = 'sb_publishable_uX6i9rP2wu9XWbVBroleig_apPC_-PG';
  // Capture what kind of email link brought us here before the client consumes the hash.
  var landing = (/[#&?]type=(invite|recovery|signup|magiclink|email_change)/.exec(location.hash + location.search) || [])[1] || null;
  var sb = window.supabase.createClient(URL_, KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  var ERR = {
    CHARACTER_TOTAL_LIMIT: ['มีตัวละครรวม KIA ครบจำนวนสูงสุดแล้ว ลบตัวละคร KIA เก่าก่อนจึงจะสร้างใหม่ได้', 'You\'ve hit the total character cap (KIA included). Delete an old KIA character to make room.'],
    QUOTA_FULL: ['ข้อมูลส่วนนี้ครบจำนวนสูงสุดแล้ว ลบรายการเก่าก่อนจึงจะเพิ่มใหม่ได้', 'This list is full. Delete an old entry to add a new one.'],
    DATA_TOO_LARGE: ['ข้อมูลยาวเกินไป ลองตัดให้สั้นลง', 'That\'s too much text. Try shortening it.'],
    RATE_LIMIT_EVENTS: ['ส่งถี่เกินไป รอสักครู่แล้วลองใหม่', 'Too many actions at once. Wait a moment and try again.'],
    CHARACTER_LIMIT: ['สร้างตัวละครครบจำนวนแล้ว (ผู้เล่น 5 ตัว · ผู้ที่ปลดล็อก CM 10 ตัว · ไม่นับตัวที่ KIA) ลบตัวละครเก่าก่อนจึงจะสร้างใหม่ได้', 'You\'ve reached your character limit (5 for players, 10 once CM is unlocked; KIA characters don\'t count). Delete one to make room.'],
    DIVISION_LOCKED: ['CM เริ่ม session แล้ว เปลี่ยน Division ไม่ได้จนกว่า CM จะพักหรือหยุด session', 'The session has started, so the Division can\'t change until the CM pauses or stops it.'],
    FACTION_SHIFTER_ONLY: ['ตอนนี้สร้างได้เฉพาะตัวละคร Shifter และ Norms', 'Only Shifter and Norms characters can be made for now'],
    FACTOR_LOCKED: ['CM เริ่ม session แล้ว เปลี่ยน Faction ไม่ได้จนกว่า CM จะพักหรือหยุด session', 'The session has started, so the Faction can\'t change until the CM pauses or stops it.'],
    'Invalid login credentials': ['อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'Wrong email or password.'],
    'Email not confirmed': ['ยังไม่ได้ยืนยันอีเมล ลองเช็กกล่องจดหมาย', 'Email not confirmed yet. Check your inbox.'],
    'Signups not allowed for this instance': ['ช่วงทดสอบเปิดเฉพาะคนที่ได้รับเชิญทางอีเมล', 'During the beta, accounts are invite-only.'],
    'User already registered': ['อีเมลนี้มีบัญชีอยู่แล้ว ลองเข้าสู่ระบบแทน', 'That email already has an account. Try logging in.'],
    'Unsupported provider: provider is not enabled': ['ยังไม่ได้เปิดการเข้าสู่ระบบด้วยช่องทางนี้', 'This sign-in option isn\'t switched on yet.'],
    'Manual linking is disabled': ['ยังไม่ได้เปิดการเชื่อมบัญชีเพิ่ม', 'Linking extra sign-in methods isn\'t switched on yet.'],
    'New password should be different from the old password.': ['รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม', 'Pick a password different from the old one.'],
    'Password should be at least 8 characters.': ['รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร', 'Passwords need at least 8 characters.']
  };

  window.SP = {
    sb: sb,
    landing: landing,
    base: location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, ''),
    err: function (e, th) {
      var m = (e && (e.message || e.error_description || e)) || '';
      m = String(m);
      for (var k in ERR) if (m.indexOf(k) !== -1) return ERR[k][th ? 0 : 1];
      if (/captcha/i.test(m)) return th ? 'ระบบตรวจกันบอทไม่ผ่าน รีเฟรชหน้าแล้วลองใหม่' : 'The bot check didn\'t pass. Refresh the page and try again.';
      if (/rate limit|too many/i.test(m)) return th ? 'ลองถี่เกินไป รอสักครู่แล้วลองใหม่' : 'Too many tries. Wait a moment and try again.';
      if (/Failed to fetch|NetworkError/i.test(m)) return th ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่' : 'Couldn\'t reach the server. Check your connection.';
      return (th ? 'เกิดข้อผิดพลาด: ' : 'Something went wrong: ') + m;
    },
    publicId: function (no) { return 'SP-' + String(no || 0).padStart(6, '0'); },
    imageUrl: function (path) {
      if (!path) return '';
      return sb.storage.from('portraits').getPublicUrl(path).data.publicUrl;
    },
    /* Center-crop an image File to a square WebP (JPEG fallback) Blob. */
    squareImage: function (file, size) {
      return new Promise(function (resolve, reject) {
        if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('TYPE'));
        if (file.size > 5 * 1024 * 1024) return reject(new Error('SIZE'));
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          var side = Math.min(img.naturalWidth, img.naturalHeight);
          var c = document.createElement('canvas');
          c.width = size; c.height = size;
          c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
          URL.revokeObjectURL(url);
          c.toBlob(function (b) {
            if (b && b.type === 'image/webp') return resolve(b);
            c.toBlob(function (j) { j ? resolve(j) : reject(new Error('ENCODE')); }, 'image/jpeg', 0.85);
          }, 'image/webp', 0.85);
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('READ')); };
        img.src = url;
      });
    },
    /* Shrink an image File so its longest side is at most `max` px, as WebP (JPEG fallback). */
    fitImage: function (file, max) {
      return new Promise(function (resolve, reject) {
        if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('TYPE'));
        if (file.size > 15 * 1024 * 1024) return reject(new Error('SIZE15'));
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          var k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          c.toBlob(function (b) {
            if (b && b.type === 'image/webp') return resolve(b);
            c.toBlob(function (j) { j ? resolve(j) : reject(new Error('ENCODE')); }, 'image/jpeg', 0.85);
          }, 'image/webp', 0.85);
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('READ')); };
        img.src = url;
      });
    },
    /* Remove every file under a folder of a bucket (one level of subfolders deep). */
    removeFolder: async function (bucket, prefix) {
      var top = await sb.storage.from(bucket).list(prefix, { limit: 1000 });
      var paths = [];
      for (var f of (top.data || [])) {
        if (f.id) { paths.push(prefix + '/' + f.name); continue; }
        var sub = await sb.storage.from(bucket).list(prefix + '/' + f.name, { limit: 1000 });
        (sub.data || []).forEach(function (g) { if (g.id) paths.push(prefix + '/' + f.name + '/' + g.name); });
      }
      if (paths.length) await sb.storage.from(bucket).remove(paths);
    },
    /* Upload to portraits/<uid>/<name>.<ext>, returning the stored path (cache-busted). */
    uploadImage: async function (blob, name) {
      var u = (await sb.auth.getUser()).data.user;
      if (!u) throw new Error('NOT_SIGNED_IN');
      var ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      var path = u.id + '/' + name + '.' + ext;
      var r = await sb.storage.from('portraits').upload(path, blob, { upsert: true, contentType: blob.type, cacheControl: '3600' });
      if (r.error) throw r.error;
      return path + '?v=' + Date.now();
    },
    /* Cloudflare Turnstile (invisible): a one-time token for Supabase Auth's bot check.
       Resolves '' off the live domains or if Turnstile can't load, so the call still goes through. */
    captcha: function () {
      if (!/(^|\.)shifterpunkz\.com$|^toldtally\.github\.io$/.test(location.hostname)) return Promise.resolve('');
      var load = SP._tsLoad || (SP._tsLoad = new Promise(function (ok, no) {
        var sc = document.createElement('script');
        sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        sc.async = true; sc.onload = ok; sc.onerror = no;
        document.head.appendChild(sc);
      }));
      return load.then(function () {
        return new Promise(function (ok) {
          var box = document.getElementById('sp-ts');
          if (!box) { box = document.createElement('div'); box.id = 'sp-ts'; box.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(box); }
          if (SP._tsId != null) { try { turnstile.remove(SP._tsId); } catch (e) {} }
          var done = false, fin = function (t) { if (!done) { done = true; ok(t || ''); } };
          setTimeout(fin, 15000);
          SP._tsId = turnstile.render(box, { sitekey: '0x4AAAAAAGTm3CLUpMdYHXWy', callback: fin, 'error-callback': function () { fin(''); } });
        });
      }).catch(function () { return ''; });
    },
    imageErr: function (e, th) {
      var m = e && e.message;
      if (m === 'TYPE') return th ? 'รองรับเฉพาะไฟล์ PNG, JPG หรือ WebP' : 'PNG, JPG or WebP only';
      if (m === 'SIZE') return th ? 'ไฟล์ใหญ่เกิน 5 MB' : 'File is over 5 MB';
      if (m === 'SIZE15') return th ? 'ไฟล์ใหญ่เกิน 15 MB' : 'File is over 15 MB';
      if (/row-level security|violates/i.test(m || '')) return th ? 'อัปโหลดรูปไม่ได้ รูปในบัญชีครบจำนวนแล้ว ลบรูปเก่าก่อน' : 'Upload refused: your image storage is full. Delete old images first.';
      if (m === 'READ') return th ? 'เปิดรูปนี้ไม่ได้ ลองไฟล์อื่น' : 'Couldn\'t read that image.';
      return SP.err(e, th);
    }
  };
})();
