/* الفكر الصاعد — small Excel (.xlsx) writer and reader, no external library.
 *
 *   FikrXlsx.download('file.xlsx', [{ name, headers, rows, widths?, rtl? }])
 *       A cell is a string, a number, null, or { text, url } for a clickable link.
 *   await FikrXlsx.read(file)   → rows of the first sheet as arrays of strings (.xlsx or .csv)
 */
(function () {
  const enc = new TextEncoder();
  const esc = (v) => String(v == null ? '' : v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* ───── zip (stored, no compression) ───── */
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) {
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(8, 0, true); local.setUint16(10, 0, true); local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), name, data);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true); cen.setUint16(12, 0, true); cen.setUint16(14, 0x21, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
      cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cenSize = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  /* ───── writer ───── */
  function colName(i) { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; }
  const textOf = (c) => (c && typeof c === 'object' ? c.text : c);

  function sheetXml(sheet, rtl) {
    const rows = [sheet.headers].concat(sheet.rows);
    const nCols = sheet.headers.length;
    const widths = sheet.widths || sheet.headers.map((h, i) => {
      let w = String(h).length + 6;
      for (const r of sheet.rows) w = Math.max(w, String(textOf(r[i]) == null ? '' : textOf(r[i])).length + 2);
      return Math.min(48, Math.max(9, w));
    });
    const links = [];
    const body = rows.map((r, ri) => {
      const cells = [];
      for (let ci = 0; ci < nCols; ci++) {
        const ref = colName(ci) + (ri + 1);
        const c = r[ci];
        const v = textOf(c);
        const st = r.total ? ' s="3"' : ''; // a total row (rows.push(totalRow([...]))) is shaded
        if (v === '' || v == null) { if (ri === 0 || st) cells.push(`<c r="${ref}" s="${ri === 0 ? 1 : 3}"/>`); continue; }
        if (ri === 0) cells.push(`<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
        else if (c && typeof c === 'object' && c.url) { links.push({ ref, url: c.url }); cells.push(`<c r="${ref}" t="inlineStr" s="2"><is><t xml:space="preserve">${esc(v)}</t></is></c>`); }
        else if (typeof v === 'number' && isFinite(v)) cells.push(`<c r="${ref}"${st}><v>${v}</v></c>`);
        else cells.push(`<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
      }
      return `<row r="${ri + 1}"${ri === 0 ? ' ht="22" customHeight="1"' : ''}>${cells.join('')}</row>`;
    }).join('');
    const lastRef = colName(nCols - 1) + rows.length;
    const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
      `<sheetData>${body}</sheetData>` +
      (rows.length > 1 ? `<autoFilter ref="A1:${lastRef}"/>` : '') +
      (links.length ? `<hyperlinks>${links.map((l, i) => `<hyperlink ref="${l.ref}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : '') +
      '</worksheet>';
    const rels = links.length
      ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        links.map((l, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(l.url)}" TargetMode="External"/>`).join('') + '</Relationships>'
      : null;
    return { xml, rels };
  }

  const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    // One font everywhere: Arial has Arabic and Latin letters, so names and numbers match in every
    // sheet and in the printed reports. Bold, black and 12pt so it stays readable on paper.
    `<fonts count="3">${['<color rgb="FF000000"/>', '<color rgb="FFFFFFFF"/>', '<color rgb="FF0F766E"/>'].map((c, i) => `<font><b/>${i === 2 ? '<u/>' : ''}<sz val="12"/>${c}<name val="Arial"/><family val="2"/></font>`).join('')}</fonts>` +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEFEC"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  function sheetName(name, i, used) {
    let n = String(name || 'Sheet' + (i + 1)).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet' + (i + 1);
    while (used.has(n)) n = n.slice(0, 28) + ' ' + (i + 1);
    used.add(n);
    return n;
  }

  function build(sheets) {
    const used = new Set();
    const names = sheets.map((s, i) => sheetName(s.name, i, used));
    const files = [
      { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>' },
      { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>' +
        names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', text: STYLES },
    ];
    sheets.forEach((s, i) => {
      const { xml, rels } = sheetXml(s, s.rtl !== false);
      files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, text: xml });
      if (rels) files.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, text: rels });
    });
    return zip(files);
  }

  function saveBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const download = (filename, sheets) => saveBlob(build(sheets), filename);

  /* ───── reader ───── */
  async function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('unsupported');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function unzip(buf) {
    const view = new DataView(buf), bytes = new Uint8Array(buf);
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('not_zip');
    const count = view.getUint16(end + 10, true);
    let p = view.getUint32(end + 16, true);
    const dec = new TextDecoder();
    const out = {};
    for (let n = 0; n < count; n++) {
      if (view.getUint32(p, true) !== 0x02014b50) break;
      const method = view.getUint16(p + 10, true), csize = view.getUint32(p + 20, true);
      const nlen = view.getUint16(p + 28, true), elen = view.getUint16(p + 30, true), clen = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + elen + clen;
      if (!/^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml)$/.test(name)) continue;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = bytes.subarray(start, start + csize);
      out[name] = dec.decode(method === 0 ? raw : await inflate(raw));
    }
    return out;
  }
  function colIndex(ref) { let n = 0; for (const ch of ref) { if (ch < 'A' || ch > 'Z') break; n = n * 26 + (ch.charCodeAt(0) - 64); } return n - 1; }
  async function readXlsx(buf) {
    const files = await unzip(buf);
    const sheetFile = Object.keys(files).filter((k) => k.startsWith('xl/worksheets/')).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
    if (!sheetFile) throw new Error('no_sheet');
    const parse = (x) => new DOMParser().parseFromString(x, 'application/xml');
    const shared = files['xl/sharedStrings.xml']
      ? Array.from(parse(files['xl/sharedStrings.xml']).getElementsByTagName('si')).map((si) => Array.from(si.getElementsByTagName('t')).filter((t) => t.parentNode.nodeName !== 'rPh').map((t) => t.textContent).join(''))
      : [];
    const rows = [];
    for (const row of Array.from(parse(files[sheetFile]).getElementsByTagName('row'))) {
      const cells = [];
      for (const c of Array.from(row.getElementsByTagName('c'))) {
        const i = colIndex(c.getAttribute('r') || '');
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0];
        let val = '';
        if (t === 's') val = shared[Number(v ? v.textContent : -1)] || '';
        else if (t === 'inlineStr') val = Array.from(c.getElementsByTagName('t')).map((x) => x.textContent).join('');
        else if (v) val = v.textContent;
        cells[i < 0 ? cells.length : i] = val;
      }
      rows.push(Array.from(cells, (x) => (x == null ? '' : String(x).trim())));
    }
    return rows.filter((r) => r.some((c) => c !== ''));
  }

  function parseCsv(text) {
    const s = String(text || '').replace(/^﻿/, '');
    const first = s.split(/\r?\n/)[0] || '';
    const count = (ch) => first.split(ch).length - 1;
    const sep = count('\t') > count(',') && count('\t') > count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
    const rows = [];
    let row = [], cur = '', quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === sep) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.map((r) => r.map((c) => String(c).trim())).filter((r) => r.some((c) => c !== ''));
  }

  async function read(file) {
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 4));
    if (head[0] === 0x50 && head[1] === 0x4B) return readXlsx(buf);
    return parseCsv(new TextDecoder('utf-8').decode(buf));
  }

  const totalRow = (cells) => Object.assign(cells, { total: true });
  window.FikrXlsx = { totalRow, build, download, read, parseCsv, saveBlob };
})();
