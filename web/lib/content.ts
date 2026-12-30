import { MessagesSquare, FilePenLine, Landmark, PhoneCall } from 'lucide-react';

export const firm = 'Target firm LLC';
export const phone = { number: '+20 11 07260038', href: 'tel:+201107260038' };
export const nav = [
  ['/', 'Home', 'الرئيسية'],
  ['/services', 'Services', 'الخدمات'],
  ['/memberships', 'Memberships', 'العضويات'],
  ['/blog', 'Blog', 'المدونة'],
  ['/about', 'About', 'عن المكتب'],
  ['/contact', 'Contact', 'اتصل بنا'],
] as const;

export const services = [
  {
    slug: 'consultations',
    icon: MessagesSquare,
    en: {
      title: 'Legal consultations',
      summary: 'Talk through a legal question and explore your options.',
      prompt: 'What would you like to understand?',
      prepare:
        'Make a short timeline of what happened. Note any deadlines and the questions you’d like to ask.',
    },
    ar: {
      title: 'الاستشارات القانونية',
      summary: 'ناقش مسألتك القانونية وتعرّف على الخيارات المتاحة لك.',
      prompt: 'ما الذي تودّ الاستفسار عنه؟',
      prepare:
        'رتّب الأحداث باختصار، ودوّن المواعيد المهمة والأسئلة التي تودّ طرحها.',
    },
  },
  {
    slug: 'legal-opinions',
    icon: FilePenLine,
    en: {
      title: 'Legal opinions',
      summary: 'Request a written assessment of a specific legal issue.',
      prompt: 'What question should the opinion address?',
      prepare:
        'Identify the decision you need to make and list the relevant documents, dates and points you want covered in writing.',
    },
    ar: {
      title: 'الآراء القانونية',
      summary: 'اطلب رأيًا مكتوبًا في مسألة قانونية محددة.',
      prompt: 'ما السؤال الذي تريد رأيًا قانونيًا بشأنه؟',
      prepare:
        'حدّد القرار الذي تحتاج إلى اتخاذه، وجهّز قائمة بالمستندات والتواريخ والنقاط المطلوب تناولها كتابةً.',
    },
  },
  {
    slug: 'litigation',
    icon: Landmark,
    en: {
      title: 'Litigation',
      summary: 'Discuss a dispute and the next steps for your case.',
      prompt: 'Where does your case stand?',
      prepare:
        'Have the names of the parties, the current stage of the dispute and any hearing dates to hand. Ask about the scope of work and a quote.',
    },
    ar: {
      title: 'التقاضي',
      summary: 'ناقش النزاع والخطوات التالية في قضيتك.',
      prompt: 'ما المرحلة التي وصلت إليها قضيتك؟',
      prepare:
        'جهّز أسماء الأطراف ومرحلة النزاع ومواعيد الجلسات إن وجدت. اسأل عن نطاق العمل وعرض الأتعاب.',
    },
  },
  {
    slug: 'calls',
    icon: PhoneCall,
    en: {
      title: 'Scheduled calls',
      summary: 'Arrange a time to speak with a legal professional.',
      prompt: 'When would you like to speak?',
      prepare:
        'Choose a few times that work for you, including your time zone. Have a brief description of your question ready. A call requires confirmation.',
    },
    ar: {
      title: 'المكالمات المجدولة',
      summary: 'حدّد وقتًا مناسبًا للتحدث مع مختص قانوني.',
      prompt: 'متى تفضّل التحدّث؟',
      prepare:
        'حدّد أوقاتًا تناسبك مع ذكر المنطقة الزمنية، وجهّز وصفًا موجزًا لسؤالك. يحتاج موعد المكالمة إلى تأكيد.',
    },
  },
] as const;
export function findService(slug: unknown) {
  return services.find((item) => item.slug === slug);
}
export type Language = 'en' | 'ar';
export const translate = (lang: Language) => (en: string, ar: string) =>
  lang === 'ar' ? ar : en;
