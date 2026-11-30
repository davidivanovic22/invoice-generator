import { render } from '@testing-library/react';
import { createEmptyStore, createInvoice, MONTHS, periodLabel } from '../model';
import { InvoiceDocument } from './InvoiceDocument';
import { resolveSeasonal } from './templates';

const novemberInvoice = () => {
  const invoice = createInvoice(createEmptyStore());
  return {
    ...invoice,
    number: '2026-11',
    issueDate: '2026-12-01',
    billingPeriod: 'November 2026',
    design: { ...invoice.design, template: 'seasonal' as const, seasonalVariant: 4 }
  };
};

test('November invoice issued in December renders the November illustration', () => {
  const invoice = novemberInvoice();
  const { container } = render(<InvoiceDocument invoice={invoice} profile={createEmptyStore().profile} />);
  expect(container.querySelector('img')?.getAttribute('src')).toBe('/invoice-motifs/05-november.svg');
});

test.each(['en', 'sr', 'en-sr'] as const)('all generated %s billing months override the issue month', (language) => {
  MONTHS.forEach((month, index) => {
    const invoice = novemberInvoice();
    invoice.billingPeriod = periodLabel(`2026-${String(index + 1).padStart(2, '0')}-01`, language);
    expect(resolveSeasonal(invoice).month).toBe(month);
  });
});

test.each(['novembar 2026.', 'Новембар 2026.', ' NOVEMBER   2026 ', '11/2026', '11.2026.', '2026-11'])(
  'recognizes billing month %s independently of document language', (billingPeriod) => {
    expect(resolveSeasonal({ ...novemberInvoice(), billingPeriod }).month).toBe('november');
  }
);

test.each(['', 'Consulting services', 'November–December 2026', '11/2026 - 12/2026', '00/2026', '13/2026'])(
  'falls back to issue month for an unspecified or ambiguous month: %s', (billingPeriod) => {
    expect(resolveSeasonal({ ...novemberInvoice(), billingPeriod }).month).toBe('december');
  }
);

test('manual month takes precedence while the automatic option still reports the billing month', () => {
  const invoice = novemberInvoice();
  invoice.design.seasonalMonth = 'july';
  expect(resolveSeasonal(invoice)).toMatchObject({ month: 'july', automaticMonth: 'november' });
});

test('January issue date still uses the previous December billing period', () => {
  const invoice = { ...novemberInvoice(), issueDate: '2027-01-01', billingPeriod: 'December 2026' };
  expect(resolveSeasonal(invoice).month).toBe('december');
});
