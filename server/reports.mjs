import PDFDocument from 'pdfkit';
import { once } from 'node:events';
import { strToU8, Zip, ZipPassThrough, zipSync } from 'fflate';

const columns = ['Asset', 'Property', 'Category', 'Manufacturer', 'Model', 'Serial number', 'Location', 'Purchase date', 'Purchase price (USD)', 'Replacement cost (USD)', 'Supporting files'];
export function inventory(records) {
  const names = new Map(records.map(r => [r.id, r.name]));
  const docs = new Map();
  for (const file of records.filter(r => r.type === 'documents' && r.assetId)) {
    if (!docs.has(file.assetId)) docs.set(file.assetId, []);
    docs.get(file.assetId).push(file);
  }
  return records.filter(r => r.type === 'assets').sort((a, b) => a.name.localeCompare(b.name)).map(asset => ({
    asset, property: names.get(asset.propertyId), files: docs.get(asset.id) || [],
  }));
}

const xml = (value) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function spreadsheet(items) {
  const rows = [columns, ...items.map(({ asset: a, property, files }) => [
    a.name, property, a.category, a.brand, a.model, a.serial, a.location, a.purchased, a.price,
    a.replacementCost, files.map(f => f.fileName).join(', '),
  ])];
  const wrap = (part) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + part;
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = (type, target) => wrap('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + rel + '/' + type + '" Target="' + target + '"/></Relationships>');
  const sheet = rows.map((row, i) => '<row r="' + (i + 1) + '">' + row.map((v, j) => {
    const address = String.fromCharCode(65 + j) + (i + 1);
    return typeof v === 'number' ? '<c r="' + address + '"><v>' + v + '</v></c>'
      : '<c r="' + address + '" t="inlineStr"><is><t xml:space="preserve">' + xml(v) + '</t></is></c>';
  }).join('') + '</row>').join('');
  return zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': wrap('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels': rels('officeDocument', 'xl/workbook.xml'),
    'xl/_rels/workbook.xml.rels': rels('worksheet', 'worksheets/sheet1.xml'),
    'xl/workbook.xml': wrap('<workbook xmlns="' + ns + '" xmlns:r="' + rel + '"><sheets><sheet name="Inventory" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/worksheets/sheet1.xml': wrap('<worksheet xmlns="' + ns + '"><cols><col min="1" max="8" width="22" customWidth="1"/><col min="9" max="11" width="29" customWidth="1"/></cols><sheetData>' + sheet + '</sheetData></worksheet>'),
  }).map(([path, contents]) => [path, strToU8(contents)])));
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (value) => value == null ? '—' : usd.format(value);

export async function exportEvidence(items, store, output) {
  const zip = new Zip((error, chunk, final) => {
    if (error) return output.destroy(error);
    if (final) return output.end(chunk);
    output.write(chunk);
  });
  const append = async (name, bytes) => {
    if (output.destroyed) return;
    const file = new ZipPassThrough(name);
    zip.add(file);
    file.push(bytes, true);
    if (output.writableNeedDrain) {
      const controller = new AbortController();
      const cancel = () => controller.abort();
      output.once('close', cancel);
      await once(output, 'drain', { signal: controller.signal }).catch(error => {
        if (error.name !== 'AbortError') throw error;
      }).finally(() => output.off('close', cancel));
    }
  };
  await append('Home360-insurance.xlsx', spreadsheet(items));
  for (const { asset, files } of items) {
    for (const file of files) {
      if (output.destroyed) return;
      const bytes = await store.file(file.id);
      if (bytes) await append('attachments/' + asset.id + '/' + file.id + '-' + file.fileName, bytes);
    }
  }
  zip.end();
}

export async function printInventory(items, store, output, household) {
  const pdf = new PDFDocument({ size: 'LETTER', margin: 52, info: { Title: 'Home360 Insurance Inventory' } });
  pdf.pipe(output);
  try {
    pdf.fillColor('#223f35').fontSize(25).text('Insurance inventory');
    pdf.fillColor('#52635b').fontSize(10).text(household + '  |  ' + new Date().toLocaleDateString('en-US'));
    pdf.moveDown();
    if (!items.length) pdf.text('No assets are recorded for this selection.');
    for (const { asset, property, files } of items) {
      if (pdf.y > 550) pdf.addPage();
      pdf.fillColor('#223f35').fontSize(15).text(asset.name);
      pdf.fillColor('#303a35').fontSize(10).text([property, asset.category, asset.location].filter(Boolean).join('  /  '));
      pdf.text([asset.brand, asset.model, asset.serial && 'Serial ' + asset.serial].filter(Boolean).join('  /  ') || 'Manufacturer, model and serial not recorded');
      pdf.text('Purchased ' + (asset.purchased || '—') + '     Original ' + money(asset.price) + '     Replacement ' + money(asset.replacementCost));
      if (files.length) pdf.text('Supporting files: ' + files.map(file => file.fileName).join(', '));
      for (const photo of files.filter(file => file.category === 'Photo' && ['image/jpeg', 'image/png'].includes(file.mime))) {
        const bytes = await store.file(photo.id);
        if (!bytes) continue;
        if (pdf.y > 580) pdf.addPage();
        try {
          pdf.image(bytes, pdf.x, pdf.y + 6, { fit: [150, 100] });
          pdf.y += 112;
        } catch {
          pdf.text('Photo could not be rendered: ' + photo.fileName);
        }
      }
      pdf.moveDown();
    }
  } finally {
    pdf.end();
  }
}

