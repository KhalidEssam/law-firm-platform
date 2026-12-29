import { translate, type Language } from '@/lib/content';
export const adminLabel = (lang: Language, key: string) => {
  const t = translate(lang);
  const glossary: Record<string, string> = {
    completed: t('Completed', 'مكتمل'),
    pending: t('Pending', 'قيد الانتظار'),
    processing: t('Processing', 'قيد المعالجة'),
    retrying: t('Retrying', 'إعادة المحاولة'),
    failed: t('Failed', 'فشل'),
    counter: t('Counter', 'عدّاد'),
    gauge: t('Gauge', 'مقياس'),
    monthly: t('Monthly', 'شهري'),
    quarterly: t('Quarterly', 'ربع سنوي'),
    yearly: t('Yearly', 'سنوي'),
    consultation: t('Consultation', 'استشارة'),
    legal_opinion: t('Legal opinion', 'رأي قانوني'),
    litigation: t('Litigation', 'تقاضٍ'),
    call: t('Call', 'مكالمة'),
    service: t('Service', 'خدمة'),
    round_robin: t('Round robin', 'بالتناوب'),
    load_balanced: t('Balance workload', 'توزيع حسب عبء العمل'),
    specialized: t('By specialization', 'حسب التخصص'),
    manual: t('Manual', 'يدوي'),
    email: t('Email', 'البريد الإلكتروني'),
    in_app: t('In app', 'داخل التطبيق'),
    true: t('Active', 'نشط'),
    false: t('Inactive', 'غير نشط'),
    financial: t('Financial', 'مالي'),
    compliance: t('Compliance', 'امتثال'),
    performance: t('Performance', 'أداء'),
    operational: t('Operational', 'تشغيلي'),
    invoices: t('Invoices', 'الفواتير'),
    transactions: t('Transactions', 'المعاملات'),
    all: t('All memberships', 'جميع العضويات'),
    expiring: t('Expiring in 30 days', 'تنتهي خلال ٣٠ يومًا'),
  };
  return Object.hasOwn(glossary, key) ? glossary[key] : undefined;
};
