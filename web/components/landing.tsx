'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ease, Skyline } from './public-motion';
import {
  ArrowDown,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  Scale,
} from 'lucide-react';
import { motion, MotionConfig, useReducedMotion } from 'motion/react';
import { translate, services, type Language } from '@/lib/content';
import { Action } from './common';

type Locale = { lang: Language };

export function Hero({
  lang,
  accounts = false,
}: Locale & { accounts?: boolean }) {
  const t = translate(lang);
  return (
    <Skyline home>
      <div className="invitation">
        <div className="balance" aria-hidden="true">
          <Scale size={32} />
        </div>
        <h1 id="welcome">
          {t('Your law firm,', 'مكتب المحاماة')}{' '}
          <em>{t('online.', 'بين يديك')}</em>
        </h1>
        <p>
          {accounts
            ? t(
                'Explore our legal services and contact the firm for advice.',
                'تعرّف على خدماتنا القانونية وتواصل مع المكتب للحصول على المشورة.',
              )
            : t(
                'Consult a lawyer, get a written legal opinion, or follow your case from one online portal.',
                'استشر محاميًا، أو اطلب رأيًا قانونيًا مكتوبًا، أو تابع قضيتك من خلال بوابة واحدة.',
              )}
        </p>
        <Action href="/consultations">
          {accounts
            ? t('Explore consultations', 'تعرّف على الاستشارات')
            : t('Start a consultation', 'ابدأ استشارة')}
        </Action>
      </div>
      <a className="explore" href="#services">
        {t('Explore services', 'تصفّح الخدمات')} <ArrowDown size={16} />
      </a>
    </Skyline>
  );
}

export function ServiceGuide({ lang }: Locale) {
  const t = translate(lang);
  const [active, setActive] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const guide = {
    consultations: [
      t('I have a legal question', 'لديّ سؤال قانوني'),
      t(
        'Describe what happened and what you want to know. Once a lawyer takes your consultation, you can exchange messages in the portal.',
        'اشرح ما حدث وما تريد معرفته. بعد إسناد الاستشارة إلى محامٍ، يمكنك مراسلته من خلال البوابة.',
      ),
      t('Start a consultation', 'ابدأ استشارة'),
    ],
    'legal-opinions': [
      t('I need a written opinion', 'أحتاج إلى رأي قانوني مكتوب'),
      t(
        'Tell the lawyer which decision you’re weighing and which documents matter. Request a written assessment you can refer back to.',
        'حدّد القرار الذي تفكر فيه والمستندات المرتبطة به. اطلب تقييمًا قانونيًا مكتوبًا للرجوع إليه لاحقًا.',
      ),
      t('Request a legal opinion', 'اطلب رأيًا قانونيًا'),
    ],
    litigation: [
      t('I need help with a dispute', 'أحتاج إلى مساعدة في نزاع'),
      t(
        'Name the parties and explain where the dispute stands. You can review a fee quote and track hearing dates in your case file.',
        'اذكر أطراف النزاع والمرحلة التي وصل إليها. يمكنك مراجعة عرض الأتعاب ومتابعة مواعيد الجلسات في ملف القضية.',
      ),
      t('Start a litigation request', 'ابدأ طلب تقاضٍ'),
    ],
    calls: [
      t('I’d like to schedule a call', 'أريد تحديد موعد لمكالمة'),
      t(
        'Suggest a time to speak with a legal professional and give a short summary of your question. Check your portal for confirmation.',
        'اقترح موعدًا للتحدث مع مختص قانوني واكتب نبذة عن سؤالك. تابع تأكيد الموعد في بوابتك.',
      ),
      t('Request a call', 'اطلب مكالمة'),
    ],
  };
  return (
    <div className="service-guide">
      {services.map(({ slug, icon: Icon }) => {
        const [title, summary, link] = guide[slug],
          open = active === slug;
        return (
          <div key={slug} className="choice">
            <h3>
              <button
                type="button"
                id={'select-' + slug}
                aria-controls={'info-' + slug}
                aria-expanded={open}
                onClick={() => setActive(open ? null : slug)}
              >
                <Icon size={26} />
                <span>{title}</span>
                <Plus size={22} />
              </button>
            </h3>
            <motion.div
              role="region"
              id={'info-' + slug}
              aria-labelledby={'select-' + slug}
              inert={!open}
              aria-hidden={!open}
              initial={false}
              animate={{ height: open ? 'auto' : 0, opacity: open ? 1 : 0 }}
              transition={{
                duration: reduced ? 0 : 0.34,
                ease,
                opacity: {
                  duration: reduced ? 0 : 0.18,
                  delay: open && !reduced ? 0.07 : 0,
                },
              }}
            >
              <div className="answer">
                <p>{summary}</p>
                <Link className="text-link" href={'/' + slug}>
                  {link}
                  <ArrowRight size={17} />
                </Link>
              </div>
            </motion.div>
          </div>
        );
      })}
    </div>
  );
}

