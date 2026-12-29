/* ใบเสร็จแบบเดียวกับหลังบ้าน (คัดลอกจากหลังบ้านด้วยชุดสร้างไฟล์ อย่าแก้ไฟล์นี้ตรง ๆ) — ใช้พิมพ์ในเครื่องตอนไม่มีสัญญาณ */
/*APPV:25*/
window.RCPT = function (C, doc, items, copyNo) {
'use strict';
function getSettings_() { return C.company; }
function setting_(k, d) { var v = C.company[k]; return v === undefined || v === '' ? d : v; }
function findOne_(t) { return t === 'Customers' ? C.cust : t === 'SalesReps' && C.repName ? { Name: C.repName } : null; }
var DOC_TITLES = {
  PO: ['ใบสั่งซื้อ', 'PURCHASE ORDER'], SO: ['ใบสั่งขาย', 'SALES ORDER'],
  INV: ['ใบกำกับภาษี / ใบแจ้งหนี้', 'TAX INVOICE / INVOICE'], CN: ['ใบลดหนี้ / ใบกำกับภาษี', 'CREDIT NOTE'],
  RT: ['ใบรับคืนสินค้า', 'GOODS RETURN'], GR: ['ใบรับสินค้า', 'GOODS RECEIPT'], TF: ['ใบโอนสินค้า', 'STOCK TRANSFER'],
  VL: ['ใบโหลดสินค้าขึ้นรถ', 'VAN LOAD'], VU: ['ใบคืนสินค้าจากรถ', 'VAN UNLOAD'], CL: ['ใบเสร็จรับเงิน / ใบรับชำระ', 'RECEIPT / COLLECTION'],
  ADJ: ['ใบปรับปรุงสต็อก', 'STOCK ADJUSTMENT'], SC: ['ใบตรวจนับสต็อก', 'STOCK COUNT']
};
function docTitle_(type) {
  if (DOC_TITLES[type]) return DOC_TITLES[type];
  var dt = findOne_('DocTypes', 'DocType', type);
  return dt ? [dt.NameTh, String(dt.NameEn).toUpperCase()] : [type, type];
}
function thaiDate_(ymd) {
  if (!isDate_(ymd)) return '';
  var p = ymd.split('-');
  return Number(p[2]) + '/' + Number(p[1]) + '/' + (Number(p[0]) + 543);
}
function branchText_(p) {
  if (!p) return '';
  if (p.BranchType === 'BRANCH') return 'สาขาที่ ' + str_(p.BranchNo);
  return p.TaxId ? 'สำนักงานใหญ่' : '';
}
function receiptHtml_(doc, items, copyNo) {
  var s = getSettings_();
  var w = settingNum_('RECEIPT_WIDTH_MM', 80) === 58 ? 58 : 80;
  var t = docTitle_(doc.DocType);
  if (doc.DocType === 'INV' && doc.PaymentType !== 'CREDIT') t = ['ใบกำกับภาษี / ใบเสร็จรับเงิน', t[1]];
  copyNo = num_(copyNo);
  var cust = doc.PartyType === 'CUSTOMER' || doc.PartyId ? findOne_('Customers', 'CustomerId', str_(doc.PartyId)) : null;
  var rep = doc.SalesRepId ? findOne_('SalesReps', 'SalesRepId', str_(doc.SalesRepId)) : null;
  var seller = rep ? (rep.Name || rep.SalesRepId) : '';
  var dash = '<div class="hr"></div>';
  var line = function (a, b, bold) {
    return '<div class="row' + (bold ? ' ' + (bold === true ? 'b' : bold) : '') + '"><span>' + a + '</span><span>' + b + '</span></div>';
  };
  var grid = function (a, b, c, d, cls) {
    return '<div class="g4' + (cls ? ' ' + cls : '') + '"><span>' + a + '</span><span class="r">' + b + '</span><span class="r">' + c +
      '</span><span class="r">' + d + '</span></div>';
  };
  var rstyle = setting_('RECEIPT_ITEM_STYLE', 'C');
  var rows = items.map(function (i, n) {
    var disc = num_(i.DiscountAmount);
    var free = bool_(i.IsFree) ? ' (แถม)' : '';
    if (w === 58) {
      var qp = esc_(fmtQty_(i.Qty)) + ' ' + esc_(i.Unit) + ' × ' + money_(i.UnitPrice);
      var gross = round2_(num_(i.Qty) * num_(i.UnitPrice));
      if (rstyle === 'A') {          // แบบคำนวณครบ: ชื่อ → จำนวน×ราคา = ยอด → ส่วนลด → สุทธิ
        return '<div class="it"><div class="nm2">' + (n + 1) + '. ' + esc_(i.ProductName) + free + '</div>' +
          '<div class="sm">รหัส ' + esc_(i.ProductCode) + '</div>' +
          line(qp, money_(gross)) + (disc ? line('ส่วนลด', '-' + money_(disc)) : '') +
          line('สุทธิ', money_(i.LineTotal), 'big2') + '</div>';
      }
      if (rstyle === 'B') {          // แบบป้ายกำกับ: เลขลำดับในกล่องดำ + ป้ายชื่อทุกบรรทัด
        return '<div class="it"><div><span class="no">' + (n + 1) + '</span> <span class="big2">' + esc_(i.ProductCode) + '</span></div>' +
          '<div class="nm2">' + esc_(i.ProductName) + free + '</div>' +
          line('จำนวน', qp) + (disc ? line('ส่วนลด', '-' + money_(disc)) : '') +
          line('รวม', money_(i.LineTotal), 'big2') + '</div>';
      }
      // แบบ C: รหัส → ชื่อ → จำนวน×ราคา → ส่วนลด / สุทธิ
      return '<div class="it"><div class="nm2">' + (n + 1) + '. ' + esc_(i.ProductCode) + '</div>' +
        '<div>' + esc_(i.ProductName) + free + '</div><div>จำนวน ' + qp + '</div>' +
        '<div class="row"><span>' + (disc ? 'ส่วนลด ' + money_(disc) : '') + '</span><span class="big2">' + money_(i.LineTotal) + '</span></div></div>';
    }
    return '<div class="it"><div class="b">' + (n + 1) + '. ' + esc_(i.ProductCode) + ' ' + esc_(i.ProductName) + free + '</div>' +
      grid(esc_(fmtQty_(i.Qty)) + ' ' + esc_(i.Unit), money_(i.UnitPrice), disc ? money_(disc) : '-', money_(i.LineTotal)) + '</div>';
  }).join('');
  var qtyBy = {}, qtyOrder = [];
  items.forEach(function (i) {
    var u = str_(i.Unit) || '-';
    if (!(u in qtyBy)) { qtyBy[u] = 0; qtyOrder.push(u); }
    qtyBy[u] += num_(i.Qty);
  });
  var qtyText = qtyOrder.map(function (u) { return esc_(fmtQty_(roundTo_(qtyBy[u], 4))) + ' ' + esc_(u); }).join(' + ');
  var beforeVat = doc.VatType === 'IN' ? num_(doc.AfterDiscount) - num_(doc.VatAmount) : num_(doc.AfterDiscount);
  var sign = function (label) {
    return '<div class="sg"><span>ลงชื่อ</span><span class="dl"></span></div><div class="c">' + label + '</div>';
  };
  var copyLabel = ['DRAFT', 'PENDING', 'REJECTED'].indexOf(doc.Status) >= 0 ? 'ฉบับร่าง (ยังไม่อนุมัติ)' : (copyNo === 0 ? 'ต้นฉบับ' : 'สำเนา (พิมพ์ครั้งที่ ' + (copyNo + 1) + ')');
  var css = '@page{size:' + w + 'mm auto;margin:2mm}body{width:' + (w - 6) + 'mm;margin:0 auto;font-family:Tahoma,"Noto Sans Thai",sans-serif;' +
    'font-size:' + (w === 58 ? 10 : 12) + 'px;font-weight:bold;color:#000;line-height:1.4}.nm{font-size:1.3em;font-weight:900;line-height:1.3}.big{font-size:1.3em;font-weight:900}.bt span{display:inline-block}.big2{font-size:1.2em;font-weight:900}.nm2{font-weight:900}.sm{font-size:.9em}.no{display:inline-block;background:#000;color:#fff;min-width:1.5em;text-align:center;border-radius:2px;-webkit-print-color-adjust:exact;print-color-adjust:exact}.it+.it{border-top:1px dotted #000;padding-top:3px}.it{margin-bottom:4px}.g3{display:grid;grid-template-columns:minmax(0,1fr) 25% 22%;gap:2px}.c{text-align:center}.r{text-align:right}' +
    '.row{display:flex;justify-content:space-between;align-items:baseline;gap:6px}.row>span:last-child{white-space:nowrap;text-align:right}.b{font-weight:bold}.hr{border-top:1px dashed #000;margin:4px 0}' +
    '.it{margin-bottom:3px}.g4{display:grid;grid-template-columns:minmax(0,1fr) 19% 15% 22%;gap:2px}.hd{font-weight:bold;font-size:.9em;align-items:end}' +
    '.box{border:1px solid #000;margin:3px 14%;padding:1px 0;text-align:center;font-weight:bold}' +
    '.sg{display:flex;align-items:flex-end;gap:4px;margin:18px 2px 0}.dl{flex:1;border-bottom:1px dotted #000;height:1.2em}' +
    '.sgd{display:flex;align-items:flex-end;gap:4px;margin:6px 16% 0}';
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc_(doc.DocNo) + '</title><style>' + css + '</style></head><body>' +
    '<div class="c b">' + esc_(s.COMPANY_NAME) + '</div><div class="c">' + esc_(s.COMPANY_ADDRESS) + '</div>' +
    (s.COMPANY_PHONE ? '<div class="c">โทร ' + esc_(s.COMPANY_PHONE) + '</div>' : '') +
    '<div class="c">เลขประจำตัวผู้เสียภาษี ' + esc_(s.COMPANY_TAX_ID) + ' ' + esc_(s.COMPANY_BRANCH) + '</div>' + dash +
    '<div class="c b">' + esc_(t[0]) + '</div><div class="box">' + copyLabel + '</div>' +
    line('เลขที่', esc_(isTempDocNo_(doc.DocNo) ? 'ร่าง' : doc.DocNo), 'big') + line('วันที่', thaiDate_(doc.DocDate) + (doc.DocTime ? ' ' + esc_(String(doc.DocTime).substring(0, 5)) : '')) +
    (seller ? line('พนักงานขาย', esc_(seller)) : '') + dash +
    (doc.PartyName ? '<div class="nm">' + esc_(doc.PartyName) + '</div>' +
      (doc.PartyId ? '<div>รหัสลูกค้า: ' + esc_(doc.PartyId) + '</div>' : '') +
      '<div>ที่อยู่: ' + esc_(receiptAddr_(doc, cust) || '-') + '</div>' +
      '<div>เลขประจำตัวผู้เสียภาษี: ' + esc_(doc.PartyTaxId || (cust && cust.TaxId) || '-') + '</div>' +
      ((doc.PartyBranch || branchText_(cust)) ? '<div>' + esc_(doc.PartyBranch || branchText_(cust)) + '</div>' : '') +
      (cust && cust.Phone ? '<div>โทร: ' + esc_(cust.Phone) + '</div>' : '') + dash : '') +
    (w === 58 ? '' : '<div class="b">#&nbsp; รหัส &nbsp;คำอธิบาย</div>') + (w === 58 ? line('รายการสินค้า', 'จำนวนเงิน')
      : grid('จำนวน', 'ราคาต่อหน่วย', 'ส่วนลด', 'จำนวนเงินสุทธิ', 'hd')) + dash + rows + dash +
    line('รวมจำนวน', qtyText, 'big2') + dash +
    (num_(doc.HeaderDiscountAmount) ? line('ส่วนลดท้ายบิล :', '-' + money_(doc.HeaderDiscountAmount)) : '') +
    line('จำนวนเงินก่อนภาษีมูลค่าเพิ่ม :', money_(beforeVat)) +
    line('ภาษีมูลค่าเพิ่ม (' + num_(doc.VatRate).toFixed(1) + ' %) :', money_(doc.VatAmount)) +
    line('จำนวนเงินรวมทั้งสิ้น :', money_(doc.NetTotal), 'big') +
    '<div class="c bt">(' + bahtSpans_(doc.NetTotal) + ')</div>' +
    line('ชำระโดย :', ({ CASH: 'เงินสด', TRANSFER: 'เงินโอน', CREDIT: 'เครดิต' })[doc.PaymentType] || '-') + dash +
    sign('(ลูกค้า / ผู้รับสินค้า)') + '<div class="sgd"><span>วันที่</span><span class="dl"></span></div>' +
    sign('(พนักงานขาย' + (seller ? ': ' + esc_(seller) : '') + ')') + '<div class="c">วันที่ ' + thaiDate_(doc.DocDate) + '</div>' + dash +
    '<div class="c">ลูกค้าได้รับสินค้าข้างต้น ครบถ้วน ถูกต้อง และอยู่ในสภาพเรียบร้อยทุกรายการ</div>' +
    '<div class="c b">สินค้าซื้อแล้วไม่รับเปลี่ยนคืน</div>' + dash +
    '<div class="c b">ขอบคุณสำหรับคำสั่งซื้อของคุณ!</div>' + (doc.Status === 'CANCELLED' ? '<div class="c b">*** ยกเลิก ***</div>' : '') +
    '</body></html>';
}
function receiptAddr_(doc, cust) {
  var a = str_(doc.PartyAddress || (cust && cust.Address));
  if (!cust) return a;
  var bkk = /กรุงเทพ/.test(str_(cust.Province));
  var add = function (pre, v) {
    v = str_(v);
    if (v && a.indexOf(v) < 0) a += (a ? ' ' : '') + pre + v;
  };
  add(bkk ? 'แขวง' : 'ต.', cust.Subdistrict);
  add(bkk ? 'เขต' : 'อ.', cust.District);
  add(bkk ? '' : 'จ.', cust.Province);
  add('', cust.Postcode);
  return a;
}
function fmtQty_(n) {
  var v = roundTo_(n, 4);
  return Math.floor(v) === v ? String(v) : String(v);
}
function bahtSpans_(amount) {
  var t = bahtText_(amount), i = t.lastIndexOf('บาท');
  if (i < 0) return '<span>' + esc_(t) + '</span>';
  return '<span>' + esc_(t.substring(0, i + 3)) + '</span><span>' + esc_(t.substring(i + 3)) + '</span>';
}
function bahtText_(amount) {
  var n = round2_(Math.abs(num_(amount)));
  var baht = Math.floor(n);
  var satang = Math.round((n - baht) * 100);
  var digits = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  var units = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
  function read6(num, hasPrefix) {
    var s = String(num), out = '';
    for (var i = 0; i < s.length; i++) {
      var d = Number(s.charAt(i));
      var pos = s.length - i - 1;
      if (d === 0) continue;
      if (pos === 1 && d === 1) out += 'สิบ';
      else if (pos === 1 && d === 2) out += 'ยี่สิบ';
      else if (pos === 0 && d === 1 && (s.length > 1 || hasPrefix)) out += 'เอ็ด';
      else out += digits[d] + units[pos];
    }
    return out;
  }
  function read(num) {
    if (num === 0) return '';
    var millions = Math.floor(num / 1000000);
    var rest = num % 1000000;
    return (millions ? read(millions) + 'ล้าน' : '') + read6(rest, millions > 0);
  }
  var text = baht ? read(baht) + 'บาท' : (satang ? '' : 'ศูนย์บาท');
  text += satang ? read6(satang) + 'สตางค์' : 'ถ้วน';
  return (num_(amount) < 0 ? 'ลบ' : '') + text;
}
function isTempDocNo_(no) {
  return !no || String(no).indexOf('TMP') === 0;
}
function isDate_(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
}
function num_(v) {
  if (v === null || v === undefined || v === '') return 0;
  var n = Number(String(v).replace(/,/g, ''));
  return isFinite(n) ? n : 0;
}
function bool_(v) {
  if (v === true) return true;
  var s = String(v).toUpperCase();
  return s === 'TRUE' || s === '1' || s === 'YES' || s === 'Y';
}
function round2_(n) {
  var x = num_(n), v = Math.abs(x) * 100, r = Math.round(v + v * 1e-14) / 100; return x < 0 && r ? -r : r;
}
function roundTo_(n, digits) {
  var f = Math.pow(10, digits);
  var x = num_(n), v = Math.abs(x) * f, r = Math.round(v + v * 1e-14) / f; return x < 0 && r ? -r : r;
}
function str_(v) {
  return (v === null || v === undefined) ? '' : String(v).trim();
}
function esc_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function money_(n) {
  var v = round2_(n);
  var neg = v < 0;
  var parts = Math.abs(v).toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + parts.join('.');
}
function settingNum_(key, defaultValue) {
  return num_(setting_(key, defaultValue));
}
return receiptHtml_(doc, items, copyNo);
};
