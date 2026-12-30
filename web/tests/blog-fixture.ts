import type { Change } from '../lib/blog/model';

export const fixtureArticle: Change = {
  action: 'save',
  target: null,
  published: true,
  slug: 'test-entry',
  en: {
    title: 'Test article',
    summary: 'English summary for browser tests.',
    body: '## Test heading\n\nFirst paragraph.\n\n## Second\n\nAnother paragraph.\n\n## Third\n\nFinal paragraph.',
    seoTitle: '',
    description: '',
  },
  ar: {
    title: 'مقال تجريبي',
    summary: 'ملخص عربي لاختبار العرض.',
    body: '## عنوان تجريبي\n\nالفقرة الأولى.\n\n## الثاني\n\nفقرة أخرى.\n\n## الثالث\n\nالفقرة الأخيرة.',
    seoTitle: '',
    description: '',
  },
};
