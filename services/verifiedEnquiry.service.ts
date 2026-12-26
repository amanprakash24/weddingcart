import { otpService } from '@/services/otp.service';
import { enquiryService } from '@/services/enquiry.service';
import { platformHandoffService } from '@/services/platformHandoff.service';
import { vendorRepository } from '@/repositories/vendor.repository';
import { categoryRepository } from '@/repositories/category.repository';
import { isRateLimited, recordLoginAttempt } from '@/lib/auth/rateLimit';
import { sendWhatsAppMessage } from '@/lib/whatsapp';
import { adSource, checkDateCheck, dateCheckAlert, dateCheckMessage, DATE_CHECK_BUDGETS, DATE_CHECK_EVENT_TYPES, eventLabel, mobileDigits } from '@/lib/leads/verifiedEnquiry';

// "Check your date" (lib/leads/verifiedEnquiry.ts): the enquiry is saved ONLY when the 6-digit code that WhatsApp sent to
// the family's mobile (POST /api/otp/send) is right. The code is checked and used up here, in the same request that saves
// the enquiry, so no "already verified" token can be replayed. The saved enquiry is the same listing enquiry the venue page
// sends (POST /api/enquiries): it appears in the CRM inbox and goes on to the venue's own Vivah OS (decision Q1 = A).

export type VerifiedEnquiryInput = {
  venueSlug: string;
  name: string;
  phone: string;
  code: string;
  eventType: string;
  date: string;
  guests: string | number;
  budget?: string;
  message?: string;
  utmSource?: string | null;
  utmCampaign?: string | null;
};

export type VerifiedEnquiryResult =
  | { ok: true; enquiryId: string }
  | { ok: false; status: 400 | 404 | 429; error: string };

type Venue = { slug: string; name: string; city: string };

export type VerifiedEnquiryDeps = {
  today: () => string; // India's date, YYYY-MM-DD
  findVenue: (slug: string) => Promise<Venue | null>;
  isLocked: (phone: string) => Promise<boolean>;
  verifyCode: (phone: string, code: string) => Promise<boolean>;
  recordAttempt: (phone: string, ok: boolean) => Promise<void>;
  saveEnquiry: (data: Parameters<typeof enquiryService.create>[0]) => Promise<{ id: string }>;
  handOff: (enquiryId: string) => Promise<void>;
  alertTeam: (text: string) => Promise<unknown>;
};

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export function createVerifiedEnquiryService(deps: VerifiedEnquiryDeps) {
  return {
    async submit(raw: Partial<Record<keyof VerifiedEnquiryInput, unknown>>): Promise<VerifiedEnquiryResult> {
      const form = {
        name: str(raw.name, 100).trim(),
        phone: str(raw.phone, 20),
        eventType: DATE_CHECK_EVENT_TYPES.some((t) => t.id === raw.eventType) ? (raw.eventType as string) : 'other',
        date: str(raw.date, 10),
        guests: typeof raw.guests === 'number' ? String(raw.guests) : str(raw.guests, 6),
        budget: DATE_CHECK_BUDGETS.some((b) => b.id === raw.budget) ? (raw.budget as string) : '',
        message: str(raw.message, 1000),
      };
      const problems = checkDateCheck(form, deps.today());
      const first = Object.values(problems)[0];
      if (first) return { ok: false, status: 400, error: first };
      const code = str(raw.code, 6);
      if (!/^\d{6}$/.test(code)) return { ok: false, status: 400, error: 'Please enter the 6-digit code from WhatsApp.' };

      const venue = await deps.findVenue(str(raw.venueSlug, 120));
      if (!venue) return { ok: false, status: 404, error: 'This venue is not open for enquiries.' };

      const phone = mobileDigits(form.phone)!;
      // the same lock as sign-in codes: a 6-digit code cannot be guessed by trying many times
      if (await deps.isLocked(phone)) return { ok: false, status: 429, error: 'Too many wrong codes. Please try again in a while.' };
      const valid = await deps.verifyCode(phone, code);
      await deps.recordAttempt(phone, valid);
      if (!valid) return { ok: false, status: 400, error: 'That code is not right, or it has expired. Please check WhatsApp or ask for a new code.' };

      const source = adSource(str(raw.utmSource, 40), str(raw.utmCampaign, 80));
      const enquiry = await deps.saveEnquiry({
        vendorId: venue.slug, // the field is the venue's slug (enquiryService.create)
        vendorName: venue.name,
        vendorCategory: 'Venues',
        name: form.name,
        phone,
        city: venue.city || 'Patna',
        eventDate: form.date,
        guestCount: String(Number(form.guests)),
        eventType: eventLabel(form.eventType),
        message: dateCheckMessage(form, source),
      });
      await deps.handOff(enquiry.id); // never throws: a failure leaves a note on the enquiry
      await deps.alertTeam(dateCheckAlert({ venueName: venue.name, name: form.name, phone, eventType: form.eventType, date: form.date, guests: Number(form.guests), budget: form.budget, source })).catch(() => {});
      return { ok: true, enquiryId: enquiry.id };
    },
  };
}

/** A published venue by its web address, or null. */
export async function findPublishedVenue(slug: string): Promise<Venue | null> {
  if (!slug) return null;
  const row = await vendorRepository.findBySlug(slug);
  if (!row || row.status !== 'PUBLISHED') return null;
  const category = await categoryRepository.findById(row.categoryId);
  return category?.slug === 'venue' ? { slug: row.slug, name: row.name, city: row.city } : null;
}

export const verifiedEnquiryService = createVerifiedEnquiryService({
  today: () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10),
  findVenue: findPublishedVenue,
  isLocked: isRateLimited,
  verifyCode: (phone, code) => otpService.verifyCode(phone, code),
  recordAttempt: recordLoginAttempt,
  saveEnquiry: (data) => enquiryService.create(data),
  handOff: (id) => platformHandoffService.sendListingEnquiry(id),
  alertTeam: (text) => sendWhatsAppMessage(process.env.WHATSAPP_ADMIN_PHONE || '917646028228', text),
});
