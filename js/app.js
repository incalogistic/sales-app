/* INCA LOGISTIC SALES — แอปพนักงานขาย (แวนเซลล์ / พรีเซลล์) เชื่อมกับระบบ DMS
 * ทุกข้อมูลอ่าน/เขียนผ่าน Web App ของ DMS (POST {fn, args})
 * ไฟล์เดียว ไม่ใช้ไลบรารีภายนอก */
/*APPV:26*/
(function () {
  'use strict';

  // ---------------------------------------------------------------- state
  var S = {
    url: '', token: '', boot: null, cat: null, catMap: {}, parties: null, lookups: null, geo: null,
    stack: [], view: null, cart: null
  };
  var LS = {
    get: function (k) { try { return localStorage.getItem('ks.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('ks.' + k, v); } catch (e) { } },
    del: function (k) { try { localStorage.removeItem('ks.' + k); } catch (e) { } }
  };

  // ---------------------------------------------------------------- helpers
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function r2(n) { var x = num(n), v = Math.abs(x) * 100, r = Math.round(v + v * 1e-14) / 100; return x < 0 && r ? -r : r; }
  function money0(n) { return Math.round(num(n)).toLocaleString('th-TH'); }
  function money(n) { return num(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function qfmt(n) { n = num(n); return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function today() { var d = ymd(), b = S.boot && S.boot.today; return b && b > d ? b : d; }
  function monthStart() { return today().substring(0, 8) + '01'; }
  function thDate(s) {
    if (!s) return '';
    var p = String(s).substring(0, 10).split('-');
    return p.length === 3 ? (+p[2]) + '/' + (+p[1]) + '/' + (+p[0] + 543) : s;
  }
  function thDateTime(s) { return thDate(s) + (String(s).length > 10 ? ' ' + String(s).substring(11, 16) : ''); }
  function role() { return S.boot ? S.boot.user.RoleCode : ''; }
  function isVan() { return role() === 'VAN'; }
  /** คลังบนรถที่ขายได้: รถหลัก + คลังสำรอง (หลังบ้านกำหนด) */
  function myVans() { var u = S.boot.user; return u.Vans && u.Vans.length ? u.Vans : u.VanWarehouseId ? [{ id: u.VanWarehouseId, name: u.VanName || 'รถแวน' }] : []; }
  function vanName(id) { return (myVans().filter(function (v) { return v.id === id; })[0] || {}).name || id; }
  function vanPick() { var l = myVans(); return l.some(function (v) { return v.id === S.vanSel; }) ? S.vanSel : (l[0] || {}).id; }
  function vanChips(cur) { var l = myVans(); return l.length < 2 ? '' : '<div class="chips" style="margin-bottom:8px">' + l.map(function (v) { return '<button type="button" class="chipb' + (v.id === cur ? ' on' : '') + '" data-wh="' + esc(v.id) + '">' + esc(v.name) + '</button>'; }).join('') + '</div>'; }
  function bindVanChips(root, fn) { $$('[data-wh]', root).forEach(function (b) { b.onclick = function () { fn(b.getAttribute('data-wh')); }; }); }
  function vatRate() { return num(S.boot && S.boot.settings && S.boot.settings.VAT_RATE) || 7; }
  function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }

  function toast(msg, isErr) {
    var d = document.createElement('div');
    if (isErr) d.className = 'e';
    d.textContent = msg;
    $('#toast').appendChild(d);
    setTimeout(function () { d.remove(); }, isErr ? 4500 : 2600);
  }
  var busyN = 0;
  function busy(on) { busyN += on ? 1 : -1; if (busyN < 0) busyN = 0; $('#busy').classList.toggle('hidden', busyN === 0); }

  var ERR = {
    ERR_LOGIN_FAILED: 'User หรือ PIN ไม่ถูกต้อง', ERR_LOCKED: 'บัญชีถูกล็อกชั่วคราว ลองใหม่ภายหลังหรือติดต่อแอดมิน',
    ERR_SESSION_EXPIRED: 'หมดเวลาการใช้งาน กรุณาเข้าระบบใหม่', ERR_NO_PERMISSION: 'ไม่มีสิทธิ์ทำรายการนี้',
    ERR_CHANNEL_WEB_ONLY: 'ตำแหน่งนี้ใช้ได้เฉพาะเว็บหลังบ้าน', ERR_MUST_CHANGE_PIN: 'กรุณาตั้ง PIN ใหม่ก่อนใช้งาน',
    ERR_STORAGE_FULL: 'พื้นที่ในเครื่องเต็ม บันทึกรายการไว้ไม่ได้ — ต่อสัญญาณแล้วส่งรายการที่ค้างก่อน', ERR_PIN_RULE: 'PIN ต้องเป็นตัวเลข 6 หลัก', ERR_PIN_WEAK: 'PIN ง่ายเกินไป (เช่น 111111, 123456) กรุณาตั้งใหม่',
    ERR_OLD_PIN: 'PIN เดิมไม่ถูกต้อง', ERR_PIN_SAME: 'PIN ใหม่ต้องไม่ซ้ำ PIN เดิม',
    ERR_REPRINT_LIMIT: 'พิมพ์ใบเสร็จซ้ำครบจำนวนแล้ว กรุณาติดต่อแอดมิน', ERR_NETWORK: 'เชื่อมต่อระบบไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่',
    ERR_NOT_ALLOWED: 'ระบบ DMS ยังไม่เปิดคำสั่งนี้ให้แอป (อัปเดต DMS เป็นเวอร์ชันล่าสุด)', ERR_BAD_REQUEST: 'คำขอไม่ถูกต้อง',
    ERR_COLLECT_FIRST: 'ต้องรับชำระบิลก่อนหน้าให้เรียบร้อยก่อนขายร้านถัดไป', ERR_REQUIRED: 'กรอกข้อมูลไม่ครบ',
    ERR_CREDIT_LIMIT: 'เกินวงเงินเครดิตของลูกค้า', ERR_STOCK_SHORT: 'สินค้าในสต็อกไม่พอ', ERR_CUSTOMER_BLOCKED: 'ร้านนี้ถูกระงับการขาย',
    ERR_CL_OVER: 'ยอดที่รับไว้มากกว่ายอดบิลในระบบ กรุณาแจ้งแอดมินให้บันทึกรับชำระ — อย่าลบรายการนี้', ERR_CL_UNBALANCED: 'ยอดรับเงินไม่ตรงกับยอดบิล',
    ERR_BUSY: 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่', ERR_NOT_FOR_VAN: 'มีสินค้าที่ไม่ได้เปิดขายบนรถ', ERR_PRODUCT_NOT_FOUND: 'มีสินค้าที่ปิดการขายแล้ว ลบออกจากบิลแล้วลองใหม่',
    ERR_CUSTOMER_NOT_ACTIVE: 'ร้านนี้ยังไม่ได้รับอนุมัติ หรือปิดการใช้งานแล้ว', ERR_NO_VAN: 'ยังไม่ได้ผูกรถแวนกับผู้ใช้นี้ กรุณาติดต่อแอดมิน',
    ERR_VAN_STOCK_NEG: 'ทำรายการนี้ไม่ได้ เพราะของบนรถจะติดลบ', ERR_VAN_CLOSED: 'ปิดรถของวันนี้แล้ว ขายต่อไม่ได้ — ถ้าจำเป็นให้แจ้งแอดมิน',
    ERR_VAN_NOT_CLOSED: 'ยังไม่ได้ปิดรถของวันก่อน กรุณาปิดรถก่อนขาย', ERR_VC_ALREADY: 'ปิดรถของวันนี้ส่งไปแล้ว', ERR_VC_CHANGED: 'ยอดในระบบเพิ่งเปลี่ยน ตรวจตัวเลขแล้วส่งอีกครั้ง',
    ERR_VAN_DEVICE: 'รถคันนี้ออกบิลจากมือถืออีกเครื่องอยู่ — เปิดหน้าขายแล้วกด "ใช้เครื่องนี้ออกบิล"', ERR_VC_CASH: 'กรุณาใส่ยอดที่โอนเข้าบริษัท (ไม่มียอดใส่ 0)', ERR_VC_COUNT: 'ยังนับของไม่ครบทุกรายการ', ERR_VC_REASON: 'รายการที่ไม่ตรงต้องใส่เหตุผล', ERR_VC_CANCEL_WAIT: 'มีบิลที่รอแอดมินตัดสินเรื่องยกเลิก ต้องรอผลก่อนปิดรถ',
    ERR_VC_STATUS: 'รายการนี้ถูกดำเนินการไปแล้ว', ERR_CANCEL_PAID: 'บิลนี้บัญชียืนยันรับเงินแล้ว ขอยกเลิกไม่ได้ กรุณาติดต่อบัญชี', ERR_CANCEL_CHILD: 'มีเอกสารอื่นต่อจากใบนี้แล้ว (ใบกำกับ / ใบรับคืน / ใบลดหนี้) ขอยกเลิกไม่ได้',
    ERR_RT_NEED_INV: 'ต้องเลือกบิลที่ร้านซื้อไปก่อน', ERR_RT_OVER: 'คืนเกินจำนวนที่ซื้อในบิลนี้'
  };
  function errText(e) {
    if (!e) return 'เกิดข้อผิดพลาด';
    var code = e.code || e.message || String(e);
    var t = ERR[code];
    if (code === 'ERR_REPRINT_LIMIT' && e.params && e.params.max !== undefined) t += ' (' + e.params.max + ' ครั้ง)';
    var ep = e.params || {};
    if (code === 'ERR_STOCK_SHORT' && ep.name) t = (isVan() ? 'ขายไม่ได้ — ' : '') + ep.name + ' มีเหลือ ' + ep.have + ' ' + (ep.unit || '') + ' แต่ต้องใช้ ' + ep.need;
    if ((code === 'ERR_VAN_CLOSED' || code === 'ERR_VAN_NOT_CLOSED') && ep.date) t += ' (วันที่ ' + thDate(ep.date) + ')';
    if (code === 'ERR_VC_COUNT' && ep.name) t = 'ยังไม่ได้นับ ' + ep.name;
    if (code === 'ERR_RT_OVER' && ep.name) t = ep.name + ' คืนได้อีกไม่เกิน ' + ep.max + ' ' + (ep.unit || '');
    if (!t && code === 'ERR_REQUIRED' && e.params && e.params.field) t = 'กรุณากรอก ' + e.params.field;
    return t || ('เกิดข้อผิดพลาด (' + code + ')');
  }

  // ---------------------------------------------------------------- API
  /* ระบบหลังบ้านตอบครั้งละ 2-3 วินาที → หน้าจอใช้ข้อมูลในเครื่องก่อน (quick) แล้วถามของใหม่เบื้องหลัง ถ้าต่างจากเดิมค่อยวาดใหม่
   * ใช้ของในเครื่องเฉพาะที่ได้มาวันนี้ และได้มาหลังการบันทึกครั้งล่าสุด · การบันทึกทุกอย่างหลังบ้านตรวจซ้ำเสมอ */
  var READ_FNS = { apiLogin: 1, apiPing: 1, apiLogo: 1, apiAppFind: 1, apiMe: 1, apiLogout: 1, apiVanCloseData: 1, apiVanCloseList: 1, apiVanCloseGet: 1, apiReturnLines: 1, apiVanKit: 1, apiVanNo: 1 };
  var NO_STOCK = { apiCollectionSave: 1, apiDocUpload: 1, apiCustomerSave: 1, apiCustomerSetGps: 1, apiCustomerPhotoUpload: 1, apiDocPrintHtml: 1, apiDocPrinted: 1 };   // บันทึกที่ไม่กระทบสต็อก
  var WG = 0, INFL = {}, RID = 0, lastTap = 0;
  function api(fn) { return call(fn, Array.prototype.slice.call(arguments, 1), false); }
  /** ถามหลังบ้าน 1 ครั้ง · คำถามเดียวกันที่ยังรอคำตอบอยู่ใช้ร่วมกัน */
  function post(fn, raw) {
    var read = !!CACHE_FNS[fn], args = raw.slice();
    if (fn !== 'apiLogin' && fn !== 'apiPing' && fn !== 'apiLogo' && fn !== 'apiAppFind') args.unshift(S.token);
    var write = !read && !READ_FNS[fn];
    if (write) WG++;
    var gen = WG, k = read ? ckey(fn, raw) : '', ik = gen + '|' + S.token + '|' + k;
    if (read && INFL[ik]) return INFL[ik].then(function (d) { return JSON.parse(JSON.stringify(d === undefined ? null : d)); });
    var ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, read ? 25000 : fn === 'apiDocPrintHtml' ? 12000 : fn === 'apiDocSave' && raw[0] && raw[0].DocNo ? 20000 : 60000);   // บิลที่มีเลขแล้ว: รอไม่นาน เก็บเข้าคิวแล้วพิมพ์ได้เลย (ส่งซ้ำไม่ออกบิลซ้ำ)
    var done = function () { clearTimeout(tm); if (read) delete INFL[ik]; if (write) { WG++; LS.set('wat', String(Date.now())); if (!NO_STOCK[fn]) LS.set('wats', LS.get('wat')); warm(); } };
    var p = fetch(S.url, {
      method: 'POST', redirect: 'follow', signal: ctl ? ctl.signal : undefined,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // ไม่ทำ preflight → ใช้กับ Apps Script ได้
      body: JSON.stringify({ fn: fn, args: args })
    }).then(function (r) { return r.json(); }).then(function (j) {
      done(); netOk();
      if (!j || j.ok !== true) {
        var err = { code: (j && j.code) || 'ERR_BAD_REQUEST', params: (j && j.params) || {} };
        if (err.code === 'ERR_SESSION_EXPIRED' && args[0] === S.token) { logout(true); }
        throw err;
      }
      // มีการบันทึกระหว่างรอ → คำตอบนี้เก่าแล้ว ห้ามทับของในเครื่อง (ยอดสต็อกที่หักไปแล้วจะกลับมา)
      if (read && args[0] === S.token) { if (gen === WG) cachePut(fn, raw, j.data); else if (!LS.get(k)) { cachePut(fn, raw, j.data); var o = jget(k, null); if (o) { o.at = 1; jset(k, o); } } }   // at 1 = ใช้ได้เฉพาะตอนไม่มีสัญญาณ
      return j.data;
    }, function () { done(); throw { code: 'ERR_NETWORK' }; });
    if (read) INFL[ik] = p;
    return p;
  }
  function call(fn, raw, silent) {
    raw = raw.slice();
    if ((fn === 'apiDocGet' || fn === 'apiCustomerGet') && isLocalId(raw[0])) {        // เอกสาร/ร้านที่ยังรอส่ง
      var mp = outmapGet(raw[0].substring(2));
      if (!mp) return Promise.resolve(fn === 'apiDocGet' ? localDocGet(raw[0]) : localCustGet(raw[0]));
      raw[0] = mp.id;
    }
    if (!silent) busy(true);
    var rid = RID, view = !silent && CACHE_FNS[fn];
    var off = function () { if (!silent) { silent = true; busy(false); } };
    return post(fn, raw).then(function (d) { off(); return d; }, function (e) {
      off();
      if (e && e.code === 'ERR_NETWORK') {
        netDown();
        var c = CACHE_FNS[fn] ? cacheGet(fn, raw) : null;
        if (c) return c.d;
        var fb = offlineFallback(fn, raw);
        if (fb) return fb;
      }
      throw e;
    }).then(function (d) { if (view && rid !== RID) return new Promise(function () { });      // ออกจากหน้านั้นไปแล้ว ห้ามวาดทับหน้าใหม่
      return CACHE_FNS[fn] ? mergeLocal(fn, raw, d) : d; });
  }
  /** ของในเครื่องที่ยังใช้แสดงได้ · lax = ไม่สนว่ามีการบันทึกหลังจากนั้น (รายชื่อร้าน) */
  function usable(fn, raw, lax) {
    var c = cacheGet(fn, raw), n = Date.now();
    if (!c || c.at > n + 60000 || ymd(new Date(c.at)) !== ymd()) return null;
    return lax || c.at >= num(LS.get(fn === 'apiStockOnHand' ? 'wats' : 'wat')) ? c : null;
  }
  /** อ่านแบบไว: มีของในเครื่อง → ได้ทันที แล้วถามของใหม่เบื้องหลัง · ไม่มี → รอหลังบ้านเหมือนเดิม */
  function fastRead(fn, raw, lax) {
    raw = raw || [];
    var c = isLocalId(raw[0]) ? null : usable(fn, raw, lax);
    if (!c) return call(fn, raw, false);
    if (Date.now() - c.at > 20000) later(fn, raw, c.d);
    return Promise.resolve(mergeLocal(fn, raw, c.d));
  }
  function later(fn, raw, old) {
    var rid = RID, was = JSON.stringify(old);
    return post(fn, raw).then(function (d) { if (JSON.stringify(d) !== was) redraw(rid); return d; }, function (e) { if (e && e.code === 'ERR_NETWORK') netDown(); });
  }
  /** ข้อมูลใหม่มาถึง → วาดหน้าเดิมใหม่ เมื่อเซลล์ไม่ได้กำลังพิมพ์ แตะ หรือเปิดหน้าต่างอยู่ */
  var REDRAW = { home: 1, sell: 1, stock: 1, bills: 1, orders: 1, collectList: 1, customer: 1, unpaid: 1, returns: 1 }, rdT = null;
  function redraw(rid) {
    if (rid !== RID || !S.token || !S.view || !REDRAW[S.view.name]) return;
    clearTimeout(rdT);
    rdT = setTimeout(function () {
      if (rid !== RID || !S.token) return;
      var a = document.activeElement, typing = a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName);
      var hold = typing || busyN > 0 || Date.now() - lastTap < 700 || $('.modal-bg') || $('.sheet-mask') || $('#main details[open]') || $('#dd:not(.hidden)') ||
        ['#ps', '#sq', '#uq'].some(function (q) { var i = $(q); return i && i.value; });
      if (hold) return redraw(rid);
      var y = window.scrollY;
      render().then(function () { window.scrollTo(0, y); });
    }, 300);
  }
  ['pointerdown', 'touchmove', 'click'].forEach(function (n) { document.addEventListener(n, function () { lastTap = Date.now(); }, { capture: true, passive: true }); });
  /** หลังบันทึก: เตรียมข้อมูลหน้าถัดไปไว้ก่อน */
  function billsToday() { return { page: 1, pageSize: 500, docType: 'INV', dateFrom: today(), dateTo: today() }; }
  var warmT = null;
  function warm() {
    clearTimeout(warmT);
    warmT = setTimeout(function () {
      if (!S.token || S.offline || !S.boot) return;
      var q = [['apiAppHome', []]];
      if (isVan()) { q.push(['apiDocList', [billsToday()]]); q.unshift(['apiCollectPending', []], ['apiVanDay', []]); myVans().forEach(function (v) { q.push(['apiStockOnHand', [v.id]]); }); }
      q.forEach(function (x) { post(x[0], x[1]).catch(function () { }); });
    }, 300);
  }
  function fail(e) { toast(errText(e), true); }

  // ================================================================ ทำงานตอนสัญญาณไม่ดี (ออฟไลน์)
  // อ่านข้อมูล: เก็บผลล่าสุดไว้ในเครื่อง ถ้าเน็ตหลุดใช้ของในเครื่อง
  // บันทึกข้อมูล: ส่งไม่ได้ → เข้าคิวในเครื่อง (outbox) ส่งเองเมื่อมีสัญญาณ · ทุกรายการมีรหัสอ้างอิง (ClientRef) กันบันทึกซ้ำ
  var CACHE_FNS = { apiProductCatalog: 1, apiPartyList: 1, apiLookups: 1, apiGeo: 1, apiStockOnHand: 1, apiAppHome: 1, apiCollectPending: 1,
                    apiDocList: 1, apiDocGet: 1, apiCustomerGet: 1, apiCustomerList: 1, apiVanDay: 1, apiMyUnpaid: 1 };
  var KEEP_FNS = { apiProductCatalog: 1, apiPartyList: 1, apiLookups: 1, apiGeo: 1, apiStockOnHand: 1, apiCollectPending: 1, apiAppHome: 1, apiVanDay: 1 };
  function myId() { return S.boot && S.boot.user ? S.boot.user.UserId : ''; }
  function hashStr(t) { var h = 5381; for (var i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function ckey(fn, raw) { return 'c.' + hashStr(S.url || '') + '.' + myId() + '.' + fn + '.' + hashStr(JSON.stringify(raw)); }
  function jget(k, def) { try { var v = LS.get(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function jset(k, v) { try { localStorage.setItem('ks.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function cacheGet(fn, raw) { var c = jget(ckey(fn, raw), null); return c ? { at: c.at, d: JSON.parse(JSON.stringify(c.d)) } : null; }
  function cachePut(fn, raw, data) {
    var k = ckey(fn, raw), idx = jget('cidx', []).filter(function (x) { return x[0] !== k; });
    if (fn === 'apiProductCatalog') {      // รายการสินค้าเก็บแยกตามวัน → เหลือไว้เฉพาะล่าสุด ไม่ให้พื้นที่เครื่องเต็ม
      var pre = k.substring(0, k.lastIndexOf('.') + 1);
      idx = idx.filter(function (x) { if (x[0].indexOf(pre) !== 0) return true; LS.del(x[0]); return false; });
    }
    idx.push([k, KEEP_FNS[fn] ? 1 : 0]);
    var drop = function (n) {
      var loose = idx.filter(function (x) { return !x[1]; });
      while (loose.length > n) { var o = loose.shift(); LS.del(o[0]); idx = idx.filter(function (x) { return x[0] !== o[0]; }); }
    };
    drop(60);
    if (!jset(k, { at: Date.now(), d: data })) { drop(5); jset(k, { at: Date.now(), d: data }); }   // พื้นที่เต็ม → ลบของเก่าแล้วลองใหม่
    jset('cidx', idx);
  }
  /** ไม่มีสัญญาณ และไม่เคยเปิดหน้านี้ตอนมีสัญญาณ → ประกอบจากข้อมูลอื่นที่มีในเครื่อง */
  function offlineFallback(fn, raw) {
    if (fn === 'apiProductCatalog') {      // วันใหม่แต่ยังไม่มีสัญญาณ → ใช้ราคาล่าสุดในเครื่อง (ไม่เกิน 3 วัน) และใช้โปรเฉพาะที่ยังไม่หมดอายุ
      for (var i = 0; i <= 3; i++) {
        var d0 = new Date(); d0.setDate(d0.getDate() - i);
        var o = cacheGet(fn, [ymd(d0)]);
        if (o) {
          if (i && o.d.promoNext) o.d.promo = o.d.promoNext[i - 1] || null;                              // โปรของวันนี้ที่หลังบ้านส่งมาล่วงหน้า
          else if (o.d.promo && (o.d.promo.EndDate < today() || o.d.promo.StartDate > today())) o.d.promo = null;
          return o.d;
        }
      }
      return null;
    }
    if (fn === 'apiCustomerGet') {
      var pl = S.parties || (cacheGet('apiPartyList', ['C', '']) || {}).d || [];
      var c = pl.filter(function (x) { return x.id === raw[0]; })[0];
      if (!c) return null;
      return { CustomerId: c.id, Name: c.name, Address: c.address, Subdistrict: c.subdistrict, District: c.district, Province: c.province, Phone: c.phone,
               PaymentType: c.paymentType, CreditDays: c.creditDays, Unpaid: c.unpaid, Status: 'ACTIVE', Lat: c.lat, Lng: c.lng, photos: [] };
    }
    if (fn === 'apiDocList' || fn === 'apiCustomerList') return { items: [], total: 0, page: 1 };
    if (fn === 'apiCollectPending') return [];
    return null;
  }
  function isLocalId(id) { return /^L:/.test(String(id || '')); }
  function newRef() { return (S.boot.user.Username || 'U') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  // ----- คิวรอส่ง
  function obAll() { return jget('outbox', []); }
  function obSave(l) {
    if (!jset('outbox', l)) { toast('พื้นที่ในเครื่องเต็ม บันทึกรายการรอส่งไม่ได้ กรุณาต่อสัญญาณแล้วส่งก่อน', true); return false; }
    drawNet(); return true;
  }
  function obMine() { var u = myId(); return obAll().filter(function (x) { return x.uid === u && x.url === S.url; }); }
  function obFind(ref) { return obMine().filter(function (x) { return x.ref === ref; })[0]; }
  function obUpd(ref, patch) { var l = obAll(); l.forEach(function (x) { if (x.ref === ref) Object.assign(x, patch); }); obSave(l); }
  function obRemove(ref) { obSave(obAll().filter(function (x) { return x.ref !== ref; })); }
  function outmapGet(ref) { return jget('outmap', {})[ref] || null; }
  function outmapSet(ref, v) {
    var m = jget('outmap', {}); m[ref] = v;
    var ks = Object.keys(m).sort(function (a, b) { return (m[a].at || 0) - (m[b].at || 0); });
    while (ks.length > 300) delete m[ks.shift()];
    jset('outmap', m);
  }
  function obAdd(fn, raw, meta) {
    var it = { ref: meta.ref || newRef(), uid: myId(), url: S.url, fn: fn, args: raw, dep: meta.dep || '', kind: meta.kind || '', label: meta.label || '',
               local: meta.local || null, at: stamp(), st: 'wait', err: '' };
    if (raw[0] && typeof raw[0] === 'object' && raw[0].lines && !raw[0].OfflineAt) raw[0].OfflineAt = meta.at || it.at;   // วันเวลาที่ทำรายการจริง
    var l = obAll(); l.push(it);
    if (!obSave(l)) throw { code: 'ERR_STORAGE_FULL' };
    return it;
  }
  /** บิล/รับเงินที่ยังรอส่ง (ต้องส่งก่อนบิลใหม่เสมอ) */
  function obWaiting() { return obMine().some(function (x) { return x.st === 'wait' && (x.kind === 'INV' || x.kind === 'CL'); }); }
  /** รายการที่แสดงให้เซลล์เห็น (การแจ้งว่าพิมพ์แล้ว ส่งเองเงียบ ๆ) */
  function obShow() { return obMine().filter(function (x) { return x.kind !== 'PRN'; }); }
  /** ส่งคำสั่งบันทึก: ส่งได้ → ผลจริง · ไม่มีสัญญาณ → เข้าคิว · มีบิลเก่าค้างอยู่ → ส่งของเก่าก่อนตามลำดับ */
  function send(fn, raw, meta) {
    meta = meta || {};
    if ((meta.kind !== 'INV' && meta.kind !== 'CL') || !obWaiting()) return send1(fn, raw, meta);
    busy(true);
    return (S.offline ? Promise.resolve() : flush()).then(function () { busy(false); return obWaiting() ? { queued: true, item: obAdd(fn, raw, meta), later: S.offline || setTimeout(flush, 1500) } : send1(fn, raw, meta); });
  }
  function send1(fn, raw, meta) {
    if (meta.dep) {
      var m = outmapGet(meta.dep);
      if (!m) return Promise.resolve({ queued: true, item: obAdd(fn, raw, meta) });
      raw = subst(raw, 'L:' + meta.dep, m.id); meta.dep = '';
    }
    return api.apply(null, [fn].concat(raw)).then(function (d) { afterSent(meta.kind, meta.local); return { data: d }; }, function (e) {
      if (!e || e.code !== 'ERR_NETWORK') throw e;
      return { queued: true, item: obAdd(fn, raw, meta) };
    });
  }
  /** ของออกจากรถแล้ว → หักยอดที่เก็บในเครื่องทันที (ถ้าสัญญาณหลุดต่อจากนี้ จะไม่เห็นของที่ขายไปแล้ว) */
  function afterSent(kind, local) {
    if (kind === 'CL' && local && local.inv) {                                // รับเงินแล้ว → เอาบิลออกจากรายการรอรับเงินในเครื่อง กันรับซ้ำตอนสัญญาณหลุด
      var kp = ckey('apiCollectPending', []), pd = jget(kp, null), kg = ckey('apiDocGet', [local.inv]), dg = jget(kg, null);
      if (pd && Array.isArray(pd.d)) { pd.d = pd.d.filter(function (x) { return x.DocId !== local.inv; }); if (S.token && ymd(new Date(pd.at)) === ymd()) pd.at = Date.now(); jset(kp, pd); }
      if (dg && dg.d && dg.d.doc) { dg.d.doc.PaymentStatus = 'COLLECTING'; jset(kg, dg); }
    }
    var kv = ckey('apiVanDay', []), dv = kind === 'INV' || kind === 'CL' ? jget(kv, null) : null;          // ขาย/รับเงิน ไม่เปลี่ยนสถานะปิดรถ
    if (dv && ymd(new Date(dv.at)) === ymd()) { dv.at = Date.now(); jset(kv, dv); }
    if (kind === 'INV') myVans().forEach(function (v) { var kw = ckey('apiStockOnHand', [v.id]), w0 = jget(kw, null); if (w0 && ymd(new Date(w0.at)) === ymd()) { w0.at = Date.now(); jset(kw, w0); } });
    var wh = (local && local.wh) || (S.boot && S.boot.user.VanWarehouseId);
    if (!wh || (kind !== 'INV' && kind !== 'VU') || !local || !local.items) return;
    var k = ckey('apiStockOnHand', [wh]), c = jget(k, null);
    if (c && c.d && c.d.qty) { cutStock(c.d.qty, local.items); if (kind === 'INV' && ymd(new Date(c.at)) === ymd()) c.at = Date.now(); jset(k, c); }
    if (kind === 'INV') { var k2 = ckey('apiVanDay', []), v = jget(k2, null); if (v && v.d) { v.d.openBills = num(v.d.openBills) + 1; jset(k2, v); } }
  }
  function cutStock(qty, items) { items.forEach(function (i) { if (qty[i.ProductCode]) qty[i.ProductCode][0] = r2(num(qty[i.ProductCode][0]) - num(i.QtyBase)); }); }
  function subst(o, from, to) {
    if (o === from) return to;
    if (Array.isArray(o)) return o.map(function (x) { return subst(x, from, to); });
    if (o && typeof o === 'object') { var r = {}; Object.keys(o).forEach(function (k) { r[k] = subst(o[k], from, to); }); return r; }
    return o;
  }
  var FL = { busy: false, sent: 0, p: null };
  function flush() {
    if (FL.busy && FL.p) return FL.p;
    if (!S.token || !myId()) return Promise.resolve();
    FL.busy = true; FL.sent = 0;
    var end = function () {
      FL.busy = false; drawNet();
      if (FL.sent) {
        toast('ส่งรายการที่ค้างไว้แล้ว ' + FL.sent + ' รายการ');
        S.parties = null;
        if (['home', 'bills', 'orders', 'stock', 'collectList', 'customers', 'outbox', 'bill'].indexOf(S.view.name) >= 0) render();
      }
    };
    var step = function () {
      var l = obMine(), it = l.filter(function (x) { return x.st === 'wait'; })[0];
      if (!it) return end();
      var raw = JSON.parse(JSON.stringify(it.args));
      if (it.dep) {
        var m = outmapGet(it.dep);
        if (!m) {
          var d = l.filter(function (x) { return x.ref === it.dep; })[0];
          if (!d || d.st === 'err') { obUpd(it.ref, { st: 'err', err: 'รายการก่อนหน้าส่งไม่สำเร็จ' }); return step(); }
          return end();
        }
        raw = subst(raw, 'L:' + it.dep, m.id);
      }
      return call(it.fn, raw, true).then(function (r) {
        var id = r && typeof r === 'object' ? (r.DocId || r.CustomerId || '') : (typeof r === 'string' ? r : '');
        outmapSet(it.ref, { id: id, no: (r && r.DocNo) || '', at: Date.now() });
        obRemove(it.ref); if (it.kind !== 'PRN') FL.sent++; afterSent(it.kind, it.local);
        if (it.kind === 'INV' && it.local && r) {
          var o = it.local.doc; seenNo(r.DocNo);
          if (o.DocNo !== 'รอส่ง' && r.DocNo && r.DocNo !== o.DocNo) toast('บิล ' + o.DocNo + ' ในระบบได้เลข ' + r.DocNo + ' — แจ้งแอดมินถ้าให้กระดาษร้านไปแล้ว', true);
          else if (r.NetTotal !== undefined && Math.abs(num(r.NetTotal) - num(o.NetTotal)) > 0.004) toast('ยอดในระบบของ ' + r.DocNo + ' คือ ' + money(r.NetTotal) + ' บาท ไม่ตรงกับในมือถือ ' + money(o.NetTotal) + ' — แจ้งแอดมิน', true);
        }
        return step();
      }, function (e) {
        if (!e || ['ERR_NETWORK', 'ERR_SESSION_EXPIRED', 'ERR_BUSY'].indexOf(e.code) >= 0) return end();
        if (it.kind === 'PRN') obRemove(it.ref); else obUpd(it.ref, { st: 'err', err: errText(e) });
        return step();
      });
    };
    FL.p = Promise.resolve().then(step).catch(function () { FL.busy = false; drawNet(); });
    return FL.p;
  }

  // ================================================================ เลขบิลของรถ + พิมพ์บิลตัวจริงในเครื่อง (แวน)
  // รถแต่ละคันมีเลขชุดของตัวเอง (HSV01…) และออกบิลได้จากมือถือเครื่องเดียว → แอปออกเลขจริงเองได้แม้ไม่มีสัญญาณ
  function devId() { var d = LS.get('dev'); if (!d) { d = 'D' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); LS.set('dev', d); } return d; }
  function kit() { return isVan() ? jget('kit.' + myId(), null) : null; }
  function kitLoad(claim) {
    if (!isVan()) return Promise.resolve(null);
    return call('apiVanKit', [{ device: devId(), claim: claim === true }], !claim).then(function (d) { if (d && d.months) jset('kit.' + myId(), { at: Date.now(), d: d }); return kit(); });
  }
  function kitSeries(ym, spare) { var k = kit(), m = k && k.d.mine ? k.d.months[ym] : null; return m ? (spare ? m.sp : m.inv) : null; }
  /** เลขบิลถัดไป · '' = ยังออกเลขเองไม่ได้ (ได้เลขเมื่อส่งเข้าระบบ) */
  function takeNo(spare, ts) {
    var s = kitSeries(ts.substring(0, 7), spare); if (!s) return '';
    var k = 'no.' + s.prefix, n = Math.max(num(s.last), num(LS.get(k))) + 1, t = String(n);
    LS.set(k, t); if (num(LS.get(k)) !== n) return '';
    while (t.length < s.digits) t = '0' + t;
    return s.prefix + t;
  }
  function noParts(no) {
    var k = kit(), hit = null; if (!k || !no) return null;
    Object.keys(k.d.months).forEach(function (m) { ['inv', 'sp'].forEach(function (t) { var s = k.d.months[m][t]; if (s && no.indexOf(s.prefix) === 0 && /^\d{3,6}$/.test(no.substring(s.prefix.length))) hit = { s: s, k: 'no.' + s.prefix, n: +no.substring(s.prefix.length) }; }); });
    return hit;
  }
  /** บิลไม่ได้ถูกบันทึก → คืนเลข (เฉพาะเลขล่าสุด) เลขจะได้ไม่ขาด */
  function freeNo(no) { var x = noParts(no); if (x && num(LS.get(x.k)) === x.n && x.n > num(x.s.last)) LS.set(x.k, String(x.n - 1)); }
  function seenNo(no) { var x = noParts(no); if (x && x.n > num(LS.get(x.k))) LS.set(x.k, String(x.n)); }
  // แอดมินออกบิลของรถคันนี้จากหลังบ้าน → ขอเลขถัดไปจากเครื่องนี้ (เครื่องนี้กันเลขไว้ก่อนแล้วจึงส่ง เลขจึงไม่ซ้ำกับบิลที่ขายตอนไม่มีสัญญาณ)
  var VNO = { busy: false };
  function giveKey() { return 'give.' + myId(); }
  function vanNoBeat() {
    var k = kit();
    if (VNO.busy || !k || !k.d.mine || !S.token || navigator.onLine === false) return Promise.resolve();
    VNO.busy = true;
    var gk = giveKey(), last = {};
    Object.keys(k.d.months).forEach(function (m) { ['inv', 'sp'].forEach(function (x) { var s = k.d.months[m][x]; if (s) last[s.prefix] = num(LS.get('no.' + s.prefix)); }); });
    var one = function (again) {
      return call('apiVanNo', [{ device: devId(), give: jget(gk, []), last: last }], true).then(function (r) {
        if (!r) return;
        var got = r.got || [];
        if (got.length) jset(gk, jget(gk, []).filter(function (x) { return got.indexOf(x) < 0; }));
        if (!r.mine) return kitLoad().then(function (n) { if (n && !n.d.mine && S.view.name === 'sell') render(); });
        (r.back || []).forEach(backNo);
        var more = false;
        (r.ask || []).forEach(function (a) {
          if (jget(gk, []).some(function (x) { return x.indexOf(a.prefix) === 0; })) { more = true; return; }
          if (giveNo(a)) more = true;
        });
        if (more && again) return one(again - 1);
      });
    };
    return one(2).catch(function () { }).then(function () { VNO.busy = false; });
  }
  /** กันเลขถัดไปไว้ให้หลังบ้าน (เขียนลงเครื่องให้ครบก่อนส่ง) */
  function giveNo(a) {
    var x = noParts(a.prefix + '001');
    if (!x) { kitLoad().catch(function () { }); return false; }                              // เดือนใหม่ที่เครื่องยังไม่รู้จัก → โหลดชุดเลขก่อน
    var was = num(LS.get(x.k)), n = Math.max(num(x.s.last), was, num(a.last)) + 1, t = String(n);
    LS.set(x.k, t); if (num(LS.get(x.k)) !== n) return false;
    while (t.length < a.digits) t = '0' + t;
    if (!jset(giveKey(), jget(giveKey(), []).concat([a.prefix + t]))) { LS.set(x.k, String(was)); return false; }
    return true;
  }
  /** หลังบ้านไม่ได้ใช้เลขที่ขอไป → เอากลับมาใช้ต่อ (เฉพาะเมื่อเครื่องนี้ยังไม่ออกเลขถัดไป) */
  function backNo(no) {
    var x = noParts(no); if (!x || num(LS.get(x.k)) !== x.n) return;
    var k = kit(); Object.keys(k.d.months).forEach(function (m) { ['inv', 'sp'].forEach(function (y) { var s = k.d.months[m][y]; if (s && s.prefix === x.s.prefix && num(s.last) >= x.n) s.last = x.n - 1; }); });
    jset('kit.' + myId(), k); LS.set(x.k, String(x.n - 1));
  }
  setInterval(vanNoBeat, 15000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') setTimeout(vanNoBeat, 800); });
  window.addEventListener('online', function () { setTimeout(vanNoBeat, 2500); });
  // จำนวนครั้งที่พิมพ์ในเครื่องนี้ (หลังบ้านอาจยังไม่รู้)
  function prnKey(id) { if (isLocalId(id)) return id.substring(2); var m = jget('outmap', {}); return Object.keys(m).filter(function (k) { return m[k].id === id; })[0] || id; }
  function prnGet(id) { var x = jget('prn', {})[prnKey(id)]; return x ? num(x.n) : 0; }
  function prnSet(id, n) {
    var m = jget('prn', {}); m[prnKey(id)] = { n: n, at: Date.now() };
    var ks = Object.keys(m).sort(function (a, b) { return m[a].at - m[b].at; }); while (ks.length > 400) delete m[ks.shift()];
    return jset('prn', m);
  }
  function printsOf(d) { return Math.max(num(d.ReceiptPrints), prnGet(d.DocId)); }
  function canLocalPrint(d) { var k = kit(); return !!(window.RCPT && k && k.d.company && d.DocType === 'INV' && d.DocNo && d.DocNo !== 'รอส่ง' && d.Status !== 'QERR' && d.Status !== 'CANCELLED'); }
  /** พิมพ์จากในเครื่อง หน้าตาเหมือนที่หลังบ้านพิมพ์ทุกตัวอักษร แล้วแจ้งหลังบ้านว่าพิมพ์ไปแล้วกี่ใบ */
  function printLocal(d, items) {
    var k = kit().d, n = printsOf(d), c = partyOf(d.PartyId), ref = isLocalId(d.DocId) ? d.DocId.substring(2) : '', max = num(k.maxCopy);
    if (n > max) { fail({ code: 'ERR_REPRINT_LIMIT', params: { max: max } }); return Promise.resolve(); }
    var cust = c.id ? { TaxId: c.taxId, Address: c.address, Subdistrict: c.subdistrict, District: c.district, Province: c.province, Postcode: c.postcode, Phone: c.phone } : null;
    var html = window.RCPT({ company: k.company, cust: cust, repName: k.repName }, d, items, n);
    if (!prnSet(d.DocId, n + 1)) { fail({ code: 'ERR_STORAGE_FULL' }); return Promise.resolve(); }       // นับไม่ได้ = ไม่พิมพ์ (กันต้นฉบับ 2 ใบ)
    obAdd('apiDocPrinted', [d.DocId, { n: n + 1, no: d.DocNo, net: num(d.NetTotal) }], { kind: 'PRN', dep: ref, label: 'พิมพ์บิล ' + d.DocNo });
    if (!S.offline) setTimeout(flush, 800);
    return printHtml(html, 'receipt_' + d.DocNo);
  }
  function printBill(d, items) {
    var ref = isLocalId(d.DocId) ? d.DocId.substring(2) : '';
    if (ref && outmapGet(ref)) return api('apiDocGet', d.DocId).then(function (r) { return printBill(r.doc, r.items || []); }).catch(fail);    // เพิ่งส่งเข้าระบบพอดี
    if (ref || (canLocalPrint(d) && (S.offline || prnGet(d.DocId) > num(d.ReceiptPrints)))) return printLocal(d, items);
    return api('apiDocPrintHtml', d.DocId, 'RECEIPT').then(function (html) { prnSet(d.DocId, num(d.ReceiptPrints) + 1); return printHtml(html, 'receipt_' + d.DocNo); }, function (e) {
      if (e && e.code === 'ERR_NETWORK' && canLocalPrint(d)) return printLocal(d, items);
      fail(e);
    });
  }
  function netDown() { if (!S.offline) { S.offline = true; drawNet(); } }
  function netOk() { if (S.offline) { S.offline = false; drawNet(); setTimeout(flush, 500); } }
  function drawNet() {
    var top = $('#top'); if (!top) return;
    var el = $('#net');
    if (!el) { el = document.createElement('button'); el.id = 'net'; el.type = 'button'; top.parentNode.insertBefore(el, top.nextSibling); el.onclick = function () { if (S.token && S.view.name !== 'outbox') go('outbox'); }; }
    var l = S.token ? obShow() : [], w = l.filter(function (x) { return x.st === 'wait'; }).length, er = l.length - w;
    var msg = '';
    if (S.offline) msg = '<b>ไม่มีสัญญาณ</b> · ใช้ข้อมูลในเครื่อง' + (w ? ' · รอส่ง ' + w + ' รายการ' : '');
    else if (FL.busy && w) msg = 'กำลังส่งรายการที่ค้าง ' + w + ' รายการ…';
    else if (w) msg = 'รอส่ง ' + w + ' รายการ — แตะเพื่อส่ง';
    if (er) msg += (msg ? ' · ' : '') + '<b>ส่งไม่สำเร็จ ' + er + ' รายการ</b>';
    el.className = (S.offline ? 'off' : '') + (er ? ' err' : '');
    el.innerHTML = msg;
    el.classList.toggle('hidden', !msg || !S.token || top.classList.contains('hidden'));
  }
  window.addEventListener('online', function () { setTimeout(flush, 1500); });
  window.addEventListener('offline', netDown);
  setInterval(function () { if (S.token && obMine().some(function (x) { return x.st === 'wait'; })) flush(); }, 45000);

  // ----- เอกสาร/ร้านที่ยังรอส่ง (แสดงในแอปเหมือนเอกสารจริง)
  function queuedCl() { return obMine().filter(function (x) { return x.kind === 'CL'; }); }
  function clRefsTo(docId) { return queuedCl().some(function (x) { return x.local && x.local.inv === docId; }); }
  function localDocs(type) { return obMine().filter(function (x) { return x.local && x.local.doc && (!type || x.kind === type); }); }
  function localDocGet(id) {
    var it = obFind(id.substring(2));
    if (!it || !it.local) throw { code: 'ERR_NOT_FOUND' };
    var r = JSON.parse(JSON.stringify(it.local));
    r.doc.Status = it.st === 'err' ? 'QERR' : 'QUEUED';
    r.doc.QueueError = it.err;
    if (clRefsTo(id)) r.doc.PaymentStatus = 'COLLECTING';
    return r;
  }
  function localCustGet(id) {
    var it = obFind(id.substring(2));
    if (!it) throw { code: 'ERR_NOT_FOUND' };
    var c = JSON.parse(JSON.stringify(it.args[0]));
    c.CustomerId = id; c.Status = 'QUEUED'; c.Unpaid = 0; c.photos = [];
    return c;
  }
  function mergeLocal(fn, raw, d) {
    var mine = S.token ? obMine() : [];
    if (!d || (!mine.length && fn !== 'apiAppHome')) return d;
    d = JSON.parse(JSON.stringify(d));
    var inv = localDocs('INV'), so = localDocs('SO');
    if (fn === 'apiStockOnHand' && d.qty) {                                   // หักของที่ขายไปแล้วแต่ยังไม่ได้ส่ง
      mine.forEach(function (x) { if ((x.kind === 'INV' || (x.kind === 'VU' && x.st === 'wait')) && x.local && x.local.items && (x.local.wh || S.boot.user.VanWarehouseId) === raw[0]) cutStock(d.qty, x.local.items); });
    } else if (fn === 'apiCollectPending') {
      d = d.filter(function (x) { return !clRefsTo(x.DocId); }).concat(inv.filter(function (x) { return !clRefsTo('L:' + x.ref); }).map(function (x) {
        var o = x.local.doc; return { DocId: o.DocId, DocNo: o.DocNo, DocDate: o.DocDate, PartyId: o.PartyId, PartyName: o.PartyName, NetTotal: o.NetTotal, PaymentType: o.PaymentType };
      }));
    } else if (fn === 'apiDocList' && d.items) {
      var f = raw[0] || {};
      d.items.forEach(function (x) { if (clRefsTo(x.DocId)) x.PaymentStatus = 'COLLECTING'; });
      var add = (f.docType === 'INV' ? inv : f.docType === 'SO' ? so : []).filter(function (x) {
        var o = x.local.doc;
        return (!f.partyId || o.PartyId === f.partyId) && (!f.dateFrom || o.DocDate >= f.dateFrom) && (!f.dateTo || o.DocDate <= f.dateTo);
      }).map(function (x) { var o = localDocGet('L:' + x.ref).doc; return o; });
      d.items = add.reverse().concat(d.items);
    } else if (fn === 'apiDocGet' && d.doc && clRefsTo(d.doc.DocId)) {
      d.doc.PaymentStatus = 'COLLECTING';
    } else if (fn === 'apiAppHome' && d.today) {
      var mineDocs = isVan() ? inv : so, t = today(), sumT = 0, cntT = 0, sumM = 0;
      mineDocs.forEach(function (x) {
        var o = x.local.doc, ex = r2(num(o.NetTotal) - num(o.VatAmount));
        if (o.DocDate === t) { sumT += ex; cntT++; (d.visits || []).concat(d.offPlan || [], d.seen || []).forEach(function (v) { if (v.id === o.PartyId) v.sold = true; }); }
        if (o.DocDate.substring(0, 7) === t.substring(0, 7)) sumM += ex;
      });
      countShops(d, mineDocs.filter(function (x) { return x.local.doc.DocDate === t; }).map(function (x) { return x.local.doc.PartyId; }));
      d.today.total = r2(num(d.today.total) + sumT); d.today.count += cntT;
      d.month.total = r2(num(d.month.total) + sumM);
      if (d.month.target) { d.month.pct = Math.round(d.month.total / d.month.target * 100); d.month.perDay = d.month.daysLeft ? Math.max(d.month.target - d.month.total, 0) / d.month.daysLeft : 0; }
    } else if (fn === 'apiCustomerList' && d.items && (raw[0] || {}).status === 'PENDING') {
      d.items = mine.filter(function (x) { return x.kind === 'CUST'; }).map(function (x) {
        var c = x.args[0]; return { CustomerId: 'L:' + x.ref, Name: c.Name, Subdistrict: c.Subdistrict, CreatedBy: myId(), Status: 'QUEUED' };
      }).concat(d.items);
    }
    return d;
  }

  /** ร้านเยี่ยม = เช็คอินวันนี้ (รวมที่ยังไม่ได้ส่ง) · ร้านซื้อ = มีบิล/ออเดอร์ · นับร้านเดิมครั้งเดียว */
  function countShops(d, localBuy) {
    var log = visitLog(), all = (d.visits || []).concat(d.offPlan || [], d.seen || []), vis = {}, buy = {}, c = d.count || {};
    all.forEach(function (v) { if (!v.visitedAt && log[v.id]) v.visitedAt = log[v.id].at; if (v.visitedAt) vis[v.id] = 1; if (v.sold) buy[v.id] = 1; });
    localBuy.forEach(function (id) { buy[id] = 1; });
    Object.keys(log).forEach(function (id) {
      if (all.some(function (v) { return v.id === id; })) return;
      vis[id] = 1; var p = partyOf(id), o = { id: id, name: log[id].name, place: p.place || '', lat: p.lat || '', lng: p.lng || '', visitedAt: log[id].at, sold: !!buy[id] };
      if (isVan()) { o.offPlan = true; (d.offPlan = d.offPlan || []).push(o); } else (d.seen = d.seen || []).push(o);
    });
    var v = Math.max(num(c.visited), Object.keys(vis).length), b = Math.max(num(c.bought), Object.keys(buy).length);
    d.count = { visited: v, bought: b, noBuy: Object.keys(vis).filter(function (id) { return !buy[id]; }).length };
  }

  // ----- เข้าระบบตอนไม่มีสัญญาณ (ใช้ PIN ที่เคยเข้าสำเร็จในเครื่องนี้ ภายใน 3 วัน)
  function pinHash(un, pin, salt) {
    var t = salt + '|' + un + '|' + pin;
    if (window.crypto && crypto.subtle && window.TextEncoder) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)).then(function (b) {
        return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      });
    }
    return Promise.resolve(hashStr(t) + hashStr(t + '#'));
  }
  function saveOffAuth(un, pin, token, boot) {
    var salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
    pinHash(un, pin, salt).then(function (h) { jset('offauth.' + un, { salt: salt, h: h, token: token, boot: boot, url: S.url, at: Date.now(), bad: 0 }); });
  }
  function offlineLogin(un, pin) {
    var a = jget('offauth.' + un, null);
    if (!a || Date.now() - a.at > 3 * 864e5 || (a.bad || 0) >= 5) return Promise.resolve(null);
    return pinHash(un, pin, a.salt).then(function (h) {
      if (h !== a.h) { a.bad = (a.bad || 0) + 1; jset('offauth.' + un, a); return null; }
      a.bad = 0; jset('offauth.' + un, a);
      return a;
    });
  }

  // ----- คำนวณราคา/ส่วนลด Tier ในเครื่อง (ตรงกับหลังบ้าน priceSaleLines_) — ใช้ได้แม้ไม่มีสัญญาณ
  /*PRICE_LOCAL_START*/
  function priceLocal(lines, channel, catMap, promo, rule) {      // rule 'UNIT2' = ปัดราคาต่อหน่วย 2 ตำแหน่งก่อนคูณ (หลังบ้านปี 2570) · ว่าง = แบบเดิม
    var N = function (n) { n = Number(n); return isFinite(n) ? n : 0; };
    var R2 = function (n) { var x = N(n), v = Math.abs(x) * 100, r = Math.round(v + v * 1e-14) / 100; return x < 0 && r ? -r : r; };
    var RT = function (n, d) { var f = Math.pow(10, d); var x = N(n), v = Math.abs(x) * f, r = Math.round(v + v * 1e-14) / f; return x < 0 && r ? -r : r; };
    var B = function (v) { if (v === true) return true; var t = String(v).toUpperCase(); return t === 'TRUE' || t === '1' || t === 'YES' || t === 'Y'; };
    var groupOf = (promo && promo.groupOf) || {}, pg = (promo && promo.groups) || {};
    var out = [];
    lines.forEach(function (ln) {
      var p = catMap[String(ln.ProductCode)];
      if (!p) throw { code: 'ERR_PRODUCT_NOT_FOUND', params: { code: ln.ProductCode } };
      var unit = (p.units || []).filter(function (u) { return u.Unit === String(ln.Unit); })[0];
      if (!unit) throw { code: 'ERR_UNIT_NOT_FOUND', params: { code: p.ProductCode, unit: ln.Unit } };
      var qty = N(ln.Qty), isFree = B(ln.IsFree) || B(p.IsPremium), factor = N(unit.Factor), caseQty = N(p.CaseQty);
      var qtyBase = RT(qty * factor, 6), u2 = rule === 'UNIT2', up = isFree ? 0 : N(p.PricePerCase) * factor / caseQty;
      up = u2 ? R2(up) : RT(up, 4);
      out.push({ ProductCode: p.ProductCode, ProductName: p.NameTh, Unit: unit.Unit, UnitFactor: factor, Qty: qty, QtyBase: qtyBase,
                 UnitPrice: up, GrossAmount: isFree ? 0 : (u2 ? R2(up * qty) : R2(N(p.PricePerCase) * qtyBase / caseQty)),
                 IsFree: isFree, CaseQty: caseQty, PromoGroupId: (!isFree && promo && groupOf[p.ProductCode]) ? groupOf[p.ProductCode] : '',
                 TierMinCases: '', AutoDiscountPct: 0, DiscountType: 'PCT', DiscountValue: 0, DiscountAmount: 0, LineTotal: 0 });
    });
    var groups = {}, summary = [];
    out.forEach(function (l) {
      if (!l.PromoGroupId) return;
      var g = groups[l.PromoGroupId] || (groups[l.PromoGroupId] = { pools: {} });
      g.pools[l.CaseQty] = (g.pools[l.CaseQty] || 0) + l.QtyBase;
    });
    Object.keys(groups).forEach(function (gid) {
      var g = groups[gid], cases = 0;
      Object.keys(g.pools).forEach(function (size) { cases += Math.floor(RT(g.pools[size] / Number(size), 6)); });
      var tiers = (pg[gid] && pg[gid].tiers[channel]) || [], tier = null, next = null;
      tiers.forEach(function (t) { if (cases >= t.MinCases) tier = t; else if (!next) next = t; });
      g.tier = tier;
      summary.push({ GroupId: gid, GroupName: pg[gid] ? pg[gid].GroupName : gid, Cases: cases, Tier: tier, NextTier: next, CasesToNext: next ? next.MinCases - cases : 0 });
    });
    out.forEach(function (l) {
      var g = l.PromoGroupId ? groups[l.PromoGroupId] : null;
      if (g && g.tier) { l.TierMinCases = g.tier.MinCases; if (g.tier.DiscountType === 'PCT') l.AutoDiscountPct = g.tier.DiscountValue; }
      if (!l.IsFree && g && g.tier) {
        if (g.tier.DiscountType === 'PCT') { l.DiscountType = 'PCT'; l.DiscountValue = g.tier.DiscountValue; l.DiscountAmount = R2(l.GrossAmount * g.tier.DiscountValue / 100); }
        else { l.DiscountType = 'BAHT'; l.DiscountAmount = R2(g.tier.DiscountValue * l.QtyBase / l.CaseQty); l.DiscountValue = l.DiscountAmount; }
      }
      if (l.DiscountAmount > l.GrossAmount) l.DiscountAmount = l.GrossAmount;
      l.LineTotal = R2(l.GrossAmount - l.DiscountAmount);
    });
    return { lines: out, groups: summary };
  }
  /*PRICE_LOCAL_END*/
  /** ยอดท้ายบิลแบบเดียวกับหลังบ้าน: ส่วนลดประจำร้าน + VAT */
  function billTotals(pv, party) {
    var R2 = function (n) { var x = num(n), v = Math.abs(x) * 100, r = Math.round(v + v * 1e-14) / 100; return x < 0 && r ? -r : r; };
    var sub = 0, ld = 0, after = 0;
    (pv && pv.lines || []).forEach(function (l) { sub += num(l.GrossAmount); ld += num(l.DiscountAmount); after += num(l.LineTotal); });
    sub = R2(sub); ld = R2(ld); after = R2(after);
    var hdPct = Math.min(num(party && party.discountRate), 100), hd = Math.min(R2(after * hdPct / 100), after), net = R2(after - hd);
    var st = (S.boot && S.boot.settings) || {}, vt = party && party.isTaxable === false ? 'NONE' : (['EX', 'IN', 'NONE'].indexOf(st.DEFAULT_VAT_TYPE) >= 0 ? st.DEFAULT_VAT_TYPE : 'EX');
    var rate = vt === 'NONE' ? 0 : vatRate(), vat = 0, total = net;
    if (vt === 'EX') { vat = R2(net * rate / 100); total = R2(net + vat); } else if (vt === 'IN') { vat = R2(net * rate / (100 + rate)); }
    return { sub: sub, lineDisc: ld, after: after, hdPct: hdPct, hd: hd, net: net, vatType: vt, rate: rate, vat: vat, total: total };
  }

  // ---------------------------------------------------------------- หาแบรนด์ของ User (ไม่ต้องใส่ลิงก์เอง)
  function brands() { return (window.DMS_BRANDS || []).filter(function (b) { return b && /^(https:\/\/|http:\/\/localhost)/.test(b.url || ''); }); }
  function urlMap() { try { return JSON.parse(LS.get('urlmap') || '{}'); } catch (e) { return {}; } }
  function ask(url, fn, args) {
    return fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn: fn, args: args || [] }) })
      .then(function (r) { return r.json(); }).then(function (j) { return j && j.ok ? j.data : null; }).catch(function () { return null; });
  }
  // คืนลิงก์ระบบของแบรนด์ที่มี User นี้ (ส่งไปแค่ชื่อ User ไม่ส่ง PIN)
  function findBrand(un) {
    var list = brands();
    if (!list.length) return Promise.resolve(S.url || '');          // แบบเก่า: ใช้ลิงก์ที่ตั้งไว้
    if (list.length === 1) return Promise.resolve(list[0].url);     // มีแบรนด์เดียว ไม่ต้องถาม
    var known = urlMap()[un];
    if (known && list.some(function (b) { return b.url === known; })) return Promise.resolve(known);
    busy(true);
    return Promise.all(list.map(function (b) { return ask(b.url, 'apiAppFind', [un]); })).then(function (rs) {
      busy(false);
      var hits = list.map(function (b, i) { return { b: b, r: rs[i] }; }).filter(function (x) { return x.r && x.r.found; });
      if (!hits.length) {
        if (rs.every(function (r) { return !r; })) throw { code: 'ERR_NETWORK' };
        throw { code: 'ERR_LOGIN_FAILED' };
      }
      if (hits.length === 1) return hits[0].b.url;
      return pickBrand(hits);
    });
  }
  function pickBrand(hits) {     // User ซ้ำกันหลายแบรนด์ (ไม่ควรเกิด) → ให้เลือก
    return new Promise(function (ok, no) {
      var m = document.createElement('div');
      m.className = 'sheet-mask';
      m.innerHTML = '<div class="sheet"><h3 style="margin:0 0 10px">เลือกแบรนด์ที่จะเข้า</h3>' +
        hits.map(function (x, i) { return '<button class="btn block" data-i="' + i + '" style="margin-bottom:8px">' + esc(x.r.salesAppName || x.b.name) + '<div class="muted small">' + esc(x.r.company || x.b.name) + '</div></button>'; }).join('') +
        '<button class="btn block" data-i="-1">ยกเลิก</button></div>';
      document.body.appendChild(m);
      m.onclick = function (e) {
        var t = e.target.closest('[data-i]'); if (!t) return;
        m.remove(); var i = +t.getAttribute('data-i');
        if (i < 0) no({ code: 'ERR_CANCEL' }); else ok(hits[i].b.url);
      };
    });
  }

  // ---------------------------------------------------------------- shell / router
  var VIEWS = {};
  function go(name, params, replace) {
    if (S.view && !replace) S.stack.push(S.view);
    S.view = { name: name, params: params || {} };
    render();
  }
  function back() {
    if (S.view && S.view.onBack && S.view.onBack()) return;     // หน้าที่มีหลายขั้น → ถอยทีละขั้น
    var prev = S.stack.pop();
    if (!prev) prev = { name: 'home', params: {} };
    S.view = prev;
    render();
  }
  function home() { S.stack = []; S.view = { name: 'home', params: {} }; render(); }
  function render() {
    var v = VIEWS[S.view.name], rid = ++RID;
    var main = $('#main');
    main.innerHTML = '';
    window.scrollTo(0, 0);
    var shell = !!v.shell;
    $('#top').classList.toggle('hidden', !shell);
    $('#tabs').classList.toggle('hidden', !shell);
    if (shell) {
      $('#title').textContent = typeof v.title === 'function' ? v.title(S.view.params) : v.title;
    $('#title').classList.toggle('app-name', S.view.name === 'home');   // ชื่อแอปยาว ให้พอดีจอเล็ก
      var tabRoot = S.stack.length === 1 && S.stack[0].name === 'home' && ['customers', 'sell', 'stock', 'bills', 'orders'].indexOf(S.view.name) >= 0 && !(S.view.params || {}).pick;
      $('#back').classList.toggle('hidden', !S.stack.length || tabRoot);
      var u0 = S.boot.user;
      head(null, [u0.FullName, u0.VanName || ''].filter(Boolean).join(' · '));
      $('#who').textContent = u0.Username;
      drawTabs();
    }
    drawNet();
    return Promise.resolve(v.render(main, S.view.params)).catch(function (e) {
      if (rid !== RID) return;                       // ออกจากหน้านั้นไปแล้ว
      main.innerHTML = '<div class="warn">' + esc(errText(e)) + '</div><div style="height:10px"></div><button class="btn block" id="retry">ลองใหม่</button>';
      var b = $('#retry'); if (b) b.onclick = render;
    });
  }
  var IC = {
    home: '<path d="M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    shop: '<path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/>',
    cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.4 11.2a1 1 0 0 0 1 .8h9.7a1 1 0 0 0 1-.8L21 7H6"/>',
    truck: '<path d="M1 5h13v11H1z"/><path d="M14 9h4l4 4v3h-8z"/><circle cx="5.5" cy="18.5" r="2"/><circle cx="17.5" cy="18.5" r="2"/>',
    bill: '<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
    chev: '<path d="M9 18l6-6-6-6"/>', pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>', down: '<path d="M6 9l6 6 6-6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    nav: '<path d="M3 11l18-8-8 18-2-8z"/>',
    repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
    print: '<path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>',
    cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>', qr: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3z"/>',
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>', cam: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    send: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', out: '<path d="M14 4h5v16h-5M10 12H3M6 8l-4 4 4 4"/>'
  };
  function ic(n, sz) { return '<svg width="' + (sz || 22) + '" height="' + (sz || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + '</svg>'; }
  function drawTabs() {
    var tabs = isVan()
      ? [['home', 'home', 'หน้าแรก'], ['customers', 'shop', 'ลูกค้า'], ['sell', 'cart', 'ขาย'], ['stock', 'truck', 'สต็อกรถ'], ['bills', 'bill', 'บิล']]
      : [['home', 'home', 'หน้าแรก'], ['customers', 'shop', 'ลูกค้า'], ['sell', 'cart', 'สั่งขาย'], ['orders', 'bill', 'ออเดอร์']];
    var cur = S.stack.length ? (S.stack[0].name === 'home' && S.stack[1] ? S.stack[1].name : S.view.name) : S.view.name;
    if (cur === 'customer') cur = 'customers';
    if (['bill', 'collect', 'collectList', 'daySales'].indexOf(cur) >= 0) cur = isVan() ? 'bills' : 'orders';
    if (cur === 'loadReq' || cur === 'returnReq') cur = 'stock';
    $('#tabs').innerHTML = '<div class="tabs-in">' + tabs.map(function (t) {
      var isTab = tabs.some(function (x) { return x[0] === S.view.name; });
      var on = isTab ? t[0] === S.view.name : t[0] === cur;
      return '<button type="button" data-tab="' + t[0] + '" class="' + (on ? 'on' : '') + (t[0] === 'sell' ? ' mid' : '') + '">' +
        (t[0] === 'sell' ? '<span class="fab">' + ic(t[1]) + '</span>' : ic(t[1])) + '<span>' + t[2] + '</span></button>';
    }).join('') + '</div>';
    $$('[data-tab]').forEach(function (b) {
      b.onclick = function () { var n = b.getAttribute('data-tab'); S.stack = n === 'home' ? [] : [{ name: 'home', params: {} }]; S.view = { name: n, params: {} }; render(); };
    });
  }
  function modal(html, onReady) {
    var bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal">' + html + '</div>';
    document.body.appendChild(bg);
    var close = function () { bg.remove(); };
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    $$('[data-close]', bg).forEach(function (b) { b.onclick = close; });
    if (onReady) onReady(bg, close);
    return close;
  }
  function confirmBox(title, text, okLabel, noLabel, cls) {
    return new Promise(function (res) {
      modal('<div class="ask"><h3>' + esc(title) + '</h3><div class="askt">' + text + '</div><button class="btn block xl ' + (cls || 'pri') + '" id="cfOk" type="button">' + esc(okLabel || 'ยืนยัน') + '</button>' +
        '<button class="btn block" data-close type="button">' + esc(noLabel || 'ยกเลิก') + '</button></div>',
        function (bg, close) { $('#cfOk', bg).onclick = function () { close(); res(true); }; $$('[data-close]', bg).forEach(function (b) { b.addEventListener('click', function () { res(false); }); }); });
    });
  }

  // ---------------------------------------------------------------- ชิ้นส่วนหน้าจอที่ใช้ซ้ำ
  /** หัวจอ: ชื่อ + บรรทัดเล็ก · tap = แตะหัวจอเพื่อเปลี่ยน */
  function head(t, s, tap) {
    if (t !== null) $('#title').textContent = t;
    $('#sub').textContent = s;
    var tt = $('.tt'); tt.onclick = tap || null; tt.classList.toggle('tap', !!tap);
  }
  function goBtns(root) { $$('[data-go]', root).forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-go')); }; }); }
  function pair(a, b, c, d) { return '<div class="row2"><div><div class="mu">' + a + '</div><div class="big">' + b + '</div></div>' + (c ? '<div class="r"><div class="mu">' + c + '</div><div class="big">' + d + '</div></div>' : '') + '</div>'; }
  function lnRow(a, b, cls) { return '<div class="ln ' + (cls || '') + '"><span>' + a + '</span><b>' + b + '</b></div>'; }
  function doneBox(t, s) { return '<div class="done">' + ic('check', 30) + '<div class="grow"><b>' + t + '</b><div class="amt2">' + s + '</div></div></div>'; }
  function tlHtml(steps) { return '<div class="tl">' + steps.map(function (s) { return '<div class="' + (s[1] ? 'on' : '') + '">' + s[0] + '</div>'; }).join('') + '</div>'; }
  function fchips(list, cur) { return '<div class="chips fch">' + list.map(function (o) { return '<button type="button" class="chipb' + (o[0] === cur ? ' on' : '') + '" data-f="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>'; }
  /** ช่องคีย์จำนวน 1 หน่วย: − n + (คีย์ได้ทุกหน่วย เช่น หีบ และ ถุง) */
  function unBox(id, u, q, sell) {
    var a = sell ? 'data-d="' + esc(id) + '|' + u.f + '|' : 'data-st="' + esc(id) + '|' + esc(u.unit) + '|';
    return '<div class="un"><span class="mu">' + esc(u.unit) + (u.f > 1 ? ' (' + qfmt(u.f) + ')' : '') + '</span><div><button type="button" class="m" ' + a + '-1" aria-label="ลด">−</button>' +
      '<input inputmode="numeric" autocomplete="off" placeholder="0" value="' + (q || '') + '" ' + (sell ? 'data-q' : 'data-u') + '="' + esc(id) + '|' + esc(u.unit) + '"><button type="button" class="p" ' + a + '1" aria-label="เพิ่ม">+</button></div></div>';
  }
  /** แถวสินค้า: ยังไม่เลือก = แตะเพื่อเปิด · เลือกแล้ว = ช่องคีย์จำนวนทุกหน่วย */
  function itemRow(o) {
    var nm = '<div class="grow"><b>' + o.name + '</b><div class="mu im">' + o.meta + '</div></div>';
    if (!o.open) return '<button type="button" class="li" data-p="' + esc(o.id) + '" data-row="' + esc(o.id) + '">' + nm + '<span class="add" aria-hidden="true">+</span></button>';
    return '<div class="itx sel" data-row="' + esc(o.id) + '"><div class="itop">' + nm + (o.sell ? '<b class="lt"></b>' : '') + '<button type="button" class="rm" data-rm="' + esc(o.id) + '" aria-label="ลบ">' + ic('x', 18) + '</button></div>' +
      '<div class="uns">' + o.units.map(function (u) { return unBox(o.id, u, (o.q || {})[u.unit], o.sell); }).join('') + '</div></div>';
  }
  function isPrem(p) { var t = String(p && p.IsPremium).toUpperCase(); return t === 'TRUE' || t === '1' || t === 'Y' || t === 'YES'; }
  function partyOf(id) { return (S.parties || (cacheGet('apiPartyList', ['C', '']) || {}).d || []).filter(function (x) { return x.id === id; })[0] || {}; }
  /** ร้านในสายวิ่งวันนี้ เรียงตามลำดับ ร้านที่เยี่ยมแล้วไปท้าย */
  function orderVisits(l) {
    var pos = posNow(300000);
    return l.map(function (v) { v.d = pos && v.lat ? distKm(pos.lat, pos.lng, +v.lat, +v.lng) : null; return v; }).sort(function (a, b) {
      return (vDone(a) ? 1 : 0) - (vDone(b) ? 1 : 0) || (num(a.seq) || 999) - (num(b.seq) || 999) || (a.d === null ? 1e9 : a.d) - (b.d === null ? 1e9 : b.d); });
  }
  function vDone(v) { return !!(v.visitedAt || v.sold); }
  function nextVisit(skip) {
    var c = cacheGet('apiAppHome', []);
    if (!c || ymd(new Date(c.at)) !== ymd() || !c.d || !c.d.visits) return null;
    return orderVisits(c.d.visits).filter(function (v) { return !vDone(v) && v.id !== skip; })[0] || null;
  }
  function nextCard(v, btn) {
    var pt = partyOf(v.id);
    return '<div class="next"><div class="tag">ร้านถัดไป' + (v.seq ? ' · ลำดับ ' + esc(v.seq) : '') + '</div><div class="nm">' + esc(v.name) + '</div>' +
      '<div class="w">' + [v.d !== null && v.d !== undefined ? 'ห่าง ' + distText(v.d) : esc(v.place || v.id), pt.unpaid > 0 ? 'ค้างชำระ ' + money(pt.unpaid) : pt.id ? 'ไม่มียอดค้าง' : ''].filter(Boolean).join(' · ') + '</div>' + btn +
      '<div class="tw">' + (v.lat ? '<a class="btn gh" target="_blank" rel="noopener" href="' + esc(mapsUrl(v.lat, v.lng)) + '">' + ic('nav', 18) + ' นำทาง</a>' : '') + (pt.phone ? '<a class="btn gh" href="' + esc(telUrl(pt.phone)) + '">' + ic('phone', 18) + ' โทร</a>' : '') + '</div></div>';
  }

  // ---------------------------------------------------------------- data loaders
  function setCatalog(c) {
    S.cat = c.products || [];
    S.promo = c.promo || null; S.priceRule = c.priceRule || ''; S.catDay = today(); S.catAt = Date.now();
    S.mainQty = !isVan() && c.stock && c.stock.warehouseId ? c.stock.qty || {} : null;            // เครดิต/พรีเซลล์: ของในคลังหลัก
    S.catMap = {};
    S.cat.forEach(function (p) {
      p.units = (p.units || []).slice().sort(function (a, b) { return num(b.Factor) - num(a.Factor); });
      S.catMap[p.ProductCode] = p;
    });
    return S.cat;
  }
  function newCatalog(old) {                       // ถามราคา/โปรใหม่เบื้องหลัง · เปลี่ยน → วาดหน้าขายใหม่
    var rid = RID, was = JSON.stringify(old), d0 = today();
    return post('apiProductCatalog', [d0]).then(function (c) { if (d0 !== today()) return; var ch = JSON.stringify(c) !== was; setCatalog(JSON.parse(JSON.stringify(c))); if (ch) redraw(rid); },
      function (e) { if (e && e.code === 'ERR_NETWORK') netDown(); });
  }
  function loadCatalog(force, silent) {
    if (!force && S.cat && S.catDay === today() && Date.now() - S.catAt < 9e5) return Promise.resolve(S.cat);
    var c = force ? null : usable('apiProductCatalog', [today()], true);
    if (c) {
      if (Date.now() - c.at > 20000) newCatalog(c.d);
      return Promise.resolve(setCatalog(c.d));
    }
    return call('apiProductCatalog', [today()], silent).then(setCatalog);
  }
  function loadParties(force, silent) {
    if (S.parties && !force) return Promise.resolve(S.parties);
    var raw = ['C', ''], c = force ? null : usable('apiPartyList', raw, true);
    if (c) {
      if (Date.now() - c.at > 20000 || c.at < num(LS.get('wat'))) {
        var rid = RID, was = JSON.stringify(c.d);
        post('apiPartyList', raw).then(function (l) { S.parties = l || []; if (JSON.stringify(l) !== was) redraw(rid); }, function (e) { if (e && e.code === 'ERR_NETWORK') netDown(); });
      }
      S.parties = c.d || [];
      return Promise.resolve(S.parties);
    }
    return call('apiPartyList', raw, silent).then(function (l) { S.parties = l || []; return S.parties; });
  }
  function loadLookups(silent) {
    if (S.lookups) return Promise.resolve(S.lookups);
    return call('apiLookups', [], silent === true).then(function (l) { S.lookups = l; return l; });
  }
  function loadGeo(silent) {                       // จังหวัด/อำเภอ/ตำบล แทบไม่เปลี่ยน → ใช้ของในเครื่องได้ 7 วัน
    if (S.geo) return Promise.resolve(S.geo);
    var c = cacheGet('apiGeo', []);
    if (c && Date.now() - c.at < 7 * 864e5 && c.at <= Date.now() + 60000) { S.geo = c.d; return Promise.resolve(S.geo); }
    return call('apiGeo', [], silent === true).then(function (g) { S.geo = g; return g; });
  }
  function docsQ(f) { return fastRead('apiDocList', [Object.assign({ page: 1, pageSize: 500 }, f)]).then(function (p) { return p.items || []; }); }
  function docs(f) { return api('apiDocList', Object.assign({ page: 1, pageSize: 500 }, f)).then(function (p) { return p.items || []; }); }

  // ---------------------------------------------------------------- unit helpers (ลัง / กล่อง / ชิ้น)
  function unitsOf(code) {
    var p = S.catMap[code];
    if (!p) return [];
    var u = (p.units && p.units.length ? p.units : [{ Unit: p.CaseUnit, Factor: p.CaseQty }, { Unit: p.BaseUnit, Factor: 1 }]);
    return u.map(function (x) { return { unit: x.Unit, f: num(x.Factor) || 1 }; }).sort(function (a, b) { return b.f - a.f; });
  }
  /** แยกจำนวนหน่วยฐานเป็นหน่วยใหญ่→เล็ก (ดีดเป็นลัง/กล่องอัตโนมัติ) */
  function splitBase(code, base) {
    var out = [];
    unitsOf(code).forEach(function (u) {
      var q = Math.floor(base / u.f + 1e-9);
      if (q > 0) { out.push({ unit: u.unit, qty: q }); base -= q * u.f; }
    });
    return out;
  }
  function baseOf(code, unit, qty) {
    var u = unitsOf(code).filter(function (x) { return x.unit === unit; })[0];
    return num(qty) * (u ? u.f : 1);
  }
  function qtyText(code, base) {
    var parts = splitBase(code, base);
    return parts.length ? parts.map(function (p) { return p.qty + ' ' + p.unit; }).join(' + ') : '0';
  }

  // ================================================================= VIEWS
  // ---------------------------------------------------------------- แบรนด์ (ชื่อ/โลโก้/สี มาจากหน้าตั้งค่าของ DMS)
  function brand() { try { return JSON.parse(LS.get('brand') || '{}'); } catch (e) { return {}; } }
  function shade(hex, k) {   // k<0 เข้มขึ้น, k>0 อ่อนลง
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    var f = function (c) { return Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k); };
    return '#' + [f(r), f(g), f(b)].map(function (c) { return (c < 16 ? '0' : '') + c.toString(16); }).join('');
  }
  function applyBrand() {
    var b = brand(), c = /^#[0-9A-Fa-f]{6}$/.test(b.color || '') ? b.color : '#1D4ED8';
    var st = document.documentElement.style;
    st.setProperty('--brown', c); st.setProperty('--dark', shade(c, -0.34)); st.setProperty('--soft', shade(c, 0.86));
    var m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', shade(c, -0.34));
    document.title = b.salesAppName || 'INCA LOGISTIC SALES';
  }
  function logoHtml() {
    var b = brand();
    var bg = '<div class="login-bg"></div>';
    if (b.url) return bg + '<img class="logo" style="object-fit:contain;background:#fff;padding:6px" src="' + esc(b.url) + '" alt="">';
    return bg + '<img class="logo mark" src="icons/icon-192.png" alt="">';   // ไอคอน INCA Go
  }
  function taglineHtml() { var t = brand().tagline; return t ? '<div class="tagline">' + esc(t) + '</div>' : ''; }
  function loadBrand() {
    return call('apiLogo', [], true).then(function (b) {
      LS.set('brand', JSON.stringify({ url: b.url && b.url.length < 300000 ? b.url : '', salesAppName: b.salesAppName, company: b.company, color: b.color, tagline: b.tagline || '' }));
      applyBrand();
    }).catch(function () { });
  }

  // ---------------------------------------------------------------- setup
  VIEWS.setup = {
    render: function (el) {
      el.innerHTML = '<div class="login">' + logoHtml() + '<h2 style="margin:0 0 2px">' + esc(brand().salesAppName || 'INCA LOGISTIC SALES') + '</h2>' + taglineHtml() + '<h3 style="margin:6px 0 0">ตั้งค่าการเชื่อมต่อ</h3>' +
        '<p class="muted small">วางลิงก์ Web App ของระบบ DMS (ลงท้ายด้วย /exec)<br>ขอลิงก์ได้จาก System Support</p>' +
        '<label class="f" style="text-align:left"><span>ลิงก์ DMS</span><input class="input" id="u" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(S.url) + '"></label>' +
        '<button class="btn pri block" id="ok" type="button">เชื่อมต่อ</button></div>';
      $('#ok').onclick = function () {
        var u = $('#u').value.trim();
        if (!/^https:\/\/.+/.test(u)) { toast('ลิงก์ไม่ถูกต้อง', true); return; }
        S.url = u;
        api('apiPing').then(function (r) {
          LS.set('url', u);
          toast('เชื่อมต่อ DMS ได้แล้ว (เวอร์ชัน ' + r.version + ')');
          loadBrand().then(function () { S.view = { name: 'login', params: {} }; render(); });
        }).catch(fail);
      };
    }
  };

  // ---------------------------------------------------------------- login (User + PIN)
  /** จำ User ที่เข้าระบบสำเร็จล่าสุดของเครื่องนี้ ครั้งต่อไปใส่แค่ PIN (ไม่จำ PIN) */
  function remember(un, bt) { LS.set('username', un); LS.set('username.name', (bt && bt.user && bt.user.FullName) || ''); }
  VIEWS.login = {
    render: function (el) {
      var user = LS.get('username') || '', pin = '';
      el.innerHTML = '<div class="login">' + logoHtml() + '<h2 style="margin:0 0 4px">' + esc(brand().salesAppName || 'INCA LOGISTIC SALES') + '</h2>' + taglineHtml() +
        '<div class="muted small" style="margin-bottom:14px">' + esc(brand().company || '') + (brand().company ? ' · ' : '') + 'เข้าระบบด้วย User และ PIN</div>' +
        (user ? '<div class="lastu" id="lastu"><div><b>' + esc(user) + '</b>' + (LS.get('username.name') ? '<span>' + esc(LS.get('username.name')) + '</span>' : '') + '</div><button type="button" id="chg">เปลี่ยน User</button></div>' : '') +
        '<input class="input c" id="un" placeholder="User เช่น V01, PS01" autocapitalize="characters" autocomplete="username"' + (user ? ' style="display:none"' : '') + ' value="' + esc(user) + '">' +
        '<div class="dots">' + [0, 1, 2, 3, 4, 5].map(function () { return '<span></span>'; }).join('') + '</div>' +
        '<div class="pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return '<button type="button" data-k="' + n + '">' + n + '</button>'; }).join('') +
        (brands().length ? '<span></span>' : '<button type="button" class="x" data-k="set">ตั้งค่า</button>') + '<button type="button" data-k="0">0</button><button type="button" class="x" data-k="del">ลบ</button></div>' +
        '<p class="muted small" style="margin-top:16px">ลืม PIN? ติดต่อแอดมินเพื่อรีเซ็ต</p></div>';
      if ($('#chg')) $('#chg').onclick = function () { pin = ''; dots(); $('#lastu').remove(); var i = $('#un'); i.style.display = ''; i.value = ''; i.focus(); };
      var dots = function () { $$('.dots span').forEach(function (d, i) { d.classList.toggle('on', i < pin.length); }); };
      var submit = function () {
        var un = $('#un').value.trim().toUpperCase();
        if (!un) { toast('กรุณากรอก User', true); pin = ''; dots(); return; }
        findBrand(un).then(function (url) {
          if (!url) throw { code: 'ERR_NETWORK' };
          if (url !== S.url) { S.url = url; LS.set('url', url); }
          return api('apiLogin', un, pin, 'APP');
        }).then(function (r) {
          remember(un, r.boot);
          var mp = urlMap(); mp[un] = S.url; LS.set('urlmap', JSON.stringify(mp));
          loadBrand();
          S.token = r.token; S.boot = r.boot;
          LS.set('token', r.token);
          if (r.boot.user.MustChangePwd) { S.view = { name: 'changePin', params: { forced: true } }; render(); return; }
          saveOffAuth(un, pin, r.token, r.boot);
          start();
        }).catch(function (e) {
          var p0 = pin; pin = ''; dots();
          if (!e || e.code === 'ERR_CANCEL') return;
          if (e.code !== 'ERR_NETWORK') { fail(e); return; }
          var had = !!jget('offauth.' + un, null);
          offlineLogin(un, p0).then(function (a) {
            if (!a) { toast(had ? 'ไม่มีสัญญาณ และ PIN ไม่ตรงกับที่เคยเข้าในเครื่องนี้' : 'ไม่มีสัญญาณ — ต้องเข้าระบบแบบมีสัญญาณในเครื่องนี้ก่อนอย่างน้อย 1 ครั้ง', true); return; }
            S.url = a.url; S.token = a.token; S.boot = a.boot; S.offline = true; remember(un, a.boot);
            toast('ไม่มีสัญญาณ — เข้าแบบออฟไลน์ ใช้ข้อมูลล่าสุดในเครื่อง');
            start();
          });
        });
      };
      $$('[data-k]').forEach(function (b) {
        b.onclick = function () {
          var k = b.getAttribute('data-k');
          if (k === 'del') pin = pin.slice(0, -1);
          else if (k === 'set') { S.view = { name: 'setup', params: {} }; render(); return; }
          else if (pin.length < 6) pin += k;
          dots();
          if (pin.length === 6) setTimeout(submit, 120);
        };
      });
    }
  };

  // ---------------------------------------------------------------- change PIN
  VIEWS.changePin = {
    shell: false,
    render: function (el, p) {
      el.innerHTML = '<div class="login"><div class="logo">' + ic('lock', 32) + '</div><h2>' + (p.forced ? 'ตั้ง PIN ของคุณ' : 'เปลี่ยน PIN') + '</h2><div class="stk" style="text-align:left;margin-top:14px">' +
        (p.forced ? '<div class="note">เข้าครั้งแรกด้วย PIN ชั่วคราว ต้องตั้ง PIN ใหม่ก่อนใช้งาน</div>' : '') +
        '<label class="f"><span>PIN เดิม</span><input class="input" id="p0" type="password" inputmode="numeric" maxlength="6"></label>' +
        '<label class="f"><span>PIN ใหม่ (ตัวเลข 6 หลัก)</span><input class="input" id="p1" type="password" inputmode="numeric" maxlength="6"></label>' +
        '<label class="f"><span>ยืนยัน PIN ใหม่</span><input class="input" id="p2" type="password" inputmode="numeric" maxlength="6"></label>' +
        '<button class="btn pri block xl" id="ok" type="button">บันทึก PIN</button>' +
        (p.forced ? '' : '<button class="btn block" id="cc" type="button">ยกเลิก</button>') + '</div></div>';
      if ($('#cc')) $('#cc').onclick = back;
      $('#ok').onclick = function () {
        var a = $('#p0').value, b = $('#p1').value, c = $('#p2').value;
        if (!/^\d{6}$/.test(b)) { toast(ERR.ERR_PIN_RULE, true); return; }
        if (b !== c) { toast('PIN ใหม่ทั้งสองช่องไม่ตรงกัน', true); return; }
        api('apiChangePin', a, b).then(function () {
          toast('ตั้ง PIN ใหม่เรียบร้อย');
          return api('apiMe');
        }).then(function (boot) { S.boot = boot; saveOffAuth(boot.user.Username, b, S.token, boot); if (p.forced) start(); else back(); }).catch(fail);
      };
    }
  };

  // ---------------------------------------------------------------- รายการรอส่ง (ออฟไลน์)
  VIEWS.outbox = {
    shell: true, title: 'รายการรอส่ง',
    render: function (el) {
      var l = obShow();
      var w = l.filter(function (x) { return x.st === 'wait'; }).length;
      el.innerHTML = '<div class="stk"><div class="note">' + (S.offline ? '<b>ตอนนี้ไม่มีสัญญาณ</b> · ' : '') + 'ไม่มีสัญญาณก็ขายได้ แอปเก็บไว้และส่งให้เอง ห้ามลบแอปก่อนส่งครบ</div>' +
        (w ? '<button class="btn pri block" id="sendNow" type="button">' + ic('send', 20) + ' ส่งตอนนี้ (' + w + ' รายการ)</button>' : '') +
        (l.map(function (x) {
          var open = x.local && x.local.doc ? 'L:' + x.ref : (x.kind === 'CUST' ? 'C:L:' + x.ref : ''), er = x.st === 'err';
          var t = '<div class="grow"' + (open ? ' data-open="' + esc(open) + '"' : '') + '><b>' + esc(x.label || x.fn) + '</b><div class="mu">บันทึกเมื่อ ' + esc(thDateTime(x.at)) + '</div>' + (er ? '<div class="t-r">ส่งไม่สำเร็จ: ' + esc(x.err) + '</div>' : '') + '</div>';
          return er ? '<div class="card bad stk">' + t + '<div class="tw"><button class="btn" data-retry="' + esc(x.ref) + '" type="button">ลองใหม่</button><button class="btn red" data-del="' + esc(x.ref) + '" type="button">ลบ</button></div></div>'
            : '<div class="li">' + t + '<span class="chip a">รอส่ง</span></div>';
        }).join('') || '<div class="note gn">' + ic('check', 18) + ' ส่งเข้าระบบครบแล้ว ไม่มีรายการค้าง</div>') + '</div>';
      if ($('#sendNow')) $('#sendNow').onclick = function () { toast('กำลังส่ง…'); flush().then(function () { if (S.view.name === 'outbox') render(); }); };
      $$('[data-open]').forEach(function (b) { b.onclick = function () { var o = b.getAttribute('data-open'); if (o.indexOf('C:') === 0) go('customer', { id: o.substring(2) }); else go('bill', { id: o }); }; });
      $$('[data-retry]').forEach(function (b) { b.onclick = function () {
        var ref = b.getAttribute('data-retry'), all = obAll();
        all.forEach(function (x) { if (x.ref === ref || (x.dep === ref && x.st === 'err')) { x.st = 'wait'; x.err = ''; } });
        obSave(all); flush().then(function () { if (S.view.name === 'outbox') render(); });
      }; });
      $$('[data-del]').forEach(function (b) { b.onclick = function () {
        var ref = b.getAttribute('data-del'), it = obFind(ref), o = it && it.local && it.local.doc, pr = o && prnGet('L:' + ref);
        confirmBox(pr ? 'บิลนี้พิมพ์ให้ร้านแล้ว' : 'ลบรายการนี้', (pr ? '<b class="t-r">บิล ' + esc(o.DocNo) + ' อยู่ในมือร้านแล้ว ห้ามลบเอง ให้โทรแจ้งแอดมินก่อน</b><br>' : '') + 'ลบรายการที่ส่งไม่สำเร็จออกจากเครื่อง? <br><span style="color:var(--red)">ข้อมูลรายการนี้ (และรายการที่ต่อจากมัน เช่น รับชำระของบิลนี้) จะหายไป ไม่ถูกส่งเข้าระบบ</span>', pr ? 'แจ้งแอดมินแล้ว ลบ' : 'ลบ', '', pr ? 'red' : '').then(function (y) {
          if (!y) return;
          if (o && !pr) freeNo(o.DocNo);
          obSave(obAll().filter(function (x) { return x.ref !== ref && x.dep !== ref; })); render();
        });
      }; });
    }
  };

  // ---------------------------------------------------------------- home
  VIEWS.home = {
    shell: true, title: function () { return brand().salesAppName || 'INCA LOGISTIC SALES'; },
    render: function (el) {
      var u = S.boot.user, van = isVan();
      var tiles = van
        ? [['loadReq', 'box', 'ขอโหลด'], ['returnReq', 'truck', 'คืนคลัง'], ['returns', 'undo', 'รับคืนร้าน'], ['daySummary', 'check', 'ปิดรถ']]
        : [['customers', 'shop', 'ลูกค้า', 'ร้านที่ดูแล'], ['orders', 'bill', 'ออเดอร์', 'สถานะการอนุมัติ'], ['unpaid', 'cash', 'บิลค้างชำระ', 'ดูรายใบทุกร้าน'], ['newCustomer', 'pin', 'ขอเปิดร้านใหม่', 'รอแอดมินอนุมัติ'], ['returns', 'undo', 'รับคืนจากร้าน', 'ร้านคืนสินค้า'], ['outbox', 'send', 'รายการรอส่ง', obShow().length ? 'ค้าง ' + obShow().length + ' รายการ' : 'ส่งครบแล้ว']];
      var tileH = '<div class="' + (van ? 'k6' : 'k2') + '">' + tiles.map(function (q) { return '<button type="button" class="qk" data-go="' + q[0] + '">' + ic(q[1], van ? 24 : 26) + '<b>' + q[2] + '</b>' + (q[3] ? '<span>' + q[3] + '</span>' : '') + '</button>'; }).join('') + '</div>';
      el.innerHTML = '<div class="stk"><div id="alert" class="stk"></div>' +
        '<div class="row2"><div><div class="mu" id="hBills">' + (van ? 'ขายวันนี้' : 'สั่งขายวันนี้') + '</div><div class="big" id="hToday">฿—</div></div><div class="r"><div class="mu" id="hR1">' + (van ? 'เยี่ยม / ซื้อ' : 'ยอดเดือนนี้') + '</div><div class="big" id="hR2">—</div></div></div>' +
        '<div id="hTarget"></div><div id="hVisit"></div>' + (van ? '<div id="nx"></div>' + tileH + '<div id="visits" class="stk"><div class="mu">กำลังโหลด…</div></div><div id="offplan" class="stk"></div>'
          : '<button type="button" class="btn pri block xb" data-go="sell">' + ic('cart', 28) + ' สั่งขาย</button><div id="nx"></div><div id="wait"></div>' + tileH + '<div id="visits" class="stk"></div>') + '</div>';
      goBtns();
      var rid = RID, now = function (fn) { return usable(fn, []) ? fastRead(fn) : call(fn, [], true); };        // หน้าแรกไม่บังจอ กดเมนูได้เลยระหว่างโหลด
      return Promise.all([now('apiAppHome'), van ? now('apiCollectPending') : Promise.resolve([]), loadParties(false, true).catch(function () { return []; }), van ? now('apiVanDay').catch(function () { return null; }) : null]).then(function (r) {
        if (rid !== RID) return;
        var h = r[0], pend = r[1], vb = vanBlock(r[3]), vd = r[3], m = h.month, must = '', al = [];
        $('#hToday').textContent = '฿' + money0(h.today.total);
        $('#hBills').textContent = (van ? 'ขายวันนี้ · ' : 'สั่งขายวันนี้ · ') + h.today.count + (van ? ' บิล' : ' ใบ');
        $('#hTarget').innerHTML = m.target
          ? '<div class="bar"><i style="width:' + Math.min(m.pct, 100) + '%"></i></div><div class="row2 mu"><span>เป้าเดือนนี้ ' + m.pct + '% · ฿' + money0(m.total) + '</span><span>' + (m.total < m.target ? 'ต้องขายอีกวันละ ฿' + money0(m.perDay) : '<b class="t-g">ถึงเป้าแล้ว</b>') + '</span></div>'
          : '<div class="row2 mu"><span>เดือนนี้ ฿' + money0(m.total) + ' · ' + m.count + (van ? ' บิล' : ' ใบ') + '</span><span>ยังไม่ได้ตั้งเป้า</span></div>';
        var n = h.count, cv = curVisit(), cvSold = cv && (h.visits || []).concat(h.offPlan || [], h.seen || []).some(function (v) { return v.id === cv.cid && v.sold; });
        $('#hVisit').innerHTML = '<div class="row2 mu"><span>เยี่ยมแล้ว <b>' + n.visited + '</b> ร้าน' + ((h.visits || []).length ? ' · สายวิ่ง ' + h.visits.length : '') + '</span><span>ซื้อ <b class="t-g">' + n.bought + '</b> · ไม่ซื้อ <b>' + n.noBuy + '</b></span></div>';
        // กำลังอยู่ที่ร้าน และร้านยังไม่ได้ซื้อ → ขายต่อ หรือออกจากร้าน (นับเยี่ยม ไม่นับซื้อ)
        var hereH = cv && !cvSold ? '<div class="next"><div class="tag">กำลังเยี่ยม · เช็คอิน ' + esc(String(cv.at).substring(11, 16)) + ' น.</div><div class="nm">' + esc(cv.name) + '</div><button type="button" class="btn inv" id="cvSell">' + ic('cart', 22) + (van ? ' ขายร้านนี้' : ' สั่งขายร้านนี้') + '</button><button type="button" class="btn gh" id="cvOut">ร้านไม่ซื้อ · เช็คเอาท์</button></div>' : '';
        var bindHere = function () {
          if ($('#cvSell')) $('#cvSell').onclick = function () { go('sell', { party: cv.cid }); };
          if ($('#cvOut')) $('#cvOut').onclick = function () { visitOut(); toast('เช็คเอาท์แล้ว นับเป็นร้านเยี่ยม'); render(); };
        };
        var shopRow = function (v) {
          return '<button type="button" class="li" data-c="' + esc(v.id) + '">' + (v.seq ? '<span class="no">' + esc(v.seq) + '</span>' : '') + '<div class="grow"><b>' + esc(v.name) + '</b><div class="mu">' + (v.d !== null && v.d !== undefined ? distText(v.d) : esc(v.place || v.id)) + (v.visitedAt ? ' · เยี่ยม ' + esc(v.visitedAt) : '') + '</div></div>' +
            (v.offPlan ? '<span class="chip a">นอกแผน</span>' : '') + (v.sold ? '<span class="chip g">ซื้อ</span>' : v.visitedAt ? '<span class="chip">ไม่ซื้อ</span>' : '') + '<span class="chev">' + ic('chev', 18) + '</span></button>';
        };
        var bindShops = function () { $$('[data-c]', $('#main')).forEach(function (b) { b.onclick = function () { go('customer', { id: b.getAttribute('data-c') }); }; }); };
        if (!van) {
          $('#nx').innerHTML = hereH; bindHere();
          $('#visits').innerHTML = (h.seen || []).length ? '<div class="sec">ร้านวันนี้ <span class="mu">' + h.seen.length + ' ร้าน</span></div>' + h.seen.map(shopRow).join('') : ''; bindShops();
          $('#hR1').textContent = m.target ? 'เป้าเดือน' : 'ยอดเดือนนี้'; $('#hR2').textContent = m.target ? m.pct + '%' : '฿' + money0(m.total);
          $('#wait').innerHTML = h.pendingOrders ? '<div class="note">มีใบสั่งขาย ' + h.pendingOrders + ' ใบรอแอดมินอนุมัติ</div>' : '';
          return;
        }
        // เรื่องที่ต้องทำก่อนขายต่อ
        var mustH = function (t, d, id, b, i) { return '<div class="must"><div class="tag">ต้องทำก่อนขายต่อ</div><div class="nm">' + t + '</div><div>' + d + '</div><button type="button" class="btn inv" id="' + id + '">' + ic(i, 22) + ' ' + b + '</button></div>'; };
        if (pend.length) must = mustH('รับชำระ ' + pend.length + ' บิล', esc(pend[0].PartyName) + ' · ฿' + money(pend[0].NetTotal) + (pend.length > 1 ? ' และอีก ' + (pend.length - 1) + ' บิล' : ''), 'goCol', 'ไปรับชำระ', 'cash');
        else if (vb && vb.kind === 'need') must = mustH('ปิดรถของวันก่อน', esc(vb.text), 'goCl', 'ไปปิดรถ', 'check');
        var rowA = function (t, d, g, b) { return '<div class="li"><div class="grow"><b>' + t + '</b><div class="mu">' + d + '</div></div><button type="button" class="btn sm" data-go="' + g + '">' + b + '</button></div>'; };
        if (vd && vd.returned) al.push(rowA('บัญชีส่งใบปิดรถกลับมา', 'วันที่ ' + thDate(vd.returned.date) + ' ให้นับใหม่: ' + esc(vd.returned.reason), 'daySummary', 'ดู'));
        else if (vb && (vb.kind !== 'need' || pend.length)) al.push(rowA(vb.kind === 'need' ? 'ยังไม่ได้ปิดรถวันก่อน' : 'ปิดรถของวันนี้แล้ว', vb.kind === 'need' ? 'ต้องปิดก่อนจึงขายได้' : 'วันนี้ขายต่อไม่ได้', 'daySummary', vb.kind === 'need' ? 'ปิดรถ' : 'ดู'));
        if (obShow().length) al.push(rowA('มี ' + obShow().length + ' รายการรอส่ง', 'จะส่งเองเมื่อมีสัญญาณ', 'outbox', 'ดู'));
        $('#alert').innerHTML = must + al.join('');
        if ($('#goCol')) $('#goCol').onclick = function () { if (pend.length === 1) go('collect', { invId: pend[0].DocId }); else go('collectList'); };
        if ($('#goCl')) $('#goCl').onclick = function () { go('daySummary'); };
        // สายวิ่งวันนี้
        S.plan = { day: today(), ids: (h.visits || []).map(function (v) { return v.id; }) };
        var vs = orderVisits(h.visits || []), todo = vs.filter(function (v) { return !vDone(v); }), done = vs.filter(vDone), stop = must || (vb && vb.kind === 'closed');
        $('#hR2').textContent = n.visited + ' / ' + n.bought;
        var row = shopRow;
        var here = !stop && hereH, first = !stop && !here && todo[0];
        $('#nx').innerHTML = here ? here : first ? nextCard(first, '<button type="button" class="btn inv" id="nxSell">' + ic('cart', 22) + ' ขายร้านนี้</button>')
          : stop ? '' : '<div class="next"><div class="tag">' + (vs.length ? 'เยี่ยมครบทุกร้านในสายวิ่งแล้ว' : 'วันนี้ไม่มีร้านในสายวิ่ง') + '</div><button type="button" class="btn inv" id="nxPick">' + ic('cart', 22) + ' เลือกร้านแล้วขาย</button></div>';
        if ($('#nxSell')) { $('#nxSell').onclick = function () { go('sell', { party: first.id }); }; $('#nx .nm').onclick = function () { go('customer', { id: first.id }); }; }
        bindHere();
        if ($('#nxPick')) $('#nxPick').onclick = function () { go('sell'); };
        var rest = first ? todo.slice(1) : todo;
        $('#visits').innerHTML = (rest.length ? '<div class="sec">ร้านต่อไป <span class="mu">' + rest.length + ' ร้าน</span></div>' + rest.map(row).join('') : '') +
          (done.length ? '<details class="more"><summary>เยี่ยมแล้ว ' + done.length + ' ร้าน</summary><div class="stk" style="margin-top:8px">' + done.map(row).join('') + '</div></details>' : '');
        var off = orderVisits(h.offPlan || []);
        $('#offplan').innerHTML = off.length ? '<div class="sec">เยี่ยมนอกแผนวันนี้ <span class="mu">' + off.length + ' ร้าน</span></div>' + off.map(row).join('') : '';
        goBtns($('#alert')); bindShops();
      });
    }
  };
  function distKm(a1, o1, a2, o2) {
    var R = 6371, r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var x = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }

  // ---------------------------------------------------------------- more menu
  VIEWS.more = {
    shell: true, title: 'เมนู',
    render: function (el) {
      var n = obShow().length;
      var items = isVan()
        ? [['loadReq', 'box', 'ขอโหลดสินค้าขึ้นรถ'], ['returnReq', 'truck', 'ขอคืนสินค้าจากรถเข้าคลัง'], ['returns', 'undo', 'รับคืนสินค้าจากร้าน'], ['daySummary', 'check', 'ปิดรถวันนี้'], ['daySales', 'chart', 'สรุปยอดขายวันนี้'], ['collectList', 'cash', 'รับชำระเงิน'], ['newCustomer', 'shop', 'เปิดร้านค้าใหม่'], ['outbox', 'send', 'รายการรอส่ง']]
        : [['newCustomer', 'shop', 'เปิดร้านค้าใหม่'], ['unpaid', 'cash', 'บิลค้างชำระ'], ['returns', 'undo', 'รับคืนสินค้าจากร้าน'], ['outbox', 'send', 'รายการรอส่ง']];
      var mi = function (at, i, t, x, c) { return '<button type="button" class="' + (c || '') + '" ' + at + '>' + ic(i, 22) + '<b>' + t + '</b>' + (x || '') + '</button>'; };
      el.innerHTML = '<div class="stk"><div class="mn">' + items.map(function (i) { return mi('data-go="' + i[0] + '"', i[1], i[2], i[0] === 'outbox' && n ? '<span class="chip a">' + n + '</span>' : ''); }).join('') + '</div>' +
        '<div class="mn">' + mi('data-go="changePin"', 'lock', 'เปลี่ยน PIN') + mi('id="refresh"', 'repeat', 'โหลดข้อมูลสินค้า/ลูกค้าใหม่') + (isVan() ? mi('id="tprn"', 'print', 'ทดสอบเครื่องพิมพ์') : '') + mi('id="out"', 'out', 'ออกจากระบบ', '', 'rd') + '</div></div>';
      goBtns(el);
      $('#refresh').onclick = function () { Promise.all([loadCatalog(true), loadParties(true)]).then(function () { toast('อัปเดตข้อมูลแล้ว'); }).catch(fail); };
      if ($('#tprn')) $('#tprn').onclick = function () {
        printHtml(slipHtml('ทดสอบเครื่องพิมพ์ — ไม่ใช่เอกสารขาย', ['รายการ', 'จำนวน', 'เงิน'], [['สระและวรรณยุกต์: น้ำปลา กุ้ง ปี่ ผู้ซื้อ ที่นี่', '1 หีบ', money(1234.5)],
          ['ตัวเลขชิดขวาต้องไม่ขาด', '12 ชิ้น', money(99999.99)], ['<b>รวมทั้งสิ้น</b>', '', '<b>' + money(101234.49) + '</b>']]), 'printer_test');
      };
      $('#out').onclick = function () { confirmBox('ออกจากระบบ', 'ต้องการออกจากระบบใช่ไหม', 'ออกจากระบบ').then(function (y) { if (y) logout(); }); };
    }
  };

  // ---------------------------------------------------------------- customers
  VIEWS.customers = {
    shell: true, title: 'ลูกค้า',
    render: function (el, p) {
      el.innerHTML = '<div class="sticky"><div class="row" style="gap:8px"><div class="sbox grow">' + ic('search', 18) + '<input class="input" id="q" placeholder="ชื่อร้าน / รหัส / เบอร์"></div>' +
        (p.pick ? '' : '<button class="btn pri" id="nc" type="button">+ ร้านใหม่</button>') + '</div></div>' +
        '<div class="stk"><div id="pend" class="stk"></div><div class="sec" id="cnt"></div><div class="stk" id="l"></div></div>';
      if ($('#nc')) $('#nc').onclick = function () { go('newCustomer'); };
      var orders = {};
      var draw = function () {
        var q = $('#q').value.trim().toLowerCase();
        var l = S.parties.filter(function (c) { return !q || (c.id + ' ' + c.name + ' ' + (c.altName || '') + ' ' + (c.phone || '')).toLowerCase().indexOf(q) >= 0; });
        $('#cnt').textContent = (p.pick ? 'เลือกร้านค้า · ' : 'ร้านที่ดูแล ') + l.length + ' ร้าน';
        $('#l').innerHTML = l.slice(0, 200).map(function (c) {
          return '<button type="button" class="li" data-c="' + esc(c.id) + '"><div class="grow"><b>' + esc(c.name) + '</b>' +
            '<div class="mu">' + esc(c.id) + (c.subdistrict || c.district ? ' · ' + esc([c.subdistrict, c.district].filter(Boolean).join(' ')) : '') + (orders[c.id] ? ' · ' + orders[c.id] + ' ออเดอร์' : '') + '</div></div>' +
            (c.blocked ? '<span class="chip r">ระงับการขาย</span>' : c.unpaid > 0 ? '<span class="chip r">ค้าง ' + money(c.unpaid) + '</span>' : '<span class="chip g">ไม่มียอดค้าง</span>') + '<span class="chev">' + ic('chev', 18) + '</span></button>';
        }).join('') || '<div class="empty-note">ไม่พบลูกค้า</div>';
        $$('[data-c]').forEach(function (b) {
          b.onclick = function () {
            var id = b.getAttribute('data-c');
            if (p.pick) { S.stack.pop(); S.view = { name: 'sell', params: { party: id } }; render(); } else go('customer', { id: id });
          };
        });
      };
      $('#q').oninput = debounce(draw, 150);
      if (!p.pick) call('apiCustomerList', [{ status: 'PENDING', pageSize: 50 }], true).then(function (pg) {
        var l = (pg.items || []).filter(function (c) { return c.CreatedBy === S.boot.user.UserId; });
        if (!l.length || !$('#pend')) return;
        $('#pend').innerHTML = '<div class="sec">ร้านที่ขอเปิด · รออนุมัติ ' + l.length + ' ร้าน</div>' + l.map(function (c) {
          return '<button type="button" class="li" data-pc="' + esc(c.CustomerId) + '"><div class="grow"><b>' + esc(c.Name) + '</b><div class="mu">ยังไม่มีรหัสร้าน' +
            (c.Subdistrict ? ' · ' + esc(c.Subdistrict) : '') + '</div></div><span class="chip a">' + (c.Status === 'QUEUED' ? 'รอส่ง' : 'รออนุมัติ') + '</span></button>';
        }).join('');
        $$('[data-pc]').forEach(function (b) { b.onclick = function () { go('customer', { id: b.getAttribute('data-pc') }); }; });
      }).catch(function () { });
      return loadParties().then(function () {
        draw();
        if (!isVan()) return docsQ({ docType: 'SO', dateFrom: monthStart(), dateTo: today() }).then(function (l) {
          l.forEach(function (d) { if (d.Status !== 'CANCELLED') orders[d.PartyId] = (orders[d.PartyId] || 0) + 1; });
          draw();
        });
      });
    }
  };

  /** รหัสร้านในสายวิ่งวันนี้ (null = ยังไม่รู้) */
  function todayPlan() {
    if (S.plan && S.plan.day === today()) return S.plan.ids;
    var c = cacheGet('apiAppHome', []);
    if (c && c.d && c.d.visits && new Date(c.at).toDateString() === new Date().toDateString()) return c.d.visits.map(function (v) { return v.id; });
    return null;
  }
  function mapsUrl(lat, lng) { return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(lat + ',' + lng); }
  function telUrl(ph) { return 'tel:' + String(ph || '').replace(/[^0-9+]/g, ''); }
  function distText(km) { return km === null || km === undefined ? '' : (km < 1 ? Math.round(km * 1000) + ' ม.' : km.toFixed(1) + ' กม.'); }
  VIEWS.customer = {
    shell: true, title: 'ข้อมูลร้าน',
    render: function (el, p) {
      return fastRead('apiCustomerGet', [p.id]).then(function (c) {
        var place = [c.Subdistrict && 'ต.' + c.Subdistrict, c.District && 'อ.' + c.District].filter(Boolean).join(' ');
        var addr = [c.Address, place, c.Province && 'จ.' + c.Province].filter(Boolean).join(' ');
        var pos = posNow(300000), d = pos && c.Lat ? distKm(pos.lat, pos.lng, +c.Lat, +c.Lng) : null;
        el.innerHTML = '<div class="stk"><div class="card stk"><div class="nm">' + esc(c.Name) + '</div>' +
          '<div class="mu">' + (c.Status === 'QUEUED' || c.Status === 'PENDING' ? 'ยังไม่มีรหัสร้าน' : esc(c.CustomerId)) + (d !== null ? ' · ห่าง ' + distText(d) : '') + '</div><div>' + esc(addr || '-') + '</div>' +
          '<div class="chips">' + (c.Status === 'PENDING' ? '<span class="chip a">รออนุมัติ</span>' : c.Status === 'QUEUED' ? '<span class="chip a">รอส่ง</span>' : c.Unpaid > 0 ? '<span class="chip r">ค้างชำระ ฿' + money(c.Unpaid) + '</span>' : '<span class="chip g">ไม่มียอดค้าง</span>') +
          '<span class="chip">' + (c.PaymentType === 'CREDIT' ? 'เครดิต ' + esc(c.CreditDays || 0) + ' วัน' : 'เงินสด') + '</span></div>' +
          '<div class="tw">' + (c.Phone ? '<a class="btn" href="' + esc(telUrl(c.Phone)) + '">' + ic('phone', 18) + ' โทร</a>' : '<span class="btn" aria-disabled="true">ไม่มีเบอร์</span>') +
          (c.Lat ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(mapsUrl(c.Lat, c.Lng)) + '">' + ic('nav', 18) + ' นำทาง</a>' : '<span class="btn" aria-disabled="true">ยังไม่มีพิกัด</span>') + '</div></div>' +
          '<div id="visitBox"></div>' +
          (c.Status === 'QUEUED' ? '<div class="note">คำขอเปิดร้านนี้บันทึกไว้ในเครื่อง ยังไม่ได้ส่ง ระบบจะส่งให้แอดมินเองเมื่อมีสัญญาณ</div>' :
           c.Status === 'PENDING' ? '<div class="note">ร้านนี้รอแอดมินอนุมัติ อนุมัติแล้วจะได้รหัสร้านจริงและเริ่มขายได้</div>' :
          '<button class="btn pri block xl" id="sell" type="button">' + ic('cart', 22) + (isVan() ? ' ขายร้านนี้' : ' สั่งขายร้านนี้') + '</button>' +
          '<div class="tw"><button class="btn s2" id="rep" type="button">' + ic('repeat', 18) + ' สั่งเหมือนครั้งก่อน</button><button class="btn s2" id="srt" type="button">' + ic('undo', 18) + ' รับคืนสินค้า</button></div>' +
          (c.Unpaid > 0 ? '<div class="sec">บิลค้างชำระ</div><div id="up" class="stk mu">กำลังโหลด…</div>' : '')) +
          '<div class="sec">' + (isVan() ? 'บิลวันนี้' : 'ออเดอร์เดือนนี้') + '</div><div id="h" class="stk mu">กำลังโหลด…</div>' +
          '<details class="card more"><summary>ตัวเลือกเพิ่มเติม · บันทึกพิกัดร้าน</summary><div class="mu" style="margin:8px 0">พิกัดร้าน: ' + (c.Lat ? esc(c.Lat + ', ' + c.Lng) : 'ยังไม่มี') +
          '<br>ใช้ปุ่มนี้เฉพาะตอนยืนอยู่หน้าร้านเท่านั้น</div><button class="btn block" id="gps" type="button">' + ic('pin', 18) + ' บันทึกพิกัดร้านจากตำแหน่งตอนนี้</button></details></div>';
        var plan = todayPlan(), offPlan = isVan() && plan && plan.indexOf(c.CustomerId) < 0;
        var drawVisit = function () {
          var v = curVisit(), here = v && v.cid === c.CustomerId;
          $('#visitBox').innerHTML = here
            ? '<div class="card visit on"><div class="between"><div><div class="b t-g">กำลังเยี่ยมร้านนี้</div><div class="muted small">เช็คอิน ' + esc(String(v.at).substring(11, 16)) + ' น. · ' + visitMin(v) + ' นาที</div></div>' +
              '<button class="btn" id="vOut" type="button">เช็คเอาท์</button></div></div>'
            : '<div class="card visit"><div class="between"><div><div class="b">เยี่ยมร้าน' + (offPlan ? ' <span class="chip a">นอกแผนวันนี้</span>' : '') + '</div><div class="muted small">' + (v ? 'ตอนนี้อยู่ที่ ' + esc(v.name) + ' (จะเช็คเอาท์ให้อัตโนมัติ)' : (offPlan ? 'ร้านนี้ไม่อยู่ในสายวิ่งวันนี้ — เช็คอินได้ ระบบบันทึกเป็นเยี่ยมนอกแผน' : 'กดเช็คอินเมื่อถึงร้าน')) + '</div></div>' +
              '<button class="btn grn" id="vIn" type="button">' + ic('check', 18) + ' เช็คอิน</button></div></div>';
          if ($('#vIn')) $('#vIn').onclick = function () { checkIn({ id: c.CustomerId, name: c.Name, lat: c.Lat, lng: c.Lng }).then(function () { if ($('#visitBox')) drawVisit(); }).catch(failX); };
          if ($('#vOut')) $('#vOut').onclick = function () { visitOut(); toast('เช็คเอาท์แล้ว'); drawVisit(); };
        };
        drawVisit();
        if (c.Status === 'PENDING' || c.Status === 'QUEUED') { $('#visitBox').innerHTML = ''; if (c.Status === 'QUEUED') $('#h').innerHTML = '-'; }
        if ($('#sell')) $('#sell').onclick = function () { go('sell', { party: c.CustomerId }); };
        if ($('#srt')) $('#srt').onclick = function () { go('shopReturn', { party: c.CustomerId, name: c.Name }); };
        if ($('#up')) fastRead('apiMyUnpaid', [c.CustomerId]).then(function (u) {
          if (!$('#up')) return;
          $('#up').className = 'stk'; $('#up').innerHTML = u.bills.map(unpaidRow).join('') + (u.credit ? '<div class="small muted">มีใบลดหนี้รอหัก ' + money(u.credit) + ' บาท</div>' : '') || '<span class="small muted">ไม่มีบิลค้าง</span>'; bindDocRows();
        }).catch(function (e) { if ($('#up')) $('#up').textContent = errText(e); });
        if ($('#rep')) $('#rep').onclick = function () { go('sell', { party: c.CustomerId, repeat: true }); };
        $('#gps').onclick = function () {
          getGps().then(function (g) {
            var dd = c.Lat ? distKm(+g.lat, +g.lng, +c.Lat, +c.Lng) : null;
            return confirmBox('บันทึกพิกัดร้าน', 'บันทึกพิกัดร้าน <b>' + esc(c.Name) + '</b> เป็น ' + esc(g.lat + ', ' + g.lng) + ' (แม่นยำ ±' + g.acc + ' ม.)?' +
              (dd !== null ? '<br>ห่างจากพิกัดเดิม <b>' + distText(dd) + '</b>' : '') + '<br><span style="color:var(--red)">ต้องยืนอยู่หน้าร้านเท่านั้น</span>', 'บันทึก')
              .then(function (y) { if (y) return send('apiCustomerSetGps', [c.CustomerId, g.lat, g.lng], { kind: 'GPS', label: 'พิกัดร้าน ' + c.Name }).then(function (r) { toast(r.queued ? 'บันทึกพิกัดไว้ในเครื่อง จะส่งเมื่อมีสัญญาณ' : 'บันทึกพิกัดแล้ว'); }); });
          }).catch(failX);
        };
        if (c.Status === 'QUEUED') { var mo = $('details.more'); if (mo) mo.remove(); return; }
        return docsQ({ partyId: c.CustomerId, docType: isVan() ? 'INV' : 'SO', dateFrom: isVan() ? today() : monthStart(), dateTo: today() }).then(function (l) {
          $('#h').innerHTML = l.length ? l.slice(0, 20).map(docRow).join('') : 'ยังไม่มีรายการ';
          bindDocRows();
        });
      });
    }
  };

  // ---------------------------------------------------------------- new customer
  function taxIdOk(t) {
    if (!/^\d{13}$/.test(t)) return false;
    var s = 0;
    for (var i = 0; i < 12; i++) s += (+t[i]) * (13 - i);
    return (11 - s % 11) % 10 === +t[12];
  }
  function getGps() {
    return gpsWait('กำลังจับตำแหน่งร้าน', 12, 25000, 50).then(function (g) {
      if (g.acc > 50) throw new Error('ตำแหน่งยังไม่แม่น (±' + g.acc + ' ม.) ออกไปยืนที่โล่งหน้าร้าน แล้วกดใหม่');
      return { lat: g.lat.toFixed(6), lng: g.lng.toFixed(6), acc: g.acc };
    });
  }
  function failX(e) { if (e && e.code === 'ERR_CANCEL') return; if (e && !e.code && e.message) toast(e.message, true); else fail(e); }
  /** อ่านตำแหน่งสดจนแม่นถึง goal เมตร หรือครบเวลา (ใช้ค่าที่แม่นที่สุดที่ได้ ไม่ใช้ตำแหน่งเก่า) · most = ค่าที่ยอมให้กดใช้ก่อนครบเวลา */
  function gpsWait(title, goal, ms, most) {
    var p0 = posNow(8000); if (p0 && p0.acc <= goal) return Promise.resolve(p0);
    if (!navigator.geolocation) return Promise.reject(new Error('มือถือนี้ไม่รองรับ GPS'));
    return new Promise(function (res, rej) {
      var best = null, id = null, tm = null, over = false, shut = null;
      var end = function (err) {
        if (over) return; over = true; clearTimeout(tm); if (id !== null) navigator.geolocation.clearWatch(id); if (shut) shut();
        if (err) rej(err); else if (best) res(best); else rej(new Error('อ่านตำแหน่งไม่ได้ — เปิด GPS และอนุญาตตำแหน่งให้แอป'));
      };
      modal('<div class="ask"><h3>' + esc(title) + '</h3><div class="askt" id="gpT">กำลังหาสัญญาณดาวเทียม…</div><button class="btn block xl pri" id="gpU" type="button" disabled>ใช้ตำแหน่งนี้เลย</button><button class="btn block" id="gpC" type="button">ยกเลิก</button></div>', function (bg, close) {
        shut = close; $('#gpU', bg).onclick = function () { end(); };
        $('#gpC', bg).onclick = function () { end({ code: 'ERR_CANCEL' }); };
        bg.addEventListener('click', function (e) { if (e.target === bg) end({ code: 'ERR_CANCEL' }); });
        id = navigator.geolocation.watchPosition(function (p) {
          var g = gotPos(p); if (over) return;
          if (!best || g.acc <= best.acc) best = g;
          $('#gpT', bg).innerHTML = '<div class="xlt">±' + best.acc + ' ม.</div>' + (best.acc <= goal ? 'แม่นแล้ว' : 'กำลังทำให้แม่นขึ้น…');
          $('#gpU', bg).disabled = !!most && best.acc > most;
          if (best.acc <= goal) end();
        }, function (e) { if (e && e.code === 1) end(new Error('แอปยังไม่ได้รับอนุญาตให้ใช้ตำแหน่ง เปิดสิทธิ์ตำแหน่งแล้วลองใหม่')); }, { enableHighAccuracy: true, maximumAge: 0, timeout: ms });
        if (over && id !== null) navigator.geolocation.clearWatch(id);
      });
      tm = setTimeout(function () { end(); }, ms);
    });
  }
  /** เช็คอินร้าน: เซลล์กดเอง จับตำแหน่งสด · จับไม่ได้ เช็คอินได้แต่ไม่มีพิกัด */
  function checkIn(c) {
    var at = stamp();
    return gpsWait('เช็คอิน ' + c.name, 20, 15000).then(null, function (e) {
      if (e && e.code === 'ERR_CANCEL') throw e;
      return confirmBox('จับตำแหน่งไม่ได้', esc((e && e.message) || '') + '<br>เช็คอินต่อได้ แต่หลังบ้านจะเห็นว่าไม่มีพิกัด', 'เช็คอินแบบไม่มีพิกัด').then(function (y) { if (!y) throw { code: 'ERR_CANCEL' }; return null; });
    }).then(function (g) {
      visitIn(c.id, c.name, at, g);
      var d = g && c.lat ? distKm(g.lat, g.lng, +c.lat, +c.lng) : null, far = d !== null && d * 1000 > 200 + g.acc;
      toast('เช็คอิน ' + c.name + ' แล้ว' + (g ? ' · แม่นยำ ±' + g.acc + ' ม.' : '') + (far ? ' · ห่างจากหมุดร้าน ' + distText(d) : ''), far);
    });
  }
  /** ย่อรูป + (ถ้าส่ง lines) ประทับข้อความ วันเวลา/ร้าน/พิกัด/ผู้ถ่าย ลงมุมล่างของรูป */
  function shrinkImage(file, maxW, lines) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, maxW / Math.max(img.width, img.height));
        var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        var g = c.getContext('2d');
        g.drawImage(img, 0, 0, c.width, c.height);
        if (lines && lines.length) {
          var fs = Math.max(14, Math.round(Math.min(c.width, c.height) / 26)), lh = Math.round(fs * 1.35), pad = Math.round(fs * 0.6);
          var bh = lines.length * lh + pad * 2;
          g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, c.height - bh, c.width, bh);
          g.font = '600 ' + fs + 'px "Noto Sans Thai", Tahoma, sans-serif'; g.fillStyle = '#FFFFFF'; g.textBaseline = 'top';
          lines.forEach(function (t, i) { g.fillText(String(t), pad, c.height - bh + pad + i * lh, c.width - pad * 2); });
        }
        URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { rej(new Error('อ่านรูปไม่ได้')); };
      img.src = url;
    });
  }
  function pickPhoto() {
    return new Promise(function (res) {
      var i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.capture = 'environment';
      i.onchange = function () { if (i.files[0]) res(i.files[0]); };
      i.click();
    });
  }
  function opts(list, val, ph) {
    return '<option value="">' + esc(ph || '— เลือก —') + '</option>' + list.map(function (o) {
      var v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o;
      return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
  }
  VIEWS.newCustomer = {
    shell: true, title: 'เปิดร้านค้าใหม่',
    render: function (el) {
      var st = { gps: null, photo: null };
      return Promise.all([loadLookups(), loadGeo()]).then(function (r) {
        var lk = r[0], tree = {};
        // geo.p = [[จังหวัด, [[อำเภอ, [[ตำบล, รหัสไปรษณีย์], ...]], ...]], ...]
        (r[1].p || []).forEach(function (pv) { var d = tree[pv[0]] = {}; (pv[1] || []).forEach(function (x) { d[x[0]] = x[1] || []; }); });
        var provinces = Object.keys(tree);
        var shopTypes = ((lk.lists || {}).CUSTOMER_CHANNEL || []).map(function (o) { return [o.code, String(o.nameTh || o.code).split('>').pop().trim()]; });
        var step = function (n, t, h) { return '<div class="stp"><span class="no">' + n + '</span><div class="grow"><b>' + t + '</b>' + h + '</div></div>'; };
        el.innerHTML = '<div class="stk">' + step(1, 'ข้อมูลร้าน',
          '<label class="f"><span>ชื่อร้าน <i>*</i></span><input class="input" id="Name"></label>' +
          '<div class="tw"><label class="f"><span>ประเภทร้าน <i>*</i></span><select class="input" id="CustomerChannel">' + opts(shopTypes) + '</select></label>' +
          '<label class="f"><span>เบอร์โทร <i>*</i></span><input class="input" id="Phone" inputmode="tel" placeholder="08x-xxx-xxxx"></label></div>' +
          '<label class="f"><span>เลขผู้เสียภาษี 13 หลัก (ถ้ามี)</span><input class="input" id="TaxId" inputmode="numeric" maxlength="13"><div class="err hidden" id="taxErr">เลขผู้เสียภาษีไม่ถูกต้อง</div></label>' +
          '<label class="f"><span>บ้านเลขที่ / หมู่ / ถนน <i>*</i></span><input class="input" id="Address"></label>' +
          '<div class="tw"><label class="f"><span>จังหวัด <i>*</i></span><select class="input" id="Province">' + opts(provinces) + '</select></label>' +
          '<label class="f"><span>อำเภอ / เขต <i>*</i></span><select class="input" id="District" disabled>' + opts([]) + '</select></label></div>' +
          '<div class="tw"><label class="f"><span>ตำบล / แขวง <i>*</i></span><select class="input" id="Subdistrict" disabled>' + opts([]) + '</select></label>' +
          '<label class="f"><span>รหัสไปรษณีย์</span><input class="input" id="Postcode" inputmode="numeric" maxlength="5"></label></div>') +
          step(2, 'ตำแหน่งร้าน <i class="t-r">*</i>', '<div id="gpsTxt" class="mu">ยังไม่ได้ปักหมุด</div><button class="btn block" id="gps" type="button">' + ic('pin', 18) + ' ปักหมุด (ยืนหน้าร้าน)</button>') +
          step(3, 'รูปหน้าร้าน <i class="t-r">*</i>', '<div id="ph"></div><button class="btn block" id="cam" type="button">' + ic('cam', 18) + ' ถ่ายรูป</button>') +
          '<button class="btn pri block xl" id="save" type="button">ส่งขอเปิดร้าน</button><div class="mu c">ร้านใหม่จะใช้งานได้หลังแอดมินอนุมัติ</div></div>';
        var dSel = $('#District'), sSel = $('#Subdistrict');
        var dist = function () { var pv = tree[$('#Province').value] || {}; return pv; };
        $('#Province').onchange = function () {
          var ds = Object.keys(dist());
          dSel.innerHTML = opts(ds); dSel.disabled = !ds.length; sSel.innerHTML = opts([]); sSel.disabled = true; $('#Postcode').value = '';
        };
        dSel.onchange = function () {
          var ss = (dist()[dSel.value] || []);
          sSel.innerHTML = opts(ss.map(function (x) { return [x[0], x[0]]; })); sSel.disabled = !ss.length;
        };
        sSel.onchange = function () {
          var hit = (dist()[dSel.value] || []).filter(function (x) { return x[0] === sSel.value; })[0];
          if (hit) $('#Postcode').value = hit[1];
        };
        $('#TaxId').oninput = function () { var v = this.value.replace(/\D/g, ''); this.value = v; $('#taxErr').classList.toggle('hidden', !v || v.length < 13 || taxIdOk(v)); };
        $('#gps').onclick = function () {
          getGps().then(function (g) { st.gps = g; $('#gpsTxt').innerHTML = '<span class="t-g">ปักหมุดแล้ว · แม่นยำ ±' + g.acc + ' ม.</span> ' + g.lat + ', ' + g.lng + ' <a target="_blank" rel="noopener" href="https://maps.google.com/?q=' + g.lat + ',' + g.lng + '">ดูแผนที่</a>'; })
            .catch(failX);
        };
        $('#cam').onclick = function () {
          pickPhoto().then(function (f) {
            var u = S.boot.user, p0 = st.gps || posNow(90000);
            return shrinkImage(f, 1280, ['ถ่ายเมื่อ ' + thDateTime(stamp()) + ' น.', ($('#Name') && $('#Name').value.trim()) || 'ร้านใหม่',
              p0 ? 'พิกัด ' + num(p0.lat).toFixed(6) + ', ' + num(p0.lng).toFixed(6) : 'ยังไม่มีพิกัด', 'โดย ' + (u.FullName || '') + ' (' + u.Username + ')']);
          }).then(function (d) { st.photo = d; $('#ph').innerHTML = '<img class="photo" src="' + d + '">'; $('#cam').textContent = 'ถ่ายใหม่'; })
            .catch(function (e) { toast(e.message, true); });
        };
        $('#save').onclick = function () {
          var v = {}; ['Name', 'CustomerChannel', 'Phone', 'TaxId', 'Address', 'Province', 'District', 'Subdistrict', 'Postcode'].forEach(function (k) { v[k] = $('#' + k).value.trim(); });
          var miss = [['Name', 'ชื่อร้าน'], ['CustomerChannel', 'ประเภทร้านค้า'], ['Phone', 'เบอร์โทร'], ['Address', 'ที่อยู่'], ['Province', 'จังหวัด'], ['District', 'อำเภอ'], ['Subdistrict', 'ตำบล']]
            .filter(function (k) { return !v[k[0]]; });
          if (miss.length) { toast('กรุณากรอก ' + miss.map(function (m) { return m[1]; }).join(', '), true); return; }
          if (!/^0\d{8,9}$/.test(v.Phone.replace(/\D/g, ''))) { toast('เบอร์โทรไม่ถูกต้อง', true); return; }
          if (v.TaxId && !taxIdOk(v.TaxId)) { toast('เลขผู้เสียภาษีไม่ถูกต้อง', true); return; }
          if (!st.gps) { toast('กรุณาปักหมุดตำแหน่งร้าน', true); return; }
          if (!st.photo) { toast('กรุณาถ่ายรูปหน้าร้าน', true); return; }
          v.Lat = st.gps.lat; v.Lng = st.gps.lng; v.BranchType = 'HQ';
          var cref = newRef(), queued = false;
          v.ClientRef = cref;
          send('apiCustomerSave', [v, {}], { ref: cref, kind: 'CUST', label: 'ขอเปิดร้าน ' + v.Name }).then(function (r) {
            queued = !!r.queued;
            var cid = queued ? 'L:' + cref : r.data.CustomerId;
            return send('apiCustomerPhotoUpload', [cid, st.photo.split(',')[1], 'image/jpeg', st.gps.lat, st.gps.lng, 'หน้าร้าน (เปิดร้านใหม่)'],
              { kind: 'UPLOAD', dep: queued ? cref : '', label: 'รูปหน้าร้าน ' + v.Name }).then(function (u) { if (u.queued) queued = true; });
          }).then(function () {
            toast(queued ? 'บันทึกคำขอเปิดร้านไว้ในเครื่องแล้ว จะส่งให้แอดมินเองเมื่อมีสัญญาณ' : 'ส่งขอเปิดร้านแล้ว รอแอดมินอนุมัติ');
            S.parties = null;
            back();
          }).catch(fail);
        };
      });
    }
  };

  // ---------------------------------------------------------------- sell (van INV / pre SO)
  function tierText(t) { return esc(qfmt(t.DiscountValue)) + (t.DiscountType === 'BAHT' ? ' บ./หีบ' : '%'); }
  function newCart(party) { return { party: party, wh: '', items: [], preview: null, pay: 'CASH', delivery: '', note: '' }; }
  VIEWS.sell = {
    shell: true, title: function (p) { return p && p.check ? 'ตรวจบิล' : isVan() ? 'ขายสินค้า' : 'สั่งขาย'; },
    render: function (el, p) {
      var pre = isVan() ? fastRead('apiCollectPending') : Promise.resolve([]);
      var vans = isVan() ? myVans() : [];
      return Promise.all([loadCatalog(), loadParties(), pre, Promise.all(vans.map(function (v) { return fastRead('apiStockOnHand', [v.id]).catch(function (e) { if (vans.length < 2) throw e; return null; }); })), vanDay(), isVan() && !kit() ? kitLoad().catch(function () { return null; }) : null]).then(function (r) {
        var vb = vanBlock(r[4]);
        if (vb) {   // ปิดรถแล้ว / ยังไม่ปิดรถของวันก่อน
          el.innerHTML = '<div class="must"><div class="tag">ยังขายไม่ได้</div><div class="nm">' + esc(vb.text) + '</div><button class="btn inv" id="vcGo" type="button">' + (vb.kind === 'need' ? 'ไปปิดรถ' : 'ดูใบปิดรถ') + '</button></div>';
          $('#vcGo').onclick = function () { go('daySummary'); };
          return;
        }
        var kt = kit();
        if (kt && Date.now() - kt.at > 300000 && !S.offline) kitLoad().then(function (k) { if (k && k.d.mine !== kt.d.mine && S.view.name === 'sell') render(); }).catch(function () { });
        if (kt && !kt.d.mine) {   // รถ 1 คัน ออกบิลได้จากมือถือเครื่องเดียว เลขบิลจึงไม่ชนกัน
          el.innerHTML = '<div class="must"><div class="tag">มือถือเครื่องนี้ยังออกบิลไม่ได้</div><div class="nm">รถคันนี้ออกบิลจากมือถืออีกเครื่อง</div><div>ใช้มาตั้งแต่ ' + esc(thDateTime(kt.d.since)) + ' น.</div><button class="btn inv" id="clm" type="button">ใช้เครื่องนี้ออกบิล</button></div>';
          $('#clm').onclick = function () {
            confirmBox('ย้ายมาออกบิลที่เครื่องนี้?', 'เครื่องเดิมจะออกบิลไม่ได้อีก<br><b class="t-r">ก่อนย้าย ให้เปิดแอปที่เครื่องเดิมและส่งรายการรอส่งให้ครบก่อน</b>', 'ใช้เครื่องนี้').then(function (y) { if (y) kitLoad(true).then(function () { toast('เครื่องนี้ออกบิลได้แล้ว'); render(); }).catch(fail); });
          };
          return;
        }
        if (r[2].length) {   // แวน: ต้องรับชำระบิลก่อนหน้าก่อน
          el.innerHTML = '<div class="stk"><div class="note rn">ต้องรับชำระบิลด้านล่างให้เรียบร้อยก่อนขายร้านถัดไป</div>' + r[2].map(payRow).join('') + '</div>';
          $$('[data-col]').forEach(function (b) { b.onclick = function () { go('collect', { invId: b.getAttribute('data-col') }); }; });
          return;
        }
        var stocks = {}, stock = null;
        vans.forEach(function (v, i) { stocks[v.id] = r[3][i] && r[3][i].visible ? r[3][i].qty : null; });
        /** แวน: จำนวนที่ขายได้จริง (หน่วยเล็กสุด) · เครดิต: ไม่จำกัด */
        var canSell = function (code) { return isVan() ? Math.max(0, Math.floor(num((stock[code] || [0])[0]) + 1e-6)) : Infinity; };
        if (!S.cart || (p.party && S.cart.party !== p.party)) {
          if (S.cart && S.cart.party && S.cart.started) trk('ORDER_CANCEL', { cid: S.cart.party });
          delete p.check;
          S.cart = newCart(p.party || '');
        }
        var cart = S.cart;
        var party = S.parties.filter(function (c) { return c.id === cart.party; })[0];
        if (!party) {
          el.innerHTML = '<div class="stk"><div class="next"><div class="tag">เริ่มขาย</div><div class="nm">เลือกร้านค้าก่อน</div><button class="btn inv" id="pick" type="button">' + ic('shop', 22) + ' เลือกร้านค้า</button></div></div>';
          $('#pick').onclick = function () { go('customers', { pick: true }); };
          return;
        }
        if (party.blocked) { el.innerHTML = '<div class="note rn">ร้าน ' + esc(party.name) + ' ถูกระงับการขาย กรุณาติดต่อแอดมิน</div>'; return; }
        if (isVan()) {
          if (vans.length === 1) cart.wh = vans[0].id;
          if (!vans.some(function (v) { return v.id === cart.wh; })) {       // เลือกคลังก่อนเปิดบิล
            head(party.name, 'เปิดบิลขาย · แตะเพื่อเปลี่ยนร้าน', function () { go('customers', { pick: true }); });
            el.innerHTML = '<div class="stk"><div class="sec">ขายจากคลังไหน</div>' + vans.map(function (v) {
              var q = stocks[v.id], n = q ? Object.keys(q).filter(function (c) { return S.catMap[c] && num(q[c][0]) > 0; }).length : 0;
              return '<button type="button" class="wh" data-wh="' + esc(v.id) + '"><span class="row2"><b>' + esc(v.name) + '</b><span class="chip ' + (n ? 'g' : 'a') + '">' + (q ? (n ? 'มีของ ' + n + ' รายการ' : 'ไม่มีของ') : 'ต้องต่อสัญญาณ') + '</span></span><span class="mu">' + (v.id === S.boot.user.VanWarehouseId ? 'คลังหลักบนรถ' : 'คลังสำรอง') + '</span></button>'; }).join('') +
              '<div class="mu c">เลือกแล้วเปลี่ยนทีหลังได้ แต่สินค้าที่เลือกไว้จะถูกล้าง</div></div>';
            bindVanChips(el, function (id) { cart.wh = id; render(); });
            return;
          }
          stock = stocks[cart.wh];
          if (!stock) { cart.wh = ''; el.innerHTML = '<div class="warn">ยังไม่รู้จำนวนของบนรถ จึงขายไม่ได้ — ต่อสัญญาณแล้วเปิดหน้านี้อีกครั้ง</div>'; return; }
        }
        var cv = curVisit();
        if (!(cv && cv.cid === party.id) && !cart.remote) {       // เซลล์ต้องกดเช็คอินเองก่อนขาย
          var pn = posNow(300000), dk = pn && party.lat ? distKm(pn.lat, pn.lng, +party.lat, +party.lng) : null;
          head(party.name, 'เช็คอินก่อน' + (isVan() ? 'ขาย' : 'สั่งขาย'));
          el.innerHTML = '<div class="stk"><div class="next"><div class="tag">ถึงร้านแล้ว กดเช็คอินก่อน' + (isVan() ? 'ขาย' : 'สั่งขาย') + '</div><div class="nm">' + esc(party.name) + '</div><div class="w">' + esc(dk !== null ? 'ห่าง ' + distText(dk) : party.place || party.id) + '</div><button class="btn inv" id="ci" type="button">' + ic('check', 22) + ' เช็คอินร้านนี้</button></div>' +
            '<div class="mu c">เช็คอินแล้วร้านไม่ซื้อ นับเป็นร้านเยี่ยม แต่ไม่นับเป็นร้านซื้อ</div>' + (isVan() ? '' : '<button class="btn block" id="rmt" type="button">ไม่ได้อยู่ที่ร้าน สั่งแทนร้าน (ไม่นับเยี่ยม)</button>') + '<button class="btn block nob" id="oth" type="button">เปลี่ยนร้าน</button></div>';
          $('#ci').onclick = function () { checkIn({ id: party.id, name: party.name, lat: party.lat, lng: party.lng }).then(function () { if (S.view.name === 'sell') render(); }).catch(failX); };
          if ($('#rmt')) $('#rmt').onclick = function () { cart.remote = true; render(); };
          $('#oth').onclick = function () { go('customers', { pick: true }); };
          return;
        }
        if (!cart.started) { cart.started = stamp(); trk('ORDER_START', { cid: party.id }); }
        if (p.check && !cart.items.length) return back();
        if (p.check) head('ตรวจบิล', party.name);
        else head(party.name, isVan() ? 'ขายจาก ' + vanName(cart.wh) + ' · แตะเพื่อเปลี่ยน' : 'สั่งขาย · ' + (party.paymentType === 'CREDIT' ? 'เครดิต ' + num(party.creditDays) + ' วัน' : 'เงินสด') + ' · แตะเพื่อเปลี่ยนร้าน', function () {
          var toShop = function () { go('customers', { pick: true }); };
          if (vans.length < 2) return toShop();
          modal('<div class="ask"><h3>เปลี่ยนอะไร</h3><button class="btn block xl" id="chg" type="button">' + ic('shop', 20) + ' เปลี่ยนร้าน</button><button class="btn block xl" id="chgWh" type="button">' + ic('truck', 20) + ' เปลี่ยนคลัง</button><button class="btn block nob" data-close type="button">ปิด</button></div>', function (bg, close) {
            $('#chg', bg).onclick = function () { close(); toShop(); };
            $('#chgWh', bg).onclick = function () {
              close();
              var reset = function () { cart.wh = ''; cart.items = []; cart.preview = null; cart.filt = ''; render(); };
              if (!cart.items.length) return reset();
              confirmBox('เปลี่ยนคลัง', 'สินค้าที่เลือกไว้ ' + cart.items.length + ' รายการจะถูกล้าง แล้วเลือกใหม่จากอีกคลัง', 'เปลี่ยนคลัง').then(function (y) { if (y) reset(); });
            };
          });
        });
        el.innerHTML = p.check
          ? '<div class="stk sell-pad">' + (party.unpaid > 0 ? '<div class="note rn">ร้านนี้ค้างชำระ ' + money(party.unpaid) + ' บาท</div>' : '') + '<div id="groups" class="stk"></div><div class="card" id="tot"></div><div id="foot" class="stk"></div></div>' +
            '<div class="sellbar"><div class="grow"><div class="mu" id="sbInfo">ยอดที่ต้องรับ</div><div class="sbTot" id="sbTot">฿0.00</div></div><button class="btn pri" id="go" type="button">ออกบิล</button></div>'
          : '<div class="sell-pad"><div class="sticky"><div class="sbox">' + ic('search', 18) + '<input class="input" id="ps" placeholder="' + (isVan() ? 'ค้นหาสินค้าบนรถ' : 'ค้นหารหัส หรือชื่อสินค้า') + '"></div><div id="cf"></div></div><div class="stk">' +
            '<button class="btn block s2 hidden" id="repEmpty" type="button">' + ic('repeat', 18) + ' สั่งเหมือนครั้งก่อน</button><div id="ls" class="stk"></div>' + (isVan() ? '' : '<div id="foot"></div><div id="groups" class="stk"></div><div class="card" id="tot"></div>') + '</div></div>' +
            '<div class="sellbar"><div class="grow"><div class="mu" id="sbInfo">0 รายการ</div><div class="sbTot" id="sbTot">฿0.00</div></div><button class="btn pri" id="go" type="button">' + (isVan() ? 'ถัดไป' : 'ส่งออเดอร์') + '</button></div>';
        var itemOf = function (code) { return cart.items.filter(function (i) { return i.code === code; })[0]; };
        var qOf = function (code) { var o = {}, it = itemOf(code); if (it) splitBase(code, it.base).forEach(function (x) { o[x.unit] = x.qty; }); return o; };
        /** สั่งขาย: คลังหลักไม่มีของ → เตือน แต่ยังคีย์ได้ */
        var mainShort = function (code) {
          if (isVan() || !S.mainQty) return '';
          var have = Math.max(0, Math.floor(num(S.mainQty[code]) + 1e-6)), it = itemOf(code);
          return have <= 0 ? 'คลังหลักไม่มีของ' : it && it.base > have ? 'คลังหลักมีไม่พอ เหลือ ' + qtyText(code, have) : '';
        };
        var pvOf = function (code) { return (cart.preview && cart.preview.lines || []).filter(function (l) { return l.ProductCode === code; }); };
        var metaOf = function (code) {
          var pr = S.catMap[code] || {}, pv = pvOf(code), l0 = pv[0], baht = !!l0 && l0.DiscountType === 'BAHT', off = pv.reduce(function (s, l) { return s + num(l.DiscountAmount); }, 0);
          return (isPrem(pr) ? 'ของแถม ฿0' : num(pr.PricePerCase) ? '฿' + money(pr.PricePerCase) + ' / ' + esc(pr.CaseUnit || (unitsOf(code)[0] || {}).unit || '') : 'ยังไม่มีราคา') +
            (off ? ' <span class="t-g">ลด ' + (baht ? money(off) + ' บ.' : qfmt(l0.DiscountValue) + '%') + '</span>' : '') + (stock ? ' · บนรถ ' + esc(qtyText(code, (stock[code] || [0])[0])) : '') + (mainShort(code) ? '<br><b class="t-r">⚠ ' + esc(mainShort(code)) + '</b>' : '');
        };
        /** แก้เฉพาะแถวที่เปลี่ยน แป้นพิมพ์จึงไม่หุบระหว่างคีย์ */
        var upRow = function (code) {
          var row = $('#ls [data-row="' + code + '"]'), it = itemOf(code); if (!row || !it) return;
          var q = qOf(code), pv = pvOf(code), lt = $('.lt', row);
          $$('[data-q]', row).forEach(function (i) { var v = String(q[i.getAttribute('data-q').split('|')[1]] || ''); if (i.value !== v && document.activeElement !== i) i.value = v; });
          $('.im', row).innerHTML = metaOf(code);
          if (lt) lt.innerHTML = !(it.base > 0) ? '<span class="t-r">ใส่จำนวน</span>' : isPrem(S.catMap[code]) ? '<span class="t-g">แถม</span>' : pv.length ? money(pv.reduce(function (s, l) { return s + num(l.LineTotal); }, 0)) : '';
          row.classList.toggle('needq', !(it.base > 0));
        };
        var setBase = function (code, nb) {
          var it = itemOf(code), mx = canSell(code), over = nb > mx;
          if (over) { nb = Math.max(0, mx); toast('บนรถมีแค่ ' + qtyText(code, mx) + ' ขายเกินไม่ได้', true); }
          it.base = Math.max(0, nb); price();
        };
        var draw = function () {
          if (p.check) { drawTotals(); return; }
          var k = $('#ps').value.trim().toLowerCase(), F = cart.filt || 'ALL', all = S.cat.filter(function (x) { return canSell(x.ProductCode) > 0 || itemOf(x.ProductCode); });
          $('#cf').innerHTML = fchips([['ALL', (isVan() ? 'บนรถ ' : 'ทั้งหมด ') + all.length], ['PICKED', 'เลือกแล้ว ' + cart.items.length], ['FREE', 'ของแถม']], F);
          $$('#cf [data-f]').forEach(function (b) { b.onclick = function () { cart.filt = b.getAttribute('data-f'); draw(); }; });
          var hit = function (x) { return !k || (x.ProductCode + ' ' + x.NameTh).toLowerCase().indexOf(k) >= 0; };
          var l = all.filter(function (x) { return hit(x) && (F !== 'PICKED' || itemOf(x.ProductCode)) && (F !== 'FREE' || isPrem(x)); });
          l.sort(function (a, b) { return (itemOf(a.ProductCode) ? 0 : 1) - (itemOf(b.ProductCode) ? 0 : 1); });
          var out = k && isVan() ? S.cat.filter(function (x) { return hit(x) && !canSell(x.ProductCode) && !itemOf(x.ProductCode); }).slice(0, 10) : [], more = l.length > 80;
          $('#ls').innerHTML = l.slice(0, 80).map(function (x) {
            var c = x.ProductCode; return itemRow({ id: c, name: esc(x.NameTh), meta: metaOf(c), units: unitsOf(c), open: !!itemOf(c), q: qOf(c), sell: true });
          }).join('') + out.map(function (x) { return '<div class="li soldout" aria-disabled="true"><div class="grow"><b>' + esc(x.NameTh) + '</b><div class="t-r">ไม่มีของบนรถ — ขายไม่ได้</div></div></div>'; }).join('') +
            (more ? '<div class="mu c">แสดง 80 รายการแรก พิมพ์ค้นหาเพื่อหาสินค้าอื่น</div>' : '') || '<div class="empty-note">' + (F === 'PICKED' ? 'ยังไม่ได้เลือกสินค้า' : k ? 'ไม่พบสินค้า' : isVan() ? 'ไม่มีสินค้าบนรถ — ต้องขอโหลดสินค้าก่อน' : 'ไม่พบสินค้า') + '</div>';
          $('#repEmpty').classList.toggle('hidden', !!cart.items.length || !!k);
          $$('#ls [data-p]').forEach(function (b) { b.onclick = function () {
            var code = b.getAttribute('data-p'), y = window.scrollY, top0 = b.getBoundingClientRect().top;
            if (!itemOf(code)) cart.items.push({ code: code, base: 0 });          // ไม่ใส่จำนวนให้อัตโนมัติ — เซลล์คีย์เอง
            if ($('#ps').value) { $('#ps').value = ''; $('#ps').blur(); draw(); return; }
            var tmp = document.createElement('div'); tmp.innerHTML = itemRow({ id: code, name: esc(S.catMap[code].NameTh), meta: metaOf(code), units: unitsOf(code), open: true, q: {}, sell: true });
            b.parentNode.replaceChild(tmp.firstChild, b); bindRow($('#ls [data-row="' + code + '"]')); upRow(code); drawTotals();
            window.scrollTo(0, y + ($('#ls [data-row="' + code + '"]').getBoundingClientRect().top - top0));
            $('#repEmpty').classList.add('hidden');
          }; });
          $$('#ls .itx').forEach(bindRow);
          cart.items.forEach(function (i) { upRow(i.code); });
          drawTotals();
        };
        var bindRow = function (row) {
          $('[data-rm]', row).onclick = function () { var c = this.getAttribute('data-rm'); cart.items = cart.items.filter(function (i) { return i.code !== c; }); price(true); };
          $$('[data-d]', row).forEach(function (b) { b.onclick = function () { var a = b.getAttribute('data-d').split('|'), it = itemOf(a[0]); if (it) setBase(a[0], Math.max(0, it.base + num(a[1]) * num(a[2]))); }; });
          $$('[data-q]', row).forEach(function (inp) {
            inp.onfocus = function () { inp.select(); };
            inp.onchange = function () {
              var a = inp.getAttribute('data-q').split('|'), it = itemOf(a[0]); if (!it) return;
              setBase(a[0], it.base + (Math.max(0, Math.floor(num(inp.value))) - num(qOf(a[0])[a[1]])) * baseOf(a[0], a[1], 1));   // ดีดเป็นหน่วยใหญ่อัตโนมัติ
              inp.value = qOf(a[0])[a[1]] || '';
            };
          });
        };
        var repeatLast = function () {
          docs({ partyId: party.id, docType: isVan() ? 'INV' : 'SO' }).then(function (l) {
            var last = l.filter(function (d) { return ['CANCELLED', 'REJECTED'].indexOf(d.Status) < 0; })[0];
            if (!last) { toast('ร้านนี้ยังไม่เคยมี' + (isVan() ? 'บิล' : 'ออเดอร์'), true); return; }
            return api('apiDocGet', last.DocId).then(function (g) {
              var add = 0, cut = 0;
              (g.items || []).forEach(function (i) {
                if (String(i.IsFree) === 'TRUE' || !S.catMap[i.ProductCode]) return;
                if (!canSell(i.ProductCode)) { cut++; return; }
                var it = cart.items.filter(function (x) { return x.code === i.ProductCode; })[0];
                if (!it) { it = { code: i.ProductCode, base: 0 }; cart.items.push(it); }
                it.base += num(i.QtyBase); add++;
                if (it.base > canSell(i.ProductCode)) { it.base = canSell(i.ProductCode); cut++; }
              });
              toast(add ? 'ใส่สินค้าตาม ' + last.DocNo + ' แล้ว ' + add + ' รายการ — ' + (cut ? 'ของบนรถไม่พอ ' + cut + ' รายการ ปรับลดให้แล้ว' : 'แก้จำนวนได้') : cut ? 'ไม่มีสินค้าเหล่านี้บนรถ' : 'ไม่มีสินค้าที่สั่งซ้ำได้', !add);
              price(true);
            });
          }).catch(fail);
        };
        var lines = function () {
          var out = [];
          cart.items.forEach(function (it) { splitBase(it.code, it.base).forEach(function (x) { out.push({ ProductCode: it.code, Unit: x.unit, Qty: x.qty }); }); });
          return out;
        };
        var price = function (full) {
          var ls = lines();
          cart.preview = null;
          if (ls.length) try { cart.preview = priceLocal(ls, party.tierChannel || (isVan() ? 'VAN' : 'PRE'), S.catMap, S.promo, S.priceRule); } catch (e) { fail(e); }
          if (full || p.check) { draw(); return; }
          cart.items.forEach(function (i) { upRow(i.code); }); drawTotals();
        };
        var drawTotals = function () {
          var pv = cart.preview, bt = billTotals(pv, party), disc = r2(bt.lineDisc + bt.hd), nItems = cart.items.filter(function (i) { return i.base > 0; }).length;
          $('#sbTot').textContent = '฿' + money(bt.total);
          if (!p.check) $('#sbInfo').textContent = nItems + ' รายการ' + (disc ? ' · ลด ' + money(disc) : ' · ' + (bt.vatType === 'NONE' ? 'ไม่มี VAT' : 'รวม VAT'));
          var pk = $('#cf [data-f="PICKED"]'); if (pk) pk.textContent = 'เลือกแล้ว ' + cart.items.length;
          if (!$('#tot')) return;
          $('#groups').innerHTML = (pv && pv.groups || []).map(function (g) {
            var full = g.NextTier ? num(g.Cases) + num(g.CasesToNext) : 0;
            return '<div class="tier"><div class="row2"><b>' + esc(g.GroupName) + '</b><b>' + qfmt(g.Cases) + ' หีบ · ' + (g.Tier ? 'ลด ' + tierText(g.Tier) : 'ยังไม่ลด') + '</b></div><div class="bar"><i style="width:' + (full ? Math.round(num(g.Cases) / full * 100) : 100) + '%"></i></div>' +
              '<div class="mu">' + (g.NextTier ? 'อีก ' + qfmt(g.CasesToNext) + ' หีบ ได้ลด ' + tierText(g.NextTier) : 'ได้ขั้นสูงสุดแล้ว') + '</div></div>';
          }).join('');
          $('#tot').innerHTML = (p.check ? '<button type="button" class="sec asbtn" id="edit">รายการ <span class="mu">แตะเพื่อแก้จำนวน</span></button>' + cart.items.map(function (it) {
            var pr = S.catMap[it.code] || {};
            return lnRow(esc(pr.NameTh) + '<br><small>' + esc(qtyText(it.code, it.base)) + '</small>', isPrem(pr) ? '<span class="t-g">แถม</span>' : money(pvOf(it.code).reduce(function (s, l) { return s + num(l.GrossAmount); }, 0)));
          }).join('') : '') + '<div class="sumb">' + (disc ? lnRow('รวมราคาสินค้า', money(bt.sub), 'mu') : '') + (bt.lineDisc ? lnRow('ส่วนลดโปร', '-' + money(bt.lineDisc), 'mu') : '') + (bt.hd ? lnRow('ส่วนลดร้าน ' + bt.hdPct + '%', '-' + money(bt.hd), 'mu') : '') +
            (bt.vatType === 'NONE' ? lnRow('ไม่คิด VAT', '-', 'mu') : lnRow(bt.vatType === 'IN' ? 'ยอดรวม VAT' : 'ก่อน VAT', money(bt.net), 'mu') + lnRow('VAT ' + bt.rate + '%', money(bt.vat), 'mu')) + lnRow('รวมทั้งสิ้น', money(bt.total), 'sum') + '</div>';
          if ($('#edit')) $('#edit').onclick = back;
        };
        var foot = function () {
          var f = $('#foot'); if (!f) return;
          if (isVan()) {
            f.innerHTML = '<div class="sec">ร้านจ่ายด้วย</div><div class="sg" id="pay">' + [['CASH', 'เงินสด'], ['TRANSFER', 'โอน / QR']].map(function (o) {
              return '<button type="button" data-pay="' + o[0] + '" class="' + (cart.pay === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>';
            $$('[data-pay]').forEach(function (b) { b.onclick = function () { cart.pay = b.getAttribute('data-pay'); foot(); }; });
          } else {
            var d = new Date(); d.setDate(d.getDate() + 1);
            f.innerHTML = '<div class="tw"><label class="f"><span>วันที่ส่งของ</span><input class="input" type="date" id="dd2" value="' + esc(cart.delivery || ymd(d)) + '"></label>' +
              '<label class="f"><span>หมายเหตุ</span><input class="input" id="nt" placeholder="ถ้ามี" value="' + esc(cart.note) + '"></label></div>';
            $('#dd2').onchange = function () { cart.delivery = this.value; };
            $('#nt').oninput = function () { cart.note = this.value; };
          }
        };
        var noQty = function () {
          var n = cart.items.filter(function (i) { return !(i.base > 0); });
          if (!n.length) return cart.items.length ? false : (toast('ยังไม่ได้เลือกสินค้า', true), true);
          toast('ยังไม่ใส่จำนวน ' + n.length + ' รายการ — ใส่จำนวนหรือกด ✕ ลบออก', true);
          if (!p.check && !$('#ls .needq')) { cart.filt = 'PICKED'; $('#ps').value = ''; draw(); }
          var nq = $('.needq'); if (nq) nq.scrollIntoView({ block: 'center' });
          return true;
        };
        if ($('#ps')) $('#ps').oninput = debounce(draw, 100);
        if ($('#repEmpty')) $('#repEmpty').onclick = function () { repeatLast(); };
        $('#go').onclick = function () {
          if (isVan() && !p.check) { if (!noQty()) go('sell', { party: party.id, check: true }); return; }
          submit();
        };
        var submit = function () {
          if (noQty()) { if (p.check) back(); return; }
          var ls = lines();
          if (!ls.length) { toast('ยังไม่มีสินค้าในบิล', true); return; }
          if (!cart.preview) { toast('คำนวณราคาไม่สำเร็จ ลองแก้จำนวนอีกครั้ง', true); return; }
          if (isVan()) {     // ด่านสุดท้ายในเครื่อง: ใช้เกินของบนรถไม่ได้ (รวมของแถม) — หลังบ้านตรวจซ้ำอีกชั้น
            var use = {}, short = '';
            cart.preview.lines.forEach(function (l) { use[l.ProductCode] = (use[l.ProductCode] || 0) + num(l.QtyBase); });
            Object.keys(use).forEach(function (c) { if (use[c] > canSell(c) + 1e-6) short = short || c; });
            if (short) { toast('ขายไม่ได้ — ' + (S.catMap[short] || {}).NameTh + ' บนรถมีแค่ ' + qtyText(short, canSell(short)), true); return; }
          }
          var bt = billTotals(cart.preview, party), total = money(bt.total), ref = newRef();
          var doc = isVan()
            ? { DocType: 'INV', PartyId: party.id, WarehouseId: cart.wh, PaymentType: cart.pay, lines: ls }
            : { DocType: 'SO', PartyId: party.id, DeliveryType: 'COMPANY', DeliveryDate: cart.delivery || $('#dd2').value, Note: cart.note, lines: ls };
          doc.ClientRef = ref;
          var now = stamp(), no = '';
          var local = { wh: cart.wh || '', doc: { NoExpress: isVan() && cart.wh !== S.boot.user.VanWarehouseId ? 'TRUE' : '', DocId: 'L:' + ref, DocNo: 'รอส่ง', DocType: doc.DocType, PartyType: 'C', PartyId: party.id, PartyName: party.name, PartyTaxId: party.taxId || '', PartyBranch: party.branch || '', PartyAddress: party.address || '', SalesRepId: S.boot.user.SalesRepId || (kit() ? kit().d.repId : '') || '', DocDate: now.substring(0, 10), DocTime: now.substring(11, 16),
                               PaymentType: doc.PaymentType || '', PaymentStatus: 'UNPAID', SubTotal: bt.sub, LineDiscountTotal: bt.lineDisc, HeaderDiscountType: 'PCT', HeaderDiscountValue: bt.hdPct, HeaderDiscountAmount: bt.hd, AfterDiscount: bt.net, VatRate: bt.rate, VatType: bt.vatType, VatAmount: bt.vat, NetTotal: bt.total },
                        items: cart.preview.lines.map(function (l) { return { ProductCode: l.ProductCode, ProductName: l.ProductName, Qty: l.Qty, Unit: l.Unit, QtyBase: l.QtyBase, UnitPrice: l.UnitPrice, DiscountType: l.DiscountType, DiscountValue: l.DiscountValue, DiscountAmount: l.DiscountAmount, PromoGroupId: l.PromoGroupId,
                                                                             LineTotal: l.LineTotal, IsFree: l.IsFree ? 'TRUE' : 'FALSE' }; }) };
          var msg = isVan() ? '<div>' + esc(party.name) + '</div><div class="xlt">฿' + total + '</div><div class="mu">ขายจาก ' + esc(vanName(cart.wh)) + ' · ' + (cart.pay === 'TRANSFER' ? 'โอน / QR' : 'เงินสด') + '</div>' :
            '<div>' + esc(party.name) + '</div><div class="xlt">฿' + total + '</div>' + (function () { var w = cart.items.filter(function (i) { return mainShort(i.code); }); return w.length ? '<div class="note rn" style="text-align:left">' + w.slice(0, 6).map(function (i) { return '⚠ ' + esc((S.catMap[i.code] || {}).NameTh) + ' — ' + esc(mainShort(i.code)); }).join('<br>') + (w.length > 6 ? '<br>และอีก ' + (w.length - 6) + ' รายการ' : '') + '</div>' : ''; })() + '<div class="t-r">ยืนยันแล้วถ้าจะยกเลิก ต้องส่งคำขอให้แอดมินอนุมัติ</div>';
          confirmBox(isVan() ? 'ออกบิลให้ร้านนี้?' : 'ส่งออเดอร์นี้?', msg, isVan() ? 'ออกบิล' : 'ส่งออเดอร์', 'กลับไปแก้').then(function (y) {
            if (!y || S.saving) return;
            S.saving = true; now = stamp(); local.doc.DocDate = now.substring(0, 10); local.doc.DocTime = now.substring(11, 16);
            if (isVan()) {      // เลขจริงของบิลออกจากเครื่องนี้เลย หลังบ้านใช้เลขเดียวกัน
              doc.Device = devId(); no = takeNo(cart.wh !== S.boot.user.VanWarehouseId, now);
              if (no) { doc.DocNo = no; local.doc.DocNo = no; }
            }
            send('apiDocSave', [doc, { submit: true }], { ref: ref, kind: doc.DocType, local: local, at: now,
                 label: (isVan() ? 'บิลขาย ' : 'ใบสั่งขาย ') + party.name + ' ฿' + total }).then(function (sr) {
              S.saving = false; if (!sr.queued) seenNo(sr.data.DocNo);
              var res = sr.queued ? { DocId: 'L:' + ref, DocNo: no || 'รอส่ง' } : sr.data;
              trk('ORDER_SAVE', { cid: party.id, did: sr.queued ? '' : res.DocId }); trkFlush();
              S.cart = null; S.parties = null;
              if (sr.queued) toast((S.offline ? 'ไม่มีสัญญาณ — ' : '') + 'บันทึก' + (isVan() ? 'บิล ' + no + ' ' : 'ออเดอร์') + 'ไว้ในเครื่องแล้ว ระบบจะส่งให้เองเมื่อมีสัญญาณ');
              else if (res.NetTotal !== undefined && Math.abs(num(res.NetTotal) - bt.total) > 0.004) toast('ราคาหรือโปรเพิ่งเปลี่ยน ยอดจริงของ ' + res.DocNo + ' คือ ' + money(res.NetTotal) + ' บาท (เดิมแสดง ' + total + ')', true);
              else toast((isVan() ? 'ออกบิล ' : 'ส่งออเดอร์ ') + res.DocNo + ' แล้ว');
              S.stack = [{ name: 'home', params: {} }];
              S.view = isVan() ? { name: 'bill', params: { id: res.DocId, flow: true } } : { name: 'bill', params: { id: res.DocId, sent: true } };
              render();
            }).catch(function (e) { S.saving = false; freeNo(no); fail(e); if (e && e.code === 'ERR_VAN_DEVICE') { kitLoad().then(render, render); return; } if (e && ['ERR_STOCK_SHORT', 'ERR_VAN_CLOSED', 'ERR_VAN_NOT_CLOSED', 'ERR_COLLECT_FIRST'].indexOf(e.code) >= 0) render(); });
          });
        };
        var clip = 0; cart.items.forEach(function (i) { if (i.base > canSell(i.code)) { i.base = canSell(i.code); clip++; } });
        if (clip) toast('ของบนรถเหลือน้อยกว่าที่คีย์ไว้ ปรับจำนวนให้แล้ว ' + clip + ' รายการ', true);
        foot();
        if (p.repeat && !cart.items.length) { p.repeat = false; draw(); repeatLast(); }
        else price(true);
      });
    }
  };

  // ---------------------------------------------------------------- bills / orders
  var STAT = { QUEUED: ['รอส่ง', 'a'], QERR: ['ส่งไม่สำเร็จ', 'r'], DRAFT: ['ร่าง', ''], PENDING: ['รออนุมัติ', 'a'], APPROVED: ['อนุมัติแล้ว', 'g'], REJECTED: ['ไม่อนุมัติ', 'r'], CANCELLED: ['ยกเลิก', 'r'], RETURNED: ['ส่งกลับแก้ไข', 'a'] };
  var PAY = { UNPAID: ['ยังไม่รับเงิน', 'r'], COLLECTING: ['รอบัญชียืนยัน', 'a'], PARTIAL: ['ชำระบางส่วน', 'a'], PAID: ['ชำระแล้ว', 'g'] };
  function chip(map, k) { var x = map[k]; return x ? '<span class="chip ' + x[1] + '">' + x[0] + '</span>' : ''; }
  function docChip(d) { return d.CancelReqStatus === 'PENDING' && d.Status !== 'CANCELLED' ? '<span class="chip a">รออนุมัติยกเลิก</span>' : d.DocType === 'INV' && d.Status === 'APPROVED' ? chip(PAY, d.PaymentStatus || 'UNPAID') : chip(STAT, d.Status); }
  function docRow(d) {
    return '<button type="button" class="li" data-doc="' + esc(d.DocId) + '"><div class="grow"><b>' + esc(d.DocNo) + '</b><div class="mu">' + esc(d.PartyName) + '</div><div class="mu">' + thDateTime(d.DocDate + (d.DocTime ? ' ' + d.DocTime : '')) + '</div></div>' +
      '<div class="r"><b>' + money(d.NetTotal) + '</b><br>' + docChip(d) + '</div></button>';
  }
  /** บิลที่รอรับเงิน + ปุ่มรับชำระ */
  function payRow(d) {
    return '<div class="card stk"><div class="row2"><div class="grow"><b>' + esc(d.PartyName) + '</b><div class="mu">' + esc(d.DocNo) + ' · ' + thDate(d.DocDate) + '</div></div><div class="big">' + money(d.NetTotal) + '</div></div><button class="btn grn block" data-col="' + esc(d.DocId) + '" type="button">' + ic('cash', 20) + ' รับชำระ</button></div>';
  }
  function bindDocRows() { $$('[data-doc]').forEach(function (b) { b.onclick = function () { go('bill', { id: b.getAttribute('data-doc') }); }; }); }
  VIEWS.bills = {
    shell: true, title: 'บิลวันนี้',
    render: function (el) {
      return docsQ({ docType: 'INV', dateFrom: today(), dateTo: today() }).then(function (l) {
        var ok = l.filter(function (d) { return d.Status !== 'CANCELLED'; });
        var P = S.view.params, unp = function (d) { return d.Status === 'APPROVED' && (!d.PaymentStatus || d.PaymentStatus === 'UNPAID') || (d.Status === 'QUEUED' && d.PaymentStatus !== 'COLLECTING'); }, que = function (d) { return d.Status === 'QUEUED' || d.Status === 'QERR'; };
        el.innerHTML = '<div class="stk">' + '<div class="row2"><div><div class="mu">ยอดรวม · ' + ok.length + ' บิล</div><div class="big">฿' + money(ok.reduce(function (s, d) { return s + num(d.NetTotal); }, 0)) + '</div></div><button class="btn sm" id="sum" type="button">' + ic('chart', 18) + ' สรุปยอด</button></div><div id="fc"></div><div id="bl" class="stk"></div></div>';
        $('#sum').onclick = function () { go('daySales'); };
        var draw = function () {
          var f = P.f || 'ALL', q = l.filter(function (d) { return f === 'ALL' || (f === 'U' ? unp(d) : que(d)); });
          $('#fc').innerHTML = fchips([['ALL', 'ทั้งหมด ' + l.length], ['U', 'ยังไม่รับเงิน ' + l.filter(unp).length], ['Q', 'รอส่ง ' + l.filter(que).length]], f);
          $$('#fc [data-f]').forEach(function (b) { b.onclick = function () { P.f = b.getAttribute('data-f'); draw(); }; });
          $('#bl').innerHTML = q.map(docRow).join('') || '<div class="empty-note">' + (l.length ? 'ไม่มีบิลในกลุ่มนี้' : 'วันนี้ยังไม่มีบิล') + '</div>';
          bindDocRows();
        };
        draw();
      });
    }
  };
  VIEWS.orders = {
    shell: true, title: 'ออเดอร์เดือนนี้',
    render: function (el) {
      return docsQ({ docType: 'SO', dateFrom: monthStart(), dateTo: today() }).then(function (l) {
        var P = S.view.params, w = function (d) { return ['PENDING', 'QUEUED', 'QERR'].indexOf(d.Status) >= 0; }, a = function (d) { return d.Status === 'APPROVED'; };
        el.innerHTML = '<div class="stk"><div id="fc"></div><div id="bl" class="stk"></div><div class="mu c">แตะออเดอร์เพื่อดูสถานะ หรือขอยกเลิก</div></div>';
        var draw = function () {
          var f = P.f || 'ALL', q = l.filter(function (d) { return f === 'ALL' || (f === 'W' ? w(d) : a(d)); });
          $('#fc').innerHTML = fchips([['ALL', 'ทั้งหมด ' + l.length], ['W', 'รออนุมัติ ' + l.filter(w).length], ['A', 'อนุมัติแล้ว ' + l.filter(a).length]], f);
          $$('#fc [data-f]').forEach(function (b) { b.onclick = function () { P.f = b.getAttribute('data-f'); draw(); }; });
          $('#bl').innerHTML = q.map(docRow).join('') || '<div class="empty-note">' + (l.length ? 'ไม่มีออเดอร์ในกลุ่มนี้' : 'เดือนนี้ยังไม่มีออเดอร์') + '</div>';
          bindDocRows();
        };
        draw();
      });
    }
  };
  // รายการสินค้าในบิล/ออเดอร์: โปร/ส่วนลด · ราคาก่อน VAT · รวม VAT รายสินค้า (ส่วนลดท้ายบิลเฉลี่ยตามยอดแต่ละรายการ)
  function billItemsHtml(d, items) {
    var vt = d.VatType || 'EX', rate = vt === 'NONE' ? 0 : num(d.VatRate || vatRate());
    var exOf = function (v) { return vt === 'IN' ? v * 100 / (100 + rate) : v; };
    var incOf = function (v) { return vt === 'EX' ? v * (1 + rate / 100) : v; };
    var sumLines = items.reduce(function (t, i) { return t + num(i.LineTotal); }, 0), hd = num(d.HeaderDiscountAmount);
    var share = sumLines ? Math.max(0, 1 - hd / sumLines) : 1;
    var pg = (S.promo && S.promo.groups) || {}, groups = {}, order = [];
    var rows = items.map(function (i) {
      var free = String(i.IsFree) === 'TRUE', dAmt = num(i.DiscountAmount), lt = num(i.LineTotal), net = lt * share;
      var pct = num(i.DiscountValue) || num(i.AutoDiscountPct), cf = (unitsOf(i.ProductCode)[0] || { f: 1 }).f || 1;
      if (i.PromoGroupId && !free) {
        var g = groups[i.PromoGroupId];
        if (!g) { g = groups[i.PromoGroupId] = { name: (pg[i.PromoGroupId] && pg[i.PromoGroupId].GroupName) || i.PromoGroupId, cases: 0, pct: 0, baht: 0 }; order.push(g); }
        g.cases += num(i.QtyBase) / cf; if (dAmt > 0 && i.DiscountType === 'BAHT') g.baht += dAmt; else if (dAmt > 0) g.pct = Math.max(g.pct, pct);
      }
      var sub = free ? '<span class="t-g">ของแถม</span>'
        : money(exOf(num(i.UnitPrice))) + '/' + esc(i.Unit) + (dAmt > 0 ? ' · <span class="t-r">ลด ' + (i.DiscountType === 'BAHT' ? money(dAmt) + ' บ.' : qfmt(pct) + '%') + '</span>' : '') +
          (vt !== 'NONE' ? ' · ก่อน VAT ' + money(exOf(net)) : '');
      return '<div class="bl"><div class="bl1"><span class="bln">' + esc(i.ProductName) + '</span><span class="blq">' + qfmt(i.Qty) + ' ' + esc(i.Unit) + '</span>' +
        '<span class="bla">' + money(incOf(net)) + '</span></div><div class="bl2">' + sub + '</div></div>';
    }).join('');
    var promo = order.length ? '<div class="card bpromo"><div class="muted small">โปรที่ร้านได้รับ</div>' + order.map(function (g) {
      return '<div class="between small"><span class="bln">' + esc(g.name) + '</span><b>' + qfmt(Math.round(g.cases * 100) / 100) + ' หีบ → ' + (g.pct ? 'ลด ' + qfmt(g.pct) + '%' : g.baht ? 'ลด ' + money(g.baht) + ' บ.' : 'ยังไม่ได้ส่วนลด') + '</b></div>';
    }).join('') + (hd ? '<div class="between small"><span>ส่วนลดร้าน</span><b>' + (d.HeaderDiscountType !== 'BAHT' ? 'ลด ' + qfmt(d.HeaderDiscountValue) + '%' : money(hd) + ' บ.') + '</b></div>' : '') + '</div>' : '';
    var beforeVat = num(d.AfterDiscount) - (vt === 'IN' ? num(d.VatAmount) : 0);
    return promo + '<div class="card"><div class="bl1 blh"><h3 class="bln" style="margin:0">รายการสินค้า (' + items.length + ')</h3><span class="blq">จำนวน</span><span class="bla">' + (vt === 'NONE' ? 'ยอดสุทธิ' : 'รวม VAT') + '</span></div>' + rows +
      '<div class="tot" style="margin-top:8px"><div><span class="muted">รวมราคาสินค้า</span><span>' + money(d.SubTotal) + '</span></div>' +
      (num(d.LineDiscountTotal) ? '<div><span class="muted">ส่วนลดโปร</span><span>-' + money(d.LineDiscountTotal) + '</span></div>' : '') +
      (hd ? '<div><span class="muted">ส่วนลดร้าน</span><span>-' + money(hd) + '</span></div>' : '') +
      (vt !== 'NONE' ? '<div><span class="muted">ก่อน VAT</span><span>' + money(beforeVat) + '</span></div><div><span class="muted">VAT ' + qfmt(rate) + '%</span><span>' + money(d.VatAmount) + '</span></div>' : '') +
      '<div class="grand"><span>รวมทั้งสิ้น</span><span>' + money(d.NetTotal) + '</span></div></div></div>';
  }
  VIEWS.bill = {
    shell: true, title: function (p) { return p && p.flow ? 'ออกบิลแล้ว' : 'รายละเอียด'; },
    render: function (el, p) {
      return Promise.all([api('apiDocGet', p.id), loadCatalog(false, true).catch(function () { return null; })]).then(function (r0) {
        var r = r0[0], d = r.doc, items = r.items || [], local = d.Status === 'QUEUED' || d.Status === 'QERR';
        var lp = local && canLocalPrint(d), printed = printsOf(d), unpaid = !d.PaymentStatus || d.PaymentStatus === 'UNPAID', canPay = isVan() && d.DocType === 'INV' && unpaid && (local || (d.Status === 'APPROVED' && d.CancelReqStatus !== 'PENDING'));
        var maxCopy = kit() ? kit().d.maxCopy : (S.boot.settings || {}).REPRINT_MAX, noCopy = printed && maxCopy !== undefined && maxCopy !== '' && printed > num(maxCopy);
        var flow = p.flow && isVan() && d.DocType === 'INV' && (local || d.Status === 'APPROVED'), no0 = d.DocNo === 'รอส่ง' ? (d.DocType === 'SO' ? 'ออเดอร์รอส่ง' : 'บิลรอส่ง') : d.DocNo;
        head(flow ? 'ออกบิลแล้ว' : no0, d.PartyName);
        var act = r.actions || {}, no = (r.approvals || []).filter(function (h) { return h.Action === 'CANCEL_NO'; }).pop();
        var steps = d.DocType === 'RT'
          ? [['ส่งใบรับคืน', true], ['บัญชีอนุมัติ / รับของเข้าสต็อก', d.Status === 'APPROVED'], ['ออกใบลดหนี้', (r.children || []).some(function (x) { return x.DocType === 'CN'; })]]
          : d.DocType === 'SO'
          ? [['ส่งออเดอร์', true], ['แอดมินอนุมัติ', d.Status === 'APPROVED' || d.FulfillStatus], ['ออกใบกำกับ/ส่งของ', !!(r.children || []).length]]
          : [['ออกบิล', true], ['รับชำระจากร้าน', ['COLLECTING', 'PARTIAL', 'PAID'].indexOf(d.PaymentStatus) >= 0], ['บัญชียืนยันรับชำระ', d.PaymentStatus === 'PAID']];
        if (flow) {
          var nv = unpaid ? null : nextVisit(d.PartyId), tick = '<span class="t-g">' + ic('check', 22) + '</span>', stp = function (n, t, s, b, off) { return '<div class="stp ' + (off ? 'off' : 'act') + '"><span class="no">' + n + '</span><div class="grow"><b>' + t + '</b><div class="mu">' + s + '</div>' + (b || '') + '</div></div>'; };
          el.innerHTML = '<div class="stk">' + doneBox(esc(no0), '฿' + money(d.NetTotal)) + (d.NoExpress === 'TRUE' ? '<div><span class="chip">คลังสำรอง</span></div>' : '') +
            (d.Status === 'QERR' ? '<div class="note rn">ส่งไม่สำเร็จ: ' + esc(d.QueueError || '') + '</div><button class="btn block" id="obq" type="button">ดูรายการรอส่ง</button>' : local ? '<div class="note">' + (lp ? 'บิลนี้เก็บไว้ในเครื่อง พิมพ์ให้ร้านได้เลย ระบบจะส่งเข้าหลังบ้านให้เองเมื่อมีสัญญาณ' : 'ไม่มีสัญญาณ — บิลนี้เก็บไว้ในเครื่อง ระบบจะส่งและออกเลขที่ให้เอง') + '</div>' : '') +
            (local && !lp ? stp(1, 'พิมพ์ใบส่งสินค้าชั่วคราว', 'บิลตัวจริงพิมพ์ได้เมื่อส่งสำเร็จ', '<button class="btn block" id="tmp" type="button">' + ic('print', 20) + ' พิมพ์ใบชั่วคราว</button>')
              : printed ? '<div class="li">' + tick + '<div class="grow"><b>พิมพ์' + (printed > 1 ? 'สำเนา' : 'ต้นฉบับ') + 'แล้ว</b><div class="mu">' + (noCopy ? 'พิมพ์ครบจำนวนแล้ว' : 'พิมพ์สำเนาได้' + (maxCopy !== undefined && maxCopy !== '' ? 'อีก ' + (num(maxCopy) + 1 - printed) + ' ใบ' : '')) + '</div></div>' + (noCopy ? '' : '<button class="btn sm" id="prt" type="button">สำเนา</button>') + '</div>'
              : stp(1, 'พิมพ์บิลให้ร้าน', 'ต้นฉบับพิมพ์ได้ 1 ใบ ตรวจกระดาษก่อนกด', '<button class="btn pri block" id="prt" type="button">' + ic('print', 20) + ' พิมพ์ต้นฉบับ</button>')) +
            (canPay ? stp(2, 'รับเงิน ฿' + money(d.NetTotal), 'เลือกวิธีที่ร้านจ่าย', '<div class="tw">' + [['cashB', 'cash', 'เงินสด', 'CASH'], ['qrB', 'qr', 'โอน / QR', 'TRANSFER']].map(function (b) { return '<button class="btn ' + (b[3] === (d.PaymentType === 'TRANSFER' ? 'TRANSFER' : 'CASH') ? 'grn' : 'gno') + '" id="' + b[0] + '" type="button">' + ic(b[1], 20) + ' ' + b[2] + '</button>'; }).join('') + '</div>')
              : unpaid ? '<div class="note">บิลนี้รอแอดมินตัดสินเรื่องยกเลิก ยังรับเงินไม่ได้</div>' : '<div class="li">' + tick + '<div class="grow"><b>' + (p.paid === 'CASH' ? 'รับเงินสดแล้ว' : p.paid === 'QR' ? 'รับโอน / QR แล้ว' : 'รับเงินแล้ว') + '</b><div class="mu">' + (d.PaymentStatus === 'PAID' ? 'บัญชียืนยันแล้ว' : local ? 'จะส่งพร้อมบิลเมื่อมีสัญญาณ' : 'รอบัญชียืนยัน') + '</div></div></div>') +
            (unpaid ? stp(3, 'ไปร้านถัดไป', 'กดได้เมื่อรับเงินแล้ว', '', true) : nv ? nextCard(nv, '<button type="button" class="btn inv" id="nxGo">' + ic('nav', 22) + ' ไปร้านถัดไป</button>') : '') +
            (unpaid ? '' : '<button class="btn block" id="gohome" type="button">กลับหน้าแรก</button>') + '<button class="btn block nob" id="det" type="button">ดูรายการในบิล</button></div>';
          $('#det').onclick = function () { go('bill', { id: d.DocId }); };
          if ($('#gohome')) $('#gohome').onclick = home;
          if ($('#nxGo')) $('#nxGo').onclick = function () { S.stack = [{ name: 'home', params: {} }]; S.view = { name: 'customer', params: { id: nv.id } }; render(); };
          if ($('#cashB')) $('#cashB').onclick = function () {
            confirmBox('รับเงินสดครบแล้ว?', '<div>' + esc(d.PartyName) + '</div><div class="xlt">฿' + money(d.NetTotal) + '</div>', 'รับเงินแล้ว', 'ยังไม่ได้รับ', 'grn').then(function (y) { if (y) takeMoney(d, 'CASH'); });
          };
          if ($('#qrB')) $('#qrB').onclick = function () { go('collect', { invId: d.DocId, kind: 'QR' }); };
        } else {
          var a = '', two = '';
          if (local) a += d.Status === 'QERR' ? '<div class="note rn">ส่งไม่สำเร็จ: ' + esc(d.QueueError || '') + '</div><button class="btn block" id="obq" type="button">ดูรายการรอส่ง</button>'
            : '<div class="note">ยังไม่มีสัญญาณ — ' + (d.DocType === 'SO' ? 'ออเดอร์' : 'บิล') + 'นี้บันทึกไว้ในเครื่อง ระบบจะส่ง' + (lp ? '' : 'และออกเลขที่') + 'ให้เองเมื่อมีสัญญาณ</div>';
          if (canPay) a += '<button class="btn grn block xl" id="col" type="button">' + ic('cash', 22) + ' รับชำระบิลนี้</button>';
          if (local && !lp && d.DocType === 'INV') a += '<button class="btn block" id="tmp" type="button">' + ic('print', 18) + ' พิมพ์ใบส่งสินค้าชั่วคราว</button><div class="mu c">บิลตัวจริงพิมพ์ได้เมื่อส่งสำเร็จ</div>';
          if (isVan() && d.DocType === 'INV' && (d.Status === 'APPROVED' || lp)) a += noCopy ? '<div class="note">พิมพ์บิลนี้ครบจำนวนแล้ว</div>' : '<button class="btn pri block" id="prt" type="button">' + ic('print', 20) + ' ' + (printed ? 'พิมพ์ซ้ำ (สำเนา)' : 'พิมพ์บิล (ต้นฉบับ)') + '</button>';
          if (d.DocType === 'INV' && d.Status === 'APPROVED' && d.CancelReqStatus !== 'PENDING') two += '<button class="btn s2" id="srt" type="button">' + ic('undo', 18) + ' ร้านขอคืนสินค้า</button>';
          if (act.cancelRequest) two += '<button class="btn red s2" id="creq" type="button">' + ic('x', 18) + ' ' + (d.DocType === 'SO' ? 'ขอยกเลิกออเดอร์' : d.DocType === 'INV' ? 'ขอยกเลิกบิล' : 'ขอยกเลิกใบนี้') + '</button>';
          if (d.CancelReqStatus === 'PENDING' && d.Status !== 'CANCELLED') a += '<div class="note">ส่งคำขอยกเลิกแล้ว รอแอดมินอนุมัติ<br>เหตุผล: ' + esc(d.CancelReqReason || '') + '</div>';
          else if (d.CancelReqStatus === 'REJECTED' && d.Status !== 'CANCELLED') a += '<div class="note rn">แอดมินไม่อนุมัติให้ยกเลิก' + (no && no.Reason ? ': ' + esc(no.Reason) : '') + '</div>';
          el.innerHTML = '<div class="stk">' + (p.sent ? doneBox(d.DocType === 'RT' ? 'ส่งใบรับคืนแล้ว' : local ? 'บันทึกออเดอร์แล้ว' : 'ส่งออเดอร์แล้ว', '฿' + money(d.NetTotal)) : '') +
            '<div class="card stk"><div class="row2"><div class="mu">' + esc(d.PartyId) + ' · ' + thDateTime(d.DocDate + (d.DocTime ? ' ' + d.DocTime : '')) + '</div><div>' + docChip(d) + (d.NoExpress === 'TRUE' ? ' <span class="chip">คลังสำรอง</span>' : '') + '</div></div>' +
            (d.Status === 'CANCELLED' ? '<div class="note rn">เอกสารนี้ถูกยกเลิก' + (d.Reason ? ': ' + esc(d.Reason) : '') + '</div>' : tlHtml(steps)) + '</div>' + billItemsHtml(d, items) +
            (d.DocType === 'RT' && d.Status === 'PENDING' ? '<div class="note">ของยังไม่เข้าสต็อกจนกว่าบัญชีจะอนุมัติ</div>' : '') + '<div id="acts" class="stk">' + a + (two ? '<div class="tw">' + two + '</div>' : '') + '</div></div>';
        }
        if ($('#srt')) $('#srt').onclick = function () { go('shopReturn', { invId: d.DocId }); };
        if ($('#creq')) $('#creq').onclick = function () { askCancel(d); };
        if ($('#obq')) $('#obq').onclick = function () { go('outbox'); };
        if ($('#tmp')) $('#tmp').onclick = function () {
          printHtml(slipHtml('ใบส่งสินค้า (ชั่วคราว) — ยังไม่ใช่ใบกำกับภาษี', ['สินค้า', 'จำนวน', 'เงิน'], items.map(function (i) {
            return [esc(i.ProductCode) + ' ' + esc(i.ProductName), qfmt(i.Qty) + ' ' + esc(i.Unit), money(i.LineTotal)];
          }).concat(num(d.HeaderDiscountAmount) ? [['ส่วนลดร้าน', '', '-' + money(d.HeaderDiscountAmount)]] : [])
            .concat(d.VatType === 'EX' ? [['ก่อน VAT', '', money(d.AfterDiscount)], ['VAT ' + qfmt(d.VatRate) + '%', '', money(d.VatAmount)]] : [])
            .concat([['<b>รวมทั้งสิ้น</b>', '', '<b>' + money(d.NetTotal) + '</b>'], ['ร้าน: ' + esc(d.PartyName), '', '']]), 'รอออกเลขที่'), 'temp_' + d.DocDate);
        };
        if ($('#prt')) $('#prt').onclick = function () {
          var n = printsOf(d);
          confirmBox(n ? 'พิมพ์สำเนา' : 'พิมพ์ต้นฉบับ', (n ? 'บิลนี้พิมพ์ไปแล้ว ' + n + ' ครั้ง ครั้งนี้จะออกเป็น <b>สำเนา</b>' : 'ครั้งนี้จะออกเป็น <b>ต้นฉบับ</b> ซึ่งพิมพ์ได้ใบเดียว') +
            ' และนับทันทีที่กดต่อ<br>ตรวจกระดาษในเครื่องให้พร้อมก่อน', 'พิมพ์ต่อ').then(function (y) { if (y) printBill(d, items).then(function () { render(); }); });
        };
        if ($('#col')) $('#col').onclick = function () { go('collect', { invId: d.DocId }); };

      });
    }
  };

  // ---------------------------------------------------------------- collect (van)
  VIEWS.collectList = {
    shell: true, title: 'รับชำระเงิน',
    render: function (el) {
      return fastRead('apiCollectPending').then(function (l) {
        el.innerHTML = '<div class="stk">' + (l.map(payRow).join('') || '<div class="note gn">' + ic('check', 18) + ' ไม่มีบิลค้างรับชำระ</div>') + '</div>';
        $$('[data-col]').forEach(function (b) { b.onclick = function () { go('collect', { invId: b.getAttribute('data-col') }); }; });
      });
    }
  };
  /** บันทึกรับชำระเต็มบิล (กันกดซ้ำบิลเดิม) แล้วไปหน้าบิลที่เสร็จแล้ว */
  function takeMoney(d, kind, x) {
    if (S.paying) return; S.paying = d.DocId; x = x || {};
    var net = num(d.NetTotal), pay = { Kind: kind, Amount: net }, clref = newRef(), queued = false, end = function () { S.paying = ''; };
    if (kind === 'QR') { pay.PayerName = x.payer; pay.RefNo = x.ref; }
    var payload = { ClientRef: clref, PartyId: d.PartyId, lines: [{ Kind: 'INV', RefDocId: d.DocId, Amount: net }, pay] };
    return send('apiCollectionSave', [payload, { submit: true }], { ref: clref, kind: 'CL', dep: isLocalId(d.DocId) ? d.DocId.substring(2) : '',
      local: { inv: d.DocId }, label: 'รับชำระ ' + d.PartyName + ' ฿' + money(net) }).then(function (r) {
      queued = !!r.queued;
      if (kind !== 'QR' || !x.slip) return r;
      return send('apiDocUpload', [queued ? 'L:' + clref : r.data.DocId, 'slip_' + clref + '.jpg', 'image/jpeg', x.slip.split(',')[1], 'SLIP'],
        { kind: 'UPLOAD', dep: queued ? clref : '', label: 'สลิปโอนเงิน ' + d.PartyName }).then(function (u) { if (u.queued) queued = true; return r; },
        function (e) { toast('รับเงินแล้ว แต่ส่งรูปสลิปไม่สำเร็จ: ' + errText(e) + ' — แจ้งบัญชี', true); return r; });
    }).then(function (r) {
      end();
      toast(queued ? 'บันทึกรับชำระไว้ในเครื่องแล้ว จะส่งให้เองเมื่อมีสัญญาณ' : 'รับชำระแล้ว (' + r.data.DocNo + ')');
      S.stack = [{ name: 'home', params: {} }]; S.view = { name: 'bill', params: { id: d.DocId, flow: true, paid: kind } }; render();
    }).catch(function (e) { end(); fail(e); });
  }
  VIEWS.collect = {
    shell: true, title: function (p) { return p && p.kind === 'QR' ? 'รับโอน / QR' : 'รับชำระเงิน'; },
    render: function (el, p) {
      return api('apiDocGet', p.invId).then(function (r) {
        var d = r.doc, net = num(d.NetTotal), st = { kind: p.kind || (d.PaymentType === 'TRANSFER' ? 'QR' : 'CASH'), slip: null, payer: d.PartyName, ref: '' };
        head(null, d.PartyName);
        if (d.PaymentStatus && d.PaymentStatus !== 'UNPAID') { el.innerHTML = '<div class="note gn">' + ic('check', 18) + ' บิล ' + esc(d.DocNo) + ' รับเงินแล้ว</div>'; return; }
        var draw = function () {
          el.innerHTML = '<div class="stk"><div class="card"><div class="mu">บิล ' + esc(d.DocNo) + ' · ' + esc(d.PartyName) + '</div><div class="xlt">฿' + money(net) + '</div></div>' +
            (p.kind ? '' : '<div class="sec">ร้านจ่ายด้วย</div><div class="sg">' + [['CASH', 'เงินสด'], ['QR', 'โอน / QR']].map(function (o) {
              return '<button type="button" data-k="' + o[0] + '" class="' + (st.kind === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>') +
            (st.kind === 'QR' ? '<button class="slipb' + (st.slip ? ' has' : '') + '" id="slip" type="button">' + (st.slip ? '<img class="photo" src="' + st.slip + '" alt=""><b>แตะเพื่อเปลี่ยนรูป</b>' : ic('cam', 40) + '<b>แนบสลิป (ไม่บังคับ)</b><span class="mu">ไม่มีสลิปก็กดยืนยันได้เลย</span>') + '</button>' +
              '<label class="f"><span>ชื่อผู้โอน</span><input class="input" id="payer" value="' + esc(st.payer) + '"></label><label class="f"><span>เลขอ้างอิงในสลิป (ถ้ามี)</span><input class="input" id="ref" value="' + esc(st.ref) + '"></label>' : '') +
            '<button class="btn grn block xl" id="ok" type="button">' + (st.kind === 'QR' ? 'ยืนยันรับเงิน' : 'รับเงินสดแล้ว ฿' + money(net)) + '</button><div class="mu c">บัญชีตรวจยืนยันที่หลังบ้านอีกครั้ง</div></div>';
          var keep = function () { if ($('#payer')) { st.payer = $('#payer').value; st.ref = $('#ref').value; } };
          $$('[data-k]').forEach(function (b) { b.onclick = function () { keep(); st.kind = b.getAttribute('data-k'); draw(); }; });
          if ($('#slip')) $('#slip').onclick = function () { pickPhoto().then(function (f) { return shrinkImage(f, 1400); }).then(function (u) { keep(); st.slip = u; draw(); }).catch(function (e) { toast(e.message, true); }); };
          $('#ok').onclick = function () {
            keep();
            takeMoney(d, st.kind, { slip: st.slip, payer: st.payer.trim(), ref: st.ref.trim() });
          };
        };
        draw();
      });
    }
  };

  // ---------------------------------------------------------------- van stock / load / return / day summary
  VIEWS.stock = {
    shell: true, title: 'สต็อกบนรถ',
    render: function (el) {
      var wh = vanPick();
      return Promise.all([loadCatalog(), fastRead('apiStockOnHand', [wh])]).then(function (r) {
        var q = r[1].qty || {};
        var rows = S.cat.filter(function (p) { return q[p.ProductCode] && q[p.ProductCode][0] > 0; });
        var tot = rows.reduce(function (s0, p) { return s0 + (num(q[p.ProductCode][0]) / (unitsOf(p.ProductCode)[0] || { f: 1 }).f); }, 0);
        // มูลค่า = ราคาขายก่อน VAT (ไม่ใช่ต้นทุน) · ของแถมไม่มีมูลค่า
        var inVat = (S.boot.settings || {}).DEFAULT_VAT_TYPE === 'IN', valOf = function (p) {
          if (isPrem(p) || !num(p.PricePerCase) || !num(p.CaseQty)) return 0;
          var v = num(p.PricePerCase) * num(q[p.ProductCode][0]) / num(p.CaseQty); return r2(inVat ? v * 100 / (100 + vatRate()) : v);
        }, valT = function (p) { return isPrem(p) ? 'ของแถม' : valOf(p) ? '฿' + money(valOf(p)) : 'ยังไม่มีราคา'; };
        var worth = r2(rows.reduce(function (t, p) { return t + valOf(p); }, 0));
        head('สต็อกบนรถ', S.boot.user.FullName + ' · ' + vanName(wh));
        var mainWh = wh === S.boot.user.VanWarehouseId;
        el.innerHTML = '<div class="stk">' + vanChips(wh) + pair('ของบนรถ', rows.length + ' รายการ', 'ประมาณ', Math.floor(tot) + ' หีบ') +
          '<div class="card"><div class="mu">มูลค่าของบนรถ (ราคาขายก่อน VAT)</div><div class="xlt" id="worth">฿' + money(worth) + '</div></div>' +
          (!mainWh ? '<div class="note">ของในคลังนี้ แอดมินเป็นคนปรับยอดเข้าให้</div>' : '<div class="tw"><button class="btn pri" id="ld" type="button">' + ic('box', 20) + ' ขอโหลด</button><button class="btn" id="rt" type="button">' + ic('truck', 20) + ' คืนคลัง</button></div>') +
          '<div class="sticky"><div class="sbox">' + ic('search', 18) + '<input class="input" id="sq" placeholder="ค้นหาสินค้าบนรถ"></div></div><div class="stk" id="sl"></div>' +
          '<button class="btn block" id="pr" type="button">' + ic('print', 18) + ' พิมพ์ใบสต็อกคงเหลือ</button></div>';
        bindVanChips(el, function (id) { S.vanSel = id; render(); });
        var drawS = function () {
          var k = $('#sq').value.trim().toLowerCase();
          var l = rows.filter(function (p) { return !k || (p.ProductCode + ' ' + p.NameTh).toLowerCase().indexOf(k) >= 0; });
          $('#sl').innerHTML = l.length ? l.map(function (p) {
            return '<div class="li"><div class="grow"><b>' + esc(p.NameTh) + '</b><div class="mu">' + esc(p.ProductCode) + '</div></div>' +
              '<div class="qtag">' + esc(qtyText(p.ProductCode, q[p.ProductCode][0])) + '<div class="mu">' + valT(p) + '</div></div></div>';
          }).join('') : '<div class="empty-note">' + (rows.length ? 'ไม่พบสินค้า' : 'ไม่มีสินค้าบนรถ') + '</div>';
        };
        $('#sq').oninput = debounce(drawS, 120); drawS();
        if ($('#ld')) $('#ld').onclick = function () { go('loadReq'); };
        if ($('#rt')) $('#rt').onclick = function () { go('returnReq'); };
        $('#pr').onclick = function () {
          printHtml(slipHtml('สต็อกคงเหลือ ' + vanName(wh), ['สินค้า', 'คงเหลือ'], rows.map(function (p) {
            return [esc(p.ProductCode) + ' ' + esc(p.NameTh), esc(qtyText(p.ProductCode, q[p.ProductCode][0])) + '<br>' + (isPrem(p) ? 'แถม' : money(valOf(p)))];
          }).concat([['<b>มูลค่ารวม (ราคาขายก่อน VAT)</b>', '<b>' + money(worth) + '</b>']])), 'stock_' + today());
        };
      });
    }
  };
  function loadView(kind) {
    return {
      shell: true, title: kind === 'VL' ? 'ขอโหลดสินค้าขึ้นรถ' : 'ขอคืนสินค้าจากรถ',
      render: function (el) {
        var sel = {}, filt = kind === 'VU' ? 'ONCAR' : 'ALL';   // sel[code][unit] = qty
        var wh = S.boot.user.VanWarehouseId;
        return Promise.all([loadCatalog(), wh ? (kind === 'VL' ? fastRead('apiStockOnHand', [wh]) : api('apiStockOnHand', wh)).catch(function () { return null; }) : Promise.resolve(null)]).then(function (r) {
          var stock = r[1] && r[1].qty ? r[1].qty : {};
          var onCar = function (c) { return num((stock[c] || [0])[0]); };
          var picked = function (c) { var o = sel[c] || {}; return Object.keys(o).some(function (u) { return o[u] > 0; }); };
          var opened = {};
          var baseSel = function (c) { return Object.keys(sel[c] || {}).reduce(function (t, u) { return t + baseOf(c, u, sel[c][u]); }, 0); };
          el.innerHTML = '<div class="sell-pad">' + (kind === 'VU' ? '<div class="note" style="margin-bottom:8px">แสดงเฉพาะของที่มีบนรถ คืนเกินที่มีไม่ได้</div>' : '') +
            '<div class="sticky"><div class="sbox">' + ic('search', 18) + '<input class="input" id="ps" placeholder="' + (kind === 'VU' ? 'ค้นหาสินค้าบนรถ' : 'ค้นหารหัส หรือชื่อสินค้า') + '"></div><div id="lf"></div></div>' +
            '<div class="stk"><div id="ls" class="stk"></div>' + (kind === 'VU' ? '<button class="btn block" id="allb" type="button">คืนทั้งหมดบนรถ</button>' : '') + '</div></div>' +
            '<div class="sellbar"><div class="grow"><div class="mu" id="lc">ยังไม่ได้เลือก</div><div class="sbTot" id="lc2">0 หีบ</div></div>' +
            '<button class="btn pri" id="go" type="button">ส่งคำขอ</button></div>';
          var bar = function () {
            var n = 0, cs = 0;
            Object.keys(sel).forEach(function (c) { if (picked(c)) { n++; cs += baseSel(c) / ((unitsOf(c)[0] || { f: 1 }).f || 1); } });
            $('#lc').textContent = n ? 'เลือก ' + n + ' รายการ · ประมาณ' : 'ยังไม่ได้เลือก';
            $('#lc2').textContent = qfmt(Math.round(cs * 100) / 100) + ' หีบ';
            $('#lf').innerHTML = fchips((kind === 'VU' ? [] : [['ALL', 'ทั้งหมด']]).concat([['ONCAR', 'มีบนรถ'], ['PICKED', 'เลือกแล้ว ' + n]]), filt);
            $$('#lf [data-f]').forEach(function (b) { b.onclick = function () { filt = b.getAttribute('data-f'); draw(); }; });
          };
          var setQ = function (c, u, v) {
            sel[c] = sel[c] || {}; var old = num(sel[c][u]); sel[c][u] = Math.max(0, Math.floor(num(v)));
            if (kind === 'VU' && baseSel(c) > onCar(c) + 1e-6) {                 // คืนเกินของบนรถไม่ได้
              var f = baseOf(c, u, 1); sel[c][u] = 0; sel[c][u] = Math.max(0, Math.floor((onCar(c) - baseSel(c)) / f + 1e-6));
              if (sel[c][u] !== old || num(v) > old) toast('บนรถมีแค่ ' + qtyText(c, onCar(c)) + ' คืนเกินไม่ได้', true);
            }
            var inp = $('[data-u="' + c + '|' + u + '"]'); if (inp) inp.value = sel[c][u] || '';
            bar();
          };
          var bindL = function (root) {
            $$('[data-p]', root).forEach(function (b) { b.onclick = function () {
              var c = b.getAttribute('data-p'), y = window.scrollY; opened[c] = 1; draw(); window.scrollTo(0, y);
            }; });
            $$('[data-rm]', root).forEach(function (b) { b.onclick = function () { var c = b.getAttribute('data-rm'), y = window.scrollY; delete opened[c]; delete sel[c]; draw(); window.scrollTo(0, y); }; });
            $$('[data-st]', root).forEach(function (b) { b.onclick = function () { var a = b.getAttribute('data-st').split('|'); setQ(a[0], a[1], num((sel[a[0]] || {})[a[1]]) + num(a[2])); }; });
            $$('[data-u]', root).forEach(function (inp) {
              inp.onfocus = function () { inp.select(); };
              inp.onchange = function () { var a = inp.getAttribute('data-u').split('|'); setQ(a[0], a[1], inp.value); };
            });
          };
          var draw = function () {
            var k = $('#ps').value.trim().toLowerCase();
            var l = S.cat.filter(function (p) {
              if (k && (p.ProductCode + ' ' + p.NameTh).toLowerCase().indexOf(k) < 0) return false;
              if ((filt === 'ONCAR' || kind === 'VU') && !onCar(p.ProductCode)) return false;
              if (filt === 'PICKED' && !picked(p.ProductCode)) return false;
              return true;
            });
            var more = l.length > 120; l = l.slice(0, 120);
            $('#ls').innerHTML = l.length ? l.map(function (p) {
              var c = p.ProductCode, oc = onCar(c);
              return itemRow({ id: c, name: esc(p.NameTh), meta: esc(c) + (oc ? ' · บนรถ ' + esc(qtyText(c, oc)) : ''), units: unitsOf(c), open: opened[c] || picked(c), q: sel[c] });
            }).join('') + (more ? '<div class="mu c">แสดง 120 รายการแรก พิมพ์ค้นหาเพื่อหาสินค้าอื่น</div>' : '')
              : '<div class="empty-note">' + (filt === 'PICKED' ? 'ยังไม่ได้เลือกสินค้า' : filt === 'ONCAR' ? 'ไม่มีสินค้าบนรถ' + (k ? 'ที่ตรงกับคำค้น' : '') : 'ไม่พบสินค้า') + '</div>';
            bindL($('#ls')); bar();
          };
          $('#ps').oninput = debounce(draw, 120);
          if ($('#allb')) $('#allb').onclick = function () {
            confirmBox('คืนทั้งหมดบนรถ', 'ใส่จำนวนทุกรายการที่มีบนรถให้ แล้วแก้ได้ก่อนส่ง', 'ใส่ทั้งหมด').then(function (y) {
              if (!y) return;
              S.cat.forEach(function (p) { var c = p.ProductCode; if (onCar(c) > 0) { sel[c] = {}; splitBase(c, onCar(c)).forEach(function (x) { sel[c][x.unit] = x.qty; }); } });
              draw();
            });
          };
          $('#go').onclick = function () {
            var ls = [], over = [];
            Object.keys(sel).forEach(function (c) { Object.keys(sel[c]).forEach(function (u) { if (sel[c][u] > 0) ls.push({ ProductCode: c, Unit: u, Qty: sel[c][u] }); }); });
            if (!ls.length) { toast('ยังไม่ได้ใส่จำนวนสินค้า', true); return; }
            if (kind === 'VU') Object.keys(sel).forEach(function (c) {
              var b = 0; Object.keys(sel[c]).forEach(function (u) { b += baseOf(c, u, sel[c][u]); });
              if (b > onCar(c)) over.push(S.catMap[c].NameTh);
            });
            if (over.length) { toast('คืนเกินของที่มีบนรถ: ' + over.slice(0, 3).join(', '), true); return; }
            var doc = kind === 'VL' ? { DocType: 'VL', ToWarehouseId: wh, Reason: 'LOAD', lines: ls } : { DocType: 'VU', WarehouseId: wh, Reason: 'RETURN', lines: ls };
            doc.ClientRef = newRef();
            send('apiDocSave', [doc, { submit: true }], { ref: doc.ClientRef, kind: kind, local: { items: ls.map(function (l) { return { ProductCode: l.ProductCode, QtyBase: baseOf(l.ProductCode, l.Unit, l.Qty) }; }) }, label: (kind === 'VL' ? 'ขอโหลดสินค้า ' : 'ขอคืนสินค้า ') + ls.length + ' รายการ' }).then(function (sr) {
              var r = sr.queued ? { DocNo: 'รอส่ง' } : sr.data;
              toast(sr.queued ? 'ไม่มีสัญญาณ — บันทึกคำขอไว้ในเครื่องแล้ว จะส่งให้เองเมื่อมีสัญญาณ' : 'ส่งคำขอ ' + r.DocNo + ' แล้ว รอแอดมินอนุมัติ');
              printHtml(slipHtml(kind === 'VL' ? 'ใบขอโหลดสินค้า' : 'ใบขอคืนสินค้า', ['สินค้า', 'จำนวน'], ls.map(function (l) {
                return [esc(l.ProductCode) + ' ' + esc(S.catMap[l.ProductCode].NameTh), l.Qty + ' ' + esc(l.Unit)];
              }), r.DocNo), r.DocNo, true);
              back();
            }).catch(fail);
          };
          draw();
        });
      }
    };
  }
  VIEWS.loadReq = loadView('VL');
  VIEWS.returnReq = loadView('VU');
  // ---------------------------------------------------------------- ปิดรถแวน: นับเงิน + นับของ แล้วส่งให้บัญชียืนยัน
  function vanDay(fresh) { return isVan() ? (fresh === true ? api('apiVanDay') : fastRead('apiVanDay')).catch(function () { return null; }) : Promise.resolve(null); }
  /** ขายได้ไหมตามสถานะปิดรถ: null = ขายได้ */
  function vanBlock(v) {
    if (!isVan() || !v) return null;
    var t = today(), same = v.day === t;
    if (same && v.unblocked) return null;
    if (same && v.closedToday) return { kind: 'closed', text: 'ปิดรถของวันนี้แล้ว ขายต่อไม่ได้' };
    if (!v.block) return null;
    var old = localDocs('INV').filter(function (x) { return x.local.doc.DocDate < t; })[0];
    var need = same ? v.needClose : (v.needClose || (v.openBills ? v.day : ''));                 // วันใหม่แต่ยังไม่มีสัญญาณ → ดูจากสถานะล่าสุดในเครื่อง
    need = need || (old ? old.local.doc.DocDate : '');
    return need ? { kind: 'need', text: 'ยังไม่ได้ปิดรถวันที่ ' + thDate(need) + ' ต้องปิดก่อนจึงจะขายได้' + (S.offline ? ' (ต้องมีสัญญาณ)' : '') } : null;
  }
  var VCST = { SUBMITTED: ['รอบัญชียืนยัน', 'a'], CONFIRMED: ['บัญชียืนยันแล้ว', 'g'], RETURNED: ['ส่งกลับให้นับใหม่', 'r'] };
  VIEWS.daySummary = {
    shell: true, title: 'ปิดรถวันนี้',
    render: function (el) {
      if (obShow().length) {
        el.innerHTML = '<div class="stk"><div class="note rn">ยังมีรายการในเครื่องที่ส่งไม่เสร็จ ' + obShow().length + ' รายการ ต้องส่งให้ครบก่อนปิดรถ</div><button class="btn pri block xl" id="ob" type="button">ดูรายการรอส่ง</button></div>';
        $('#ob').onclick = function () { go('outbox'); };
        return;
      }
      return Promise.all([loadCatalog(), api('apiVanCloseData'), api('apiVanCloseList', {}), vanDay(true)]).then(function (r) {
        var d = r[1], hist = (r[2].items || []).slice(0, 7), vd = r[3];
        var histH = hist.length ? '<div class="sec">ใบปิดรถล่าสุด</div>' + hist.map(function (c) {
          return '<button type="button" class="li" data-vc="' + esc(c.ClosingId) + '"><div class="grow"><b>' + thDate(c.CloseDate) + '</b><div class="mu">' + (c.RemitAll ? 'โอนเข้าบริษัท ' : 'เงินสด ') + money(c.CashSubmitted) + (c.CashDiff ? ' (ต่าง ' + money(c.CashDiff) + ')' : '') + ' · ' + (c.StockDiffs ? 'ของไม่ตรง ' + c.StockDiffs + ' รายการ' : 'ของตรง') + '</div></div>' + chip(VCST, c.Status) + '</button>';
        }).join('') : '';
        var bindH = function () { $$('[data-vc]').forEach(function (b) { b.onclick = function () { go('vcView', { id: b.getAttribute('data-vc') }); }; }); };
        if (d.done) { el.innerHTML = '<div class="stk"><div class="note gn">' + ic('check', 18) + ' ส่งปิดรถวันที่ ' + thDate(d.date) + ' แล้ว</div>' + histH + '</div>'; bindH(); return; }
        if (d.unpaid.length || d.cancelWait.length) {
          el.innerHTML = '<div class="stk">' + (d.unpaid.length ? '<div class="must"><div class="tag">ต้องทำก่อนปิดรถ</div><div class="nm">รับชำระ ' + d.unpaid.length + ' บิล</div><button class="btn inv" id="gc" type="button">' + ic('cash', 22) + ' ไปรับชำระ</button></div>' : '') +
            (d.cancelWait.length ? '<div class="note rn">บิล ' + d.cancelWait.map(function (x) { return esc(x.DocNo); }).join(', ') + ' รอแอดมินตัดสินเรื่องยกเลิก ต้องรอผลก่อนปิดรถ</div><button class="btn block" id="again" type="button">ตรวจผลอีกครั้ง</button>' : '') + histH + '</div>';
          if ($('#gc')) $('#gc').onclick = function () { go('collectList'); };
          if ($('#again')) $('#again').onclick = render;
          bindH(); return;
        }
        // ที่นับไว้เก็บในเครื่อง ออกจากหน้านี้แล้วกลับมานับต่อได้
        var dk = 'vc.' + myId() + '.' + d.warehouseId, st = jget(dk, null);
        if (!st || st.date !== d.date || (vd && vd.returned && st.sent)) st = { date: d.date, ref: newRef(), cash: '', remit: '', cashNote: '', note: '', n: {}, why: {}, extra: [] };
        var save = function () { st.sent = false; jset(dk, st); };
        var whs = d.whs || [{ id: d.warehouseId, name: d.name }], multi = whs.length > 1, wn = {}; whs.forEach(function (w) { wn[w.id] = w.name; });
        var keyOf = function (wh, c) { return !wh || wh === d.warehouseId ? c : wh + '~' + c; }, codeOf = function (k) { return k.split('~').pop(); }, whOf = function (k) { return k.indexOf('~') < 0 ? d.warehouseId : k.split('~')[0]; };
        var sys = {}; d.items.forEach(function (x) { x.k = keyOf(x.wh, x.code); sys[x.k] = x; });
        st.extra = st.extra.filter(function (c) { return !sys[c]; });
        var rows = function () { return d.items.concat(st.extra.map(function (c) { return { k: c, code: codeOf(c), name: (S.catMap[codeOf(c)] || {}).NameTh || codeOf(c), system: 0, extra: true }; }))
          .map(function (x, i) { return [whs.map(function (w) { return w.id; }).indexOf(whOf(x.k)), i, x]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (a) { return a[2]; }); };
        var counted = function (c) { var o = st.n[c]; if (!o || !Object.keys(o).some(function (u) { return o[u] !== ''; })) return sys[c] && !sys[c].system ? 0 : null; return Object.keys(o).reduce(function (t, u) { return t + baseOf(codeOf(c), u, Math.max(0, num(o[u]))); }, 0); };
        var sg = function (n) { return (n > 0 ? 'เกิน ' : 'ขาด '); };
        var pendT = [d.pending.RT ? 'ใบรับคืนจากร้าน ' + d.pending.RT + ' ใบ' : '', d.pending.VU ? 'ใบขอคืนคลัง ' + d.pending.VU + ' ใบ' : ''].filter(Boolean).join(' และ ');
        var P = S.view.params, isBad = function (x) { var c = counted(x.k); return c !== null && Math.abs(c - x.system) > 1e-6; };
        el.innerHTML = '<div class="sell-pad"><div class="s3"><i></i><i></i><i></i></div>' + (vd && vd.returned ? '<div class="note rn" style="margin-bottom:10px">บัญชีส่งกลับให้นับใหม่: ' + esc(vd.returned.reason) + '</div>' : '') +
          '<div class="stk" id="p1"><div class="card"><div class="row2"><div class="mu">ปิดรถวันที่ ' + thDate(d.date) + ' · ' + d.bills.length + ' บิล</div>' + (d.late ? '<span class="chip r">ปิดย้อนหลัง</span>' : '') + '</div>' +
          '<div class="mu" style="margin-top:6px">ต้องโอนเข้าบริษัททั้งหมด</div><div class="xlt" id="need">฿' + money(d.cash) + '</div>' + lnRow('เงินสดที่เก็บจากร้าน', money(d.cashOnly)) + lnRow('ร้านโอน / QR ให้', money(d.transfer)) + '</div>' +
          '<label class="f"><span>ยอดที่โอนเข้าบริษัทแล้ว (บาท)</span><input class="input bigin" id="cash" inputmode="decimal" placeholder="ไม่มียอดใส่ 0" value="' + esc(st.cash) + '"></label><button class="btn block" id="full" type="button">' + ic('check', 18) + ' โอนครบแล้ว ฿' + money(d.cash) + '</button><div id="cd"></div>' +
          '<div id="cwb" class="hidden"><input class="input" id="cw" placeholder="เหตุผลที่ยอดไม่ตรง" value="' + esc(st.cashNote) + '"></div><label class="f"><span>เวลาโอน หรือเลขอ้างอิงในสลิป (ถ้ามี)</span><input class="input" id="rmr" maxlength="80" value="' + esc(st.remit || '') + '"></label><button class="btn pri block xl" id="n1" type="button">ถัดไป: นับของ</button>' + histH + '</div>' +
          '<div class="stk" id="p2">' + (pendT ? '<div class="note">แยกของใน' + pendT + ' ที่รออนุมัติไว้ต่างหาก ไม่ต้องนับรวม</div>' : '') + '<div id="vl" class="stk"></div><button class="btn block" id="addx" type="button">+ เจอสินค้าที่ไม่มีในรายการ</button></div>' +
          '<div class="stk" id="p3"><div class="card" id="rev"></div><label class="f"><span>หมายเหตุถึงบัญชี (ถ้ามี)</span><input class="input" id="nt" value="' + esc(st.note) + '"></label>' +
          (d.late ? '' : '<div class="note rn">ส่งแล้ววันนี้จะขายต่อไม่ได้</div>') + '<button class="btn pri block xl" id="go" type="button">' + ic('check', 22) + ' ส่งปิดรถ</button></div></div>' +
          '<div class="sellbar" id="bar2"><div class="grow"><div class="mu" id="b1"></div><div class="sbTot" id="b2"></div></div><button class="btn pri" id="n2" type="button">ถัดไป</button></div>';
        bindH();
        var step = 1, show = function (n) {
          step = P.step = n;
          [1, 2, 3].forEach(function (i) { $('#p' + i).classList.toggle('hidden', i !== n); });
          $$('.s3 i').forEach(function (x, i) { x.classList.toggle('on', i < n); });
          $('#bar2').classList.toggle('hidden', n !== 2);
          head('ปิดรถวันนี้', 'ขั้น ' + n + ' จาก 3 · ' + ['โอนเงินเข้าบริษัท', 'นับของบนรถ', 'ตรวจแล้วส่ง'][n - 1]);
          if (n === 3) drawRev();
          window.scrollTo(0, 0);
        };
        S.view.onBack = function () { if (step < 2) return false; show(step - 1); return true; };
        var drawRev = function () {
          var l = rows(), bad = l.filter(isBad), diff = r2(num(st.cash) - d.cash);
          $('#rev').innerHTML = '<div class="sec">สรุปก่อนส่ง</div>' + lnRow('ยอดขาย ' + d.bills.length + ' บิล', money(d.sales)) + lnRow('ต้องโอนเข้าบริษัท', money(d.cash)) +
            lnRow('โอนแล้ว' + (st.remit ? '<br><small>' + esc(st.remit) + '</small>' : ''), money(st.cash) + ' ' + (diff ? '<span class="t-r">' + sg(diff) + money(Math.abs(diff)) + '</span>' : '<span class="t-g">ตรง</span>')) + (diff ? lnRow('<small>' + esc(st.cashNote) + '</small>', '') : '') +
            lnRow('ของบนรถ ' + l.length + ' รายการ', bad.length ? '<span class="t-r">ไม่ตรง ' + bad.length + '</span>' : '<span class="t-g">ตรงทั้งหมด</span>') +
            bad.map(function (x) { return lnRow('<small>' + esc(x.name) + ' · ' + esc(st.why[x.k] || '') + '</small>', stat(x)); }).join('');
        };
        var bar = function () {
          var l = rows(), left = l.filter(function (x) { return counted(x.k) === null; }).length, bad = l.filter(isBad).length;
          $('#b1').textContent = 'นับแล้ว ' + (l.length - left) + ' / ' + l.length;
          $('#b2').textContent = bad ? 'ไม่ตรง ' + bad : left ? 'เหลือ ' + left : 'ตรงทั้งหมด';
          var has = st.cash !== '', diff = r2(num(st.cash) - d.cash);
          $('#cd').innerHTML = !has ? '' : diff ? '<div class="note rn">' + sg(diff) + money(Math.abs(diff)) + ' บาท — ใส่เหตุผลด้านล่าง</div>' : '<div class="note gn">' + ic('check', 18) + ' ยอดตรง</div>';
          $('#cwb').classList.toggle('hidden', !has || !diff);
        };
        var stat = function (x) { var c = counted(x.k), df = c === null ? 0 : c - x.system; return c === null ? '<span class="muted">ยังไม่นับ</span>' : Math.abs(df) < 1e-6 ? '<span class="t-g">ตรง</span>' : '<span class="t-r">' + sg(df) + esc(qtyText(x.code, Math.abs(df))) + '</span>'; };
        var upd = function (code) {
          var x = rows().filter(function (y) { return y.k === code; })[0], row = $('[data-vr="' + code + '"]'), c = counted(code), bad = c !== null && Math.abs(c - x.system) > 1e-6;
          $('.vs', row).innerHTML = stat(x); row.classList.toggle('bad', bad); $('.why', row).classList.toggle('hidden', !bad); save(); bar();
        };
        var draw = function () {
          var lastWh = '';
          $('#vl').innerHTML = rows().map(function (x) {
            var us = unitsOf(x.code), o = st.n[x.k] || {}, c = counted(x.k), bad = c !== null && Math.abs(c - x.system) > 1e-6;
            var how = x.extra ? 'ไม่มีในระบบ' : [['ยกมา', x.opening], ['โหลด', x.loaded], ['ขาย', -x.sold], ['รับคืน', x.returned], ['คืนคลัง', -x.unloaded], ['ปรับ', x.adjusted]].filter(function (h) { return h[1]; })
              .map(function (h) { return h[0] + ' ' + (h[1] < 0 ? '-' : '') + qtyText(x.code, Math.abs(h[1])); }).join(' · ');
            var hd = multi && whOf(x.k) !== lastWh ? '<div class="sec">' + esc(wn[whOf(x.k)] || whOf(x.k)) + '</div>' : ''; lastWh = whOf(x.k);
            return hd + '<div class="itx vcr' + (bad ? ' bad' : '') + '" data-vr="' + esc(x.k) + '"><div class="itop"><div class="grow"><b>' + esc(x.name) + '</b><div>ต้องมี <b>' + esc(qtyText(x.code, x.system)) + '</b></div><div class="mu">' + esc(how) + '</div></div><b class="vs">' + stat(x) + '</b></div>' +
              '<div class="uns">' + us.map(function (u) {
                return '<label class="un"><span class="mu">' + esc(u.unit) + (u.f > 1 ? ' (' + qfmt(u.f) + ')' : '') + '</span><input inputmode="numeric" autocomplete="off" data-vn="' + esc(x.k) + '|' + esc(u.unit) + '" value="' + esc(o[u.unit] === undefined ? '' : o[u.unit]) + '" placeholder="-"></label>'; }).join('') +
              '<button type="button" class="btn sm" data-ok="' + esc(x.k) + '">' + (x.extra ? 'ลบ' : 'ตรง') + '</button></div>' +
              '<input class="input why' + (bad ? '' : ' hidden') + '" data-vw="' + esc(x.k) + '" placeholder="เหตุผลที่ไม่ตรง" value="' + esc(st.why[x.k] || '') + '"></div>';
          }).join('') || '<div class="empty-note">ไม่มีของบนรถ</div>';
          $$('[data-vn]').forEach(function (i) { i.onfocus = function () { i.select(); }; i.oninput = function () { var a = i.getAttribute('data-vn').split('|'), v = i.value.replace(/[^0-9]/g, ''); if (v !== i.value) i.value = v; (st.n[a[0]] = st.n[a[0]] || {})[a[1]] = v; upd(a[0]); }; });
          $$('[data-vw]').forEach(function (i) { i.oninput = function () { st.why[i.getAttribute('data-vw')] = i.value; save(); }; });
          $$('[data-ok]').forEach(function (b) { b.onclick = function () {
            var c = b.getAttribute('data-ok');
            if (!sys[c]) { st.extra = st.extra.filter(function (e) { return e !== c; }); delete st.n[c]; delete st.why[c]; save(); draw(); return; }
            st.n[c] = {}; unitsOf(codeOf(c)).forEach(function (u) { st.n[c][u.unit] = '0'; }); splitBase(codeOf(c), sys[c].system).forEach(function (q) { st.n[c][q.unit] = String(q.qty); });
            $$('[data-vn^="' + c + '|"]').forEach(function (i) { i.value = st.n[c][i.getAttribute('data-vn').split('|')[1]]; }); upd(c);
          }; });
          bar();
        };
        $('#cash').oninput = function () { st.cash = this.value.replace(/[^0-9.]/g, ''); if (this.value !== st.cash) this.value = st.cash; save(); bar(); };
        $('#full').onclick = function () { st.cash = String(d.cash); $('#cash').value = st.cash; save(); bar(); };
        $('#rmr').oninput = function () { st.remit = this.value; save(); };
        $('#cw').oninput = function () { st.cashNote = this.value; save(); };
        $('#nt').oninput = function () { st.note = this.value; save(); };
        $('#addx').onclick = function () {
          var xw = d.warehouseId;
          modal('<h3>เจอสินค้าที่ไม่มีในรายการ</h3>' + (multi ? vanChips(xw) : '') + '<input class="input" id="xq" placeholder="ค้นหารหัส หรือชื่อสินค้า"><div id="xl" class="rows" style="margin-top:8px;max-height:50vh;overflow:auto"></div><button class="btn block" data-close type="button">ปิด</button>', function (bg, close) {
            var f = function () {
              var k = $('#xq', bg).value.trim().toLowerCase();
              $('#xl', bg).innerHTML = S.cat.filter(function (x) { var k2 = keyOf(xw, x.ProductCode); return !sys[k2] && st.extra.indexOf(k2) < 0 && k && (x.ProductCode + ' ' + x.NameTh).toLowerCase().indexOf(k) >= 0; }).slice(0, 20)
                .map(function (x) { return '<button type="button" class="li" data-x="' + esc(keyOf(xw, x.ProductCode)) + '"><div class="grow"><b class="small">' + esc(x.NameTh) + '</b><div class="muted small">' + esc(x.ProductCode) + '</div></div></button>'; }).join('') || '<div class="muted small">' + (k ? 'ไม่พบสินค้า' : 'พิมพ์เพื่อค้นหา') + '</div>';
              $$('[data-x]', bg).forEach(function (b) { b.onclick = function () { st.extra.push(b.getAttribute('data-x')); save(); close(); draw(); var e = $('[data-vr="' + b.getAttribute('data-x') + '"]'); if (e) e.scrollIntoView({ block: 'center' }); }; });
            };
            $('#xq', bg).oninput = debounce(f, 120); f();
            bindVanChips(bg, function (id) { xw = id; $$('[data-wh]', bg).forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-wh') === id); }); f(); });
          });
        };
        var okCash = function () {
          if (st.cash === '' || !isFinite(Number(st.cash))) { toast(ERR.ERR_VC_CASH, true); if (step !== 1) show(1); $('#cash').focus(); return false; }
          if (r2(num(st.cash) - d.cash) && !st.cashNote.trim()) { toast('ใส่เหตุผลที่ยอดไม่ตรง', true); if (step !== 1) show(1); $('#cw').focus(); return false; }
          return true;
        };
        var okGoods = function () {
          var l = rows(), jump = function (x) { if (step !== 2) show(2); var e = $('[data-vr="' + x.k + '"]'); if (e) e.scrollIntoView({ block: 'center' }); return false; };
          var miss = l.filter(function (x) { return counted(x.k) === null; })[0]; if (miss) { toast('ยังไม่ได้นับ ' + miss.name, true); return jump(miss); }
          var noWhy = l.filter(function (x) { return isBad(x) && !(st.why[x.k] || '').trim(); })[0]; if (noWhy) { toast('ใส่เหตุผลที่ไม่ตรง: ' + noWhy.name, true); return jump(noWhy); }
          return true;
        };
        $('#n1').onclick = function () { if (okCash()) show(2); };
        $('#n2').onclick = function () { if (okGoods()) show(3); };
        $('#go').onclick = function () {
          if (!okCash() || !okGoods()) return;
          var l = rows(), cdiff = r2(num(st.cash) - d.cash), bad = l.filter(isBad);
          confirmBox('ส่งปิดรถวันที่ ' + thDate(d.date), 'โอนเข้าบริษัทแล้ว <b>' + money(st.cash) + '</b> บาท' + (cdiff ? ' <span class="t-r">(' + sg(cdiff) + money(Math.abs(cdiff)) + ')</span>' : ' (ตรง)') + '<br>ของ ' + l.length + ' รายการ ' + (bad.length ? '<span class="t-r">ไม่ตรง ' + bad.length + ' รายการ</span>' : '(ตรงทั้งหมด)') +
            (d.late ? '' : '<br><span style="color:var(--red)">ส่งแล้ววันนี้จะขายต่อไม่ได้</span>'), 'ส่งปิดรถ').then(function (y) {
            if (!y) return;
            $('#go').disabled = true;
            api('apiVanCloseSubmit', { ClientRef: st.ref, date: d.date, cash: num(st.cash), remitRef: (st.remit || '').trim(), cashNote: st.cashNote, note: st.note,
              items: l.map(function (x) { return { wh: whOf(x.k), code: x.code, system: x.system, counted: counted(x.k), reason: st.why[x.k] || '' }; }) }).then(function (res) {
              LS.del(dk); toast('ส่งปิดรถแล้ว รอบัญชียืนยัน'); S.stack = [{ name: 'home', params: {} }]; S.view = { name: 'vcView', params: { id: res.ClosingId, sent: true } }; render();
            }).catch(function (e) { fail(e); if ($('#go')) $('#go').disabled = false; if (e && ['ERR_VC_CHANGED', 'ERR_VC_ALREADY', 'ERR_COLLECT_FIRST', 'ERR_VC_CANCEL_WAIT'].indexOf(e.code) >= 0) render(); });
          });
        };
        draw();
        show(P.step && st.cash !== '' ? Math.min(P.step, 2) : 1);
      }).catch(function (e) {
        if (e && e.code === 'ERR_NETWORK') { el.innerHTML = '<div class="stk"><div class="note rn">ปิดรถต้องมีสัญญาณ เพราะต้องเทียบกับยอดล่าสุดในระบบ</div><button class="btn block" id="ds" type="button">ดูสรุปยอดขายวันนี้ (ข้อมูลในเครื่อง)</button></div>'; $('#ds').onclick = function () { go('daySales'); }; return; }
        if (e && e.code === 'ERR_NOT_ALLOWED') return VIEWS.daySales.render(el, {});      // หลังบ้านยังเป็นเวอร์ชันก่อน
        throw e;
      });
    }
  };
  VIEWS.vcView = {
    shell: true, title: 'ใบปิดรถ',
    render: function (el, p) {
      return Promise.all([loadCatalog(), api('apiVanCloseGet', p.id)]).then(function (r) {
        var g = r[1], h = g.head, df = function (x) { return x.Diff ? '<span class="t-r">' + (x.Diff > 0 ? '+' : '-') + esc(qtyText(x.code, Math.abs(x.Diff))) + '</span>' : '<span class="t-g">ตรง</span>'; };
        head('ใบปิดรถ', 'วันที่ ' + thDate(h.CloseDate));
        el.innerHTML = '<div class="stk">' + (p.sent ? doneBox('ส่งปิดรถแล้ว', 'รอบัญชียืนยัน') : '<div class="row2"><div class="big">' + thDate(h.CloseDate) + '</div>' + chip(VCST, h.Status) + '</div>') + (h.ConfirmNote ? '<div class="note">บัญชี: ' + esc(h.ConfirmNote) + '</div>' : '') +
          '<div class="card">' + lnRow('ยอดขาย ' + h.BillCount + ' บิล', money(h.TotalSales)) + lnRow('เงินสดที่เก็บจากร้าน', money(h.CashSales)) + lnRow('ร้านโอน / QR ให้', money(h.TransferSales)) + (h.RemitAll ? lnRow('ต้องโอนเข้าบริษัท', money(h.DueTotal)) : '') +
          (h.CashDiff ? lnRow((h.CashDiff > 0 ? 'เกิน' : 'ขาด') + ' · ' + esc(h.CashNote), '<span class="t-r">' + money(Math.abs(h.CashDiff)) + '</span>') : '') + lnRow(h.RemitAll ? 'โอนเข้าบริษัทแล้ว' : 'เงินสดที่ส่ง', money(h.CashSubmitted), 'sum') + (h.Note ? '<div class="mu">' + esc(h.Note) + '</div>' : '') + '</div>' +
          '<div class="card"><div class="sec">ของบนรถ</div>' + (g.items.map(function (x) { return lnRow(esc(x.name) + '<br><small>' + (g.multi ? esc(x.whName) + ' · ' : '') + 'นับได้ ' + esc(qtyText(x.code, x.CountedQty)) + (x.Diff ? ' / ต้องมี ' + esc(qtyText(x.code, x.SystemQty)) : '') + (x.reason ? ' · ' + esc(x.reason) : '') + '</small>', df(x)); }).join('') || '<div class="mu">ไม่มีของบนรถ</div>') + '</div>' +
          '<button class="btn pri block" id="pr" type="button">' + ic('print', 18) + ' พิมพ์ใบปิดรถ</button></div>';
        $('#pr').onclick = function () {
          printHtml(slipHtml('ใบปิดรถประจำวัน ' + thDate(h.CloseDate), ['รายการ', 'ยอด'], [['ยอดขาย ' + h.BillCount + ' บิล', money(h.TotalSales)], ['เงินสดที่เก็บจากร้าน', money(h.CashSales)], ['ร้านโอน / QR ให้', money(h.TransferSales)], ['<b>' + (h.RemitAll ? 'โอนเข้าบริษัทแล้ว' : 'เงินสดที่ส่ง') + '</b>', '<b>' + money(h.CashSubmitted) + '</b>']]
            .concat(h.CashDiff ? [[(h.CashDiff > 0 ? 'เกิน: ' : 'ขาด: ') + esc(h.CashNote), money(Math.abs(h.CashDiff))]] : []).concat([['<b>ของบนรถ</b>', '<b>นับได้</b>']])
            .concat(g.items.map(function (x) { return [(g.multi ? '[' + esc(x.whName) + '] ' : '') + esc(x.code) + ' ' + esc(x.name) + (x.Diff ? '<br><b>' + (x.Diff > 0 ? 'เกิน ' : 'ขาด ') + esc(qtyText(x.code, Math.abs(x.Diff))) + '</b> ' + esc(x.reason) : ''), esc(qtyText(x.code, x.CountedQty))]; }))
            .concat([['&nbsp;', ''], ['ผู้รับเงิน (บัญชี) ........................', '']]), h.ClosingId), 'close_' + h.CloseDate);
        };
      });
    }
  };

  // ---------------------------------------------------------------- ขอยกเลิกเอกสาร
  function askCancel(d) {
    var why = d.DocType === 'SO' ? ['ร้านเปลี่ยนใจ', 'คีย์จำนวนหรือสินค้าผิด', 'คีย์ผิดร้าน', 'ออเดอร์ซ้ำ'] : ['คีย์จำนวนหรือสินค้าผิด', 'คีย์ผิดร้าน', 'ร้านไม่รับของ', 'บิลซ้ำ'];
    modal('<div class="ask"><h3>ขอยกเลิก ' + esc(d.DocNo) + '</h3><div class="mu">' + (num(d.NetTotal) ? '฿' + money(d.NetTotal) + ' · ' : '') + 'แอดมินต้องอนุมัติก่อน จึงจะยกเลิก</div>' +
      why.map(function (w) { return '<button type="button" class="op" data-w="' + esc(w) + '">' + esc(w) + '</button>'; }).join('') + '<input class="input" id="cwhy" placeholder="เหตุผลเพิ่มเติม" maxlength="200">' +
      '<div class="tw"><button class="btn" data-close type="button">ไม่ยกเลิก</button><button class="btn red" id="cgo" type="button">ส่งคำขอ</button></div></div>', function (bg, close) {
      var pick = '';
      $$('[data-w]', bg).forEach(function (b) { b.onclick = function () { pick = b.getAttribute('data-w'); $$('[data-w]', bg).forEach(function (x) { x.classList.toggle('sel', x === b); }); }; });
      $('#cgo', bg).onclick = function () {
        var w = [pick, $('#cwhy', bg).value.trim()].filter(Boolean).join(' — ');
        if (!w) { toast('กรุณาเลือกหรือใส่เหตุผล', true); return; }
        this.disabled = true; var btn = this;
        api('apiCancelRequest', d.DocId, w).then(function () { close(); toast('ส่งคำขอยกเลิกแล้ว รอแอดมินอนุมัติ'); render(); }).catch(function (e) { btn.disabled = false; fail(e); });
      };
    });
  }

  // ---------------------------------------------------------------- บิลค้างชำระรายใบ (ดูอย่างเดียว)
  function unpaidRow(b) {
    return '<button type="button" class="li" data-doc="' + esc(b.DocId) + '"><div class="grow"><b>' + esc(b.DocNo) + '</b><div class="mu">บิล ' + thDate(b.DocDate) + (b.DueDate ? ' · ครบกำหนด ' + thDate(b.DueDate) : '') + '</div>' +
      (b.Waiting || b.Paid ? '<div class="chips">' + (b.Waiting ? '<span class="chip a">รอบัญชียืนยัน ' + money(b.Waiting) + '</span>' : '') + (b.Paid ? '<span class="chip">จ่ายแล้ว ' + money(b.Paid) + '</span>' : '') + '</div>' : '') +
      '</div><div class="r"><b>' + money(b.Remain) + '</b><br>' + (b.Overdue > 0 ? '<span class="chip r">เกิน ' + b.Overdue + ' วัน</span>' : '<span class="chip g">ยังไม่ครบกำหนด</span>') + '</div></button>';
  }
  VIEWS.unpaid = {
    shell: true, title: 'บิลค้างชำระ',
    render: function (el) {
      var od = false;
      return fastRead('apiMyUnpaid', ['']).then(function (u) {
        var nOd = u.bills.filter(function (b) { return b.Overdue > 0; }).length;
        el.innerHTML = '<div class="stk">' + pair('ค้างทั้งหมด · ' + u.bills.length + ' บิล', '฿' + money(u.total), 'เกินกำหนด', '<span class="' + (u.overdue ? 't-r' : 't-g') + '">฿' + money(u.overdue) + '</span>') + (u.credit ? '<div class="note">มีใบลดหนี้รอหัก ฿' + money(u.credit) + '</div>' : '') +
          '<div class="sticky"><div class="sbox">' + ic('search', 18) + '<input class="input" id="uq" placeholder="ค้นหาร้าน หรือเลขที่บิล"></div><div class="chips fch"><button type="button" class="chipb on" data-o="">ทั้งหมด</button><button type="button" class="chipb" data-o="1">เกินกำหนด ' + nOd + '</button></div></div><div id="ul" class="stk"></div>' +
          '<div class="mu c">ดูอย่างเดียว ยอดลดเมื่อบัญชียืนยันรับชำระ</div></div>';
        var draw = function () {
          var k = $('#uq').value.trim().toLowerCase(), by = {}, order = [];
          u.bills.forEach(function (b) { if ((od && !(b.Overdue > 0)) || (k && (b.PartyId + ' ' + b.PartyName + ' ' + b.DocNo).toLowerCase().indexOf(k) < 0)) return; if (!by[b.PartyId]) { by[b.PartyId] = []; order.push(b.PartyId); } by[b.PartyId].push(b); });
          $('#ul').innerHTML = order.map(function (id) { var l = by[id]; return '<div class="sec between"><span class="grow">' + esc(l[0].PartyName) + '</span><span>' + money(l.reduce(function (s, b) { return s + b.Remain; }, 0)) + '</span></div>' + l.map(unpaidRow).join(''); }).join('') || '<div class="empty-note">' + (u.bills.length ? 'ไม่พบบิล' : 'ไม่มีบิลค้างชำระ') + '</div>';
          bindDocRows();
        };
        $('#uq').oninput = debounce(draw, 120);
        $$('[data-o]').forEach(function (b) { b.onclick = function () { od = !!b.getAttribute('data-o'); $$('[data-o]').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); }; });
        draw();
      });
    }
  };

  // ---------------------------------------------------------------- รับคืนสินค้าจากร้าน (อ้างอิงบิลเสมอ → บัญชีอนุมัติ)
  VIEWS.returns = {
    shell: true, title: 'รับคืนสินค้าจากร้าน',
    render: function (el) {
      var f = new Date(); f.setDate(f.getDate() - 60);
      return docsQ({ docType: 'RT', dateFrom: ymd(f), dateTo: today() }).then(function (l) {
        el.innerHTML = '<div class="stk"><button class="btn pri block xl" id="pk" type="button">' + ic('shop', 22) + ' เลือกร้านที่จะรับคืน</button><div class="mu c">เลือกร้าน แล้วกด "รับคืนสินค้า" ในหน้าร้าน</div>' +
          '<div class="sec">ใบรับคืน 60 วันล่าสุด</div>' + (l.map(docRow).join('') || '<div class="empty-note">ยังไม่มีใบรับคืน</div>') + '</div>';
        $('#pk').onclick = function () { go('customers'); };
        bindDocRows();
      });
    }
  };
  VIEWS.shopReturn = {
    shell: true, title: 'รับคืนสินค้าจากร้าน',
    render: function (el, p) {
      if (!p.invId) {
        var f = new Date(); f.setDate(f.getDate() - 180);
        return docs({ docType: 'INV', partyId: p.party, status: 'APPROVED', dateFrom: ymd(f), dateTo: today() }).then(function (l) {
          l = l.filter(function (d) { return d.Status === 'APPROVED'; });
          head('รับคืน: เลือกบิล', p.name || p.party);
          el.innerHTML = '<div class="stk"><div class="note">คืนได้เฉพาะของที่อยู่ในบิล · เลือกบิลที่ร้านซื้อไป</div>' + (l.map(function (d) {
            return '<button type="button" class="li" data-b="' + esc(d.DocId) + '"><div class="grow"><b>' + esc(d.DocNo) + '</b><div class="mu">' + thDate(d.DocDate) + '</div></div><b>' + money(d.NetTotal) + '</b><span class="chev">' + ic('chev', 18) + '</span></button>';
          }).join('') || '<div class="empty-note">ร้านนี้ไม่มีบิลใน 180 วันล่าสุด<br><span class="small">ถ้าเป็นบิลเก่ากว่านั้น ให้แจ้งบัญชีทำใบรับคืนที่หลังบ้าน</span></div>') + '</div>';
          $$('[data-b]').forEach(function (b) { b.onclick = function () { go('shopReturn', { invId: b.getAttribute('data-b') }); }; });
        });
      }
      return Promise.all([loadCatalog(), loadLookups(), api('apiReturnLines', p.invId)]).then(function (r) {
        var g = r[2], why = ((r[1].lists || {}).RT_REASON || []), st = { q: {}, cond: 'GOOD', ref: newRef() };
        var lines = g.lines.filter(function (l) { return l.RemainBase > 0; });
        head('รับคืน: ใส่จำนวน', g.DocNo + ' · ' + g.PartyName);
        if (!lines.length) { el.innerHTML = '<div class="note">บิล ' + esc(g.DocNo) + ' คืนครบทุกรายการแล้ว</div>'; return; }
        var unitsL = function (l) { var u = unitsOf(l.ProductCode); return u.length ? u : [{ unit: l.Unit, f: l.UnitFactor }]; };
        var baseL = function (l) { var o = st.q[l.LineId] || {}; return unitsL(l).reduce(function (t, u) { return t + num(o[u.unit]) * u.f; }, 0); };
        var opened = {};
        el.innerHTML = '<div class="sell-pad stk"><div class="sec">สภาพสินค้า</div><div class="sg" id="cd">' + [['GOOD', 'ดี ขายต่อได้'], ['DAMAGED', 'ชำรุด / หมดอายุ']].map(function (o) { return '<button type="button" data-c="' + o[0] + '" class="' + (st.cond === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>' +
          '<div class="mu">ถ้ามีทั้งสองสภาพ ให้ทำแยกเป็น 2 ใบ</div>' +
          '<label class="f"><span>สาเหตุ <i>*</i></span><select class="input" id="why"><option value="">— เลือกสาเหตุ —</option>' + why.map(function (w) { return '<option value="' + esc(w.code) + '">' + esc(w.nameTh) + '</option>'; }).join('') + '</select></label>' +
          '<div id="ls" class="stk"></div><label class="f"><span>หมายเหตุ (ถ้ามี)</span><input class="input" id="nt"></label></div>' +
          '<div class="sellbar"><div class="grow"><div class="mu" id="rn"></div><div class="sbTot" id="rs"></div></div><button class="btn pri" id="go" type="button">ส่งใบรับคืน</button></div>';
        var find = function (id) { return lines.filter(function (l) { return String(l.LineId) === id; })[0]; };
        var bar = function () { var n = lines.filter(function (l) { return baseL(l) > 0; }), v = n.reduce(function (t, l) { return t + baseL(l) * l.NetBase; }, 0); $('#rn').textContent = n.length ? n.length + ' รายการ · ประมาณ' : 'ยังไม่ได้ใส่จำนวน'; $('#rs').textContent = '฿' + money(v); };
        var setQ = function (id, u, v) {
          var l = find(id), o = st.q[id] = st.q[id] || {}, old = num(o[u]); o[u] = Math.max(0, Math.floor(num(v)));
          if (baseL(l) > l.RemainBase + 1e-6) { o[u] = old; var f0 = unitsL(l).filter(function (x) { return x.unit === u; })[0].f; o[u] = Math.max(0, Math.floor((l.RemainBase - (baseL(l) - old * f0)) / f0)); toast('คืนได้อีกไม่เกิน ' + qtyText(l.ProductCode, l.RemainBase), true); }
          $('[data-u="' + id + '|' + u + '"]').value = o[u] || ''; $('[data-row="' + id + '"]').classList.toggle('on', baseL(l) > 0); bar();
        };
        $$('[data-c]').forEach(function (b) { b.onclick = function () { st.cond = b.getAttribute('data-c'); $$('[data-c]').forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
        var draw = function () {
          $('#ls').innerHTML = lines.map(function (l) {
            var id = String(l.LineId);
            return itemRow({ id: id, name: esc(l.ProductName) + (l.IsFree ? ' <span class="chip g">ของแถม</span>' : ''), meta: 'คืนได้อีก ' + esc(qtyText(l.ProductCode, l.RemainBase)), units: unitsL(l).filter(function (u) { return u.f <= l.RemainBase; }), open: opened[id], q: st.q[id] });
          }).join('');
          $$('#ls [data-p]').forEach(function (b) { b.onclick = function () { opened[b.getAttribute('data-p')] = 1; draw(); }; });
          $$('#ls [data-rm]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-rm'); delete opened[id]; delete st.q[id]; draw(); }; });
          $$('#ls [data-st]').forEach(function (b) { b.onclick = function () { var a = b.getAttribute('data-st').split('|'); setQ(a[0], a[1], num((st.q[a[0]] || {})[a[1]]) + num(a[2])); }; });
          $$('#ls [data-u]').forEach(function (i) { i.onfocus = function () { i.select(); }; i.onchange = function () { var a = i.getAttribute('data-u').split('|'); setQ(a[0], a[1], i.value); }; });
          bar();
        };
        draw();
        $('#go').onclick = function () {
          var out = [];
          lines.forEach(function (l) { unitsL(l).forEach(function (u) { var q = num((st.q[l.LineId] || {})[u.unit]); if (q > 0) out.push({ ProductCode: l.ProductCode, Unit: u.unit, Qty: q, RefLineId: l.LineId, ItemCondition: st.cond }); }); });
          if (!out.length) { toast('ยังไม่ได้ใส่จำนวนที่คืน', true); return; }
          if (!$('#why').value) { toast('กรุณาเลือกสาเหตุ', true); $('#why').focus(); return; }
          confirmBox('ส่งใบรับคืน', 'รับของคืนจาก <b>' + esc(g.PartyName) + '</b><br>' + esc($('#rn').textContent + ' ' + $('#rs').textContent) + '<br>นับของต่อหน้าร้านแล้วใช่ไหม', 'ส่งใบรับคืน').then(function (y) {
            if (!y) return;
            $('#go').disabled = true;
            api('apiDocSave', { DocType: 'RT', PartyId: g.PartyId, RefDocIds: g.DocId, Reason: $('#why').value, Note: $('#nt').value, ClientRef: st.ref, lines: out }, { submit: true }).then(function (d) {
              toast('ส่งใบรับคืน ' + d.DocNo + ' แล้ว รอบัญชีอนุมัติ'); S.stack = [{ name: 'home', params: {} }]; S.view = { name: 'bill', params: { id: d.DocId, sent: true } }; render();
            }).catch(function (e) { if ($('#go')) $('#go').disabled = false; fail(e); });
          });
        };
      });
    }
  };

  VIEWS.daySales = {
    shell: true, title: 'สรุปยอดขายวันนี้',
    render: function (el) {
      return Promise.all([docs({ docType: 'INV', dateFrom: today(), dateTo: today() }), docs({ docType: 'CL', dateFrom: today(), dateTo: today() })]).then(function (r) {
        var l = r[0].filter(function (d) { return d.Status !== 'CANCELLED'; });
        var by = { CASH: 0, TRANSFER: 0, UNPAID: 0 }, tot = 0;      // เงินที่รับจริงวันนี้ จากใบรับชำระ (รวมที่ยังรอส่ง)
        var got = function (kind, amt) { by[kind === 'CASH' ? 'CASH' : 'TRANSFER'] += num(amt); };
        l.forEach(function (d) { tot += num(d.NetTotal); if (!d.PaymentStatus || d.PaymentStatus === 'UNPAID') by.UNPAID += num(d.NetTotal); });
        r[1].forEach(function (d) { if (['CANCELLED', 'REJECTED'].indexOf(d.Status) < 0) got(d.PaymentType, d.NetTotal); });
        queuedCl().forEach(function (x) { if (String(x.at).substring(0, 10) === today()) x.args[0].lines.forEach(function (i) { if (i.Kind !== 'INV') got(i.Kind, i.Amount); }); });
        by.CASH = r2(by.CASH); by.TRANSFER = r2(by.TRANSFER); by.UNPAID = r2(by.UNPAID);
        el.innerHTML = '<div class="stk">' + (S.offline ? '<div class="note rn">ไม่มีสัญญาณ — ยอดนี้อาจไม่ครบ กรุณาต่อสัญญาณก่อนสรุปและส่งเงิน</div>' : '') +
          '<div class="card"><div class="mu">รวมทั้งวัน · ' + l.length + ' บิล</div><div class="xlt">฿' + money(tot) + '</div>' + lnRow('รับเงินสด', money(by.CASH)) + lnRow('รับโอน / QR', money(by.TRANSFER)) + lnRow('<b>รวมที่ต้องโอนเข้าบริษัท</b>', money(r2(by.CASH + by.TRANSFER))) + lnRow('ยังไม่รับชำระ', '<span class="' + (by.UNPAID ? 't-r' : '') + '">' + money(by.UNPAID) + '</span>') + '</div>' +
          (l.length ? '<div class="card"><div class="sec">แยกตามบิล</div>' + l.map(function (d) { return lnRow(esc(d.DocNo) + '<br><small>' + esc(d.PartyName) + '</small>', money(d.NetTotal)); }).join('') + '</div>' : '') +
          '<button class="btn pri block" id="pr" type="button">' + ic('print', 18) + ' พิมพ์สรุปยอดขาย</button></div>';
        $('#pr').onclick = function () {
          printHtml(slipHtml('สรุปยอดขายประจำวัน', ['เลขที่ / รหัสร้าน', 'ยอด'], l.map(function (d) { return [esc(d.DocNo) + '<br>' + esc(d.PartyId) + ' ' + esc(d.PartyName), money(d.NetTotal)]; })
            .concat([['<b>รวม ' + l.length + ' บิล</b>', '<b>' + money(tot) + '</b>'], ['รับเงินสดวันนี้', money(by.CASH)], ['รับโอน / QR วันนี้', money(by.TRANSFER)], ['<b>รวมที่ต้องโอนเข้าบริษัท</b>', '<b>' + money(r2(by.CASH + by.TRANSFER)) + '</b>'], ['ยังไม่รับชำระ', money(by.UNPAID)]])), 'day_' + today());
        };
      });
    }
  };

  // ---------------------------------------------------------------- printing (INCA Print / ระบบพิมพ์ของมือถือ)
  function slipHtml(title, head, rows, docNo) {
    var s = S.boot.settings || {}, w = num(s.RECEIPT_WIDTH_MM) === 58 ? 58 : 80;
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:' + w + 'mm auto;margin:2mm}body{width:' + (w - 6) + 'mm;margin:0 auto;font-family:Tahoma,"Noto Sans Thai",sans-serif;font-size:' + (w === 58 ? 10 : 12) + 'px;color:#000;line-height:1.4}' +
      '.c{text-align:center}.b{font-weight:bold}.hr{border-top:1px dashed #000;margin:4px 0}table{width:100%;border-collapse:collapse}td,th{padding:2px 0;vertical-align:top;text-align:left}.r{text-align:right}</style></head><body>' +
      '<div class="c b">' + esc(s.COMPANY_NAME || '') + '</div><div class="hr"></div><div class="c b">' + esc(title) + '</div>' +
      (docNo ? '<div class="c">เลขที่ ' + esc(docNo) + '</div>' : '') + '<div class="c">' + esc(S.boot.user.VanName || '') + ' · ' + esc(S.boot.user.FullName) + '</div>' +
      '<div class="c">วันที่ ' + thDate(today()) + ' ' + new Date().toTimeString().substring(0, 5) + '</div><div class="hr"></div>' +
      '<table><tr>' + head.map(function (h, i) { return '<th class="' + (i ? 'r' : '') + '">' + esc(h) + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td class="' + (i ? 'r' : '') + '">' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</table><div class="hr"></div><div style="margin-top:22px">ลงชื่อ ........................................</div><div class="c">(พนักงานขาย)</div></body></html>';
  }
  /** แปลงหน้า HTML เป็นรูป (สำหรับแชร์ไป INCA Print) — ใช้ SVG foreignObject ไม่ต้องพึ่งไลบรารี */
  function htmlToPng(html) {
    // เครื่องพิมพ์ความร้อน 8 จุด/มม.: 58 มม. = 384 จุด, 80 มม. = 576 จุด
    // จัดหน้าที่ครึ่งความกว้าง แล้วขยาย 2 เท่า → ตัวอักษรใหญ่พออ่านบนกระดาษ
    var W = num((S.boot.settings || {}).RECEIPT_WIDTH_MM) === 58 ? 384 : 576, K = 2, w = W / K;
    return new Promise(function (res, rej) {
      var fr = document.createElement('iframe');
      fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + w + 'px;height:100px;border:0';
      document.body.appendChild(fr);
      fr.onload = function () {
        try {
          var d = fr.contentDocument;
          var style = (d.querySelector('style') || { textContent: '' }).textContent.replace(/@page\{[^}]*\}/, '').replace(/body\{width:[^;]+;/, 'body{width:' + (w - 8) + 'px;padding:4px;')
            .replace(/font-size:\d+px/, 'font-size:' + (W === 384 ? 11 : 12) + 'px');
          d.querySelector('style') && (d.querySelector('style').textContent = style);
          var h = Math.ceil(d.documentElement.scrollHeight) + 16;
          var body = new XMLSerializer().serializeToString(d.body).replace(/^<body[^>]*>/, '').replace(/<\/body>$/, '');
          var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + (h * K) + '" viewBox="0 0 ' + w + ' ' + h + '"><foreignObject width="' + w + '" height="' + h + '">' +
            '<div xmlns="http://www.w3.org/1999/xhtml" style="background:#fff;width:' + w + 'px"><style>' + style.replace(/body\{/g, '.bd{') + '</style><div class="bd">' + body + '</div></div></foreignObject></svg>';
          var img = new Image();
          img.onload = function () {
            var c = document.createElement('canvas'); c.width = W; c.height = h * K;
            var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
            fr.remove();
            c.toBlob(function (b) { b ? res(b) : rej(new Error('สร้างรูปไม่สำเร็จ')); }, 'image/png');
          };
          img.onerror = function () { fr.remove(); rej(new Error('สร้างรูปไม่สำเร็จ')); };
          img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        } catch (e) { fr.remove(); rej(e); }
      };
      fr.srcdoc = html;
    });
  }
  function printHtml(html, name, silentClose) {
    return new Promise(function (resolve) {
      modal('<h3>พิมพ์</h3><iframe class="rcpt" id="pv"></iframe><div style="height:10px"></div>' +
        '<button class="btn pri block" id="raw" type="button">' + ic('print', 18) + ' พิมพ์ใบเสร็จ (INCA Print)</button><div style="height:8px"></div>' +
        '<div class="btns"><button class="btn" id="sys" type="button">พิมพ์ด้วยมือถือ</button><button class="btn" data-close type="button">ปิด</button></div>',
        function (bg, close) {
          $('#pv', bg).srcdoc = html;
          var used = function (on) { $('#raw', bg).disabled = $('#sys', bg).disabled = on; }, end = function () { close(); resolve(); };   // หน้าต่างนี้พิมพ์ได้ครั้งเดียว จะพิมพ์อีกต้องกดจากหน้าบิล (นับเป็นสำเนา)
          $('#sys', bg).onclick = function () { used(true); var w = $('#pv', bg).contentWindow; w.focus(); w.print(); };
          $('#raw', bg).onclick = function () {
            used(true);
            htmlToPng(html).then(function (blob) {
              var file = new File([blob], (name || 'print') + '.png', { type: 'image/png' });
              if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: name || 'print' }).then(end);
              var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();   // เครื่องที่แชร์ไฟล์ไม่ได้ → บันทึกรูปไว้พิมพ์
              toast('บันทึกรูปไว้แล้ว เปิดด้วย INCA Print เพื่อพิมพ์'); end();
            }).catch(function (e) { used(false); if (e && e.name !== 'AbortError') toast(e.message || 'พิมพ์ไม่สำเร็จ', true); });
          };
          $$('[data-close]', bg).forEach(function (b) { b.addEventListener('click', function () { resolve(); }); });
          if (silentClose) bg.addEventListener('click', function (e) { if (e.target === bg) resolve(); });
        });
    });
  }

  // ---------------------------------------------------------------- ติดตามการทำงาน (GPS / สถานะแอป / เยี่ยมร้าน / เวลาคีย์ออเดอร์)
  // ส่งให้หลังบ้านเป็นชุดแบบเงียบ ๆ (ไม่ขึ้นตัวหมุน/ข้อความ) · ส่งไม่ได้จะเก็บคิวไว้ส่งรอบถัดไป
  var TRK = { q: [], timer: null, pos: null, bat: '', intervalMin: 2, enabled: true, busy: false, watch: null };
  try { TRK.q = JSON.parse(LS.get('trkq') || '[]'); } catch (e) { TRK.q = []; }
  function stamp() { var d = new Date(); return ymd(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }
  function trkSave() { LS.set('trkq', JSON.stringify(TRK.q.slice(-1500))); }
  /** ตำแหน่งล่าสุดที่อายุไม่เกิน ms (เก่ากว่านั้น = ไม่รู้ ไม่เดา) */
  function posNow(ms) { return TRK.pos && Date.now() - TRK.pos.at <= ms ? TRK.pos : null; }
  function gotPos(p) { TRK.pos = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy || 0), at: Date.now() }; return TRK.pos; }
  function trk(ev, extra) {
    if (!S.token || !TRK.enabled) return;
    var e = { ev: ev, ts: stamp(), bat: TRK.bat, u: myId() }, g = posNow(90000);
    if (g) { e.lat = g.lat; e.lng = g.lng; e.acc = g.acc; }
    Object.keys(extra || {}).forEach(function (k) { e[k] = extra[k]; });
    TRK.q.push(e);
    if (TRK.q.length > 1500) TRK.q.shift();
    trkSave();
  }
  function trkFlush(keepalive) {
    var me = myId();
    if (!S.token || !me || !S.url || (TRK.busy && !keepalive)) return;
    var batch = TRK.q.filter(function (e) { return !e.u || e.u === me; }).slice(0, 60);      // เฉพาะของคนที่เข้าระบบอยู่
    if (!batch.length) return;
    TRK.busy = true;
    fetch(S.url, { method: 'POST', redirect: 'follow', keepalive: !!keepalive, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                   body: JSON.stringify({ fn: 'apiTrack', args: [S.token, batch] }) })
      .then(function (r) { return r.json(); }).then(function (j) {
        TRK.busy = false;
        if (!j || !j.ok) { return; }                    // ส่งไม่ได้ → เก็บไว้ส่งหลังเข้าระบบใหม่
        TRK.q = TRK.q.filter(function (e) { return batch.indexOf(e) < 0; }); trkSave();
        if (batch.length === 60) setTimeout(trkFlush, 500);
        if (j.data) { TRK.enabled = j.data.enabled !== false; if (j.data.intervalMin && j.data.intervalMin !== TRK.intervalMin) { TRK.intervalMin = j.data.intervalMin; trkTimer(); } }
      }).catch(function () { TRK.busy = false; });
  }
  function trkTimer() {
    if (TRK.timer) clearInterval(TRK.timer);
    TRK.timer = setInterval(function () {
      if (!S.token) return;
      if (document.visibilityState !== 'visible') return trkFlush();
      ping();
    }, Math.max(TRK.intervalMin, 1) * 60000);
  }
  /** รายงานตำแหน่ง: อ่านใหม่ทุกครั้ง อ่านไม่ได้ = ส่งแบบไม่มีพิกัด */
  function ping() {
    var go1 = function () { trk('PING'); trkFlush(); };
    if (posNow(20000) || !navigator.geolocation) return go1();
    navigator.geolocation.getCurrentPosition(function (p) { gotPos(p); go1(); }, go1, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  }
  function trkStart() {
    if (navigator.geolocation && TRK.watch === null) {
      TRK.watch = navigator.geolocation.watchPosition(gotPos, function () { }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    }
    if (navigator.getBattery) navigator.getBattery().then(function (b) {
      var upd = function () { TRK.bat = Math.round(b.level * 100); };
      upd(); b.addEventListener('levelchange', upd);
    }).catch(function () { });
    trk('OPEN');
    setTimeout(function () { if (S.token) ping(); }, 8000);     // รอ GPS จับตำแหน่งได้ก่อน
    trkTimer();
  }
  document.addEventListener('visibilitychange', function () {
    if (!S.token) return;
    trk(document.visibilityState === 'visible' ? 'SHOW' : 'HIDE');
    trkFlush(document.visibilityState !== 'visible');
  });
  window.addEventListener('pagehide', function () { if (S.token) { trk('CLOSE'); trkFlush(true); } });

  // เยี่ยมร้าน (เช็คอิน/เช็คเอาท์) — จำไว้ในเครื่อง เปิดแอปใหม่ก็ยังอยู่
  function curVisit() {
    var v = jget('visit', null);
    if (v && (String(v.at).substring(0, 10) !== ymd() || (v.u && v.u !== myId()))) { LS.del('visit'); return null; }      // ข้ามวันหรือคนละคน → ต้องเช็คอินใหม่
    return v;
  }
  /** ร้านที่เช็คอินวันนี้จากเครื่องนี้ { รหัสร้าน: { at, name } } */
  function visitLog() { var l = jget('vlog.' + myId(), null); return l && l.day === ymd() ? l.in : {}; }
  function visitIn(cid, name, at, g) {
    var v = curVisit();
    if (v && v.cid === cid) return v;
    if (v) trk('VISIT_OUT', { cid: v.cid, note: 'auto', ts: at });
    v = { cid: cid, name: name || cid, at: at, u: myId() };
    var log = visitLog(); if (!log[cid]) { log[cid] = { at: at.substring(11, 16), name: v.name }; jset('vlog.' + myId(), { day: ymd(), in: log }); }
    LS.set('visit', JSON.stringify(v));
    trk('VISIT_IN', g ? { cid: cid, note: '', ts: at, lat: g.lat, lng: g.lng, acc: g.acc } : { cid: cid, note: 'nogps', ts: at, lat: '', lng: '', acc: '' });
    trkFlush();
    return v;
  }
  function visitOut() {
    var v = curVisit();
    if (!v) return;
    trk('VISIT_OUT', { cid: v.cid });
    LS.del('visit');
    trkFlush();
  }
  function visitMin(v) {
    var m = String(v.at).match(/(\d+)-(\d+)-(\d+) (\d+):(\d+)/);
    if (!m) return 0;
    return Math.max(Math.round((Date.now() - new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime()) / 60000), 0);
  }

  // ---------------------------------------------------------------- start / logout
  function logout(expired) {
    if (S.token && !expired) { visitOut(); trk('CLOSE'); trkFlush(true); call('apiLogout', [], true).catch(function () { }); }
    S.token = ''; S.boot = null; S.cat = null; S.parties = null; S.cart = null; S.stack = [];
    LS.del('token');
    if (expired) {
      var wq = obAll().filter(function (x) { return x.st === 'wait'; }).length;
      toast(ERR.ERR_SESSION_EXPIRED + (wq ? ' — มีรายการรอส่ง ' + wq + ' รายการ จะส่งให้หลังเข้าระบบ' : ''), true);
    }
    S.view = { name: 'login', params: {} }; render();
  }
  function start() {
    S.stack = []; S.view = { name: 'home', params: {} };
    render();
    trkStart();
    // เตรียมข้อมูลไว้ในเครื่อง (ใช้ตอนไม่มีสัญญาณ) แล้วส่งรายการที่ค้าง
    var tok = S.token, young = function (fn, raw) { var c = usable(fn, raw); return c && Date.now() - c.at < 60000; };
    var get = function (fn, raw) { return function () { return young(fn, raw) ? null : post(fn, raw); }; };
    var jobs = [function () { return young('apiProductCatalog', [today()]) ? loadCatalog() : loadCatalog(true, true); }, function () { return young('apiPartyList', ['C', '']) ? null : loadParties(true, true); }];
    if (isVan()) { jobs.unshift(function () { return kitLoad(); }); myVans().forEach(function (v) { jobs.push(get('apiStockOnHand', [v.id])); }); jobs.push(get('apiCollectPending', []), get('apiVanDay', []), get('apiDocList', [billsToday()])); }
    jobs.push(function () { return loadLookups(true); }, function () { return loadGeo(true); });
    var i = 0, run = function () {
      if (i >= jobs.length || S.offline || S.token !== tok) return;
      return Promise.resolve().then(jobs[i++]).catch(function () { }).then(run);
    };
    var nextJob = function () { Promise.all([run(), run()]).then(function () { if (S.token === tok) flush(); }); };
    setTimeout(function () { if (!S.offline && S.token === tok) nextJob(); drawNet(); }, 300);
  }
  function boot() {
    $('#back').onclick = back;
    $('#menuBtn').onclick = function () { if (S.view.name !== 'more') go('more'); };
    applyBrand();
    var bl = brands();
    S.url = LS.get('url') || window.DMS_URL || '';
    if (window.DMS_URL && !LS.get('url')) S.url = window.DMS_URL;
    // ลิงก์ที่จำไว้ต้องเป็นแบรนด์ที่ยังอยู่ในรายชื่อ
    if (bl.length && !bl.some(function (b) { return b.url === S.url; })) { S.url = bl[0].url; LS.set('url', S.url); }
    if (!S.url) { S.view = { name: 'setup', params: {} }; render(); return; }
    // แอปขอ PIN ทุกครั้งที่เปิด (ไม่จำการเข้าระบบ)
    LS.del('token');
    applyBrand();
    S.view = { name: 'login', params: {} }; render();
    loadBrand().then(function () { if (S.view && S.view.name === 'login' && !$$('.dots span.on').length && $('#un').value === (LS.get('username') || '') && document.activeElement !== $('#un')) render(); });   // ไม่วาดใหม่ทับ User ที่กำลังพิมพ์
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      var had = !!navigator.serviceWorker.controller, once = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {      // มีรุ่นใหม่ → เปลี่ยนให้เลยถ้ายังอยู่หน้าเข้าระบบและยังไม่ได้พิมพ์
        if (had && !once && !S.token && S.view.name === 'login' && !$$('.dots span.on').length && document.activeElement !== $('#un')) { once = true; location.reload(); }
      });
      navigator.serviceWorker.register('sw.js').catch(function () { });
    }
  }
  window.SalesApp = { S: S, go: go, api: api, start: start, htmlToPng: htmlToPng, visitIn: visitIn, stamp: stamp, printLocal: printLocal };   // สำหรับทดสอบ
  boot();
})();
