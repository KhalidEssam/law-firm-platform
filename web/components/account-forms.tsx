'use client';
import { useEffect, useState, useTransition } from 'react';
import {
  ages,
  sectors,
  genders,
  changes,
  phoneNumber,
  otpCode,
} from '@/lib/auth/contracts';
import { mobileAction, saveProfile } from '@/lib/auth/actions';
import { translate, type Language } from '@/lib/content';

type Props = { lang: Language; formKey: string };
function Feedback({
  status,
  lang,
  invalid,
}: {
  status: number;
  lang: Language;
  invalid: string;
}) {
  const tr = translate(lang);
  const labels: Record<number, string> = {
    200: tr('Changes saved.', 'تم حفظ التغييرات.'),
    201: tr('A verification code was sent.', 'تم إرسال رمز تحقق.'),
    400: invalid,
    409: tr(
      'Your account changed. Reload this page before continuing.',
      'تغيّر حسابك. أعد تحميل الصفحة قبل المتابعة.',
    ),
    410: tr(
      'The code has expired. Request a new code.',
      'انتهت صلاحية الرمز. اطلب رمزًا جديدًا.',
    ),
    429: tr(
      'Please wait before trying again.',
      'يرجى الانتظار قبل المحاولة مجددًا.',
    ),
  };
  if (!status || status === 204) return null;
  return (
    <p
      role={status >= 400 ? 'alert' : 'status'}
      className={status >= 400 ? 'problem' : 'success'}
    >
      {labels[status] ??
        tr(
          'We couldn’t confirm this action. Check your account before trying again.',
          'تعذّر تأكيد الإجراء. راجع حسابك قبل المحاولة مجددًا.',
        )}
    </p>
  );
}

export function ProfileForm({
  lang,
  formKey,
  values,
  readOnly,
}: Props & { values: Record<string, string>; readOnly: boolean }) {
  const tr = translate(lang);
  const [draft, setDraft] = useState(values);
  const [status, setStatus] = useState(0);
  const [busy, start] = useTransition();
  const labels: Record<string, string> = {
    fullName: tr('Full name', 'الاسم الكامل'),
    city: tr('City', 'المدينة'),
    profession: tr('Profession', 'المهنة'),
    nationality: tr('Nationality', 'الجنسية'),
    gender: tr('Gender', 'النوع'),
    ageGroup: tr('Age group', 'الفئة العمرية'),
    employmentSector: tr('Employment sector', 'قطاع العمل'),
    photo: tr('Photo URL (HTTPS)', 'رابط الصورة (HTTPS)'),
    biography: tr('Biography', 'نبذة عنك'),
  };
  const options: Record<string, readonly string[]> = {
    gender: genders,
    ageGroup: ages,
    employmentSector: sectors,
  };
  const choices: Record<string, string> = {
    male: tr('Male', 'ذكر'),
    female: tr('Female', 'أنثى'),
    other: tr('Other', 'آخر'),
    prefer_not_to_say: tr('Prefer not to say', 'أفضل عدم الإفصاح'),
    public: tr('Public', 'حكومي'),
    private: tr('Private', 'خاص'),
    self_employed: tr('Self-employed', 'عمل حر'),
    unemployed: tr('Unemployed', 'لا أعمل'),
    student: tr('Student', 'طالب'),
    retired: tr('Retired', 'متقاعد'),
  };
  const edits = Object.fromEntries(
    Object.entries(draft).filter(([key, value]) => value !== values[key]),
  );
  const parsed = changes.safeParse(edits);
  const invalid = parsed.success
    ? []
    : parsed.error.issues.map((e) => e.path[0]);
  return (
    <form
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        if (readOnly || busy || !parsed.success) return;
        start(async () => {
          try {
            const result = await saveProfile(formKey, parsed.data);
            if (result === 200)
              setDraft({ ...draft, ...parsed.data } as Record<string, string>);
            setStatus(result);
          } catch {
            setStatus(503);
          }
        });
      }}
    >
      <fieldset disabled={readOnly || busy} className="fields">
        {Object.entries(labels).map(([key, label]) => {
          const error = invalid.includes(key);
          const props = {
            id: key,
            name: key,
            value: draft[key],
            onChange: (
              event: React.ChangeEvent<
                HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
              >,
            ) => {
              setDraft({ ...draft, [key]: event.target.value });
              setStatus(0);
            },
            'aria-invalid': error,
            'aria-describedby': error ? key + '-error' : undefined,
          };
          return (
            <div className={key === 'biography' ? 'wide' : ''} key={key}>
              <label htmlFor={key}>{label}</label>
              {options[key] ? (
                <select {...props}>
                  <option value="" disabled={!!values[key]}>
                    {tr('Not specified', 'غير محدد')}
                  </option>
                  {options[key].map((option) => (
                    <option key={option} value={option}>
                      {choices[option] ?? option}
                    </option>
                  ))}
                </select>
              ) : key === 'biography' ? (
                <textarea {...props} rows={3} maxLength={500} dir="auto" />
              ) : (
                <input
                  {...props}
                  type={key === 'photo' ? 'url' : 'text'}
                  maxLength={key === 'fullName' ? 100 : undefined}
                  dir="auto"
                />
              )}
              {error && (
                <small id={key + '-error'} className="problem">
                  {key === 'biography'
                    ? tr('Use 10–500 characters.', 'استخدم من ١٠ إلى ٥٠٠ حرف.')
                    : key === 'photo'
                      ? tr('Enter a valid HTTPS URL.', 'أدخل رابط HTTPS صالحًا.')
                      : key === 'fullName'
                        ? tr(
                            'Enter a name up to 100 characters.',
                            'أدخل اسمًا حتى ١٠٠ حرف.',
                          )
                        : tr(
                            'Enter at least two characters.',
                            'أدخل حرفين على الأقل.',
                          )}
                </small>
              )}
            </div>
          );
        })}
      </fieldset>
      {!readOnly && (
        <>
          <Feedback
            lang={lang}
            status={status}
            invalid={tr(
              'Check the changed fields and try again.',
              'تحقق من الحقول المعدلة وحاول مرة أخرى.',
            )}
          />
          <button className="action" disabled={!parsed.success || busy}>
            {busy
              ? tr('Saving…', 'جارٍ الحفظ…')
              : tr('Save changes', 'حفظ التغييرات')}
          </button>
        </>
      )}
    </form>
  );
}

