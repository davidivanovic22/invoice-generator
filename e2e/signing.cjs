// Run after a local-only build: SIGNING_BUILD_DIR=build-local/signing node e2e/signing.cjs
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { PDFDocument, degrees, PDFName } = require('pdf-lib');
const JSZip = require('jszip');

const root = path.resolve(__dirname, '..', process.env.SIGNING_BUILD_DIR || 'build');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const server = http.createServer((request, response) => {
  let file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
});

const party = name => ({ name, address: '', cityCountry: '', taxIdLabel: '', taxId: '', regIdLabel: '', regNo: '', email: '' });
const fixture = {
  version: 2, clients: [],
  profile: {
    party: party('Signing Test PR'), bank: { iban: '', swift: '', bankName: '' }, logo: '', signature: '', yearlyTax: {},
    defaults: { currency: 'EUR', vatPercent: 0, paymentDays: 14, note: '', numberPrefix: '', language: 'en', template: 'modern', accentColor: '#4f46e5', unit: 'h' }
  },
  invoices: [{
    id: 'signing-test', number: '2026-001', status: 'draft', issueDate: '2026-10-29', serviceDate: '', dueDate: '2026-11-12', billingPeriod: '', currency: 'EUR', vatPercent: 0,
    issuer: party('Signing Test PR'), client: party('Test client'), clientId: null, bank: { iban: '', swift: '', bankName: '' },
    items: [{ id: 'line', title: 'Services', description: '', quantity: 1, unit: 'h', unitPrice: 100 }],
    note: '', logo: '', signature: '', design: { template: 'modern', accentColor: '#4f46e5', language: 'en', showSignature: false },
    paidAt: null, repeatDay: null, createdAt: '2026-10-29T10:00:00Z', updatedAt: '2026-10-29T10:00:00Z'
  }]
};

const draw = async page => {
  const canvas = page.getByLabel('Draw your signature', { exact: true });
  const rect = await canvas.boundingBox();
  assert.ok(rect.width < 520, 'The responsive drawing canvas should fit the dialog.');
  await page.mouse.move(rect.x + 30, rect.y + 70);
  await page.mouse.down();
  for (let step = 0; step < 30; step++) await page.mouse.move(rect.x + 30 + step * 5, rect.y + 65 + Math.sin(step / 2) * 20);
  await page.mouse.up();
  await page.getByRole('button', { name: 'Use this signature', exact: true }).click();
};

const upload = (page, name, mimeType, buffer) => page.locator('input[type="file"][accept*=".pdf"]').setInputFiles({ name, mimeType, buffer });
const box = page => page.evaluate(element => ({
  x: parseFloat(element.parentElement.style.left), y: parseFloat(element.parentElement.style.top),
  width: parseFloat(element.parentElement.style.width), height: parseFloat(element.parentElement.style.height)
}));

const downloadSigned = async page => {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download signed PDF', exact: true }).click();
  const download = await downloading;
  return { document: await PDFDocument.load(fs.readFileSync(await download.path())), name: download.suggestedFilename() };
};

const hasVisibleContent = async page => {
  const count = await page.getByAltText('PDF page 1', { exact: true }).evaluate(async image => {
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    for (let index = 0; index < pixels.length; index += 4) if (pixels[index] < 220 || pixels[index + 1] < 220 || pixels[index + 2] < 220) dark++;
    return dark;
  });
  assert.ok(count > 100, 'Converted content is visible rather than a blank page.');
};

const wordFixture = async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/><w:sz w:val="36"/><w:color w:val="1D4ED8"/></w:rPr><w:t>Personal agreement</w:t></w:r></w:p><w:p><w:r><w:t>This document belongs to the user, independently of any invoice.</w:t></w:r></w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p><w:r><w:t>Second page: sign anywhere below.</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>');
  return zip.generateAsync({ type: 'nodebuffer' });
};

