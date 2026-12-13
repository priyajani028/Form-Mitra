import type { EntryDetail } from '@/lib/desk/entry';
import type { Lang } from '@/lib/types';

/**
 * Sample forms for the demo desk (/desk-demo). Made-up names and values only: no Aadhaar, no phone numbers. Each was
 * sent `agoMin` minutes before the page opened; newest first.
 */

const HOUR = 3_600_000;
const MINUTE = 60_000;

type Sample = {
  id: string;
  token: string;
  skillId: string;
  lang: Lang;
  status: EntryDetail['status'];
  agoMin: number;
  answers: EntryDetail['answers'];
  papers: EntryDetail['papers'];
};

const SAMPLES: Sample[] = [
  {
    id: 'demo-1', token: '4821', skillId: 'birth-cert-name-correction', lang: 'gu', status: 'new', agoMin: 6,
    answers: {
      reg_no: { value: 'B-2019-04417' },
      correct_name: { value: 'રુદ્ર મહેન્દ્રભાઈ પટેલ', latin: 'Rudra Mahendrabhai Patel' },
      dob: { value: '2019-03-14' },
    },
    papers: [
      { id: 'old_certificate', status: 'have' },
      { id: 'child_aadhaar', status: 'alt', alt: 'ration_card' },
      { id: 'parent_id', status: 'missing' },
    ],
  },
  {
    id: 'demo-2', token: '3377', skillId: 'income-certificate', lang: 'hi', status: 'new', agoMin: 22,
    answers: {
      applicant_name: { value: 'सुनीता रमेशभाई शाह', latin: 'Sunita Rameshbhai Shah' },
      annual_income: { value: '96000' },
      purpose: { value: 'छात्रवृत्ति' },
    },
    papers: [
      { id: 'aadhaar', status: 'have' },
      { id: 'address_proof', status: 'have' },
      { id: 'income_proof', status: 'have' },
    ],
  },
  {
    id: 'demo-3', token: '2095', skillId: 'income-certificate', lang: 'en', status: 'seen', agoMin: 75,
    answers: {
      applicant_name: { value: 'Kiran Jayantibhai Desai', latin: 'Kiran Jayantibhai Desai' },
      annual_income: { value: '120000' },
      purpose: { value: 'Bank loan' },
    },
    papers: [
      { id: 'aadhaar', status: 'have' },
      { id: 'address_proof', status: 'missing' },
      { id: 'income_proof', status: 'missing' },
    ],
  },
  {
    id: 'demo-4', token: '1560', skillId: 'birth-cert-name-correction', lang: 'en', status: 'done', agoMin: 180,
    answers: {
      reg_no: { value: 'B-2021-00982' },
      correct_name: { value: 'Meera Dineshbhai Joshi', latin: 'Meera Dineshbhai Joshi' },
      dob: { value: '2021-07-02' },
    },
    papers: [
      { id: 'old_certificate', status: 'have' },
      { id: 'child_aadhaar', status: 'have' },
      { id: 'parent_id', status: 'have' },
    ],
  },
];

/** The samples as the desk would get them, with times counted back from `now`. */
export function demoEntries(now: Date = new Date()): EntryDetail[] {
  const t = now.getTime();
  return SAMPLES.map((s) => {
    const created = new Date(t - s.agoMin * MINUTE).toISOString();
    return {
      id: s.id,
      token: s.token,
      skillId: s.skillId,
      lang: s.lang,
      status: s.status,
      createdAt: created,
      updatedAt: created,
      resubmitted: false,
      handledBy: s.status === 'new' ? null : 'demo',
      papers: s.papers,
      answers: s.answers,
      seenAt: s.status === 'new' ? null : created,
      doneAt: s.status === 'done' ? created : null,
      expiresAt: new Date(t + 24 * HOUR).toISOString(),
    };
  });
}