function Folio({ page }: { page: number }) {
  const reduced = useReducedMotion();
  return (
    <svg
      className="folio"
      viewBox="0 0 280 170"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        stroke="#bb9156"
        d="M32 151h216M16 151h7m234 0h7M63 158h112m12 0h22"
      />
      <motion.g
        animate={{ rotate: page === 1 ? -6 : -12, x: page === 1 ? 8 : 0 }}
        style={{ transformOrigin: '130px 142px' }}
        transition={{ duration: reduced ? 0 : 0.46, ease }}
      >
        <rect x="88" y="26" width="88" height="116" fill="#f1e5d0" rx="3" />
        <path d="M98 42h48m-48 6h36m-36 6h56m-56 6h56m-56 6h56m-56 6h56m-56 6h56m-56 6h56" />
      </motion.g>
      <rect x="99" y="15" width="90" height="128" rx="3" fill="#fffbf3" />
      <rect x="104" y="20" width="80" height="118" rx="1" stroke="#c8a772" />
      <path d="M128 33h32m-43 14h54m-54 7h54m-54 7h44m-44 14h54m-54 7h54m-54 7h32" />
      <motion.g
        key={page}
        initial={reduced ? false : { opacity: 0, x: 7 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.38, ease }}
      >
        {page === 0 ? (
          <>
            <path d="M159 119l4-19 43-62 12 8-43 62z" fill="#172f46" />
            <path
              d="m159 119 4-19 12 8zM201 45l12 8m-16-2 12 8"
              fill="#edc07d"
              stroke="#c28e42"
            />
            <motion.path
              d="M114 120q29-29 12-9t8 1q-5 13 9 1t2 3l10-2"
              initial={false}
              whileInView={reduced ? undefined : { pathLength: [0, 1] }}
              viewport={{ once: true }}
              transition={{ duration: 0.58, ease }}
            />
          </>
        ) : page === 1 ? (
          <>
            <path d="M155 78h73v43h-14v14l-18-14h-41z" fill="#172f46" />
            <path d="M168 94h45m-45 10h31" stroke="#efcc92" />
            <path d="M117 103h56v27h-36l-12 10v-10h-8z" fill="#ecd09e" />
            <path d="M130 116h29" />
          </>
        ) : (
          <>
            <circle cx="181" cy="107" r="31" fill="#17334b" />
            <circle cx="181" cy="107" r="25" stroke="#ecc686" />
            <motion.path
              d="m169 107 8 8 16-17"
              stroke="#ecc686"
              strokeWidth="3"
              initial={false}
              whileInView={reduced ? undefined : { pathLength: [0, 1] }}
              viewport={{ once: true }}
              transition={{ duration: 0.45, ease }}
            />
          </>
        )}
      </motion.g>
    </svg>
  );
}

export function PortalGuide({ lang }: Locale) {
  const t = translate(lang);
  const [index, setIndex] = useState(0);
  const steps = [
    [
      t('Describe your matter', 'اشرح مسألتك'),
      t(
        'Choose a service, add the relevant dates and details, then review your request before you submit it.',
        'اختر الخدمة، وأضف التواريخ والتفاصيل المهمة، ثم راجع طلبك قبل الإرسال.',
      ),
    ],
    [
      t('Follow the conversation', 'تابع المحادثة'),
      t(
        'Check the status of your request and read replies from the lawyer handling your consultation.',
        'تحقّق من حالة طلبك واقرأ ردود المحامي المسؤول عن استشارتك.',
      ),
    ],
    [
      t('Keep the details together', 'ارجع إلى التفاصيل في أي وقت'),
      t(
        'Return to your matter to review a quote or a written opinion. You can also find your documents and invoices in the portal.',
        'ارجع إلى ملفك لمراجعة عرض أتعاب أو رأي مكتوب. يمكنك أيضًا العثور على مستنداتك وفواتيرك في البوابة.',
      ),
    ],
  ];
  const reduced = useReducedMotion();
  return (
    <MotionConfig reducedMotion="user">
      <div className="walkthrough">
        <Folio page={index} />
        <div aria-live="polite" aria-atomic="true">
          {steps.map(([title, copy], i) => (
            <motion.div
              initial={false}
              key={title}
              aria-hidden={i !== index}
              animate={{ opacity: i === index ? 1 : 0 }}
              transition={{ duration: reduced ? 0 : 0.27, ease }}
            >
              <h3>{title}</h3>
              <p>{copy}</p>
            </motion.div>
          ))}
        </div>
        <div className="step-controls">
          <button
            type="button"
            aria-label={t('Previous step', 'الخطوة السابقة')}
            onClick={() => setIndex((index + steps.length - 1) % steps.length)}
          >
            <ChevronLeft size={21} />
          </button>
          <span>
            {t('Step', 'الخطوة')} {(index + 1).toLocaleString(lang)}{' '}
            {t('of', 'من')} {steps.length.toLocaleString(lang)}
          </span>
          <button
            type="button"
            aria-label={t('Next step', 'الخطوة التالية')}
            onClick={() => setIndex((index + 1) % steps.length)}
          >
            <ChevronRight size={21} />
          </button>
        </div>
      </div>
    </MotionConfig>
  );
}