(async () => {
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'Build the app before running this test.');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL === 'chromium' ? undefined : process.env.PW_CHANNEL || 'chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const errors = [];
  await context.route('**/*', route => {
    const request = new URL(route.request().url());
    if (request.protocol === 'http:' && request.origin !== url) return route.abort();
    if (request.protocol === 'https:') return route.abort();
    return route.continue();
  });
  await context.addInitScript(data => {
    if (sessionStorage.getItem('signing-seeded')) return;
    localStorage.setItem('studio.lang', 'en');
    localStorage.setItem('studio.onboarded', '1');
    localStorage.setItem('studio.invoices.v2', JSON.stringify(data));
    sessionStorage.setItem('signing-seeded', '1');
  }, fixture);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`${url}/invoices/signing-test`);
    await page.getByRole('button', { name: 'Sign document', exact: true }).click();
    await draw(page);
    await page.getByRole('checkbox', { name: 'Save as my business signature for future documents' }).check();
    await page.getByRole('button', { name: 'Apply signature', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('studio.invoices.v2')).invoices[0].signature.startsWith('data:image/png'));
    const signed = await page.evaluate(() => JSON.parse(localStorage.getItem('studio.invoices.v2')));
    assert.equal(signed.invoices[0].design.showSignature, true);
    assert.equal(signed.invoices[0].status, 'draft');
    assert.equal(signed.profile.signature, signed.invoices[0].signature);
    await page.getByRole('button', { name: 'Undo (Ctrl+Z)', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('studio.invoices.v2')).invoices[0].signature === '');
    await page.getByRole('button', { name: 'Redo (Ctrl+Y)', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('studio.invoices.v2')).invoices[0].signature !== '');
    console.log('PASS: invoice signing, profile reuse and undo/redo');

    const document = await PDFDocument.create();
    const originalPage = document.addPage([600, 800]);
    originalPage.drawText('Original selectable text');
    const rotated = document.addPage([600, 800]);
    rotated.setCropBox(50, 100, 400, 500);
    rotated.setRotation(degrees(90));
    rotated.drawText('Rotated cropped page', { x: 80, y: 180 });
    const input = Buffer.from(await document.save());
    await page.goto(`${url}/sign`);
    await upload(page, 'contract.pdf', 'application/pdf', input);
    const firstPage = page.getByRole('button', { name: 'Place signature on page 1' });
    await firstPage.click({ position: { x: 150, y: 300 } });
    const signature = page.getByRole('button', { name: 'Move signature 1', exact: true });
    const beforeMove = await box(signature);
    await signature.scrollIntoViewIfNeeded();
    let bounds = await signature.boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2 + 65, bounds.y + bounds.height / 2 + 40, { steps: 8 });
    await page.mouse.up();
    const afterMove = await box(signature);
    assert.ok(afterMove.x > beforeMove.x && afterMove.y > beforeMove.y, 'The signature can be dragged to a new location.');
    assert.equal(afterMove.width, beforeMove.width);
    const handle = page.getByRole('button', { name: 'Resize signature 1', exact: true });
    bounds = await handle.boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2 + 45, bounds.y + bounds.height / 2 + 15, { steps: 8 });
    await page.mouse.up();
    const resized = await box(signature);
    assert.ok(resized.width > afterMove.width, 'The corner handle resizes the placed signature.');
    assert.ok(Math.abs(resized.width / resized.height - afterMove.width / afterMove.height) < 0.0001, 'Resizing preserves the image proportions.');
    await signature.press('ArrowRight');
    assert.ok((await box(signature)).x > resized.x, 'Keyboard arrows move the selected signature.');
    assert.equal(await page.locator('[data-signature-id]').count(), 1, 'Dragging does not add accidental duplicate signatures.');
    console.log('PASS: dragging, corner resizing, preserved proportions and keyboard positioning');
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await page.getByRole('button', { name: 'Place signature on page 2' }).click({ position: { x: 180, y: 130 } });
    const beforeZoom = await box(page.getByRole('button', { name: 'Move signature 2', exact: true }));
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    assert.deepEqual(await box(page.getByRole('button', { name: 'Move signature 2', exact: true })), beforeZoom, 'Zoom preserves normalized signature positions.');
    await page.getByTitle('Fit page', { exact: true }).click();
    const downloaded = await downloadSigned(page);
    assert.equal(downloaded.name, 'contract-signed.pdf');
    const result = downloaded.document;
    assert.equal(result.getPageCount(), 2);
    assert.equal(result.getPage(1).getRotation().angle, 90);
    assert.deepEqual(result.getPage(1).getCropBox(), { x: 50, y: 100, width: 400, height: 500 });
    for (const pdfPage of result.getPages()) assert.ok(pdfPage.node.Resources().lookup(PDFName.of('XObject')), 'Every selected page has an embedded signature.');
    await page.getByRole('button', { name: 'Remove signature 1', exact: true }).click();
    await page.getByRole('button', { name: 'Remove signature 1', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Download signed PDF', exact: true }).isDisabled(), true);
    console.log('PASS: local PDF rendering, rotated/cropped pages, multiple signatures, removal and download');

    await upload(page, 'broken.pdf', 'application/pdf', Buffer.from('broken pdf'));
    await page.getByRole('alert').filter({ hasText: 'This document could not be opened.' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Choose another document', exact: true }).isEnabled(), true);
    console.log('PASS: invalid PDFs fail visibly and allow another upload');

    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 600; canvas.height = 900;
      const context = canvas.getContext('2d');
      context.fillStyle = 'white'; context.fillRect(0, 0, 600, 900);
      context.fillStyle = '#1d4ed8'; context.font = '32px Arial'; context.fillText('My scanned statement', 40, 80);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await upload(page, 'statement.png', 'image/png', Buffer.from(png, 'base64'));
    await page.getByRole('button', { name: 'Place signature on page 1' }).click({ position: { x: 120, y: 220 } });
    await hasVisibleContent(page);
    const imageResult = await downloadSigned(page);
    assert.equal(imageResult.name, 'statement-signed.pdf');
    assert.equal(imageResult.document.getPageCount(), 1);
    assert.equal(imageResult.document.getPage(0).node.Resources().lookup(PDFName.of('XObject')).keys().length, 2);
    console.log('PASS: user images convert locally and download with a placed signature');

    await upload(page, 'agreement.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', await wordFixture());
    await page.getByText('Page 1 of 2', { exact: true }).waitFor();
    await hasVisibleContent(page);
    const review = path.resolve(__dirname, '..', 'build-local', 'signing-review');
    fs.mkdirSync(review, { recursive: true });
    await page.screenshot({ path: path.join(review, 'word-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await page.getByRole('button', { name: 'Place signature on page 2' }).click({ position: { x: 170, y: 160 } });
    const wordResult = await downloadSigned(page);
    assert.equal(wordResult.name, 'agreement-signed.pdf');
    assert.equal(wordResult.document.getPageCount(), 2);
    assert.equal(wordResult.document.getPage(1).node.Resources().lookup(PDFName.of('XObject')).keys().length, 2);
    console.log('PASS: Word documents keep rendered page breaks and produce a signed PDF');

    const text = Array.from({ length: 130 }, (_, index) => `Line ${index + 1}: Moj dokument, č ć ž š đ — потпис.`).join('\n');
    await upload(page, 'notes.txt', 'text/plain', Buffer.from(text));
    await page.getByText('Page 1 of 3', { exact: true }).waitFor();
    await hasVisibleContent(page);
    await page.getByRole('button', { name: 'Place signature on page 1' }).click({ position: { x: 160, y: 150 } });
    const textResult = await downloadSigned(page);
    assert.equal(textResult.name, 'notes-signed.pdf');
    assert.equal(textResult.document.getPageCount(), 3);
    console.log('PASS: long text documents paginate and preserve visible Unicode content');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Change signature', exact: true }).click();
    await page.getByRole('button', { name: 'Redraw', exact: true }).click();
    await draw(page);
    await page.getByRole('button', { name: 'Apply signature', exact: true }).click();
    await page.getByRole('button', { name: 'Place signature on page 1' }).click({ position: { x: 100, y: 180 } });
    const mobileSignature = page.getByRole('button', { name: 'Move signature 1', exact: true });
    await mobileSignature.focus();
    const beforeKeyboard = await box(mobileSignature);
    await mobileSignature.press('ArrowDown');
    assert.ok((await box(mobileSignature)).y > beforeKeyboard.y);
    await page.screenshot({ path: path.join(review, 'mobile.png'), fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false, 'The signing screen fits a phone.');
    assert.deepEqual(errors, []);
    console.log('PASS: mobile drawing and layout; no browser errors');
  } catch (error) {
    console.error(await page.locator('body').innerText());
    console.error('Browser errors:', errors);
    throw error;
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
