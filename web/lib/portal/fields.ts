import type { Kind, Operation } from './access';
export type Pair = [string, string];
export const labels: Record<Operation, Pair> = {
  create: ['Send request', 'إرسال الطلب'],
  edit: ['Save changes', 'حفظ التغييرات'],
  submit: ['Submit draft', 'إرسال المسودة'],
  message: ['Send message', 'إرسال رسالة'],
  rate: ['Rate consultation', 'تقييم الاستشارة'],
  dispute: ['Open dispute', 'فتح نزاع'],
  accept: ['Accept quote', 'قبول عرض السعر'],
  reschedule: ['Reschedule call', 'إعادة جدولة المكالمة'],
  cancel: ['Cancel request', 'إلغاء الطلب'],
};
export const words: Record<string, Pair> = {
  pending: ['Pending', 'قيد الانتظار'],
  assigned: ['Assigned', 'تم الإسناد'],
  in_progress: ['In progress', 'قيد التنفيذ'],
  awaiting_info: ['Awaiting information', 'بانتظار المعلومات'],
  responded: ['Responded', 'تم الرد'],
  completed: ['Completed', 'مكتمل'],
  cancelled: ['Cancelled', 'ملغى'],
  disputed: ['Disputed', 'محل نزاع'],
  draft: ['Draft', 'مسودة'],
  submitted: ['Submitted', 'تم الإرسال'],
  under_review: ['Under review', 'قيد المراجعة'],
  research_phase: ['Research', 'قيد البحث'],
  drafting: ['Drafting', 'قيد الصياغة'],
  internal_review: ['Internal review', 'مراجعة داخلية'],
  revision_requested: ['Revision requested', 'طُلب التعديل'],
  revising: ['In revision', 'قيد التعديل'],
  rejected: ['Rejected', 'مرفوض'],
  reconciliation_required: ['Reconciliation required', 'يتطلب تسوية'],
  quote_sent: ['Quote received', 'تم استلام عرض السعر'],
  quote_accepted: ['Quote accepted', 'تم قبول عرض السعر'],
  active: ['Active', 'نشط'],
  closed: ['Closed', 'مغلق'],
  scheduled: ['Scheduled', 'مجدول'],
  rescheduled: ['Rescheduled', 'أُعيدت الجدولة'],
  no_show: ['Missed', 'لم يتم الحضور'],
  paid: ['Paid', 'مدفوع'],
  unpaid: ['Unpaid', 'غير مدفوع'],
  refunded: ['Refunded', 'تم رد المبلغ'],
  failed: ['Failed', 'فشلت العملية'],
  legal_advice: ['Legal advice', 'مشورة قانونية'],
  document_review: ['Document review', 'مراجعة مستندات'],
  contract_drafting: ['Contract drafting', 'صياغة عقود'],
  legal_opinion: ['Legal opinion', 'رأي قانوني'],
  general_inquiry: ['General inquiry', 'استفسار عام'],
  legal_analysis: ['Legal analysis', 'تحليل قانوني'],
  contract_review: ['Contract review', 'مراجعة عقد'],
  compliance_opinion: ['Compliance', 'الامتثال'],
  due_diligence: ['Due diligence', 'العناية الواجبة'],
  litigation_risk: ['Litigation risk', 'مخاطر التقاضي'],
  regulatory_opinion: ['Regulatory opinion', 'رأي تنظيمي'],
  custom: ['Other', 'أخرى'],
  civil: ['Civil', 'مدني'],
  criminal: ['Criminal', 'جنائي'],
  commercial: ['Commercial', 'تجاري'],
  labor: ['Labor', 'عمالي'],
  family: ['Family', 'أسرة'],
  administrative: ['Administrative', 'إداري'],
  real_estate: ['Real estate', 'عقاري'],
  insurance: ['Insurance', 'تأمين'],
  intellectual_property: ['Intellectual property', 'ملكية فكرية'],
  individual: ['Individual', 'فرد'],
  company: ['Company', 'شركة'],
  government: ['Government', 'جهة حكومية'],
  low: ['Low', 'منخفضة'],
  normal: ['Normal', 'عادية'],
  high: ['High', 'مرتفعة'],
  urgent: ['Urgent', 'عاجلة'],
  standard: ['Standard', 'عادية'],
  expedited: ['Expedited', 'مستعجلة'],
  rush: ['Rush', 'سريعة'],
  pdf: ['PDF', 'PDF'],
  word: ['Word', 'Word'],
  both: ['PDF and Word', 'PDF وWord'],
  google_meet: ['Google Meet', 'Google Meet'],
  microsoft_teams: ['Microsoft Teams', 'Microsoft Teams'],
  zoom: ['Zoom', 'Zoom'],
  phone: ['Phone', 'هاتف'],
  internal: ['Internal', 'داخلية'],
};
export type Field = {
  name: string;
  label: Pair;
  min?: number;
  max?: number;
  optional?: boolean;
  choices?: string[];
  type?: 'date' | 'time' | 'datetime-local' | 'number' | 'checkbox';
};
const line = (
  name: string,
  en: string,
  ar: string,
  min: number,
  max: number,
  optional = false,
): Field => ({ name, label: [en, ar], min, max, optional });
const select = (
  name: string,
  en: string,
  ar: string,
  options: string,
  optional = false,
): Field => ({ name, label: [en, ar], choices: options.split(' '), optional });
export function fields(kind: Kind, op: Operation): Field[] {
  const confirm: Field = {
    name: 'confirm',
    type: 'checkbox',
    label: ['I confirm this action', 'أؤكد هذا الإجراء'],
  };
  if (op === 'cancel' || op === 'dispute')
    return [
      line(
        'reason',
        'Reason',
        'السبب',
        op === 'dispute' || kind === 'opinions' ? 10 : 1,
        op === 'dispute' ? 1000 : 500,
      ),
      confirm,
    ];
  if (op === 'submit' || op === 'accept') return [confirm];
  if (op === 'message') return [line('message', 'Message', 'الرسالة', 1, 2000)];
  if (op === 'rate')
    return [
      select('rating', 'Rating out of five', 'التقييم من خمسة', '5 4 3 2 1'),
      line('comment', 'Comment', 'تعليق', 1, 1000, true),
    ];
  if (op === 'reschedule')
    return [
      {
        name: 'scheduledAt',
        type: 'datetime-local',
        label: ['New time (UTC)', 'الموعد الجديد (UTC)'],
      },
      {
        name: 'durationMinutes',
        type: 'number',
        label: ['Duration in minutes', 'المدة بالدقائق'],
        min: 15,
        max: 120,
      },
      line('reason', 'Reason', 'السبب', 1, 500, true),
    ];
  const subject = line(
    'subject',
    'Subject',
    'الموضوع',
    kind === 'opinions' ? 10 : 5,
    200,
  );
  const description = line(
    'description',
    'Description',
    'الوصف',
    kind === 'litigation' ? 50 : 20,
    5000,
  );
  if (kind === 'consultations')
    return [
      select(
        'consultationType',
        'Consultation type',
        'نوع الاستشارة',
        'legal_advice document_review contract_drafting legal_opinion general_inquiry',
      ),
      subject,
      description,
      line('category', 'Legal category', 'التصنيف القانوني', 1, 100, true),
      select(
        'urgency',
        'Urgency',
        'درجة الاستعجال',
        'normal low high urgent',
        true,
      ),
    ];
  if (kind === 'opinions')
    return [
      select(
        'opinionType',
        'Opinion type',
        'نوع الرأي',
        'legal_analysis contract_review compliance_opinion due_diligence litigation_risk regulatory_opinion custom',
      ),
      subject,
      line('country', 'Jurisdiction country', 'دولة الاختصاص القضائي', 1, 100),
      line('legalQuestion', 'Legal question', 'السؤال القانوني', 50, 2000),
      line('backgroundContext', 'Background', 'الخلفية', 100, 5000),
      line('relevantFacts', 'Relevant facts', 'الوقائع ذات الصلة', 100, 5000),
      select(
        'deliveryFormat',
        'Delivery format',
        'صيغة التسليم',
        'pdf word both',
        true,
      ),
    ];
  if (kind === 'calls')
    return [
      line('purpose', 'Purpose of the call', 'الغرض من المكالمة', 10, 1000),
      line(
        'consultationType',
        'Consultation type',
        'نوع الاستشارة',
        1,
        100,
        true,
      ),
      {
        name: 'preferredDate',
        label: ['Preferred date', 'التاريخ المفضل'],
        type: 'date',
        optional: true,
      },
      {
        name: 'preferredTime',
        label: ['Preferred time', 'الوقت المفضل'],
        type: 'time',
        optional: true,
      },
    ];
  const basic = [
    line('title', 'Case title', 'عنوان القضية', 10, 200),
    description,
    line('courtName', 'Court name', 'اسم المحكمة', 1, 200, true),
  ];
  if (op === 'edit') return [...basic, confirm];
  return [
    select(
      'caseType',
      'Case type',
      'نوع القضية',
      'civil criminal commercial labor family administrative real_estate insurance intellectual_property',
    ),
    ...basic,
    line(
      'courtFileNumber',
      'Court file number',
      'رقم ملف المحكمة',
      1,
      100,
      true,
    ),
    ...['plaintiff', 'defendant'].flatMap((p, i) => [
      line(
        p,
        i ? 'Defendant name' : 'Plaintiff name',
        i ? 'اسم المدعى عليه' : 'اسم المدعي',
        1,
        200,
        true,
      ),
      select(
        p + 'Type',
        i ? 'Defendant type' : 'Plaintiff type',
        i ? 'نوع المدعى عليه' : 'نوع المدعي',
        'individual company government',
        true,
      ),
    ]),
  ];
}