export function MobileForm({
  lang,
  formKey,
  pending,
}: Props & { pending?: { last: string; expires: number; resend: number } }) {
  const tr = translate(lang);
  const [busy, start] = useTransition();
  const [status, setStatus] = useState(0);
  const [time, setTime] = useState(0);
  const [number, setNumber] = useState('');
  const [code, setCode] = useState('');
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pending]);
  const expired = !!pending && time >= pending.expires;
  const wait =
    pending && time
      ? Math.max(0, Math.ceil((pending.resend - time) / 1000))
      : 0;
  function submit(mode: Parameters<typeof mobileAction>[1]) {
    if (busy) return;
    const value = mode === 'verify' ? code : mode === 'send' ? number : '';
    setCode('');
    start(async () => {
      try {
        const result = await mobileAction(formKey, mode, value);
        setStatus(result);
        if (result === 201) setNumber('');
      } catch {
        setStatus(503);
      }
    });
  }
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        submit(pending ? 'verify' : 'send');
      }}
      className="mobile-form"
    >
      {pending ? (
        <>
          <p>
            {tr(
              'Enter the six-digit code sent to the number ending in ',
              'أدخل الرمز المكوّن من ستة أرقام المرسَل إلى الرقم المنتهي بـ ',
            )}
            <bdi>{pending.last}</bdi>.
          </p>
          <label htmlFor="code">{tr('Verification code', 'رمز التحقق')}</label>
          <input
            id="code"
            autoComplete="one-time-code"
            inputMode="numeric"
            dir="ltr"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy || expired}
          />
          <p>
            {expired
              ? tr('Code expired.', 'انتهت صلاحية الرمز.')
              : tr('Expires at ', 'تنتهي صلاحيته في ')}
            {!expired && (
              <time
                dateTime={new Date(pending.expires).toISOString()}
                suppressHydrationWarning
              >
                {new Date(pending.expires).toLocaleTimeString(
                  lang === 'ar' ? 'ar-EG' : 'en',
                  { timeZoneName: 'short' },
                )}
              </time>
            )}
          </p>
          <button
            className="action"
            disabled={busy || expired || !otpCode.safeParse(code).success}
          >
            {tr('Verify code', 'تحقق من الرمز')}
          </button>
          <div className="actions">
            <button
              type="button"
              className="text-link"
              disabled={!time || busy || wait > 0}
              onClick={() => submit('resend')}
            >
              {tr('Resend code', 'إعادة الإرسال')}
              {wait > 0 ? ' (' + wait + ')' : ''}
            </button>
            <button
              type="button"
              className="text-link"
              disabled={busy}
              onClick={() => submit('change')}
            >
              {tr('Change number', 'تغيير الرقم')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            {tr(
              'Enter your number with + and the country code. You’ll receive a one-time code on WhatsApp.',
              'أدخل رقمك مع علامة + ورمز الدولة. سيصلك رمز تحقق عبر واتساب.',
            )}
          </p>
          <label htmlFor="mobile">{tr('Mobile number', 'رقم الهاتف')}</label>
          <input
            id="mobile"
            dir="ltr"
            type="tel"
            autoComplete="tel"
            maxLength={24}
            value={number}
            disabled={busy}
            onChange={(e) => setNumber(e.target.value)}
          />
          {number && !phoneNumber.safeParse(number).success && (
            <small className="problem">
              {tr(
                'Use + followed by 10–15 digits.',
                'استخدم + ثم من ١٠ إلى ١٥ رقمًا.',
              )}
            </small>
          )}
          <button
            className="action"
            disabled={busy || !phoneNumber.safeParse(number).success}
          >
            {tr('Send code', 'إرسال الرمز')}
          </button>
        </>
      )}
      <Feedback
        lang={lang}
        status={status}
        invalid={
          pending
            ? tr(
                'Check the code or request another after the waiting period.',
                'تحقق من الرمز أو اطلب رمزًا جديدًا بعد فترة الانتظار.',
              )
            : tr(
                'Check your number or try again later.',
                'تحقق من رقمك أو حاول لاحقًا.',
              )
        }
      />
    </form>
  );
}
