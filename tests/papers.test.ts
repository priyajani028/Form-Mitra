import { describe, expect, it } from 'vitest';
import { docsFromText } from '../lib/intents';
import { getSkill } from '../lib/skills';

const skill = (id: string) => getSkill(id)!;
const docs = (id: string, text: string) => docsFromText(skill(id), text);

describe('paper words people use', () => {
  it('hears light bills and rent agreements for the income address proof, in every script', () => {
    for (const said of ['लाइट बिल नहीं है', 'बिजली का बिल नहीं है', 'किराया करार नहीं है', 'रेंट एग्रीमेंट नहीं है', 'લાઇટ બિલ નથી', 'લાઈટ બિલ નથી', 'વીજળી બિલ નથી', 'ભાડા કરાર નથી', 'no rent agreement', 'bijli ka bill nahi hai']) {
      expect(docs('income-certificate', said), said).toEqual({ address_proof: false });
    }
    // The broken alias mixed two scripts; no paper word may do that.
    for (const sk of ['income-certificate', 'birth-cert-name-correction', 'birth-cert-add-name', 'birth-certificate-copy', 'property-name-transfer']) {
      for (const d of skill(sk).documents) for (const a of d.aliases) expect(/[ऀ-ॿ]/.test(a) && /[઀-૿]/.test(a), `${sk}:${d.id}:${a}`).toBe(false);
    }
  });

  it('hears voter cards and driving licences as the parent ID', () => {
    for (const said of ['ચૂંટણી કાર્ડ નથી', 'મતદાર કાર્ડ નથી', 'ડ્રાઇવિંગ લાઇસન્સ નથી', 'ड्राइविंग लाइसेंस नहीं है', 'मतदाता पहचान पत्र नहीं है']) {
      expect(docs('birth-cert-name-correction', said), said).toEqual({ parent_id: false });
      expect(docs('birth-cert-add-name', said), said).toEqual({ parent_id: false });
    }
  });

  it('hears the deed words for the sale deed', () => {
    for (const said of ['दस्तावेज नहीं है', 'डीड नहीं है', 'ડીડ નથી', 'સેલ ડીડ નથી']) expect(docs('property-name-transfer', said), said).toEqual({ sale_deed: false });
  });

  it('hears the old certificate by its stems', () => {
    for (const said of ['દાખલા નથી', 'જૂના દાખલા નથી', 'નકલ નથી', 'पुराना प्रमाण पत्र नहीं है', 'purana certificate nahi hai']) {
      expect(docs('birth-cert-name-correction', said), said).toEqual({ old_certificate: false });
    }
    expect(docs('birth-cert-add-name', 'જૂનો દાખલો નથી')).toEqual({ old_certificate: false });
  });
});

describe("a parent's own Aadhaar", () => {
  it('counts as the parent ID, not the child Aadhaar', () => {
    for (const said of ['મારું આધાર છે', 'मेरा आधार है', 'I have my aadhaar', 'पिता का आधार है', 'મમ્મીનું આધાર છે']) {
      expect(docs('birth-cert-name-correction', said), said).toEqual({ parent_id: true });
    }
  });

  it("still counts the child's Aadhaar as the child's", () => {
    for (const said of ['બાળકનું આધાર છે', 'મારા બાળકનું આધાર છે', 'मेरे बच्चे का आधार है', "I have my child's aadhaar", 'aadhaar hai']) {
      expect(docs('birth-cert-name-correction', said), said).toEqual({ child_aadhaar: true });
    }
    expect(docs('birth-cert-name-correction', 'मेरा आधार है लेकिन बच्चे का आधार नहीं है')).toEqual({ parent_id: true, child_aadhaar: false });
  });

  it('is the parent ID on the add-name form, which has no child Aadhaar', () => {
    expect(docs('birth-cert-add-name', 'આધાર છે')).toEqual({ parent_id: true });
    expect(docs('birth-cert-add-name', 'आधार नहीं है')).toEqual({ parent_id: false });
  });

  it('is still the Aadhaar on forms where the applicant brings their own', () => {
    expect(docs('income-certificate', 'मेरा आधार है')).toEqual({ aadhaar: true });
  });
});
