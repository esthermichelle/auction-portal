import { describe, expect, it } from 'vitest';

import {
  buildReleasePassHtml,
  escapeHtml,
  formatArabicAmount,
  formatArabicDate,
  toArabicDigits,
} from '../../src/modules/release-passes/release-pass.document.js';

const PASS = {
  releasePassCode: 'RP-A1B2C3D4E5F6',
  issueDate: '2026-12-17T20:30:00.000Z',
  releaseStatus: 'ISSUED',
  sessionId: '12',
  listingId: '34',
  lotId: '56',
  lotType: 'BULK',
  winningPrice: '1250000.50',
};

const LOT = {
  storageSite: { yardName: 'ساحة الإسكندرية', location: 'ميناء الإسكندرية' },
  items: [
    {
      itemType: 'CAR',
      description: 'تويوتا كورولا 2018',
      chassisNumber: 'JTDBR32E720000001',
      engineCc: 1600,
      condition: 'جيدة',
      governmentBody: { bodyName: 'مصلحة الجمارك' },
      photoUrl: 'https://cdn.example.eg/car.jpg',
    },
    {
      itemType: 'SCRAP',
      description: 'حديد خردة',
      materialType: 'حديد',
      estimatedWeight: '1500.25',
      governmentBody: null,
    },
  ],
};

const SELLER = {
  fname: 'منى',
  minit: null,
  lname: 'حسن',
  department: 'الإفراجات',
  employeeCode: 'EMP-7',
};

const INDIVIDUAL = {
  bidderType: 'INDIVIDUAL',
  username: 'ahmed_k',
  fname: 'أحمد',
  minit: 'م',
  lname: 'كامل',
  nationalId: '29001011234567',
};

const DEALER = {
  bidderType: 'DEALER',
  username: 'nile_trading',
  companyName: 'شركة النيل للتجارة',
  commercialRegisterNo: 'CR-555',
  taxRegisterNo: 'TX-777',
};

describe('number and date formatting', () => {
  it('converts digits to Arabic-Indic', () => {
    expect(toArabicDigits('RP 2026-09')).toBe('RP ٢٠٢٦-٠٩');
  });

  it.each([
    ['1250000.50', '١٬٢٥٠٬٠٠٠٫٥٠'],
    ['999999999999.99', '٩٩٩٬٩٩٩٬٩٩٩٬٩٩٩٫٩٩'],
    ['100.01', '١٠٠٫٠١'],
    ['0.00', '٠٫٠٠'],
    ['500', '٥٠٠'],
  ])('formats %s from the exact decimal string', (input, expected) => {
    expect(formatArabicAmount(input)).toBe(expected);
  });

  it('escapes anything that is not a plain decimal', () => {
    expect(formatArabicAmount('<b>1</b>')).toBe('&lt;b&gt;1&lt;/b&gt;');
  });

  it('formats dates in Cairo time with Arabic digits', () => {
    expect(formatArabicDate('2026-12-17T20:30:00.000Z')).toBe(
      '١٧ ديسمبر ٢٠٢٦ في ١٠:٣٠ م',
    );
    expect(formatArabicDate(null)).toBe('—');
  });

  it('escapes HTML special characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
  });
});

describe('buildReleasePassHtml', () => {
  it('builds an Arabic right-to-left document with the pass, lot, buyer and yard', () => {
    const html = buildReleasePassHtml({
      pass: PASS,
      lot: LOT,
      winner: INDIVIDUAL,
      seller: SELLER,
    });

    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('تصريح إفراج جمركي');
    expect(html).toContain('<bdi dir="ltr" class="ltr">RP-A1B2C3D4E5F6</bdi>');
    expect(html).toContain('١٬٢٥٠٬٠٠٠٫٥٠ جنيه مصري');
    expect(html).toContain('مجموعة سيارات');
    expect(html).toContain('أحمد م كامل');
    expect(html).toContain('29001011234567');
    expect(html).toContain('JTDBR32E720000001');
    expect(html).toContain('١٦٠٠ سي سي');
    expect(html).toContain('١٬٥٠٠٫٢٥');
    expect(html).toContain('ساحة الإسكندرية');
    expect(html).toContain('منى حسن');
    expect(html).toContain('الأصناف المفرج عنها (٢)');
    expect(html).not.toContain('شركة');
  });

  it('shows company and register numbers for a dealer', () => {
    const html = buildReleasePassHtml({
      pass: PASS,
      lot: LOT,
      winner: DEALER,
      seller: SELLER,
    });

    expect(html).toContain('شركة النيل للتجارة');
    expect(html).toContain('CR-555');
    expect(html).toContain('TX-777');
    expect(html).not.toContain('الرقم القومي');
  });

  it('embeds the bundled font and links to nothing external', () => {
    const html = buildReleasePassHtml({
      pass: PASS,
      lot: LOT,
      winner: INDIVIDUAL,
      seller: SELLER,
    });

    expect(html).toMatch(/src: url\('data:font\/ttf;base64,AAEAAA/);
    expect(html).not.toMatch(/(src|href)=["']?https?:/i);
    expect(html).not.toContain('cdn.example.eg');
  });

  it('escapes every value that comes from the database', () => {
    const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    const html = buildReleasePassHtml({
      pass: { ...PASS, releasePassCode: evil },
      lot: {
        storageSite: { yardName: evil, location: evil },
        items: [
          {
            ...LOT.items[0],
            description: evil,
            chassisNumber: evil,
            condition: evil,
          },
        ],
      },
      winner: { ...INDIVIDUAL, fname: evil, nationalId: evil, username: evil },
      seller: { ...SELLER, department: evil, employeeCode: evil },
    });

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});
